import {
  buildInitialDemoSnapshot,
  type DemoDashboardSnapshot,
  type DemoTryOutDetailResult,
} from './demoData.ts';
import { getJakartaDateKey } from './cpnsRules.ts';
import type { EnrichedDailyStat } from './analytics.ts';

function getJakartaTimeString(date: Date): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

const DEMO_SNAPSHOT_STORAGE_KEY = 'rtc_demo_snapshot_v1';
const DEMO_IMPORTED_IDS_STORAGE_KEY = 'rtc_demo_imported_ids_v1';

export function loadDemoSnapshot(): DemoDashboardSnapshot {
  const todayKey = getJakartaDateKey(new Date());
  if (typeof window === 'undefined') {
    return buildInitialDemoSnapshot(todayKey);
  }
  try {
    const raw = window.localStorage.getItem(DEMO_SNAPSHOT_STORAGE_KEY);
    if (!raw) {
      const initial = buildInitialDemoSnapshot(todayKey);
      window.localStorage.setItem(DEMO_SNAPSHOT_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as DemoDashboardSnapshot;
    if (!parsed || !Array.isArray(parsed.dailyStats) || !Array.isArray(parsed.tryOuts)) {
      const initial = buildInitialDemoSnapshot(todayKey);
      window.localStorage.setItem(DEMO_SNAPSHOT_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    return parsed;
  } catch {
    return buildInitialDemoSnapshot(todayKey);
  }
}

export function saveDemoSnapshot(snapshot: DemoDashboardSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Abaikan jika storage penuh
  }
}

export function resetDemoSnapshot(): DemoDashboardSnapshot {
  const fresh = buildInitialDemoSnapshot(getJakartaDateKey(new Date()));
  saveDemoSnapshot(fresh);
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(DEMO_IMPORTED_IDS_STORAGE_KEY);
  }
  return fresh;
}

export function recordDemoPracticeCompletion(params: {
  title: string;
  questionIds: string[];
  wrongQuestionIds: string[];
  correctCount: number;
  wrongCount: number;
  totalScore: number;
  elapsedActiveSec: number;
  categoryStatsDelta: NonNullable<EnrichedDailyStat['categoryStats']>;
  topicStatsDelta: NonNullable<EnrichedDailyStat['topicStats']>;
}): DemoDashboardSnapshot {
  const snap = loadDemoSnapshot();
  const todayKey = getJakartaDateKey(new Date());
  const nowSec = Math.floor(Date.now() / 1000);

  const seenSet = new Set(snap.seenQuestionIds);
  let newCount = 0;
  let repeatCount = 0;
  for (const id of params.questionIds) {
    if (seenSet.has(id)) repeatCount += 1;
    else {
      newCount += 1;
      seenSet.add(id);
    }
  }

  const dailyList = [...snap.dailyStats];
  const existingIdx = dailyList.findIndex((d) => d.dateKey === todayKey);
  const currentDay: EnrichedDailyStat =
    existingIdx >= 0
      ? {
          ...dailyList[existingIdx],
          uniqueQuestionIds: [...dailyList[existingIdx].uniqueQuestionIds],
          categoryStats: { ...(dailyList[existingIdx].categoryStats ?? {}) },
          topicStats: { ...(dailyList[existingIdx].topicStats ?? {}) },
        }
      : {
          dateKey: todayKey,
          totalAttempts: 0,
          uniqueQuestionIds: [],
          newQuestionsCount: 0,
          repeatCount: 0,
          correctCount: 0,
          wrongCount: 0,
          totalDurationSec: 0,
          categoryStats: {},
          topicStats: {},
          tryOutCount: 0,
        };

  const dayUnique = new Set(currentDay.uniqueQuestionIds);
  for (const qId of params.questionIds) dayUnique.add(qId);

  currentDay.totalAttempts += params.questionIds.length;
  currentDay.uniqueQuestionIds = Array.from(dayUnique);
  currentDay.newQuestionsCount += newCount;
  currentDay.repeatCount += repeatCount;
  currentDay.correctCount += params.correctCount;
  currentDay.wrongCount += params.wrongCount;
  currentDay.totalDurationSec += params.elapsedActiveSec;

  for (const [cat, delta] of Object.entries(params.categoryStatsDelta)) {
    const prev = currentDay.categoryStats?.[cat] ?? {
      attempts: 0,
      correct: 0,
      wrong: 0,
      score: 0,
      maxScore: 0,
      durationSec: 0,
    };
    currentDay.categoryStats![cat] = {
      attempts: prev.attempts + delta.attempts,
      correct: prev.correct + delta.correct,
      wrong: prev.wrong + delta.wrong,
      score: prev.score + delta.score,
      maxScore: prev.maxScore + delta.maxScore,
      durationSec: prev.durationSec + delta.durationSec,
    };
  }

  for (const [key, delta] of Object.entries(params.topicStatsDelta)) {
    const prev = currentDay.topicStats?.[key] ?? {
      category: delta.category,
      topic: delta.topic,
      attempts: 0,
      correct: 0,
      wrong: 0,
      score: 0,
      maxScore: 0,
      durationSec: 0,
    };
    currentDay.topicStats![key] = {
      ...prev,
      attempts: prev.attempts + delta.attempts,
      correct: prev.correct + delta.correct,
      wrong: prev.wrong + delta.wrong,
      score: prev.score + delta.score,
      maxScore: prev.maxScore + delta.maxScore,
      durationSec: prev.durationSec + delta.durationSec,
    };
  }

  if (existingIdx >= 0) dailyList[existingIdx] = currentDay;
  else dailyList.push(currentDay);

  const mistakeSet = new Set(snap.mistakeQuestionIds);
  for (const id of params.wrongQuestionIds) mistakeSet.add(id);

  const nextSnap: DemoDashboardSnapshot = {
    ...snap,
    dailyStats: dailyList.sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    seenQuestionIds: Array.from(seenSet),
    mistakeQuestionIds: Array.from(mistakeSet),
    mistakesCount: mistakeSet.size,
    recentActivities: [
      {
        id: `demo_pr_${Date.now().toString(36)}`,
        kind: 'Latihan' as const,
        title: `${params.title} (Demo)`,
        detail: `${params.questionIds.length} soal · Skor ${params.totalScore} · ${params.correctCount} benar`,
        createdAtText: `${todayKey} ${getJakartaTimeString(new Date())} WIB`,
        createdAtSec: nowSec,
        route: '/latihan-harian',
      },
      ...snap.recentActivities,
    ].slice(0, 10),
  };

  saveDemoSnapshot(nextSnap);
  return nextSnap;
}

export function recordDemoTryOutCompletion(detail: DemoTryOutDetailResult): DemoDashboardSnapshot {
  const snap = loadDemoSnapshot();
  const r = detail.result;

  const dailyList = [...snap.dailyStats];
  const existingIdx = dailyList.findIndex((d) => d.dateKey === r.dateKey);
  if (existingIdx >= 0) {
    dailyList[existingIdx] = {
      ...dailyList[existingIdx],
      tryOutCount: (dailyList[existingIdx].tryOutCount ?? 0) + 1,
    };
  } else {
    dailyList.push({
      dateKey: r.dateKey,
      totalAttempts: 0,
      uniqueQuestionIds: [],
      newQuestionsCount: 0,
      repeatCount: 0,
      correctCount: 0,
      wrongCount: 0,
      totalDurationSec: 0,
      tryOutCount: 1,
    });
  }

  const nextTryOuts = [
    {
      id: r.id,
      packageId: r.packageId,
      packageJudul: r.packageJudul,
      examType: (r.examType === 'SKB' ? 'SKB' : 'SKD') as 'SKD' | 'SKB',
      skorTWK: r.skorTWK,
      skorTIU: r.skorTIU,
      skorTKP: r.skorTKP,
      skorSKB: r.skorSKB,
      totalSkor: r.totalSkor,
      lulusPassingGrade: r.lulusPassingGrade,
      durasiDetik: r.durasiDetik,
      totalSoal: r.totalSoal,
      totalBenar: r.totalBenar,
      totalSalah: r.totalSalah,
      totalKosong: r.totalKosong,
      dateKey: r.dateKey,
      createdAtSec: r.createdAtSec,
      categoryBreakdown: r.categoryBreakdown.map((c) => ({
        category: c.category,
        totalQuestions: c.totalQuestions,
        correctCount: c.correctCount,
        wrongCount: c.wrongCount,
        blankCount: c.blankCount,
        score: c.score,
        maxScore: c.maxScore,
      })),
    },
    ...snap.tryOuts,
  ].sort((a, b) => b.createdAtSec - a.createdAtSec);

  const nextSnap: DemoDashboardSnapshot = {
    ...snap,
    dailyStats: dailyList.sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    tryOuts: nextTryOuts,
    tryOutDetails: {
      ...snap.tryOutDetails,
      [r.id]: detail,
    },
    recentActivities: [
      {
        id: `demo_to_${Date.now().toString(36)}`,
        kind: 'Try Out' as const,
        title: r.packageJudul,
        detail: `Skor ${r.totalSkor} · ${r.lulusPassingGrade ? 'Lulus PG' : 'Belum Lulus PG'}`,
        createdAtText: `${r.dateKey} ${getJakartaTimeString(new Date())} WIB`,
        createdAtSec: r.createdAtSec,
        route: '/try-out',
      },
      ...snap.recentActivities,
    ].slice(0, 10),
  };

  saveDemoSnapshot(nextSnap);
  return nextSnap;
}

export function loadDemoImportedIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(DEMO_IMPORTED_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveDemoImportedIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_IMPORTED_IDS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Abaikan error kuota
  }
}
