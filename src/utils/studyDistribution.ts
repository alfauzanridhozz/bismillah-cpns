import type { AnswerOption, ExamType } from './questionImport';

export interface DailyAllocationInput {
  targetCount: number;
  unseenIds: string[];
  mistakeIds: string[];
  weakestIds: string[];
  reviewIds: string[];
}

export interface DailyAllocationResult {
  selectedIds: string[];
  breakdown: {
    newCount: number;
    mistakeCount: number;
    weakestCount: number;
    reviewCount: number;
  };
}

export function allocateDailyQuestions(input: DailyAllocationInput): DailyAllocationResult {
  const target = Math.max(0, Math.floor(input.targetCount));
  if (target === 0) {
    return {
      selectedIds: [],
      breakdown: { newCount: 0, mistakeCount: 0, weakestCount: 0, reviewCount: 0 },
    };
  }

  const buckets: { key: 'newCount' | 'mistakeCount' | 'weakestCount' | 'reviewCount'; weight: number; pool: string[] }[] = [
    { key: 'newCount', weight: 0.5, pool: [...input.unseenIds] },
    { key: 'mistakeCount', weight: 0.25, pool: [...input.mistakeIds] },
    { key: 'weakestCount', weight: 0.15, pool: [...input.weakestIds] },
    { key: 'reviewCount', weight: 0.1, pool: [...input.reviewIds] },
  ];

  const exactQuotas = buckets.map((b) => target * b.weight);
  const quotas = exactQuotas.map((q) => Math.floor(q));
  let remainder = target - quotas.reduce((sum, q) => sum + q, 0);

  const remaindersIdx = exactQuotas
    .map((q, idx) => ({ idx, frac: q - Math.floor(q) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of remaindersIdx) {
    if (remainder <= 0) break;
    quotas[item.idx] += 1;
    remainder -= 1;
  }

  const chosenSet = new Set<string>();
  const selectedIds: string[] = [];
  const breakdown = {
    newCount: 0,
    mistakeCount: 0,
    weakestCount: 0,
    reviewCount: 0,
  };

  buckets.forEach((bucket, idx) => {
    let take = quotas[idx];
    for (const qId of bucket.pool) {
      if (take <= 0 || selectedIds.length >= target) break;
      if (!chosenSet.has(qId)) {
        chosenSet.add(qId);
        selectedIds.push(qId);
        breakdown[bucket.key] += 1;
        take -= 1;
      }
    }
  });

  if (selectedIds.length < target) {
    for (const bucket of buckets) {
      for (const qId of bucket.pool) {
        if (selectedIds.length >= target) break;
        if (!chosenSet.has(qId)) {
          chosenSet.add(qId);
          selectedIds.push(qId);
          breakdown[bucket.key] += 1;
        }
      }
      if (selectedIds.length >= target) break;
    }
  }

  return { selectedIds, breakdown };
}

export interface DailyCategoryStat {
  attempts: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  durationSec: number;
}

export interface DailyTopicStat {
  category: string;
  topic: string;
  attempts: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  durationSec: number;
}

export interface DailyPracticeStatRecord {
  userId: string;
  dateKey: string;
  totalAttempts: number;
  uniqueQuestionIds: string[];
  newQuestionsCount: number;
  repeatCount: number;
  correctCount: number;
  wrongCount: number;
  totalDurationSec: number;
  countedAttemptIds: string[];
  categoryStats?: Record<string, DailyCategoryStat>;
  topicStats?: Record<string, DailyTopicStat>;
  tryOutCount?: number;
  tryOutTotalDurationSec?: number;
  tryOutAttemptsCount?: number;
  tryOutCorrectCount?: number;
}

export interface IncomingPracticeAttempt {
  attemptId: string;
  questionId: string;
  isCorrect: boolean;
  activeDurationSec: number;
  category?: string;
  topic?: string;
  score?: number;
  maxScore?: number;
}

export function computeDailyStatsUpdate(
  current: DailyPracticeStatRecord,
  incomingAttempts: IncomingPracticeAttempt[],
  previouslySeenBeforeToday: Set<string> = new Set()
): { updated: DailyPracticeStatRecord; addedCount: number } {
  const countedSet = new Set(current.countedAttemptIds);
  const uniqueTodaySet = new Set(current.uniqueQuestionIds);

  let totalAttempts = current.totalAttempts;
  let newQuestionsCount = current.newQuestionsCount;
  let repeatCount = current.repeatCount;
  let correctCount = current.correctCount;
  let wrongCount = current.wrongCount;
  let totalDurationSec = current.totalDurationSec;
  let addedCount = 0;

  const categoryStats: Record<string, DailyCategoryStat> = {
    ...(current.categoryStats ?? {}),
  };
  const topicStats: Record<string, DailyTopicStat> = {
    ...(current.topicStats ?? {}),
  };

  for (const att of incomingAttempts) {
    if (!att.attemptId || countedSet.has(att.attemptId)) {
      continue;
    }
    countedSet.add(att.attemptId);
    addedCount += 1;
    totalAttempts += 1;

    const alreadySeenToday = uniqueTodaySet.has(att.questionId);
    const seenBeforeToday = previouslySeenBeforeToday.has(att.questionId);

    if (!alreadySeenToday) {
      uniqueTodaySet.add(att.questionId);
      if (seenBeforeToday) {
        repeatCount += 1;
      } else {
        newQuestionsCount += 1;
      }
    } else {
      repeatCount += 1;
    }

    if (att.isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }

    const dur = Math.max(0, Math.round(att.activeDurationSec));
    totalDurationSec += dur;

    const cat = (att.category ?? '').trim();
    const scoreEarned = Math.max(0, Number(att.score ?? (att.isCorrect ? 5 : 0)));
    const maxScore = Math.max(1, Number(att.maxScore ?? 5));

    if (cat) {
      const prevCat = categoryStats[cat] ?? {
        attempts: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        maxScore: 0,
        durationSec: 0,
      };
      categoryStats[cat] = {
        attempts: prevCat.attempts + 1,
        correct: prevCat.correct + (att.isCorrect ? 1 : 0),
        wrong: prevCat.wrong + (att.isCorrect ? 0 : 1),
        score: prevCat.score + scoreEarned,
        maxScore: prevCat.maxScore + maxScore,
        durationSec: prevCat.durationSec + dur,
      };
    }

    const topicName = (att.topic ?? '').trim();
    if (topicName) {
      const tKey = `${cat || 'UMUM'}::${topicName}`.slice(0, 120);
      const prevTopic = topicStats[tKey] ?? {
        category: cat || 'UMUM',
        topic: topicName,
        attempts: 0,
        correct: 0,
        wrong: 0,
        score: 0,
        maxScore: 0,
        durationSec: 0,
      };
      topicStats[tKey] = {
        category: prevTopic.category,
        topic: prevTopic.topic,
        attempts: prevTopic.attempts + 1,
        correct: prevTopic.correct + (att.isCorrect ? 1 : 0),
        wrong: prevTopic.wrong + (att.isCorrect ? 0 : 1),
        score: prevTopic.score + scoreEarned,
        maxScore: prevTopic.maxScore + maxScore,
        durationSec: prevTopic.durationSec + dur,
      };
    }
  }

  return {
    addedCount,
    updated: {
      userId: current.userId,
      dateKey: current.dateKey,
      totalAttempts,
      uniqueQuestionIds: Array.from(uniqueTodaySet).slice(-500),
      newQuestionsCount,
      repeatCount,
      correctCount,
      wrongCount,
      totalDurationSec,
      countedAttemptIds: Array.from(countedSet).slice(-500),
      categoryStats,
      topicStats,
      ...(current.tryOutCount !== undefined ? { tryOutCount: current.tryOutCount } : {}),
      ...(current.tryOutTotalDurationSec !== undefined
        ? { tryOutTotalDurationSec: current.tryOutTotalDurationSec }
        : {}),
      ...(current.tryOutAttemptsCount !== undefined
        ? { tryOutAttemptsCount: current.tryOutAttemptsCount }
        : {}),
      ...(current.tryOutCorrectCount !== undefined
        ? { tryOutCorrectCount: current.tryOutCorrectCount }
        : {}),
    },
  };
}

export interface TryOutQuestionSecret {
  questionId: string;
  examType: ExamType;
  category: string;
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
}

export interface TryOutQuestionPublic {
  questionId: string;
  examType: ExamType;
  category: string;
  topic: string;
}

export interface CategoryBreakdownItem {
  category: string;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  score: number;
  maxScore: number;
  passingGrade: number | null;
  passed: boolean | null;
}

export interface TryOutEvaluationResult {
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
  categoryBreakdown: CategoryBreakdownItem[];
  wrongQuestionIds: string[];
  weakTopics: { topic: string; category: string; wrongCount: number }[];
  itemReviews: {
    questionId: string;
    category: string;
    topic: string;
    selectedAnswer: AnswerOption | '';
    correctAnswer: AnswerOption;
    scoreEarned: number;
    maxScore: number;
    isCorrect: boolean;
    explanation: string;
  }[];
}

export function evaluateTryOutSubmission(params: {
  questions: TryOutQuestionPublic[];
  secretsById: Record<string, TryOutQuestionSecret>;
  answers: Record<string, string>;
  examType: ExamType;
  passingGrades: { TWK: number; TIU: number; TKP: number; SKB?: number };
  startedAtMs: number;
  submittedAtMs: number;
  durasiMenit: number;
}): TryOutEvaluationResult {
  const {
    questions,
    secretsById,
    answers,
    examType,
    passingGrades,
    startedAtMs,
    submittedAtMs,
    durasiMenit,
  } = params;

  let skorTWK = 0;
  let skorTIU = 0;
  let skorTKP = 0;
  let skorSKB = 0;
  let totalBenar = 0;
  let totalSalah = 0;
  let totalKosong = 0;

  const wrongQuestionIds: string[] = [];
  const topicWrongMap = new Map<string, { topic: string; category: string; wrongCount: number }>();
  const catMap = new Map<string, CategoryBreakdownItem>();
  const itemReviews: TryOutEvaluationResult['itemReviews'] = [];

  for (const q of questions) {
    const secret = secretsById[q.questionId];
    const cat = q.category || secret?.category || 'UMUM';
    const rawAns = String(answers[q.questionId] ?? '').trim().toUpperCase();
    const selectedAnswer = (['A', 'B', 'C', 'D', 'E'].includes(rawAns) ? rawAns : '') as AnswerOption | '';

    if (!catMap.has(cat)) {
      const pg =
        cat === 'TWK'
          ? passingGrades.TWK
          : cat === 'TIU'
            ? passingGrades.TIU
            : cat === 'TKP'
              ? passingGrades.TKP
              : null;
      catMap.set(cat, {
        category: cat,
        totalQuestions: 0,
        correctCount: 0,
        wrongCount: 0,
        blankCount: 0,
        score: 0,
        maxScore: 0,
        passingGrade: pg,
        passed: null,
      });
    }
    const catEntry = catMap.get(cat)!;
    catEntry.totalQuestions += 1;

    const maxScore = secret
      ? Math.max(secret.scoreA, secret.scoreB, secret.scoreC, secret.scoreD, secret.scoreE, 5)
      : 5;
    catEntry.maxScore += maxScore;

    let scoreEarned = 0;
    let isCorrect = false;

    if (!selectedAnswer || !secret) {
      totalKosong += 1;
      catEntry.blankCount += 1;
      wrongQuestionIds.push(q.questionId);
      const tKey = `${cat}|${q.topic || 'Umum'}`;
      const existingTopic = topicWrongMap.get(tKey) ?? {
        topic: q.topic || 'Umum',
        category: cat,
        wrongCount: 0,
      };
      existingTopic.wrongCount += 1;
      topicWrongMap.set(tKey, existingTopic);
    } else if (cat === 'TKP') {
      const scoreKey = `score${selectedAnswer}` as
        | 'scoreA'
        | 'scoreB'
        | 'scoreC'
        | 'scoreD'
        | 'scoreE';
      scoreEarned = Number(secret[scoreKey] ?? 0);
      isCorrect = scoreEarned >= 5 || selectedAnswer === secret.correctAnswer;
      if (isCorrect) {
        totalBenar += 1;
        catEntry.correctCount += 1;
      } else {
        totalSalah += 1;
        catEntry.wrongCount += 1;
        if (scoreEarned < 4) {
          wrongQuestionIds.push(q.questionId);
          const tKey = `${cat}|${q.topic || 'Umum'}`;
          const existingTopic = topicWrongMap.get(tKey) ?? {
            topic: q.topic || 'Umum',
            category: cat,
            wrongCount: 0,
          };
          existingTopic.wrongCount += 1;
          topicWrongMap.set(tKey, existingTopic);
        }
      }
    } else {
      isCorrect = selectedAnswer === secret.correctAnswer;
      if (isCorrect) {
        const scoreKey = `score${selectedAnswer}` as
          | 'scoreA'
          | 'scoreB'
          | 'scoreC'
          | 'scoreD'
          | 'scoreE';
        scoreEarned = Number(secret[scoreKey] ?? 5) || 5;
        totalBenar += 1;
        catEntry.correctCount += 1;
      } else {
        scoreEarned = 0;
        totalSalah += 1;
        catEntry.wrongCount += 1;
        wrongQuestionIds.push(q.questionId);
        const tKey = `${cat}|${q.topic || 'Umum'}`;
        const existingTopic = topicWrongMap.get(tKey) ?? {
          topic: q.topic || 'Umum',
          category: cat,
          wrongCount: 0,
        };
        existingTopic.wrongCount += 1;
        topicWrongMap.set(tKey, existingTopic);
      }
    }

    catEntry.score += scoreEarned;
    if (cat === 'TWK') skorTWK += scoreEarned;
    else if (cat === 'TIU') skorTIU += scoreEarned;
    else if (cat === 'TKP') skorTKP += scoreEarned;
    else skorSKB += scoreEarned;

    itemReviews.push({
      questionId: q.questionId,
      category: cat,
      topic: q.topic || '',
      selectedAnswer,
      correctAnswer: secret?.correctAnswer ?? 'A',
      scoreEarned,
      maxScore,
      isCorrect,
      explanation: secret?.explanation ?? '',
    });
  }

  const categoryBreakdown = Array.from(catMap.values()).map((c) => ({
    ...c,
    passed: c.passingGrade !== null ? c.score >= c.passingGrade : null,
  }));

  const totalSkor =
    examType === 'SKD' ? skorTWK + skorTIU + skorTKP : skorSKB + skorTWK + skorTIU + skorTKP;

  let lulusPassingGrade = false;
  if (examType === 'SKD') {
    const twkPass = !catMap.has('TWK') || skorTWK >= passingGrades.TWK;
    const tiuPass = !catMap.has('TIU') || skorTIU >= passingGrades.TIU;
    const tkpPass = !catMap.has('TKP') || skorTKP >= passingGrades.TKP;
    lulusPassingGrade = questions.length > 0 && twkPass && tiuPass && tkpPass;
  } else {
    const maxPossible = categoryBreakdown.reduce((s, c) => s + c.maxScore, 0);
    const minSkb = passingGrades.SKB ?? Math.round(maxPossible * 0.6);
    lulusPassingGrade = questions.length > 0 && totalSkor >= minSkb;
  }

  const maxDurationSec = Math.max(60, durasiMenit * 60);
  const rawElapsedSec = Math.max(0, Math.round((submittedAtMs - startedAtMs) / 1000));
  const durasiDetik = Math.min(rawElapsedSec, maxDurationSec);

  const weakTopics = Array.from(topicWrongMap.values()).sort((a, b) => b.wrongCount - a.wrongCount);

  return {
    skorTWK,
    skorTIU,
    skorTKP,
    skorSKB,
    totalSkor,
    lulusPassingGrade,
    durasiDetik,
    totalSoal: questions.length,
    totalBenar,
    totalSalah,
    totalKosong,
    categoryBreakdown,
    wrongQuestionIds: wrongQuestionIds.slice(0, 200),
    weakTopics,
    itemReviews,
  };
}
