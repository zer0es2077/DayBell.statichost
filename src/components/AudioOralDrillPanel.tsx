import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import {
  clearQuizCheckpoint,
  formatCheckpointAge,
  loadQuizCheckpoint,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveQuizCheckpoint,
  type SavedQuizCheckpoint,
  type SpeedrunItem,
} from '../utils/speedrunEngines';

interface AudioOralDrillPanelProps {
  lang: AppLanguage;
  sourceKey?: string;
  sourceLabel: string;
  items: SpeedrunItem[];
  onMarkItemResult?: (item: SpeedrunItem, mastered: boolean) => void;
  onOpenPackCreator?: () => void;
  onStatsChange?: () => void;
}

type OralPhase = 'setup' | 'playing' | 'summary';
type StepStage = 'speaking-q' | 'thinking' | 'speaking-a' | 'grading';

interface OralCheckpointPayload {
  queue: SpeedrunItem[];
  masteredCount: number;
  repeatCount: number;
  initialCount: number;
  pauseSeconds: 3 | 5 | 8;
  speechRate: 0.85 | 1 | 1.2 | 1.4;
  voiceLang: 'pl-PL' | 'en-US';
  autoReveal: boolean;
}

export function AudioOralDrillPanel({
  lang,
  sourceKey = 'default',
  sourceLabel,
  items,
  onMarkItemResult,
  onOpenPackCreator,
  onStatsChange,
}: AudioOralDrillPanelProps) {
  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  // Config
  const [pauseSeconds, setPauseSeconds] = useState<3 | 5 | 8>(5);
  const [speechRate, setSpeechRate] = useState<0.85 | 1 | 1.2 | 1.4>(1);
  const [voiceLang, setVoiceLang] = useState<'pl-PL' | 'en-US'>(lang === 'en' ? 'en-US' : 'pl-PL');
  const [muteTts, setMuteTts] = useState(!ttsSupported);
  const [autoReveal, setAutoReveal] = useState(true);

  // Runtime
  const [phase, setPhase] = useState<OralPhase>('setup');
  const [queue, setQueue] = useState<SpeedrunItem[]>([]);
  const [masteredCount, setMasteredCount] = useState(0);
  const [repeatCount, setRepeatCount] = useState(0);
  const [initialCount, setInitialCount] = useState(0);
  const [stepStage, setStepStage] = useState<StepStage>('speaking-q');
  const [countdown, setCountdown] = useState<number>(5);
  const [paused, setPaused] = useState(false);
  const [turnSeq, setTurnSeq] = useState(0);
  const [savedCheckpoint, setSavedCheckpoint] =
    useState<SavedQuizCheckpoint<OralCheckpointPayload> | null>(() =>
      loadQuizCheckpoint<OralCheckpointPayload>('oral'),
    );

  const timerRef = useRef<number | null>(null);
  const currentItem = queue[0] ?? null;

  const stopSpeechAndTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synth cancel errors
      }
    }
  }, [ttsSupported]);

  // Safety: cancel speech on unmount or when tab is hidden (Stealth / Boss key safety)
  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        stopSpeechAndTimers();
        setPaused(true);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      stopSpeechAndTimers();
    };
  }, [stopSpeechAndTimers]);

  const speakText = useCallback(
    (text: string, onEnd: () => void) => {
      if (!ttsSupported || muteTts) {
        onEnd();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = voiceLang;
        utter.rate = speechRate;

        const voices = window.speechSynthesis.getVoices();
        const prefix = voiceLang.slice(0, 2).toLowerCase();
        const matched =
          voices.find((v) => v.lang.toLowerCase() === voiceLang.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
        if (matched) utter.voice = matched;

        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          onEnd();
        };
        utter.onend = done;
        utter.onerror = done;
        window.speechSynthesis.speak(utter);
      } catch {
        onEnd();
      }
    },
    [ttsSupported, muteTts, voiceLang, speechRate],
  );

  const revealAnswerAndSpeak = useCallback(
    (item: SpeedrunItem) => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setStepStage('speaking-a');
      speakText(item.back, () => {
        setStepStage('grading');
      });
    },
    [speakText],
  );

  const startThinkingCountdown = useCallback(
    (item: SpeedrunItem) => {
      setStepStage('thinking');
      setCountdown(pauseSeconds);
      if (!autoReveal) return;

      let remaining = pauseSeconds;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          if (timerRef.current !== null) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setCountdown(0);
          revealAnswerAndSpeak(item);
        } else {
          setCountdown(remaining);
        }
      }, 1000);
    },
    [pauseSeconds, autoReveal, revealAnswerAndSpeak],
  );

  const playCurrentQuestion = useCallback(
    (item: SpeedrunItem) => {
      stopSpeechAndTimers();
      setStepStage('speaking-q');
      setCountdown(pauseSeconds);
      speakText(item.front, () => {
        startThinkingCountdown(item);
      });
    },
    [stopSpeechAndTimers, pauseSeconds, speakText, startThinkingCountdown],
  );

  // Trigger speech whenever currentItem or turnSeq changes while playing and unpaused
  const activeItemId = currentItem?.id ?? null;
  useEffect(() => {
    if (phase !== 'playing' || paused || !currentItem) return;
    playCurrentQuestion(currentItem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activeItemId, paused, turnSeq]);

  const startDrill = () => {
    if (items.length === 0) return;
    clearQuizCheckpoint('oral');
    setSavedCheckpoint(null);
    const ordered = [...items];
    setQueue(ordered);
    setInitialCount(ordered.length);
    setMasteredCount(0);
    setRepeatCount(0);
    setPaused(false);
    setTurnSeq((n) => n + 1);
    setPhase('playing');
  };

  const handleResumeOral = () => {
    if (!savedCheckpoint) return;
    const p = savedCheckpoint.payload;
    setPauseSeconds(p.pauseSeconds);
    setSpeechRate(p.speechRate);
    setVoiceLang(p.voiceLang);
    setAutoReveal(p.autoReveal);
    setQueue(p.queue);
    setMasteredCount(p.masteredCount);
    setRepeatCount(p.repeatCount);
    setInitialCount(p.initialCount);
    setPaused(false);
    setTurnSeq((n) => n + 1);
    setPhase('playing');
  };

  const handleDiscardOral = () => {
    clearQuizCheckpoint('oral');
    setSavedCheckpoint(null);
  };

  useEffect(() => {
    if (phase === 'playing' && queue.length > 0 && initialCount > 0) {
      const totalGrades = masteredCount + repeatCount;
      const accuracyPct =
        totalGrades > 0 ? Math.round((masteredCount / totalGrades) * 100) : undefined;
      const saved = saveQuizCheckpoint<OralCheckpointPayload>({
        mode: 'oral',
        sourceKey,
        sourceLabel,
        progressLabel: tr(
          lang,
          `Zaliczone ${masteredCount}/${initialCount}`,
          `Mastered ${masteredCount}/${initialCount}`,
        ),
        accuracyPct,
        payload: {
          queue,
          masteredCount,
          repeatCount,
          initialCount,
          pauseSeconds,
          speechRate,
          voiceLang,
          autoReveal,
        },
      });
      if (saved) setSavedCheckpoint(saved);
    }
  }, [
    phase,
    queue,
    masteredCount,
    repeatCount,
    initialCount,
    pauseSeconds,
    speechRate,
    voiceLang,
    autoReveal,
    sourceKey,
    sourceLabel,
    lang,
  ]);

  const handleGrade = useCallback(
    (knewIt: boolean) => {
      if (!currentItem) return;
      stopSpeechAndTimers();
      onMarkItemResult?.(currentItem, knewIt);
      recordSpeedrunAnswer(knewIt);
      onStatsChange?.();

      const rest = queue.slice(1);
      if (knewIt) {
        setMasteredCount((c) => c + 1);
        if (rest.length === 0) {
          setQueue([]);
          clearQuizCheckpoint('oral');
          setSavedCheckpoint(null);
          recordSpeedrunSessionComplete();
          onStatsChange?.();
          setPhase('summary');
        } else {
          setQueue(rest);
          setTurnSeq((n) => n + 1);
        }
      } else {
        setRepeatCount((c) => c + 1);
        // Re-insert 2-3 cards later so student gets immediate spacing
        const insertAt = Math.min(2, rest.length);
        const nextQueue = [...rest.slice(0, insertAt), currentItem, ...rest.slice(insertAt)];
        setQueue(nextQueue);
        setTurnSeq((n) => n + 1);
      }
    },
    [currentItem, queue, stopSpeechAndTimers, onMarkItemResult, onStatsChange],
  );

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      if (!prev) {
        stopSpeechAndTimers();
        return true;
      }
      return false;
    });
  }, [stopSpeechAndTimers]);

  // Keyboard shortcuts while active
  useEffect(() => {
    if (phase !== 'playing' || !currentItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopSpeechAndTimers();
        setPhase('setup');
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (stepStage === 'speaking-q' || stepStage === 'thinking') {
          revealAnswerAndSpeak(currentItem);
        } else {
          handleTogglePause();
        }
        return;
      }
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setPaused(false);
        playCurrentQuestion(currentItem);
        return;
      }
      if (stepStage === 'speaking-a' || stepStage === 'grading') {
        if (e.key === '1') {
          e.preventDefault();
          handleGrade(true);
        } else if (e.key === '2') {
          e.preventDefault();
          handleGrade(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    currentItem,
    stepStage,
    stopSpeechAndTimers,
    revealAnswerAndSpeak,
    handleTogglePause,
    playCurrentQuestion,
    handleGrade,
  ]);

  // ============================================================================
  // SETUP VIEW
  // ============================================================================
  if (phase === 'setup') {
    return (
      <section className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
        {savedCheckpoint && (
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                {tr(lang, 'Zapisany trening ustny', 'Saved oral drill')} ·{' '}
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
                onClick={handleDiscardOral}
                className="px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300"
              >
                {tr(lang, 'Od nowa', 'Start Fresh')}
              </button>
              <button
                type="button"
                onClick={handleResumeOral}
                className="px-4 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Wznów', 'Resume')}</span>
              </button>
            </div>
          </div>
        )}
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <Headphones className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{tr(lang, 'Trening Ustny Audio (Bez patrzenia)', 'Hands-Free Audio Oral Drill')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Lektor czyta pytanie na głos, daje Ci chwilę na odpowiedź do odpowiedzi ustnej, a potem czyta poprawny wynik.',
              'Reads each question aloud, pauses for your spoken answer, then reads the solution. Ideal for walking or oral exam prep.',
            )}
          </p>
        </div>

        {items.length === 0 ? (
          <div className="py-8 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 space-y-3">
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Wybrane źródło nie zawiera jeszcze pytań.', 'Selected source has no study items yet.')}
            </p>
            {onOpenPackCreator && (
              <button
                type="button"
                onClick={onOpenPackCreator}
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Wygeneruj lub wklej pytania', 'Generate or Import Questions')}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
              {sourceLabel} · <strong>{items.length}</strong> {tr(lang, 'pytań', 'items')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Pause duration */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Pauza na Twoją odpowiedź', 'Pause before answer')}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([3, 5, 8] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setPauseSeconds(sec)}
                      className={`min-h-[40px] rounded-xl border text-xs font-mono font-semibold transition-colors ${
                        pauseSeconds === sec
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-500'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Speech rate */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Tempo lektora', 'Voice speed')}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {([0.85, 1, 1.2, 1.4] as const).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setSpeechRate(rate)}
                      className={`min-h-[40px] rounded-xl border text-xs font-mono font-semibold transition-colors ${
                        speechRate === rate
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-500'
                      }`}
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Voice language + auto-reveal toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-1">
                {(
                  [
                    ['pl-PL', 'Lektor PL'],
                    ['en-US', 'Voice EN'],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setVoiceLang(code)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                      voiceLang === code
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoReveal}
                  onChange={(e) => setAutoReveal(e.target.checked)}
                  className="rounded border-slate-300 dark:border-zinc-700 text-blue-600 focus:ring-blue-500"
                />
                <span>{tr(lang, 'Auto-odsłanianie po pauzie', 'Auto-reveal after pause')}</span>
              </label>
            </div>

            {!ttsSupported && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {tr(
                  lang,
                  'Twoja przeglądarka nie obsługuje syntezatora mowy — tryb uruchomi się z samym timerem wizualnym.',
                  'Speech synthesis is unavailable in this browser — drill will run with the visual countdown.',
                )}
              </p>
            )}

            <button
              type="button"
              onClick={startDrill}
              className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>{tr(lang, 'Rozpocznij trening ustny', 'Start Oral Drill')}</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  // ============================================================================
  // SUMMARY VIEW
  // ============================================================================
  if (phase === 'summary') {
    return (
      <section className="max-w-xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
          <Trophy className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Trening ustny zaliczony!', 'Oral Drill Complete!')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {tr(lang, 'Opanowano', 'Mastered')}: {masteredCount} / {initialCount} ·{' '}
            {tr(lang, 'Powtórek', 'Repeats')}: {repeatCount}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={startDrill}
            className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Powtórz sesję', 'Drill Again')}</span>
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800"
          >
            {tr(lang, 'Ustawienia', 'Settings')}
          </button>
        </div>
      </section>
    );
  }

  // ============================================================================
  // ACTIVE DRILL VIEW
  // ============================================================================
  const answerVisible = stepStage === 'speaking-a' || stepStage === 'grading';
  const progressPct = Math.round((masteredCount / Math.max(1, initialCount)) * 100);

  return (
    <section className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
          {tr(lang, 'Zaliczone', 'Mastered')}:{' '}
          <strong className="text-slate-900 dark:text-zinc-100">
            {masteredCount}/{initialCount}
          </strong>{' '}
          · {tr(lang, 'W kolejce', 'Left')}: {queue.length}
        </div>
        <div className="flex items-center gap-1.5">
          {ttsSupported && (
            <button
              type="button"
              onClick={() => {
                if (!muteTts) stopSpeechAndTimers();
                setMuteTts((v) => !v);
              }}
              aria-label={muteTts ? tr(lang, 'Włącz głos', 'Unmute voice') : tr(lang, 'Wycisz głos', 'Mute voice')}
              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:border-blue-500"
            >
              {muteTts ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={handleTogglePause}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:border-blue-500"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{paused ? tr(lang, 'Wznów', 'Resume') : tr(lang, 'Pauza', 'Pause')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopSpeechAndTimers();
              setSavedCheckpoint(loadQuizCheckpoint<OralCheckpointPayload>('oral'));
              setPhase('setup');
            }}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800"
          >
            {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
        <div
          className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Spoken Question + Answer Card */}
      {currentItem && (
        <div className="p-6 sm:p-8 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-center space-y-4">
          <div className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
            {paused
              ? tr(lang, 'WSTRZYMANO', 'PAUSED')
              : stepStage === 'speaking-q'
                ? tr(lang, 'Czytam pytanie…', 'Speaking question…')
                : stepStage === 'thinking'
                  ? autoReveal
                    ? tr(lang, `Odpowiedz na głos · ${countdown}s`, `Say your answer · ${countdown}s`)
                    : tr(lang, 'Odpowiedz na głos, potem odkryj', 'Say your answer, then reveal')
                  : stepStage === 'speaking-a'
                    ? tr(lang, 'Czytam odpowiedź…', 'Speaking answer…')
                    : tr(lang, 'Oceń swoją odpowiedź', 'Grade your spoken answer')}
          </div>

          <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-50 leading-relaxed">
            {currentItem.front}
          </p>

          {answerVisible && (
            <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                {tr(lang, 'Poprawna odpowiedź', 'Correct Answer')}
              </div>
              <p className="text-base sm:text-lg font-semibold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                {currentItem.back}
              </p>
              {currentItem.explanation && (
                <p className="text-xs text-slate-500 dark:text-zinc-400 pt-1">
                  {currentItem.explanation}
                </p>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPaused(false);
                playCurrentQuestion(currentItem);
              }}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-500 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Powtórz pytanie (R)', 'Replay (R)')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Thumb-friendly action bar */}
      {!answerVisible ? (
        <button
          type="button"
          onClick={() => currentItem && revealAnswerAndSpeak(currentItem)}
          className="w-full min-h-[54px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Eye className="w-4 h-4" />
          <span>{tr(lang, 'Pokaż odpowiedź teraz (Spacja)', 'Reveal Answer Now (Space)')}</span>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleGrade(false)}
            className="min-h-[54px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{tr(lang, 'Powtórz później (2)', 'Repeat Later (2)')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleGrade(true)}
            className="min-h-[54px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{tr(lang, 'Umiałem! (1)', 'Knew It! (1)')}</span>
          </button>
        </div>
      )}
    </section>
  );
}
