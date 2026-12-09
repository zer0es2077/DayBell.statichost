import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Flame,
  Play,
  RotateCcw,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import type {
  AppLanguage,
  FlashcardDeck,
  MistakeLogEntry,
  SchoolTest,
  SubjectNote,
} from '../types';
import { tr } from '../utils/i18n';
import { extractFlashcardsFromNoteContent } from '../utils/oralRadarEngine';
import { getDueCardsForDeck } from '../utils/studyEngines';

interface LightningCramPanelProps {
  lang: AppLanguage;
  todayYmd: string;
  decks: FlashcardDeck[];
  tests: SchoolTest[];
  notes: SubjectNote[];
  mistakeLogs: MistakeLogEntry[];
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
}

interface CramPair {
  id: string;
  subject: string;
  front: string;
  back: string;
}

interface CramQuestion {
  pair: CramPair;
  options: string[];
  correctIndex: number;
}

interface BestRecord {
  score: number;
  accuracy: number;
  bestStreak: number;
}

const CRAM_BEST_STORAGE_KEY = 'daybell_cram_best_v1';

function loadBestRecords(): Record<string, BestRecord> {
  try {
    const raw = localStorage.getItem(CRAM_BEST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, BestRecord>) : {};
  } catch {
    return {};
  }
}

function saveBestRecords(map: Record<string, BestRecord>): void {
  try {
    localStorage.setItem(CRAM_BEST_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildQuestionPool(pairs: CramPair[], allPool: CramPair[]): CramQuestion[] {
  if (pairs.length < 2) return [];
  const distractorSource = allPool.length >= 4 ? allPool : pairs;
  const shuffled = shuffleArray(pairs);
  return shuffled.map((pair) => {
    const wrongAnswers = shuffleArray(
      Array.from(
        new Set(
          distractorSource
            .map((p) => p.back)
            .filter((b) => b.trim().toLowerCase() !== pair.back.trim().toLowerCase()),
        ),
      ),
    ).slice(0, 3);
    const options = shuffleArray([pair.back, ...wrongAnswers]);
    return {
      pair,
      options,
      correctIndex: options.indexOf(pair.back),
    };
  });
}

type CramSourceId = `deck:${string}` | 'all-due' | 'notes-terms';
type CramDuration = 60 | 90 | 0; // 0 = untimed

export function LightningCramPanel({
  lang,
  todayYmd,
  decks,
  notes,
  mistakeLogs,
  onSaveMistakeLogs,
}: LightningCramPanelProps) {
  const [sourceId, setSourceId] = useState<CramSourceId>(() =>
    decks[0] ? `deck:${decks[0].id}` : 'notes-terms',
  );
  const [durationSec, setDurationSec] = useState<CramDuration>(60);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'summary'>('setup');
  const [isRematch, setIsRematch] = useState(false);

  const [questions, setQuestions] = useState<CramQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number>(60);
  const [score, setScore] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [weakPairs, setWeakPairs] = useState<CramPair[]>([]);
  const [bestRecords, setBestRecords] = useState<Record<string, BestRecord>>(() => loadBestRecords());
  const [savedWeakToMistakes, setSavedWeakToMistakes] = useState(false);
  const [isNewBest, setIsNewBest] = useState(false);

  const advanceTimerRef = useRef<number | null>(null);

  const allDeckPairs = useMemo<CramPair[]>(() => {
    const out: CramPair[] = [];
    for (const d of decks) {
      for (const c of d.cards) {
        out.push({ id: c.id, subject: d.subject, front: c.front, back: c.back });
      }
    }
    return out;
  }, [decks]);

  const duePairs = useMemo<CramPair[]>(() => {
    const out: CramPair[] = [];
    for (const d of decks) {
      for (const c of getDueCardsForDeck(d, todayYmd)) {
        out.push({ id: c.id, subject: d.subject, front: c.front, back: c.back });
      }
    }
    return out;
  }, [decks, todayYmd]);

  const noteExtractedPairs = useMemo<CramPair[]>(() => {
    const out: CramPair[] = [];
    for (const n of notes) {
      const pairs = extractFlashcardsFromNoteContent(n.content);
      pairs.forEach((p, idx) => {
        out.push({
          id: `np-${n.id}-${idx}`,
          subject: n.subject,
          front: p.front,
          back: p.back,
        });
      });
    }
    return out;
  }, [notes]);

  const activeSourcePairs = useMemo<CramPair[]>(() => {
    if (sourceId === 'all-due') return duePairs;
    if (sourceId === 'notes-terms') return noteExtractedPairs;
    if (sourceId.startsWith('deck:')) {
      const id = sourceId.slice(5);
      const deck = decks.find((d) => d.id === id) ?? decks[0];
      if (!deck) return [];
      return deck.cards.map((c) => ({
        id: c.id,
        subject: deck.subject,
        front: c.front,
        back: c.back,
      }));
    }
    return [];
  }, [sourceId, duePairs, noteExtractedPairs, decks]);

  const combinedDistractorPool = useMemo(
    () => [...allDeckPairs, ...noteExtractedPairs],
    [allDeckPairs, noteExtractedPairs],
  );

  const finishRound = useCallback(
    (finalScore: number, finalCorrect: number, finalAnswered: number, finalBestStreak: number) => {
      if (advanceTimerRef.current) {
        window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
      setPhase('summary');
      const accuracy = finalAnswered > 0 ? Math.round((finalCorrect / finalAnswered) * 100) : 0;
      const key = `${sourceId}:${durationSec}`;
      const prev = bestRecords[key];
      if (finalScore > 0 && (!prev || finalScore > prev.score)) {
        const nextMap = {
          ...bestRecords,
          [key]: { score: finalScore, accuracy, bestStreak: finalBestStreak },
        };
        setBestRecords(nextMap);
        saveBestRecords(nextMap);
        setIsNewBest(true);
      } else {
        setIsNewBest(false);
      }
    },
    [bestRecords, durationSec, sourceId],
  );

  const startRound = (customPairs?: CramPair[], rematchMode = false) => {
    const targetPairs = customPairs ?? activeSourcePairs;
    const pool = buildQuestionPool(targetPairs, combinedDistractorPool);
    if (pool.length === 0) return;

    if (advanceTimerRef.current) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }

    setQuestions(pool);
    setQIndex(0);
    setIsRematch(rematchMode);
    setTimeLeft(rematchMode ? 0 : durationSec);
    setScore(0);
    setAnsweredCount(0);
    setCorrectCount(0);
    setStreak(0);
    setBestStreak(0);
    setSelectedIdx(null);
    setWeakPairs([]);
    setSavedWeakToMistakes(false);
    setIsNewBest(false);
    setPhase('playing');
  };

  // Countdown tick for timed modes
  useEffect(() => {
    if (phase !== 'playing' || isRematch || durationSec === 0) return;
    if (timeLeft <= 0) {
      finishRound(score, correctCount, answeredCount, bestStreak);
      return;
    }
    const id = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, isRematch, durationSec, timeLeft, finishRound, score, correctCount, answeredCount, bestStreak]);

  // Trigger finish when timer hits 0
  useEffect(() => {
    if (phase === 'playing' && !isRematch && durationSec > 0 && timeLeft === 0) {
      finishRound(score, correctCount, answeredCount, bestStreak);
    }
  }, [phase, isRematch, durationSec, timeLeft, finishRound, score, correctCount, answeredCount, bestStreak]);

  // Cleanup advance timer on unmount
  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    };
  }, []);

  const currentQuestion = questions[qIndex] ?? null;

  const advanceNext = useCallback(
    (nextScore: number, nextCorrect: number, nextAnswered: number, nextBestStreak: number) => {
      if (advanceTimerRef.current) {
        window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
      setSelectedIdx(null);
      if (qIndex + 1 < questions.length) {
        setQIndex((i) => i + 1);
      } else if (!isRematch && durationSec > 0 && timeLeft > 0) {
        // Loop reshuffled deck until timer expires in Lightning mode
        const reshuffled = buildQuestionPool(activeSourcePairs, combinedDistractorPool);
        if (reshuffled.length > 0) {
          setQuestions(reshuffled);
          setQIndex(0);
        } else {
          finishRound(nextScore, nextCorrect, nextAnswered, nextBestStreak);
        }
      } else {
        finishRound(nextScore, nextCorrect, nextAnswered, nextBestStreak);
      }
    },
    [
      qIndex,
      questions.length,
      isRematch,
      durationSec,
      timeLeft,
      activeSourcePairs,
      combinedDistractorPool,
      finishRound,
    ],
  );

  const handleSelectOption = useCallback(
    (optIdx: number) => {
      if (phase !== 'playing' || !currentQuestion || selectedIdx !== null) return;
      if (optIdx < 0 || optIdx >= currentQuestion.options.length) return;

      setSelectedIdx(optIdx);
      const isRight = optIdx === currentQuestion.correctIndex;
      const nextAnswered = answeredCount + 1;
      const nextCorrect = isRight ? correctCount + 1 : correctCount;
      const nextStreak = isRight ? streak + 1 : 0;
      const nextBestStreak = Math.max(bestStreak, nextStreak);
      const points = isRight ? 10 + Math.min(20, streak * 2) : 0;
      const nextScore = score + points;

      setAnsweredCount(nextAnswered);
      setCorrectCount(nextCorrect);
      setStreak(nextStreak);
      setBestStreak(nextBestStreak);
      setScore(nextScore);

      if (!isRight) {
        setWeakPairs((prev) =>
          prev.some((p) => p.id === currentQuestion.pair.id)
            ? prev
            : [...prev, currentQuestion.pair],
        );
      }

      const delay = isRight ? 360 : 1250;
      advanceTimerRef.current = window.setTimeout(() => {
        advanceNext(nextScore, nextCorrect, nextAnswered, nextBestStreak);
      }, delay);
    },
    [
      phase,
      currentQuestion,
      selectedIdx,
      answeredCount,
      correctCount,
      streak,
      bestStreak,
      score,
      advanceNext,
    ],
  );

  // Keyboard shortcuts: 1-4 to pick answer, Space/Enter to skip pause after answering
  useEffect(() => {
    if (phase !== 'playing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        handleSelectOption(Number(e.key) - 1);
      } else if ((e.key === ' ' || e.key === 'Enter') && selectedIdx !== null) {
        e.preventDefault();
        advanceNext(score, correctCount, answeredCount, bestStreak);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, selectedIdx, handleSelectOption, advanceNext, score, correctCount, answeredCount, bestStreak]);

  const handleSaveWeakToMistakeLog = () => {
    if (weakPairs.length === 0) return;
    const existingPrompts = new Set(mistakeLogs.map((m) => m.prompt.trim().toLowerCase()));
    const created: MistakeLogEntry[] = weakPairs
      .filter((p) => !existingPrompts.has(p.front.trim().toLowerCase()))
      .map((p, idx) => ({
        id: `ml-cram-${Date.now()}-${idx}`,
        subject: p.subject,
        prompt: p.front,
        mistakeNote: tr(lang, 'Pomyłka w rundzie Lightning Cram', 'Missed during Lightning Cram'),
        correction: p.back,
        status: 'review',
        createdAt: new Date().toISOString(),
      }));
    if (created.length > 0) {
      onSaveMistakeLogs([...created, ...mistakeLogs]);
    }
    setSavedWeakToMistakes(true);
  };

  const currentBest = bestRecords[`${sourceId}:${durationSec}`] ?? null;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
      {/* SETUP VIEW */}
      {phase === 'setup' && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, 'Lightning Cram — Szybki quiz na czas', 'Lightning Cram — Timed Rapid Drill')}
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {tr(
                  lang,
                  'Odpowiadaj klawiszami 1–4 lub dotykiem. Błędne fiszki wrócą w rundzie dogrywki.',
                  'Answer with keys 1–4 or tap. Missed cards automatically queue for a weak-card rematch.',
                )}
              </p>
            </div>
            {currentBest && (
              <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums flex items-center gap-1.5 shrink-0">
                <Trophy className="w-3.5 h-3.5 text-amber-500" />
                <span>
                  {tr(lang, 'Rekord:', 'Best:')}{' '}
                  <strong className="text-slate-900 dark:text-zinc-100">{currentBest.score} pkt</strong> ·{' '}
                  {currentBest.accuracy}%
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-slate-100 dark:border-zinc-800">
            {/* Source Picker */}
            <div className="space-y-2">
              <label
                htmlFor="cram-source-select"
                className="block text-xs font-semibold text-slate-700 dark:text-zinc-300"
              >
                {tr(lang, 'Źródło pytań', 'Question Source')}
              </label>
              <select
                id="cram-source-select"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value as CramSourceId)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
              >
                {decks.map((d) => (
                  <option key={d.id} value={`deck:${d.id}`}>
                    {d.subject}: {d.title} ({d.cards.length})
                  </option>
                ))}
                <option value="all-due">
                  {tr(lang, `Wszystkie do powtórki dziś (${duePairs.length})`, `All due cards today (${duePairs.length})`)}
                </option>
                <option value="notes-terms">
                  {tr(
                    lang,
                    `Pojęcia z notatek z lekcji (${noteExtractedPairs.length})`,
                    `Terms from Lesson Notes (${noteExtractedPairs.length})`,
                  )}
                </option>
              </select>
            </div>

            {/* Mode / Timer Picker */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                {tr(lang, 'Czas rundy', 'Round Timer')}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([60, 90, 0] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setDurationSec(sec)}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                      durationSec === sec
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {sec === 0 ? tr(lang, 'Bez czasu', 'Untimed') : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {activeSourcePairs.length < 2 ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {tr(
                  lang,
                  'Potrzebujesz co najmniej 2 fiszek (lub 2 wierszy "Pojęcie: definicja" w notatkach z lekcji), aby uruchomić rundę Lightning Cram.',
                  'Add at least 2 flashcards (or 2 "Term: definition" lines in your Lesson Notes) to launch a Lightning Cram round.',
                )}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {tr(
                  lang,
                  `Gotowe: ${activeSourcePairs.length} pytań · klawisze 1–4 do szybkiego wyboru`,
                  `Ready: ${activeSourcePairs.length} items · press 1–4 for rapid answers`,
                )}
              </span>
              <button
                type="button"
                onClick={() => startRound()}
                className="min-h-[44px] px-5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Play className="w-4 h-4" />
                {tr(lang, 'Start Lightning Cram', 'Start Lightning Cram')}
              </button>
            </div>
          )}
        </>
      )}

      {/* ACTIVE PLAYING VIEW */}
      {phase === 'playing' && currentQuestion && (
        <div className="space-y-4">
          {/* Top HUD */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {!isRematch && durationSec > 0 ? (
                <span
                  className={`inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
                    timeLeft <= 10
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-zinc-50'
                  }`}
                >
                  <Timer className="w-4 h-4" />
                  {timeLeft}s
                </span>
              ) : (
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-500 dark:text-zinc-400">
                  {qIndex + 1}/{questions.length}
                </span>
              )}

              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>

              <span className="font-mono font-bold tabular-nums text-sky-700 dark:text-sky-400">
                {score} {tr(lang, 'pkt', 'pts')}
              </span>

              {streak >= 2 && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
                  <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    <Flame className="w-3.5 h-3.5" />
                    x{streak}
                  </span>
                </>
              )}

              {isRematch && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {tr(lang, 'Dogrywka słabszych kart', 'Weak-Card Rematch')}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => finishRound(score, correctCount, answeredCount, bestStreak)}
              className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              {tr(lang, 'Zakończ', 'End Round')}
            </button>
          </div>

          {/* Prompt */}
          <div className="py-3 space-y-1">
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {currentQuestion.pair.subject}
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-zinc-50 leading-snug">
              {currentQuestion.pair.front}
            </h3>
          </div>

          {/* 4 Options with 1-4 Key Hints */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {currentQuestion.options.map((opt, idx) => {
              const isSelected = selectedIdx === idx;
              const isCorrectOpt = idx === currentQuestion.correctIndex;
              let stateCls =
                'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 hover:border-sky-400 dark:hover:border-sky-600 text-slate-900 dark:text-zinc-100';

              if (selectedIdx !== null) {
                if (isCorrectOpt) {
                  stateCls =
                    'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200';
                } else if (isSelected && !isCorrectOpt) {
                  stateCls =
                    'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200';
                } else {
                  stateCls =
                    'border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-950/50 text-slate-400 dark:text-zinc-500';
                }
              }

              return (
                <button
                  key={`${qIndex}-${idx}`}
                  type="button"
                  disabled={selectedIdx !== null}
                  onClick={() => handleSelectOption(idx)}
                  className={`min-h-[54px] px-4 py-3 rounded-xl border text-left text-sm font-medium transition-colors flex items-start gap-3 ${stateCls}`}
                >
                  <span className="font-mono text-xs font-bold tabular-nums opacity-60 mt-0.5 shrink-0">
                    {idx + 1}
                  </span>
                  <span className="leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SUMMARY VIEW */}
      {phase === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                {isRematch
                  ? tr(lang, 'Dogrywka zakończona', 'Weak-Card Rematch Complete')
                  : tr(lang, 'Wynik rundy Lightning Cram', 'Lightning Cram Complete')}
              </h3>
              {isNewBest && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {tr(lang, 'Nowy rekord osobisty!', 'New personal best!')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              {tr(lang, 'Zmień ustawienia', 'Change Setup')}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-3">
              <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Wynik', 'Score')}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
                {score}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-3">
              <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Celność', 'Accuracy')}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-3">
              <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Najlepsza seria', 'Best Streak')}
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                x{bestStreak}
              </div>
            </div>
          </div>

          {weakPairs.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                {tr(
                  lang,
                  `Do powtórzenia (${weakPairs.length}):`,
                  `Missed cards (${weakPairs.length}):`,
                )}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950 max-h-48 overflow-y-auto">
                {weakPairs.map((p) => (
                  <div key={p.id} className="px-3.5 py-2 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">{p.front}</div>
                    <div className="text-slate-600 dark:text-zinc-400 mt-0.5">{p.back}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => startRound()}
              className="min-h-[42px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tr(lang, 'Zagraj ponownie', 'Play Again')}
            </button>

            {weakPairs.length >= 2 && (
              <button
                type="button"
                onClick={() => startRound(weakPairs, true)}
                className="min-h-[42px] px-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                {tr(
                  lang,
                  `Dogrywka słabszych (${weakPairs.length})`,
                  `Rematch Weak Cards (${weakPairs.length})`,
                )}
              </button>
            )}

            {weakPairs.length > 0 && (
              <button
                type="button"
                disabled={savedWeakToMistakes}
                onClick={handleSaveWeakToMistakeLog}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {savedWeakToMistakes
                  ? tr(lang, 'Zapisano w Zeszycie Błędów', 'Saved to Mistake Log')
                  : tr(lang, 'Wyślij do Zeszytu Błędów', 'Save to Mistake Log')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
