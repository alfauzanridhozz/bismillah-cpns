import {
  AlertTriangle,
  Award,
  BarChart3,
  Bookmark,
  BookOpenCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  History,
  Lightbulb,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Timer,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MathText, QuestionImagePreview } from '../components/MathText';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysToJakartaDateKey,
  computeNextSpacedRepetition,
  computeSubtestMetrics,
  computeTopicMastery,
  computeTryOutAggregates,
  computeWeeklyProgress,
  ERROR_REASON_LABELS,
  filterDateKeyInRange,
  generateRuleBasedRecommendations,
  isSpacedRepetitionDue,
  SPACED_REPETITION_INTERVALS,
  type DateRangeFilter,
  type EnrichedDailyStat,
  type ErrorReasonCode,
  type TryOutSummaryItem,
} from '../utils/analytics';
import {
  CPNS_PASSING_GRADES,
  formatJakartaDate,
  formatJakartaDateTime,
  getJakartaDateKey,
} from '../utils/cpnsRules';

interface UserStudyRecord {
  id: string;
  questionId?: string;
  judul: string;
  kategori: string;
  topic?: string;
  catatan?: string;
  status: string;
  errorReason?: ErrorReasonCode;
  srStage: number;
  nextReviewDateKey?: string;
  lastReviewedDateKey?: string;
  scheduledDateKey?: string;
  createdAtText: string;
  createdAtSec: number;
}

function getSrStageLabel(stage: number): string {
  if (stage >= SPACED_REPETITION_INTERVALS.length) return 'Selesai (6/6)';
  const nextDays = SPACED_REPETITION_INTERVALS[Math.max(0, stage)];
  return `Tahap ${stage + 1}/6 (${nextDays} hr)`;
}

export function BankKesalahanPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<UserStudyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState('ALL');
  const [filterReason, setFilterReason] = useState<'ALL' | ErrorReasonCode>('ALL');
  const [onlyDueSr, setOnlyDueSr] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const todayKey = getJakartaDateKey(new Date());

  const loadMistakes = useCallback(async () => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, 'mistakes'), where('userId', '==', uid), limit(250))
      );
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          const dt = data.updatedAt?.toDate?.() ?? data.createdAt?.toDate?.() ?? new Date();
          return {
            id: d.id,
            questionId: data.questionId ? String(data.questionId) : d.id,
            judul: String(data.judul ?? ''),
            kategori: String(data.kategori ?? 'TWK'),
            topic: String(data.topic ?? ''),
            catatan: String(data.catatan ?? ''),
            status: String(data.status ?? 'perlu_review'),
            errorReason: (String(data.errorReason ?? 'perlu_analisis') in ERROR_REASON_LABELS
              ? String(data.errorReason)
              : 'perlu_analisis') as ErrorReasonCode,
            srStage: Number(data.srStage ?? 0),
            nextReviewDateKey:
              typeof data.nextReviewDateKey === 'string' ? data.nextReviewDateKey : undefined,
            lastReviewedDateKey:
              typeof data.lastReviewedDateKey === 'string' ? data.lastReviewedDateKey : undefined,
            createdAtText: formatJakartaDateTime(dt),
            createdAtSec: data.updatedAt?.seconds ?? 0,
          };
        })
        .sort((a, b) => b.createdAtSec - a.createdAtSec);
      setItems(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/mistakes`);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadMistakes();
  }, [loadMistakes]);

  const handleUpdateReason = async (itemId: string, reason: ErrorReasonCode) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setBusyId(itemId);
    try {
      await updateDoc(doc(db, 'users', uid, 'mistakes', itemId), {
        errorReason: reason,
        updatedAt: serverTimestamp(),
      });
      setItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, errorReason: reason } : it)));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNote = async (itemId: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setBusyId(itemId);
    try {
      const cleaned = noteDraft.trim().slice(0, 1000);
      await updateDoc(doc(db, 'users', uid, 'mistakes', itemId), {
        catatan: cleaned,
        updatedAt: serverTimestamp(),
      });
      setItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, catatan: cleaned } : it)));
      setEditingNoteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceSpacedRepetition = async (item: UserStudyRecord) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setBusyId(item.id);
    try {
      const next = computeNextSpacedRepetition(item.srStage, todayKey);
      const nextStatus = next.completedAll ? 'dikuasai' : 'perlu_review';
      await updateDoc(doc(db, 'users', uid, 'mistakes', item.id), {
        srStage: next.nextStage,
        nextReviewDateKey: next.nextReviewDateKey,
        lastReviewedDateKey: todayKey,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await loadMistakes();
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkMastered = async (itemId: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setBusyId(itemId);
    try {
      await updateDoc(doc(db, 'users', uid, 'mistakes', itemId), {
        status: 'dikuasai',
        lastReviewedDateKey: todayKey,
        updatedAt: serverTimestamp(),
      });
      await loadMistakes();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (itemId: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'mistakes', itemId));
    await loadMistakes();
  };

  const dueCount = useMemo(
    () =>
      items.filter(
        (i) => i.status !== 'dikuasai' && isSpacedRepetitionDue(i.nextReviewDateKey, todayKey)
      ).length,
    [items, todayKey]
  );

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (filterCat !== 'ALL' && i.kategori !== filterCat) return false;
      if (filterReason !== 'ALL' && i.errorReason !== filterReason) return false;
      if (onlyDueSr) {
        if (i.status === 'dikuasai') return false;
        if (!isSpacedRepetitionDue(i.nextReviewDateKey, todayKey)) return false;
      }
      return true;
    });
  }, [filterCat, filterReason, items, onlyDueSr, todayKey]);

  const activeRetryIds = filtered
    .filter((i) => i.status !== 'dikuasai' && i.questionId)
    .map((i) => i.questionId!);

  const dueRetryIds = items
    .filter(
      (i) =>
        i.status !== 'dikuasai' &&
        i.questionId &&
        isSpacedRepetitionDue(i.nextReviewDateKey, todayKey)
    )
    .map((i) => i.questionId!);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Bank Kesalahan &amp; Spaced Repetition</h2>
            <p className="text-xs text-slate-500">
              Catat penyebab kekeliruan dan ulas ulang terjadwal pada hari ke-1, 3, 7, 14, 30, dan 60 (WIB).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            aria-label="Filter kategori"
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Kategori</option>
            <option value="TWK">TWK</option>
            <option value="TIU">TIU</option>
            <option value="TKP">TKP</option>
          </select>
          <select
            value={filterReason}
            onChange={(e) => setFilterReason(e.target.value as 'ALL' | ErrorReasonCode)}
            aria-label="Filter alasan kesalahan"
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Alasan</option>
            {(Object.keys(ERROR_REASON_LABELS) as ErrorReasonCode[]).map((code) => (
              <option key={code} value={code}>
                {ERROR_REASON_LABELS[code]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOnlyDueSr((v) => !v)}
            className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              onlyDueSr
                ? 'bg-[#16365C] text-white border-[#16365C]'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            Jatuh Tempo SR ({dueCount})
          </button>
          {dueRetryIds.length > 0 && (
            <button
              type="button"
              onClick={() =>
                navigate('/latihan-harian', {
                  state: {
                    retryQuestionIds: dueRetryIds,
                    retryTitle: 'Review Spaced Repetition Jatuh Tempo',
                  },
                })
              }
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#F59E0B] text-white flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5" /> Review Jatuh Tempo ({dueRetryIds.length})
            </button>
          )}
          {activeRetryIds.length > 0 && (
            <button
              type="button"
              onClick={() =>
                navigate('/latihan-harian', {
                  state: {
                    retryQuestionIds: activeRetryIds,
                    retryTitle: 'Latihan Ulang Bank Kesalahan',
                  },
                })
              }
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Latihan Ulang ({activeRetryIds.length})
            </button>
          )}
        </div>
      </div>

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat bank kesalahan...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold">Tidak ada catatan kesalahan sesuai filter</p>
            <p className="text-xs text-slate-500">
              Soal yang keliru pada Latihan Harian atau Try Out otomatis dicatat ke sini lengkap dengan jadwal Spaced Repetition.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((item) => {
              const isDue =
                item.status !== 'dikuasai' && isSpacedRepetitionDue(item.nextReviewDateKey, todayKey);
              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#2563EB] dark:text-blue-300">
                          {item.kategori}
                        </span>
                        {item.topic && <span className="text-slate-500">· {item.topic}</span>}
                        <span className="text-slate-400">·</span>
                        <span
                          className={`font-semibold ${
                            item.status === 'dikuasai'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isDue
                                ? 'text-[#F59E0B]'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.status === 'dikuasai'
                            ? 'Dikuasai'
                            : isDue
                              ? 'Jatuh Tempo Review'
                              : 'Terjadwal Review'}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-tabular text-[11px] text-slate-500">
                          {getSrStageLabel(item.srStage)}
                          {item.nextReviewDateKey ? ` · Berikutnya: ${item.nextReviewDateKey}` : ''}
                        </span>
                      </div>

                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        <MathText text={item.judul} />
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <label className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          <span>Alasan:</span>
                          <select
                            value={item.errorReason ?? 'perlu_analisis'}
                            disabled={busyId === item.id}
                            onChange={(e) =>
                              void handleUpdateReason(item.id, e.target.value as ErrorReasonCode)
                            }
                            className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                          >
                            {(Object.keys(ERROR_REASON_LABELS) as ErrorReasonCode[]).map((code) => (
                              <option key={code} value={code}>
                                {ERROR_REASON_LABELS[code]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingNoteId === item.id) {
                              setEditingNoteId(null);
                            } else {
                              setEditingNoteId(item.id);
                              setNoteDraft(item.catatan ?? '');
                            }
                          }}
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                        >
                          {item.catatan ? 'Ubah Catatan Evaluasi' : '+ Tambah Catatan Evaluasi'}
                        </button>
                        <span className="text-[11px] text-slate-400">
                          Diperbarui: {item.createdAtText}
                        </span>
                      </div>

                      {item.catatan && editingNoteId !== item.id && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 rounded-lg px-3 py-2 border border-slate-200 dark:border-slate-800">
                          {item.catatan}
                        </div>
                      )}

                      {editingNoteId === item.id && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Catat poin konsep yang keliru..."
                            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleSaveNote(item.id)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16365C] text-white"
                          >
                            Simpan
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.status !== 'dikuasai' && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleAdvanceSpacedRepetition(item)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-60"
                          >
                            Tinjau &amp; Naik Tahap
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleMarkMastered(item.id)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-300 text-emerald-700 dark:text-emerald-300"
                          >
                            Tandai Dikuasai
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label="Hapus item"
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface PreviewQuestionData {
  questionText: string;
  questionImage: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
}

export function BookmarkPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<UserStudyRecord[]>([]);
  const [notesByQ, setNotesByQ] = useState<Record<string, string>>({});
  const [previewByQ, setPreviewByQ] = useState<Record<string, PreviewQuestionData>>({});
  const [expandedQ, setExpandedQ] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const todayKey = getJakartaDateKey(new Date());

  const loadBookmarks = useCallback(async () => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setLoading(true);
    try {
      const [bmSnap, notesSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid), limit(200))),
        getDocs(
          query(collection(db, 'users', uid, 'questionNotes'), where('userId', '==', uid), limit(250))
        ),
      ]);

      const nextNotes: Record<string, string> = {};
      notesSnap.docs.forEach((d) => {
        const data = d.data();
        const qId = String(data.questionId ?? d.id);
        nextNotes[qId] = String(data.note ?? '');
      });
      setNotesByQ(nextNotes);

      setItems(
        bmSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              questionId: data.questionId ? String(data.questionId) : d.id,
              judul: String(data.judul ?? ''),
              kategori: String(data.kategori ?? 'TWK'),
              topic: String(data.topic ?? ''),
              catatan: String(data.catatan ?? ''),
              status: String(data.status ?? 'aktif'),
              srStage: Number(data.srStage ?? 0),
              nextReviewDateKey:
                typeof data.nextReviewDateKey === 'string' ? data.nextReviewDateKey : undefined,
              createdAtText: formatJakartaDateTime(data.createdAt?.toDate?.() ?? new Date()),
              createdAtSec: data.createdAt?.seconds ?? 0,
            };
          })
          .sort((a, b) => b.createdAtSec - a.createdAtSec)
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/bookmarks`);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadBookmarks();
  }, [loadBookmarks]);

  const handleSaveNote = async (qId: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setSavingId(qId);
    setSavedToast(null);
    try {
      await setDoc(doc(db, 'users', uid, 'questionNotes', qId), {
        userId: uid,
        questionId: qId,
        note: (notesByQ[qId] ?? '').slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      setSavedToast(`Catatan soal ${qId} disimpan.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/questionNotes/${qId}`);
    } finally {
      setSavingId(null);
    }
  };

  const handleScheduleOrAdvanceSR = async (item: UserStudyRecord) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setSavingId(item.id);
    try {
      const next = item.nextReviewDateKey
        ? computeNextSpacedRepetition(item.srStage, todayKey)
        : {
            nextStage: 0,
            nextReviewDateKey: addDaysToJakartaDateKey(todayKey, 1),
          };
      await updateDoc(doc(db, 'users', uid, 'bookmarks', item.id), {
        srStage: next.nextStage,
        nextReviewDateKey: next.nextReviewDateKey,
        lastReviewedDateKey: todayKey,
        updatedAt: serverTimestamp(),
      });
      await loadBookmarks();
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleExpand = async (qId: string) => {
    if (expandedQ === qId) {
      setExpandedQ(null);
      return;
    }
    setExpandedQ(qId);
    if (!previewByQ[qId]) {
      try {
        const snap = await getDoc(doc(db, 'questions', qId));
        if (snap.exists()) {
          const d = snap.data();
          setPreviewByQ((prev) => ({
            ...prev,
            [qId]: {
              questionText: String(d.questionText ?? ''),
              questionImage: String(d.questionImage ?? ''),
              optionA: String(d.optionA ?? ''),
              optionB: String(d.optionB ?? ''),
              optionC: String(d.optionC ?? ''),
              optionD: String(d.optionD ?? ''),
              optionE: String(d.optionE ?? ''),
            },
          }));
        }
      } catch {
        // fallback ke snippet judul
      }
    }
  };

  const handleDelete = async (id: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', id));
    await loadBookmarks();
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <Bookmark className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Bookmark &amp; Catatan Pribadi</h2>
            <p className="text-xs text-slate-500">
              Kelola soal penting, catatan belajar pribadi, dan jadwal pengulangan Spaced Repetition.
            </p>
          </div>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() =>
              navigate('/latihan-harian', {
                state: {
                  retryQuestionIds: items.map((i) => i.questionId || i.id),
                  retryTitle: 'Latihan Soal Bookmark',
                },
              })
            }
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white flex items-center gap-1.5 self-start sm:self-auto"
          >
            <BookOpenCheck className="w-4 h-4" /> Kerjakan Soal Bookmark ({items.length})
          </button>
        )}
      </div>

      {savedToast && (
        <div className="px-4 py-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {savedToast}
        </div>
      )}

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat bookmark...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold">Belum ada soal yang disimpan</p>
            <p className="text-xs text-slate-500">
              Klik ikon Bookmark saat mengerjakan Latihan Harian untuk menyimpan soal dan catatan di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => {
              const qId = item.questionId || item.id;
              const isExpanded = expandedQ === qId;
              const preview = previewByQ[qId];
              const isDue = isSpacedRepetitionDue(item.nextReviewDateKey, todayKey);
              return (
                <div key={item.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#2563EB]">{item.kategori}</span>
                        {item.topic && <span className="text-slate-500">· {item.topic}</span>}
                        {item.nextReviewDateKey && (
                          <span
                            className={`font-mono-tabular text-[11px] ${
                              isDue ? 'text-[#F59E0B] font-semibold' : 'text-slate-500'
                            }`}
                          >
                            · SR {getSrStageLabel(item.srStage)} ({item.nextReviewDateKey})
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        <MathText text={item.judul} />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleExpand(qId)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isExpanded ? 'Tutup Soal' : 'Lihat Soal'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingId === item.id}
                        onClick={() => void handleScheduleOrAdvanceSR(item)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#16365C] text-white"
                      >
                        {item.nextReviewDateKey ? 'Naik Tahap SR' : 'Jadwalkan SR'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        aria-label="Hapus bookmark"
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && preview && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                      <div className="text-sm text-slate-900 dark:text-slate-100">
                        <MathText text={preview.questionText} />
                        <QuestionImagePreview url={preview.questionImage} />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-slate-700 dark:text-slate-300">
                        {(['A', 'B', 'C', 'D', 'E'] as const).map((opt) => {
                          const txt = preview[`option${opt}`];
                          if (!txt) return null;
                          return (
                            <div key={opt}>
                              <strong className="font-mono-tabular">{opt}.</strong>{' '}
                              <MathText text={txt} />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={2}
                      value={notesByQ[qId] ?? ''}
                      onChange={(e) =>
                        setNotesByQ((prev) => ({ ...prev, [qId]: e.target.value }))
                      }
                      placeholder="Catatan pribadi Anda untuk soal ini (rumus cepat, trik, kata kunci)..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={savingId === qId}
                      onClick={() => void handleSaveNote(qId)}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white inline-flex items-center justify-center gap-1.5 self-end sm:self-stretch shrink-0 disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingId === qId ? 'Menyimpan...' : 'Simpan Catatan'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function StudyPlannerPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const todayKey = getJakartaDateKey(new Date());
  const [plans, setPlans] = useState<UserStudyRecord[]>([]);
  const [srDueItems, setSrDueItems] = useState<
    { id: string; questionId: string; judul: string; kategori: string; nextReviewDateKey: string; source: 'mistake' | 'bookmark' }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [judul, setJudul] = useState('');
  const [kategori, setKategori] = useState('TWK');
  const [scheduledDateKey, setScheduledDateKey] = useState(todayKey);
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  const [calYear, setCalYear] = useState(() => Number(todayKey.slice(0, 4)));
  const [calMonthZero, setCalMonthZero] = useState(() => Number(todayKey.slice(5, 7)) - 1);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(todayKey);
  const [filterBySelectedDay, setFilterBySelectedDay] = useState(false);

  const loadPlans = useCallback(async () => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setLoading(true);
    try {
      const [planSnap, misSnap, bmSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', uid, 'studyPlans'), where('userId', '==', uid), limit(150))),
        getDocs(query(collection(db, 'users', uid, 'mistakes'), where('userId', '==', uid), limit(200))),
        getDocs(query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid), limit(200))),
      ]);

      setPlans(
        planSnap.docs
          .map((d) => {
            const data = d.data();
            const dt = data.createdAt?.toDate?.() ?? new Date();
            return {
              id: d.id,
              judul: String(data.judul ?? ''),
              kategori: String(data.kategori ?? 'TWK'),
              catatan: String(data.catatan ?? ''),
              status: String(data.status ?? 'terjadwal'),
              srStage: 0,
              scheduledDateKey:
                typeof data.scheduledDateKey === 'string'
                  ? data.scheduledDateKey
                  : getJakartaDateKey(dt),
              createdAtText: formatJakartaDateTime(dt),
              createdAtSec: data.createdAt?.seconds ?? 0,
            };
          })
          .sort((a, b) => b.createdAtSec - a.createdAtSec)
      );

      const srList: {
        id: string;
        questionId: string;
        judul: string;
        kategori: string;
        nextReviewDateKey: string;
        source: 'mistake' | 'bookmark';
      }[] = [];

      misSnap.docs.forEach((d) => {
        const data = d.data();
        if (data.status !== 'dikuasai' && typeof data.nextReviewDateKey === 'string') {
          srList.push({
            id: `m_${d.id}`,
            questionId: String(data.questionId ?? d.id),
            judul: String(data.judul ?? ''),
            kategori: String(data.kategori ?? 'TWK'),
            nextReviewDateKey: data.nextReviewDateKey,
            source: 'mistake',
          });
        }
      });
      bmSnap.docs.forEach((d) => {
        const data = d.data();
        if (typeof data.nextReviewDateKey === 'string') {
          srList.push({
            id: `b_${d.id}`,
            questionId: String(data.questionId ?? d.id),
            judul: String(data.judul ?? ''),
            kategori: String(data.kategori ?? 'TWK'),
            nextReviewDateKey: data.nextReviewDateKey,
            source: 'bookmark',
          });
        }
      });
      setSrDueItems(srList);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/studyPlans`);
    } finally {
      setLoading(false);
    }
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleAddPlan = async (e: FormEvent) => {
    e.preventDefault();
    const uid = firebaseUser?.uid;
    if (!uid || !judul.trim()) return;
    setSaving(true);
    try {
      const id = `plan_${Date.now().toString(36)}`;
      await setDoc(doc(db, 'users', uid, 'studyPlans', id), {
        userId: uid,
        judul: judul.trim().slice(0, 180),
        kategori,
        catatan: catatan.trim().slice(0, 1000),
        status: 'terjadwal',
        scheduledDateKey: scheduledDateKey || todayKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setJudul('');
      setCatatan('');
      await loadPlans();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}/studyPlans`);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (plan: UserStudyRecord) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    await updateDoc(doc(db, 'users', uid, 'studyPlans', plan.id), {
      status: plan.status === 'selesai' ? 'terjadwal' : 'selesai',
      updatedAt: serverTimestamp(),
    });
    await loadPlans();
  };

  const handleDelete = async (id: string) => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'studyPlans', id));
    await loadPlans();
  };

  const calendarCells = useMemo(() => {
    const firstDayUtc = new Date(Date.UTC(calYear, calMonthZero, 1));
    const daysInMonth = new Date(Date.UTC(calYear, calMonthZero + 1, 0)).getUTCDate();
    const sun0 = firstDayUtc.getUTCDay();
    const monOffset = sun0 === 0 ? 6 : sun0 - 1;
    const prefix = `${calYear}-${String(calMonthZero + 1).padStart(2, '0')}`;
    const cells: (null | { day: number; dateKey: string })[] = [];
    for (let i = 0; i < monOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ day: d, dateKey: `${prefix}-${String(d).padStart(2, '0')}` });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [calMonthZero, calYear]);

  const plansByDate = useMemo(() => {
    const m = new Map<string, UserStudyRecord[]>();
    for (const p of plans) {
      const key = p.scheduledDateKey || todayKey;
      const list = m.get(key) ?? [];
      list.push(p);
      m.set(key, list);
    }
    return m;
  }, [plans, todayKey]);

  const srByDate = useMemo(() => {
    const m = new Map<string, typeof srDueItems>();
    for (const item of srDueItems) {
      const list = m.get(item.nextReviewDateKey) ?? [];
      list.push(item);
      m.set(item.nextReviewDateKey, list);
    }
    return m;
  }, [srDueItems]);

  const selectedDaySrItems = srByDate.get(selectedDayKey) ?? [];
  const displayedPlans = filterBySelectedDay
    ? plans.filter((p) => (p.scheduledDateKey || todayKey) === selectedDayKey)
    : plans;

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(calYear, calMonthZero + delta, 1));
    setCalYear(d.getUTCFullYear());
    setCalMonthZero(d.getUTCMonth());
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
          <CalendarClock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold">Study Planner &amp; Kalender Review</h2>
          <p className="text-xs text-slate-500">
            Atur jadwal belajar harian serta pantau tanggal jatuh tempo ulasan Spaced Repetition pada kalender WIB.
          </p>
        </div>
      </div>

      {/* Kalender Bulanan + Detail Hari Terpilih */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#2563EB]" />
              <span>
                {MONTH_NAMES_ID[calMonthZero]} {calYear}
              </span>
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Bulan sebelumnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalYear(Number(todayKey.slice(0, 4)));
                  setCalMonthZero(Number(todayKey.slice(5, 7)) - 1);
                  setSelectedDayKey(todayKey);
                  setScheduledDateKey(todayKey);
                }}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Bulan berikutnya"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500">
            {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`blank-${idx}`} className="h-14" />;
              const dayPlans = plansByDate.get(cell.dateKey) ?? [];
              const daySr = srByDate.get(cell.dateKey) ?? [];
              const isSelected = cell.dateKey === selectedDayKey;
              const isToday = cell.dateKey === todayKey;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDayKey(cell.dateKey);
                    setScheduledDateKey(cell.dateKey);
                  }}
                  className={`h-14 rounded-lg border p-1.5 flex flex-col justify-between text-left transition-colors ${
                    isSelected
                      ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30'
                      : isToday
                        ? 'border-[#16365C] dark:border-blue-400'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                  }`}
                >
                  <span className="text-xs font-mono-tabular font-bold">{cell.day}</span>
                  <div className="flex items-center gap-1 text-[10px] font-mono-tabular">
                    {dayPlans.length > 0 && (
                      <span className="text-[#2563EB] font-bold">{dayPlans.length}P</span>
                    )}
                    {daySr.length > 0 && (
                      <span className="text-[#F59E0B] font-bold">{daySr.length}R</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-slate-500 flex items-center gap-4">
            <span>
              <strong className="text-[#2563EB] font-mono-tabular">P</strong> = Agenda Belajar
            </span>
            <span>
              <strong className="text-[#F59E0B] font-mono-tabular">R</strong> = Jadwal Review Spaced Repetition
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold">{formatJakartaDate(selectedDayKey)}</h3>
              <p className="text-xs text-slate-500 font-mono-tabular">{selectedDayKey} WIB</p>
            </div>
            <button
              type="button"
              onClick={() => setFilterBySelectedDay((v) => !v)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border ${
                filterBySelectedDay
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            >
              {filterBySelectedDay ? 'Tampilkan Semua' : 'Filter Tanggal Ini'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Jadwal Review Spaced Repetition ({selectedDaySrItems.length})
            </div>
            {selectedDaySrItems.length === 0 ? (
              <p className="text-xs text-slate-500">
                Tidak ada soal jatuh tempo Spaced Repetition pada tanggal ini.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {selectedDaySrItems.map((sr) => (
                  <div
                    key={sr.id}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F59E0B]">
                        {sr.kategori} · {sr.source === 'mistake' ? 'Bank Kesalahan' : 'Bookmark'}
                      </div>
                      <div className="truncate text-slate-700 dark:text-slate-200">{sr.judul}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate('/latihan-harian', {
                          state: {
                            retryQuestionIds: selectedDaySrItems.map((x) => x.questionId),
                            retryTitle: `Review SR (${selectedDayKey})`,
                          },
                        })
                      }
                      className="text-[#2563EB] font-semibold shrink-0 hover:underline"
                    >
                      Review
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Form Tambah Agenda */}
      <form
        onSubmit={handleAddPlan}
        className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3"
      >
        <input
          type="text"
          required
          value={judul}
          onChange={(e) => setJudul(e.target.value)}
          placeholder="Target belajar (contoh: Kuasai Silogisme & Deret 40 soal)"
          className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        <select
          value={kategori}
          onChange={(e) => setKategori(e.target.value)}
          className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="TWK">TWK</option>
          <option value="TIU">TIU</option>
          <option value="TKP">TKP</option>
          <option value="SKB">SKB</option>
          <option value="TRY_OUT">Try Out</option>
        </select>
        <input
          type="date"
          value={scheduledDateKey}
          onChange={(e) => setScheduledDateKey(e.target.value)}
          aria-label="Tanggal jadwal"
          className="sm:col-span-2 px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        <input
          type="text"
          value={catatan}
          onChange={(e) => setCatatan(e.target.value)}
          placeholder="Catatan waktu / sumber materi"
          className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        <button
          type="submit"
          disabled={saving}
          className="sm:col-span-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white flex items-center justify-center gap-1"
        >
          <Plus className="w-4 h-4" /> Tambah
        </button>
      </form>

      {/* Checklist Agenda */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat jadwal belajar...</div>
        ) : displayedPlans.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {filterBySelectedDay
              ? `Belum ada agenda belajar pada tanggal ${selectedDayKey}.`
              : 'Belum ada agenda Study Planner. Tambahkan target belajar pertama Anda di atas.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {displayedPlans.map((p) => (
              <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => void toggleStatus(p)}
                    aria-label="Ubah status selesai"
                    className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                      p.status === 'selesai'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {p.status === 'selesai' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </button>
                  <div>
                    <div
                      className={`text-sm font-semibold ${
                        p.status === 'selesai' ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      [{p.kategori}] {p.judul}
                    </div>
                    <div className="text-xs text-slate-500">
                      <span className="font-mono-tabular">{p.scheduledDateKey}</span>
                      {p.catatan ? ` · ${p.catatan}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(p.id)}
                  aria-label="Hapus agenda"
                  className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function StatistikPage() {
  const { firebaseUser, profile, platformSettings } = useAuth();
  const [tab, setTab] = useState<'practice' | 'tryout' | 'overall'>('overall');
  const [range, setRange] = useState<DateRangeFilter>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [dailyRows, setDailyRows] = useState<EnrichedDailyStat[]>([]);
  const [tryOutRows, setTryOutRows] = useState<TryOutSummaryItem[]>([]);
  const [dueSrCount, setDueSrCount] = useState(0);
  const [activeMistakesCount, setActiveMistakesCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const todayKey = getJakartaDateKey(new Date());

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    let active = true;

    async function loadStats() {
      setLoading(true);
      try {
        const [dSnap, toSnap, misSnap] = await Promise.all([
          getDocs(
            query(collection(db, 'users', uid!, 'dailyStats'), where('userId', '==', uid!), limit(365))
          ),
          getDocs(query(collection(db, 'tryOutResults'), where('userId', '==', uid!), limit(100))),
          getDocs(
            query(collection(db, 'users', uid!, 'mistakes'), where('userId', '==', uid!), limit(200))
          ),
        ]);
        if (!active) return;

        setDailyRows(
          dSnap.docs
            .map((d) => {
              const data = d.data();
              return {
                dateKey: String(data.dateKey ?? d.id),
                totalAttempts: Number(data.totalAttempts ?? 0),
                uniqueQuestionIds: Array.isArray(data.uniqueQuestionIds)
                  ? data.uniqueQuestionIds.map(String)
                  : [],
                newQuestionsCount: Number(data.newQuestionsCount ?? 0),
                repeatCount: Number(data.repeatCount ?? 0),
                correctCount: Number(data.correctCount ?? 0),
                wrongCount: Number(data.wrongCount ?? 0),
                totalDurationSec: Number(data.totalDurationSec ?? 0),
                categoryStats:
                  typeof data.categoryStats === 'object' && data.categoryStats !== null
                    ? data.categoryStats
                    : undefined,
                topicStats:
                  typeof data.topicStats === 'object' && data.topicStats !== null
                    ? data.topicStats
                    : undefined,
                tryOutCount: Number(data.tryOutCount ?? 0),
                tryOutTotalDurationSec: Number(data.tryOutTotalDurationSec ?? 0),
                tryOutAttemptsCount: Number(data.tryOutAttemptsCount ?? 0),
                tryOutCorrectCount: Number(data.tryOutCorrectCount ?? 0),
              };
            })
            .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        );

        setTryOutRows(
          toSnap.docs
            .map((d) => {
              const data = d.data();
              const dt = data.createdAt?.toDate?.() ?? new Date();
              return {
                id: d.id,
                packageId: String(data.packageId ?? ''),
                packageJudul: String(data.packageJudul ?? 'Try Out'),
                examType: (String(data.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as 'SKD' | 'SKB',
                skorTWK: Number(data.skorTWK ?? 0),
                skorTIU: Number(data.skorTIU ?? 0),
                skorTKP: Number(data.skorTKP ?? 0),
                skorSKB: Number(data.skorSKB ?? 0),
                totalSkor: Number(data.totalSkor ?? 0),
                lulusPassingGrade: Boolean(data.lulusPassingGrade ?? false),
                durasiDetik: Number(data.durasiDetik ?? 0),
                totalSoal: Number(data.totalSoal ?? 0),
                totalBenar: Number(data.totalBenar ?? 0),
                totalSalah: Number(data.totalSalah ?? 0),
                totalKosong: Number(data.totalKosong ?? 0),
                dateKey: getJakartaDateKey(dt),
                createdAtSec: data.createdAt?.seconds ?? 0,
                categoryBreakdown: Array.isArray(data.categoryBreakdown) ? data.categoryBreakdown : [],
              };
            })
            .sort((a, b) => a.createdAtSec - b.createdAtSec)
        );

        const activeM = misSnap.docs.filter((d) => d.data().status !== 'dikuasai');
        setActiveMistakesCount(activeM.length);
        setDueSrCount(
          activeM.filter((d) =>
            isSpacedRepetitionDue(
              typeof d.data().nextReviewDateKey === 'string' ? d.data().nextReviewDateKey : undefined,
              todayKey
            )
          ).length
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'statistik');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadStats();
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid, todayKey]);

  const filteredDaily = useMemo(
    () => dailyRows.filter((d) => filterDateKeyInRange(d.dateKey, range, todayKey, customStart, customEnd)),
    [customEnd, customStart, dailyRows, range, todayKey]
  );

  const filteredTryOuts = useMemo(
    () => tryOutRows.filter((t) => filterDateKeyInRange(t.dateKey, range, todayKey, customStart, customEnd)),
    [customEnd, customStart, range, todayKey, tryOutRows]
  );

  const subtestMetrics = useMemo(
    () => computeSubtestMetrics(filteredDaily, filteredTryOuts, tab),
    [filteredDaily, filteredTryOuts, tab]
  );

  const topicMastery = useMemo(() => computeTopicMastery(filteredDaily), [filteredDaily]);

  const weeklyProgress = useMemo(() => {
    const dSrc = tab === 'tryout' ? [] : filteredDaily;
    const tSrc = tab === 'practice' ? [] : filteredTryOuts;
    return computeWeeklyProgress(dSrc, tSrc);
  }, [filteredDaily, filteredTryOuts, tab]);

  const summaryMetrics = useMemo(() => {
    const prAttempts = filteredDaily.reduce((s, d) => s + d.totalAttempts, 0);
    const prCorrect = filteredDaily.reduce((s, d) => s + d.correctCount, 0);
    const prWrong = filteredDaily.reduce((s, d) => s + d.wrongCount, 0);
    const prDur = filteredDaily.reduce((s, d) => s + d.totalDurationSec, 0);

    const toAnswered = filteredTryOuts.reduce((s, t) => s + t.totalBenar + t.totalSalah, 0);
    const toCorrect = filteredTryOuts.reduce((s, t) => s + t.totalBenar, 0);
    const toWrong = filteredTryOuts.reduce((s, t) => s + t.totalSalah, 0);
    const toDur = filteredTryOuts.reduce((s, t) => s + t.durasiDetik, 0);

    const totalAttempts =
      tab === 'practice' ? prAttempts : tab === 'tryout' ? toAnswered : prAttempts + toAnswered;
    const totalCorrect =
      tab === 'practice' ? prCorrect : tab === 'tryout' ? toCorrect : prCorrect + toCorrect;
    const totalWrong =
      tab === 'practice' ? prWrong : tab === 'tryout' ? toWrong : prWrong + toWrong;
    const totalDur = tab === 'practice' ? prDur : tab === 'tryout' ? toDur : prDur + toDur;

    const avgSecPerQuestion = totalAttempts > 0 ? Math.round(totalDur / totalAttempts) : 0;
    const errorRatePct = totalAttempts > 0 ? Math.round((totalWrong / totalAttempts) * 100) : 0;
    const accuracyPct = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;

    const targetSoal = profile?.targetSoalHarian ?? 30;
    const daysMeetingTarget = filteredDaily.filter(
      (d) => d.uniqueQuestionIds.length >= targetSoal
    ).length;
    const targetAchievementPct =
      filteredDaily.length > 0
        ? Math.round((daysMeetingTarget / filteredDaily.length) * 100)
        : 0;

    return {
      totalAttempts,
      totalCorrect,
      totalWrong,
      totalDurMin: Math.round(totalDur / 60),
      avgSecPerQuestion,
      errorRatePct,
      accuracyPct,
      daysMeetingTarget,
      activeDays: filteredDaily.length,
      targetAchievementPct,
    };
  }, [filteredDaily, filteredTryOuts, profile?.targetSoalHarian, tab]);

  const tryOutAgg = useMemo(() => computeTryOutAggregates(filteredTryOuts), [filteredTryOuts]);

  const recommendations = useMemo(() => {
    const todayStat = dailyRows.find((d) => d.dateKey === todayKey);
    return generateRuleBasedRecommendations({
      todayUniqueCount: todayStat?.uniqueQuestionIds.length ?? 0,
      dailyTarget: profile?.targetSoalHarian ?? 30,
      dueSpacedRepetitionCount: dueSrCount,
      activeMistakesCount,
      weakestTopics: topicMastery,
      subtestMetrics,
      latestTryOut: filteredTryOuts[filteredTryOuts.length - 1] ?? null,
      passingGrades: {
        TWK: platformSettings.passingGradeTWK || CPNS_PASSING_GRADES.TWK,
        TIU: platformSettings.passingGradeTIU || CPNS_PASSING_GRADES.TIU,
        TKP: platformSettings.passingGradeTKP || CPNS_PASSING_GRADES.TKP,
      },
      avgTimePerQuestionSec: summaryMetrics.avgSecPerQuestion,
    });
  }, [
    activeMistakesCount,
    dailyRows,
    dueSrCount,
    filteredTryOuts,
    platformSettings.passingGradeTIU,
    platformSettings.passingGradeTKP,
    platformSettings.passingGradeTWK,
    profile?.targetSoalHarian,
    subtestMetrics,
    summaryMetrics.avgSecPerQuestion,
    todayKey,
    topicMastery,
  ]);

  return (
    <div className="space-y-6">
      {/* Header & Filter Segmen */}
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Statistik &amp; Analisis Belajar</h2>
              <p className="text-xs text-slate-500">
                Agregasi efisien dari dailyStats dan Try Out CAT · Zona waktu Asia/Jakarta
              </p>
            </div>
          </div>

          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-900 self-start">
            {(
              [
                ['overall', 'Keseluruhan'],
                ['practice', 'Latihan Harian'],
                ['tryout', 'Try Out CAT'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTab(val)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                  tab === val
                    ? 'bg-[#16365C] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          {(
            [
              ['today', 'Hari Ini'],
              ['7d', '7 Hari'],
              ['30d', '30 Hari'],
              ['90d', '90 Hari'],
              ['all', 'Semua Waktu'],
              ['custom', 'Custom'],
            ] as const
          ).map(([r, label]) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                range === r
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 ml-1">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Tanggal mulai"
                className="px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Tanggal selesai"
                className="px-2.5 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          Memuat data statistik...
        </div>
      ) : (
        <>
          {/* Ringkasan KPI Periode */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
              <div className="text-xs text-slate-500">Total Soal Dikerjakan</div>
              <div className="text-2xl font-bold font-mono-tabular">
                {summaryMetrics.totalAttempts.toLocaleString('id-ID')}
              </div>
              <div className="text-xs text-slate-500 font-mono-tabular">
                {summaryMetrics.totalDurMin} menit total · {filteredTryOuts.length} Try Out
              </div>
            </div>

            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
              <div className="text-xs text-slate-500">Akurasi &amp; Tingkat Kesalahan</div>
              <div className="text-2xl font-bold font-mono-tabular text-[#2563EB]">
                {summaryMetrics.accuracyPct}% benar
              </div>
              <div className="text-xs text-[#F59E0B] font-mono-tabular font-semibold">
                Tingkat kesalahan: {summaryMetrics.errorRatePct}% ({summaryMetrics.totalWrong} salah)
              </div>
            </div>

            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
              <div className="text-xs text-slate-500">Rata-rata Waktu / Soal</div>
              <div className="text-2xl font-bold font-mono-tabular">
                {summaryMetrics.avgSecPerQuestion} dtk
              </div>
              <div className="text-xs text-slate-500">Patokan CAT SKD: ≤ 54 detik/soal</div>
            </div>

            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1.5">
              <div className="text-xs text-slate-500">Pencapaian Target Harian</div>
              <div className="text-2xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                {summaryMetrics.targetAchievementPct}%
              </div>
              <div className="text-xs text-slate-500 font-mono-tabular">
                {summaryMetrics.daysMeetingTarget}/{summaryMetrics.activeDays} hari aktif capai target (
                {profile?.targetSoalHarian ?? 30}/hr)
              </div>
            </div>
          </section>

          {/* Subtes TWK/TIU/TKP + Metrik Try Out */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-3 gap-3">
              <div>
                <div className="text-xs text-slate-500">Akurasi TWK</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">
                  {subtestMetrics.twkAccuracyPct === null ? '-' : `${subtestMetrics.twkAccuracyPct}%`}
                </div>
                <div className="text-[11px] text-slate-500">{subtestMetrics.twkAttempts} soal</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Akurasi TIU</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">
                  {subtestMetrics.tiuAccuracyPct === null ? '-' : `${subtestMetrics.tiuAccuracyPct}%`}
                </div>
                <div className="text-[11px] text-slate-500">{subtestMetrics.tiuAttempts} soal</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Poin TKP</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">
                  {subtestMetrics.tkpPointPct === null ? '-' : `${subtestMetrics.tkpPointPct}%`}
                </div>
                <div className="text-[11px] text-slate-500">{subtestMetrics.tkpAttempts} soal</div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-3 gap-3">
              <div>
                <div className="text-xs text-slate-500">Try Out Periode Ini</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">{tryOutAgg.totalTO}</div>
                <div className="text-[11px] text-slate-500">{tryOutAgg.passCount} lulus PG</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Skor Tertinggi</div>
                <div className="text-xl font-bold font-mono-tabular text-emerald-600 mt-1">
                  {tryOutAgg.highestScore ?? '-'}
                </div>
                <div className="text-[11px] text-slate-500">Rata-rata: {tryOutAgg.avgAll ?? '-'}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Rata-rata 5 TO</div>
                <div className="text-xl font-bold font-mono-tabular text-[#2563EB] mt-1">
                  {tryOutAgg.avgLast5 ?? '-'}
                </div>
                <div className="text-[11px] text-slate-500">Terakhir: {tryOutAgg.latestScore ?? '-'}</div>
              </div>
            </div>
          </section>

          {/* Perkembangan Mingguan */}
          <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold">Perkembangan Mingguan</h3>
              <p className="text-xs text-slate-500">
                Volume pengerjaan mingguan, akurasi latihan (%), dan rata-rata skor Try Out
              </p>
            </div>
            {weeklyProgress.length === 0 ? (
              <div className="p-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center text-xs text-slate-500">
                Belum ada data pada rentang tanggal yang dipilih.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={weeklyProgress} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                    <XAxis dataKey="weekLabel" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {tab !== 'tryout' && (
                      <>
                        <Line
                          type="monotone"
                          dataKey="practiceAttempts"
                          name="Soal Latihan"
                          stroke="#2563EB"
                          strokeWidth={2}
                        />
                        <Line
                          type="monotone"
                          dataKey="practiceAccuracyPct"
                          name="Akurasi (%)"
                          stroke="#10B981"
                          strokeWidth={2}
                        />
                      </>
                    )}
                    {tab !== 'practice' && (
                      <Line
                        type="monotone"
                        dataKey="avgTryOutScore"
                        name="Rata-rata Skor TO"
                        stroke="#F59E0B"
                        strokeWidth={2}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Analisis Materi Terlemah */}
          <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold">Analisis Materi Terlemah &amp; Tingkat Kesalahan</h3>
              <p className="text-xs text-slate-500">
                Diurutkan dari topik dengan tingkat kesalahan tertinggi pada periode terpilih
              </p>
            </div>
            {topicMastery.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada data topik latihan pada rentang waktu ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase">
                    <tr>
                      <th className="text-left px-4 py-3">Kategori</th>
                      <th className="text-left px-4 py-3">Materi / Topik</th>
                      <th className="text-right px-4 py-3">Dikerjakan</th>
                      <th className="text-right px-4 py-3">Akurasi / Poin</th>
                      <th className="text-right px-4 py-3">Tingkat Salah</th>
                      <th className="text-right px-4 py-3">Rata-rata Waktu</th>
                      <th className="text-left px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
                    {topicMastery.map((t) => (
                      <tr key={`${t.category}-${t.topic}`}>
                        <td className="px-4 py-3 font-sans font-bold text-[#2563EB]">{t.category}</td>
                        <td className="px-4 py-3 font-sans font-medium">{t.topic}</td>
                        <td className="px-4 py-3 text-right">{t.attempts}</td>
                        <td className="px-4 py-3 text-right">{t.accuracyPct}%</td>
                        <td className="px-4 py-3 text-right text-[#F59E0B] font-semibold">
                          {t.errorRatePct}%
                        </td>
                        <td className="px-4 py-3 text-right">{t.avgDurationSec} dtk</td>
                        <td className="px-4 py-3 font-sans font-semibold">
                          <span
                            className={
                              t.masteryLevel === 'Dikuasai'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : t.masteryLevel === 'Berkembang'
                                  ? 'text-[#2563EB]'
                                  : 'text-[#F59E0B]'
                            }
                          >
                            {t.masteryLevel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Rekomendasi Otomatis */}
          <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-[#F59E0B]" />
              <h3 className="text-base font-bold">Rekomendasi Evaluasi Otomatis</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{rec.title}</div>
                  <p className="text-xs text-slate-500">{rec.description}</p>
                  <Link
                    to={rec.actionRoute}
                    className="inline-block text-xs font-semibold text-[#2563EB] hover:underline pt-1"
                  >
                    {rec.actionLabel} →
                  </Link>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

interface PracticeSessionDetailResponse {
  session: {
    id: string;
    title: string;
    dateKey: string;
    elapsedActiveSec: number;
    totalQuestions: number;
  };
  items: {
    number: number;
    questionId: string;
    category: string;
    topic: string;
    questionText: string;
    questionImage: string;
    selectedAnswer: string;
    correctAnswer: string;
    scoreEarned: number;
    isCorrect: boolean;
    activeDurationSec: number;
    explanation: string;
  }[];
}

export function RiwayatPage() {
  const { firebaseUser, getIdToken } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'tryout' | 'practice'>('tryout');
  const [tryOuts, setTryOuts] = useState<
    {
      id: string;
      packageJudul: string;
      totalSkor: number;
      lulusPassingGrade: boolean;
      createdAtText: string;
      createdAtSec: number;
    }[]
  >([]);
  const [practices, setPractices] = useState<UserStudyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailData, setDetailData] = useState<PracticeSessionDetailResponse | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [toSnap, prSnap] = await Promise.all([
          getDocs(query(collection(db, 'tryOutResults'), where('userId', '==', uid!), limit(50))),
          getDocs(
            query(
              collection(db, 'users', uid!, 'practiceHistory'),
              where('userId', '==', uid!),
              limit(50)
            )
          ),
        ]);
        if (!active) return;

        setTryOuts(
          toSnap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                packageJudul: String(data.packageJudul ?? 'Try Out'),
                totalSkor: Number(data.totalSkor ?? 0),
                lulusPassingGrade: Boolean(data.lulusPassingGrade ?? false),
                createdAtText: formatJakartaDateTime(data.createdAt?.toDate?.() ?? new Date()),
                createdAtSec: data.createdAt?.seconds ?? 0,
              };
            })
            .sort((a, b) => b.createdAtSec - a.createdAtSec)
        );

        setPractices(
          prSnap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                judul: String(data.judul ?? 'Latihan Harian'),
                kategori: String(data.kategori ?? 'LATIHAN_HARIAN'),
                topic: String(data.topic ?? ''),
                catatan: String(data.catatan ?? ''),
                status: String(data.status ?? 'selesai'),
                srStage: 0,
                createdAtText: formatJakartaDateTime(data.createdAt?.toDate?.() ?? new Date()),
                createdAtSec: data.createdAt?.seconds ?? 0,
              };
            })
            .sort((a, b) => b.createdAtSec - a.createdAtSec)
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'riwayat');
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid]);

  const handleOpenPracticeDetail = async (sessionId: string) => {
    setLoadingDetailId(sessionId);
    setDetailError(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/practice/session-detail/${encodeURIComponent(sessionId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await resp.json().catch(() => ({}))) as Partial<PracticeSessionDetailResponse> & {
        error?: string;
      };
      if (!resp.ok || !payload.session || !payload.items) {
        throw new Error(payload.error ?? 'Gagal memuat rincian sesi.');
      }
      setDetailData({ session: payload.session, items: payload.items });
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Gagal memuat detail sesi latihan.');
    } finally {
      setLoadingDetailId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Riwayat Permanen Belajar &amp; Try Out</h2>
            <p className="text-xs text-slate-500">
              Telusuri seluruh riwayat Try Out CAT dan detail tiap butir soal Latihan Harian Anda.
            </p>
          </div>
        </div>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab('tryout')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 ${
              tab === 'tryout' ? 'bg-[#16365C] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Timer className="w-3.5 h-3.5" /> Try Out ({tryOuts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('practice')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 ${
              tab === 'practice' ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BookOpenCheck className="w-3.5 h-3.5" /> Latihan Harian ({practices.length})
          </button>
        </div>
      </div>

      {detailError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {detailError}
        </div>
      )}

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat riwayat...</div>
        ) : tab === 'tryout' ? (
          tryOuts.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Belum ada riwayat Try Out CAT.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {tryOuts.map((to) => (
                <div key={to.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold">{to.packageJudul}</div>
                    <div className="text-xs text-slate-500 font-mono-tabular">
                      {to.createdAtText} · Skor: {to.totalSkor} ·{' '}
                      {to.lulusPassingGrade ? 'Lulus PG' : 'Belum Lulus PG'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/try-out', { state: { viewResultId: to.id } })}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Buka Analisis
                  </button>
                </div>
              ))}
            </div>
          )
        ) : practices.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada riwayat Latihan Harian.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {practices.map((pr) => (
              <div key={pr.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold">{pr.judul}</div>
                  <div className="text-xs text-slate-500">
                    {pr.topic} · {pr.catatan} · {pr.createdAtText}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={loadingDetailId === pr.id}
                  onClick={() => void handleOpenPracticeDetail(pr.id)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:border-[#2563EB] shrink-0"
                >
                  {loadingDetailId === pr.id ? 'Memuat...' : 'Detail Sesi'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {detailData && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">{detailData.session.title}</h3>
                <p className="text-xs text-slate-500 font-mono-tabular">
                  {detailData.session.dateKey} · {detailData.session.totalQuestions} soal · Durasi aktif{' '}
                  {Math.floor(detailData.session.elapsedActiveSec / 60)}m{' '}
                  {detailData.session.elapsedActiveSec % 60}d
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                aria-label="Tutup rincian"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {detailData.items.map((item) => (
                <div
                  key={item.questionId}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold font-mono-tabular">
                      No. {item.number} · {item.category}
                      {item.topic ? ` (${item.topic})` : ''}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        item.isCorrect
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {item.isCorrect ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      Jawaban: {item.selectedAnswer || '-'} · Kunci: {item.correctAnswer} · Skor{' '}
                      {item.scoreEarned} · {item.activeDurationSec} dtk
                    </span>
                  </div>
                  {item.questionText && (
                    <div className="text-sm text-slate-900 dark:text-slate-100">
                      <MathText text={item.questionText} />
                      <QuestionImagePreview url={item.questionImage} />
                    </div>
                  )}
                  {item.explanation && (
                    <div className="p-3 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs">
                      <span className="font-bold text-[#16365C] dark:text-blue-300">Pembahasan: </span>
                      <MathText text={item.explanation} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface PackageOption {
  id: string;
  judul: string;
}

interface LeaderboardDisplayRow {
  uid: string;
  username: string;
  targetInstansi: string;
  score: number;
  attemptsCount: number;
  bestDurationSec?: number;
}

function formatDurationMMSS(totalSec?: number): string {
  if (totalSec === undefined || !Number.isFinite(totalSec)) return '-';
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LeaderboardPage() {
  const { firebaseUser, profile, getIdToken, refreshSession } = useAuth();
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [selectedPkgId, setSelectedPkgId] = useState<string>('ALL');
  const [rows, setRows] = useState<LeaderboardDisplayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [consentValue, setConsentValue] = useState<boolean>(Boolean(profile?.leaderboardConsent));
  const [updatingConsent, setUpdatingConsent] = useState(false);
  const [consentMessage, setConsentMessage] = useState<string | null>(null);

  useEffect(() => {
    setConsentValue(Boolean(profile?.leaderboardConsent));
  }, [profile?.leaderboardConsent]);

  useEffect(() => {
    let active = true;
    getDocs(query(collection(db, 'tryOutPackages'), where('isPublished', '==', true), limit(50)))
      .then((snap) => {
        if (!active) return;
        const list = snap.docs
          .map((d) => ({ id: d.id, judul: String(d.data().judul ?? 'Paket Try Out') }))
          .sort((a, b) => a.judul.localeCompare(b.judul));
        setPackages(list);
        if (list.length > 0) {
          setSelectedPkgId(list[0].id);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const loadRanking = useCallback(async () => {
    setLoading(true);
    try {
      if (selectedPkgId === 'ALL') {
        const snap = await getDocs(
          query(
            collection(db, 'leaderboard'),
            where('consentGranted', '==', true),
            limit(100)
          )
        );
        const mapped = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              uid: d.id,
              username: String(data.username ?? 'peserta'),
              targetInstansi: String(data.targetInstansi ?? ''),
              score: Number(data.totalSkorTerbaik ?? 0),
              attemptsCount: Number(data.totalTryOut ?? 0),
            };
          })
          .filter((r) => r.attemptsCount > 0)
          .sort((a, b) => b.score - a.score);
        setRows(mapped);
      } else {
        const snap = await getDocs(
          query(
            collection(db, 'leaderboardPackages'),
            where('packageId', '==', selectedPkgId),
            where('consentGranted', '==', true),
            limit(100)
          )
        );
        const mapped = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              uid: String(data.uid ?? d.id),
              username: String(data.username ?? 'peserta'),
              targetInstansi: String(data.targetInstansi ?? ''),
              score: Number(data.bestScore ?? 0),
              attemptsCount: Number(data.attemptsCount ?? 1),
              bestDurationSec: Number(data.bestDurationSec ?? 0),
            };
          })
          .sort(
            (a, b) =>
              b.score - a.score || (a.bestDurationSec ?? 99999) - (b.bestDurationSec ?? 99999)
          );
        setRows(mapped);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'leaderboard');
    } finally {
      setLoading(false);
    }
  }, [selectedPkgId]);

  useEffect(() => {
    void loadRanking();
  }, [loadRanking]);

  const handleToggleConsent = async () => {
    const next = !consentValue;
    setUpdatingConsent(true);
    setConsentMessage(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/leaderboard/consent', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ consent: next }),
      });
      if (!resp.ok) {
        const p = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(p.error ?? 'Gagal mengubah persetujuan leaderboard.');
      }
      setConsentValue(next);
      setConsentMessage(
        next
          ? 'Persetujuan aktif. Username dan skor Try Out Anda kini ditampilkan di Leaderboard.'
          : 'Persetujuan dicabut. Data Anda disembunyikan dari Leaderboard publik.'
      );
      await refreshSession();
      await loadRanking();
    } catch (err) {
      setConsentMessage(err instanceof Error ? err.message : 'Gagal memperbarui persetujuan.');
    } finally {
      setUpdatingConsent(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F59E0B] text-white flex items-center justify-center shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Leaderboard Try Out per Paket</h2>
            <p className="text-xs text-slate-500">
              Peringkat menggunakan username resmi peserta dengan persetujuan (opt-in) privasi.
            </p>
          </div>
        </div>

        <select
          value={selectedPkgId}
          onChange={(e) => setSelectedPkgId(e.target.value)}
          aria-label="Pilih Paket Try Out"
          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 min-w-[240px]"
        >
          {packages.map((p) => (
            <option key={p.id} value={p.id}>
              Paket: {p.judul}
            </option>
          ))}
          <option value="ALL">Semua Paket (Skor Tertinggi Global)</option>
        </select>
      </div>

      {/* Banner Persetujuan Privasi Leaderboard */}
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs">
          <ShieldCheck
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              consentValue ? 'text-emerald-600' : 'text-slate-400'
            }`}
          />
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">
              Status Tampil Leaderboard Anda:{' '}
              <span className={consentValue ? 'text-emerald-600' : 'text-slate-500'}>
                {consentValue ? 'Aktif (Tampil via @username)' : 'Nonaktif (Privat)'}
              </span>
            </div>
            <div className="text-slate-500">
              Hanya username dan target instansi yang ditampilkan kepada peserta lain. Nama lengkap dan email tetap dirahasiakan.
            </div>
            {consentMessage && (
              <div className="text-[#2563EB] font-medium mt-1">{consentMessage}</div>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={updatingConsent}
          onClick={() => void handleToggleConsent()}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg shrink-0 ${
            consentValue
              ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              : 'bg-[#2563EB] text-white'
          }`}
        >
          {updatingConsent
            ? 'Menyimpan...'
            : consentValue
              ? 'Sembunyikan Skor Saya'
              : 'Izinkan Tampil di Leaderboard'}
        </button>
      </div>

      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Memuat peringkat...</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada peserta yang memberikan persetujuan Leaderboard pada paket Try Out ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Peringkat</th>
                  <th className="text-left px-4 py-3">Username</th>
                  <th className="text-left px-4 py-3">Target Instansi</th>
                  <th className="text-right px-4 py-3">Percobaan</th>
                  {selectedPkgId !== 'ALL' && (
                    <th className="text-right px-4 py-3">Durasi Terbaik</th>
                  )}
                  <th className="text-right px-4 py-3">Skor Terbaik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rows.map((r, idx) => {
                  const isMe = r.uid === firebaseUser?.uid;
                  return (
                    <tr key={`${r.uid}_${idx}`} className={isMe ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''}>
                      <td className="px-4 py-3 font-mono-tabular font-bold">#{idx + 1}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          @{r.username}{' '}
                          {isMe && <span className="text-xs text-[#2563EB]">(Anda)</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {r.targetInstansi || '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                        {r.attemptsCount}x
                      </td>
                      {selectedPkgId !== 'ALL' && (
                        <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                          {formatDurationMMSS(r.bestDurationSec)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right font-mono-tabular font-bold text-[#16365C] dark:text-blue-300">
                        {r.score}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
