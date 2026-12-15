import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateDailyQuestions,
  computeDailyStatsUpdate,
  evaluateTryOutSubmission,
} from './studyDistribution.ts';

test('allocateDailyQuestions produces exact 50/25/15/10 split when all buckets have sufficient stock', () => {
  const unseenIds = Array.from({ length: 20 }, (_, i) => `NEW_${i}`);
  const mistakeIds = Array.from({ length: 20 }, (_, i) => `ERR_${i}`);
  const weakestIds = Array.from({ length: 20 }, (_, i) => `WEAK_${i}`);
  const reviewIds = Array.from({ length: 20 }, (_, i) => `REV_${i}`);

  const result = allocateDailyQuestions({
    targetCount: 20,
    unseenIds,
    mistakeIds,
    weakestIds,
    reviewIds,
  });

  assert.equal(result.selectedIds.length, 20);
  assert.deepEqual(result.breakdown, {
    newCount: 10,
    mistakeCount: 5,
    weakestCount: 3,
    reviewCount: 2,
  });
  assert.equal(new Set(result.selectedIds).size, 20);
});

test('allocateDailyQuestions adjusts proportions cleanly when mistakes/weakest/review stock is short', () => {
  const result = allocateDailyQuestions({
    targetCount: 20,
    unseenIds: Array.from({ length: 25 }, (_, i) => `NEW_${i}`),
    mistakeIds: ['ERR_1'],
    weakestIds: [],
    reviewIds: ['REV_1'],
  });

  assert.equal(result.selectedIds.length, 20);
  assert.equal(result.breakdown.mistakeCount, 1);
  assert.equal(result.breakdown.weakestCount, 0);
  assert.equal(result.breakdown.reviewCount, 1);
  assert.equal(result.breakdown.newCount, 18);
});

test('computeDailyStatsUpdate aggregates WIB daily totals and prevents double-counting on refresh', () => {
  const initial = {
    userId: 'u1',
    dateKey: '2026-12-15',
    totalAttempts: 0,
    uniqueQuestionIds: [] as string[],
    newQuestionsCount: 0,
    repeatCount: 0,
    correctCount: 0,
    wrongCount: 0,
    totalDurationSec: 0,
    countedAttemptIds: [] as string[],
  };

  const previouslySeen = new Set(['Q_OLD']);

  const batch1 = computeDailyStatsUpdate(
    initial,
    [
      { attemptId: 's1_Q1', questionId: 'Q1', isCorrect: true, activeDurationSec: 25 },
      { attemptId: 's1_Q_OLD', questionId: 'Q_OLD', isCorrect: false, activeDurationSec: 40 },
    ],
    previouslySeen
  );

  assert.equal(batch1.addedCount, 2);
  assert.equal(batch1.updated.totalAttempts, 2);
  assert.equal(batch1.updated.uniqueQuestionIds.length, 2);
  assert.equal(batch1.updated.newQuestionsCount, 1);
  assert.equal(batch1.updated.repeatCount, 1);
  assert.equal(batch1.updated.correctCount, 1);
  assert.equal(batch1.updated.wrongCount, 1);
  assert.equal(batch1.updated.totalDurationSec, 65);

  const batch2 = computeDailyStatsUpdate(
    batch1.updated,
    [
      { attemptId: 's1_Q1', questionId: 'Q1', isCorrect: true, activeDurationSec: 25 },
      { attemptId: 's2_Q1', questionId: 'Q1', isCorrect: true, activeDurationSec: 15 },
    ],
    previouslySeen
  );

  assert.equal(batch2.addedCount, 1);
  assert.equal(batch2.updated.totalAttempts, 3);
  assert.equal(batch2.updated.uniqueQuestionIds.length, 2);
  assert.equal(batch2.updated.newQuestionsCount, 1);
  assert.equal(batch2.updated.repeatCount, 2);
  assert.equal(batch2.updated.totalDurationSec, 80);
});

test('evaluateTryOutSubmission scores SKD TWK/TIU (+5/0), TKP (1-5), blank (0), and passing grade', () => {
  const result = evaluateTryOutSubmission({
    questions: [
      { questionId: 'Q_TWK', examType: 'SKD', category: 'TWK', topic: 'Pancasila' },
      { questionId: 'Q_TIU', examType: 'SKD', category: 'TIU', topic: 'Numerik' },
      { questionId: 'Q_TKP', examType: 'SKD', category: 'TKP', topic: 'Pelayanan' },
    ],
    secretsById: {
      Q_TWK: {
        questionId: 'Q_TWK',
        examType: 'SKD',
        category: 'TWK',
        correctAnswer: 'B',
        scoreA: 0,
        scoreB: 5,
        scoreC: 0,
        scoreD: 0,
        scoreE: 0,
        explanation: 'Pembahasan TWK',
      },
      Q_TIU: {
        questionId: 'Q_TIU',
        examType: 'SKD',
        category: 'TIU',
        correctAnswer: 'C',
        scoreA: 0,
        scoreB: 0,
        scoreC: 5,
        scoreD: 0,
        scoreE: 0,
        explanation: 'Pembahasan TIU',
      },
      Q_TKP: {
        questionId: 'Q_TKP',
        examType: 'SKD',
        category: 'TKP',
        correctAnswer: 'A',
        scoreA: 5,
        scoreB: 4,
        scoreC: 3,
        scoreD: 2,
        scoreE: 1,
        explanation: 'Pembahasan TKP',
      },
    },
    answers: {
      Q_TWK: 'B',
      Q_TIU: '',
      Q_TKP: 'C',
    },
    examType: 'SKD',
    passingGrades: { TWK: 5, TIU: 5, TKP: 3 },
    startedAtMs: 1_000_000,
    submittedAtMs: 1_120_000,
    durasiMenit: 100,
  });

  assert.equal(result.skorTWK, 5);
  assert.equal(result.skorTIU, 0);
  assert.equal(result.skorTKP, 3);
  assert.equal(result.totalSkor, 8);
  assert.equal(result.totalBenar, 1);
  assert.equal(result.totalSalah, 1);
  assert.equal(result.totalKosong, 1);
  assert.equal(result.lulusPassingGrade, false);
  assert.equal(result.durasiDetik, 120);
  assert.deepEqual(result.wrongQuestionIds, ['Q_TIU', 'Q_TKP']);
});
