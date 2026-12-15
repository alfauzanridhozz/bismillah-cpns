import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Edit3,
  Eye,
  FilePlus2,
  Filter,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentSnapshot,
  type QueryConstraint,
} from 'firebase/firestore';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MathText, QuestionImagePreview } from '../../components/MathText';
import { useAuth } from '../../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  type AnswerOption,
  type DifficultyLevel,
  type ExamType,
  type QuestionStatus,
  type UsageType,
} from '../../utils/questionImport';

interface PublicQuestionItem {
  questionId: string;
  examType: ExamType;
  category: string;
  topic: string;
  subtopic: string;
  difficulty: DifficultyLevel;
  questionText: string;
  questionImage: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
  source: string;
  usageType: UsageType;
  status: QuestionStatus;
}

interface QuestionFormState extends PublicQuestionItem {
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
}

const PAGE_SIZE = 20;

const EMPTY_FORM: QuestionFormState = {
  questionId: '',
  examType: 'SKD',
  category: 'TWK',
  topic: '',
  subtopic: '',
  difficulty: 'sedang',
  questionText: '',
  questionImage: '',
  optionA: '',
  optionB: '',
  optionC: '',
  optionD: '',
  optionE: '',
  correctAnswer: 'A',
  scoreA: 5,
  scoreB: 0,
  scoreC: 0,
  scoreD: 0,
  scoreE: 0,
  explanation: '',
  source: '',
  usageType: 'both',
  status: 'published',
};

function mapDocToPublicQuestion(id: string, d: Record<string, unknown>): PublicQuestionItem {
  return {
    questionId: String(d.questionId ?? id),
    examType: (String(d.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
    category: String(d.category ?? 'TWK'),
    topic: String(d.topic ?? ''),
    subtopic: String(d.subtopic ?? ''),
    difficulty: (['mudah', 'sedang', 'sulit'].includes(String(d.difficulty))
      ? String(d.difficulty)
      : 'sedang') as DifficultyLevel,
    questionText: String(d.questionText ?? ''),
    questionImage: String(d.questionImage ?? ''),
    optionA: String(d.optionA ?? ''),
    optionB: String(d.optionB ?? ''),
    optionC: String(d.optionC ?? ''),
    optionD: String(d.optionD ?? ''),
    optionE: String(d.optionE ?? ''),
    source: String(d.source ?? ''),
    usageType: (['practice_only', 'tryout_only', 'both'].includes(String(d.usageType))
      ? String(d.usageType)
      : 'both') as UsageType,
    status: (['draft', 'published', 'archived'].includes(String(d.status))
      ? String(d.status)
      : 'published') as QuestionStatus,
  };
}

export function AdminBankSoalPage() {
  const { getIdToken } = useAuth();
  const [items, setItems] = useState<PublicQuestionItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters & Search
  const [filterExamType, setFilterExamType] = useState<'ALL' | ExamType>('ALL');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | QuestionStatus>('ALL');
  const [filterDifficulty, setFilterDifficulty] = useState<'ALL' | DifficultyLevel>('ALL');
  const [filterUsage, setFilterUsage] = useState<'ALL' | UsageType>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [availableCategories, setAvailableCategories] = useState<string[]>(['TWK', 'TIU', 'TKP']);

  // Cursor Pagination (no full collection download)
  const [cursorStack, setCursorStack] = useState<(DocumentSnapshot | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [lastVisible, setLastVisible] = useState<DocumentSnapshot | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);

  // Modals
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<QuestionFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [previewItem, setPreviewItem] = useState<QuestionFormState | null>(null);

  // Sync secrets to backend vault silently on mount & load categories
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const token = await getIdToken();
        void fetch('/api/admin/questions/sync-secrets', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => undefined);

        const catSnap = await getDocs(query(collection(db, 'materiCategories'), limit(100)));
        if (!active) return;
        const setCats = new Set<string>(['TWK', 'TIU', 'TKP']);
        catSnap.docs.forEach((d) => {
          const k = String(d.data().kategori ?? '').trim();
          if (k) setCats.add(k);
        });
        setAvailableCategories(Array.from(setCats));
      } catch {
        // Optional metadata
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [getIdToken]);

  const loadPage = useCallback(
    async (cursor: DocumentSnapshot | null, nextPageIdx: number) => {
      setLoading(true);
      setError(null);
      try {
        const trimmedSearch = appliedSearch.trim();
        const searchLower = trimmedSearch.toLowerCase();

        // Exact questionId fast lookup if user typed an ID without spaces
        if (trimmedSearch && /^[a-zA-Z0-9_-]{3,128}$/.test(trimmedSearch)) {
          const directSnap = await getDoc(doc(db, 'questions', trimmedSearch));
          if (directSnap.exists()) {
            const single = mapDocToPublicQuestion(
              directSnap.id,
              directSnap.data() as Record<string, unknown>
            );
            setItems([single]);
            setTotalCount(1);
            setHasNextPage(false);
            setLastVisible(null);
            setPageIndex(0);
            setLoading(false);
            return;
          }
        }

        // Build Firestore query without composite index requirements
        const constraints: QueryConstraint[] = [];
        let primaryWhereUsed = false;

        if (searchLower) {
          const firstToken = searchLower.split(/[^a-z0-9_-]+/g).find((t) => t.length >= 2);
          if (firstToken) {
            constraints.push(where('searchTokens', 'array-contains', firstToken));
            primaryWhereUsed = true;
          }
        }

        if (!primaryWhereUsed && filterCategory !== 'ALL') {
          constraints.push(where('category', '==', filterCategory));
          primaryWhereUsed = true;
        } else if (!primaryWhereUsed && filterStatus !== 'ALL') {
          constraints.push(where('status', '==', filterStatus));
          primaryWhereUsed = true;
        } else if (!primaryWhereUsed && filterExamType !== 'ALL') {
          constraints.push(where('examType', '==', filterExamType));
          primaryWhereUsed = true;
        } else if (!primaryWhereUsed && filterDifficulty !== 'ALL') {
          constraints.push(where('difficulty', '==', filterDifficulty));
          primaryWhereUsed = true;
        } else if (!primaryWhereUsed && filterUsage !== 'ALL') {
          constraints.push(where('usageType', '==', filterUsage));
          primaryWhereUsed = true;
        }

        const countQ = query(collection(db, 'questions'), ...constraints);
        const countSnap = await getCountFromServer(countQ);
        setTotalCount(countSnap.data().count);

        const listConstraints: QueryConstraint[] = [...constraints];
        if (!primaryWhereUsed) {
          listConstraints.push(orderBy('updatedAt', 'desc'));
        }
        if (cursor) {
          listConstraints.push(startAfter(cursor));
        }

        const hasSecondaryClientFilter =
          (filterExamType !== 'ALL' ||
            filterCategory !== 'ALL' ||
            filterStatus !== 'ALL' ||
            filterDifficulty !== 'ALL' ||
            filterUsage !== 'ALL' ||
            Boolean(searchLower)) &&
          primaryWhereUsed;

        const batchLimit = hasSecondaryClientFilter ? 60 : PAGE_SIZE + 1;
        listConstraints.push(limit(batchLimit));

        const snap = await getDocs(query(collection(db, 'questions'), ...listConstraints));
        let mapped = snap.docs.map((d) =>
          mapDocToPublicQuestion(d.id, d.data() as Record<string, unknown>)
        );

        if (hasSecondaryClientFilter) {
          mapped = mapped.filter((q) => {
            if (filterExamType !== 'ALL' && q.examType !== filterExamType) return false;
            if (filterCategory !== 'ALL' && q.category !== filterCategory) return false;
            if (filterStatus !== 'ALL' && q.status !== filterStatus) return false;
            if (filterDifficulty !== 'ALL' && q.difficulty !== filterDifficulty) return false;
            if (filterUsage !== 'ALL' && q.usageType !== filterUsage) return false;
            if (searchLower) {
              const hay = `${q.questionId} ${q.topic} ${q.subtopic} ${q.questionText} ${q.source}`.toLowerCase();
              if (!hay.includes(searchLower)) return false;
            }
            return true;
          });
        }

        const hasMore = snap.docs.length >= batchLimit;
        const displayRows = mapped.slice(0, PAGE_SIZE);
        const lastDoc =
          snap.docs.length > 0
            ? snap.docs[Math.min(snap.docs.length - 1, hasSecondaryClientFilter ? snap.docs.length - 1 : PAGE_SIZE - 1)]
            : null;

        setItems(displayRows);
        setLastVisible(lastDoc);
        setHasNextPage(hasMore);
        setPageIndex(nextPageIdx);
      } catch (err) {
        setError('Gagal memuat daftar Bank Soal.');
        handleFirestoreError(err, OperationType.LIST, 'questions');
      } finally {
        setLoading(false);
      }
    },
    [
      appliedSearch,
      filterCategory,
      filterDifficulty,
      filterExamType,
      filterStatus,
      filterUsage,
    ]
  );

  useEffect(() => {
    setCursorStack([null]);
    void loadPage(null, 0);
  }, [loadPage]);

  const handleNextPage = () => {
    if (!lastVisible || !hasNextPage) return;
    const nextStack = [...cursorStack.slice(0, pageIndex + 1), lastVisible];
    setCursorStack(nextStack);
    void loadPage(lastVisible, pageIndex + 1);
  };

  const handlePrevPage = () => {
    if (pageIndex <= 0) return;
    const prevIdx = pageIndex - 1;
    const prevCursor = cursorStack[prevIdx] ?? null;
    void loadPage(prevCursor, prevIdx);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setEditorOpen(true);
  };

  const openEditOrPreview = async (questionId: string, mode: 'edit' | 'preview') => {
    setError(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/questions/${encodeURIComponent(questionId)}/detail`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await resp.json()) as {
        question?: PublicQuestionItem;
        secret?: {
          correctAnswer?: AnswerOption;
          scoreA?: number;
          scoreB?: number;
          scoreC?: number;
          scoreD?: number;
          scoreE?: number;
          explanation?: string;
        };
        error?: string;
      };
      if (!resp.ok || !payload.question) {
        throw new Error(payload.error ?? 'Gagal memuat detail soal.');
      }

      const full: QuestionFormState = {
        ...payload.question,
        correctAnswer: payload.secret?.correctAnswer ?? 'A',
        scoreA: Number(payload.secret?.scoreA ?? 0),
        scoreB: Number(payload.secret?.scoreB ?? 0),
        scoreC: Number(payload.secret?.scoreC ?? 0),
        scoreD: Number(payload.secret?.scoreD ?? 0),
        scoreE: Number(payload.secret?.scoreE ?? 0),
        explanation: String(payload.secret?.explanation ?? ''),
      };
      if (mode === 'preview') {
        setPreviewItem(full);
      } else {
        setEditingId(questionId);
        setForm(full);
        setEditorOpen(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka detail soal.');
    }
  };

  const handleCategoryChange = (nextCat: string) => {
    setForm((prev) => {
      if (prev.examType === 'SKD' && nextCat === 'TKP') {
        return {
          ...prev,
          category: nextCat,
          scoreA: prev.scoreA || 5,
          scoreB: prev.scoreB || 4,
          scoreC: prev.scoreC || 3,
          scoreD: prev.scoreD || 2,
          scoreE: prev.scoreE || 1,
        };
      }
      return { ...prev, category: nextCat };
    });
  };

  const handleCorrectAnswerChange = (ans: AnswerOption) => {
    setForm((prev) => {
      if (prev.examType === 'SKD' && prev.category === 'TKP') {
        return { ...prev, correctAnswer: ans };
      }
      return {
        ...prev,
        correctAnswer: ans,
        scoreA: ans === 'A' ? 5 : 0,
        scoreB: ans === 'B' ? 5 : 0,
        scoreC: ans === 'C' ? 5 : 0,
        scoreD: ans === 'D' ? 5 : 0,
        scoreE: ans === 'E' ? 5 : 0,
      };
    });
  };

  const handleSaveQuestion = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const token = await getIdToken();
      const url = editingId
        ? `/api/admin/questions/${encodeURIComponent(editingId)}`
        : '/api/admin/questions';
      const method = editingId ? 'PUT' : 'POST';
      const resp = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(form),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        error?: string;
        questionId?: string;
      };
      if (!resp.ok) {
        throw new Error(payload.error ?? 'Gagal menyimpan soal.');
      }
      setNotice(
        editingId
          ? `Soal ${editingId} berhasil diperbarui.`
          : `Soal baru (${payload.questionId}) berhasil ditambahkan.`
      );
      setEditorOpen(false);
      await loadPage(cursorStack[pageIndex] ?? null, pageIndex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (questionId: string, nextStatus: QuestionStatus) => {
    setError(null);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/questions/${encodeURIComponent(questionId)}/status`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal mengubah status soal.');
      setNotice(`Status soal ${questionId} diubah menjadi ${nextStatus}.`);
      await loadPage(cursorStack[pageIndex] ?? null, pageIndex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui status.');
    }
  };

  const handleDelete = async (questionId: string) => {
    setError(null);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/admin/questions/${encodeURIComponent(questionId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal menghapus soal.');
      setNotice(`Soal ${questionId} telah dihapus.`);
      await loadPage(cursorStack[pageIndex] ?? null, pageIndex);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus soal.');
    }
  };

  const renderStatusBadge = (status: QuestionStatus) => {
    if (status === 'published') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <CheckCircle2 className="w-3 h-3" /> Published
        </span>
      );
    }
    if (status === 'archived') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <Archive className="w-3 h-3" /> Archived
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
        Draft
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Manajemen Bank Soal CPNS
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total terindeks:{' '}
              <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                {totalCount.toLocaleString('id-ID')}
              </span>{' '}
              soal · Kunci &amp; pembahasan terisolasi di server
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white flex items-center gap-2 self-start sm:self-auto"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>Tambah Soal Baru</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Filter & Search Bar */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput);
            }}
            className="flex-1 flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari questionId eksak atau kata kunci topik/teks soal..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#16365C] text-white hover:bg-[#102946]"
            >
              Cari
            </button>
            {appliedSearch && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                }}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Reset
              </button>
            )}
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> Filter:
          </span>
          <select
            aria-label="Filter tipe ujian"
            value={filterExamType}
            onChange={(e) => setFilterExamType(e.target.value as 'ALL' | ExamType)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Ujian</option>
            <option value="SKD">SKD</option>
            <option value="SKB">SKB</option>
          </select>

          <select
            aria-label="Filter kategori"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Kategori</option>
            {availableCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter kesulitan"
            value={filterDifficulty}
            onChange={(e) => setFilterDifficulty(e.target.value as 'ALL' | DifficultyLevel)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Kesulitan</option>
            <option value="mudah">Mudah</option>
            <option value="sedang">Sedang</option>
            <option value="sulit">Sulit</option>
          </select>

          <select
            aria-label="Filter penggunaan"
            value={filterUsage}
            onChange={(e) => setFilterUsage(e.target.value as 'ALL' | UsageType)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Penggunaan</option>
            <option value="both">Latihan &amp; Try Out</option>
            <option value="practice_only">Khusus Latihan</option>
            <option value="tryout_only">Khusus Try Out</option>
          </select>

          <select
            aria-label="Filter status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'ALL' | QuestionStatus)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ALL">Semua Status</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </section>

      {/* Questions Table */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Memuat halaman bank soal...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Belum ada soal yang cocok dengan filter
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tambahkan soal secara manual atau gunakan halaman Import Soal Excel/CSV.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="text-left px-4 py-3">ID &amp; Kategori</th>
                  <th className="text-left px-4 py-3">Materi &amp; Ringkasan Soal</th>
                  <th className="text-left px-4 py-3">Penggunaan</th>
                  <th className="text-left px-4 py-3">Status</th>
                  <th className="text-right px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((q) => (
                  <tr key={q.questionId} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/30">
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <div className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white">
                        {q.questionId}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-[#16365C] text-white">
                          {q.examType}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300">
                          {q.category}
                        </span>
                        <span className="text-[11px] text-slate-500 capitalize">{q.difficulty}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top max-w-md">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {q.topic || 'Tanpa Topik'}
                        {q.subtopic ? ` · ${q.subtopic}` : ''}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {q.questionText}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap text-xs text-slate-600 dark:text-slate-300">
                      {q.usageType === 'both'
                        ? 'Latihan & Try Out'
                        : q.usageType === 'practice_only'
                          ? 'Khusus Latihan'
                          : 'Khusus Try Out'}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      {renderStatusBadge(q.status)}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void openEditOrPreview(q.questionId, 'preview')}
                          title="Pratinjau Soal"
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openEditOrPreview(q.questionId, 'edit')}
                          title="Edit Soal"
                          className="p-1.5 rounded-lg text-[#2563EB] hover:bg-blue-50 dark:hover:bg-blue-950/40"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {q.status !== 'archived' ? (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(q.questionId, 'archived')}
                            title="Arsipkan Soal"
                            className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(q.questionId, 'published')}
                            title="Publikasikan Kembali"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(q.questionId)}
                          title="Hapus Permanen"
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Cursor Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>
            Halaman <strong className="font-mono-tabular">{pageIndex + 1}</strong> · Menampilkan{' '}
            <strong className="font-mono-tabular">{items.length}</strong> baris
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pageIndex === 0 || loading}
              onClick={handlePrevPage}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Sebelumnya
            </button>
            <button
              type="button"
              disabled={!hasNextPage || loading}
              onClick={handleNextPage}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1 disabled:opacity-40"
            >
              Berikutnya <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-mono-tabular text-slate-500">
                  {previewItem.questionId} · {previewItem.examType} / {previewItem.category}
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Pratinjau Soal &amp; Kunci (Admin)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-sm">
              <MathText text={previewItem.questionText} />
              <QuestionImagePreview url={previewItem.questionImage} />
            </div>

            <div className="space-y-2 text-sm">
              {(['A', 'B', 'C', 'D', 'E'] as AnswerOption[]).map((opt) => {
                const text = previewItem[`option${opt}` as keyof QuestionFormState] as string;
                if (!text && opt === 'E') return null;
                const sc = Number(previewItem[`score${opt}` as keyof QuestionFormState] ?? 0);
                const isBest = previewItem.correctAnswer === opt;
                return (
                  <div
                    key={opt}
                    className={`p-3 rounded-lg border flex items-start justify-between gap-3 ${
                      isBest
                        ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex gap-2.5">
                      <span className="font-bold">{opt}.</span>
                      <MathText text={text} />
                    </div>
                    <span className="font-mono-tabular text-xs font-semibold shrink-0 text-slate-600 dark:text-slate-300">
                      Poin: {sc}
                    </span>
                  </div>
                );
              })}
            </div>

            {previewItem.explanation && (
              <div className="p-4 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs space-y-1">
                <div className="font-bold text-[#16365C] dark:text-blue-300">Pembahasan:</div>
                <MathText text={previewItem.explanation} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-6 space-y-4 shadow-xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? `Edit Soal (${editingId})` : 'Tambah Soal Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Question ID (opsional)</label>
                  <input
                    type="text"
                    disabled={Boolean(editingId)}
                    value={form.questionId}
                    onChange={(e) => setForm({ ...form, questionId: e.target.value })}
                    placeholder="Otomatis jika kosong"
                    className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tipe Ujian</label>
                  <select
                    value={form.examType}
                    onChange={(e) => setForm({ ...form, examType: e.target.value as ExamType })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="SKD">SKD</option>
                    <option value="SKB">SKB</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kategori</label>
                  {form.examType === 'SKD' ? (
                    <select
                      value={form.category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="TWK">TWK</option>
                      <option value="TIU">TIU</option>
                      <option value="TKP">TKP</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={form.category}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      placeholder="Contoh: SKB_KESEHATAN / ANALIS"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Topik / Materi</label>
                  <input
                    type="text"
                    value={form.topic}
                    onChange={(e) => setForm({ ...form, topic: e.target.value })}
                    placeholder="Contoh: Pancasila / Silogisme"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Subtopik</label>
                  <input
                    type="text"
                    value={form.subtopic}
                    onChange={(e) => setForm({ ...form, subtopic: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kesulitan</label>
                  <select
                    value={form.difficulty}
                    onChange={(e) =>
                      setForm({ ...form, difficulty: e.target.value as DifficultyLevel })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="mudah">Mudah</option>
                    <option value="sedang">Sedang</option>
                    <option value="sulit">Sulit</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Teks Pertanyaan (mendukung rumus LaTeX `$...$` dan `$$...$$`)
                </label>
                <textarea
                  rows={4}
                  required
                  value={form.questionText}
                  onChange={(e) => setForm({ ...form, questionText: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">URL Gambar Soal (opsional)</label>
                <input
                  type="url"
                  value={form.questionImage}
                  onChange={(e) => setForm({ ...form, questionImage: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              {form.questionText && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="font-semibold text-slate-500 mb-1">Live Preview KaTeX &amp; Gambar:</div>
                  <MathText text={form.questionText} />
                  <QuestionImagePreview url={form.questionImage} />
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Pilihan Jawaban &amp; Bobot Poin</span>
                  <div className="flex items-center gap-2 text-xs">
                    <span>Kunci Terbaik:</span>
                    <select
                      value={form.correctAnswer}
                      onChange={(e) => handleCorrectAnswerChange(e.target.value as AnswerOption)}
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                    >
                      {(['A', 'B', 'C', 'D', 'E'] as AnswerOption[]).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {(['A', 'B', 'C', 'D', 'E'] as AnswerOption[]).map((opt) => {
                  const optKey = `option${opt}` as keyof QuestionFormState;
                  const scoreKey = `score${opt}` as keyof QuestionFormState;
                  return (
                    <div key={opt} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-1 text-center font-bold text-xs">{opt}</div>
                      <input
                        type="text"
                        required={opt !== 'E'}
                        value={String(form[optKey] ?? '')}
                        onChange={(e) => setForm({ ...form, [optKey]: e.target.value })}
                        placeholder={`Opsi ${opt}`}
                        className="col-span-9 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={Number(form[scoreKey] ?? 0)}
                        onChange={(e) => setForm({ ...form, [scoreKey]: Number(e.target.value) })}
                        title={`Bobot poin opsi ${opt}`}
                        className="col-span-2 px-2 py-1.5 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Pembahasan (LaTeX didukung)</label>
                <textarea
                  rows={3}
                  value={form.explanation}
                  onChange={(e) => setForm({ ...form, explanation: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Sumber / Kisi-kisi</label>
                  <input
                    type="text"
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Penggunaan</label>
                  <select
                    value={form.usageType}
                    onChange={(e) => setForm({ ...form, usageType: e.target.value as UsageType })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="both">Latihan &amp; Try Out (both)</option>
                    <option value="practice_only">Khusus Latihan (practice_only)</option>
                    <option value="tryout_only">Khusus Try Out (tryout_only)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as QuestionStatus })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Soal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
