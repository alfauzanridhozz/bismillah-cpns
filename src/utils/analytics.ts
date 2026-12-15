import { getJakartaDateKey } from './cpnsRules.ts';

export const SPACED_REPETITION_INTERVALS = [1, 3, 7, 14, 30, 60] as const;

export type ErrorReasonCode =
  | 'perlu_analisis'
  | 'salah_konsep'
  | 'kurang_teliti'
  | 'kehabisan_waktu'
  | 'kosong'
  | 'poin_tkp_rendah';

export const ERROR_REASON_LABELS: Record<ErrorReasonCode, string> = {
  perlu_analisis: 'Perlu Analisis',
  salah_konsep: 'Salah Konsep / Materi',
  kurang_teliti: 'Kurang Teliti / Salah Baca',
  kehabisan_waktu: 'Kehabisan Waktu',
  kosong: 'Tidak Dijawab / Kosong',
  poin_tkp_rendah: 'Poin TKP Belum Maksimal',
};

export interface CategoryStatBucket {
  attempts: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  durationSec: number;
}

export interface TopicStatBucket {
  category: string;
  topic: string;
  attempts: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  durationSec: number;
}

export interface EnrichedDailyStat {
  dateKey: string;
  totalAttempts: number;
  uniqueQuestionIds: string[];
  newQuestionsCount: number;
  repeatCount: number;
  correctCount: number;
  wrongCount: number;
  totalDurationSec: number;
  categoryStats?: Record<string, CategoryStatBucket>;
  topicStats?: Record<string, TopicStatBucket>;
  tryOutCount?: number;
  tryOutTotalDurationSec?: number;
  tryOutAttemptsCount?: number;
  tryOutCorrectCount?: number;
}

export interface TryOutSummaryItem {
  id: string;
  packageId: string;
  packageJudul: string;
  examType: 'SKD' | 'SKB';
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
  dateKey: string;
  createdAtSec: number;
  categoryBreakdown?: {
    category: string;
    totalQuestions: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    score: number;
    maxScore: number;
  }[];
}

export function addDaysToJakartaDateKey(dateKey: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return getJakartaDateKey(new Date());
  const utcMs = Date.parse(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(utcMs)) return dateKey;
  const shifted = new Date(utcMs + days * 86_400_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysJakartaDateKey(fromKey: string, toKey: string): number {
  const a = Date.parse(`${fromKey}T00:00:00Z`);
  const b = Date.parse(`${toKey}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function computeNextSpacedRepetition(
  currentStage: number,
  fromDateKey: string = getJakartaDateKey(new Date())
): { nextStage: number; intervalDays: number; nextReviewDateKey: string; completedAll: boolean } {
  const safeStage = Math.max(0, Math.floor(currentStage));
  if (safeStage >= SPACED_REPETITION_INTERVALS.length) {
    return {
      nextStage: SPACED_REPETITION_INTERVALS.length,
      intervalDays: 60,
      nextReviewDateKey: addDaysToJakartaDateKey(fromDateKey, 60),
      completedAll: true,
    };
  }
  const intervalDays = SPACED_REPETITION_INTERVALS[safeStage];
  return {
    nextStage: safeStage + 1,
    intervalDays,
    nextReviewDateKey: addDaysToJakartaDateKey(fromDateKey, intervalDays),
    completedAll: false,
  };
}

export function isSpacedRepetitionDue(
  nextReviewDateKey: string | undefined,
  todayKey: string = getJakartaDateKey(new Date())
): boolean {
  if (!nextReviewDateKey || !/^\d{4}-\d{2}-\d{2}$/.test(nextReviewDateKey)) return false;
  return nextReviewDateKey <= todayKey;
}

export function computeStreaks(
  activeDateKeys: Iterable<string>,
  todayKey: string = getJakartaDateKey(new Date())
): { currentStreak: number; longestStreak: number; activeDaysTotal: number } {
  const validSorted = Array.from(
    new Set(Array.from(activeDateKeys).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)))
  ).sort();

  if (validSorted.length === 0) {
    return { currentStreak: 0, longestStreak: 0, activeDaysTotal: 0 };
  }

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < validSorted.length; i += 1) {
    const gap = diffDaysJakartaDateKey(validSorted[i - 1], validSorted[i]);
    if (gap === 1) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else if (gap > 1) {
      run = 1;
    }
  }

  const activeSet = new Set(validSorted);
  const yesterdayKey = addDaysToJakartaDateKey(todayKey, -1);
  let cursor = activeSet.has(todayKey)
    ? todayKey
    : activeSet.has(yesterdayKey)
      ? yesterdayKey
      : '';

  let currentStreak = 0;
  while (cursor && activeSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToJakartaDateKey(cursor, -1);
  }

  return {
    currentStreak,
    longestStreak,
    activeDaysTotal: validSorted.length,
  };
}

export interface HeatmapDayCell {
  dateKey: string;
  count: number;
  uniqueQuestions: number;
  correctCount: number;
  wrongCount: number;
  durationSec: number;
  tryOutCount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildActivityHeatmap(
  dailyStats: EnrichedDailyStat[],
  tryOuts: TryOutSummaryItem[],
  endDateKey: string = getJakartaDateKey(new Date()),
  totalDays = 182
): HeatmapDayCell[] {
  const statMap = new Map<string, EnrichedDailyStat>();
  for (const row of dailyStats) {
    statMap.set(row.dateKey, row);
  }

  const toByDate = new Map<string, { count: number; questions: number; durationSec: number }>();
  for (const to of tryOuts) {
    if (!to.dateKey) continue;
    const prev = toByDate.get(to.dateKey) ?? { count: 0, questions: 0, durationSec: 0 };
    prev.count += 1;
    prev.questions += to.totalBenar + to.totalSalah;
    prev.durationSec += to.durasiDetik;
    toByDate.set(to.dateKey, prev);
  }

  const days = Math.max(7, Math.min(365, totalDays));
  const startKey = addDaysToJakartaDateKey(endDateKey, -(days - 1));
  const cells: HeatmapDayCell[] = [];

  for (let i = 0; i < days; i += 1) {
    const dk = addDaysToJakartaDateKey(startKey, i);
    const ds = statMap.get(dk);
    const to = toByDate.get(dk);
    const practiceAttempts = ds?.totalAttempts ?? 0;
    const tryOutCount = Math.max(ds?.tryOutCount ?? 0, to?.count ?? 0);
    const count = practiceAttempts + (to?.questions ?? 0);
    const uniqueQuestions = ds?.uniqueQuestionIds.length ?? 0;
    const durationSec = (ds?.totalDurationSec ?? 0) + (to?.durationSec ?? 0);

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (count >= 40) level = 4;
    else if (count >= 20) level = 3;
    else if (count >= 8) level = 2;
    else if (count > 0 || tryOutCount > 0) level = 1;

    cells.push({
      dateKey: dk,
      count,
      uniqueQuestions,
      correctCount: ds?.correctCount ?? 0,
      wrongCount: ds?.wrongCount ?? 0,
      durationSec,
      tryOutCount,
      level,
    });
  }

  return cells;
}

export type DateRangeFilter = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

export function filterDateKeyInRange(
  dateKey: string,
  range: DateRangeFilter,
  todayKey: string = getJakartaDateKey(new Date()),
  customStart?: string,
  customEnd?: string
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  switch (range) {
    case 'today':
      return dateKey === todayKey;
    case '7d':
      return dateKey >= addDaysToJakartaDateKey(todayKey, -6) && dateKey <= todayKey;
    case '30d':
      return dateKey >= addDaysToJakartaDateKey(todayKey, -29) && dateKey <= todayKey;
    case '90d':
      return dateKey >= addDaysToJakartaDateKey(todayKey, -89) && dateKey <= todayKey;
    case 'custom': {
      if (customStart && dateKey < customStart) return false;
      if (customEnd && dateKey > customEnd) return false;
      return true;
    }
    case 'all':
    default:
      return true;
  }
}

export interface SubtestMetrics {
  twkAccuracyPct: number | null;
  twkAttempts: number;
  tiuAccuracyPct: number | null;
  tiuAttempts: number;
  tkpPointPct: number | null;
  tkpAttempts: number;
  tkpScoreEarned: number;
  tkpMaxScore: number;
}

export function computeSubtestMetrics(
  dailyStats: EnrichedDailyStat[],
  tryOuts: TryOutSummaryItem[],
  mode: 'practice' | 'tryout' | 'overall'
): SubtestMetrics {
  const totals: Record<'TWK' | 'TIU' | 'TKP', { attempts: number; correct: number; score: number; maxScore: number }> = {
    TWK: { attempts: 0, correct: 0, score: 0, maxScore: 0 },
    TIU: { attempts: 0, correct: 0, score: 0, maxScore: 0 },
    TKP: { attempts: 0, correct: 0, score: 0, maxScore: 0 },
  };

  if (mode === 'practice' || mode === 'overall') {
    for (const ds of dailyStats) {
      if (!ds.categoryStats) continue;
      for (const cat of ['TWK', 'TIU', 'TKP'] as const) {
        const b = ds.categoryStats[cat];
        if (!b) continue;
        totals[cat].attempts += b.attempts || 0;
        totals[cat].correct += b.correct || 0;
        totals[cat].score += b.score || 0;
        totals[cat].maxScore += b.maxScore || (b.attempts || 0) * 5;
      }
    }
  }

  if (mode === 'tryout' || mode === 'overall') {
    for (const to of tryOuts) {
      if (Array.isArray(to.categoryBreakdown) && to.categoryBreakdown.length > 0) {
        for (const cb of to.categoryBreakdown) {
          if (cb.category === 'TWK' || cb.category === 'TIU' || cb.category === 'TKP') {
            totals[cb.category].attempts += cb.totalQuestions || 0;
            totals[cb.category].correct += cb.correctCount || 0;
            totals[cb.category].score += cb.score || 0;
            totals[cb.category].maxScore += cb.maxScore || (cb.totalQuestions || 0) * 5;
          }
        }
      }
    }
  }

  const twkAccuracyPct =
    totals.TWK.attempts > 0 ? Math.round((totals.TWK.correct / totals.TWK.attempts) * 100) : null;
  const tiuAccuracyPct =
    totals.TIU.attempts > 0 ? Math.round((totals.TIU.correct / totals.TIU.attempts) * 100) : null;
  const tkpMax = totals.TKP.maxScore > 0 ? totals.TKP.maxScore : totals.TKP.attempts * 5;
  const tkpPointPct =
    tkpMax > 0 ? Math.round((totals.TKP.score / tkpMax) * 100) : null;

  return {
    twkAccuracyPct,
    twkAttempts: totals.TWK.attempts,
    tiuAccuracyPct,
    tiuAttempts: totals.TIU.attempts,
    tkpPointPct,
    tkpAttempts: totals.TKP.attempts,
    tkpScoreEarned: totals.TKP.score,
    tkpMaxScore: tkpMax,
  };
}

export interface TopicMasteryItem {
  category: string;
  topic: string;
  attempts: number;
  correct: number;
  wrong: number;
  accuracyPct: number;
  errorRatePct: number;
  avgDurationSec: number;
  masteryLevel: 'Dikuasai' | 'Berkembang' | 'Perlu Fokus';
}

export function computeTopicMastery(dailyStats: EnrichedDailyStat[]): TopicMasteryItem[] {
  const agg = new Map<string, TopicStatBucket>();

  for (const ds of dailyStats) {
    if (!ds.topicStats) continue;
    for (const bucket of Object.values(ds.topicStats)) {
      if (!bucket || !bucket.topic) continue;
      const key = `${bucket.category}::${bucket.topic}`;
      const prev = agg.get(key) ?? {
        category: bucket.category || 'UMUM',
        topic: bucket.topic,
        attempts: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        maxScore: 0,
        durationSec: 0,
      };
      prev.attempts += bucket.attempts || 0;
      prev.correct += bucket.correct || 0;
      prev.wrong += bucket.wrong || 0;
      prev.score += bucket.score || 0;
      prev.maxScore += bucket.maxScore || 0;
      prev.durationSec += bucket.durationSec || 0;
      agg.set(key, prev);
    }
  }

  return Array.from(agg.values())
    .filter((b) => b.attempts > 0)
    .map((b) => {
      const accuracyPct =
        b.category === 'TKP' && b.maxScore > 0
          ? Math.round((b.score / b.maxScore) * 100)
          : Math.round((b.correct / b.attempts) * 100);
      const errorRatePct = Math.max(0, 100 - accuracyPct);
      const avgDurationSec = Math.round(b.durationSec / Math.max(1, b.attempts));
      const masteryLevel: TopicMasteryItem['masteryLevel'] =
        accuracyPct >= 75 && b.attempts >= 5
          ? 'Dikuasai'
          : accuracyPct >= 55
            ? 'Berkembang'
            : 'Perlu Fokus';
      return {
        category: b.category,
        topic: b.topic,
        attempts: b.attempts,
        correct: b.correct,
        wrong: b.wrong,
        accuracyPct,
        errorRatePct,
        avgDurationSec,
        masteryLevel,
      };
    })
    .sort((a, b) => b.errorRatePct - a.errorRatePct || b.attempts - a.attempts);
}

export interface TryOutAggregateMetrics {
  totalTO: number;
  latestScore: number | null;
  highestScore: number | null;
  avgLast5: number | null;
  avgAll: number | null;
  passCount: number;
}

export function computeTryOutAggregates(tryOuts: TryOutSummaryItem[]): TryOutAggregateMetrics {
  if (tryOuts.length === 0) {
    return {
      totalTO: 0,
      latestScore: null,
      highestScore: null,
      avgLast5: null,
      avgAll: null,
      passCount: 0,
    };
  }
  const sortedDesc = [...tryOuts].sort((a, b) => b.createdAtSec - a.createdAtSec);
  const latestScore = sortedDesc[0].totalSkor;
  const highestScore = Math.max(...sortedDesc.map((t) => t.totalSkor));
  const last5 = sortedDesc.slice(0, 5);
  const avgLast5 = Math.round(last5.reduce((s, t) => s + t.totalSkor, 0) / last5.length);
  const avgAll = Math.round(sortedDesc.reduce((s, t) => s + t.totalSkor, 0) / sortedDesc.length);
  const passCount = sortedDesc.filter((t) => t.lulusPassingGrade).length;

  return {
    totalTO: sortedDesc.length,
    latestScore,
    highestScore,
    avgLast5,
    avgAll,
    passCount,
  };
}

export interface WeeklyProgressBucket {
  weekLabel: string;
  startDateKey: string;
  practiceAttempts: number;
  practiceAccuracyPct: number;
  tryOutCount: number;
  avgTryOutScore: number | null;
  durationMin: number;
}

export function computeWeeklyProgress(
  dailyStats: EnrichedDailyStat[],
  tryOuts: TryOutSummaryItem[]
): WeeklyProgressBucket[] {
  const weekMap = new Map<
    string,
    {
      startDateKey: string;
      attempts: number;
      correct: number;
      durationSec: number;
      toCount: number;
      toScoreSum: number;
    }
  >();

  const getMondayKey = (dateKey: string): string => {
    const dt = new Date(`${dateKey}T00:00:00Z`);
    if (Number.isNaN(dt.getTime())) return dateKey;
    const day = dt.getUTCDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    return addDaysToJakartaDateKey(dateKey, diff);
  };

  for (const ds of dailyStats) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ds.dateKey)) continue;
    const wk = getMondayKey(ds.dateKey);
    const entry = weekMap.get(wk) ?? {
      startDateKey: wk,
      attempts: 0,
      correct: 0,
      durationSec: 0,
      toCount: 0,
      toScoreSum: 0,
    };
    entry.attempts += ds.totalAttempts;
    entry.correct += ds.correctCount;
    entry.durationSec += ds.totalDurationSec;
    weekMap.set(wk, entry);
  }

  for (const to of tryOuts) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to.dateKey)) continue;
    const wk = getMondayKey(to.dateKey);
    const entry = weekMap.get(wk) ?? {
      startDateKey: wk,
      attempts: 0,
      correct: 0,
      durationSec: 0,
      toCount: 0,
      toScoreSum: 0,
    };
    entry.toCount += 1;
    entry.toScoreSum += to.totalSkor;
    entry.durationSec += to.durasiDetik;
    weekMap.set(wk, entry);
  }

  return Array.from(weekMap.values())
    .sort((a, b) => a.startDateKey.localeCompare(b.startDateKey))
    .slice(-12)
    .map((w) => ({
      weekLabel: w.startDateKey.slice(5),
      startDateKey: w.startDateKey,
      practiceAttempts: w.attempts,
      practiceAccuracyPct: w.attempts > 0 ? Math.round((w.correct / w.attempts) * 100) : 0,
      tryOutCount: w.toCount,
      avgTryOutScore: w.toCount > 0 ? Math.round(w.toScoreSum / w.toCount) : null,
      durationMin: Math.round(w.durationSec / 60),
    }));
}

export interface StudyRecommendation {
  id: string;
  priority: 'tinggi' | 'sedang' | 'baik';
  title: string;
  description: string;
  actionLabel: string;
  actionRoute: string;
}

export function generateRuleBasedRecommendations(input: {
  todayUniqueCount: number;
  dailyTarget: number;
  dueSpacedRepetitionCount: number;
  activeMistakesCount: number;
  weakestTopics: TopicMasteryItem[];
  subtestMetrics: SubtestMetrics;
  latestTryOut: TryOutSummaryItem | null;
  passingGrades: { TWK: number; TIU: number; TKP: number };
  avgTimePerQuestionSec: number;
}): StudyRecommendation[] {
  const recs: StudyRecommendation[] = [];

  if (input.dueSpacedRepetitionCount > 0) {
    recs.push({
      id: 'sr_due',
      priority: 'tinggi',
      title: `${input.dueSpacedRepetitionCount} Soal Jatuh Tempo Ulasan Spaced Repetition`,
      description:
        'Ulasan terjadwal hari ke-1/3/7/14/30/60 menjaga daya ingat jangka panjang terhadap soal yang pernah keliru.',
      actionLabel: 'Review Sekarang',
      actionRoute: '/bank-kesalahan',
    });
  }

  const remaining = Math.max(0, input.dailyTarget - input.todayUniqueCount);
  if (remaining > 0) {
    recs.push({
      id: 'daily_target',
      priority: input.todayUniqueCount === 0 ? 'tinggi' : 'sedang',
      title: `Sisa Target Hari Ini: ${remaining} Soal Unik`,
      description: `Anda telah menyelesaikan ${input.todayUniqueCount} dari target ${input.dailyTarget} soal harian (WIB).`,
      actionLabel: 'Mulai Latihan Hari Ini',
      actionRoute: '/latihan-harian',
    });
  }

  const weakest = input.weakestTopics.find((t) => t.attempts >= 2 && t.accuracyPct < 70);
  if (weakest) {
    recs.push({
      id: 'weak_topic',
      priority: 'tinggi',
      title: `Perkuat Materi ${weakest.category}: ${weakest.topic}`,
      description: `Akurasi pada topik ini masih ${weakest.accuracyPct}% (tingkat kesalahan ${weakest.errorRatePct}% dari ${weakest.attempts} pengerjaan).`,
      actionLabel: 'Latih Materi Terlemah',
      actionRoute: '/latihan-harian',
    });
  }

  if (input.latestTryOut) {
    const to = input.latestTryOut;
    if (to.examType === 'SKD') {
      const below: string[] = [];
      if (to.skorTWK < input.passingGrades.TWK) below.push(`TWK (${to.skorTWK}/${input.passingGrades.TWK})`);
      if (to.skorTIU < input.passingGrades.TIU) below.push(`TIU (${to.skorTIU}/${input.passingGrades.TIU})`);
      if (to.skorTKP < input.passingGrades.TKP) below.push(`TKP (${to.skorTKP}/${input.passingGrades.TKP})`);
      if (below.length > 0) {
        recs.push({
          id: 'to_pg_gap',
          priority: 'tinggi',
          title: `Fokus Kejar Ambang Batas: ${below.join(', ')}`,
          description:
            'Pada Try Out terakhir Anda masih berada di bawah passing grade pada subtes tersebut. Prioritaskan latihan soal berwaktu.',
          actionLabel: 'Simulasi Try Out',
          actionRoute: '/try-out',
        });
      }
    }
  } else {
    recs.push({
      id: 'first_to',
      priority: 'sedang',
      title: 'Ambil Simulasi Try Out CAT Pertama Anda',
      description:
        'Evaluasi baseline kemampuan TWK, TIU, dan TKP dengan simulasi CAT berbatas waktu untuk memetakan strategi belajar.',
      actionLabel: 'Buka Try Out',
      actionRoute: '/try-out',
    });
  }

  if (input.avgTimePerQuestionSec > 65) {
    recs.push({
      id: 'pace_warning',
      priority: 'sedang',
      title: `Percepat Ritme Pengerjaan (${input.avgTimePerQuestionSec} dtk/soal)`,
      description:
        'Standar kecepatan SKD CAT sekitar 54 detik per soal (110 soal dalam 100 menit). Latih sesi dengan timer aktif.',
      actionLabel: 'Latihan Pakai Timer',
      actionRoute: '/latihan-harian',
    });
  }

  if (
    input.subtestMetrics.tkpPointPct !== null &&
    input.subtestMetrics.tkpPointPct < 78 &&
    recs.length < 5
  ) {
    recs.push({
      id: 'tkp_opt',
      priority: 'sedang',
      title: `Optimalkan Pemilihan Opsi Poin 5 TKP (${input.subtestMetrics.tkpPointPct}%)`,
      description:
        'Rata-rata poin TKP Anda di bawah 78% skor maksimal. Biasakan mengidentifikasi indikator integritas dan pelayanan publik.',
      actionLabel: 'Latih Soal TKP',
      actionRoute: '/latihan-harian',
    });
  }

  if (recs.length === 0) {
    recs.push({
      id: 'keep_going',
      priority: 'baik',
      title: 'Performa Belajar Sangat Konsisten',
      description:
        'Target harian tercapai dan akurasi terjaga. Pertahankan ritme dengan simulasi Try Out berkala.',
      actionLabel: 'Lihat Statistik Detail',
      actionRoute: '/statistik',
    });
  }

  return recs.slice(0, 5);
}

export type EmpiricalDifficultyLabel = 'Mudah' | 'Sedang' | 'Sulit' | 'Belum Cukup Data';

export function classifyItemDifficulty(
  totalAttempts: number,
  correctCount: number
): { correctPct: number; label: EmpiricalDifficultyLabel } {
  if (totalAttempts <= 0) {
    return { correctPct: 0, label: 'Belum Cukup Data' };
  }
  const correctPct = Math.round((correctCount / totalAttempts) * 100);
  if (totalAttempts < 3) {
    return { correctPct, label: 'Belum Cukup Data' };
  }
  if (correctPct >= 70) return { correctPct, label: 'Mudah' };
  if (correctPct >= 35) return { correctPct, label: 'Sedang' };
  return { correctPct, label: 'Sulit' };
}
