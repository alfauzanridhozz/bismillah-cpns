import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInitialDemoSnapshot,
  DEMO_QUESTIONS,
  DEMO_TRYOUT_PACKAGES,
  getDemoImportSampleSpreadsheet,
  gradeDemoPracticeAnswer,
  gradeDemoPracticeSession,
  gradeDemoTryOutAttempt,
  simulateDemoBatchImport,
} from './demoData.ts';
import { parseSpreadsheetRowsToQuestions } from './questionImport.ts';

test('DEMO_QUESTIONS covers TWK, TIU, TKP, and SKB with valid keys and weights', () => {
  const categories = new Set(DEMO_QUESTIONS.map((q) => q.category));
  assert.equal(categories.has('TWK'), true);
  assert.equal(categories.has('TIU'), true);
  assert.equal(categories.has('TKP'), true);
  assert.equal(categories.has('Statistika BPS'), true);

  for (const q of DEMO_QUESTIONS) {
    assert.ok(q.questionText.length > 10);
    assert.ok(q.explanation.length > 10);
    if (q.category === 'TKP') {
      const weights = [q.scoreA, q.scoreB, q.scoreC, q.scoreD, q.scoreE];
      assert.ok(weights.every((w) => w >= 1 && w <= 5));
    }
  }
});

test('gradeDemoPracticeAnswer and gradeDemoPracticeSession compute TKP & TWK/TIU scores accurately', () => {
  const fbTwk = gradeDemoPracticeAnswer('DEMO_TWK_01', 'B');
  assert.ok(fbTwk);
  assert.equal(fbTwk.isCorrect, true);
  assert.equal(fbTwk.score, 5);

  const fbTkpBest = gradeDemoPracticeAnswer('DEMO_TKP_01', 'A');
  assert.ok(fbTkpBest);
  assert.equal(fbTkpBest.score, 5);
  assert.equal(fbTkpBest.isCorrect, true);

  const fbTkpLow = gradeDemoPracticeAnswer('DEMO_TKP_01', 'E');
  assert.ok(fbTkpLow);
  assert.equal(fbTkpLow.score, 1);
  assert.equal(fbTkpLow.isCorrect, false);

  const session = gradeDemoPracticeSession({
    sessionId: 'demo_s1',
    title: 'Sesi Test',
    questionIds: ['DEMO_TWK_01', 'DEMO_TIU_01', 'DEMO_TKP_01'],
    answers: {
      DEMO_TWK_01: 'B',
      DEMO_TIU_01: 'A', // salah
    },
    elapsedActiveSec: 90,
  });

  assert.equal(session.summary.correctCount, 1);
  assert.equal(session.summary.wrongCount, 1);
  assert.equal(session.summary.blankCount, 1);
  assert.equal(session.summary.totalScore, 5);
  assert.deepEqual(session.wrongQuestionIds, ['DEMO_TIU_01', 'DEMO_TKP_01']);
  assert.equal(session.categoryStatsDelta.TWK.correct, 1);
  assert.equal(session.categoryStatsDelta.TIU.wrong, 1);
});

test('gradeDemoTryOutAttempt evaluates SKD mini package breakdown and passing grade', () => {
  const skdPkg = DEMO_TRYOUT_PACKAGES[0];
  assert.equal(skdPkg.id, 'demo_skd_bps_01');
  const allCorrectAnswers: Record<string, string> = {};
  for (const id of skdPkg.questionIds) {
    const q = DEMO_QUESTIONS.find((item) => item.questionId === id)!;
    allCorrectAnswers[id] = q.correctAnswer;
  }

  const res = gradeDemoTryOutAttempt({
    resultId: 'res_1',
    pkg: skdPkg,
    answers: allCorrectAnswers,
    durasiDetik: 600,
    dateKey: '2026-06-15',
    createdAtSec: 1781500000,
  });

  assert.equal(res.result.totalSoal, skdPkg.questionIds.length);
  assert.equal(res.result.totalBenar, skdPkg.questionIds.length);
  assert.equal(res.result.totalSalah, 0);
  assert.equal(res.result.totalKosong, 0);
  assert.equal(res.result.lulusPassingGrade, true);
  assert.equal(res.items.length, skdPkg.questionIds.length);
});

test('buildInitialDemoSnapshot returns coherent dailyStats and tryOut history', () => {
  const snap = buildInitialDemoSnapshot('2026-06-15');
  assert.equal(snap.dailyStats.length, 12);
  assert.equal(snap.tryOuts.length, 4);
  assert.ok(snap.recentActivities.length >= 3);
  assert.equal(snap.dailyStats[snap.dailyStats.length - 1].dateKey, '2026-06-15');
});

test('getDemoImportSampleSpreadsheet and simulateDemoBatchImport showcase valid + failed + duplicate rows', () => {
  const raw = getDemoImportSampleSpreadsheet();
  const parsed = parseSpreadsheetRowsToQuestions(raw);
  assert.equal(parsed.missingHeaders.length, 0);
  assert.equal(parsed.validRows.length, 4);
  assert.equal(parsed.failedRows.length, 2);
  assert.deepEqual(parsed.duplicateIdsInFile, ['BPS_TWK_101']);

  const firstRun = simulateDemoBatchImport(parsed.validRows, new Set(), false);
  assert.equal(firstRun.importedCount, 4);
  assert.equal(firstRun.updatedCount, 0);
  assert.equal(firstRun.skippedDuplicates.length, 0);

  const secondSkip = simulateDemoBatchImport(parsed.validRows, new Set(firstRun.nextIds), false);
  assert.equal(secondSkip.importedCount, 0);
  assert.equal(secondSkip.skippedDuplicates.length, 4);

  const secondOverwrite = simulateDemoBatchImport(parsed.validRows, new Set(firstRun.nextIds), true);
  assert.equal(secondOverwrite.updatedCount, 4);
});
