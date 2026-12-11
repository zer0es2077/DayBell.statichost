import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Brain,
  CheckCircle2,
  Lightbulb,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import type { AppLanguage, MistakeLogEntry } from '../types';
import { tr } from '../utils/i18n';
import {
  buildSmartMcOptions,
  clearQuizCheckpoint,
  evaluateSpeedrunTypedAnswer,
  formatCheckpointAge,
  loadQuizCheckpoint,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveQuizCheckpoint,
  type SavedQuizCheckpoint,
  type SpeedrunItem,
} from '../utils/speedrunEngines';

interface AdaptiveLearnPanelProps {
  lang: AppLanguage;
  sourceKey?: string;
  sourceLabel: string;
  items: SpeedrunItem[];
  fallbackPool: SpeedrunItem[];
  mistakeLogs: MistakeLogEntry[];
  strictTyping?: boolean;
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
  onMarkItemResult?: (item: SpeedrunItem, mastered: boolean) => void;
  onOpenPackCreator?: () => void;
  onStatsChange?: () => void;
}

type LearnStage = 'mc' | 'recall';

interface QueueEntry {
  item: SpeedrunItem;
  stage: LearnStage;
  missedOnce: boolean;
}

interface AdaptiveCheckpointPayload {
  chunkSize: 6 | 10 | 20;
  phase: 'active' | 'round-clear';
  allSessionItems: SpeedrunItem[];
  chunkStartIdx: number;
  queue: QueueEntry[];
  masteredIds: string[];
  missedIds: string[];
  streak: number;
  bestStreak: number;
  answeredCount: number;
  correctCount: number;
}

export function AdaptiveLearnPanel({
  lang,
  sourceKey = 'default',
  sourceLabel,
  items,
  fallbackPool,
  mistakeLogs,
  strictTyping = false,
  onSaveMistakeLogs,
  onMarkItemResult,
  onOpenPackCreator,
  onStatsChange,
}: AdaptiveLearnPanelProps) {
  const [chunkSize, setChunkSize] = useState<6 | 10 | 20>(6);
  const [phase, setPhase] = useState<'setup' | 'active' | 'round-clear' | 'done'>('setup');
  const [allSessionItems, setAllSessionItems] = useState<SpeedrunItem[]>([]);
  const [chunkStartIdx, setChunkStartIdx] = useState(0);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(new Set());
  const [missedIds, setMissedIds] = useState<Set<string>>(new Set());
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [savedCheckpoint, setSavedCheckpoint] =
    useState<SavedQuizCheckpoint<AdaptiveCheckpointPayload> | null>(() =>
      loadQuizCheckpoint<AdaptiveCheckpointPayload>('adaptive'),
    );

  // Active card UI state
  const [selectedMcIdx, setSelectedMcIdx] = useState<number | null>(null);
  const [typedValue, setTypedValue] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [wasCorrect, setWasCorrect] = useState<boolean | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [savedMistakes, setSavedMistakes] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const itemsRef = useRef(items);
  const fallbackPoolRef = useRef(fallbackPool);
  itemsRef.current = items;
  fallbackPoolRef.current = fallbackPool;

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAutoAdvanceTimer, [clearAutoAdvanceTimer]);

  const currentEntry = queue[0] ?? null;

  const mcPack = useMemo(() => {
    if (!currentEntry || currentEntry.stage !== 'mc') return null;
    return buildSmartMcOptions(currentEntry.item, itemsRef.current, fallbackPoolRef.current);
  }, [currentEntry]);

  const startChunk = useCallback((pool: SpeedrunItem[], startAt: number, size: number) => {
    const slice = pool.slice(startAt, startAt + size);
    if (slice.length === 0) {
      setPhase('done');
      return;
    }
    setChunkStartIdx(startAt);
    setQueue(
      slice.map((item) => ({
        item,
        stage: item.masteryLevel === 'learning' ? 'recall' : 'mc',
        missedOnce: false,
      })),
    );
    setSelectedMcIdx(null);
    setTypedValue('');
    setRevealed(false);
    setWasCorrect(null);
    setShowHint(false);
    setPhase('active');
  }, []);

  const handleStart = () => {
    if (items.length === 0) return;
    clearAutoAdvanceTimer();
    clearQuizCheckpoint('adaptive');
    setSavedCheckpoint(null);
    const ordered = [...items];
    setAllSessionItems(ordered);
    setMasteredIds(new Set());
    setMissedIds(new Set());
    setAnsweredCount(0);
    setCorrectCount(0);
    setStreak(0);
    setBestStreak(0);
    setSavedMistakes(false);
    startChunk(ordered, 0, chunkSize);
  };

  const handleResumeCheckpoint = () => {
    if (!savedCheckpoint) return;
    clearAutoAdvanceTimer();
    const p = savedCheckpoint.payload;
    setChunkSize(p.chunkSize);
    setAllSessionItems(p.allSessionItems);
    setChunkStartIdx(p.chunkStartIdx);
    setQueue(p.queue);
    setMasteredIds(new Set(p.masteredIds));
    setMissedIds(new Set(p.missedIds));
    setStreak(p.streak);
    setBestStreak(p.bestStreak);
    setAnsweredCount(p.answeredCount);
    setCorrectCount(p.correctCount);
    setSavedMistakes(false);
    resetCardUi();
    setPhase(p.phase);
  };

  const handleDiscardCheckpoint = () => {
    clearAutoAdvanceTimer();
    clearQuizCheckpoint('adaptive');
    setSavedCheckpoint(null);
  };

  // Auto-save active session checkpoint on every state change
  useEffect(() => {
    if ((phase === 'active' || phase === 'round-clear') && allSessionItems.length > 0) {
      const accuracyPct =
        answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : undefined;
      const saved = saveQuizCheckpoint<AdaptiveCheckpointPayload>({
        mode: 'adaptive',
        sourceKey,
        sourceLabel,
        progressLabel: tr(
          lang,
          `Opanowano ${masteredIds.size}/${allSessionItems.length}`,
          `Mastered ${masteredIds.size}/${allSessionItems.length}`,
        ),
        accuracyPct,
        payload: {
          chunkSize,
          phase,
          allSessionItems,
          chunkStartIdx,
          queue,
          masteredIds: Array.from(masteredIds),
          missedIds: Array.from(missedIds),
          streak,
          bestStreak,
          answeredCount,
          correctCount,
        },
      });
      if (saved) setSavedCheckpoint(saved);
    }
  }, [
    phase,
    allSessionItems,
    chunkSize,
    chunkStartIdx,
    queue,
    masteredIds,
    missedIds,
    streak,
    bestStreak,
    answeredCount,
    correctCount,
    sourceKey,
    sourceLabel,
    lang,
  ]);

  const resetCardUi = () => {
    setSelectedMcIdx(null);
    setTypedValue('');
    setRevealed(false);
    setWasCorrect(null);
    setShowHint(false);
  };

  const advanceQueue = useCallback(
    (isRight: boolean) => {
      clearAutoAdvanceTimer();
      if (!currentEntry) return;
      const rest = queue.slice(1);
      const nextQueue: QueueEntry[] = [...rest];

      const nextStreak = isRight ? streak + 1 : 0;
      setAnsweredCount((c) => c + 1);
      if (isRight) setCorrectCount((c) => c + 1);
      recordSpeedrunAnswer(isRight, nextStreak);
      onStatsChange?.();

      if (isRight) {
        setStreak(nextStreak);
        setBestStreak((prev) => Math.max(prev, nextStreak));

        if (currentEntry.stage === 'mc') {
          // Promote to active recall and place 2-3 slots ahead in round
          const insertPos = Math.min(nextQueue.length, 2);
          nextQueue.splice(insertPos, 0, {
            item: currentEntry.item,
            stage: 'recall',
            missedOnce: currentEntry.missedOnce,
          });
        } else {
          // Mastered!
          setMasteredIds((prev) => {
            const next = new Set(prev);
            next.add(currentEntry.item.id);
            return next;
          });
          onMarkItemResult?.(currentEntry.item, true);
        }
      } else {
        setStreak(0);
        setMissedIds((prev) => {
          const next = new Set(prev);
          next.add(currentEntry.item.id);
          return next;
        });
        onMarkItemResult?.(currentEntry.item, false);
        // Re-insert into current round at Stage 1 (MC) so student re-learns it quickly
        const insertPos = Math.min(nextQueue.length, 2);
        nextQueue.splice(insertPos, 0, {
          item: currentEntry.item,
          stage: 'mc',
          missedOnce: true,
        });
      }

      resetCardUi();
      if (nextQueue.length === 0) {
        const nextStart = chunkStartIdx + chunkSize;
        if (nextStart >= allSessionItems.length) {
          setQueue([]);
          clearQuizCheckpoint('adaptive');
          setSavedCheckpoint(null);
          recordSpeedrunSessionComplete();
          onStatsChange?.();
          setPhase('done');
        } else {
          setQueue([]);
          setPhase('round-clear');
        }
      } else {
        setQueue(nextQueue);
      }
    },
    [
      currentEntry,
      queue,
      streak,
      chunkStartIdx,
      chunkSize,
      allSessionItems.length,
      onMarkItemResult,
      onStatsChange,
      clearAutoAdvanceTimer,
    ],
  );

  const handleSelectMc = useCallback(
    (idx: number) => {
      if (!currentEntry || !mcPack || revealed) return;
      const correct = idx === mcPack.correctIndex;
      setSelectedMcIdx(idx);
      setRevealed(true);
      setWasCorrect(correct);
      if (correct) {
        clearAutoAdvanceTimer();
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          autoAdvanceTimerRef.current = null;
          advanceQueue(true);
        }, 420);
      }
    },
    [currentEntry, mcPack, revealed, advanceQueue, clearAutoAdvanceTimer],
  );

  const handleSubmitTyped = useCallback(() => {
    if (!currentEntry || revealed) return;
    const correct = evaluateSpeedrunTypedAnswer(typedValue, currentEntry.item.back, strictTyping);
    setRevealed(true);
    setWasCorrect(correct);
    if (correct) {
      clearAutoAdvanceTimer();
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        autoAdvanceTimerRef.current = null;
        advanceQueue(true);
      }, 520);
    }
  }, [currentEntry, revealed, typedValue, strictTyping, advanceQueue, clearAutoAdvanceTimer]);

  const handleOverrideCorrect = useCallback(() => {
    if (!revealed || wasCorrect) return;
    advanceQueue(true);
  }, [revealed, wasCorrect, advanceQueue]);

  // Autofocus input in recall stage
  useEffect(() => {
    if (phase === 'active' && currentEntry?.stage === 'recall' && !revealed) {
      inputRef.current?.focus();
    }
  }, [phase, currentEntry?.item.id, currentEntry?.stage, revealed]);

  // Keyboard shortcuts: 1-4 for MC, H for hint, Enter to continue, O to override
  useEffect(() => {
    if (phase !== 'active' || !currentEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (revealed) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          advanceQueue(Boolean(wasCorrect));
        } else if (!isInput && e.key.toLowerCase() === 'o' && !wasCorrect) {
          e.preventDefault();
          handleOverrideCorrect();
        }
        return;
      }

      if (currentEntry.stage === 'mc' && mcPack) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < mcPack.options.length) {
            e.preventDefault();
            handleSelectMc(idx);
          }
        } else if (e.key.toLowerCase() === 'h' && currentEntry.item.hint) {
          e.preventDefault();
          setShowHint(true);
        }
      } else if (currentEntry.stage === 'recall' && !isInput) {
        if (e.key.toLowerCase() === 'h' && currentEntry.item.hint) {
          e.preventDefault();
          setShowHint(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    currentEntry,
    mcPack,
    revealed,
    wasCorrect,
    advanceQueue,
    handleSelectMc,
    handleOverrideCorrect,
  ]);

  const handleSaveMissedToLog = () => {
    const missedItems = allSessionItems.filter((i) => missedIds.has(i.id));
    if (missedItems.length === 0) return;
    const existingPrompts = new Set(
      mistakeLogs.map((m) => m.prompt.trim().toLowerCase()),
    );
    const nowIso = new Date().toISOString();
    const additions: MistakeLogEntry[] = missedItems
      .filter((i) => !existingPrompts.has(i.front.trim().toLowerCase()))
      .map((i, idx) => ({
        id: `ml-adapt-${Date.now()}-${idx}`,
        subject: i.subject,
        prompt: i.front,
        mistakeNote: i.explanation || tr(lang, 'Powtórz w adaptacyjnym speedrunie', 'Missed in Adaptive Learn'),
        correction: i.back,
        status: 'review',
        createdAt: nowIso,
      }));
    if (additions.length > 0) {
      onSaveMistakeLogs([...additions, ...mistakeLogs]);
    }
    setSavedMistakes(true);
  };

  if (items.length < 2 && phase === 'setup' && !savedCheckpoint) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-3">
        <Brain className="w-7 h-7 text-slate-400 dark:text-zinc-500 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            {tr(lang, 'Potrzeba min. 2 pytań do trybu Adaptacyjnego', 'Need at least 2 items for Adaptive Learn')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Wybierz inny zestaw powyżej albo wygeneruj 20–75 pytań przez Własne AI lub wklej listę z Quizleta.',
              'Pick another material source above, generate 20–75 questions via Self-AI, or paste a Quizlet list.',
            )}
          </p>
        </div>
        {onOpenPackCreator && (
          <button
            type="button"
            onClick={onOpenPackCreator}
            className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-500 text-white"
          >
            {tr(lang, 'Generuj / importuj pytania', 'Generate / Import Pack')}
          </button>
        )}
      </div>
    );
  }

  const totalItems = allSessionItems.length || items.length;
  const masteredPct = totalItems > 0 ? Math.round((masteredIds.size / totalItems) * 100) : 0;

  if (phase === 'setup') {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
        {savedCheckpoint && (
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                {tr(lang, 'Zapisana sesja w toku', 'Saved session in progress')} ·{' '}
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
                onClick={handleDiscardCheckpoint}
                className="px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300"
              >
                {tr(lang, 'Od nowa', 'Start Fresh')}
              </button>
              <button
                type="button"
                onClick={handleResumeCheckpoint}
                className="px-4 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Wznów', 'Resume')}</span>
              </button>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Adaptacyjny Speedrun Mistrzostwa', 'Adaptive Mastery Loop')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
            {tr(
              lang,
              'Uczysz się porcjami: najpierw szybki wybór (1–4), potem aktywne wpisanie odpowiedzi. Błędy wracają od razu, aż opanujesz 100% materiału.',
              'Learn in focused chunks: fast multiple-choice recognition first, then active typed recall. Misses cycle right back until every item reaches mastery.',
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
              {tr(lang, 'Rozmiar rundy (pojęć naraz)', 'Items per mastery round')}
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
              {([6, 10, 20] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setChunkSize(n)}
                  className={`min-h-[38px] rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                    chunkSize === n
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-zinc-400 sm:text-right font-mono tabular-nums">
            <span>{sourceLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>{tr(lang, `${items.length} pojęć`, `${items.length} items`)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={items.length < 2}
          onClick={handleStart}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-bold transition-colors"
        >
          <Play className="w-4 h-4" />
          <span>{tr(lang, 'Rozpocznij Adaptacyjny Speedrun', 'Start Adaptive Learn')}</span>
        </button>
      </div>
    );
  }

  if (phase === 'round-clear') {
    const remaining = Math.max(0, allSessionItems.length - (chunkStartIdx + chunkSize));
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-4">
        <CheckCircle2 className="w-9 h-9 text-emerald-600 dark:text-emerald-400 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Runda zaliczona!', 'Round Mastered!')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {tr(
              lang,
              `Opanowano ${masteredIds.size}/${allSessionItems.length} (${masteredPct}%) · Pozostało ${remaining} pojęć`,
              `Mastered ${masteredIds.size}/${allSessionItems.length} (${masteredPct}%) · ${remaining} items left`,
            )}
          </p>
        </div>
        <div className="h-2 w-full max-w-md mx-auto rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-200"
            style={{ width: `${masteredPct}%` }}
          />
        </div>
        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              setSavedCheckpoint(loadQuizCheckpoint<AdaptiveCheckpointPayload>('adaptive'));
              setPhase('setup');
            }}
            className="px-4 min-h-[42px] text-xs font-semibold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 rounded-xl"
          >
            {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
          </button>
          <button
            type="button"
            onClick={() => startChunk(allSessionItems, chunkStartIdx + chunkSize, chunkSize)}
            className="inline-flex items-center gap-1.5 px-5 min-h-[42px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
          >
            <span>{tr(lang, 'Następna porcja', 'Next Chunk')}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'done') {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-4">
        <Trophy className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Cały materiał opanowany!', '100% Material Mastered!')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {tr(
              lang,
              `${masteredIds.size} pojęć zaliczonych · Najlepsza seria: ${bestStreak} · Po drodze poprawiono: ${missedIds.size}`,
              `${masteredIds.size} items mastered · Best streak: ${bestStreak} · Recovered misses: ${missedIds.size}`,
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {missedIds.size > 0 && (
            <button
              type="button"
              disabled={savedMistakes}
              onClick={handleSaveMissedToLog}
              className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-200 disabled:opacity-50"
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>
                {savedMistakes
                  ? tr(lang, 'Zapisano w Zeszycie Błędów', 'Saved to Mistake Log')
                  : tr(
                      lang,
                      `Zapisz ${missedIds.size} trudnych do Zeszytu Błędów`,
                      `Save ${missedIds.size} tricky items to Mistake Log`,
                    )}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={handleStart}
            className="inline-flex items-center gap-1.5 px-5 min-h-[42px] text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Powtórz od nowa', 'Run Again')}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentEntry) return null;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
      {/* Top Progress Strip (unboxed tabular metadata) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="font-semibold text-slate-900 dark:text-zinc-100">
              {currentEntry.stage === 'mc'
                ? tr(lang, 'Etap 1/2 · Wybór', 'Stage 1/2 · Recognition')
                : tr(lang, 'Etap 2/2 · Wpisz odpowiedź', 'Stage 2/2 · Active Recall')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {tr(lang, `Opanowano ${masteredIds.size}/${totalItems}`, `Mastered ${masteredIds.size}/${totalItems}`)}
            </span>
            {streak >= 2 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {tr(lang, `Seria ${streak}x`, `${streak}x streak`)}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              clearAutoAdvanceTimer();
              setSavedCheckpoint(loadQuizCheckpoint<AdaptiveCheckpointPayload>('adaptive'));
              setPhase('setup');
            }}
            className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
          </button>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
            style={{ width: `${Math.max(4, masteredPct)}%` }}
          />
        </div>
      </div>

      {/* Prompt Card */}
      <div className="py-2 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
          <span>
            {currentEntry.item.subject}
            {currentEntry.item.topic ? ` · ${currentEntry.item.topic}` : ''}
            {currentEntry.missedOnce
              ? ` · ${tr(lang, 'Powtórka błędu', 'Retry missed')}`
              : ''}
          </span>
          {currentEntry.item.hint && !showHint && !revealed && (
            <button
              type="button"
              onClick={() => setShowHint(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Podpowiedź (H)', 'Hint (H)')}</span>
            </button>
          )}
        </div>

        <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-50 leading-snug">
          {currentEntry.item.front}
        </h3>

        {showHint && currentEntry.item.hint && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-3 py-2">
            {tr(lang, 'Podpowiedź:', 'Hint:')} {currentEntry.item.hint}
          </p>
        )}
      </div>

      {/* Stage 1: Multiple Choice */}
      {currentEntry.stage === 'mc' && mcPack && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {mcPack.options.map((opt, idx) => {
            const isSelected = selectedMcIdx === idx;
            const isCorrectOpt = idx === mcPack.correctIndex;
            let stateClasses =
              'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-100 hover:border-blue-500';
            if (revealed) {
              if (isCorrectOpt) {
                stateClasses =
                  'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
              } else if (isSelected) {
                stateClasses =
                  'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200';
              } else {
                stateClasses =
                  'bg-slate-50/60 dark:bg-zinc-950/50 border-slate-200/70 dark:border-zinc-800/70 text-slate-400 dark:text-zinc-500';
              }
            }

            return (
              <button
                key={`${idx}-${opt}`}
                type="button"
                disabled={revealed}
                onClick={() => handleSelectMc(idx)}
                className={`min-h-[52px] px-4 py-3 text-left rounded-xl border text-sm font-medium transition-colors flex items-start gap-3 ${stateClasses}`}
              >
                <span className="font-mono text-xs font-bold tabular-nums text-slate-400 dark:text-zinc-500 mt-0.5 shrink-0">
                  {idx + 1}
                </span>
                <span className="leading-snug">{opt}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Stage 2: Active Typed Recall */}
      {currentEntry.stage === 'recall' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmitTyped();
          }}
          className="space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              ref={inputRef}
              type="text"
              disabled={revealed}
              value={typedValue}
              onChange={(e) => setTypedValue(e.target.value)}
              placeholder={tr(lang, 'Wpisz dokładną odpowiedź…', 'Type your answer…')}
              className="flex-1 min-h-[46px] px-3.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500 disabled:opacity-60"
            />
            {!revealed && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={!typedValue.trim()}
                  className="px-5 min-h-[46px] text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white whitespace-nowrap"
                >
                  {tr(lang, 'Sprawdź', 'Check')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(true);
                    setWasCorrect(false);
                  }}
                  className="px-3.5 min-h-[46px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  {tr(lang, 'Nie wiem', 'Skip')}
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Reveal Feedback & Explanation */}
      {revealed && (
        <div
          className={`p-4 rounded-xl border space-y-2.5 ${
            wasCorrect
              ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60'
              : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div
              className={`text-xs font-bold flex items-center gap-1.5 ${
                wasCorrect
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              {wasCorrect ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>
                {wasCorrect
                  ? currentEntry.stage === 'recall'
                    ? tr(lang, 'Świetnie — opanowane!', 'Nailed it — mastered!')
                    : tr(lang, 'Dobrze — przechodzi do etapu wpisywania', 'Correct — moving to active recall')
                  : tr(lang, 'Błąd — wróci za chwilę w tej rundzie', 'Missed — queued for quick retry')}
              </span>
            </div>
          </div>

          {!wasCorrect && (
            <div className="space-y-1 text-xs">
              <div className="text-slate-700 dark:text-zinc-200">
                <span className="text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Poprawna odpowiedź:', 'Correct answer:')}{' '}
                </span>
                <span className="font-bold">{currentEntry.item.back}</span>
              </div>
              {currentEntry.item.explanation && (
                <p className="text-slate-600 dark:text-zinc-300 leading-relaxed">
                  {currentEntry.item.explanation}
                </p>
              )}
            </div>
          )}

          {!wasCorrect && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {currentEntry.stage === 'recall' && typedValue.trim() && (
                <button
                  type="button"
                  onClick={handleOverrideCorrect}
                  className="px-3 min-h-[38px] text-xs font-semibold rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200"
                >
                  {tr(lang, 'Uznaj odpowiedź (O)', 'Override: I was right (O)')}
                </button>
              )}
              <button
                type="button"
                onClick={() => advanceQueue(false)}
                className="inline-flex items-center gap-1.5 px-4 min-h-[38px] text-xs font-bold rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
              >
                <span>{tr(lang, 'Dalej (Enter)', 'Continue (Enter)')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
