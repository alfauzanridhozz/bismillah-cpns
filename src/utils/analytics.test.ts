import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToJakartaDateKey,
  buildActivityHeatmap,
  classifyItemDifficulty,
  computeNextSpacedRepetition,
  computeStreaks,
  computeSubtestMetrics,
  computeTopicMastery,
  computeTryOutAggregates,
  computeWeeklyProgress,
  filterDateKeyInRange,
  generateRuleBasedRecommendations,
  isSpacedRepetitionDue,
  SPACED_REPETITION_INTERVALS,
  type EnrichedDailyStat,
  type TryOutSummaryItem,
} from './analytics.ts';

test('SPACED_REPETITION_INTERVALS follows 1, 3, 7, 14, 30, 60 day schedule', () => {
  assert.deepEqual([...SPACED_REPETITION_INTERVALS], [1, 3, 7, 14, 30, 60]);
  const r0 = computeNextSpacedRepetition(0, '2026-06-01');
  assert.equal(r0.intervalDays, 1);
  assert.equal(r0.nextReviewDateKey, '2026-06-02');
  assert.equal(r0.nextStage, 1);

  const r3 = computeNextSpacedRepetition(3, '2026-06-01');
  assert.equal(r3.intervalDays, 14);
  assert.equal(r3.nextReviewDateKey, '2026-06-15');

  const r5 = computeNextSpacedRepetition(5, '2026-06-01');
  assert.equal(r5.intervalDays, 60);
  assert.equal(r5.nextReviewDateKey, '2026-07-31');

  assert.equal(isSpacedRepetitionDue('2026-06-01', '2026-06-02'), true);
  assert.equal(isSpacedRepetitionDue('2026-06-05', '2026-06-02'), false);
});

test('computeStreaks calculates current and longest streaks in Asia/Jakarta dates', () => {
  const s1 = computeStreaks(
    ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-10', '2026-05-11'],
    '2026-05-12'
  );
  // Active yesterday (2026-05-11) counts as current streak = 2; longest = 3
  assert.equal(s1.currentStreak, 2);
  assert.equal(s1.longestStreak, 3);
  assert.equal(s1.activeDaysTotal, 5);

  // Broken streak (last active 2 days ago)
  const s2 = computeStreaks(['2026-05-01', '2026-05-02'], '2026-05-05');
  assert.equal(s2.currentStreak, 0);
  assert.equal(s2.longestStreak, 2);
});

test('buildActivityHeatmap builds contiguous days with Try Out + Practice combined', () => {
  const daily: EnrichedDailyStat[] = [
    {
      dateKey: '2026-06-09',
      totalAttempts: 12,
      uniqueQuestionIds: ['q1', 'q2'],
      newQuestionsCount: 2,
      repeatCount: 10,
      correctCount: 9,
      wrongCount: 3,
      totalDurationSec: 420,
    },
    {
      dateKey: '2026-06-10',
      totalAttempts: 45,
      uniqueQuestionIds: ['q3'],
      newQuestionsCount: 1,
      repeatCount: 44,
      correctCount: 40,
      wrongCount: 5,
      totalDurationSec: 1200,
    },
  ];
  const cells = buildActivityHeatmap(daily, [], '2026-06-10', 14);
  assert.equal(cells.length, 14);
  assert.equal(cells[cells.length - 1].dateKey, '2026-06-10');
  assert.equal(cells[cells.length - 1].level, 4);
  assert.equal(cells[cells.length - 2].level, 2);
  assert.equal(cells[0].level, 0);
});

test('computeSubtestMetrics calculates TWK/TIU accuracy and TKP point percentage separately or combined', () => {
  const daily: EnrichedDailyStat[] = [
    {
      dateKey: '2026-06-10',
      totalAttempts: 15,
      uniqueQuestionIds: [],
      newQuestionsCount: 0,
      repeatCount: 0,
      correctCount: 0,
      wrongCount: 0,
      totalDurationSec: 500,
      categoryStats: {
        TWK: { attempts: 10, correct: 8, wrong: 2, score: 40, maxScore: 50, durationSec: 200 },
        TIU: { attempts: 5, correct: 3, wrong: 2, score: 15, maxScore: 25, durationSec: 150 },
        TKP: { attempts: 4, correct: 2, wrong: 2, score: 16, maxScore: 20, durationSec: 150 },
      },
    },
  ];

  const practiceOnly = computeSubtestMetrics(daily, [], 'practice');
  assert.equal(practiceOnly.twkAccuracyPct, 80);
  assert.equal(practiceOnly.tiuAccuracyPct, 60);
  assert.equal(practiceOnly.tkpPointPct, 80);
});

test('computeTryOutAggregates computes total, latest, highest, and avg of last 5 TOs', () => {
  const tos: TryOutSummaryItem[] = [1, 2, 3, 4, 5, 6].map((idx) => ({
    id: `r${idx}`,
    packageId: 'pkg1',
    packageJudul: `TO ${idx}`,
    examType: 'SKD',
    skorTWK: 80,
    skorTIU: 100,
    skorTKP: 180,
    skorSKB: 0,
    totalSkor: 300 + idx * 20,
    lulusPassingGrade: true,
    durasiDetik: 3000,
    totalSoal: 110,
    totalBenar: 70,
    totalSalah: 40,
    totalKosong: 0,
    dateKey: addDaysToJakartaDateKey('2026-06-01', idx),
    createdAtSec: idx * 1000,
  }));

  const agg = computeTryOutAggregates(tos);
  assert.equal(agg.totalTO, 6);
  assert.equal(agg.latestScore, 420);
  assert.equal(agg.highestScore, 420);
  // Last 5 = 340, 360, 380, 400, 420 -> avg = 380
  assert.equal(agg.avgLast5, 380);
});

test('computeTopicMastery, filterDateKeyInRange, computeWeeklyProgress, recommendations, and item difficulty work deterministically', () => {
  assert.equal(filterDateKeyInRange('2026-06-10', 'today', '2026-06-10'), true);
  assert.equal(filterDateKeyInRange('2026-06-04', '7d', '2026-06-10'), true);
  assert.equal(filterDateKeyInRange('2026-06-03', '7d', '2026-06-10'), false);
  assert.equal(filterDateKeyInRange('2026-06-05', 'custom', '2026-06-10', '2026-06-01', '2026-06-06'), true);

  const daily: EnrichedDailyStat[] = [
    {
      dateKey: '2026-06-10',
      totalAttempts: 10,
      uniqueQuestionIds: ['q1'],
      newQuestionsCount: 1,
      repeatCount: 9,
      correctCount: 4,
      wrongCount: 6,
      totalDurationSec: 700,
      topicStats: {
        'TWK::Pilar Negara': {
          category: 'TWK',
          topic: 'Pilar Negara',
          attempts: 6,
          correct: 2,
          wrong: 4,
          score: 10,
          maxScore: 30,
          durationSec: 400,
        },
      },
    },
  ];
  const topics = computeTopicMastery(daily);
  assert.equal(topics[0].topic, 'Pilar Negara');
  assert.equal(topics[0].accuracyPct, 33);
  assert.equal(topics[0].errorRatePct, 67);
  assert.equal(topics[0].masteryLevel, 'Perlu Fokus');

  const weekly = computeWeeklyProgress(daily, []);
  assert.equal(weekly.length, 1);
  assert.equal(weekly[0].practiceAttempts, 10);

  const recs = generateRuleBasedRecommendations({
    todayUniqueCount: 5,
    dailyTarget: 30,
    dueSpacedRepetitionCount: 3,
    activeMistakesCount: 4,
    weakestTopics: topics,
    subtestMetrics: computeSubtestMetrics(daily, [], 'overall'),
    latestTryOut: null,
    passingGrades: { TWK: 65, TIU: 80, TKP: 166 },
    avgTimePerQuestionSec: 70,
  });
  assert.ok(recs.some((r) => r.id === 'sr_due'));
  assert.ok(recs.some((r) => r.id === 'weak_topic'));
  assert.ok(recs.some((r) => r.id === 'pace_warning'));

  assert.equal(classifyItemDifficulty(10, 8).label, 'Mudah');
  assert.equal(classifyItemDifficulty(10, 5).label, 'Sedang');
  assert.equal(classifyItemDifficulty(10, 2).label, 'Sulit');
  assert.equal(classifyItemDifficulty(2, 2).label, 'Belum Cukup Data');
});
