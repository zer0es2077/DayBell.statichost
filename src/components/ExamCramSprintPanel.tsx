import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Flame,
  Lightbulb,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import type {
  AppLanguage,
  ExamSyllabusTopic,
  FlashcardDeck,
  MistakeLogEntry,
  SchoolTest,
  SubjectNote,
} from '../types';
import { tr } from '../utils/i18n';
import {
  assembleSpeedrunMaterial,
  buildSmartMcOptions,
  buildTrueFalseQuestion,
  clearQuizCheckpoint,
  evaluateSpeedrunTypedAnswer,
  formatCheckpointAge,
  loadQuizCheckpoint,
  loadSprintReadinessMap,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveQuizCheckpoint,
  saveSprintReadiness,
  shuffleList,
  type SavedQuizCheckpoint,
  type SpeedrunItem,
  type TrueFalseQuestion,
} from '../utils/speedrunEngines';

interface ExamCramSprintPanelProps {
  lang: AppLanguage;
  todayYmd: string;
  tests: SchoolTest[];
  decks: FlashcardDeck[];
  notes: SubjectNote[];
  syllabi: ExamSyllabusTopic[];
  mistakeLogs: MistakeLogEntry[];
  fallbackPool: SpeedrunItem[];
  strictTyping?: boolean;
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
  onMarkItemResult?: (item: SpeedrunItem, mastered: boolean) => void;
  onOpenPackCreatorForTest?: (testId: string) => void;
  onStatsChange?: () => void;
}

type SprintPhase = 'select' | 'stage1' | 'stage2' | 'stage3' | 'stage-break' | 'summary';

interface Stage2Question {
  item: SpeedrunItem;
  options: string[];
  correctIndex: number;
}

interface Stage3Question {
  item: SpeedrunItem;
  kind: 'mc' | 'typed';
  options?: string[];
  correctIndex?: number;
}

interface MissedRecord {
  item: SpeedrunItem;
  stage: 1 | 2 | 3;
  userAnswer: string;
}

function daysUntil(todayYmd: string, targetYmd: string): number {
  const a = new Date(`${todayYmd}T00:00:00`).getTime();
  const b = new Date(`${targetYmd}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

interface SprintCheckpointPayload {
  selectedTestId: string;
  phase: 'stage1' | 'stage2' | 'stage3' | 'stage-break';
  nextStageAfterBreak: 2 | 3;
  stage1Questions: TrueFalseQuestion[];
  stage1Idx: number;
  stage1Correct: number;
  stage1MissedItems: SpeedrunItem[];
  stage2Questions: Stage2Question[];
  stage2Idx: number;
  stage2Correct: number;
  stage3Questions: Stage3Question[];
  stage3Idx: number;
  stage3Correct: number;
  missedLog: MissedRecord[];
}

export function ExamCramSprintPanel({
  lang,
  todayYmd,
  tests,
  decks,
  notes,
  syllabi,
  mistakeLogs,
  fallbackPool,
  strictTyping = false,
  onSaveMistakeLogs,
  onMarkItemResult,
  onOpenPackCreatorForTest,
  onStatsChange,
}: ExamCramSprintPanelProps) {
  const sortedTests = useMemo(() => {
    const upcoming = tests
      .filter((t) => t.date >= todayYmd)
      .sort((a, b) => a.date.localeCompare(b.date));
    const past = tests
      .filter((t) => t.date < todayYmd)
      .sort((a, b) => b.date.localeCompare(a.date));
    return [...upcoming, ...past];
  }, [tests, todayYmd]);

  const [selectedTestId, setSelectedTestId] = useState<string>(sortedTests[0]?.id ?? '');
  const [readinessMap, setReadinessMap] = useState<Record<string, { percent: number; date: string }>>(
    () => loadSprintReadinessMap(),
  );

  const selectedTest = useMemo(
    () => sortedTests.find((t) => t.id === selectedTestId) ?? sortedTests[0] ?? null,
    [sortedTests, selectedTestId],
  );

  const assembled = useMemo(() => {
    if (!selectedTest) return null;
    return assembleSpeedrunMaterial({
      sourceId: `exam:${selectedTest.id}`,
      todayYmd,
      decks,
      tests,
      notes,
      syllabi,
      mistakeLogs,
      lang,
    });
  }, [selectedTest, todayYmd, decks, tests, notes, syllabi, mistakeLogs, lang]);

  // Sprint runtime state
  const [phase, setPhase] = useState<SprintPhase>('select');
  const [nextStageAfterBreak, setNextStageAfterBreak] = useState<2 | 3>(2);
  const [savedCheckpoint, setSavedCheckpoint] =
    useState<SavedQuizCheckpoint<SprintCheckpointPayload> | null>(() =>
      loadQuizCheckpoint<SprintCheckpointPayload>('sprint'),
    );

  // Stage 1: True/False Warmup
  const [stage1Questions, setStage1Questions] = useState<TrueFalseQuestion[]>([]);
  const [stage1Idx, setStage1Idx] = useState(0);
  const [stage1Correct, setStage1Correct] = useState(0);
  const [stage1MissedItems, setStage1MissedItems] = useState<SpeedrunItem[]>([]);

  // Stage 2: Weak-Spot Drill (Smart MC)
  const [stage2Questions, setStage2Questions] = useState<Stage2Question[]>([]);
  const [stage2Idx, setStage2Idx] = useState(0);
  const [stage2Correct, setStage2Correct] = useState(0);

  // Stage 3: Final Boss (Mixed MC + Typed)
  const [stage3Questions, setStage3Questions] = useState<Stage3Question[]>([]);
  const [stage3Idx, setStage3Idx] = useState(0);
  const [stage3Correct, setStage3Correct] = useState(0);

  // Per-question UI state
  const [answered, setAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState<boolean | null>(null);
  const [selectedOptIdx, setSelectedOptIdx] = useState<number | null>(null);
  const [tfChosen, setTfChosen] = useState<boolean | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [showHint, setShowHint] = useState(false);

  const [missedLog, setMissedLog] = useState<MissedRecord[]>([]);
  const [savedToMistakes, setSavedToMistakes] = useState(false);

  const typedRef = useRef<HTMLInputElement>(null);

  const resetQuestionUi = useCallback(() => {
    setAnswered(false);
    setWasCorrect(null);
    setSelectedOptIdx(null);
    setTfChosen(null);
    setTypedInput('');
    setShowHint(false);
  }, []);

  const buildStage2From = useCallback(
    (items: SpeedrunItem[], s1Misses: SpeedrunItem[]): Stage2Question[] => {
      const missIds = new Set(s1Misses.map((m) => m.id));
      const prioritized = [
        ...s1Misses,
        ...shuffleList(items.filter((i) => !missIds.has(i.id) && i.origin === 'mistake')),
        ...shuffleList(
          items.filter(
            (i) => !missIds.has(i.id) && i.origin !== 'mistake' && i.masteryLevel !== 'mastered',
          ),
        ),
        ...shuffleList(
          items.filter(
            (i) => !missIds.has(i.id) && i.origin !== 'mistake' && i.masteryLevel === 'mastered',
          ),
        ),
      ];
      const unique: SpeedrunItem[] = [];
      const seen = new Set<string>();
      for (const it of prioritized) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        unique.push(it);
        if (unique.length >= Math.min(8, items.length)) break;
      }
      return unique.map((item) => {
        const { options, correctIndex } = buildSmartMcOptions(item, items, fallbackPool);
        return { item, options, correctIndex };
      });
    },
    [fallbackPool],
  );

  const buildStage3From = useCallback(
    (items: SpeedrunItem[], allMisses: MissedRecord[]): Stage3Question[] => {
      const missIds = new Set(allMisses.map((m) => m.item.id));
      const prioritized = [
        ...shuffleList(items.filter((i) => missIds.has(i.id))),
        ...shuffleList(items.filter((i) => !missIds.has(i.id))),
      ].slice(0, Math.min(8, items.length));

      return prioritized.map((item, idx) => {
        // Alternate typed recall on every 2nd question if answer is concise enough
        const useTyped = idx % 2 === 1 && item.back.trim().length <= 45;
        if (useTyped) {
          return { item, kind: 'typed' };
        }
        const { options, correctIndex } = buildSmartMcOptions(item, items, fallbackPool);
        return { item, kind: 'mc', options, correctIndex };
      });
    },
    [fallbackPool],
  );

  const startSprint = () => {
    if (!assembled || assembled.items.length < 2) return;
    clearQuizCheckpoint('sprint');
    setSavedCheckpoint(null);
    const pool = assembled.items;
    const s1Pool = shuffleList(pool).slice(0, Math.min(6, pool.length));
    const s1Qs = s1Pool.map((item) => buildTrueFalseQuestion(item, pool, fallbackPool, lang));

    setStage1Questions(s1Qs);
    setStage1Idx(0);
    setStage1Correct(0);
    setStage1MissedItems([]);

    setStage2Questions([]);
    setStage2Idx(0);
    setStage2Correct(0);

    setStage3Questions([]);
    setStage3Idx(0);
    setStage3Correct(0);

    setMissedLog([]);
    setSavedToMistakes(false);
    resetQuestionUi();
    setPhase('stage1');
  };

  const handleResumeSprint = () => {
    if (!savedCheckpoint) return;
    const p = savedCheckpoint.payload;
    if (p.selectedTestId) setSelectedTestId(p.selectedTestId);
    setNextStageAfterBreak(p.nextStageAfterBreak);
    setStage1Questions(p.stage1Questions);
    setStage1Idx(p.stage1Idx);
    setStage1Correct(p.stage1Correct);
    setStage1MissedItems(p.stage1MissedItems);
    setStage2Questions(p.stage2Questions);
    setStage2Idx(p.stage2Idx);
    setStage2Correct(p.stage2Correct);
    setStage3Questions(p.stage3Questions);
    setStage3Idx(p.stage3Idx);
    setStage3Correct(p.stage3Correct);
    setMissedLog(p.missedLog);
    setSavedToMistakes(false);
    resetQuestionUi();
    setPhase(p.phase);
  };

  const handleDiscardSprint = () => {
    clearQuizCheckpoint('sprint');
    setSavedCheckpoint(null);
  };

  // Auto-save sprint checkpoint while active
  useEffect(() => {
    if (
      phase === 'stage1' ||
      phase === 'stage2' ||
      phase === 'stage3' ||
      phase === 'stage-break'
    ) {
      let savedPhase: SprintCheckpointPayload['phase'] = phase;
      let savedNextStageAfterBreak: 2 | 3 = nextStageAfterBreak;
      let savedStage1Idx = stage1Idx;
      let savedStage2Idx = stage2Idx;
      let savedStage3Idx = stage3Idx;

      if (phase === 'stage1' && answered) {
        if (stage1Idx + 1 < stage1Questions.length) {
          savedStage1Idx = stage1Idx + 1;
        } else {
          savedPhase = 'stage-break';
          savedNextStageAfterBreak = 2;
          savedStage1Idx = stage1Questions.length;
        }
      } else if (phase === 'stage2' && answered) {
        if (stage2Idx + 1 < stage2Questions.length) {
          savedStage2Idx = stage2Idx + 1;
        } else {
          savedPhase = 'stage-break';
          savedNextStageAfterBreak = 3;
          savedStage2Idx = stage2Questions.length;
        }
      } else if (phase === 'stage3' && answered) {
        if (stage3Idx + 1 < stage3Questions.length) {
          savedStage3Idx = stage3Idx + 1;
        } else {
          clearQuizCheckpoint('sprint');
          setSavedCheckpoint(null);
          return;
        }
      }

      const stageLabel =
        savedPhase === 'stage1'
          ? tr(lang, `Etap 1/3 · ${savedStage1Idx + 1}/${stage1Questions.length}`, `Stage 1/3 · ${savedStage1Idx + 1}/${stage1Questions.length}`)
          : savedPhase === 'stage2'
            ? tr(lang, `Etap 2/3 · ${savedStage2Idx + 1}/${stage2Questions.length}`, `Stage 2/3 · ${savedStage2Idx + 1}/${stage2Questions.length}`)
            : savedPhase === 'stage3'
              ? tr(lang, `Etap 3/3 · ${savedStage3Idx + 1}/${stage3Questions.length}`, `Stage 3/3 · ${savedStage3Idx + 1}/${stage3Questions.length}`)
              : tr(lang, `Przerwa przed Etapem ${savedNextStageAfterBreak}`, `Break before Stage ${savedNextStageAfterBreak}`);

      const totalAnsweredSoFar =
        (phase === 'stage1' ? stage1Idx : stage1Questions.length) +
        (phase === 'stage2' ? stage2Idx : phase === 'stage3' || (phase === 'stage-break' && nextStageAfterBreak === 3) ? stage2Questions.length : 0) +
        (phase === 'stage3' ? stage3Idx : 0) +
        (answered ? 1 : 0);
      const totalRightSoFar = stage1Correct + stage2Correct + stage3Correct;
      const accuracyPct =
        totalAnsweredSoFar > 0 ? Math.round((totalRightSoFar / totalAnsweredSoFar) * 100) : undefined;

      const saved = saveQuizCheckpoint<SprintCheckpointPayload>({
        mode: 'sprint',
        sourceKey: selectedTest?.id ?? selectedTestId,
        sourceLabel: selectedTest
          ? `${selectedTest.subject}: ${selectedTest.title}`
          : tr(lang, 'Sprint przed sprawdzianem', 'Exam Sprint'),
        progressLabel: stageLabel,
        accuracyPct,
        payload: {
          selectedTestId: selectedTest?.id ?? selectedTestId,
          phase: savedPhase,
          nextStageAfterBreak: savedNextStageAfterBreak,
          stage1Questions,
          stage1Idx: savedStage1Idx,
          stage1Correct,
          stage1MissedItems,
          stage2Questions,
          stage2Idx: savedStage2Idx,
          stage2Correct,
          stage3Questions,
          stage3Idx: savedStage3Idx,
          stage3Correct,
          missedLog,
        },
      });
      if (saved) setSavedCheckpoint(saved);
    }
  }, [
    phase,
    nextStageAfterBreak,
    stage1Questions,
    stage1Idx,
    stage1Correct,
    stage1MissedItems,
    stage2Questions,
    stage2Idx,
    stage2Correct,
    stage3Questions,
    stage3Idx,
    stage3Correct,
    missedLog,
    answered,
    selectedTest,
    selectedTestId,
    lang,
  ]);

  // Focus typed input automatically in Stage 3 typed mode
  useEffect(() => {
    if (phase === 'stage3' && !answered && stage3Questions[stage3Idx]?.kind === 'typed') {
      const t = window.setTimeout(() => typedRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [phase, answered, stage3Idx, stage3Questions]);

  const finishSprint = useCallback(
    (finalS3Correct: number) => {
      const totalAsked = stage1Questions.length + stage2Questions.length + stage3Questions.length;
      const totalRight = stage1Correct + stage2Correct + finalS3Correct;
      const pct = totalAsked > 0 ? Math.round((totalRight / totalAsked) * 100) : 0;
      if (selectedTest) {
        saveSprintReadiness(selectedTest.id, pct, todayYmd);
        setReadinessMap(loadSprintReadinessMap());
      }
      clearQuizCheckpoint('sprint');
      setSavedCheckpoint(null);
      recordSpeedrunSessionComplete();
      onStatsChange?.();
      setPhase('summary');
    },
    [
      stage1Questions.length,
      stage2Questions.length,
      stage3Questions.length,
      stage1Correct,
      stage2Correct,
      selectedTest,
      todayYmd,
      onStatsChange,
    ],
  );

  // Stage 1 submit
  const submitStage1 = useCallback(
    (choice: boolean) => {
      if (answered) return;
      const q = stage1Questions[stage1Idx];
      if (!q) return;
      const ok = choice === q.isTrue;
      setTfChosen(choice);
      setAnswered(true);
      setWasCorrect(ok);
      recordSpeedrunAnswer(ok);
      onStatsChange?.();
      if (ok) {
        setStage1Correct((c) => c + 1);
      } else {
        setStage1MissedItems((prev) => [...prev, q.item]);
        setMissedLog((prev) => [
          ...prev,
          {
            item: q.item,
            stage: 1,
            userAnswer: choice ? tr(lang, 'Prawda', 'True') : tr(lang, 'Fałsz', 'False'),
          },
        ]);
      }
    },
    [answered, stage1Questions, stage1Idx, lang, onStatsChange],
  );

  // Stage 2 submit
  const submitStage2 = useCallback(
    (optIdx: number) => {
      if (answered) return;
      const q = stage2Questions[stage2Idx];
      if (!q) return;
      const ok = optIdx === q.correctIndex;
      setSelectedOptIdx(optIdx);
      setAnswered(true);
      setWasCorrect(ok);
      onMarkItemResult?.(q.item, ok);
      recordSpeedrunAnswer(ok);
      onStatsChange?.();
      if (ok) {
        setStage2Correct((c) => c + 1);
      } else {
        setMissedLog((prev) => [
          ...prev,
          { item: q.item, stage: 2, userAnswer: q.options[optIdx] || '' },
        ]);
      }
    },
    [answered, stage2Questions, stage2Idx, onMarkItemResult, onStatsChange],
  );

  // Stage 3 MC submit
  const submitStage3Mc = useCallback(
    (optIdx: number) => {
      if (answered) return;
      const q = stage3Questions[stage3Idx];
      if (!q || q.kind !== 'mc') return;
      const ok = optIdx === q.correctIndex;
      setSelectedOptIdx(optIdx);
      setAnswered(true);
      setWasCorrect(ok);
      onMarkItemResult?.(q.item, ok);
      recordSpeedrunAnswer(ok);
      onStatsChange?.();
      if (ok) {
        setStage3Correct((c) => c + 1);
      } else {
        setMissedLog((prev) => [
          ...prev,
          { item: q.item, stage: 3, userAnswer: q.options?.[optIdx] || '' },
        ]);
      }
    },
    [answered, stage3Questions, stage3Idx, onMarkItemResult, onStatsChange],
  );

  // Stage 3 Typed submit
  const submitStage3Typed = (e?: FormEvent) => {
    e?.preventDefault();
    if (answered) return;
    const q = stage3Questions[stage3Idx];
    if (!q || q.kind !== 'typed' || !typedInput.trim()) return;
    const ok = evaluateSpeedrunTypedAnswer(typedInput, q.item.back, strictTyping);
    setAnswered(true);
    setWasCorrect(ok);
    onMarkItemResult?.(q.item, ok);
    recordSpeedrunAnswer(ok);
    onStatsChange?.();
    if (ok) {
      setStage3Correct((c) => c + 1);
    } else {
      setMissedLog((prev) => [
        ...prev,
        { item: q.item, stage: 3, userAnswer: typedInput.trim() },
      ]);
    }
  };

  // Typo override for Stage 3 typed
  const overrideStage3Correct = () => {
    const q = stage3Questions[stage3Idx];
    if (!q || !answered || wasCorrect !== false) return;
    setWasCorrect(true);
    setStage3Correct((c) => c + 1);
    setMissedLog((prev) => prev.filter((m) => !(m.stage === 3 && m.item.id === q.item.id)));
    onMarkItemResult?.(q.item, true);
  };

  const advanceCurrent = useCallback(() => {
    if (!assembled) return;
    if (phase === 'stage1') {
      if (stage1Idx + 1 < stage1Questions.length) {
        setStage1Idx((i) => i + 1);
        resetQuestionUi();
      } else {
        const s2 = buildStage2From(assembled.items, stage1MissedItems);
        setStage2Questions(s2);
        setStage2Idx(0);
        setNextStageAfterBreak(2);
        resetQuestionUi();
        setPhase('stage-break');
      }
      return;
    }

    if (phase === 'stage2') {
      if (stage2Idx + 1 < stage2Questions.length) {
        setStage2Idx((i) => i + 1);
        resetQuestionUi();
      } else {
        const s3 = buildStage3From(assembled.items, missedLog);
        setStage3Questions(s3);
        setStage3Idx(0);
        setNextStageAfterBreak(3);
        resetQuestionUi();
        setPhase('stage-break');
      }
      return;
    }

    if (phase === 'stage3') {
      if (stage3Idx + 1 < stage3Questions.length) {
        setStage3Idx((i) => i + 1);
        resetQuestionUi();
      } else {
        finishSprint(stage3Correct);
      }
      return;
    }

    if (phase === 'stage-break') {
      if (nextStageAfterBreak === 2) {
        if (stage2Questions.length === 0) {
          const s2 = buildStage2From(assembled.items, stage1MissedItems);
          setStage2Questions(s2);
          setStage2Idx(0);
        }
        setPhase('stage2');
      } else {
        if (stage3Questions.length === 0) {
          const s3 = buildStage3From(assembled.items, missedLog);
          setStage3Questions(s3);
          setStage3Idx(0);
        }
        setPhase('stage3');
      }
    }
  }, [
    assembled,
    phase,
    stage1Idx,
    stage1Questions.length,
    stage1MissedItems,
    stage2Idx,
    stage2Questions.length,
    stage3Idx,
    stage3Questions.length,
    stage3Correct,
    missedLog,
    nextStageAfterBreak,
    buildStage2From,
    buildStage3From,
    finishSprint,
    resetQuestionUi,
  ]);

  // Keyboard shortcuts across stages
  useEffect(() => {
    if (phase === 'select' || phase === 'summary') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (phase === 'stage-break' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        advanceCurrent();
        return;
      }

      if (answered && e.key === 'Enter') {
        e.preventDefault();
        advanceCurrent();
        return;
      }

      if (inInput) return;

      if (!answered && phase === 'stage1') {
        if (e.key.toLowerCase() === 't' || e.key.toLowerCase() === 'p' || e.key === 'ArrowRight') {
          e.preventDefault();
          submitStage1(true);
        } else if (e.key.toLowerCase() === 'f' || e.key === 'ArrowLeft') {
          e.preventDefault();
          submitStage1(false);
        }
        return;
      }

      if (!answered && (phase === 'stage2' || (phase === 'stage3' && stage3Questions[stage3Idx]?.kind === 'mc'))) {
        if (e.key >= '1' && e.key <= '4') {
          const idx = Number(e.key) - 1;
          e.preventDefault();
          if (phase === 'stage2') {
            if (idx < (stage2Questions[stage2Idx]?.options.length ?? 0)) submitStage2(idx);
          } else {
            if (idx < (stage3Questions[stage3Idx]?.options?.length ?? 0)) submitStage3Mc(idx);
          }
        } else if (e.key.toLowerCase() === 'h') {
          setShowHint(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    answered,
    stage2Idx,
    stage2Questions,
    stage3Idx,
    stage3Questions,
    submitStage1,
    submitStage2,
    submitStage3Mc,
    advanceCurrent,
  ]);

  const handleSaveAllMisses = () => {
    if (missedLog.length === 0 || savedToMistakes) return;
    const uniqueByFront = new Map<string, MissedRecord>();
    missedLog.forEach((m) => {
      if (!uniqueByFront.has(m.item.front)) uniqueByFront.set(m.item.front, m);
    });
    const newEntries: MistakeLogEntry[] = Array.from(uniqueByFront.values()).map((m, idx) => ({
      id: `err-sprint-${Date.now()}-${idx}`,
      subject: selectedTest?.subject || m.item.subject || 'Szkoła',
      linkedTestId: selectedTest?.id,
      prompt: m.item.front,
      mistakeNote: m.userAnswer
        ? tr(lang, `Sprint przed sprawdzianem · Moja odp.: ${m.userAnswer}`, `Exam Sprint · My answer: ${m.userAnswer}`)
        : tr(lang, 'Sprint przed sprawdzianem', 'Missed in Exam Cram Sprint'),
      correction: m.item.back,
      status: 'review',
      createdAt: new Date().toISOString(),
    }));
    onSaveMistakeLogs([...newEntries, ...mistakeLogs]);
    setSavedToMistakes(true);
  };

  // ============================================================================
  // VIEW 1: EXAM PICKER & AUTO-ASSEMBLED SPRINT BRIEFING
  // ============================================================================
  if (phase === 'select') {
    return (
      <section className="max-w-4xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Flame className="w-5 h-5 text-amber-500 shrink-0" />
              <span>{tr(lang, 'Sprint przed sprawdzianem', 'Night-Before Exam Sprint')}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              {tr(
                lang,
                '3-etapowy pakiet ratunkowy łączący Twoje fiszki, notatki z lekcji, zagadnienia i Zeszyt błędów.',
                '3-stage panic-proof cram pack combining your flashcards, lesson notes, syllabus, and Mistake Log.',
              )}
            </p>
          </div>
          {selectedTest && onOpenPackCreatorForTest && (
            <button
              type="button"
              onClick={() => onOpenPackCreatorForTest(selectedTest.id)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{tr(lang, '+ Dogeneruj 20–75 pytań', '+ Generate 20–75 Questions')}</span>
            </button>
          )}
        </div>

        {savedCheckpoint && (
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                {tr(lang, 'Zapisany Sprint w toku', 'Saved Exam Sprint in progress')} ·{' '}
                <span className="font-semibold">{savedCheckpoint.sourceLabel}</span>
              </div>
              <div className="text-xs text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                {savedCheckpoint.progressLabel}
                {savedCheckpoint.accuracyPct !== undefined ? ` · ${savedCheckpoint.accuracyPct}%` : ''}
                {` · ${formatCheckpointAge(savedCheckpoint.savedAt, lang)}`}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDiscardSprint}
                className="px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300"
              >
                {tr(lang, 'Od nowa', 'Start Fresh')}
              </button>
              <button
                type="button"
                onClick={handleResumeSprint}
                className="px-4 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Wznów', 'Resume')}</span>
              </button>
            </div>
          </div>
        )}

        {sortedTests.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 space-y-2">
            <CalendarClock className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
              {tr(lang, 'Brak zaplanowanych sprawdzianów', 'No upcoming exams found')}
            </p>
            <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
              {tr(
                lang,
                'Dodaj sprawdzian w zakładce Terminarz lub Kalendarz, a Sprint automatycznie zbierze dla niego wszystkie fiszki, notatki i błędy.',
                'Add an exam in Planner or Calendar and Exam Sprint will automatically assemble all matching decks, notes, and mistakes.',
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Exam selector list */}
            <div className="lg:col-span-5 divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              {sortedTests.map((t) => {
                const diff = daysUntil(todayYmd, t.date);
                const saved = readinessMap[t.id];
                const active = selectedTest?.id === t.id;
                const diffLabel =
                  diff === 0
                    ? tr(lang, 'Dziś', 'Today')
                    : diff === 1
                      ? tr(lang, 'Jutro', 'Tomorrow')
                      : diff > 1
                        ? tr(lang, `za ${diff} dni`, `in ${diff}d`)
                        : tr(lang, `${Math.abs(diff)} dni temu`, `${Math.abs(diff)}d ago`);

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTestId(t.id)}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? 'bg-blue-50/75 dark:bg-blue-950/35'
                        : 'bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {t.subject}: {t.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                        {t.date} · {diffLabel}
                      </div>
                    </div>
                    {saved ? (
                      <span
                        className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                          saved.percent >= 80
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : saved.percent >= 55
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {saved.percent}%
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-zinc-500 shrink-0">—</span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right: Assembled Pack Overview & Launch */}
            <div className="lg:col-span-7 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-5 space-y-5">
              {selectedTest && assembled && (
                <>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      {selectedTest.subject} · {selectedTest.date}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-zinc-50">
                      {selectedTest.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                      {tr(lang, 'Zebrano', 'Assembled')}:{' '}
                      <strong className="text-slate-900 dark:text-zinc-100">
                        {assembled.items.length}
                      </strong>{' '}
                      {tr(lang, 'pytań', 'items')} · {assembled.breakdown.fromDecks}{' '}
                      {tr(lang, 'fiszki', 'cards')} · {assembled.breakdown.fromNotes}{' '}
                      {tr(lang, 'notatki', 'notes')} · {assembled.breakdown.fromSyllabus}{' '}
                      {tr(lang, 'zagadnienia', 'syllabus')} · {assembled.breakdown.fromMistakes}{' '}
                      {tr(lang, 'błędy', 'mistakes')}
                    </p>
                  </div>

                  {/* 3-stage blueprint */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left">
                    <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                      <div className="text-[11px] font-mono font-semibold text-slate-400 dark:text-zinc-500">
                        {tr(lang, 'ETAP 1', 'STAGE 1')}
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 mt-0.5">
                        {tr(lang, 'Rozgrzewka P / F', 'T / F Warmup')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                        {tr(lang, 'Do 6 szybkich pułapek', 'Up to 6 rapid traps')}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                      <div className="text-[11px] font-mono font-semibold text-slate-400 dark:text-zinc-500">
                        {tr(lang, 'ETAP 2', 'STAGE 2')}
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 mt-0.5">
                        {tr(lang, 'Słabe punkty ABCD', 'Weak-Spot Drill')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                        {tr(lang, 'Priorytet: błędy i braki', 'Prioritizes mistakes')}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800">
                      <div className="text-[11px] font-mono font-semibold text-slate-400 dark:text-zinc-500">
                        {tr(lang, 'ETAP 3', 'STAGE 3')}
                      </div>
                      <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 mt-0.5">
                        {tr(lang, 'Finałowy Boss', 'Final Boss Check')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                        {tr(lang, 'Miks wyboru + wpisywania', 'Mixed MC + typed recall')}
                      </div>
                    </div>
                  </div>

                  {assembled.items.length < 2 ? (
                    <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-dashed border-slate-300 dark:border-zinc-700 space-y-3">
                      <p className="text-xs text-slate-600 dark:text-zinc-300">
                        {tr(
                          lang,
                          'Ten sprawdzian ma za mało powiązanych pytań (potrzebujesz min. 2). Wygeneruj 20–75 pytań z notatek lub własnego AI w 15 sekund.',
                          'This exam needs at least 2 linked questions. Generate 20–75 questions from your notes or Self-AI in 15 seconds.',
                        )}
                      </p>
                      {onOpenPackCreatorForTest && (
                        <button
                          type="button"
                          onClick={() => onOpenPackCreatorForTest(selectedTest.id)}
                          className="w-full min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {tr(
                              lang,
                              'Wygeneruj 20–75 pytań na ten sprawdzian',
                              'Generate 20–75 Questions for This Exam',
                            )}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={startSprint}
                      className="w-full min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Play className="w-4 h-4" />
                      <span>
                        {tr(lang, 'Start 3-etapowego Sprintu', 'Launch 3-Stage Exam Sprint')}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>
    );
  }

  // ============================================================================
  // VIEW 2: STAGE TRANSITION BREAK
  // ============================================================================
  if (phase === 'stage-break') {
    const prevStageNum = nextStageAfterBreak - 1;
    const prevCorrect = prevStageNum === 1 ? stage1Correct : stage2Correct;
    const prevTotal = prevStageNum === 1 ? stage1Questions.length : stage2Questions.length;

    return (
      <section className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 text-center space-y-5">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 mx-auto">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <div className="text-xs font-mono font-semibold text-slate-400 dark:text-zinc-500">
            {tr(lang, `ETAP ${prevStageNum} UKOŃCZONY`, `STAGE ${prevStageNum} COMPLETE`)}
          </div>
          <h2 className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {prevCorrect} / {prevTotal}
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {nextStageAfterBreak === 2
              ? tr(
                  lang,
                  'Etap 2: Atakujemy Twoje słabe punkty i błędy z rozgrzewki.',
                  'Stage 2: Drilling your weak spots and warmup misses.',
                )
              : tr(
                  lang,
                  'Etap 3: Finałowy Boss — miks szybkiego wyboru i wpisywania z pamięci.',
                  'Stage 3: Final Boss — mixed multiple choice and active typed recall.',
                )}
          </p>
        </div>
        <button
          type="button"
          onClick={advanceCurrent}
          className="min-h-[48px] px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
        >
          <span>
            {tr(
              lang,
              `Przejdź do Etapu ${nextStageAfterBreak}`,
              `Continue to Stage ${nextStageAfterBreak}`,
            )}
          </span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>
    );
  }

  // ============================================================================
  // VIEW 3: FINAL READINESS SUMMARY
  // ============================================================================
  if (phase === 'summary') {
    const totalAsked = stage1Questions.length + stage2Questions.length + stage3Questions.length;
    const totalRight = stage1Correct + stage2Correct + stage3Correct;
    const readiness = totalAsked > 0 ? Math.round((totalRight / totalAsked) * 100) : 0;

    return (
      <section className="max-w-3xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                {selectedTest ? `${selectedTest.subject}: ${selectedTest.title}` : ''}
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Gotowość na sprawdzian', 'Exam Readiness Score')}:{' '}
                <span
                  className={`font-mono tabular-nums ${
                    readiness >= 80
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : readiness >= 55
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {readiness}%
                </span>
              </h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={startSprint}
              className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Powtórz sprint', 'Run Sprint Again')}</span>
            </button>
            <button
              type="button"
              onClick={() => setPhase('select')}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800"
            >
              {tr(lang, 'Zmień sprawdzian', 'Switch Exam')}
            </button>
          </div>
        </div>

        {/* 3-stage score breakdown */}
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Etap 1 · P/F', 'Stage 1 · T/F')}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
              {stage1Correct}/{stage1Questions.length}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Etap 2 · Słabe pkt', 'Stage 2 · Weak Spots')}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
              {stage2Correct}/{stage2Questions.length}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Etap 3 · Boss', 'Stage 3 · Boss')}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
              {stage3Correct}/{stage3Questions.length}
            </div>
          </div>
        </div>

        {/* Missed items review */}
        {missedLog.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                {tr(lang, `Do douczenia (${missedLog.length})`, `Items to Review (${missedLog.length})`)}
              </h3>
              <button
                type="button"
                disabled={savedToMistakes}
                onClick={handleSaveAllMisses}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:border-blue-500 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>
                  {savedToMistakes
                    ? tr(lang, 'Zapisano w Zeszycie błędów', 'Saved to Mistake Log')
                    : tr(lang, 'Zapisz wszystkie do Zeszytu błędów', 'Save All to Mistake Log')}
                </span>
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              {missedLog.map((m, idx) => (
                <div key={`${m.item.id}-${idx}`} className="p-3.5 bg-slate-50/50 dark:bg-zinc-950/60 space-y-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    {m.item.front}
                  </div>
                  <div className="text-xs text-emerald-700 dark:text-emerald-400">
                    {tr(lang, 'Poprawnie:', 'Correct:')} {m.item.back}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs font-medium text-emerald-800 dark:text-emerald-300 text-center">
            {tr(
              lang,
              'Bezbłędny sprint! Masz pełny materiał w małym palcu.',
              'Flawless sprint! You have this exam locked down.',
            )}
          </div>
        )}
      </section>
    );
  }

  // ============================================================================
  // VIEW 4: ACTIVE SPRINT STAGE (1, 2, OR 3)
  // ============================================================================
  const stageNum = phase === 'stage1' ? 1 : phase === 'stage2' ? 2 : 3;
  const currentIdx = phase === 'stage1' ? stage1Idx : phase === 'stage2' ? stage2Idx : stage3Idx;
  const currentTotal =
    phase === 'stage1'
      ? stage1Questions.length
      : phase === 'stage2'
        ? stage2Questions.length
        : stage3Questions.length;
  const stageTitle =
    phase === 'stage1'
      ? tr(lang, 'Etap 1/3 · Rozgrzewka Prawda / Fałsz', 'Stage 1/3 · True / False Warmup')
      : phase === 'stage2'
        ? tr(lang, 'Etap 2/3 · Atak na słabe punkty', 'Stage 2/3 · Weak-Spot Drill')
        : tr(lang, 'Etap 3/3 · Finałowy Boss', 'Stage 3/3 · Final Boss Check');

  const activeItem: SpeedrunItem | null =
    phase === 'stage1'
      ? stage1Questions[stage1Idx]?.item ?? null
      : phase === 'stage2'
        ? stage2Questions[stage2Idx]?.item ?? null
        : stage3Questions[stage3Idx]?.item ?? null;

  return (
    <section className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Header & progress */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">{stageTitle}</div>
          <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
            {tr(lang, 'Pytanie', 'Question')} {currentIdx + 1} / {currentTotal} ·{' '}
            {selectedTest?.subject}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSavedCheckpoint(loadQuizCheckpoint<SprintCheckpointPayload>('sprint'));
            setPhase('select');
          }}
          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800"
        >
          {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
        </button>
      </div>

      {/* 3-segment stage progress bar */}
      <div className="grid grid-cols-3 gap-1.5">
        {[1, 2, 3].map((s) => {
          const pct =
            s < stageNum
              ? 100
              : s === stageNum
                ? Math.round(((currentIdx + (answered ? 1 : 0)) / Math.max(1, currentTotal)) * 100)
                : 0;
          return (
            <div key={s} className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* STAGE 1: TRUE/FALSE */}
      {phase === 'stage1' && stage1Questions[stage1Idx] && (
        <div className="space-y-4">
          <div className="p-5 sm:p-6 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-center space-y-2">
            <div className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
              {tr(lang, 'Czy to stwierdzenie jest prawdziwe?', 'Is this statement true?')}
            </div>
            <p className="text-base sm:text-lg font-semibold text-slate-900 dark:text-zinc-50 leading-relaxed">
              {stage1Questions[stage1Idx].statement}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(
              [
                [true, tr(lang, 'Prawda', 'True'), 'T / →'],
                [false, tr(lang, 'Fałsz', 'False'), 'F / ←'],
              ] as Array<[boolean, string, string]>
            ).map(([val, label, shortcut]) => {
              const q = stage1Questions[stage1Idx];
              let cls =
                'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 hover:border-blue-500';
              if (answered) {
                if (val === q.isTrue) {
                  cls =
                    'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-300';
                } else if (tfChosen === val) {
                  cls =
                    'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-300';
                } else {
                  cls = 'opacity-45 border-slate-200 dark:border-zinc-800 text-slate-500';
                }
              }
              return (
                <button
                  key={String(val)}
                  type="button"
                  disabled={answered}
                  onClick={() => submitStage1(val)}
                  className={`min-h-[54px] px-4 rounded-xl border text-sm font-bold flex items-center justify-between transition-colors ${cls}`}
                >
                  <span>{label}</span>
                  <span className="text-[11px] font-mono opacity-60">{shortcut}</span>
                </button>
              );
            })}
          </div>

          {answered && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-700 dark:text-zinc-300 flex items-start gap-2">
                {wasCorrect ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                )}
                <span>{stage1Questions[stage1Idx].correction}</span>
              </div>
              <button
                type="button"
                onClick={advanceCurrent}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 ml-auto"
              >
                <span>{tr(lang, 'Dalej', 'Next')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* STAGE 2 (MC) OR STAGE 3 (MC / TYPED) */}
      {(phase === 'stage2' || phase === 'stage3') && activeItem && (
        <div className="space-y-4">
          <div className="p-5 sm:p-6 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-zinc-500">
              <span>
                {activeItem.topic || activeItem.subject}
                {activeItem.origin === 'mistake'
                  ? ` · ${tr(lang, 'Z Zeszytu błędów', 'From Mistake Log')}`
                  : ''}
              </span>
              {activeItem.hint && !answered && (
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Podpowiedź (H)', 'Hint (H)')}</span>
                </button>
              )}
            </div>
            <p className="text-base sm:text-lg font-semibold text-slate-900 dark:text-zinc-50 leading-relaxed">
              {activeItem.front}
            </p>
            {showHint && activeItem.hint && (
              <p className="text-xs text-blue-700 dark:text-blue-300 pt-1">
                {tr(lang, 'Podpowiedź:', 'Hint:')} {activeItem.hint}
              </p>
            )}
          </div>

          {/* Multiple Choice Options */}
          {(phase === 'stage2' || stage3Questions[stage3Idx]?.kind === 'mc') && (
            <div className="grid grid-cols-1 gap-2">
              {(phase === 'stage2'
                ? stage2Questions[stage2Idx]?.options ?? []
                : stage3Questions[stage3Idx]?.options ?? []
              ).map((opt, idx) => {
                const correctIdx =
                  phase === 'stage2'
                    ? stage2Questions[stage2Idx]?.correctIndex
                    : stage3Questions[stage3Idx]?.correctIndex;
                let cls =
                  'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 hover:border-blue-500';
                if (answered) {
                  if (idx === correctIdx) {
                    cls =
                      'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-300';
                  } else if (idx === selectedOptIdx) {
                    cls =
                      'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-300';
                  } else {
                    cls = 'opacity-45 border-slate-200 dark:border-zinc-800 text-slate-500';
                  }
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={answered}
                    onClick={() => (phase === 'stage2' ? submitStage2(idx) : submitStage3Mc(idx))}
                    className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-left text-sm font-medium flex items-center gap-3 transition-colors ${cls}`}
                  >
                    <span className="font-mono text-xs font-bold opacity-60 shrink-0">
                      {idx + 1}
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Typed Recall in Stage 3 */}
          {phase === 'stage3' && stage3Questions[stage3Idx]?.kind === 'typed' && (
            <form onSubmit={submitStage3Typed} className="space-y-3">
              <div className="flex gap-2">
                <input
                  ref={typedRef}
                  type="text"
                  disabled={answered}
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder={tr(lang, 'Wpisz odpowiedź z pamięci…', 'Type answer from memory…')}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                />
                {!answered && (
                  <button
                    type="submit"
                    disabled={!typedInput.trim()}
                    className="min-h-[46px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Sprawdź', 'Check')}
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Post-answer feedback */}
          {answered && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div
                    className={`font-bold flex items-center gap-1.5 ${
                      wasCorrect
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {wasCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{tr(lang, 'Świetnie!', 'Correct!')}</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-4 h-4" />
                        <span>
                          {tr(lang, 'Poprawna odpowiedź:', 'Correct answer:')} {activeItem.back}
                        </span>
                      </>
                    )}
                  </div>
                  {activeItem.explanation && (
                    <p className="text-slate-600 dark:text-zinc-400">{activeItem.explanation}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {phase === 'stage3' &&
                    stage3Questions[stage3Idx]?.kind === 'typed' &&
                    wasCorrect === false && (
                      <button
                        type="button"
                        onClick={overrideStage3Correct}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-emerald-500"
                      >
                        {tr(lang, 'Miałem rację', 'I was right')}
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={advanceCurrent}
                    className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <span>{tr(lang, 'Dalej', 'Next')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
