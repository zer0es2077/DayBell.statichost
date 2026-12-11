import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Flame,
  Play,
  RotateCcw,
  TextCursorInput,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { AppLanguage, MistakeLogEntry } from '../types';
import { tr } from '../utils/i18n';
import {
  buildClozeQuestion,
  buildTrueFalseQuestion,
  clearQuizCheckpoint,
  evaluateSpeedrunTypedAnswer,
  formatCheckpointAge,
  loadQuizCheckpoint,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveQuizCheckpoint,
  type ClozeQuestion,
  type SavedQuizCheckpoint,
  type SpeedrunItem,
  type TrueFalseQuestion,
} from '../utils/speedrunEngines';

interface ClozeTrueFalseBlitzPanelProps {
  lang: AppLanguage;
  sourceKey?: string;
  sourceLabel: string;
  items: SpeedrunItem[];
  fallbackPool: SpeedrunItem[];
  mistakeLogs: MistakeLogEntry[];
  strictTyping?: boolean;
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
  onOpenPackCreator?: () => void;
  onStatsChange?: () => void;
}

type BlitzVariant = 'cloze' | 'tf';
type ClozeInputMode = 'bank' | 'type';

interface BlitzCheckpointPayload {
  variant: BlitzVariant;
  clozeInputMode: ClozeInputMode;
  clozeList: ClozeQuestion[];
  tfList: TrueFalseQuestion[];
  idx: number;
  score: number;
  streak: number;
  bestStreak: number;
  missedItems: SpeedrunItem[];
}

export function ClozeTrueFalseBlitzPanel({
  lang,
  sourceKey = 'default',
  sourceLabel,
  items,
  fallbackPool,
  mistakeLogs,
  strictTyping = false,
  onSaveMistakeLogs,
  onOpenPackCreator,
  onStatsChange,
}: ClozeTrueFalseBlitzPanelProps) {
  const [variant, setVariant] = useState<BlitzVariant>('tf');
  const [clozeInputMode, setClozeInputMode] = useState<ClozeInputMode>('bank');
  const [phase, setPhase] = useState<'setup' | 'playing' | 'summary'>('setup');
  const [savedCheckpoint, setSavedCheckpoint] =
    useState<SavedQuizCheckpoint<BlitzCheckpointPayload> | null>(() =>
      loadQuizCheckpoint<BlitzCheckpointPayload>('blitz'),
    );

  // Active session state
  const [clozeList, setClozeList] = useState<ClozeQuestion[]>([]);
  const [tfList, setTfList] = useState<TrueFalseQuestion[]>([]);
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [wasCorrect, setWasCorrect] = useState<boolean | null>(null);
  const [typedBlank, setTypedBlank] = useState('');
  const [selectedBankWord, setSelectedBankWord] = useState<string | null>(null);
  const [missedItems, setMissedItems] = useState<SpeedrunItem[]>([]);
  const [savedMistakes, setSavedMistakes] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAutoAdvanceTimer, [clearAutoAdvanceTimer]);

  const totalCount = variant === 'cloze' ? clozeList.length : tfList.length;
  const activeCloze = variant === 'cloze' ? clozeList[idx] ?? null : null;
  const activeTf = variant === 'tf' ? tfList[idx] ?? null : null;

  const startSession = (sourcePool: SpeedrunItem[] = items, mode: BlitzVariant = variant) => {
    if (sourcePool.length === 0) return;
    clearAutoAdvanceTimer();
    clearQuizCheckpoint('blitz');
    setSavedCheckpoint(null);
    const ordered = [...sourcePool];
    if (mode === 'cloze') {
      setClozeList(ordered.map((item) => buildClozeQuestion(item, items, fallbackPool)));
      setTfList([]);
    } else {
      setTfList(ordered.map((item) => buildTrueFalseQuestion(item, items, fallbackPool, lang)));
      setClozeList([]);
    }
    setVariant(mode);
    setIdx(0);
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setRevealed(false);
    setWasCorrect(null);
    setTypedBlank('');
    setSelectedBankWord(null);
    setMissedItems([]);
    setSavedMistakes(false);
    setPhase('playing');
  };

  const handleResumeCheckpoint = () => {
    if (!savedCheckpoint) return;
    clearAutoAdvanceTimer();
    const p = savedCheckpoint.payload;
    setVariant(p.variant);
    setClozeInputMode(p.clozeInputMode);
    setClozeList(p.clozeList);
    setTfList(p.tfList);
    setIdx(p.idx);
    setScore(p.score);
    setStreak(p.streak);
    setBestStreak(p.bestStreak);
    setMissedItems(p.missedItems);
    setRevealed(false);
    setWasCorrect(null);
    setTypedBlank('');
    setSelectedBankWord(null);
    setSavedMistakes(false);
    setPhase('playing');
  };

  const handleDiscardCheckpoint = () => {
    clearAutoAdvanceTimer();
    clearQuizCheckpoint('blitz');
    setSavedCheckpoint(null);
  };

  useEffect(() => {
    if (phase === 'playing' && totalCount > 0) {
      const nextIdx = revealed ? idx + 1 : idx;
      if (nextIdx >= totalCount) {
        clearQuizCheckpoint('blitz');
        setSavedCheckpoint(null);
        return;
      }
      const accuracyPct =
        nextIdx > 0 ? Math.round((score / nextIdx) * 100) : undefined;
      const saved = saveQuizCheckpoint<BlitzCheckpointPayload>({
        mode: 'blitz',
        sourceKey,
        sourceLabel,
        progressLabel: `${variant === 'tf' ? tr(lang, 'P/F', 'T/F') : 'Cloze'} · ${nextIdx + 1}/${totalCount}`,
        accuracyPct,
        payload: {
          variant,
          clozeInputMode,
          clozeList,
          tfList,
          idx: nextIdx,
          score,
          streak,
          bestStreak,
          missedItems,
        },
      });
      if (saved) setSavedCheckpoint(saved);
    }
  }, [
    phase,
    totalCount,
    variant,
    clozeInputMode,
    clozeList,
    tfList,
    idx,
    score,
    streak,
    bestStreak,
    missedItems,
    revealed,
    sourceKey,
    sourceLabel,
    lang,
  ]);

  const advance = useCallback(() => {
    clearAutoAdvanceTimer();
    setRevealed(false);
    setWasCorrect(null);
    setTypedBlank('');
    setSelectedBankWord(null);
    if (idx + 1 >= totalCount) {
      clearQuizCheckpoint('blitz');
      setSavedCheckpoint(null);
      recordSpeedrunSessionComplete();
      onStatsChange?.();
      setPhase('summary');
    } else {
      setIdx((i) => i + 1);
    }
  }, [idx, totalCount, onStatsChange, clearAutoAdvanceTimer]);

  const recordOutcome = useCallback(
    (item: SpeedrunItem, isRight: boolean) => {
      setRevealed(true);
      setWasCorrect(isRight);
      const nextStreak = isRight ? streak + 1 : 0;
      recordSpeedrunAnswer(isRight, nextStreak);
      onStatsChange?.();
      if (isRight) {
        setScore((s) => s + 1);
        setStreak(nextStreak);
        setBestStreak((b) => Math.max(b, nextStreak));
        clearAutoAdvanceTimer();
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          autoAdvanceTimerRef.current = null;
          advance();
        }, 480);
      } else {
        setStreak(0);
        setMissedItems((prev) =>
          prev.some((p) => p.id === item.id) ? prev : [...prev, item],
        );
      }
    },
    [advance, streak, onStatsChange, clearAutoAdvanceTimer],
  );

  const answerTf = useCallback(
    (choice: boolean) => {
      if (!activeTf || revealed) return;
      recordOutcome(activeTf.item, choice === activeTf.isTrue);
    },
    [activeTf, revealed, recordOutcome],
  );

  const answerClozeWord = useCallback(
    (word: string) => {
      if (!activeCloze || revealed) return;
      setSelectedBankWord(word);
      recordOutcome(activeCloze.item, evaluateSpeedrunTypedAnswer(word, activeCloze.answer, false));
    },
    [activeCloze, revealed, recordOutcome],
  );

  const submitTypedCloze = () => {
    if (!activeCloze || revealed || !typedBlank.trim()) return;
    recordOutcome(
      activeCloze.item,
      evaluateSpeedrunTypedAnswer(typedBlank, activeCloze.answer, strictTyping),
    );
  };

  useEffect(() => {
    if (phase === 'playing' && variant === 'cloze' && clozeInputMode === 'type' && !revealed) {
      inputRef.current?.focus();
    }
  }, [phase, variant, clozeInputMode, idx, revealed]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (revealed) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          advance();
        }
        return;
      }

      if (variant === 'tf' && activeTf && !isInput) {
        if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 't' || e.key === '1') {
          e.preventDefault();
          answerTf(true);
        } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'f' || e.key === '2') {
          e.preventDefault();
          answerTf(false);
        }
      } else if (variant === 'cloze' && clozeInputMode === 'bank' && activeCloze && !isInput) {
        if (['1', '2', '3', '4'].includes(e.key)) {
          const optIdx = Number(e.key) - 1;
          if (optIdx < activeCloze.wordBank.length) {
            e.preventDefault();
            answerClozeWord(activeCloze.wordBank[optIdx]);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, variant, clozeInputMode, activeTf, activeCloze, revealed, advance, answerTf, answerClozeWord]);

  const handleSaveMistakes = () => {
    if (missedItems.length === 0) return;
    const existing = new Set(mistakeLogs.map((m) => m.prompt.trim().toLowerCase()));
    const nowIso = new Date().toISOString();
    const fresh: MistakeLogEntry[] = missedItems
      .filter((i) => !existing.has(i.front.trim().toLowerCase()))
      .map((i, k) => ({
        id: `ml-blitz-${Date.now()}-${k}`,
        subject: i.subject,
        prompt: i.front,
        mistakeNote: i.explanation || tr(lang, 'Błąd w trybie Blitz', 'Missed in Blitz drill'),
        correction: i.back,
        status: 'review',
        createdAt: nowIso,
      }));
    if (fresh.length > 0) {
      onSaveMistakeLogs([...fresh, ...mistakeLogs]);
    }
    setSavedMistakes(true);
  };

  if (items.length < 2 && phase === 'setup' && !savedCheckpoint) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-3">
        <TextCursorInput className="w-7 h-7 text-slate-400 dark:text-zinc-500 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            {tr(lang, 'Potrzeba min. 2 pytań do trybu Luk i Prawda/Fałsz', 'Need at least 2 items for Cloze & True/False')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Wybierz zestaw albo wygeneruj pytania przez Własne AI.', 'Pick a deck or generate questions via Self-AI.')}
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

  if (phase === 'setup') {
    const richClozeCount = items.filter((i) => Boolean(i.cloze)).length;
    const richTfCount = items.filter((i) => Boolean(i.tfStatement)).length;

    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
        {savedCheckpoint && (
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                {tr(lang, 'Zapisana runda Blitz', 'Saved Blitz session')} ·{' '}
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
            {tr(lang, 'Luki (Cloze) i Prawda / Fałsz Blitz', 'Cloze Fill-in & True/False Blitz')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Wyłapuj pułapki w blitzu Prawda/Fałsz (klawisze ← / → lub T / F) albo uzupełniaj kluczowe słowa w zdaniach z lukami.',
              'Spot traps in rapid True/False blitz (keys ← / → or T / F) or complete missing key terms in Cloze sentences.',
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setVariant('tf')}
            className={`p-4 rounded-xl border text-left space-y-1 transition-colors ${
              variant === 'tf'
                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500'
                : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              {tr(lang, 'Prawda / Fałsz Blitz', 'True / False Blitz')}
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {richTfCount > 0
                ? tr(lang, `${richTfCount} pułapek AI + auto-miks`, `${richTfCount} AI traps + smart mix`)
                : tr(lang, 'Automatyczne pary prawda + pułapki', 'Auto-generated true facts & traps')}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setVariant('cloze')}
            className={`p-4 rounded-xl border text-left space-y-1 transition-colors ${
              variant === 'cloze'
                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500'
                : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              {tr(lang, 'Uzupełnianie luk (Cloze)', 'Cloze Fill-in-the-Blank')}
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {richClozeCount > 0
                ? tr(lang, `${richClozeCount} zdań AI z {{luką}} + auto`, `${richClozeCount} AI {{cloze}} + auto`)
                : tr(lang, 'Automatyczne maskowanie kluczowych pojęć', 'Auto-masked key terms & formulas')}
            </div>
          </button>
        </div>

        {variant === 'cloze' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-600 dark:text-zinc-400">
              {tr(lang, 'Sposób odpowiadania:', 'Answer style:')}
            </span>
            <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setClozeInputMode('bank')}
                className={`px-3 min-h-[34px] rounded-lg font-semibold ${
                  clozeInputMode === 'bank'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {tr(lang, 'Bank słów (1–4)', 'Word Bank (1–4)')}
              </button>
              <button
                type="button"
                onClick={() => setClozeInputMode('type')}
                className={`px-3 min-h-[34px] rounded-lg font-semibold ${
                  clozeInputMode === 'type'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {tr(lang, 'Wpisywanie', 'Type Answer')}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
          <span>{sourceLabel}</span>
          <span>{tr(lang, `${items.length} pytań`, `${items.length} items`)}</span>
        </div>

        <button
          type="button"
          onClick={() => startSession(items, variant)}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold transition-colors"
        >
          <Play className="w-4 h-4" />
          <span>
            {variant === 'tf'
              ? tr(lang, 'Start Prawda / Fałsz Blitz', 'Start True / False Blitz')
              : tr(lang, 'Start Uzupełniania Luk', 'Start Cloze Drill')}
          </span>
        </button>
      </div>
    );
  }

  if (phase === 'summary') {
    const accuracy = totalCount > 0 ? Math.round((score / totalCount) * 100) : 0;
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-4">
        <Trophy className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
        <div className="space-y-1">
          <div className="font-mono text-3xl font-extrabold tabular-nums text-slate-900 dark:text-zinc-50">
            {accuracy}%
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {tr(
              lang,
              `Poprawne: ${score}/${totalCount} · Najlepsza seria: ${bestStreak}x · Błędy: ${missedItems.length}`,
              `Correct: ${score}/${totalCount} · Best streak: ${bestStreak}x · Missed: ${missedItems.length}`,
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {missedItems.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => startSession(missedItems, variant)}
                className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-bold rounded-xl bg-amber-600 hover:bg-amber-500 text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {tr(lang, `Rewanż z błędów (${missedItems.length})`, `Rematch Missed (${missedItems.length})`)}
                </span>
              </button>
              <button
                type="button"
                disabled={savedMistakes}
                onClick={handleSaveMistakes}
                className="inline-flex items-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-200 disabled:opacity-50"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {savedMistakes
                    ? tr(lang, 'Zapisano błędy', 'Saved Mistakes')
                    : tr(lang, 'Do Zeszytu Błędów', 'Add to Mistake Log')}
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => startSession(items, variant)}
            className="inline-flex items-center gap-1.5 px-5 min-h-[42px] text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Nowa runda', 'Play Again')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
      {/* Header Progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-900 dark:text-zinc-100">
              {idx + 1}/{totalCount}
            </span>
            <span aria-hidden="true">·</span>
            <span>{tr(lang, `Wynik ${score}`, `Score ${score}`)}</span>
            {streak >= 2 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                  <Flame className="w-3.5 h-3.5" />
                  {streak}x
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              clearAutoAdvanceTimer();
              setSavedCheckpoint(loadQuizCheckpoint<BlitzCheckpointPayload>('blitz'));
              setPhase('setup');
            }}
            className="font-sans font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
          </button>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-150"
            style={{ width: `${Math.round(((idx + 1) / Math.max(1, totalCount)) * 100)}%` }}
          />
        </div>
      </div>

      {/* TRUE / FALSE VIEW */}
      {variant === 'tf' && activeTf && (
        <div className="space-y-5">
          <div className="py-3 space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {activeTf.item.subject} · {tr(lang, 'Czy to zdanie jest prawdziwe?', 'Is this statement true?')}
            </div>
            <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-50 leading-snug">
              {activeTf.statement}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={revealed}
              onClick={() => answerTf(true)}
              className={`min-h-[58px] px-4 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                revealed && activeTf.isTrue
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 hover:border-emerald-500'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{tr(lang, 'Prawda (T)', 'True (T)')}</span>
            </button>

            <button
              type="button"
              disabled={revealed}
              onClick={() => answerTf(false)}
              className={`min-h-[58px] px-4 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                revealed && !activeTf.isTrue
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 hover:border-rose-500'
              }`}
            >
              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{tr(lang, 'Fałsz (F)', 'False (F)')}</span>
            </button>
          </div>

          {revealed && (
            <div
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                wasCorrect
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-bold">
                  {wasCorrect
                    ? tr(lang, 'Dobrze!', 'Correct!')
                    : tr(
                        lang,
                        `Pułapka! Poprawna odpowiedź to: ${activeTf.isTrue ? 'PRAWDA' : 'FAŁSZ'}`,
                        `Trap! Correct answer: ${activeTf.isTrue ? 'TRUE' : 'FALSE'}`,
                      )}
                </div>
                <p className="text-slate-700 dark:text-zinc-300">{activeTf.correction}</p>
              </div>
              {!wasCorrect && (
                <button
                  type="button"
                  onClick={advance}
                  className="inline-flex items-center gap-1 px-4 min-h-[38px] rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold whitespace-nowrap shrink-0"
                >
                  <span>{tr(lang, 'Dalej', 'Next')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* CLOZE FILL-IN VIEW */}
      {variant === 'cloze' && activeCloze && (
        <div className="space-y-5">
          <div className="py-2 space-y-2">
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {activeCloze.item.subject} · {tr(lang, 'Uzupełnij brakujące słowo', 'Fill in the missing blank')}
            </div>
            <p className="text-base sm:text-lg font-semibold text-slate-900 dark:text-zinc-50 leading-relaxed">
              <span>{activeCloze.before}</span>
              <span
                className={`inline-block mx-1 px-2.5 py-0.5 rounded-lg font-mono font-bold border ${
                  revealed
                    ? wasCorrect
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-700 dark:text-rose-300'
                    : 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                }`}
              >
                {revealed ? activeCloze.answer : '________'}
              </span>
              <span>{activeCloze.after}</span>
            </p>
          </div>

          {clozeInputMode === 'bank' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeCloze.wordBank.map((word, wIdx) => {
                const isRight = evaluateSpeedrunTypedAnswer(word, activeCloze.answer, false);
                const isPicked = selectedBankWord === word;
                let cls =
                  'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-100 hover:border-blue-500';
                if (revealed) {
                  if (isRight) {
                    cls =
                      'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                  } else if (isPicked) {
                    cls =
                      'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200';
                  } else {
                    cls =
                      'bg-slate-50/50 dark:bg-zinc-950/40 border-slate-200/70 dark:border-zinc-800/70 text-slate-400 dark:text-zinc-500';
                  }
                }
                return (
                  <button
                    key={`${wIdx}-${word}`}
                    type="button"
                    disabled={revealed}
                    onClick={() => answerClozeWord(word)}
                    className={`min-h-[48px] px-4 py-2.5 text-left rounded-xl border text-sm font-medium flex items-center gap-3 transition-colors ${cls}`}
                  >
                    <span className="font-mono text-xs font-bold text-slate-400 dark:text-zinc-500">
                      {wIdx + 1}
                    </span>
                    <span>{word}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitTypedCloze();
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                disabled={revealed}
                value={typedBlank}
                onChange={(e) => setTypedBlank(e.target.value)}
                placeholder={tr(lang, 'Wpisz brakujące słowo…', 'Type missing word…')}
                className="flex-1 min-h-[46px] px-3.5 text-sm rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
              />
              {!revealed && (
                <button
                  type="submit"
                  disabled={!typedBlank.trim()}
                  className="px-5 min-h-[46px] text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white whitespace-nowrap"
                >
                  {tr(lang, 'Sprawdź', 'Check')}
                </button>
              )}
            </form>
          )}

          {revealed && !wasCorrect && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 text-slate-700 dark:text-zinc-200">
                <div>
                  <span className="text-rose-700 dark:text-rose-300 font-bold">
                    {tr(lang, 'Poprawna luka:', 'Correct blank:')}{' '}
                  </span>
                  <span className="font-bold">{activeCloze.answer}</span>
                </div>
                {activeCloze.item.explanation && (
                  <p className="text-slate-600 dark:text-zinc-300">
                    {activeCloze.item.explanation}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={advance}
                className="inline-flex items-center gap-1 px-4 min-h-[38px] rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold whitespace-nowrap shrink-0"
              >
                <span>{tr(lang, 'Dalej', 'Next')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
