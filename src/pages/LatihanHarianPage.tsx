import {
  AlertTriangle,
  Bookmark,
  BookOpenCheck,
  CheckCircle2,
  Clock,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  StickyNote,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DemoNoticeBar } from '../components/DemoNoticeBar';
import { MathText, QuestionImagePreview } from '../components/MathText';
import { QuestionReportModal } from '../components/QuestionReportModal';
import { useAuth } from '../contexts/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isSpacedRepetitionDue } from '../utils/analytics';
import { useBackendHealth } from '../utils/backendStatus';
import { getJakartaDateKey } from '../utils/cpnsRules';
import {
  DEMO_QUESTIONS,
  gradeDemoPracticeAnswer,
  gradeDemoPracticeSession,
} from '../utils/demoData';
import {
  loadDemoSnapshot,
  recordDemoPracticeCompletion,
  resetDemoSnapshot,
} from '../utils/demoStore';
import type { AnswerOption, DifficultyLevel, ExamType } from '../utils/questionImport';
import { allocateDailyQuestions } from '../utils/studyDistribution';

type SourceFilter = 'all' | 'unseen' | 'mistakes' | 'bookmarks' | 'review' | 'weakest';

interface PracticeQuestion {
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
  usageType: string;
  isDemo?: boolean;
}

interface PracticeSessionDoc {
  id: string;
  title: string;
  mode: 'custom' | 'daily_recommended' | 'tryout_wrong_retry';
  explanationMode: 'immediate' | 'end';
  sourceFilter: string;
  status: 'in_progress' | 'paused' | 'completed';
  timerEnabled: boolean;
  timerLimitSec: number;
  elapsedActiveSec: number;
  questionIds: string[];
  answers: Record<string, string>;
  flaggedIds: string[];
  currentIndex: number;
  dateKey: string;
  isDemoSession?: boolean;
}

interface ImmediateFeedback {
  isCorrect: boolean;
  score: number;
  correctAnswer: AnswerOption;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  scoreD: number;
  scoreE: number;
  explanation: string;
}

interface CompletedSummary {
  isDemoResult?: boolean;
  summary: {
    sessionId: string;
    title: string;
    totalQuestions: number;
    correctCount: number;
    wrongCount: number;
    blankCount: number;
    totalScore: number;
    elapsedActiveSec: number;
  };
  reviews: {
    questionId: string;
    category: string;
    topic: string;
    selectedAnswer: string;
    correctAnswer: string;
    score: number;
    isCorrect: boolean;
    explanation: string;
  }[];
}

interface DailyStatsSummary {
  totalAttempts: number;
  uniqueCount: number;
  newQuestionsCount: number;
  repeatCount: number;
  correctCount: number;
  wrongCount: number;
  totalDurationSec: number;
}

function formatTimerClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function mapDemoQuestionsToPool(): PracticeQuestion[] {
  return DEMO_QUESTIONS.map((q) => ({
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
    usageType: q.usageType,
    isDemo: true,
  }));
}

export function LatihanHarianPage({ forceDemo = false }: { forceDemo?: boolean }) {
  const { firebaseUser, profile, getIdToken } = useAuth();
  const backendHealth = useBackendHealth();
  const location = useLocation();
  const navigate = useNavigate();

  // Setup configuration
  const [examTypeFilter, setExamTypeFilter] = useState<'ALL' | ExamType>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [topicFilter, setTopicFilter] = useState('ALL');
  const [difficultyFilter, setDifficultyFilter] = useState<'ALL' | DifficultyLevel>('ALL');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [questionCount, setQuestionCount] = useState<number>(profile?.targetSoalHarian ?? 10);
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState(15);
  const [explanationMode, setExplanationMode] = useState<'immediate' | 'end'>('immediate');

  // Demo mode toggle
  const [manualDemoMode, setManualDemoMode] = useState<boolean | null>(forceDemo ? true : null);

  // Metadata & Pools
  const [loadingInit, setLoadingInit] = useState(true);
  const [firestorePool, setFirestorePool] = useState<PracticeQuestion[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  const [mistakeIds, setMistakeIds] = useState<string[]>([]);
  const [bookmarkIds, setBookmarkIds] = useState<Set<string>>(new Set());
  const [dueSrIds, setDueSrIds] = useState<Set<string>>(new Set());
  const [weakTopicsSet, setWeakTopicsSet] = useState<Set<string>>(new Set());
  const [pendingSession, setPendingSession] = useState<PracticeSessionDoc | null>(null);
  const [todayStats, setTodayStats] = useState<DailyStatsSummary>({
    totalAttempts: 0,
    uniqueCount: 0,
    newQuestionsCount: 0,
    repeatCount: 0,
    correctCount: 0,
    wrongCount: 0,
    totalDurationSec: 0,
  });

  // Active Session State
  const [activeSession, setActiveSession] = useState<PracticeSessionDoc | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<PracticeQuestion[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [feedbackByQ, setFeedbackByQ] = useState<Record<string, ImmediateFeedback>>({});
  const [noteByQ, setNoteByQ] = useState<Record<string, string>>({});
  const [noteOpen, setNoteOpen] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [reportQId, setReportQId] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<CompletedSummary | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const questionStartTimeRef = useRef<number>(Date.now());
  const retryHandledRef = useRef(false);

  const isDemoActive = useMemo(() => {
    if (forceDemo || !firebaseUser) return true;
    if (manualDemoMode !== null) return manualDemoMode;
    if (firestorePool.length === 0) return true;
    if (backendHealth.checked && !backendHealth.adminSdkConfigured) return true;
    return false;
  }, [
    backendHealth.adminSdkConfigured,
    backendHealth.checked,
    firebaseUser,
    firestorePool.length,
    forceDemo,
    manualDemoMode,
  ]);

  const questionPool = useMemo(() => {
    if (isDemoActive) return mapDemoQuestionsToPool();
    return firestorePool;
  }, [firestorePool, isDemoActive]);

  const hydrateDemoStats = useCallback(() => {
    const snap = loadDemoSnapshot();
    const todayKey = getJakartaDateKey(new Date());
    const today = snap.dailyStats.find((d) => d.dateKey === todayKey);

    setSeenIds(new Set(snap.seenQuestionIds));
    setMistakeIds(snap.mistakeQuestionIds);
    setBookmarkIds(new Set(snap.bookmarkQuestionIds));
    setDueSrIds(new Set(snap.mistakeQuestionIds.slice(0, 2)));
    setWeakTopicsSet(new Set(['Numerik & Aljabar', 'Bahasa Indonesia', 'Probabilitas & Sampling']));
    setPendingSession(null);
    setTodayStats({
      totalAttempts: today?.totalAttempts ?? 0,
      uniqueCount: today?.uniqueQuestionIds.length ?? 0,
      newQuestionsCount: today?.newQuestionsCount ?? 0,
      repeatCount: today?.repeatCount ?? 0,
      correctCount: today?.correctCount ?? 0,
      wrongCount: today?.wrongCount ?? 0,
      totalDurationSec: today?.totalDurationSec ?? 0,
    });
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (forceDemo || !firebaseUser) {
      setLoadingInit(true);
      hydrateDemoStats();
      setLoadingInit(false);
      return;
    }

    const uid = firebaseUser.uid;
    const todayKey = getJakartaDateKey(new Date());
    setLoadingInit(true);
    setError(null);

    try {
      const [qSnap, attSnap, misSnap, bmSnap, sessSnap, dailySnap] = await Promise.all([
        getDocs(query(collection(db, 'questions'), where('status', '==', 'published'), limit(500))),
        getDocs(
          query(
            collection(db, 'users', uid, 'practiceAttempts'),
            where('userId', '==', uid),
            limit(400)
          )
        ),
        getDocs(
          query(collection(db, 'users', uid, 'mistakes'), where('userId', '==', uid), limit(250))
        ),
        getDocs(
          query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid), limit(250))
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'practiceSessions'),
            where('userId', '==', uid),
            limit(20)
          )
        ),
        getDoc(doc(db, 'users', uid, 'dailyStats', todayKey)),
      ]);

      const loadedPool: PracticeQuestion[] = qSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            questionId: String(data.questionId ?? d.id),
            examType: (String(data.examType ?? 'SKD') === 'SKB' ? 'SKB' : 'SKD') as ExamType,
            category: String(data.category ?? 'TWK'),
            topic: String(data.topic ?? ''),
            subtopic: String(data.subtopic ?? ''),
            difficulty: (['mudah', 'sedang', 'sulit'].includes(String(data.difficulty))
              ? String(data.difficulty)
              : 'sedang') as DifficultyLevel,
            questionText: String(data.questionText ?? ''),
            questionImage: String(data.questionImage ?? ''),
            optionA: String(data.optionA ?? ''),
            optionB: String(data.optionB ?? ''),
            optionC: String(data.optionC ?? ''),
            optionD: String(data.optionD ?? ''),
            optionE: String(data.optionE ?? ''),
            usageType: String(data.usageType ?? 'both'),
          };
        })
        .filter((q) => q.usageType === 'both' || q.usageType === 'practice_only');

      setFirestorePool(loadedPool);

      const willUseDemo =
        manualDemoMode === true ||
        (manualDemoMode === null &&
          (loadedPool.length === 0 || (backendHealth.checked && !backendHealth.adminSdkConfigured)));

      if (willUseDemo) {
        hydrateDemoStats();
      } else {
        const nextSeen = new Set<string>();
        const topicStats = new Map<string, { total: number; wrong: number }>();
        attSnap.docs.forEach((d) => {
          const data = d.data();
          const qId = String(data.questionId ?? '');
          if (qId) nextSeen.add(qId);
          const top = String(data.topic ?? '').trim();
          if (top) {
            const entry = topicStats.get(top) ?? { total: 0, wrong: 0 };
            entry.total += 1;
            if (!data.isCorrect) entry.wrong += 1;
            topicStats.set(top, entry);
          }
        });
        setSeenIds(nextSeen);

        const weakSet = new Set<string>();
        Array.from(topicStats.entries())
          .filter(([, s]) => s.wrong > 0)
          .sort((a, b) => b[1].wrong / Math.max(1, b[1].total) - a[1].wrong / Math.max(1, a[1].total))
          .slice(0, 5)
          .forEach(([topic]) => weakSet.add(topic));
        setWeakTopicsSet(weakSet);

        const misList: string[] = [];
        const srDueSet = new Set<string>();
        misSnap.docs.forEach((d) => {
          const data = d.data();
          const qId = String(data.questionId ?? d.id);
          if (qId && data.status !== 'dikuasai') {
            misList.push(qId);
            if (
              isSpacedRepetitionDue(
                typeof data.nextReviewDateKey === 'string' ? data.nextReviewDateKey : undefined,
                todayKey
              )
            ) {
              srDueSet.add(qId);
            }
          }
        });
        setMistakeIds(misList);

        const bmSet = new Set<string>();
        bmSnap.docs.forEach((d) => {
          const data = d.data();
          const qId = String(data.questionId ?? d.id);
          if (qId) {
            bmSet.add(qId);
            if (
              isSpacedRepetitionDue(
                typeof data.nextReviewDateKey === 'string' ? data.nextReviewDateKey : undefined,
                todayKey
              )
            ) {
              srDueSet.add(qId);
            }
          }
        });
        setBookmarkIds(bmSet);
        setDueSrIds(srDueSet);

        const openSess = sessSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PracticeSessionDoc, 'id'>) }))
          .find((s) => s.status === 'in_progress' || s.status === 'paused');
        setPendingSession(openSess ?? null);

        if (dailySnap.exists()) {
          const ds = dailySnap.data();
          setTodayStats({
            totalAttempts: Number(ds.totalAttempts ?? 0),
            uniqueCount: Array.isArray(ds.uniqueQuestionIds) ? ds.uniqueQuestionIds.length : 0,
            newQuestionsCount: Number(ds.newQuestionsCount ?? 0),
            repeatCount: Number(ds.repeatCount ?? 0),
            correctCount: Number(ds.correctCount ?? 0),
            wrongCount: Number(ds.wrongCount ?? 0),
            totalDurationSec: Number(ds.totalDurationSec ?? 0),
          });
        } else {
          setTodayStats({
            totalAttempts: 0,
            uniqueCount: 0,
            newQuestionsCount: 0,
            repeatCount: 0,
            correctCount: 0,
            wrongCount: 0,
            totalDurationSec: 0,
          });
        }
      }
    } catch (err) {
      setError('Gagal memuat bank soal latihan.');
      handleFirestoreError(err, OperationType.LIST, 'latihan_harian');
    } finally {
      setLoadingInit(false);
    }
  }, [
    backendHealth.adminSdkConfigured,
    backendHealth.checked,
    firebaseUser,
    forceDemo,
    hydrateDemoStats,
    manualDemoMode,
  ]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Keep demo stats refreshed when user toggles Demo vs Firebase
  useEffect(() => {
    if (isDemoActive) {
      hydrateDemoStats();
    }
  }, [hydrateDemoStats, isDemoActive]);

  const startSessionWithIds = useCallback(
    async (params: {
      ids: string[];
      title: string;
      mode: 'custom' | 'daily_recommended' | 'tryout_wrong_retry';
      useTimer: boolean;
      limitSec: number;
      explMode: 'immediate' | 'end';
      srcFilter: string;
    }) => {
      const poolMap = new Map(questionPool.map((q) => [q.questionId, q]));
      const demoPoolMap = new Map(mapDemoQuestionsToPool().map((q) => [q.questionId, q]));

      const selectedQs: PracticeQuestion[] = [];
      for (const id of params.ids) {
        const found = poolMap.get(id) ?? demoPoolMap.get(id);
        if (found) {
          selectedQs.push(found);
        } else if (firebaseUser && !isDemoActive) {
          try {
            const snap = await getDoc(doc(db, 'questions', id));
            if (snap.exists()) {
              const d = snap.data();
              selectedQs.push({
                questionId: snap.id,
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
                usageType: String(d.usageType ?? 'both'),
              });
            }
          } catch {
            // skip missing
          }
        }
      }

      if (selectedQs.length === 0) {
        setError('Belum ada soal yang memenuhi filter latihan yang Anda pilih.');
        return;
      }

      const useDemoRunner =
        isDemoActive || selectedQs.every((q) => q.isDemo === true) || !firebaseUser;
      const sessionId = `${useDemoRunner ? 'demo_ps_' : 'ps_'}${Date.now().toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 7)}`;
      const dateKey = getJakartaDateKey(new Date());
      const newSession: PracticeSessionDoc = {
        id: sessionId,
        title: params.title.slice(0, 180),
        mode: params.mode,
        explanationMode: params.explMode,
        sourceFilter: params.srcFilter,
        status: 'in_progress',
        timerEnabled: params.useTimer,
        timerLimitSec: params.limitSec,
        elapsedActiveSec: 0,
        questionIds: selectedQs.map((q) => q.questionId),
        answers: {},
        flaggedIds: [],
        currentIndex: 0,
        dateKey,
        isDemoSession: useDemoRunner,
      };

      setBusyAction(true);
      setError(null);
      try {
        if (!useDemoRunner && firebaseUser) {
          const uid = firebaseUser.uid;
          await setDoc(doc(db, 'users', uid, 'practiceSessions', sessionId), {
            userId: uid,
            title: newSession.title,
            mode: newSession.mode,
            explanationMode: newSession.explanationMode,
            sourceFilter: newSession.sourceFilter,
            status: newSession.status,
            timerEnabled: newSession.timerEnabled,
            timerLimitSec: newSession.timerLimitSec,
            elapsedActiveSec: 0,
            questionIds: newSession.questionIds,
            answers: {},
            flaggedIds: [],
            currentIndex: 0,
            dateKey,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setCompletedResult(null);
        setFeedbackByQ({});
        setActiveSession(newSession);
        setSessionQuestions(selectedQs);
        setElapsedSec(0);
        setIsPaused(false);
        questionStartTimeRef.current = Date.now();
      } catch (err) {
        setError('Gagal memulai sesi latihan.');
        if (firebaseUser) {
          handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}/practiceSessions`);
        }
      } finally {
        setBusyAction(false);
      }
    },
    [firebaseUser, isDemoActive, questionPool]
  );

  // Auto-launch retry mode if navigated from Try Out / Bank Kesalahan
  useEffect(() => {
    const state = location.state as { retryQuestionIds?: string[]; retryTitle?: string } | null;
    if (
      !loadingInit &&
      !retryHandledRef.current &&
      state?.retryQuestionIds &&
      state.retryQuestionIds.length > 0 &&
      !activeSession
    ) {
      retryHandledRef.current = true;
      void startSessionWithIds({
        ids: state.retryQuestionIds.slice(0, 100),
        title: state.retryTitle || 'Latihan Ulang Soal Salah',
        mode: 'tryout_wrong_retry',
        useTimer: false,
        limitSec: 0,
        explMode: 'immediate',
        srcFilter: 'mistakes',
      });
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [activeSession, loadingInit, location.pathname, location.state, navigate, startSessionWithIds]);

  const handleResumeSession = async (sess: PracticeSessionDoc) => {
    if (!firebaseUser) return;
    setBusyAction(true);
    setError(null);
    try {
      const uid = firebaseUser.uid;
      const poolMap = new Map(firestorePool.map((q) => [q.questionId, q]));
      const qs: PracticeQuestion[] = [];
      for (const id of sess.questionIds) {
        const found = poolMap.get(id);
        if (found) {
          qs.push(found);
        } else {
          const snap = await getDoc(doc(db, 'questions', id));
          if (snap.exists()) {
            const d = snap.data();
            qs.push({
              questionId: snap.id,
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
              usageType: String(d.usageType ?? 'both'),
            });
          }
        }
      }
      if (sess.status === 'paused') {
        await updateDoc(doc(db, 'users', uid, 'practiceSessions', sess.id), {
          status: 'in_progress',
          updatedAt: serverTimestamp(),
        });
      }
      setSessionQuestions(qs);
      setActiveSession({ ...sess, status: 'in_progress' });
      setElapsedSec(sess.elapsedActiveSec || 0);
      setIsPaused(false);
      setCompletedResult(null);
      questionStartTimeRef.current = Date.now();
    } catch (err) {
      setError('Gagal melanjutkan sesi latihan.');
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}/practiceSessions`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartDailyRecommended = () => {
    const target = Math.max(
      5,
      Math.min(isDemoActive ? questionPool.length : 100, profile?.targetSoalHarian ?? questionCount)
    );
    const unseen = questionPool.filter((q) => !seenIds.has(q.questionId)).map((q) => q.questionId);
    const mistakes = mistakeIds.filter((id) => questionPool.some((q) => q.questionId === id));
    const weakest = questionPool
      .filter((q) => weakTopicsSet.has(q.topic))
      .map((q) => q.questionId);
    const reviewDue = questionPool.filter((q) => dueSrIds.has(q.questionId)).map((q) => q.questionId);
    const reviewSeen = questionPool
      .filter((q) => seenIds.has(q.questionId) && !dueSrIds.has(q.questionId))
      .map((q) => q.questionId);
    const review = [...reviewDue, ...reviewSeen];

    const allocation = allocateDailyQuestions({
      targetCount: target,
      unseenIds: unseen,
      mistakeIds: mistakes,
      weakestIds: weakest,
      reviewIds: review,
    });

    if (allocation.selectedIds.length === 0) {
      setError('Bank soal published untuk latihan belum tersedia.');
      return;
    }

    setNotice(
      `Komposisi Latihan Hari Ini${isDemoActive ? ' (Demo)' : ''}: ${allocation.breakdown.newCount} soal baru, ${allocation.breakdown.mistakeCount} soal salah, ${allocation.breakdown.weakestCount} materi terlemah, ${allocation.breakdown.reviewCount} review.`
    );

    void startSessionWithIds({
      ids: allocation.selectedIds,
      title: `Latihan Hari Ini (${getJakartaDateKey()})${isDemoActive ? ' · Demo' : ''}`,
      mode: 'daily_recommended',
      useTimer: timerEnabled,
      limitSec: timerEnabled ? timerMinutes * 60 : 0,
      explMode: explanationMode,
      srcFilter: 'daily_50_25_15_10',
    });
  };

  const handleStartCustom = () => {
    let filtered = questionPool.filter((q) => {
      if (examTypeFilter !== 'ALL' && q.examType !== examTypeFilter) return false;
      if (categoryFilter !== 'ALL' && q.category !== categoryFilter) return false;
      if (topicFilter !== 'ALL' && q.topic !== topicFilter) return false;
      if (difficultyFilter !== 'ALL' && q.difficulty !== difficultyFilter) return false;

      if (sourceFilter === 'unseen' && seenIds.has(q.questionId)) return false;
      if (sourceFilter === 'mistakes' && !mistakeIds.includes(q.questionId)) return false;
      if (sourceFilter === 'bookmarks' && !bookmarkIds.has(q.questionId)) return false;
      if (sourceFilter === 'review' && !seenIds.has(q.questionId) && !dueSrIds.has(q.questionId))
        return false;
      if (sourceFilter === 'weakest' && !weakTopicsSet.has(q.topic)) return false;
      return true;
    });

    filtered = [...filtered].sort(() => Math.random() - 0.5);
    const count = Math.max(1, Math.min(150, questionCount));
    const chosenIds = filtered.slice(0, count).map((q) => q.questionId);

    if (chosenIds.length === 0) {
      setError('Tidak ada soal yang cocok dengan filter sumber/materi tersebut.');
      return;
    }

    void startSessionWithIds({
      ids: chosenIds,
      title: `Latihan ${categoryFilter === 'ALL' ? 'Campuran' : categoryFilter} (${chosenIds.length} Soal)${
        isDemoActive ? ' · Demo' : ''
      }`,
      mode: 'custom',
      useTimer: timerEnabled,
      limitSec: timerEnabled ? timerMinutes * 60 : 0,
      explMode: explanationMode,
      srcFilter: sourceFilter,
    });
  };

  const currentQuestion = activeSession ? sessionQuestions[activeSession.currentIndex] ?? null : null;

  // Load personal note whenever active question changes
  useEffect(() => {
    if (!firebaseUser || !currentQuestion || activeSession?.isDemoSession) return;
    const qId = currentQuestion.questionId;
    if (noteByQ[qId] !== undefined) return;

    let active = true;
    getDoc(doc(db, 'users', firebaseUser.uid, 'questionNotes', qId))
      .then((snap) => {
        if (!active) return;
        setNoteByQ((prev) => ({
          ...prev,
          [qId]: snap.exists() ? String(snap.data().note ?? '') : '',
        }));
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [activeSession?.isDemoSession, currentQuestion, firebaseUser, noteByQ]);

  const handleFinishSession = useCallback(async () => {
    if (!activeSession) return;
    setBusyAction(true);
    setError(null);

    try {
      if (activeSession.isDemoSession || !firebaseUser) {
        const demoResult = gradeDemoPracticeSession({
          sessionId: activeSession.id,
          title: activeSession.title,
          questionIds: activeSession.questionIds,
          answers: activeSession.answers,
          elapsedActiveSec: Math.max(1, elapsedSec),
        });
        recordDemoPracticeCompletion({
          title: activeSession.title,
          questionIds: activeSession.questionIds,
          wrongQuestionIds: demoResult.wrongQuestionIds,
          correctCount: demoResult.summary.correctCount,
          wrongCount: demoResult.summary.wrongCount + demoResult.summary.blankCount,
          totalScore: demoResult.summary.totalScore,
          elapsedActiveSec: Math.max(1, elapsedSec),
          categoryStatsDelta: demoResult.categoryStatsDelta,
          topicStatsDelta: demoResult.topicStatsDelta,
        });
        setCompletedResult({
          isDemoResult: true,
          summary: demoResult.summary,
          reviews: demoResult.reviews,
        });
        setActiveSession(null);
        setSessionQuestions([]);
        hydrateDemoStats();
        return;
      }

      const token = await getIdToken();
      const resp = await fetch('/api/practice/complete-session', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sessionId: activeSession.id,
          answers: activeSession.answers,
          elapsedActiveSec: elapsedSec,
        }),
      });
      const payload = (await resp.json().catch(() => ({}))) as CompletedSummary & {
        error?: string;
      };
      if (!resp.ok) throw new Error(payload.error ?? 'Gagal menyelesaikan sesi latihan.');
      setCompletedResult(payload);
      setActiveSession(null);
      setSessionQuestions([]);
      await loadWorkspaceData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyelesaikan sesi.');
    } finally {
      setBusyAction(false);
    }
  }, [activeSession, elapsedSec, firebaseUser, getIdToken, hydrateDemoStats, loadWorkspaceData]);

  // Active Timer
  useEffect(() => {
    if (!activeSession || isPaused) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (
          activeSession.timerEnabled &&
          activeSession.timerLimitSec > 0 &&
          next >= activeSession.timerLimitSec
        ) {
          void handleFinishSession();
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession, handleFinishSession, isPaused]);

  const handleSelectOption = async (opt: AnswerOption) => {
    if (!activeSession || !currentQuestion || isPaused) return;
    const qId = currentQuestion.questionId;
    const nextAnswers = { ...activeSession.answers, [qId]: opt };
    setActiveSession({ ...activeSession, answers: nextAnswers });

    const spentSec = Math.max(1, Math.round((Date.now() - questionStartTimeRef.current) / 1000));
    questionStartTimeRef.current = Date.now();

    if (activeSession.isDemoSession || !firebaseUser) {
      if (activeSession.explanationMode === 'immediate') {
        const demoFb = gradeDemoPracticeAnswer(qId, opt);
        if (demoFb) {
          setFeedbackByQ((prev) => ({
            ...prev,
            [qId]: demoFb,
          }));
        }
      }
      return;
    }

    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'practiceSessions', activeSession.id), {
        answers: nextAnswers,
        elapsedActiveSec: elapsedSec,
        updatedAt: serverTimestamp(),
      });

      const token = await getIdToken();
      const resp = await fetch('/api/practice/check-answer', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sessionId: activeSession.id,
          questionId: qId,
          selectedAnswer: opt,
          activeDurationSec: spentSec,
          explanationMode: activeSession.explanationMode,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as Partial<ImmediateFeedback> & { ok?: boolean };
        if (activeSession.explanationMode === 'immediate' && data.correctAnswer) {
          setFeedbackByQ((prev) => ({
            ...prev,
            [qId]: {
              isCorrect: Boolean(data.isCorrect),
              score: Number(data.score ?? 0),
              correctAnswer: data.correctAnswer as AnswerOption,
              scoreA: Number(data.scoreA ?? 0),
              scoreB: Number(data.scoreB ?? 0),
              scoreC: Number(data.scoreC ?? 0),
              scoreD: Number(data.scoreD ?? 0),
              scoreE: Number(data.scoreE ?? 0),
              explanation: String(data.explanation ?? ''),
            },
          }));
        }
      }
    } catch {
      // Non-blocking sync
    }
  };

  const handlePauseToggle = async () => {
    if (!activeSession) return;
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    if (!activeSession.isDemoSession && firebaseUser) {
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid, 'practiceSessions', activeSession.id), {
          status: nextPaused ? 'paused' : 'in_progress',
          elapsedActiveSec: elapsedSec,
          currentIndex: activeSession.currentIndex,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore
      }
    }
  };

  const handleToggleFlag = async () => {
    if (!activeSession || !currentQuestion) return;
    const qId = currentQuestion.questionId;
    const exists = activeSession.flaggedIds.includes(qId);
    const nextFlags = exists
      ? activeSession.flaggedIds.filter((id) => id !== qId)
      : [...activeSession.flaggedIds, qId];
    setActiveSession({ ...activeSession, flaggedIds: nextFlags });
    if (!activeSession.isDemoSession && firebaseUser) {
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid, 'practiceSessions', activeSession.id), {
          flaggedIds: nextFlags,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore
      }
    }
  };

  const handleToggleBookmark = async () => {
    if (!currentQuestion) return;
    const qId = currentQuestion.questionId;
    const isBookmarked = bookmarkIds.has(qId);
    if (activeSession?.isDemoSession || !firebaseUser) {
      setBookmarkIds((prev) => {
        const copy = new Set(prev);
        if (isBookmarked) copy.delete(qId);
        else copy.add(qId);
        return copy;
      });
      return;
    }

    const uid = firebaseUser.uid;
    try {
      if (isBookmarked) {
        await deleteDoc(doc(db, 'users', uid, 'bookmarks', qId));
        setBookmarkIds((prev) => {
          const copy = new Set(prev);
          copy.delete(qId);
          return copy;
        });
      } else {
        await setDoc(doc(db, 'users', uid, 'bookmarks', qId), {
          userId: uid,
          questionId: qId,
          judul: currentQuestion.questionText.slice(0, 120),
          kategori: currentQuestion.category,
          topic: currentQuestion.topic,
          catatan: '',
          status: 'aktif',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setBookmarkIds((prev) => new Set(prev).add(qId));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/bookmarks/${qId}`);
    }
  };

  const handleSaveNote = async () => {
    if (!currentQuestion) return;
    const qId = currentQuestion.questionId;
    if (activeSession?.isDemoSession || !firebaseUser) {
      setNoteOpen(false);
      return;
    }
    const uid = firebaseUser.uid;
    setSavingNote(true);
    try {
      await setDoc(doc(db, 'users', uid, 'questionNotes', qId), {
        userId: uid,
        questionId: qId,
        note: (noteByQ[qId] ?? '').slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/questionNotes/${qId}`);
    } finally {
      setSavingNote(false);
    }
  };

  const handleNavigateIndex = (idx: number) => {
    if (!activeSession || idx < 0 || idx >= sessionQuestions.length) return;
    setActiveSession({ ...activeSession, currentIndex: idx });
    questionStartTimeRef.current = Date.now();
    if (!activeSession.isDemoSession && firebaseUser) {
      void updateDoc(doc(db, 'users', firebaseUser.uid, 'practiceSessions', activeSession.id), {
        currentIndex: idx,
        elapsedActiveSec: elapsedSec,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  const categoriesAvailable = useMemo(() => {
    const s = new Set<string>();
    questionPool.forEach((q) => {
      if (examTypeFilter === 'ALL' || q.examType === examTypeFilter) {
        s.add(q.category);
      }
    });
    return Array.from(s);
  }, [examTypeFilter, questionPool]);

  const topicsAvailable = useMemo(() => {
    const s = new Set<string>();
    questionPool.forEach((q) => {
      if (
        (examTypeFilter === 'ALL' || q.examType === examTypeFilter) &&
        (categoryFilter === 'ALL' || q.category === categoryFilter) &&
        q.topic
      ) {
        s.add(q.topic);
      }
    });
    return Array.from(s);
  }, [categoryFilter, examTypeFilter, questionPool]);

  // =====================================
  // RENDER: COMPLETED SESSION REVIEW
  // =====================================
  if (completedResult) {
    const { summary, reviews } = completedResult;
    const poolMap = new Map(
      [...questionPool, ...mapDemoQuestionsToPool()].map((q) => [q.questionId, q])
    );

    return (
      <div className="space-y-6">
        {completedResult.isDemoResult && (
          <DemoNoticeBar
            title="Hasil Latihan Demo"
            description="Sesi ini dinilai menggunakan bank soal contoh lokal (Demo) dan progresnya telah ditambahkan ke Dashboard & Statistik Demo Anda."
            isDemoActive
          />
        )}

        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">
                Sesi Latihan Selesai · Asia/Jakarta (WIB)
                {completedResult.isDemoResult ? ' · Mode Demo' : ''}
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">{summary.title}</h2>
            </div>
            <div className="flex flex-wrap gap-2 self-start">
              <button
                type="button"
                onClick={() => navigate(forceDemo ? '/demo/dashboard' : '/dashboard')}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Lihat Dashboard
              </button>
              <button
                type="button"
                onClick={() => setCompletedResult(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Latihan Lagi
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Total Skor</div>
              <div className="text-xl font-bold font-mono-tabular text-[#16365C] dark:text-blue-300">
                {summary.totalScore}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
              <div className="text-xs text-slate-500">Benar</div>
              <div className="text-xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                {summary.correctCount} / {summary.totalQuestions}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
              <div className="text-xs text-slate-500">Salah / Kosong</div>
              <div className="text-xl font-bold font-mono-tabular text-red-700 dark:text-red-400">
                {summary.wrongCount + summary.blankCount}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500">Durasi Aktif</div>
              <div className="text-xl font-bold font-mono-tabular">
                {formatTimerClock(summary.elapsedActiveSec)}
              </div>
            </div>
          </div>
        </div>

        <section className="space-y-4">
          <h3 className="text-base font-bold">Pembahasan Lengkap Sesi Ini</h3>
          {reviews.map((rev, idx) => {
            const q = poolMap.get(rev.questionId);
            return (
              <div
                key={rev.questionId}
                className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                    <span className="font-mono-tabular">No. {idx + 1}</span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#2563EB] dark:text-blue-400">{rev.category}</span>
                    {rev.topic && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 font-normal">{rev.topic}</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 font-semibold font-mono-tabular ${
                      rev.isCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {rev.isCorrect ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      Jawaban: {rev.selectedAnswer || '-'} · Kunci: {rev.correctAnswer} · Poin{' '}
                      {rev.score}
                    </span>
                  </span>
                </div>

                {q && (
                  <div className="text-sm leading-relaxed">
                    <MathText text={q.questionText} />
                    <QuestionImagePreview url={q.questionImage} />
                  </div>
                )}

                {rev.explanation && (
                  <div className="p-3.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs space-y-1">
                    <div className="font-bold text-[#16365C] dark:text-blue-300">Pembahasan:</div>
                    <MathText text={rev.explanation} />
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  // =====================================
  // RENDER: ACTIVE PRACTICE RUNNER
  // =====================================
  if (activeSession && currentQuestion) {
    const qId = currentQuestion.questionId;
    const selectedOpt = activeSession.answers[qId] ?? '';
    const isFlagged = activeSession.flaggedIds.includes(qId);
    const isBookmarked = bookmarkIds.has(qId);
    const feedback = feedbackByQ[qId];
    const answeredCount = Object.keys(activeSession.answers).length;
    const progressPct = Math.round((answeredCount / sessionQuestions.length) * 100);
    const remainingSec = activeSession.timerEnabled
      ? Math.max(0, activeSession.timerLimitSec - elapsedSec)
      : elapsedSec;

    return (
      <div className="space-y-4">
        {/* Header Bar */}
        <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <span>{activeSession.title}</span>
              {activeSession.isDemoSession && (
                <span className="font-semibold text-[#F59E0B]">· Mode Demo</span>
              )}
            </div>
            <div className="text-sm font-bold font-mono-tabular">
              Terjawab {answeredCount}/{sessionQuestions.length} ({progressPct}%)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono-tabular font-bold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>
                {activeSession.timerEnabled ? 'Sisa: ' : 'Durasi: '}
                {formatTimerClock(remainingSec)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handlePauseToggle()}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{isPaused ? 'Lanjutkan' : 'Jeda'}</span>
            </button>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleFinishSession()}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              {busyAction ? 'Menyimpan...' : 'Selesaikan Sesi'}
            </button>
          </div>
        </div>

        {/* Progress bar */}
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-[#2563EB] transition-all" style={{ width: `${progressPct}%` }} />
        </div>

        {isPaused ? (
          <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-4">
            <Pause className="w-10 h-10 text-[#F59E0B] mx-auto" />
            <h3 className="text-lg font-bold">Sesi Latihan Dijeda</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Progres jawaban dan waktu aktif Anda aman tersimpan. Tekan tombol di bawah untuk
              melanjutkan pengerjaan soal.
            </p>
            <button
              type="button"
              onClick={() => void handlePauseToggle()}
              className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white inline-flex items-center gap-2"
            >
              <Play className="w-4 h-4" /> Lanjutkan Latihan
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Main Question Panel */}
            <div className="lg:col-span-8 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded bg-[#16365C] text-white font-bold font-mono-tabular">
                    Soal {activeSession.currentIndex + 1} / {sessionQuestions.length}
                  </span>
                  <span className="font-semibold text-[#2563EB] dark:text-blue-400">
                    {currentQuestion.category}
                  </span>
                  {currentQuestion.topic && (
                    <>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">{currentQuestion.topic}</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleBookmark()}
                    title="Simpan ke Bookmark"
                    aria-label="Simpan ke Bookmark"
                    className={`p-2 rounded-lg border text-xs flex items-center gap-1 ${
                      isBookmarked
                        ? 'border-blue-500 bg-blue-50 text-[#2563EB] dark:bg-blue-950/40'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFlag()}
                    title="Tandai Ragu-Ragu"
                    className={`p-2 rounded-lg border text-xs flex items-center gap-1 ${
                      isFlagged
                        ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Ragu</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoteOpen((o) => !o)}
                    title="Catatan Pribadi"
                    className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs flex items-center gap-1"
                  >
                    <StickyNote className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Catatan</span>
                  </button>
                  {firebaseUser && !activeSession.isDemoSession && (
                    <button
                      type="button"
                      onClick={() => setReportQId(qId)}
                      title="Laporkan Soal"
                      aria-label="Laporkan Soal"
                      className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs flex items-center gap-1"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B]" />
                    </button>
                  )}
                </div>
              </div>

              <div className="text-sm sm:text-base leading-relaxed text-slate-900 dark:text-slate-100">
                <MathText text={currentQuestion.questionText} />
                <QuestionImagePreview url={currentQuestion.questionImage} />
              </div>

              <div className="space-y-2.5">
                {(['A', 'B', 'C', 'D', 'E'] as AnswerOption[]).map((opt) => {
                  const text = currentQuestion[`option${opt}` as keyof PracticeQuestion] as string;
                  if (!text && opt === 'E') return null;
                  const isSelected = selectedOpt === opt;
                  const isBest = feedback && feedback.correctAnswer === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => void handleSelectOption(opt)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                        isBest
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : isSelected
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
                      <span className="text-sm pt-0.5 flex-1">
                        <MathText text={text} />
                      </span>
                      {feedback && currentQuestion.category === 'TKP' && (
                        <span className="text-[11px] font-mono-tabular font-semibold text-slate-500 shrink-0 pt-1">
                          Poin {feedback[`score${opt}` as keyof ImmediateFeedback] as number}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {feedback && (
                <div
                  className={`p-4 rounded-xl border text-xs space-y-2 ${
                    feedback.isCorrect
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                      : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                  }`}
                >
                  <div className="font-bold flex items-center gap-2">
                    {feedback.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span className="font-mono-tabular">
                      {feedback.isCorrect ? 'Jawaban Tepat' : 'Belum Tepat'} · Kunci:{' '}
                      {feedback.correctAnswer} · Skor: {feedback.score}
                    </span>
                  </div>
                  {feedback.explanation && <MathText text={feedback.explanation} />}
                </div>
              )}

              {noteOpen && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-2">
                  <div className="text-xs font-bold">Catatan Pribadi untuk Soal Ini</div>
                  <textarea
                    rows={3}
                    value={noteByQ[qId] ?? ''}
                    onChange={(e) => setNoteByQ((prev) => ({ ...prev, [qId]: e.target.value }))}
                    placeholder="Tulis rumus cepat atau ringkasan konsep..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingNote}
                      onClick={() => void handleSaveNote()}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16365C] text-white flex items-center gap-1"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingNote ? 'Menyimpan...' : 'Simpan Catatan'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={activeSession.currentIndex === 0}
                  onClick={() => handleNavigateIndex(activeSession.currentIndex - 1)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  Soal Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={activeSession.currentIndex >= sessionQuestions.length - 1}
                  onClick={() => handleNavigateIndex(activeSession.currentIndex + 1)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-40"
                >
                  Soal Berikutnya
                </button>
              </div>
            </div>

            {/* Number Navigation Grid */}
            <aside className="lg:col-span-4 bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 h-fit">
              <h3 className="text-sm font-bold">Navigasi Nomor Soal</h3>
              <div className="grid grid-cols-5 gap-2">
                {sessionQuestions.map((q, idx) => {
                  const answered = Boolean(activeSession.answers[q.questionId]);
                  const flagged = activeSession.flaggedIds.includes(q.questionId);
                  const isCurrent = idx === activeSession.currentIndex;
                  return (
                    <button
                      key={q.questionId}
                      type="button"
                      onClick={() => handleNavigateIndex(idx)}
                      className={`h-9 rounded-lg text-xs font-mono-tabular font-bold border transition-colors ${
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
        )}

        {reportQId && (
          <QuestionReportModal questionId={reportQId} onClose={() => setReportQId(null)} />
        )}
      </div>
    );
  }

  // =====================================
  // RENDER: PRACTICE SETUP & DAILY STATS
  // =====================================
  const targetHarian = profile?.targetSoalHarian ?? 30;
  const dailyPct = Math.min(100, Math.round((todayStats.uniqueCount / Math.max(1, targetHarian)) * 100));

  return (
    <div className="space-y-6">
      {(isDemoActive || (firebaseUser && !backendHealth.adminSdkConfigured)) && (
        <DemoNoticeBar
          title={isDemoActive ? 'Mode Demo · Bank Soal Contoh' : 'Data Firebase Aktif'}
          description={
            isDemoActive
              ? 'Menampilkan 18 soal contoh SKD (TWK, TIU, TKP) & SKB BPS beserta kunci jawaban dan pembahasan lokal karena Firebase Admin SDK ditunda.'
              : 'Menggunakan bank soal dari Firestore.'
          }
          canSwitchToLive={Boolean(firebaseUser && !forceDemo && firestorePool.length > 0)}
          isDemoActive={isDemoActive}
          onToggleDemo={(val) => setManualDemoMode(val)}
          onResetDemo={() => {
            resetDemoSnapshot();
            hydrateDemoStats();
            setNotice('Statistik latihan Demo telah direset ke kondisi awal.');
          }}
        />
      )}

      <div className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <BookOpenCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Latihan Harian Terstruktur{isDemoActive ? ' (Demo)' : ''}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tanggal aktif WIB: <span className="font-mono-tabular">{getJakartaDateKey()}</span> ·
              Terpisah dari statistik Try Out CAT
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loadingInit || busyAction || questionPool.length === 0}
          onClick={handleStartDailyRecommended}
          className="px-5 py-2.5 text-xs font-bold rounded-lg bg-[#F59E0B] hover:bg-amber-600 text-white flex items-center gap-2 disabled:opacity-50 self-start md:self-auto"
        >
          <Sparkles className="w-4 h-4" />
          <span>Mulai Latihan Hari Ini (50/25/15/10)</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300">
          {notice}
        </div>
      )}

      {/* Pending / Paused Session Resume Banner */}
      {pendingSession && !isDemoActive && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
              Sesi Latihan Belum Selesai ({pendingSession.status === 'paused' ? 'Dijeda' : 'Berjalan'})
            </div>
            <div className="text-xs text-amber-700 dark:text-amber-200 mt-0.5">
              {pendingSession.title} · {Object.keys(pendingSession.answers || {}).length}/
              {pendingSession.questionIds.length} soal terjawab
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleResumeSession(pendingSession)}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#16365C] text-white flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Play className="w-3.5 h-3.5" /> Lanjutkan Sesi
          </button>
        </div>
      )}

      {/* Today's WIB Stats Summary */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-900 dark:text-white">
            Progres Latihan Hari Ini (Asia/Jakarta){isDemoActive ? ' · Data Demo' : ''}
          </span>
          <span className="font-mono-tabular font-semibold text-[#2563EB]">
            {todayStats.uniqueCount} / {targetHarian} soal unik ({dailyPct}%)
          </span>
        </div>
        <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div className="h-full bg-[#2563EB]" style={{ width: `${dailyPct}%` }} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-1 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Total Pengerjaan</div>
            <div className="font-bold font-mono-tabular text-sm">{todayStats.totalAttempts}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Soal Unik</div>
            <div className="font-bold font-mono-tabular text-sm">{todayStats.uniqueCount}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Soal Baru</div>
            <div className="font-bold font-mono-tabular text-sm">{todayStats.newQuestionsCount}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Pengulangan</div>
            <div className="font-bold font-mono-tabular text-sm">{todayStats.repeatCount}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Benar / Salah</div>
            <div className="font-bold font-mono-tabular text-sm">
              {todayStats.correctCount} / {todayStats.wrongCount}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50">
            <div className="text-slate-500">Durasi Aktif</div>
            <div className="font-bold font-mono-tabular text-sm">
              {formatTimerClock(todayStats.totalDurationSec)}
            </div>
          </div>
        </div>
      </section>

      {/* Custom Practice Builder */}
      <section className="bg-white dark:bg-[#111C2E] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Konfigurasi Latihan Mandiri
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stok tersedia di bank soal{isDemoActive ? ' Demo' : ' latihan'}:{' '}
              <strong className="font-mono-tabular">{questionPool.length}</strong> soal{' '}
              {isDemoActive ? 'contoh' : 'published'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="latihan-exam-type" className="block text-xs font-semibold mb-1">
              Tipe Ujian
            </label>
            <select
              id="latihan-exam-type"
              value={examTypeFilter}
              onChange={(e) => {
                setExamTypeFilter(e.target.value as 'ALL' | ExamType);
                setCategoryFilter('ALL');
                setTopicFilter('ALL');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">Semua (SKD &amp; SKB)</option>
              <option value="SKD">SKD</option>
              <option value="SKB">SKB</option>
            </select>
          </div>

          <div>
            <label htmlFor="latihan-category" className="block text-xs font-semibold mb-1">
              Kategori
            </label>
            <select
              id="latihan-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setTopicFilter('ALL');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">Semua Kategori</option>
              {categoriesAvailable.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="latihan-topic" className="block text-xs font-semibold mb-1">
              Materi / Topik
            </label>
            <select
              id="latihan-topic"
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">Semua Materi</option>
              {topicsAvailable.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="latihan-difficulty" className="block text-xs font-semibold mb-1">
              Tingkat Kesulitan
            </label>
            <select
              id="latihan-difficulty"
              value={difficultyFilter}
              onChange={(e) => setDifficultyFilter(e.target.value as 'ALL' | DifficultyLevel)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">Semua Kesulitan</option>
              <option value="mudah">Mudah</option>
              <option value="sedang">Sedang</option>
              <option value="sulit">Sulit</option>
            </select>
          </div>

          <div>
            <label htmlFor="latihan-source" className="block text-xs font-semibold mb-1">
              Sumber Soal
            </label>
            <select
              id="latihan-source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">Semua Soal</option>
              <option value="unseen">Belum Pernah Dikerjakan</option>
              <option value="mistakes">Pernah Salah (Bank Kesalahan)</option>
              <option value="bookmarks">Bookmark Saya</option>
              <option value="review">Review (Sudah Pernah Dikerjakan)</option>
              <option value="weakest">Materi Terlemah</option>
            </select>
          </div>

          <div>
            <label htmlFor="latihan-count" className="block text-xs font-semibold mb-1">
              Jumlah Soal
            </label>
            <input
              id="latihan-count"
              type="number"
              min={1}
              max={150}
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={timerEnabled}
                onChange={(e) => setTimerEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Aktifkan Batas Timer Opsional</span>
            </label>
            {timerEnabled && (
              <div className="flex items-center gap-2 text-xs">
                <span>Durasi (menit):</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(Number(e.target.value))}
                  aria-label="Durasi timer dalam menit"
                  className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono-tabular"
                />
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs font-semibold">Mode Pembahasan</div>
            <div className="flex gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="explMode"
                  checked={explanationMode === 'immediate'}
                  onChange={() => setExplanationMode('immediate')}
                />
                <span>Langsung per Soal</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="explMode"
                  checked={explanationMode === 'end'}
                  onChange={() => setExplanationMode('end')}
                />
                <span>Akhir Sesi</span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={loadingInit || busyAction || questionPool.length === 0}
            onClick={handleStartCustom}
            className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white disabled:opacity-50"
          >
            {busyAction ? 'Menyiapkan Soal...' : 'Mulai Latihan Mandiri'}
          </button>
        </div>
      </section>
    </div>
  );
}
