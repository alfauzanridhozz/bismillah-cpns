import type { Express, NextFunction, Response } from 'express';
import crypto from 'crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  batchGetViaRest,
  batchReadAdminSdkDocs,
  commitWritesViaRest,
  docResourcePrefix,
  getDocViaRest,
  isValidDocId,
  runCountQueryViaRest,
  runQueryViaRest,
  toFirestoreFields,
  tryReadAdminSdkDoc,
  type AuthedRequest,
  type FirebaseAppletConfig,
} from './serverFirestoreRest.ts';
import { addDaysToJakartaDateKey, classifyItemDifficulty } from './src/utils/analytics.ts';
import { getJakartaDateKey } from './src/utils/cpnsRules.ts';
import {
  validateAndNormalizeQuestionRow,
  type AnswerOption,
  type ExamType,
  type NormalizedQuestionPayload,
} from './src/utils/questionImport.ts';
import {
  computeDailyStatsUpdate,
  evaluateTryOutSubmission,
  type DailyPracticeStatRecord,
  type TryOutQuestionPublic,
  type TryOutQuestionSecret,
} from './src/utils/studyDistribution.ts';

interface CallerRoleResolution {
  role: 'super_admin' | 'admin' | 'user' | null;
  status: 'active' | 'suspended' | null;
  roleDoc: Record<string, unknown> | null;
  bootstrapped: boolean;
}

interface RegisterRoutesDeps {
  app: Express;
  firebaseConfig: FirebaseAppletConfig | null;
  requireFirebaseAuth: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>;
  resolveCallerRole: (req: AuthedRequest) => Promise<CallerRoleResolution>;
}

function parseSecretFromFirestoreDoc(
  questionId: string,
  doc: Record<string, unknown>
): TryOutQuestionSecret {
  return {
    questionId,
    examType: (String(doc.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
    category: String(doc.category ?? ''),
    correctAnswer: String(doc.correctAnswer ?? 'A') as AnswerOption,
    scoreA: Number(doc.scoreA ?? 0),
    scoreB: Number(doc.scoreB ?? 0),
    scoreC: Number(doc.scoreC ?? 0),
    scoreD: Number(doc.scoreD ?? 0),
    scoreE: Number(doc.scoreE ?? 0),
    explanation: String(doc.explanation ?? ''),
  };
}

function buildQuestionWritePair(
  prefix: string,
  q: NormalizedQuestionPayload,
  uid: string,
  existsInDb: boolean
): unknown[] {
  const publicFields: Record<string, unknown> = {
    questionId: q.questionId,
    examType: q.examType,
    category: q.category,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: q.difficulty,
    questionText: q.questionText,
    questionImage: q.questionImage,
    optionA: q.optionA,
    optionB: q.optionB,
    optionC: q.optionC,
    optionD: q.optionD,
    optionE: q.optionE,
    source: q.source,
    usageType: q.usageType,
    status: q.status,
    searchTokens: q.searchTokens,
    randomBucket: Math.round(Math.random() * 1_000_000) / 1_000_000,
    updatedBy: undefined,
  };
  if (!existsInDb) {
    publicFields.createdBy = uid;
  }

  const publicWrite: Record<string, unknown> = {
    update: {
      name: `${prefix}/questions/${q.questionId}`,
      fields: toFirestoreFields(publicFields),
    },
    updateTransforms: existsInDb
      ? [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }]
      : [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
  };

  if (existsInDb) {
    publicWrite.updateMask = {
      fieldPaths: [
        'examType',
        'category',
        'topic',
        'subtopic',
        'difficulty',
        'questionText',
        'questionImage',
        'optionA',
        'optionB',
        'optionC',
        'optionD',
        'optionE',
        'source',
        'usageType',
        'status',
        'searchTokens',
        'randomBucket',
        'updatedAt',
      ],
    };
  } else {
    publicWrite.currentDocument = { exists: false };
  }

  const secretWrite: Record<string, unknown> = {
    update: {
      name: `${prefix}/questionSecrets/${q.questionId}`,
      fields: toFirestoreFields({
        questionId: q.questionId,
        examType: q.examType,
        category: q.category,
        correctAnswer: q.correctAnswer,
        scoreA: q.scoreA,
        scoreB: q.scoreB,
        scoreC: q.scoreC,
        scoreD: q.scoreD,
        scoreE: q.scoreE,
        explanation: q.explanation,
        updatedBy: uid,
      }),
    },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  };

  return [publicWrite, secretWrite];
}

async function resolveSecretForQuestion(
  config: FirebaseAppletConfig,
  questionId: string
): Promise<TryOutQuestionSecret | null> {
  const fromSdk = await tryReadAdminSdkDoc(config, 'questionSecrets', questionId);
  if (!fromSdk) return null;
  return parseSecretFromFirestoreDoc(questionId, fromSdk);
}

async function resolveSecretsBatch(
  config: FirebaseAppletConfig,
  questionIds: string[]
): Promise<Record<string, TryOutQuestionSecret>> {
  const docsMap = await batchReadAdminSdkDocs(config, 'questionSecrets', questionIds);
  const map: Record<string, TryOutQuestionSecret> = {};
  for (const [id, data] of docsMap.entries()) {
    map[id] = parseSecretFromFirestoreDoc(id, data);
  }
  return map;
}

function scorePracticeAnswer(
  category: string,
  selectedAnswer: AnswerOption,
  secret: TryOutQuestionSecret
): { isCorrect: boolean; score: number } {
  const scoreKey = `score${selectedAnswer}` as
    | 'scoreA'
    | 'scoreB'
    | 'scoreC'
    | 'scoreD'
    | 'scoreE';
  const optionScore = Number(secret[scoreKey] ?? 0);
  if (category === 'TKP') {
    const isCorrect = optionScore >= 5 || selectedAnswer === secret.correctAnswer;
    return { isCorrect, score: optionScore };
  }
  const isCorrect = selectedAnswer === secret.correctAnswer;
  return { isCorrect, score: isCorrect ? optionScore || 5 : 0 };
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function stripPublicQuestion(data: Record<string, unknown>, id: string): Record<string, unknown> {
  return {
    questionId: String(data.questionId ?? id),
    examType: String(data.examType ?? 'SKD'),
    category: String(data.category ?? 'TWK'),
    topic: String(data.topic ?? ''),
    subtopic: String(data.subtopic ?? ''),
    difficulty: String(data.difficulty ?? 'sedang'),
    questionText: String(data.questionText ?? ''),
    questionImage: String(data.questionImage ?? ''),
    optionA: String(data.optionA ?? ''),
    optionB: String(data.optionB ?? ''),
    optionC: String(data.optionC ?? ''),
    optionD: String(data.optionD ?? ''),
    optionE: String(data.optionE ?? ''),
    source: String(data.source ?? ''),
    usageType: String(data.usageType ?? 'both'),
    status: String(data.status ?? 'published'),
  };
}

function hasAdminRole(caller: CallerRoleResolution): boolean {
  return caller.status === 'active' && (caller.role === 'super_admin' || caller.role === 'admin');
}

function isActiveAccount(caller: CallerRoleResolution, decoded: DecodedIdToken): boolean {
  return decoded.email_verified === true && caller.status === 'active' && caller.role !== null;
}

function buildQuestionItemStatWrite(params: {
  prefix: string;
  questionId: string;
  category: string;
  topic: string;
  selectedAnswer: string;
  isCorrect: boolean;
  isBlank: boolean;
  durationSec: number;
  isFirstTimeUser: boolean;
}): Record<string, unknown> {
  const {
    prefix,
    questionId,
    category,
    topic,
    selectedAnswer,
    isCorrect,
    isBlank,
    durationSec,
    isFirstTimeUser,
  } = params;
  const opt = selectedAnswer.toUpperCase();
  const safeDur = Math.max(0, Math.min(3600, Math.round(durationSec)));
  return {
    update: {
      name: `${prefix}/questionItemStats/${questionId}`,
      fields: toFirestoreFields({
        questionId,
        category: category.slice(0, 64),
        topic: topic.slice(0, 120),
      }),
    },
    updateMask: { fieldPaths: ['questionId', 'category', 'topic'] },
    updateTransforms: [
      { fieldPath: 'totalAttempts', increment: { integerValue: '1' } },
      { fieldPath: 'uniqueParticipantsCount', increment: { integerValue: isFirstTimeUser ? '1' : '0' } },
      { fieldPath: 'correctCount', increment: { integerValue: isCorrect ? '1' : '0' } },
      { fieldPath: 'wrongCount', increment: { integerValue: !isCorrect && !isBlank ? '1' : '0' } },
      { fieldPath: 'blankCount', increment: { integerValue: isBlank ? '1' : '0' } },
      { fieldPath: 'totalDurationSec', increment: { integerValue: String(safeDur) } },
      { fieldPath: 'optionACount', increment: { integerValue: opt === 'A' ? '1' : '0' } },
      { fieldPath: 'optionBCount', increment: { integerValue: opt === 'B' ? '1' : '0' } },
      { fieldPath: 'optionCCount', increment: { integerValue: opt === 'C' ? '1' : '0' } },
      { fieldPath: 'optionDCount', increment: { integerValue: opt === 'D' ? '1' : '0' } },
      { fieldPath: 'optionECount', increment: { integerValue: opt === 'E' ? '1' : '0' } },
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
    ],
  };
}

function buildPlatformMetricWrites(params: {
  prefix: string;
  dateKey: string;
  practiceAttemptsDelta: number;
  tryOutSubmissionsDelta: number;
  tryOutScoreDelta: number;
}): unknown[] {
  const { prefix, dateKey, practiceAttemptsDelta, tryOutSubmissionsDelta, tryOutScoreDelta } = params;
  return [
    {
      update: {
        name: `${prefix}/platformMetrics/summary`,
        fields: toFirestoreFields({ metricId: 'summary' }),
      },
      updateMask: { fieldPaths: ['metricId'] },
      updateTransforms: [
        { fieldPath: 'totalPracticeAttempts', increment: { integerValue: String(practiceAttemptsDelta) } },
        { fieldPath: 'totalTryOutSubmissions', increment: { integerValue: String(tryOutSubmissionsDelta) } },
        { fieldPath: 'totalTryOutScoreSum', increment: { integerValue: String(Math.round(tryOutScoreDelta)) } },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    },
    {
      update: {
        name: `${prefix}/dailyPlatformStats/${dateKey}`,
        fields: toFirestoreFields({ dateKey }),
      },
      updateMask: { fieldPaths: ['dateKey'] },
      updateTransforms: [
        { fieldPath: 'practiceAttempts', increment: { integerValue: String(practiceAttemptsDelta) } },
        { fieldPath: 'tryOutSubmissions', increment: { integerValue: String(tryOutSubmissionsDelta) } },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
      ],
    },
  ];
}

function parseDailyStatRecord(
  uid: string,
  dateKey: string,
  data: Record<string, unknown> | null | undefined
): DailyPracticeStatRecord {
  if (!data) {
    return {
      userId: uid,
      dateKey,
      totalAttempts: 0,
      uniqueQuestionIds: [],
      newQuestionsCount: 0,
      repeatCount: 0,
      correctCount: 0,
      wrongCount: 0,
      totalDurationSec: 0,
      countedAttemptIds: [],
      categoryStats: {},
      topicStats: {},
    };
  }
  return {
    userId: uid,
    dateKey,
    totalAttempts: Number(data.totalAttempts ?? 0),
    uniqueQuestionIds: Array.isArray(data.uniqueQuestionIds) ? data.uniqueQuestionIds.map(String) : [],
    newQuestionsCount: Number(data.newQuestionsCount ?? 0),
    repeatCount: Number(data.repeatCount ?? 0),
    correctCount: Number(data.correctCount ?? 0),
    wrongCount: Number(data.wrongCount ?? 0),
    totalDurationSec: Number(data.totalDurationSec ?? 0),
    countedAttemptIds: Array.isArray(data.countedAttemptIds) ? data.countedAttemptIds.map(String) : [],
    categoryStats:
      typeof data.categoryStats === 'object' && data.categoryStats !== null
        ? (data.categoryStats as DailyPracticeStatRecord['categoryStats'])
        : {},
    topicStats:
      typeof data.topicStats === 'object' && data.topicStats !== null
        ? (data.topicStats as DailyPracticeStatRecord['topicStats'])
        : {},
    ...(data.tryOutCount !== undefined ? { tryOutCount: Number(data.tryOutCount ?? 0) } : {}),
    ...(data.tryOutTotalDurationSec !== undefined
      ? { tryOutTotalDurationSec: Number(data.tryOutTotalDurationSec ?? 0) }
      : {}),
    ...(data.tryOutAttemptsCount !== undefined
      ? { tryOutAttemptsCount: Number(data.tryOutAttemptsCount ?? 0) }
      : {}),
    ...(data.tryOutCorrectCount !== undefined
      ? { tryOutCorrectCount: Number(data.tryOutCorrectCount ?? 0) }
      : {}),
  };
}

export function registerLearningRoutes({
  app,
  firebaseConfig,
  requireFirebaseAuth,
  resolveCallerRole,
}: RegisterRoutesDeps): void {
  // ==========================================
  // 1. ADMIN BANK SOAL, IMPORT & SECRET SYNC
  // ==========================================

  app.post(
    '/api/admin/questions/sync-secrets',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Hanya Admin atau Super Admin aktif yang diizinkan.' });
          return;
        }
        const totalSecrets = await runCountQueryViaRest(
          firebaseConfig!,
          { from: [{ collectionId: 'questionSecrets' }] },
          req.idToken!
        );
        res.json({ ok: true, syncedCount: totalSecrets, storage: 'firestore' });
      } catch (err) {
        console.error('Error sync-secrets:', err);
        res.status(500).json({ error: 'Gagal memverifikasi kunci soal di Firestore.' });
      }
    }
  );

  app.get(
    '/api/admin/questions/:questionId/detail',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Akses ditolak.' });
          return;
        }
        const questionId = req.params.questionId;
        if (!isValidDocId(questionId)) {
          res.status(400).json({ error: 'ID soal tidak valid.' });
          return;
        }
        const [qSnap, secretSnap] = await Promise.all([
          getDocViaRest(firebaseConfig!, `questions/${questionId}`, req.idToken!),
          getDocViaRest(firebaseConfig!, `questionSecrets/${questionId}`, req.idToken!),
        ]);
        if (!qSnap.exists || !qSnap.data) {
          res.status(404).json({ error: 'Soal tidak ditemukan.' });
          return;
        }
        res.json({
          question: stripPublicQuestion(qSnap.data, questionId),
          secret: secretSnap.data ?? null,
        });
      } catch (err) {
        console.error('Error GET admin question detail:', err);
        res.status(500).json({ error: 'Gagal memuat detail soal.' });
      }
    }
  );

  app.post('/api/admin/questions', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!hasAdminRole(caller)) {
        res.status(403).json({ error: 'Hanya Admin atau Super Admin aktif yang dapat menambah soal.' });
        return;
      }

      const raw = (req.body ?? {}) as Record<string, unknown>;
      if (!raw.questionId || !String(raw.questionId).trim()) {
        const prefixId = `${String(raw.category || raw.examType || 'SOAL')
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 8)}_${Date.now().toString(36).toUpperCase()}`;
        raw.questionId = prefixId;
      }

      const parsed = validateAndNormalizeQuestionRow(raw);
      if (!parsed.valid) {
        res.status(400).json({ error: parsed.errors.join(' ') });
        return;
      }

      const q = parsed.data;
      const existing = await getDocViaRest(firebaseConfig!, `questions/${q.questionId}`, req.idToken!);
      if (existing.exists) {
        res.status(409).json({ error: `Soal dengan ID '${q.questionId}' sudah ada.` });
        return;
      }

      const prefix = docResourcePrefix(firebaseConfig!);
      const writes = buildQuestionWritePair(prefix, q, req.authUser!.uid, false);
      await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

      res.status(201).json({ ok: true, questionId: q.questionId });
    } catch (err) {
      console.error('Error POST /api/admin/questions:', err);
      res.status(500).json({ error: 'Gagal menyimpan soal baru.' });
    }
  });

  app.put('/api/admin/questions/:questionId', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!hasAdminRole(caller)) {
        res.status(403).json({ error: 'Hanya Admin atau Super Admin aktif yang dapat mengubah soal.' });
        return;
      }

      const questionId = req.params.questionId;
      if (!isValidDocId(questionId)) {
        res.status(400).json({ error: 'questionId tidak valid.' });
        return;
      }

      const existing = await getDocViaRest(firebaseConfig!, `questions/${questionId}`, req.idToken!);
      if (!existing.exists) {
        res.status(404).json({ error: 'Soal tidak ditemukan.' });
        return;
      }

      const parsed = validateAndNormalizeQuestionRow({
        ...(req.body as Record<string, unknown>),
        questionId,
      });
      if (!parsed.valid) {
        res.status(400).json({ error: parsed.errors.join(' ') });
        return;
      }

      const q = parsed.data;
      const prefix = docResourcePrefix(firebaseConfig!);
      const writes = buildQuestionWritePair(prefix, q, req.authUser!.uid, true);
      await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

      res.json({ ok: true, questionId: q.questionId });
    } catch (err) {
      console.error('Error PUT /api/admin/questions/:id:', err);
      res.status(500).json({ error: 'Gagal memperbarui soal.' });
    }
  });

  app.patch(
    '/api/admin/questions/:questionId/status',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Akses ditolak.' });
          return;
        }
        const questionId = req.params.questionId;
        const nextStatus = String(req.body?.status ?? '');
        if (!isValidDocId(questionId) || !['draft', 'published', 'archived'].includes(nextStatus)) {
          res.status(400).json({ error: 'Parameter status atau ID tidak valid.' });
          return;
        }
        const existing = await getDocViaRest(firebaseConfig!, `questions/${questionId}`, req.idToken!);
        if (!existing.exists || !existing.data) {
          res.status(404).json({ error: 'Soal tidak ditemukan.' });
          return;
        }
        const prefix = docResourcePrefix(firebaseConfig!);
        await commitWritesViaRest(
          firebaseConfig!,
          [
            {
              update: {
                name: `${prefix}/questions/${questionId}`,
                fields: toFirestoreFields({
                  ...existing.data,
                  status: nextStatus,
                }),
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              updateMask: { fieldPaths: ['status', 'updatedAt'] },
              currentDocument: { exists: true },
            },
          ],
          req.idToken!
        );
        res.json({ ok: true, questionId, status: nextStatus });
      } catch (err) {
        console.error('Error PATCH question status:', err);
        res.status(500).json({ error: 'Gagal mengubah status soal.' });
      }
    }
  );

  app.delete(
    '/api/admin/questions/:questionId',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Akses ditolak.' });
          return;
        }
        const questionId = req.params.questionId;
        if (!isValidDocId(questionId)) {
          res.status(400).json({ error: 'ID soal tidak valid.' });
          return;
        }
        const prefix = docResourcePrefix(firebaseConfig!);
        await commitWritesViaRest(
          firebaseConfig!,
          [
            { delete: `${prefix}/questions/${questionId}` },
            { delete: `${prefix}/questionSecrets/${questionId}` },
          ],
          req.idToken!
        );
        res.json({ ok: true, questionId });
      } catch (err) {
        console.error('Error DELETE question:', err);
        res.status(500).json({ error: 'Gagal menghapus soal.' });
      }
    }
  );

  app.post(
    '/api/admin/questions/import-batch',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Hanya Admin atau Super Admin aktif yang dapat mengimpor soal.' });
          return;
        }

        const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
        const overwriteExisting = Boolean(req.body?.overwriteExisting ?? false);
        if (!rows.length || rows.length > 200) {
          res.status(400).json({ error: 'Batch import harus berisi 1 hingga 200 baris per permintaan.' });
          return;
        }

        const normalized: NormalizedQuestionPayload[] = [];
        const failedRows: { questionId: string; error: string }[] = [];

        for (const r of rows) {
          const check = validateAndNormalizeQuestionRow((r ?? {}) as Record<string, unknown>);
          if (!check.valid) {
            failedRows.push({
              questionId: String((r as Record<string, unknown>)?.questionId ?? '-'),
              error: check.errors.join(' '),
            });
          } else {
            normalized.push(check.data);
          }
        }

        const existingMap = await batchGetViaRest(
          firebaseConfig!,
          normalized.map((q) => `questions/${q.questionId}`),
          req.idToken!
        );

        const writes: unknown[] = [];
        const skippedDuplicates: string[] = [];
        let importedCount = 0;
        let updatedCount = 0;
        const prefix = docResourcePrefix(firebaseConfig!);

        for (const q of normalized) {
          const exists = existingMap.has(`questions/${q.questionId}`);
          if (exists && !overwriteExisting) {
            skippedDuplicates.push(q.questionId);
            continue;
          }
          writes.push(...buildQuestionWritePair(prefix, q, req.authUser!.uid, exists));
          if (exists) updatedCount += 1;
          else importedCount += 1;
        }

        if (writes.length > 0) {
          await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);
        }

        res.json({
          ok: true,
          importedCount,
          updatedCount,
          skippedDuplicates,
          failedRows,
        });
      } catch (err) {
        console.error('Error POST /api/admin/questions/import-batch:', err);
        res.status(500).json({ error: 'Gagal menyimpan batch import soal ke Firestore.' });
      }
    }
  );

  // ==========================================
  // 2. LATIHAN HARIAN (GRADING & DAILY STATS)
  // ==========================================

  app.post(
    '/api/practice/check-answer',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!isActiveAccount(caller, req.authUser!)) {
          res.status(403).json({ error: 'Akun belum aktif.' });
          return;
        }

        const uid = req.authUser!.uid;
        const sessionId = String(req.body?.sessionId ?? '').trim();
        const questionId = String(req.body?.questionId ?? '').trim();
        const selectedAnswer = String(req.body?.selectedAnswer ?? '').trim().toUpperCase();
        const activeDurationSec = Math.max(0, Math.min(7200, Math.round(Number(req.body?.activeDurationSec ?? 0))));
        const explanationMode = req.body?.explanationMode === 'end' ? 'end' : 'immediate';

        if (!isValidDocId(sessionId) || !isValidDocId(questionId)) {
          res.status(400).json({ error: 'sessionId atau questionId tidak valid.' });
          return;
        }
        if (!['A', 'B', 'C', 'D', 'E'].includes(selectedAnswer)) {
          res.status(400).json({ error: 'Pilihan jawaban harus A, B, C, D, atau E.' });
          return;
        }

        const qSnap = await getDocViaRest(firebaseConfig!, `questions/${questionId}`, req.idToken!);
        if (!qSnap.exists || !qSnap.data) {
          res.status(404).json({ error: 'Soal tidak ditemukan.' });
          return;
        }

        const secret = await resolveSecretForQuestion(firebaseConfig!, questionId);
        if (!secret) {
          res.status(503).json({
            error:
              'Kunci jawaban soal belum tersinkronisasi di server. Hubungi Admin untuk membuka Bank Soal agar sinkronisasi otomatis berjalan.',
          });
          return;
        }

        const category = String(qSnap.data.category ?? secret.category);
        const examType = (String(qSnap.data.examType ?? secret.examType) === 'SKB' ? 'SKB' : 'SKD') as ExamType;
        const topic = String(qSnap.data.topic ?? '');
        const { isCorrect, score } = scorePracticeAnswer(
          category,
          selectedAnswer as AnswerOption,
          secret
        );

        const dateKey = getJakartaDateKey(new Date());
        const attemptDocId = `${sessionId}_${questionId}`.slice(0, 128);
        const prefix = docResourcePrefix(firebaseConfig!);

        const existingAttempt = await getDocViaRest(
          firebaseConfig!,
          `users/${uid}/practiceAttempts/${attemptDocId}`,
          req.idToken!
        );

        const writes: unknown[] = [];

        if (existingAttempt.exists && existingAttempt.data) {
          writes.push({
            update: {
              name: `${prefix}/users/${uid}/practiceAttempts/${attemptDocId}`,
              fields: toFirestoreFields({
                ...existingAttempt.data,
                selectedAnswer,
                isCorrect,
                score,
                activeDurationSec,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: {
              fieldPaths: ['selectedAnswer', 'isCorrect', 'score', 'activeDurationSec', 'updatedAt'],
            },
            currentDocument: { exists: true },
          });
        } else {
          writes.push({
            update: {
              name: `${prefix}/users/${uid}/practiceAttempts/${attemptDocId}`,
              fields: toFirestoreFields({
                userId: uid,
                sessionId,
                questionId,
                dateKey,
                examType,
                category,
                topic,
                selectedAnswer,
                isCorrect,
                score,
                activeDurationSec,
              }),
            },
            updateTransforms: [
              { fieldPath: 'answeredAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          });
        }

        // Sinkronisasi Bank Kesalahan otomatis + jadwal Spaced Repetition hari ke-1 (WIB)
        const nextReviewDateKey = addDaysToJakartaDateKey(dateKey, 1);
        const defaultErrorReason = category === 'TKP' ? 'poin_tkp_rendah' : 'perlu_analisis';
        if (!isCorrect) {
          const existingMistake = await getDocViaRest(
            firebaseConfig!,
            `users/${uid}/mistakes/${questionId}`,
            req.idToken!
          );
          if (existingMistake.exists && existingMistake.data) {
            writes.push({
              update: {
                name: `${prefix}/users/${uid}/mistakes/${questionId}`,
                fields: toFirestoreFields({
                  ...existingMistake.data,
                  judul: String(qSnap.data.questionText ?? '').slice(0, 120),
                  kategori: category,
                  topic,
                  status: 'perlu_review',
                  errorReason: String(existingMistake.data.errorReason || defaultErrorReason),
                  srStage: 0,
                  nextReviewDateKey,
                }),
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              updateMask: {
                fieldPaths: [
                  'judul',
                  'kategori',
                  'topic',
                  'status',
                  'errorReason',
                  'srStage',
                  'nextReviewDateKey',
                  'updatedAt',
                ],
              },
            });
          } else {
            writes.push({
              update: {
                name: `${prefix}/users/${uid}/mistakes/${questionId}`,
                fields: toFirestoreFields({
                  userId: uid,
                  questionId,
                  judul: String(qSnap.data.questionText ?? '').slice(0, 120),
                  kategori: category,
                  topic,
                  catatan: '',
                  status: 'perlu_review',
                  errorReason: defaultErrorReason,
                  srStage: 0,
                  nextReviewDateKey,
                }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            });
          }
        }

        // Update agregasi harian Asia/Jakarta dengan dedup `countedAttemptIds`
        const [statSnap, pastAttempts] = await Promise.all([
          getDocViaRest(firebaseConfig!, `users/${uid}/dailyStats/${dateKey}`, req.idToken!),
          runQueryViaRest(
            firebaseConfig!,
            `users/${uid}`,
            {
              from: [{ collectionId: 'practiceAttempts' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'userId' },
                        op: 'EQUAL',
                        value: { stringValue: uid },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'questionId' },
                        op: 'EQUAL',
                        value: { stringValue: questionId },
                      },
                    },
                  ],
                },
              },
              limit: 20,
            },
            req.idToken!
          ),
        ]);

        const seenBeforeToday = new Set<string>();
        for (const pa of pastAttempts) {
          if (String(pa.data.dateKey ?? '') !== dateKey) {
            seenBeforeToday.add(String(pa.data.questionId ?? questionId));
          }
        }

        const currentStat = parseDailyStatRecord(uid, dateKey, statSnap.exists ? statSnap.data : null);

        const maxScore = Math.max(secret.scoreA, secret.scoreB, secret.scoreC, secret.scoreD, secret.scoreE, 5);
        const { updated, addedCount } = computeDailyStatsUpdate(
          currentStat,
          [
            {
              attemptId: attemptDocId,
              questionId,
              isCorrect,
              activeDurationSec,
              category,
              topic,
              score,
              maxScore,
            },
          ],
          seenBeforeToday
        );

        if (addedCount > 0 || !statSnap.exists) {
          writes.push({
            update: {
              name: `${prefix}/users/${uid}/dailyStats/${dateKey}`,
              fields: toFirestoreFields(updated as unknown as Record<string, unknown>),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }

        if (!existingAttempt.exists) {
          writes.push(
            buildQuestionItemStatWrite({
              prefix,
              questionId,
              category,
              topic,
              selectedAnswer,
              isCorrect,
              isBlank: false,
              durationSec: activeDurationSec,
              isFirstTimeUser: pastAttempts.length === 0,
            })
          );
          writes.push(
            ...buildPlatformMetricWrites({
              prefix,
              dateKey,
              practiceAttemptsDelta: 1,
              tryOutSubmissionsDelta: 0,
              tryOutScoreDelta: 0,
            })
          );
        }

        await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

        if (explanationMode === 'immediate') {
          res.json({
            ok: true,
            recorded: true,
            dateKey,
            isCorrect,
            score,
            correctAnswer: secret.correctAnswer,
            scoreA: secret.scoreA,
            scoreB: secret.scoreB,
            scoreC: secret.scoreC,
            scoreD: secret.scoreD,
            scoreE: secret.scoreE,
            explanation: secret.explanation,
          });
          return;
        }

        res.json({
          ok: true,
          recorded: true,
          dateKey,
        });
      } catch (err) {
        console.error('Error POST /api/practice/check-answer:', err);
        res.status(500).json({ error: 'Gagal memeriksa dan menyimpan jawaban latihan.' });
      }
    }
  );

  app.post(
    '/api/practice/complete-session',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!isActiveAccount(caller, req.authUser!)) {
          res.status(403).json({ error: 'Akun belum aktif.' });
          return;
        }
        const uid = req.authUser!.uid;
        const sessionId = String(req.body?.sessionId ?? '').trim();
        if (!isValidDocId(sessionId)) {
          res.status(400).json({ error: 'sessionId tidak valid.' });
          return;
        }

        const sessionSnap = await getDocViaRest(
          firebaseConfig!,
          `users/${uid}/practiceSessions/${sessionId}`,
          req.idToken!
        );
        if (!sessionSnap.exists || !sessionSnap.data) {
          res.status(404).json({ error: 'Sesi latihan tidak ditemukan.' });
          return;
        }

        const questionIds = Array.isArray(sessionSnap.data.questionIds)
          ? sessionSnap.data.questionIds.map(String)
          : [];
        const savedAnswersMap = (
          typeof sessionSnap.data.answers === 'object' && sessionSnap.data.answers !== null
            ? sessionSnap.data.answers
            : {}
        ) as Record<string, string>;
        const bodyAnswersMap = (
          typeof req.body?.answers === 'object' && req.body.answers !== null
            ? req.body.answers
            : {}
        ) as Record<string, string>;
        const answersMap: Record<string, string> = { ...savedAnswersMap, ...bodyAnswersMap };

        const [questionsMap, secretsMap] = await Promise.all([
          batchGetViaRest(
            firebaseConfig!,
            questionIds.map((id) => `questions/${id}`),
            req.idToken!
          ),
          resolveSecretsBatch(firebaseConfig!, questionIds),
        ]);

        let totalScore = 0;
        let correctCount = 0;
        let wrongCount = 0;
        let blankCount = 0;
        const reviews = questionIds.map((qId) => {
          const qData = questionsMap.get(`questions/${qId}`) ?? {};
          const secret = secretsMap[qId];
          const category = String(qData.category ?? secret?.category ?? 'TWK');
          const rawAns = String(answersMap[qId] ?? '').trim().toUpperCase();
          const selectedAnswer = (['A', 'B', 'C', 'D', 'E'].includes(rawAns) ? rawAns : '') as AnswerOption | '';

          if (!selectedAnswer) {
            blankCount += 1;
            return {
              questionId: qId,
              category,
              topic: String(qData.topic ?? ''),
              selectedAnswer: '',
              correctAnswer: secret?.correctAnswer ?? 'A',
              score: 0,
              isCorrect: false,
              explanation: secret?.explanation ?? '',
              scoreA: secret?.scoreA ?? 0,
              scoreB: secret?.scoreB ?? 0,
              scoreC: secret?.scoreC ?? 0,
              scoreD: secret?.scoreD ?? 0,
              scoreE: secret?.scoreE ?? 0,
            };
          }
          if (!secret) {
            return {
              questionId: qId,
              category,
              topic: String(qData.topic ?? ''),
              selectedAnswer,
              correctAnswer: 'A',
              score: 0,
              isCorrect: false,
              explanation: '',
              scoreA: 0,
              scoreB: 0,
              scoreC: 0,
              scoreD: 0,
              scoreE: 0,
            };
          }
          const graded = scorePracticeAnswer(category, selectedAnswer, secret);
          totalScore += graded.score;
          if (graded.isCorrect) correctCount += 1;
          else wrongCount += 1;
          return {
            questionId: qId,
            category,
            topic: String(qData.topic ?? ''),
            selectedAnswer,
            correctAnswer: secret.correctAnswer,
            score: graded.score,
            isCorrect: graded.isCorrect,
            explanation: secret.explanation,
            scoreA: secret.scoreA,
            scoreB: secret.scoreB,
            scoreC: secret.scoreC,
            scoreD: secret.scoreD,
            scoreE: secret.scoreE,
          };
        });

        const elapsedActiveSec = Math.max(
          0,
          Math.round(Number(req.body?.elapsedActiveSec ?? sessionSnap.data.elapsedActiveSec ?? 0))
        );
        const dateKey = String(sessionSnap.data.dateKey || getJakartaDateKey(new Date()));
        const prefix = docResourcePrefix(firebaseConfig!);

        const existingAttempts = await batchGetViaRest(
          firebaseConfig!,
          questionIds.map((qId) => `users/${uid}/practiceAttempts/${`${sessionId}_${qId}`.slice(0, 128)}`),
          req.idToken!
        );

        const writes: unknown[] = [
          {
            update: {
              name: `${prefix}/users/${uid}/practiceSessions/${sessionId}`,
              fields: toFirestoreFields({
                ...sessionSnap.data,
                answers: answersMap,
                status: 'completed',
                elapsedActiveSec,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: { fieldPaths: ['answers', 'status', 'elapsedActiveSec', 'updatedAt'] },
            currentDocument: { exists: true },
          },
          {
            update: {
              name: `${prefix}/users/${uid}/practiceHistory/${sessionId}`,
              fields: toFirestoreFields({
                userId: uid,
                judul: String(sessionSnap.data.title ?? 'Latihan Harian'),
                kategori: 'LATIHAN_HARIAN',
                topic: `${correctCount}/${questionIds.length} benar · Skor ${totalScore}`,
                catatan: `Durasi ${Math.floor(elapsedActiveSec / 60)} menit ${elapsedActiveSec % 60} detik`,
                status: 'selesai',
              }),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ];

        const unrecordedForStats: {
          attemptId: string;
          questionId: string;
          isCorrect: boolean;
          activeDurationSec: number;
          category: string;
          topic: string;
          score: number;
          maxScore: number;
        }[] = [];

        const answeredReviews = reviews.filter((r) => r.selectedAnswer !== '');
        const avgPerQ = answeredReviews.length > 0 ? Math.round(elapsedActiveSec / answeredReviews.length) : 0;
        const nextReviewDateKey = addDaysToJakartaDateKey(dateKey, 1);

        for (const rev of answeredReviews) {
          const attemptDocId = `${sessionId}_${rev.questionId}`.slice(0, 128);
          const attemptPath = `users/${uid}/practiceAttempts/${attemptDocId}`;
          const qData = questionsMap.get(`questions/${rev.questionId}`) ?? {};
          const maxScore = Math.max(rev.scoreA, rev.scoreB, rev.scoreC, rev.scoreD, rev.scoreE, 5);
          if (!existingAttempts.has(attemptPath)) {
            writes.push({
              update: {
                name: `${prefix}/${attemptPath}`,
                fields: toFirestoreFields({
                  userId: uid,
                  sessionId,
                  questionId: rev.questionId,
                  dateKey,
                  examType: String(qData.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD',
                  category: rev.category,
                  topic: rev.topic,
                  selectedAnswer: rev.selectedAnswer,
                  isCorrect: rev.isCorrect,
                  score: rev.score,
                  activeDurationSec: avgPerQ,
                }),
              },
              updateTransforms: [
                { fieldPath: 'answeredAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            });
            unrecordedForStats.push({
              attemptId: attemptDocId,
              questionId: rev.questionId,
              isCorrect: rev.isCorrect,
              activeDurationSec: avgPerQ,
              category: rev.category,
              topic: rev.topic,
              score: rev.score,
              maxScore,
            });
            writes.push(
              buildQuestionItemStatWrite({
                prefix,
                questionId: rev.questionId,
                category: rev.category,
                topic: rev.topic,
                selectedAnswer: rev.selectedAnswer,
                isCorrect: rev.isCorrect,
                isBlank: false,
                durationSec: avgPerQ,
                isFirstTimeUser: true,
              })
            );
          }

          if (!rev.isCorrect) {
            writes.push({
              update: {
                name: `${prefix}/users/${uid}/mistakes/${rev.questionId}`,
                fields: toFirestoreFields({
                  userId: uid,
                  questionId: rev.questionId,
                  judul: String(qData.questionText ?? '').slice(0, 120),
                  kategori: rev.category,
                  topic: rev.topic,
                  catatan: '',
                  status: 'perlu_review',
                  errorReason: rev.category === 'TKP' ? 'poin_tkp_rendah' : 'perlu_analisis',
                  srStage: 0,
                  nextReviewDateKey,
                }),
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            });
          }
        }

        if (unrecordedForStats.length > 0) {
          const statSnap = await getDocViaRest(
            firebaseConfig!,
            `users/${uid}/dailyStats/${dateKey}`,
            req.idToken!
          );
          const currentStat = parseDailyStatRecord(uid, dateKey, statSnap.exists ? statSnap.data : null);

          const { updated, addedCount } = computeDailyStatsUpdate(
            currentStat,
            unrecordedForStats,
            new Set<string>()
          );

          if (addedCount > 0 || !statSnap.exists) {
            writes.push({
              update: {
                name: `${prefix}/users/${uid}/dailyStats/${dateKey}`,
                fields: toFirestoreFields(updated as unknown as Record<string, unknown>),
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            });
          }

          writes.push(
            ...buildPlatformMetricWrites({
              prefix,
              dateKey,
              practiceAttemptsDelta: unrecordedForStats.length,
              tryOutSubmissionsDelta: 0,
              tryOutScoreDelta: 0,
            })
          );
        }

        await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

        res.json({
          ok: true,
          summary: {
            sessionId,
            title: String(sessionSnap.data.title ?? 'Latihan Harian'),
            totalQuestions: questionIds.length,
            correctCount,
            wrongCount,
            blankCount,
            totalScore,
            elapsedActiveSec,
          },
          reviews,
        });
      } catch (err) {
        console.error('Error POST /api/practice/complete-session:', err);
        res.status(500).json({ error: 'Gagal menyelesaikan sesi latihan.' });
      }
    }
  );

  // ==========================================
  // 3. TRY OUT CAT (SERVER-TIME & BACKEND SCORING)
  // ==========================================

  app.post('/api/tryout/start', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!isActiveAccount(caller, req.authUser!)) {
        res.status(403).json({ error: 'Akun belum aktif.' });
        return;
      }

      const uid = req.authUser!.uid;
      const packageId = String(req.body?.packageId ?? '').trim();
      if (!isValidDocId(packageId)) {
        res.status(400).json({ error: 'packageId tidak valid.' });
        return;
      }

      const pkgSnap = await getDocViaRest(firebaseConfig!, `tryOutPackages/${packageId}`, req.idToken!);
      if (!pkgSnap.exists || !pkgSnap.data) {
        res.status(404).json({ error: 'Paket Try Out tidak ditemukan.' });
        return;
      }
      const pkg = pkgSnap.data;
      if (pkg.isPublished !== true && !hasAdminRole(caller)) {
        res.status(403).json({ error: 'Paket Try Out ini belum dipublikasikan.' });
        return;
      }

      const nowMs = Date.now();
      const jadwalMulai = String(pkg.jadwalMulai ?? '').trim();
      const jadwalSelesai = String(pkg.jadwalSelesai ?? '').trim();
      if (jadwalMulai) {
        const startMs = Date.parse(jadwalMulai);
        if (!Number.isNaN(startMs) && nowMs < startMs) {
          res.status(403).json({ error: 'Sesi Try Out belum dibuka sesuai jadwal.' });
          return;
        }
      }
      if (jadwalSelesai) {
        const endMs = Date.parse(jadwalSelesai);
        if (!Number.isNaN(endMs) && nowMs > endMs) {
          res.status(403).json({ error: 'Jadwal pelaksanaan Try Out ini telah berakhir.' });
          return;
        }
      }

      // Cek attempt aktif atau riwayat attempt pada paket ini
      const existingAttempts = await runQueryViaRest(
        firebaseConfig!,
        '',
        {
          from: [{ collectionId: 'tryOutAttempts' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'userId' },
                    op: 'EQUAL',
                    value: { stringValue: uid },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'packageId' },
                    op: 'EQUAL',
                    value: { stringValue: packageId },
                  },
                },
              ],
            },
          },
          limit: 100,
        },
        req.idToken!
      );

      const inProgress = existingAttempts.find((a) => a.data.status === 'in_progress');
      if (inProgress) {
        const qIds = Array.isArray(inProgress.data.questionIds)
          ? inProgress.data.questionIds.map(String)
          : [];
        const qMap = await batchGetViaRest(
          firebaseConfig!,
          qIds.map((id) => `questions/${id}`),
          req.idToken!
        );
        const questions = qIds
          .map((id) => {
            const d = qMap.get(`questions/${id}`);
            return d ? stripPublicQuestion(d, id) : null;
          })
          .filter(Boolean);

        res.json({
          resumed: true,
          serverNowMs: nowMs,
          attempt: {
            id: inProgress.id,
            ...inProgress.data,
          },
          questions,
        });
        return;
      }

      const maxAttempts = Number(pkg.maxAttempts ?? 0);
      const submittedCount = existingAttempts.filter((a) => a.data.status === 'submitted').length;
      if (maxAttempts > 0 && submittedCount >= maxAttempts) {
        res.status(403).json({
          error: `Batas percobaan (${maxAttempts} kali) untuk paket Try Out ini telah tercapai.`,
        });
        return;
      }

      // Susun daftar questionId (fixed vs random)
      let selectedQuestionIds: string[] = [];
      const packageMode = String(pkg.packageMode ?? 'random');
      const shuffleQuestions = Boolean(pkg.shuffleQuestions ?? true);

      if (packageMode === 'fixed') {
        const fixedIds = Array.isArray(pkg.questionIds) ? pkg.questionIds.map(String) : [];
        selectedQuestionIds = shuffleQuestions ? shuffleArray(fixedIds) : fixedIds;
      } else {
        const composition = Array.isArray(pkg.composition)
          ? (pkg.composition as { category?: string; count?: number }[])
          : [];
        const examType = String(pkg.examType ?? 'SKD');
        const usedIds = new Set<string>();

        for (const comp of composition) {
          const cat = String(comp.category ?? '').trim();
          const count = Math.max(0, Math.min(150, Number(comp.count ?? 0)));
          if (!cat || count <= 0) continue;

          const candidates = await runQueryViaRest(
            firebaseConfig!,
            '',
            {
              from: [{ collectionId: 'questions' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'status' },
                        op: 'EQUAL',
                        value: { stringValue: 'published' },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'category' },
                        op: 'EQUAL',
                        value: { stringValue: cat },
                      },
                    },
                  ],
                },
              },
              limit: Math.max(count * 3, 80),
            },
            req.idToken!
          );

          const eligible = candidates
            .filter((row) => {
              const u = String(row.data.usageType ?? 'both');
              const et = String(row.data.examType ?? 'SKD');
              return (
                et === examType &&
                (u === 'both' || u === 'tryout_only') &&
                !usedIds.has(row.id)
              );
            })
            .map((row) => row.id);

          const picked = (shuffleQuestions ? shuffleArray(eligible) : eligible).slice(0, count);
          for (const id of picked) {
            usedIds.add(id);
            selectedQuestionIds.push(id);
          }
        }
      }

      if (!selectedQuestionIds.length) {
        res.status(400).json({
          error:
            'Bank soal published untuk komposisi paket Try Out ini belum tersedia. Hubungi Admin untuk menerbitkan soal terlebih dahulu.',
        });
        return;
      }

      selectedQuestionIds = selectedQuestionIds.slice(0, 200);
      const qMap = await batchGetViaRest(
        firebaseConfig!,
        selectedQuestionIds.map((id) => `questions/${id}`),
        req.idToken!
      );
      const validIds = selectedQuestionIds.filter((id) => qMap.has(`questions/${id}`));
      if (!validIds.length) {
        res.status(400).json({ error: 'Soal untuk paket Try Out ini tidak ditemukan.' });
        return;
      }

      const durasiMenit = Math.max(1, Math.min(300, Number(pkg.durasiMenit ?? 100)));
      const startedAtMs = Date.now();
      const serverDeadlineMs = startedAtMs + durasiMenit * 60_000;
      const attemptId = `to_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const prefix = docResourcePrefix(firebaseConfig!);

      const attemptPayload = {
        userId: uid,
        packageId,
        packageJudul: String(pkg.judul ?? 'Try Out CPNS').slice(0, 150),
        examType: String(pkg.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD',
        status: 'in_progress',
        durasiMenit,
        startedAtMs,
        serverDeadlineMs,
        questionIds: validIds,
        answers: {},
        flaggedIds: [],
        currentIndex: 0,
        showExplanation: Boolean(pkg.showExplanation ?? true),
        enableLeaderboard: Boolean(pkg.enableLeaderboard ?? true),
      };

      await commitWritesViaRest(
        firebaseConfig!,
        [
          {
            update: {
              name: `${prefix}/tryOutAttempts/${attemptId}`,
              fields: toFirestoreFields(attemptPayload),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
        ],
        req.idToken!
      );

      res.status(201).json({
        resumed: false,
        serverNowMs: startedAtMs,
        attempt: {
          id: attemptId,
          ...attemptPayload,
        },
        questions: validIds.map((id) => stripPublicQuestion(qMap.get(`questions/${id}`)!, id)),
      });
    } catch (err) {
      console.error('Error POST /api/tryout/start:', err);
      res.status(500).json({ error: 'Gagal memulai sesi Try Out CAT.' });
    }
  });

  app.post('/api/tryout/submit', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!isActiveAccount(caller, req.authUser!)) {
        res.status(403).json({ error: 'Akun belum aktif.' });
        return;
      }
      const uid = req.authUser!.uid;
      const attemptId = String(req.body?.attemptId ?? '').trim();
      if (!isValidDocId(attemptId)) {
        res.status(400).json({ error: 'attemptId tidak valid.' });
        return;
      }

      const attemptSnap = await getDocViaRest(
        firebaseConfig!,
        `tryOutAttempts/${attemptId}`,
        req.idToken!
      );
      if (!attemptSnap.exists || !attemptSnap.data) {
        res.status(404).json({ error: 'Sesi Try Out tidak ditemukan.' });
        return;
      }
      const attempt = attemptSnap.data;
      if (attempt.userId !== uid && !hasAdminRole(caller)) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke sesi Try Out ini.' });
        return;
      }

      if (attempt.status === 'submitted' && typeof attempt.resultId === 'string' && attempt.resultId) {
        res.json({
          ok: true,
          alreadySubmitted: true,
          resultId: attempt.resultId,
          showExplanation: Boolean(attempt.showExplanation ?? true),
        });
        return;
      }

      const packageId = String(attempt.packageId ?? '');
      const [pkgSnap, settingsSnap, profileSnap, lbSnap] = await Promise.all([
        getDocViaRest(firebaseConfig!, `tryOutPackages/${packageId}`, req.idToken!),
        getDocViaRest(firebaseConfig!, 'appSettings/platform', req.idToken!),
        getDocViaRest(firebaseConfig!, `userProfiles/${uid}`, req.idToken!),
        getDocViaRest(firebaseConfig!, `leaderboard/${uid}`, req.idToken!),
      ]);

      const pkg = pkgSnap.data ?? {};
      const passingGrades = {
        TWK: Number(settingsSnap.data?.passingGradeTWK ?? 65),
        TIU: Number(settingsSnap.data?.passingGradeTIU ?? 80),
        TKP: Number(settingsSnap.data?.passingGradeTKP ?? 166),
      };

      const savedAnswers =
        typeof attempt.answers === 'object' && attempt.answers !== null
          ? (attempt.answers as Record<string, string>)
          : {};
      const bodyAnswers =
        typeof req.body?.answers === 'object' && req.body.answers !== null
          ? (req.body.answers as Record<string, string>)
          : {};
      const mergedAnswers: Record<string, string> = { ...savedAnswers, ...bodyAnswers };
      const flaggedIds = Array.isArray(req.body?.flaggedIds)
        ? req.body.flaggedIds.map(String).slice(0, 200)
        : Array.isArray(attempt.flaggedIds)
          ? attempt.flaggedIds.map(String)
          : [];

      const questionIds = Array.isArray(attempt.questionIds)
        ? attempt.questionIds.map(String)
        : [];
      const [qMap, secretsById] = await Promise.all([
        batchGetViaRest(
          firebaseConfig!,
          questionIds.map((id) => `questions/${id}`),
          req.idToken!
        ),
        resolveSecretsBatch(firebaseConfig!, questionIds),
      ]);

      const questionsPublic: TryOutQuestionPublic[] = questionIds.map((id) => {
        const d = qMap.get(`questions/${id}`) ?? {};
        return {
          questionId: id,
          examType: (String(d.examType ?? attempt.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
          category: String(d.category ?? secretsById[id]?.category ?? 'TWK'),
          topic: String(d.topic ?? ''),
        };
      });

      const submittedAtMs = Date.now();
      const evaluation = evaluateTryOutSubmission({
        questions: questionsPublic,
        secretsById,
        answers: mergedAnswers,
        examType: (String(attempt.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
        passingGrades,
        startedAtMs: Number(attempt.startedAtMs ?? submittedAtMs),
        submittedAtMs,
        durasiMenit: Number(attempt.durasiMenit ?? 100),
      });

      const resultId = `res_${attemptId}`;
      const userName = String(
        profileSnap.data?.nama ?? req.authUser!.name ?? req.authUser!.email ?? 'Peserta CPNS'
      ).slice(0, 120);

      const prefix = docResourcePrefix(firebaseConfig!);
      const writes: unknown[] = [
        {
          update: {
            name: `${prefix}/tryOutResults/${resultId}`,
            fields: toFirestoreFields({
              userId: uid,
              userName,
              attemptId,
              packageId,
              packageJudul: String(attempt.packageJudul ?? pkg.judul ?? 'Try Out CPNS').slice(0, 150),
              examType: String(attempt.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD',
              skorTWK: evaluation.skorTWK,
              skorTIU: evaluation.skorTIU,
              skorTKP: evaluation.skorTKP,
              skorSKB: evaluation.skorSKB,
              totalSkor: evaluation.totalSkor,
              lulusPassingGrade: evaluation.lulusPassingGrade,
              durasiDetik: evaluation.durasiDetik,
              totalSoal: evaluation.totalSoal,
              totalBenar: evaluation.totalBenar,
              totalSalah: evaluation.totalSalah,
              totalKosong: evaluation.totalKosong,
              categoryBreakdown: evaluation.categoryBreakdown,
              wrongQuestionIds: evaluation.wrongQuestionIds,
            }),
          },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
        {
          update: {
            name: `${prefix}/tryOutAttempts/${attemptId}`,
            fields: toFirestoreFields({
              ...attempt,
              answers: mergedAnswers,
              flaggedIds,
              status: 'submitted',
              resultId,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          updateMask: {
            fieldPaths: ['answers', 'flaggedIds', 'status', 'resultId', 'updatedAt'],
          },
          currentDocument: { exists: true },
        },
      ];

      // Perbarui leaderboard & peringkat per-paket sesuai persetujuan pengguna (username only)
      const leaderboardEnabled =
        pkg.enableLeaderboard !== undefined
          ? Boolean(pkg.enableLeaderboard)
          : Boolean(attempt.enableLeaderboard ?? true);
      const consentGranted = Boolean(profileSnap.data?.leaderboardConsent ?? false);
      const username = String(profileSnap.data?.username ?? 'peserta').slice(0, 32);
      const targetInstansi = String(profileSnap.data?.targetInstansi ?? '').slice(0, 120);
      const packageJudulStr = String(attempt.packageJudul ?? pkg.judul ?? 'Try Out CPNS').slice(0, 150);
      const answeredCount = evaluation.totalBenar + evaluation.totalSalah;

      if (leaderboardEnabled) {
        const prevBest = Number(lbSnap.data?.totalSkorTerbaik ?? 0);
        const prevCount = Number(lbSnap.data?.totalTryOut ?? 0);
        const prevSolved = Number(lbSnap.data?.totalSoalSelesai ?? 0);

        if (lbSnap.exists && lbSnap.data) {
          writes.push({
            update: {
              name: `${prefix}/leaderboard/${uid}`,
              fields: toFirestoreFields({
                ...lbSnap.data,
                totalSkorTerbaik: Math.max(prevBest, evaluation.totalSkor),
                totalTryOut: prevCount + 1,
                totalSoalSelesai: prevSolved + answeredCount,
                consentGranted,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            updateMask: {
              fieldPaths: ['totalSkorTerbaik', 'totalTryOut', 'totalSoalSelesai', 'consentGranted', 'updatedAt'],
            },
          });
        } else {
          writes.push({
            update: {
              name: `${prefix}/leaderboard/${uid}`,
              fields: toFirestoreFields({
                uid,
                nama: userName.slice(0, 100),
                username,
                fotoUrl: String(profileSnap.data?.fotoUrl ?? ''),
                targetInstansi,
                totalSkorTerbaik: evaluation.totalSkor,
                totalTryOut: 1,
                totalSoalSelesai: answeredCount,
                consentGranted,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }

        const pkgEntryId = `${packageId}_${uid}`.slice(0, 128);
        const pkgLbSnap = await getDocViaRest(
          firebaseConfig!,
          `leaderboardPackages/${pkgEntryId}`,
          req.idToken!
        ).catch(() => ({ exists: false, id: pkgEntryId, data: null }));
        const prevPkgBest = Number(pkgLbSnap.data?.bestScore ?? -1);
        const prevPkgDur = Number(pkgLbSnap.data?.bestDurationSec ?? 999999);
        const prevPkgAttempts = Number(pkgLbSnap.data?.attemptsCount ?? 0);
        const betterScore = evaluation.totalSkor > prevPkgBest;
        const tieFaster = evaluation.totalSkor === prevPkgBest && evaluation.durasiDetik < prevPkgDur;

        writes.push({
          update: {
            name: `${prefix}/leaderboardPackages/${pkgEntryId}`,
            fields: toFirestoreFields({
              entryId: pkgEntryId,
              packageId,
              packageJudul: packageJudulStr,
              uid,
              username,
              targetInstansi,
              bestScore: betterScore ? evaluation.totalSkor : Math.max(0, prevPkgBest),
              bestDurationSec:
                !pkgLbSnap.exists || betterScore || tieFaster ? evaluation.durasiDetik : prevPkgDur,
              attemptsCount: prevPkgAttempts + 1,
              consentGranted,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      // Update dailyStats WIB untuk aktivitas Try Out + item stats + platform metrics
      const dateKey = getJakartaDateKey(new Date(submittedAtMs));
      const [dailyStatSnap, existingUserResults] = await Promise.all([
        getDocViaRest(firebaseConfig!, `users/${uid}/dailyStats/${dateKey}`, req.idToken!),
        runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'tryOutResults' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'userId' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 5,
          },
          req.idToken!
        ).catch(() => []),
      ]);

      const currentDaily = parseDailyStatRecord(
        uid,
        dateKey,
        dailyStatSnap.exists ? dailyStatSnap.data : null
      );
      writes.push({
        update: {
          name: `${prefix}/users/${uid}/dailyStats/${dateKey}`,
          fields: toFirestoreFields({
            ...currentDaily,
            tryOutCount: (currentDaily.tryOutCount ?? 0) + 1,
            tryOutTotalDurationSec: (currentDaily.tryOutTotalDurationSec ?? 0) + evaluation.durasiDetik,
            tryOutAttemptsCount: (currentDaily.tryOutAttemptsCount ?? 0) + answeredCount,
            tryOutCorrectCount: (currentDaily.tryOutCorrectCount ?? 0) + evaluation.totalBenar,
          }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });

      const showExplanationFlag =
        pkg.showExplanation !== undefined
          ? Boolean(pkg.showExplanation)
          : Boolean(attempt.showExplanation ?? true);
      const nextReviewDateKey = addDaysToJakartaDateKey(dateKey, 1);
      const avgDurationPerItem =
        questionIds.length > 0 ? Math.round(evaluation.durasiDetik / questionIds.length) : 0;
      const isFirstToUser = existingUserResults.length === 0;

      for (const rev of evaluation.itemReviews) {
        writes.push(
          buildQuestionItemStatWrite({
            prefix,
            questionId: rev.questionId,
            category: rev.category,
            topic: rev.topic,
            selectedAnswer: rev.selectedAnswer,
            isCorrect: rev.isCorrect,
            isBlank: rev.selectedAnswer === '',
            durationSec: avgDurationPerItem,
            isFirstTimeUser: isFirstToUser,
          })
        );

        if (showExplanationFlag && !rev.isCorrect && evaluation.wrongQuestionIds.includes(rev.questionId)) {
          const qData = qMap.get(`questions/${rev.questionId}`) ?? {};
          const reason =
            rev.selectedAnswer === ''
              ? 'kosong'
              : rev.category === 'TKP'
                ? 'poin_tkp_rendah'
                : 'perlu_analisis';
          writes.push({
            update: {
              name: `${prefix}/users/${uid}/mistakes/${rev.questionId}`,
              fields: toFirestoreFields({
                userId: uid,
                questionId: rev.questionId,
                judul: String(qData.questionText ?? '').slice(0, 120) || rev.questionId,
                kategori: rev.category,
                topic: rev.topic,
                catatan: '',
                status: 'perlu_review',
                errorReason: reason,
                srStage: 0,
                nextReviewDateKey,
              }),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          });
        }
      }

      writes.push(
        ...buildPlatformMetricWrites({
          prefix,
          dateKey,
          practiceAttemptsDelta: 0,
          tryOutSubmissionsDelta: 1,
          tryOutScoreDelta: evaluation.totalSkor,
        })
      );

      await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);

      res.json({
        ok: true,
        resultId,
        showExplanation: showExplanationFlag,
      });
    } catch (err) {
      console.error('Error POST /api/tryout/submit:', err);
      res.status(500).json({ error: 'Gagal memproses pengumpulan Try Out.' });
    }
  });

  app.get('/api/tryout/result/:resultId', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!isActiveAccount(caller, req.authUser!)) {
        res.status(403).json({ error: 'Akun belum aktif.' });
        return;
      }

      const resultId = req.params.resultId;
      if (!isValidDocId(resultId)) {
        res.status(400).json({ error: 'resultId tidak valid.' });
        return;
      }

      const resSnap = await getDocViaRest(firebaseConfig!, `tryOutResults/${resultId}`, req.idToken!);
      if (!resSnap.exists || !resSnap.data) {
        res.status(404).json({ error: 'Hasil Try Out tidak ditemukan.' });
        return;
      }
      const result = resSnap.data;
      const isAdmin = hasAdminRole(caller);
      if (result.userId !== req.authUser!.uid && !isAdmin) {
        res.status(403).json({ error: 'Anda tidak memiliki izin melihat hasil ini.' });
        return;
      }

      const [pkgSnap, attemptSnap] = await Promise.all([
        getDocViaRest(firebaseConfig!, `tryOutPackages/${String(result.packageId ?? '')}`, req.idToken!),
        getDocViaRest(firebaseConfig!, `tryOutAttempts/${String(result.attemptId ?? '')}`, req.idToken!),
      ]);

      const allowExplanation = Boolean(pkgSnap.data?.showExplanation ?? attemptSnap.data?.showExplanation ?? false) || isAdmin;

      const questionIds = Array.isArray(attemptSnap.data?.questionIds)
        ? attemptSnap.data!.questionIds.map(String)
        : [];
      const answersMap = (
        typeof attemptSnap.data?.answers === 'object' && attemptSnap.data?.answers !== null
          ? attemptSnap.data.answers
          : {}
      ) as Record<string, string>;

      let items: Record<string, unknown>[] = [];
      if (allowExplanation && questionIds.length > 0) {
        const [qMap, secretsMap] = await Promise.all([
          batchGetViaRest(
            firebaseConfig!,
            questionIds.map((id) => `questions/${id}`),
            req.idToken!
          ),
          resolveSecretsBatch(firebaseConfig!, questionIds),
        ]);

        items = questionIds.map((id, index) => {
          const qData = qMap.get(`questions/${id}`) ?? {};
          const secret = secretsMap[id];
          const selected = String(answersMap[id] ?? '').toUpperCase();
          const category = String(qData.category ?? secret?.category ?? 'TWK');
          let scoreEarned = 0;
          let isCorrect = false;
          if (selected && secret && ['A', 'B', 'C', 'D', 'E'].includes(selected)) {
            const graded = scorePracticeAnswer(category, selected as AnswerOption, secret);
            scoreEarned = graded.score;
            isCorrect = graded.isCorrect;
          }
          return {
            number: index + 1,
            questionId: id,
            category,
            topic: String(qData.topic ?? ''),
            questionText: String(qData.questionText ?? ''),
            questionImage: String(qData.questionImage ?? ''),
            optionA: String(qData.optionA ?? ''),
            optionB: String(qData.optionB ?? ''),
            optionC: String(qData.optionC ?? ''),
            optionD: String(qData.optionD ?? ''),
            optionE: String(qData.optionE ?? ''),
            selectedAnswer: selected,
            correctAnswer: secret?.correctAnswer ?? '',
            scoreEarned,
            scoreA: secret?.scoreA ?? 0,
            scoreB: secret?.scoreB ?? 0,
            scoreC: secret?.scoreC ?? 0,
            scoreD: secret?.scoreD ?? 0,
            scoreE: secret?.scoreE ?? 0,
            isCorrect,
            explanation: secret?.explanation ?? '',
          };
        });
      }

      res.json({
        ok: true,
        result: { id: resultId, ...result },
        showExplanation: Boolean(pkgSnap.data?.showExplanation ?? attemptSnap.data?.showExplanation ?? false),
        items,
      });
    } catch (err) {
      console.error('Error GET /api/tryout/result/:resultId:', err);
      res.status(500).json({ error: 'Gagal memuat detail hasil Try Out.' });
    }
  });

  // ==========================================
  // 4. RIWAYAT DETAIL LATIHAN & LEADERBOARD CONSENT
  // ==========================================

  app.get(
    '/api/practice/session-detail/:sessionId',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!isActiveAccount(caller, req.authUser!)) {
          res.status(403).json({ error: 'Akun belum aktif.' });
          return;
        }
        const uid = req.authUser!.uid;
        const sessionId = req.params.sessionId;
        if (!isValidDocId(sessionId)) {
          res.status(400).json({ error: 'sessionId tidak valid.' });
          return;
        }

        const sessSnap = await getDocViaRest(
          firebaseConfig!,
          `users/${uid}/practiceSessions/${sessionId}`,
          req.idToken!
        );
        if (!sessSnap.exists || !sessSnap.data) {
          res.status(404).json({ error: 'Detail sesi latihan tidak ditemukan.' });
          return;
        }
        if (sessSnap.data.status !== 'completed') {
          res.status(403).json({ error: 'Detail kunci jawaban hanya tersedia untuk sesi yang sudah selesai.' });
          return;
        }

        const questionIds = Array.isArray(sessSnap.data.questionIds)
          ? sessSnap.data.questionIds.map(String)
          : [];
        const answersMap =
          typeof sessSnap.data.answers === 'object' && sessSnap.data.answers !== null
            ? (sessSnap.data.answers as Record<string, string>)
            : {};

        const [qMap, secretsMap, attemptsRows] = await Promise.all([
          batchGetViaRest(
            firebaseConfig!,
            questionIds.map((id) => `questions/${id}`),
            req.idToken!
          ),
          resolveSecretsBatch(firebaseConfig!, questionIds),
          runQueryViaRest(
            firebaseConfig!,
            `users/${uid}`,
            {
              from: [{ collectionId: 'practiceAttempts' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'userId' },
                        op: 'EQUAL',
                        value: { stringValue: uid },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'sessionId' },
                        op: 'EQUAL',
                        value: { stringValue: sessionId },
                      },
                    },
                  ],
                },
              },
              limit: 200,
            },
            req.idToken!
          ).catch(() => []),
        ]);

        const attemptByQ = new Map<string, Record<string, unknown>>();
        for (const r of attemptsRows) {
          attemptByQ.set(String(r.data.questionId ?? ''), r.data);
        }

        const items = questionIds.map((qId, idx) => {
          const qData = qMap.get(`questions/${qId}`) ?? {};
          const secret = secretsMap[qId];
          const att = attemptByQ.get(qId);
          const selected = String(att?.selectedAnswer ?? answersMap[qId] ?? '').toUpperCase();
          const category = String(qData.category ?? secret?.category ?? 'TWK');
          let scoreEarned = Number(att?.score ?? 0);
          let isCorrect = Boolean(att?.isCorrect ?? false);
          if (!att && selected && secret && ['A', 'B', 'C', 'D', 'E'].includes(selected)) {
            const g = scorePracticeAnswer(category, selected as AnswerOption, secret);
            scoreEarned = g.score;
            isCorrect = g.isCorrect;
          }
          return {
            number: idx + 1,
            questionId: qId,
            category,
            topic: String(qData.topic ?? ''),
            questionText: String(qData.questionText ?? ''),
            questionImage: String(qData.questionImage ?? ''),
            optionA: String(qData.optionA ?? ''),
            optionB: String(qData.optionB ?? ''),
            optionC: String(qData.optionC ?? ''),
            optionD: String(qData.optionD ?? ''),
            optionE: String(qData.optionE ?? ''),
            selectedAnswer: selected,
            correctAnswer: secret?.correctAnswer ?? '',
            scoreEarned,
            isCorrect,
            activeDurationSec: Number(att?.activeDurationSec ?? 0),
            explanation: secret?.explanation ?? '',
          };
        });

        res.json({
          ok: true,
          session: {
            id: sessionId,
            title: String(sessSnap.data.title ?? 'Latihan Harian'),
            dateKey: String(sessSnap.data.dateKey ?? ''),
            elapsedActiveSec: Number(sessSnap.data.elapsedActiveSec ?? 0),
            totalQuestions: questionIds.length,
          },
          items,
        });
      } catch (err) {
        console.error('Error GET /api/practice/session-detail/:sessionId:', err);
        res.status(500).json({ error: 'Gagal memuat detail sesi latihan.' });
      }
    }
  );

  app.post('/api/leaderboard/consent', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!isActiveAccount(caller, req.authUser!)) {
        res.status(403).json({ error: 'Akun belum aktif.' });
        return;
      }
      const uid = req.authUser!.uid;
      const consent = Boolean(req.body?.consent);
      const prefix = docResourcePrefix(firebaseConfig!);

      const [profileSnap, lbSnap, pkgEntries, userTryOuts] = await Promise.all([
        getDocViaRest(firebaseConfig!, `userProfiles/${uid}`, req.idToken!),
        getDocViaRest(firebaseConfig!, `leaderboard/${uid}`, req.idToken!),
        runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'leaderboardPackages' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 100,
          },
          req.idToken!
        ).catch(() => []),
        runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'tryOutResults' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'userId' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 100,
          },
          req.idToken!
        ).catch(() => []),
      ]);

      const writes: unknown[] = [];
      if (profileSnap.exists && profileSnap.data) {
        writes.push({
          update: {
            name: `${prefix}/userProfiles/${uid}`,
            fields: toFirestoreFields({
              ...profileSnap.data,
              leaderboardConsent: consent,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          updateMask: { fieldPaths: ['leaderboardConsent', 'updatedAt'] },
        });
      }

      const username = String(profileSnap.data?.username ?? 'peserta').slice(0, 32);
      const targetInstansi = String(profileSnap.data?.targetInstansi ?? '').slice(0, 120);

      if (lbSnap.exists && lbSnap.data) {
        writes.push({
          update: {
            name: `${prefix}/leaderboard/${uid}`,
            fields: toFirestoreFields({
              ...lbSnap.data,
              username,
              targetInstansi,
              consentGranted: consent,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          updateMask: { fieldPaths: ['username', 'targetInstansi', 'consentGranted', 'updatedAt'] },
        });
      }

      const existingEntryByPkg = new Map<string, Record<string, unknown>>();
      for (const pe of pkgEntries) {
        existingEntryByPkg.set(String(pe.data.packageId ?? ''), pe.data);
        writes.push({
          update: {
            name: `${prefix}/leaderboardPackages/${pe.id}`,
            fields: toFirestoreFields({
              ...pe.data,
              username,
              targetInstansi,
              consentGranted: consent,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          updateMask: { fieldPaths: ['username', 'targetInstansi', 'consentGranted', 'updatedAt'] },
        });
      }

      // Backfill existing Try Out results when user opts in
      if (consent && userTryOuts.length > 0) {
        const bestByPkg = new Map<
          string,
          { packageJudul: string; bestScore: number; bestDurationSec: number; count: number }
        >();
        for (const r of userTryOuts) {
          const pkgId = String(r.data.packageId ?? '').trim();
          if (!isValidDocId(pkgId)) continue;
          const score = Number(r.data.totalSkor ?? 0);
          const dur = Number(r.data.durasiDetik ?? 0);
          const prev = bestByPkg.get(pkgId);
          if (!prev) {
            bestByPkg.set(pkgId, {
              packageJudul: String(r.data.packageJudul ?? 'Try Out').slice(0, 150),
              bestScore: score,
              bestDurationSec: dur,
              count: 1,
            });
          } else {
            prev.count += 1;
            if (score > prev.bestScore || (score === prev.bestScore && dur < prev.bestDurationSec)) {
              prev.bestScore = score;
              prev.bestDurationSec = dur;
            }
          }
        }

        for (const [pkgId, info] of bestByPkg.entries()) {
          if (existingEntryByPkg.has(pkgId)) continue;
          const entryId = `${pkgId}_${uid}`.slice(0, 128);
          writes.push({
            update: {
              name: `${prefix}/leaderboardPackages/${entryId}`,
              fields: toFirestoreFields({
                entryId,
                packageId: pkgId,
                packageJudul: info.packageJudul,
                uid,
                username,
                targetInstansi,
                bestScore: info.bestScore,
                bestDurationSec: info.bestDurationSec,
                attemptsCount: info.count,
                consentGranted: true,
              }),
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }
      }

      if (writes.length > 0) {
        await commitWritesViaRest(firebaseConfig!, writes, req.idToken!);
      }

      res.json({ ok: true, leaderboardConsent: consent });
    } catch (err) {
      console.error('Error POST /api/leaderboard/consent:', err);
      res.status(500).json({ error: 'Gagal memperbarui persetujuan Leaderboard.' });
    }
  });

  // ==========================================
  // 5. ADMIN ANALYTICS & ANALISIS BUTIR SOAL
  // ==========================================

  app.get('/api/admin/analytics/summary', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    try {
      const caller = await resolveCallerRole(req);
      if (!hasAdminRole(caller)) {
        res.status(403).json({ error: 'Akses khusus Admin atau Super Admin.' });
        return;
      }

      const isSuper = caller.role === 'super_admin';
      const [
        metricSnap,
        dailyRows,
        totalQuestions,
        totalPackages,
        openReports,
        totalReports,
        totalTryOutResultsCount,
        recentResults,
        rolesTotalCount,
        rolesActiveCount,
      ] = await Promise.all([
        getDocViaRest(firebaseConfig!, 'platformMetrics/summary', req.idToken!).catch(() => ({
          exists: false,
          id: 'summary',
          data: null,
        })),
        runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'dailyPlatformStats' }],
            orderBy: [{ field: { fieldPath: 'dateKey' }, direction: 'DESCENDING' }],
            limit: 30,
          },
          req.idToken!
        ).catch(() => []),
        runCountQueryViaRest(firebaseConfig!, { from: [{ collectionId: 'questions' }] }, req.idToken!).catch(
          () => 0
        ),
        runCountQueryViaRest(firebaseConfig!, { from: [{ collectionId: 'tryOutPackages' }] }, req.idToken!).catch(
          () => 0
        ),
        runCountQueryViaRest(
          firebaseConfig!,
          {
            from: [{ collectionId: 'questionReports' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'open' },
              },
            },
          },
          req.idToken!
        ).catch(() => 0),
        runCountQueryViaRest(
          firebaseConfig!,
          { from: [{ collectionId: 'questionReports' }] },
          req.idToken!
        ).catch(() => 0),
        runCountQueryViaRest(firebaseConfig!, { from: [{ collectionId: 'tryOutResults' }] }, req.idToken!).catch(
          () => 0
        ),
        runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'tryOutResults' }],
            limit: 200,
          },
          req.idToken!
        ).catch(() => []),
        isSuper
          ? runCountQueryViaRest(firebaseConfig!, { from: [{ collectionId: 'roles' }] }, req.idToken!).catch(
              () => 0
            )
          : Promise.resolve(0),
        isSuper
          ? runCountQueryViaRest(
              firebaseConfig!,
              {
                from: [{ collectionId: 'roles' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
              },
              req.idToken!
            ).catch(() => 0)
          : Promise.resolve(0),
      ]);

      const m = metricSnap.data ?? {};
      const totalUsers = isSuper ? rolesTotalCount : Number(m.totalUsersCount ?? 0);
      const activeUsers = isSuper ? rolesActiveCount : Number(m.activeUsersCount ?? 0);

      const metricTryOuts = Number(m.totalTryOutSubmissions ?? 0);
      const totalTryOuts = Math.max(metricTryOuts, totalTryOutResultsCount);
      const metricScoreSum = Number(m.totalTryOutScoreSum ?? 0);

      let averageTryOutScore = 0;
      if (metricTryOuts > 0 && metricScoreSum > 0) {
        averageTryOutScore = Math.round(metricScoreSum / metricTryOuts);
      } else if (recentResults.length > 0) {
        const sum = recentResults.reduce((acc, r) => acc + Number(r.data.totalSkor ?? 0), 0);
        averageTryOutScore = Math.round(sum / recentResults.length);
      }

      const activitySeries = dailyRows
        .map((r) => ({
          dateKey: String(r.data.dateKey ?? r.id),
          practiceAttempts: Number(r.data.practiceAttempts ?? 0),
          tryOutSubmissions: Number(r.data.tryOutSubmissions ?? 0),
        }))
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

      res.json({
        ok: true,
        summary: {
          totalUsers,
          activeUsers,
          totalQuestions,
          totalPackages,
          totalPracticeAttempts: Number(m.totalPracticeAttempts ?? 0),
          totalTryOuts,
          averageTryOutScore,
          openReports,
          totalReports,
        },
        activitySeries,
      });
    } catch (err) {
      console.error('Error GET /api/admin/analytics/summary:', err);
      res.status(500).json({ error: 'Gagal memuat ringkasan analitik admin.' });
    }
  });

  app.get(
    '/api/admin/analytics/question-items',
    requireFirebaseAuth,
    async (req: AuthedRequest, res) => {
      try {
        const caller = await resolveCallerRole(req);
        if (!hasAdminRole(caller)) {
          res.status(403).json({ error: 'Akses khusus Admin atau Super Admin.' });
          return;
        }

        const categoryFilter = String(req.query.category ?? 'ALL').trim();
        const searchQuery = String(req.query.search ?? '').trim().toLowerCase();
        const limitNum = Math.max(10, Math.min(200, Number(req.query.limit ?? 100)));

        const filters: Record<string, unknown>[] = [];
        if (categoryFilter && categoryFilter !== 'ALL') {
          filters.push({
            fieldFilter: {
              field: { fieldPath: 'category' },
              op: 'EQUAL',
              value: { stringValue: categoryFilter },
            },
          });
        }

        const statRows = await runQueryViaRest(
          firebaseConfig!,
          '',
          {
            from: [{ collectionId: 'questionItemStats' }],
            ...(filters.length === 1 ? { where: filters[0] } : {}),
            limit: limitNum,
          },
          req.idToken!
        ).catch(() => []);

        const qMap = await batchGetViaRest(
          firebaseConfig!,
          statRows.map((s) => `questions/${s.id}`),
          req.idToken!
        ).catch(() => new Map<string, Record<string, unknown>>());

        const items = statRows
          .map((row) => {
            const d = row.data;
            const totalAttempts = Number(d.totalAttempts ?? 0);
            const correctCount = Number(d.correctCount ?? 0);
            const wrongCount = Number(d.wrongCount ?? 0);
            const blankCount = Number(d.blankCount ?? 0);
            const totalDurationSec = Number(d.totalDurationSec ?? 0);
            const difficulty = classifyItemDifficulty(totalAttempts, correctCount);
            const qDoc = qMap.get(`questions/${row.id}`);
            return {
              questionId: String(d.questionId ?? row.id),
              category: String(d.category ?? qDoc?.category ?? ''),
              topic: String(d.topic ?? qDoc?.topic ?? ''),
              questionSnippet: String(qDoc?.questionText ?? '').slice(0, 140),
              uniqueParticipantsCount: Number(d.uniqueParticipantsCount ?? 0),
              totalAttempts,
              correctCount,
              wrongCount,
              blankCount,
              correctPct: difficulty.correctPct,
              difficultyLabel: difficulty.label,
              avgDurationSec: totalAttempts > 0 ? Math.round(totalDurationSec / totalAttempts) : 0,
              optionCounts: {
                A: Number(d.optionACount ?? 0),
                B: Number(d.optionBCount ?? 0),
                C: Number(d.optionCCount ?? 0),
                D: Number(d.optionDCount ?? 0),
                E: Number(d.optionECount ?? 0),
              },
            };
          })
          .filter((item) => {
            if (!searchQuery) return true;
            return (
              item.questionId.toLowerCase().includes(searchQuery) ||
              item.topic.toLowerCase().includes(searchQuery) ||
              item.questionSnippet.toLowerCase().includes(searchQuery)
            );
          })
          .sort((a, b) => b.totalAttempts - a.totalAttempts);

        res.json({ ok: true, items });
      } catch (err) {
        console.error('Error GET /api/admin/analytics/question-items:', err);
        res.status(500).json({ error: 'Gagal memuat analisis butir soal.' });
      }
    }
  );
}
