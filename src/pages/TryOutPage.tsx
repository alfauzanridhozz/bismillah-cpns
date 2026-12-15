import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Play,
  RotateCcw,
  Send,
  Timer,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DemoNoticeBar } from '../components/DemoNoticeBar';
import { MathText, QuestionImagePreview } from '../components/MathText';
import { QuestionReportModal } from '../components/QuestionReportModal';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useBackendHealth } from '../utils/backendStatus';
import { CPNS_PASSING_GRADES, formatJakartaDateTime } from '../utils/cpnsRules';
import {
  DEMO_QUESTIONS,
  DEMO_TRYOUT_PACKAGES,
  gradeDemoTryOutAttempt,
  type DemoTryOutDetailResult,
} from '../utils/demoData';
import {
  loadDemoSnapshot,
  recordDemoTryOutCompletion,
  resetDemoSnapshot,
} from '../utils/demoStore';
import type { AnswerOption, ExamType } from '../utils/questionImport';

interface TryOutPkg {
  id: string;
  judul: string;
  deskripsi: string;
  examType: ExamType;
  packageMode: 'fixed' | 'random';
  durasiMenit: number;
  jumlahSoal: number;
  jadwalMulai: string;
  jadwalSelesai: string;
  maxAttempts: number;
  showExplanation: boolean;
  enableLeaderboard: boolean;
  composition: { category: string; count: number }[];
  isDemo?: boolean;
}

interface ActiveAttempt {
  id: string;
  packageId: string;
  packageJudul: string;
  examType: ExamType;
  durasiMenit: number;
  startedAtMs: number;
  serverDeadlineMs: number;
  questionIds: string[];
  answers: Record<string, string>;
  flaggedIds: string[];
  currentIndex: number;
  isDemoAttempt?: boolean;
}

interface CatQuestion {
  questionId: string;
  examType: ExamType;
  category: string;
  topic: string;
  questionText: string;
  questionImage: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
}

interface TryOutResultSummary {
  id: string;
  packageId: string;
  packageJudul: string;
  examType: string;
  skorTWK: number;
  skorTIU: number;
  skorTKP: number;
  skorSKB: number;
  totalSkor: number;
  lulusPassingGrade: boolean;
  durasiDetik: number;
  totalSoal: number;
  totalBenar: number;
  totalSalah: number;
  totalKosong: number;
  categoryBreakdown: {
    category: string;
    totalQuestions: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    score: number;
    maxScore: number;
    passingGrade: number | null;
    passed: boolean | null;
  }[];
  wrongQuestionIds: string[];
  isDemoResult?: boolean;
}

interface ResultDetailPayload {
  result: TryOutResultSummary;
  showExplanation: boolean;
  items: {
    number: number;
    questionId: string;
    category: string;
    topic: string;
    questionText: string;
    questionImage: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    optionE: string;
    selectedAnswer: string;
    correctAnswer: string;
    scoreEarned: number;
    isCorrect: boolean;
    explanation: string;
  }[];
}

function formatHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function mapDemoPackages(): TryOutPkg[] {
  return DEMO_TRYOUT_PACKAGES.map((pkg) => ({
    id: pkg.id,
    judul: pkg.judul,
    deskripsi: pkg.deskripsi,
    examType: pkg.examType,
    packageMode: 'fixed',
    durasiMenit: pkg.durasiMenit,
    jumlahSoal: pkg.jumlahSoal,
    jadwalMulai: '',
    jadwalSelesai: '',
    maxAttempts: pkg.maxAttempts,
    showExplanation: pkg.showExplanation,
    enableLeaderboard: false,
    composition: [],
    isDemo: true,
  }));
}

export function TryOutPage({ forceDemo = false }: { forceDemo?: boolean }) {
  const { firebaseUser, profile, platformSettings, getIdToken } = useAuth();
  const backendHealth = useBackendHealth();
  const location = useLocation();
  const navigate = useNavigate();

  const [manualDemoMode, setManualDemoMode] = useState<boolean | null>(forceDemo ? true : null);
  const [firestorePackages, setFirestorePackages] = useState<TryOutPkg[]>([]);
  const [attemptsByPkg, setAttemptsByPkg] = useState<
    Record<string, { submitted: number; inProgressId: string | null }>
  >({});
  const [firestoreResults, setFirestoreResults] = useState<TryOutResultSummary[]>([]);
  const [demoResults, setDemoResults] = useState<TryOutResultSummary[]>([]);
  const [demoDetailsMap, setDemoDetailsMap] = useState<Record<string, DemoTryOutDetailResult>>({});
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Active CAT Session
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttempt | null>(null);
  const [catQuestions, setCatQuestions] = useState<CatQuestion[]>([]);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [reportQId, setReportQId] = useState<string | null>(null);

  // Result View
  const [resultView, setResultView] = useState<ResultDetailPayload | null>(null);

  const autoSubmittedRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);

  const isDemoActive = useMemo(() => {
    if (forceDemo || !firebaseUser) return true;
    if (manualDemoMode !== null) return manualDemoMode;
    if (firestorePackages.length === 0) return true;
    if (backendHealth.checked && !backendHealth.adminSdkConfigured) return true;
    return false;
  }, [
    backendHealth.adminSdkConfigured,
    backendHealth.checked,
    firebaseUser,
    firestorePackages.length,
    forceDemo,
    manualDemoMode,
  ]);

  const hydrateDemoLobby = useCallback(() => {
    const snap = loadDemoSnapshot();
    const mapped: TryOutResultSummary[] = snap.tryOuts.map((t) => ({
      id: t.id,
      packageId: t.packageId,
      packageJudul: t.packageJudul,
      examType: t.examType,
      skorTWK: t.skorTWK,
      skorTIU: t.skorTIU,
      skorTKP: t.skorTKP,
      skorSKB: t.skorSKB,
      totalSkor: t.totalSkor,
      lulusPassingGrade: t.lulusPassingGrade,
      durasiDetik: t.durasiDetik,
      totalSoal: t.totalSoal,
      totalBenar: t.totalBenar,
      totalSalah: t.totalSalah,
      totalKosong: t.totalKosong,
      categoryBreakdown: (t.categoryBreakdown ?? []).map((cb) => ({
        ...cb,
        passingGrade:
          cb.category === 'TWK'
            ? CPNS_PASSING_GRADES.TWK
            : cb.category === 'TIU'
              ? CPNS_PASSING_GRADES.TIU
              : cb.category === 'TKP'
                ? CPNS_PASSING_GRADES.TKP
                : null,
        passed:
          cb.category === 'TWK'
            ? cb.score >= CPNS_PASSING_GRADES.TWK
            : cb.category === 'TIU'
              ? cb.score >= CPNS_PASSING_GRADES.TIU
              : cb.category === 'TKP'
                ? cb.score >= CPNS_PASSING_GRADES.TKP
                : null,
      })),
      wrongQuestionIds: snap.tryOutDetails[t.id]?.result.wrongQuestionIds ?? [],
      isDemoResult: true,
    }));
    setDemoResults(mapped);
    setDemoDetailsMap(snap.tryOutDetails ?? {});
  }, []);

  const loadLobby = useCallback(async () => {
    if (forceDemo || !firebaseUser) {
      setLoading(true);
      hydrateDemoLobby();
      setLoading(false);
      return;
    }

    const uid = firebaseUser.uid;
    setLoading(true);
    setError(null);
    try {
      const [pkgSnap, attSnap, resSnap] = await Promise.all([
        getDocs(query(collection(db, 'tryOutPackages'), where('isPublished', '==', true), limit(50))),
        getDocs(query(collection(db, 'tryOutAttempts'), where('userId', '==', uid), limit(200))),
        getDocs(query(collection(db, 'tryOutResults'), where('userId', '==', uid), limit(50))),
      ]);

      setFirestorePackages(
        pkgSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            judul: String(data.judul ?? ''),
            deskripsi: String(data.deskripsi ?? ''),
            examType: (String(data.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
            packageMode: data.packageMode === 'fixed' ? 'fixed' : 'random',
            durasiMenit: Number(data.durasiMenit ?? 100),
            jumlahSoal: Number(data.jumlahSoal ?? 0),
            jadwalMulai: String(data.jadwalMulai ?? ''),
            jadwalSelesai: String(data.jadwalSelesai ?? ''),
            maxAttempts: Number(data.maxAttempts ?? 1),
            showExplanation: Boolean(data.showExplanation ?? true),
            enableLeaderboard: Boolean(data.enableLeaderboard ?? true),
            composition: Array.isArray(data.composition)
              ? (data.composition as { category: string; count: number }[])
              : [],
          };
        })
      );

      const attMap: Record<string, { submitted: number; inProgressId: string | null }> = {};
      attSnap.docs.forEach((d) => {
        const data = d.data();
        const pkgId = String(data.packageId ?? '');
        if (!pkgId) return;
        const entry = attMap[pkgId] ?? { submitted: 0, inProgressId: null };
        if (data.status === 'submitted') {
          entry.submitted += 1;
        } else if (data.status === 'in_progress') {
          entry.inProgressId = d.id;
        }
        attMap[pkgId] = entry;
      });
      setAttemptsByPkg(attMap);

      const resList = resSnap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TryOutResultSummary, 'id'>),
          createdAtSec: d.data().createdAt?.seconds ?? 0,
        }))
        .sort((a, b) => b.createdAtSec - a.createdAtSec);
      setFirestoreResults(resList);
      hydrateDemoLobby();
    } catch (err) {
      setError('Gagal memuat daftar paket Try Out.');
      handleFirestoreError(err, OperationType.LIST, 'try_out_lobby');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, forceDemo, hydrateDemoLobby]);

  useEffect(() => {
    void loadLobby();
  }, [loadLobby]);

  const packages = useMemo(() => {
    if (isDemoActive) return mapDemoPackages();
    return firestorePackages;
  }, [firestorePackages, isDemoActive]);

  const recentResults = useMemo(() => {
    if (isDemoActive) return demoResults;
    return firestoreResults;
  }, [demoResults, firestoreResults, isDemoActive]);

  const openResultById = useCallback(
    async (resultId: string) => {
      setError(null);
      if (demoDetailsMap[resultId]) {
        const d = demoDetailsMap[resultId];
        setResultView({
          result: { ...d.result, isDemoResult: true },
          showExplanation: d.showExplanation,
          items: d.items,
        });
        return;
      }

      const demoSummary = demoResults.find((r) => r.id === resultId);
      if (demoSummary) {
        setResultView({
          result: { ...demoSummary, isDemoResult: true },
          showExplanation: false,
          items: [],
        });
        return;
      }

      if (!firebaseUser) return;
      try {
        const token = await getIdToken();
        const resp = await fetch(`/api/tryout/result/${encodeURIComponent(resultId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = (await resp.json().catch(() => ({}))) as ResultDetailPayload & {
          error?: string;
        };
        if (!resp.ok || !payload.result) {
          throw new Error(payload.error ?? 'Gagal memuat hasil Try Out.');
        }
        setResultView(payload);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membuka hasil Try Out.');
      }
    },
    [demoDetailsMap, demoResults, firebaseUser, getIdToken]
  );

  // Support opening result directly from Riwayat navigation state
  useEffect(() => {
    const state = location.state as { viewResultId?: string } | null;
    if (state?.viewResultId) {
      void openResultById(state.viewResultId);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate, openResultById]);

  const handleStartOrResume = async (packageId: string) => {
    setStartingId(packageId);
    setError(null);
    autoSubmittedRef.current = false;

    const demoPkg = DEMO_TRYOUT_PACKAGES.find((p) => p.id === packageId);
    if (demoPkg) {
      const nowMs = Date.now();
      const qMap = new Map(DEMO_QUESTIONS.map((q) => [q.questionId, q]));
      const qs: CatQuestion[] = demoPkg.questionIds
        .map((id) => qMap.get(id))
        .filter((q): q is NonNullable<typeof q> => Boolean(q))
        .map((q) => ({
          questionId: q.questionId,
          examType: q.examType,
          category: q.category,
          topic: q.topic,
          questionText: q.questionText,
          questionImage: q.questionImage,
          optionA: q.optionA,
          optionB: q.optionB,
          optionC: q.optionC,
          optionD: q.optionD,
          optionE: q.optionE,
        }));

      const attempt: ActiveAttempt = {
        id: `demo_to_att_${Date.now().toString(36)}`,
        packageId: demoPkg.id,
        packageJudul: demoPkg.judul,
        examType: demoPkg.examType,
        durasiMenit: demoPkg.durasiMenit,
        startedAtMs: nowMs,
        serverDeadlineMs: nowMs + demoPkg.durasiMenit * 60_000,
        questionIds: qs.map((q) => q.questionId),
        answers: {},
        flaggedIds: [],
        currentIndex: 0,
        isDemoAttempt: true,
      };
      setClockOffsetMs(0);
      setRemainingSec(demoPkg.durasiMenit * 60);
      setActiveAttempt(attempt);
      setCatQuestions(qs);
      setResultView(null);
      setStartingId(null);
      return;
    }

    try {
      const token = await getIdToken();
      const resp = await fetch('/api/tryout/start', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ packageId }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        serverNowMs?: number;
        attempt?: ActiveAttempt;
        questions?: CatQuestion[];
        error?: string;
      };
      if (!resp.ok || !payload.attempt || !payload.questions) {
        throw new Error(payload.error ?? 'Gagal memulai sesi Try Out.');
      }

      const serverNow = Number(payload.serverNowMs ?? Date.now());
      const offset = serverNow - Date.now();
      setClockOffsetMs(offset);
      setRemainingSec(
        Math.max(0, Math.floor((payload.attempt.serverDeadlineMs - (Date.now() + offset)) / 1000))
      );
      setActiveAttempt({
        ...payload.attempt,
        answers: payload.attempt.answers ?? {},
        flaggedIds: payload.attempt.flaggedIds ?? [],
        currentIndex: Number(payload.attempt.currentIndex ?? 0),
      });
      setCatQuestions(payload.questions);
      setResultView(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai Try Out.');
    } finally {
      setStartingId(null);
    }
  };

  const persistAttemptState = useCallback(
    (nextAnswers: Record<string, string>, nextFlags: string[], nextIdx: number) => {
      if (!activeAttempt || activeAttempt.isDemoAttempt || !firebaseUser) return;
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = window.setTimeout(() => {
        void updateDoc(doc(db, 'tryOutAttempts', activeAttempt.id), {
          answers: nextAnswers,
          flaggedIds: nextFlags,
          currentIndex: nextIdx,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }, 250);
    },
    [activeAttempt, firebaseUser]
  );

  const handleSubmitTryOut = useCallback(async () => {
    if (!activeAttempt || submitting) return;
    setSubmitting(true);
    setConfirmFinishOpen(false);
    setError(null);

    try {
      if (activeAttempt.isDemoAttempt) {
        const demoPkg =
          DEMO_TRYOUT_PACKAGES.find((p) => p.id === activeAttempt.packageId) ??
          DEMO_TRYOUT_PACKAGES[0];
        const durasiDetik = Math.max(
          1,
          Math.floor((Date.now() - activeAttempt.startedAtMs) / 1000)
        );
        const resultId = `demo_to_res_${Date.now().toString(36)}`;
        const detail = gradeDemoTryOutAttempt({
          resultId,
          pkg: demoPkg,
          answers: activeAttempt.answers,
          durasiDetik,
        });
        recordDemoTryOutCompletion(detail);
        hydrateDemoLobby();
        setActiveAttempt(null);
        setCatQuestions([]);
        setResultView({
          result: { ...detail.result, isDemoResult: true },
          showExplanation: detail.showExplanation,
          items: detail.items,
        });
        return;
      }

      const token = await getIdToken();
      const resp = await fetch('/api/tryout/submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          attemptId: activeAttempt.id,
          answers: activeAttempt.answers,
          flaggedIds: activeAttempt.flaggedIds,
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        resultId?: string;
        error?: string;
      };
      if (!resp.ok || !payload.resultId) {
        throw new Error(payload.error ?? 'Gagal mengumpulkan Try Out.');
      }
      setActiveAttempt(null);
      setCatQuestions([]);
      await Promise.all([openResultById(payload.resultId), loadLobby()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim jawaban Try Out.');
    } finally {
      setSubmitting(false);
    }
  }, [activeAttempt, getIdToken, hydrateDemoLobby, loadLobby, openResultById, submitting]);

  // Countdown CAT (no pause, auto-submit on expiry)
  useEffect(() => {
    if (!activeAttempt) return;
    const timer = window.setInterval(() => {
      const nowServerMs = Date.now() + clockOffsetMs;
      const secLeft = Math.max(0, Math.floor((activeAttempt.serverDeadlineMs - nowServerMs) / 1000));
      setRemainingSec(secLeft);
      if (secLeft <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmitTryOut();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeAttempt, clockOffsetMs, handleSubmitTryOut]);

  // =====================================
  // RENDER: RESULT VIEW
  // =====================================
  if (resultView) {
    const { result, showExplanation, items } = resultView;
    const chartData = result.categoryBreakdown.map((c) => ({
      kategori: c.category,
      Skor: c.score,
      Target:
        c.category === 'TWK'
          ? profile?.targetSkorTWK ?? c.passingGrade ?? platformSettings.passingGradeTWK
          : c.category === 'TIU'
            ? profile?.targetSkorTIU ?? c.passingGrade ?? platformSettings.passingGradeTIU
            : c.category === 'TKP'
              ? profile?.targetSkorTKP ?? c.passingGrade ?? platformSettings.passingGradeTKP
              : c.maxScore,
    }));

    return (
      <div className="space-y-6">
        {result.isDemoResult && (
          <DemoNoticeBar
            title="Hasil Try Out Demo"
            description="Penilaian Try Out ini dihitung secara lokal menggunakan paket contoh (Demo) dan telah tercatat di Dashboard & Statistik Demo Anda."
            isDemoActive
          />
        )}

        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setResultView(null)}
                className="text-xs font-semibold text-[#2563EB] inline-flex items-center gap-1 hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Daftar Try Out
              </button>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Hasil Try Out: {result.packageJudul}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                  result.lulusPassingGrade
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[#F59E0B]'
                }`}
              >
                {result.lulusPassingGrade ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {result.lulusPassingGrade ? 'Memenuhi Ambang Batas' : 'Belum Memenuhi Ambang Batas'}
                </span>
              </span>

              {result.wrongQuestionIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    navigate(forceDemo ? '/demo/latihan-harian' : '/latihan-harian', {
                      state: {
                        retryQuestionIds: result.wrongQuestionIds,
                        retryTitle: `Latihan Ulang Soal Salah (${result.packageJudul})`,
                      },
                    })
                  }
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Latihan Ulang {result.wrongQuestionIds.length} Soal Salah</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
            <div className="p-3.5 rounded-lg bg-[#16365C] text-white">
              <div className="text-xs text-blue-200">Total Skor</div>
              <div className="text-2xl font-bold font-mono-tabular">{result.totalSkor}</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Benar</div>
              <div className="text-xl font-bold font-mono-tabular text-emerald-600">
                {result.totalBenar}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Salah</div>
              <div className="text-xl font-bold font-mono-tabular text-red-600">
                {result.totalSalah}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Kosong</div>
              <div className="text-xl font-bold font-mono-tabular">{result.totalKosong}</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Durasi</div>
              <div className="text-xl font-bold font-mono-tabular">
                {formatHms(result.durasiDetik)}
              </div>
            </div>
          </div>
        </div>

        {/* Category Breakdown & Target Comparison */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold">Rincian Skor vs Ambang Batas &amp; Target</h3>
            <div className="space-y-3">
              {result.categoryBreakdown.map((c) => {
                const userTarget =
                  c.category === 'TWK'
                    ? profile?.targetSkorTWK
                    : c.category === 'TIU'
                      ? profile?.targetSkorTIU
                      : c.category === 'TKP'
                        ? profile?.targetSkorTKP
                        : null;
                return (
                  <div
                    key={c.category}
                    className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-bold text-sm">{c.category}</span>
                      <span className="font-mono-tabular font-bold">
                        {c.score} / {c.maxScore}
                        {c.passingGrade !== null && ` (PG ${c.passingGrade})`}
                        {userTarget ? ` · Target ${userTarget}` : ''}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono-tabular">
                      Benar {c.correctCount} · Salah {c.wrongCount} · Kosong {c.blankCount} dari{' '}
                      {c.totalQuestions} soal
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="text-sm font-bold mb-4">Perbandingan Skor &amp; Target</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                  <XAxis dataKey="kategori" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="Skor" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Target" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>

        {/* Pembahasan (hanya jika diizinkan paket) */}
        <section className="space-y-4">
          <h3 className="text-base font-bold">Pembahasan Soal</h3>
          {items.length === 0 ? (
            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs text-slate-500">
              {showExplanation
                ? 'Rincian per butir soal tersedia setelah Anda menyelesaikan simulasi Try Out baru pada sesi ini.'
                : 'Pembahasan per butir soal tidak ditampilkan untuk ringkasan riwayat ini.'}
            </div>
          ) : !showExplanation ? (
            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-xs text-slate-500">
              Admin menonaktifkan tampilan kunci jawaban &amp; pembahasan untuk paket Try Out ini.
            </div>
          ) : (
            items.map((it) => (
              <div
                key={it.questionId}
                className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    <span className="font-mono-tabular">No. {it.number}</span> · {it.category}
                    {it.topic ? ` (${it.topic})` : ''}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 font-semibold font-mono-tabular ${
                      it.isCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {it.isCorrect ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      Jawaban: {it.selectedAnswer || '-'} · Kunci: {it.correctAnswer} · Poin{' '}
                      {it.scoreEarned}
                    </span>
                  </span>
                </div>
                <div className="text-sm leading-relaxed">
                  <MathText text={it.questionText} />
                  <QuestionImagePreview url={it.questionImage} />
                </div>
                {it.explanation && (
                  <div className="p-3.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs">
                    <div className="font-bold text-[#16365C] dark:text-blue-300 mb-1">
                      Pembahasan:
                    </div>
                    <MathText text={it.explanation} />
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      </div>
    );
  }

  // =====================================
  // RENDER: ACTIVE CAT RUNNER (NO PAUSE)
  // =====================================
  if (activeAttempt && catQuestions.length > 0) {
    const q = catQuestions[activeAttempt.currentIndex] ?? catQuestions[0];
    const selectedOpt = activeAttempt.answers[q.questionId] ?? '';
    const isFlagged = activeAttempt.flaggedIds.includes(q.questionId);
    const answeredCount = Object.keys(activeAttempt.answers).length;
    const isUrgent = remainingSec <= 180;

    return (
      <div className="space-y-4">
        <div className="bg-[#16365C] text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-blue-200">
              Simulasi CAT Berjalan (Tanpa Jeda){activeAttempt.isDemoAttempt ? ' · Mode Demo' : ''}
            </div>
            <div className="text-sm font-bold">{activeAttempt.packageJudul}</div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`px-3.5 py-2 rounded-lg font-mono-tabular text-sm font-bold flex items-center gap-2 ${
                isUrgent ? 'bg-red-600 text-white' : 'bg-white/10 text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{formatHms(remainingSec)}</span>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmFinishOpen(true)}
              className="px-4 py-2 rounded-lg bg-[#F59E0B] hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Mengirim...' : 'Selesai Ujian'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded bg-[#16365C] text-white font-bold font-mono-tabular">
                  Soal {activeAttempt.currentIndex + 1} / {catQuestions.length}
                </span>
                <span className="font-semibold text-[#2563EB] dark:text-blue-400">
                  {q.category}
                </span>
                {q.topic && (
                  <>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">{q.topic}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const exists = activeAttempt.flaggedIds.includes(q.questionId);
                    const nextFlags = exists
                      ? activeAttempt.flaggedIds.filter((id) => id !== q.questionId)
                      : [...activeAttempt.flaggedIds, q.questionId];
                    setActiveAttempt({ ...activeAttempt, flaggedIds: nextFlags });
                    persistAttemptState(
                      activeAttempt.answers,
                      nextFlags,
                      activeAttempt.currentIndex
                    );
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 ${
                    isFlagged
                      ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" /> Ragu-ragu
                </button>
                {firebaseUser && !activeAttempt.isDemoAttempt && (
                  <button
                    type="button"
                    onClick={() => setReportQId(q.questionId)}
                    title="Laporkan Soal"
                    aria-label="Laporkan Soal"
                    className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
                  </button>
                )}
              </div>
            </div>

            <div className="text-sm sm:text-base leading-relaxed">
              <MathText text={q.questionText} />
              <QuestionImagePreview url={q.questionImage} />
            </div>

            <div className="space-y-2.5">
              {(['A', 'B', 'C', 'D', 'E'] as AnswerOption[]).map((opt) => {
                const text = q[`option${opt}` as keyof CatQuestion] as string;
                if (!text && opt === 'E') return null;
                const isSelected = selectedOpt === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      const nextAnswers = { ...activeAttempt.answers, [q.questionId]: opt };
                      setActiveAttempt({ ...activeAttempt, answers: nextAnswers });
                      persistAttemptState(
                        nextAnswers,
                        activeAttempt.flaggedIds,
                        activeAttempt.currentIndex
                      );
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                      isSelected
                        ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {opt}
                    </span>
                    <span className="text-sm pt-0.5">
                      <MathText text={text} />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={activeAttempt.currentIndex === 0}
                onClick={() => {
                  const nextIdx = activeAttempt.currentIndex - 1;
                  setActiveAttempt({ ...activeAttempt, currentIndex: nextIdx });
                  persistAttemptState(activeAttempt.answers, activeAttempt.flaggedIds, nextIdx);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={activeAttempt.currentIndex >= catQuestions.length - 1}
                onClick={() => {
                  const nextIdx = activeAttempt.currentIndex + 1;
                  setActiveAttempt({ ...activeAttempt, currentIndex: nextIdx });
                  persistAttemptState(activeAttempt.answers, activeAttempt.flaggedIds, nextIdx);
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-40"
              >
                Simpan &amp; Lanjutkan
              </button>
            </div>
          </div>

          <aside className="lg:col-span-4 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Navigasi Nomor CAT</span>
              <span className="font-mono-tabular text-[#2563EB]">
                {answeredCount}/{catQuestions.length} Terjawab
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5 max-h-80 overflow-y-auto pr-1">
              {catQuestions.map((item, idx) => {
                const answered = Boolean(activeAttempt.answers[item.questionId]);
                const flagged = activeAttempt.flaggedIds.includes(item.questionId);
                const isCurrent = idx === activeAttempt.currentIndex;
                return (
                  <button
                    key={item.questionId}
                    type="button"
                    onClick={() => {
                      setActiveAttempt({ ...activeAttempt, currentIndex: idx });
                      persistAttemptState(activeAttempt.answers, activeAttempt.flaggedIds, idx);
                    }}
                    className={`h-8 rounded-lg text-xs font-mono-tabular font-bold border ${
                      isCurrent
                        ? 'ring-2 ring-[#2563EB] border-[#2563EB]'
                        : 'border-slate-200 dark:border-slate-700'
                    } ${
                      flagged
                        ? 'bg-amber-400 text-slate-900'
                        : answered
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] text-slate-500 space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Terjawab
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Ragu-ragu
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-slate-200 dark:bg-slate-800 inline-block" />{' '}
                Belum dijawab
              </div>
            </div>
          </aside>
        </div>

        {confirmFinishOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <h3 className="text-base font-bold">Kumpulkan Simulasi CAT?</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Anda telah menjawab{' '}
                <strong className="font-mono-tabular">
                  {answeredCount} dari {catQuestions.length}
                </strong>{' '}
                soal. Setelah dikumpulkan, skor langsung dihitung dan sesi ini tidak dapat diubah
                kembali.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmFinishOpen(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Kembali Mengerjakan
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitTryOut()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white"
                >
                  {submitting ? 'Memproses Skor...' : 'Ya, Kumpulkan Sekarang'}
                </button>
              </div>
            </div>
          </div>
        )}

        {reportQId && (
          <QuestionReportModal questionId={reportQId} onClose={() => setReportQId(null)} />
        )}
      </div>
    );
  }

  // =====================================
  // RENDER: TRY OUT LOBBY
  // =====================================
  return (
    <div className="space-y-6">
      {(isDemoActive || (firebaseUser && !backendHealth.adminSdkConfigured)) && (
        <DemoNoticeBar
          title={isDemoActive ? 'Mode Demo · Simulasi CAT' : 'Paket Try Out Firebase'}
          description={
            isDemoActive
              ? 'Menampilkan paket simulasi Try Out CAT contoh (Demo) dengan penilaian lokal agar alur ujian, timer, grafik target, dan pembahasan tetap dapat diuji sebelum Admin SDK dikonfigurasi.'
              : 'Menggunakan paket Try Out terbit di Firestore.'
          }
          canSwitchToLive={Boolean(firebaseUser && !forceDemo && firestorePackages.length > 0)}
          isDemoActive={isDemoActive}
          onToggleDemo={(val) => setManualDemoMode(val)}
          onResetDemo={() => {
            resetDemoSnapshot();
            hydrateDemoLobby();
          }}
        />
      )}

      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#16365C] text-white flex items-center justify-center shrink-0">
          <Timer className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Simulasi Try Out CAT CPNS{isDemoActive ? ' (Demo)' : ''}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Countdown waktu ujian tanpa jeda, navigasi nomor CAT, dan analisis passing grade subtes.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          Memuat paket Try Out...
        </div>
      ) : packages.length === 0 ? (
        <div className="bg-white dark:bg-[#111C2E] border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold">Belum ada paket Try Out yang dipublikasikan</p>
          <p className="text-xs text-slate-500">
            Admin dapat membuat dan menerbitkan paket Try Out melalui menu Paket Try Out.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {packages.map((pkg) => {
            const info = pkg.isDemo
              ? { submitted: 0, inProgressId: null }
              : attemptsByPkg[pkg.id] ?? { submitted: 0, inProgressId: null };
            const limitReached =
              !pkg.isDemo && pkg.maxAttempts > 0 && info.submitted >= pkg.maxAttempts && !info.inProgressId;

            return (
              <div
                key={pkg.id}
                className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#16365C] dark:text-blue-300">
                      {pkg.examType}
                      {pkg.isDemo ? ' · Data Contoh (Demo)' : ''}
                    </span>
                    <span className="font-mono-tabular text-slate-500">
                      Percobaan: {info.submitted}/{pkg.maxAttempts === 0 ? '∞' : pkg.maxAttempts}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{pkg.judul}</h3>
                  {pkg.deskripsi && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{pkg.deskripsi}</p>
                  )}
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    <strong className="font-mono-tabular">{pkg.jumlahSoal}</strong> soal · Durasi{' '}
                    <strong className="font-mono-tabular">{pkg.durasiMenit} menit</strong>
                  </div>
                  {(pkg.jadwalMulai || pkg.jadwalSelesai) && (
                    <div className="text-[11px] text-slate-500">
                      Jadwal:{' '}
                      {pkg.jadwalMulai ? formatJakartaDateTime(pkg.jadwalMulai) : 'Dibuka'} –{' '}
                      {pkg.jadwalSelesai ? formatJakartaDateTime(pkg.jadwalSelesai) : 'Fleksibel'}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={startingId === pkg.id || limitReached}
                  onClick={() => void handleStartOrResume(pkg.id)}
                  className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 ${
                    info.inProgressId
                      ? 'bg-[#F59E0B] hover:bg-amber-600 text-white'
                      : 'bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-50'
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {startingId === pkg.id
                      ? 'Menyiapkan CAT...'
                      : info.inProgressId
                        ? 'Lanjutkan Sesi CAT'
                        : limitReached
                          ? 'Batas Percobaan Tercapai'
                          : 'Mulai Try Out CAT'}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {recentResults.length > 0 && (
        <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-bold">
            Riwayat Hasil Try Out{isDemoActive ? ' (Demo)' : ' Anda'}
          </h3>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {recentResults.slice(0, 10).map((res) => (
              <div key={res.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {res.packageJudul}
                  </div>
                  <div className="text-slate-500 font-mono-tabular">
                    Skor: {res.totalSkor} ·{' '}
                    {res.lulusPassingGrade ? 'Memenuhi PG' : 'Belum Memenuhi PG'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void openResultById(res.id)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Lihat Analisis
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
