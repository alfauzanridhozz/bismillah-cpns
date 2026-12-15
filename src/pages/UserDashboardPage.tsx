import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bookmark,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flame,
  History,
  Lightbulb,
  Target,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { ActivityHeatmap } from '../components/ActivityHeatmap';
import { DemoNoticeBar } from '../components/DemoNoticeBar';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addDaysToJakartaDateKey,
  buildActivityHeatmap,
  computeStreaks,
  computeSubtestMetrics,
  computeTopicMastery,
  computeTryOutAggregates,
  generateRuleBasedRecommendations,
  isSpacedRepetitionDue,
  type EnrichedDailyStat,
  type TryOutSummaryItem,
} from '../utils/analytics';
import { useBackendHealth } from '../utils/backendStatus';
import {
  calculateDaysUntilExam,
  CPNS_PASSING_GRADES,
  formatJakartaDate,
  formatJakartaDateTime,
  getJakartaDateKey,
  getJakartaGreeting,
} from '../utils/cpnsRules';
import { loadDemoSnapshot, resetDemoSnapshot } from '../utils/demoStore';

interface RecentActivityRow {
  id: string;
  kind: 'Latihan' | 'Try Out';
  title: string;
  detail: string;
  createdAtText: string;
  createdAtSec: number;
  route: string;
}

function formatStudyDuration(totalSec: number): string {
  const mins = Math.floor(Math.max(0, totalSec) / 60);
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours > 0) return `${hours}j ${remMins}m`;
  return `${remMins} menit`;
}

export function UserDashboardPage({ forceDemo = false }: { forceDemo?: boolean }) {
  const { firebaseUser, profile, platformSettings } = useAuth();
  const backendHealth = useBackendHealth();
  const [manualDemoMode, setManualDemoMode] = useState<boolean | null>(forceDemo ? true : null);
  const [liveDailyStats, setLiveDailyStats] = useState<EnrichedDailyStat[]>([]);
  const [liveTryOuts, setLiveTryOuts] = useState<TryOutSummaryItem[]>([]);
  const [liveRecentActivities, setLiveRecentActivities] = useState<RecentActivityRow[]>([]);
  const [liveMistakesCount, setLiveMistakesCount] = useState(0);
  const [liveDueSrCount, setLiveDueSrCount] = useState(0);
  const [liveBookmarksCount, setLiveBookmarksCount] = useState(0);
  const [livePlansCount, setLivePlansCount] = useState(0);
  const [demoSnapshot, setDemoSnapshot] = useState(() => loadDemoSnapshot());
  const [chartTab, setChartTab] = useState<'trend' | 'target'>('trend');
  const [loading, setLoading] = useState(!forceDemo);

  const todayKey = getJakartaDateKey(new Date());

  useEffect(() => {
    setDemoSnapshot(loadDemoSnapshot());
  }, []);

  useEffect(() => {
    if (forceDemo || !firebaseUser) {
      setLoading(false);
      return;
    }
    const uid = firebaseUser.uid;
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      try {
        const [toSnap, dailySnap, mistakesSnap, bookmarksSnap, plansSnap, practiceSnap] =
          await Promise.all([
            getDocs(query(collection(db, 'tryOutResults'), where('userId', '==', uid), limit(50))),
            getDocs(
              query(
                collection(db, 'users', uid!, 'dailyStats'),
                where('userId', '==', uid),
                limit(200)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', uid!, 'mistakes'),
                where('userId', '==', uid),
                limit(200)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', uid!, 'bookmarks'),
                where('userId', '==', uid),
                limit(200)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', uid!, 'studyPlans'),
                where('userId', '==', uid),
                limit(100)
              )
            ),
            getDocs(
              query(
                collection(db, 'users', uid!, 'practiceHistory'),
                where('userId', '==', uid),
                limit(20)
              )
            ),
          ]);

        if (!active) return;

        const mappedTO: TryOutSummaryItem[] = toSnap.docs
          .map((d) => {
            const data = d.data();
            const dt = data.createdAt?.toDate?.() ?? new Date();
            return {
              id: d.id,
              packageId: String(data.packageId ?? ''),
              packageJudul: String(data.packageJudul ?? 'Try Out SKD'),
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
          .sort((a, b) => b.createdAtSec - a.createdAtSec);

        const mappedDaily: EnrichedDailyStat[] = dailySnap.docs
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
          .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

        const activeMistakes = mistakesSnap.docs.filter((d) => d.data().status !== 'dikuasai');
        const srDueMistakes = activeMistakes.filter((d) =>
          isSpacedRepetitionDue(
            typeof d.data().nextReviewDateKey === 'string' ? d.data().nextReviewDateKey : undefined,
            todayKey
          )
        );
        const srDueBookmarks = bookmarksSnap.docs.filter((d) =>
          isSpacedRepetitionDue(
            typeof d.data().nextReviewDateKey === 'string' ? d.data().nextReviewDateKey : undefined,
            todayKey
          )
        );

        const activityList: RecentActivityRow[] = [
          ...mappedTO.slice(0, 8).map((to) => ({
            id: `to_${to.id}`,
            kind: 'Try Out' as const,
            title: to.packageJudul,
            detail: `Skor ${to.totalSkor} · ${to.lulusPassingGrade ? 'Lulus PG' : 'Belum Lulus PG'}`,
            createdAtText: formatJakartaDateTime(to.createdAtSec * 1000 || Date.now()),
            createdAtSec: to.createdAtSec,
            route: '/riwayat',
          })),
          ...practiceSnap.docs.map((d) => {
            const data = d.data();
            const dt = data.createdAt?.toDate?.() ?? new Date();
            return {
              id: `pr_${d.id}`,
              kind: 'Latihan' as const,
              title: String(data.judul ?? 'Latihan Harian'),
              detail: `${String(data.topic ?? '')} · ${String(data.catatan ?? '')}`.replace(/^ · /, ''),
              createdAtText: formatJakartaDateTime(dt),
              createdAtSec: data.createdAt?.seconds ?? 0,
              route: '/riwayat',
            };
          }),
        ]
          .sort((a, b) => b.createdAtSec - a.createdAtSec)
          .slice(0, 8);

        setLiveTryOuts(mappedTO);
        setLiveDailyStats(mappedDaily);
        setLiveMistakesCount(activeMistakes.length);
        setLiveDueSrCount(srDueMistakes.length + srDueBookmarks.length);
        setLiveBookmarksCount(bookmarksSnap.size);
        setLivePlansCount(plansSnap.docs.filter((d) => d.data().status !== 'selesai').length);
        setLiveRecentActivities(activityList);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'user_dashboard');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [firebaseUser, forceDemo, todayKey]);

  const isDemoActive = useMemo(() => {
    if (forceDemo || !firebaseUser) return true;
    if (manualDemoMode !== null) return manualDemoMode;
    if (
      !loading &&
      liveDailyStats.length === 0 &&
      liveTryOuts.length === 0 &&
      backendHealth.checked &&
      !backendHealth.adminSdkConfigured
    ) {
      return true;
    }
    return false;
  }, [
    backendHealth.adminSdkConfigured,
    backendHealth.checked,
    firebaseUser,
    forceDemo,
    liveDailyStats.length,
    liveTryOuts.length,
    loading,
    manualDemoMode,
  ]);

  const dailyStats = isDemoActive ? demoSnapshot.dailyStats : liveDailyStats;
  const tryOuts = isDemoActive ? demoSnapshot.tryOuts : liveTryOuts;
  const recentActivities = isDemoActive ? demoSnapshot.recentActivities : liveRecentActivities;
  const mistakesCount = isDemoActive ? demoSnapshot.mistakesCount : liveMistakesCount;
  const dueSrCount = isDemoActive ? demoSnapshot.dueSrCount : liveDueSrCount;
  const bookmarksCount = isDemoActive ? demoSnapshot.bookmarksCount : liveBookmarksCount;
  const plansCount = isDemoActive ? demoSnapshot.plansCount : livePlansCount;

  const greeting = getJakartaGreeting();
  const daysLeft = profile ? calculateDaysUntilExam(profile.tanggalUjian) : null;
  const targetHarian = profile?.targetSoalHarian ?? 30;
  const targetTotal =
    (profile?.targetSkorTWK ?? 90) +
    (profile?.targetSkorTIU ?? 115) +
    (profile?.targetSkorTKP ?? 190);

  const todayStat = useMemo(
    () => dailyStats.find((d) => d.dateKey === todayKey) ?? null,
    [dailyStats, todayKey]
  );
  const todayUniqueCount = todayStat?.uniqueQuestionIds.length ?? 0;
  const remainingTarget = Math.max(0, targetHarian - todayUniqueCount);
  const dailyPct = Math.min(100, Math.round((todayUniqueCount / Math.max(1, targetHarian)) * 100));

  const totalsSummary = useMemo(() => {
    const practiceAttempts = dailyStats.reduce((s, d) => s + d.totalAttempts, 0);
    const practiceDurationSec = dailyStats.reduce((s, d) => s + d.totalDurationSec, 0);
    const uniqueSet = new Set<string>();
    for (const d of dailyStats) {
      for (const qId of d.uniqueQuestionIds) uniqueSet.add(qId);
    }
    const toQuestions = tryOuts.reduce((s, t) => s + t.totalBenar + t.totalSalah, 0);
    const toDurationSec = tryOuts.reduce((s, t) => s + t.durasiDetik, 0);
    return {
      totalAttemptsAll: practiceAttempts + toQuestions,
      uniquePracticeQuestions: uniqueSet.size,
      totalStudySec: practiceDurationSec + toDurationSec,
      avgTimePerQuestionSec:
        practiceAttempts > 0 ? Math.round(practiceDurationSec / practiceAttempts) : 0,
    };
  }, [dailyStats, tryOuts]);

  const streakStats = useMemo(() => {
    const activeKeys = new Set<string>();
    for (const d of dailyStats) {
      if (d.totalAttempts > 0 || (d.tryOutCount ?? 0) > 0) activeKeys.add(d.dateKey);
    }
    for (const t of tryOuts) {
      if (t.dateKey) activeKeys.add(t.dateKey);
    }
    return computeStreaks(activeKeys, todayKey);
  }, [dailyStats, todayKey, tryOuts]);

  const subtestMetrics = useMemo(
    () => computeSubtestMetrics(dailyStats, tryOuts, 'overall'),
    [dailyStats, tryOuts]
  );

  const tryOutAgg = useMemo(() => computeTryOutAggregates(tryOuts), [tryOuts]);
  const latestTryOut = tryOuts[0] ?? null;
  const topicMastery = useMemo(() => computeTopicMastery(dailyStats), [dailyStats]);
  const heatmapCells = useMemo(
    () => buildActivityHeatmap(dailyStats, tryOuts, todayKey, 182),
    [dailyStats, todayKey, tryOuts]
  );

  const dailyChartSeries = useMemo(() => {
    const statByKey = new Map(dailyStats.map((d) => [d.dateKey, d]));
    const toByKey = new Map<string, number>();
    for (const t of tryOuts) {
      toByKey.set(t.dateKey, (toByKey.get(t.dateKey) ?? 0) + t.totalBenar + t.totalSalah);
    }
    const rows = [];
    for (let i = 13; i >= 0; i -= 1) {
      const dk = addDaysToJakartaDateKey(todayKey, -i);
      const ds = statByKey.get(dk);
      rows.push({
        tanggal: dk.slice(5),
        Latihan: ds?.totalAttempts ?? 0,
        TryOut: toByKey.get(dk) ?? 0,
      });
    }
    return rows;
  }, [dailyStats, todayKey, tryOuts]);

  const tryOutProgressionSeries = useMemo(() => {
    return [...tryOuts]
      .sort((a, b) => a.createdAtSec - b.createdAtSec)
      .slice(-12)
      .map((to, idx) => ({
        urutan: `TO #${idx + 1}`,
        judul: to.packageJudul,
        Total: to.totalSkor,
        TWK: to.skorTWK,
        TIU: to.skorTIU,
        TKP: to.skorTKP,
      }));
  }, [tryOuts]);

  const targetBarData = [
    {
      komponen: 'TWK',
      SkorTerakhir: latestTryOut?.skorTWK ?? 0,
      Target: profile?.targetSkorTWK ?? 90,
      AmbangBatas: platformSettings.passingGradeTWK || CPNS_PASSING_GRADES.TWK,
    },
    {
      komponen: 'TIU',
      SkorTerakhir: latestTryOut?.skorTIU ?? 0,
      Target: profile?.targetSkorTIU ?? 115,
      AmbangBatas: platformSettings.passingGradeTIU || CPNS_PASSING_GRADES.TIU,
    },
    {
      komponen: 'TKP',
      SkorTerakhir: latestTryOut?.skorTKP ?? 0,
      Target: profile?.targetSkorTKP ?? 190,
      AmbangBatas: platformSettings.passingGradeTKP || CPNS_PASSING_GRADES.TKP,
    },
  ];

  const recommendations = useMemo(
    () =>
      generateRuleBasedRecommendations({
        todayUniqueCount,
        dailyTarget: targetHarian,
        dueSpacedRepetitionCount: dueSrCount,
        activeMistakesCount: mistakesCount,
        weakestTopics: topicMastery,
        subtestMetrics,
        latestTryOut,
        passingGrades: {
          TWK: platformSettings.passingGradeTWK || CPNS_PASSING_GRADES.TWK,
          TIU: platformSettings.passingGradeTIU || CPNS_PASSING_GRADES.TIU,
          TKP: platformSettings.passingGradeTKP || CPNS_PASSING_GRADES.TKP,
        },
        avgTimePerQuestionSec: totalsSummary.avgTimePerQuestionSec,
      }),
    [
      dueSrCount,
      latestTryOut,
      mistakesCount,
      platformSettings.passingGradeTIU,
      platformSettings.passingGradeTKP,
      platformSettings.passingGradeTWK,
      subtestMetrics,
      targetHarian,
      todayUniqueCount,
      topicMastery,
      totalsSummary.avgTimePerQuestionSec,
    ]
  );

  return (
    <div className="space-y-6">
      {(isDemoActive || (firebaseUser && !backendHealth.adminSdkConfigured)) && (
        <DemoNoticeBar
          title={isDemoActive ? 'Mode Demo · Dashboard Belajar' : 'Data Akun Firebase'}
          description={
            isDemoActive
              ? 'Menampilkan progres belajar, heatmap, dan grafik Try Out contoh (Demo) karena Firebase Admin SDK ditunda atau akun belum memiliki riwayat latihan.'
              : 'Menampilkan data progres aktual akun Anda dari Firestore.'
          }
          canSwitchToLive={Boolean(firebaseUser && !forceDemo)}
          isDemoActive={isDemoActive}
          onToggleDemo={(val) => {
            setManualDemoMode(val);
            if (val) setDemoSnapshot(loadDemoSnapshot());
          }}
          onResetDemo={() => setDemoSnapshot(resetDemoSnapshot())}
        />
      )}

      {platformSettings.pengumuman && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <span>{platformSettings.pengumuman}</span>
        </div>
      )}

      {/* Hero Sapaan Personal, Countdown Ujian & CTA Utama */}
      <section className="bg-[#16365C] text-white rounded-2xl p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="space-y-3">
          <div className="text-xs text-blue-200 font-medium">
            {greeting}, {profile?.nama || (isDemoActive ? 'Peserta Demo BPS' : 'Pejuang CPNS')} · Tahun Seleksi{' '}
            <span className="font-mono-tabular">{platformSettings.tahunSeleksi}</span>
            {isDemoActive ? ' · Mode Demo' : ''}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
            {profile?.jabatan || (isDemoActive ? 'Statistisi Ahli Pertama' : 'Formasi CPNS')} —{' '}
            {profile?.targetInstansi || (isDemoActive ? 'Badan Pusat Statistik (BPS)' : 'Instansi Tujuan')}
          </h2>
          <p className="text-xs sm:text-sm text-blue-100">
            Target SKD:{' '}
            <strong className="font-mono-tabular text-white">{targetTotal}</strong> (TWK{' '}
            {profile?.targetSkorTWK ?? 90} · TIU {profile?.targetSkorTIU ?? 115} · TKP{' '}
            {profile?.targetSkorTKP ?? 190}) · Target Harian:{' '}
            <strong className="font-mono-tabular text-white">{targetHarian} soal</strong>
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Link
              to={forceDemo ? '/demo/latihan-harian' : '/latihan-harian'}
              className="px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <BookOpenCheck className="w-4 h-4" />
              <span>Mulai Latihan</span>
            </Link>
            <Link
              to={forceDemo ? '/demo/try-out' : '/try-out'}
              className="px-4 py-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Timer className="w-4 h-4" />
              <span>Try Out CAT</span>
            </Link>
          </div>
        </div>

        <div className="bg-white/10 rounded-xl p-4 sm:min-w-[250px] border border-white/15 space-y-1">
          <div className="text-xs text-blue-200">Hitung Mundur Ujian (Asia/Jakarta)</div>
          <div className="text-2xl font-bold font-mono-tabular">
            {daysLeft === null
              ? 'Belum diatur'
              : daysLeft > 0
                ? `${daysLeft} Hari Lagi`
                : daysLeft === 0
                  ? 'Hari Ujian'
                  : 'Ujian Selesai'}
          </div>
          <div className="text-xs text-blue-100">
            {profile?.tanggalUjian ? formatJakartaDate(profile.tanggalUjian) : 'Atur tanggal di Profil'}
          </div>
        </div>
      </section>

      {/* Baris KPI 1: Target Harian, Soal Unik, Waktu Belajar & Streak */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Target Soal Hari Ini (WIB)</span>
            <BookOpenCheck className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : `${todayUniqueCount} / ${targetHarian}`}
          </div>
          <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-[#2563EB]" style={{ width: `${dailyPct}%` }} />
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {remainingTarget > 0
              ? `Sisa target: ${remainingTarget} soal unik`
              : 'Target harian tercapai!'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Pengerjaan &amp; Soal Unik</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : totalsSummary.totalAttemptsAll.toLocaleString('id-ID')}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            {totalsSummary.uniquePracticeQuestions.toLocaleString('id-ID')} soal unik latihan
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Waktu Belajar</span>
            <Clock className="w-4 h-4 text-[#16365C] dark:text-blue-400" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : formatStudyDuration(totalsSummary.totalStudySec)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            Rata-rata {totalsSummary.avgTimePerQuestionSec} detik / soal latihan
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Streak Belajar (WIB)</span>
            <Flame className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="text-2xl font-bold font-mono-tabular">
            {loading ? '...' : `${streakStats.currentStreak} Hari`}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
            Terpanjang: {streakStats.longestStreak} hari · {streakStats.activeDaysTotal} hari aktif
          </div>
        </div>
      </section>

      {/* Baris KPI 2: Akurasi Subtes TWK/TIU/TKP & Metrik Try Out */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Akurasi Subtes TWK, TIU &amp; Poin TKP
            </h3>
            <Target className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500">Akurasi TWK</div>
              <div className="text-xl font-bold font-mono-tabular text-[#16365C] dark:text-blue-300 mt-1">
                {subtestMetrics.twkAccuracyPct === null ? '-' : `${subtestMetrics.twkAccuracyPct}%`}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-tabular">
                {subtestMetrics.twkAttempts} soal
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500">Akurasi TIU</div>
              <div className="text-xl font-bold font-mono-tabular text-[#2563EB] dark:text-blue-400 mt-1">
                {subtestMetrics.tiuAccuracyPct === null ? '-' : `${subtestMetrics.tiuAccuracyPct}%`}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-tabular">
                {subtestMetrics.tiuAttempts} soal
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500">Poin TKP</div>
              <div className="text-xl font-bold font-mono-tabular text-[#F59E0B] mt-1">
                {subtestMetrics.tkpPointPct === null ? '-' : `${subtestMetrics.tkpPointPct}%`}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-tabular">
                {subtestMetrics.tkpAttempts} soal
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Ringkasan Simulasi Try Out CAT
            </h3>
            <Award className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Total TO</div>
              <div className="text-xl font-bold font-mono-tabular mt-1">{tryOutAgg.totalTO}</div>
              <div className="text-[11px] text-slate-500 font-mono-tabular">
                {tryOutAgg.passCount} lulus PG
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Skor Terakhir</div>
              <div className="text-xl font-bold font-mono-tabular text-[#2563EB] mt-1">
                {tryOutAgg.latestScore ?? '-'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {latestTryOut ? latestTryOut.packageJudul : 'Belum ada'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Skor Tertinggi</div>
              <div className="text-xl font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400 mt-1">
                {tryOutAgg.highestScore ?? '-'}
              </div>
              <div className="text-[11px] text-slate-500">Rekor pribadi</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Rata-rata 5 TO</div>
              <div className="text-xl font-bold font-mono-tabular text-[#16365C] dark:text-blue-300 mt-1">
                {tryOutAgg.avgLast5 ?? '-'}
              </div>
              <div className="text-[11px] text-slate-500">5 sesi terbaru</div>
            </div>
          </div>
        </div>
      </section>

      {/* Grafik Jumlah Soal Harian + Perkembangan Skor TO & Subtes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Jumlah Soal Harian (14 Hari Terakhir)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pengerjaan Latihan Harian dan Try Out berdasarkan tanggal Asia/Jakarta
              </p>
            </div>
            <BookOpenCheck className="w-5 h-5 text-[#2563EB]" />
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyChartSeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                <XAxis dataKey="tanggal" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Latihan" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="TryOut" name="Try Out" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Perkembangan Skor Try Out &amp; Subtes
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pantau progres Total Skor, TWK, TIU, dan TKP terhadap target
              </p>
            </div>
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
              <button
                type="button"
                onClick={() => setChartTab('trend')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  chartTab === 'trend'
                    ? 'bg-[#16365C] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Tren Skor
              </button>
              <button
                type="button"
                onClick={() => setChartTab('target')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  chartTab === 'target'
                    ? 'bg-[#16365C] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                vs Target
              </button>
            </div>
          </div>

          {chartTab === 'trend' ? (
            tryOutProgressionSeries.length === 0 ? (
              <div className="h-64 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg flex flex-col items-center justify-center text-center p-6">
                <TrendingUp className="w-7 h-7 text-slate-400 mb-2" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Belum ada riwayat Try Out CAT
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Selesaikan Try Out pertama Anda untuk melihat grafik perkembangan skor subtes.
                </p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={tryOutProgressionSeries}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                    <XAxis dataKey="urutan" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Line type="monotone" dataKey="Total" stroke="#16365C" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="TWK" stroke="#2563EB" strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="TIU" stroke="#10B981" strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line type="monotone" dataKey="TKP" stroke="#F59E0B" strokeWidth={2} dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={targetBarData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" opacity={0.35} />
                  <XAxis dataKey="komponen" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="SkorTerakhir" name="Skor Terakhir" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Target" name="Target Anda" fill="#16365C" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="AmbangBatas" name="Passing Grade" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Calendar Heatmap ala GitHub */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Kalender Konsistensi Belajar (Heatmap)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Visualisasi aktivitas belajar 26 minggu terakhir berdasarkan zona waktu Asia/Jakarta
            </p>
          </div>
          <CalendarClock className="w-5 h-5 text-[#2563EB]" />
        </div>
        <ActivityHeatmap cells={heatmapCells} />
      </section>

      {/* Progress Penguasaan Materi + Rekomendasi Belajar Berbasis Aturan */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Progress Penguasaan Materi
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Diurutkan dari topik dengan tingkat kesalahan tertinggi
              </p>
            </div>
            <Link
              to={forceDemo ? '/demo/statistik' : '/statistik'}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              Lihat Statistik
            </Link>
          </div>

          {topicMastery.length === 0 ? (
            <div className="p-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center text-xs text-slate-500">
              Kerjakan soal Latihan Harian agar peta penguasaan materi per topik otomatis terbentuk.
            </div>
          ) : (
            <div className="space-y-3">
              {topicMastery.slice(0, 6).map((item) => (
                <div key={`${item.category}-${item.topic}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {item.category} · {item.topic}
                    </div>
                    <div className="font-mono-tabular shrink-0 flex items-center gap-2">
                      <span
                        className={
                          item.masteryLevel === 'Dikuasai'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : item.masteryLevel === 'Berkembang'
                              ? 'text-[#2563EB] dark:text-blue-400 font-semibold'
                              : 'text-[#F59E0B] font-semibold'
                        }
                      >
                        {item.masteryLevel}
                      </span>
                      <span className="text-slate-500">{item.accuracyPct}% ({item.attempts})</span>
                    </div>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${
                        item.accuracyPct >= 75
                          ? 'bg-emerald-600'
                          : item.accuracyPct >= 55
                            ? 'bg-[#2563EB]'
                            : 'bg-[#F59E0B]'
                      }`}
                      style={{ width: `${Math.max(4, item.accuracyPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Rekomendasi Belajar Terarah
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Disusun otomatis dari target harian, ulasan Spaced Repetition, dan kelemahan materi
              </p>
            </div>
            <Lightbulb className="w-5 h-5 text-[#F59E0B]" />
          </div>

          <div className="space-y-3">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    {rec.priority === 'tinggi' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                    ) : rec.priority === 'baik' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Target className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                    )}
                    <span>{rec.title}</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{rec.description}</p>
                </div>
                <Link
                  to={
                    forceDemo
                      ? rec.actionRoute === '/try-out'
                        ? '/demo/try-out'
                        : rec.actionRoute === '/statistik'
                          ? '/demo/statistik'
                          : '/demo/latihan-harian'
                      : rec.actionRoute
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#2563EB] hover:text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors self-start sm:self-center"
                >
                  <span>{rec.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Riwayat Aktivitas Terbaru + Pintasan Fitur */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#16365C] dark:text-blue-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Riwayat Aktivitas Terbaru{isDemoActive ? ' (Demo)' : ''}
              </h3>
            </div>
            <Link
              to={forceDemo ? '/demo/statistik' : '/riwayat'}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              {forceDemo ? 'Statistik Detail' : 'Semua Riwayat'}
            </Link>
          </div>

          {recentActivities.length === 0 ? (
            <div className="p-8 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center text-xs text-slate-500">
              Belum ada aktivitas terbaru. Mulai Latihan Harian atau Try Out CAT untuk mencatat progres.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {recentActivities.map((act) => (
                <div key={act.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {act.kind} · {act.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {act.detail} · {act.createdAtText}
                    </div>
                  </div>
                  <Link
                    to={
                      forceDemo
                        ? act.kind === 'Try Out'
                          ? '/demo/try-out'
                          : '/demo/latihan-harian'
                        : act.route
                    }
                    className="text-xs font-semibold text-[#2563EB] hover:underline shrink-0"
                  >
                    Buka
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {forceDemo ? 'Pintasan Menu Demo' : 'Ringkasan Fitur Pendukung'}
          </h3>
          <Link
            to={forceDemo ? '/demo/latihan-harian' : '/bank-kesalahan'}
            className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
              {forceDemo ? 'Latihan Soal & Review' : 'Bank Kesalahan & SR'}
            </span>
            <span className="text-xs font-mono-tabular text-slate-500">
              {mistakesCount} aktif · {dueSrCount} jatuh tempo
            </span>
          </Link>
          <Link
            to={forceDemo ? '/demo/try-out' : '/bookmark'}
            className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <Bookmark className="w-4 h-4 text-[#2563EB]" />
              {forceDemo ? 'Simulasi Try Out CAT' : 'Bookmark & Catatan'}
            </span>
            <span className="text-xs font-mono-tabular text-slate-500">
              {forceDemo ? `${tryOuts.length} riwayat` : `${bookmarksCount} soal`}
            </span>
          </Link>
          <Link
            to={forceDemo ? '/demo/statistik' : '/study-planner'}
            className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <CalendarClock className="w-4 h-4 text-emerald-600" />
              {forceDemo ? 'Analisis Statistik' : 'Study Planner'}
            </span>
            <span className="text-xs font-mono-tabular text-slate-500">{plansCount} agenda</span>
          </Link>
          <Link
            to={forceDemo ? '/demo/import-soal' : '/leaderboard'}
            className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <Award className="w-4 h-4 text-[#F59E0B]" />
              {forceDemo ? 'Import Soal (Demo)' : 'Leaderboard Paket TO'}
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          </Link>
        </div>
      </section>
    </div>
  );
}
