import { useEffect, useMemo, useRef, useState } from 'react';
import { Grid2x2, Play, RotateCcw, Timer, Trophy } from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import {
  loadMatchBestMs,
  normalizeMatchKey,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveMatchBestMs,
  shuffleList,
  type SpeedrunItem,
} from '../utils/speedrunEngines';

interface RapidMatchGridPanelProps {
  lang: AppLanguage;
  sourceKey: string;
  sourceLabel: string;
  items: SpeedrunItem[];
  calmNoTimer?: boolean;
  onOpenPackCreator?: () => void;
  onStatsChange?: () => void;
}

interface MatchTile {
  tileId: string;
  pairId: string;
  side: 'front' | 'back';
  text: string;
  pairFrontKey: string;
  pairBackKey: string;
}

function formatSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function RapidMatchGridPanel({
  lang,
  sourceKey,
  sourceLabel,
  items,
  calmNoTimer = false,
  onOpenPackCreator,
  onStatsChange,
}: RapidMatchGridPanelProps) {
  const [pairTarget, setPairTarget] = useState<6 | 8>(6);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [tiles, setTiles] = useState<MatchTile[]>([]);
  const [matchedTileIds, setMatchedTileIds] = useState<Set<string>>(new Set());
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [wrongTileIds, setWrongTileIds] = useState<[string, string] | null>(null);
  const [penaltyMs, setPenaltyMs] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isNewBest, setIsNewBest] = useState(false);

  const startedAtRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const wrongTimerRef = useRef<number | null>(null);

  const effectivePairs = Math.min(pairTarget, items.length);
  const recordKey = `${sourceKey}::${effectivePairs}`;
  const personalBestMs = useMemo(
    () => loadMatchBestMs(recordKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recordKey, phase],
  );

  const stopTimer = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (wrongTimerRef.current !== null) {
      window.clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = null;
    }
  };

  useEffect(() => () => stopTimer(), []);

  useEffect(() => {
    if (phase !== 'playing' || calmNoTimer) return;
    const tick = () => {
      if (startedAtRef.current !== null) {
        setElapsedMs(performance.now() - startedAtRef.current);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [phase, calmNoTimer]);

  const startRound = (targetPairs: number = effectivePairs) => {
    stopTimer();
    const chosen = shuffleList(items).slice(0, Math.min(targetPairs, items.length));
    const built: MatchTile[] = [];
    chosen.forEach((item) => {
      const pairFrontKey = normalizeMatchKey(item.front);
      const pairBackKey = normalizeMatchKey(item.back);
      built.push({
        tileId: `f::${item.id}`,
        pairId: item.id,
        side: 'front',
        text: item.front,
        pairFrontKey,
        pairBackKey,
      });
      built.push({
        tileId: `b::${item.id}`,
        pairId: item.id,
        side: 'back',
        text: item.back,
        pairFrontKey,
        pairBackKey,
      });
    });
    setTiles(shuffleList(built));
    setMatchedTileIds(new Set());
    setSelectedTileId(null);
    setWrongTileIds(null);
    setPenaltyMs(0);
    setMistakes(0);
    setElapsedMs(0);
    setIsNewBest(false);
    startedAtRef.current = performance.now();
    setPhase('playing');
  };

  const handleTapTile = (tile: MatchTile) => {
    if (phase !== 'playing') return;
    if (matchedTileIds.has(tile.tileId)) return;
    if (wrongTileIds) return;

    if (!selectedTileId) {
      setSelectedTileId(tile.tileId);
      return;
    }

    if (selectedTileId === tile.tileId) {
      setSelectedTileId(null);
      return;
    }

    const first = tiles.find((t) => t.tileId === selectedTileId);
    if (!first) {
      setSelectedTileId(tile.tileId);
      return;
    }

    const isOppositeSide = first.side !== tile.side;
    const isValidMatch =
      isOppositeSide &&
      (first.pairId === tile.pairId ||
        (first.pairBackKey.length > 0 && first.pairBackKey === tile.pairBackKey) ||
        (first.pairFrontKey.length > 0 && first.pairFrontKey === tile.pairFrontKey));

    if (isValidMatch) {
      const nextMatched = new Set(matchedTileIds);
      nextMatched.add(first.tileId);
      nextMatched.add(tile.tileId);
      setMatchedTileIds(nextMatched);
      setSelectedTileId(null);
      recordSpeedrunAnswer(true);
      onStatsChange?.();

      if (nextMatched.size >= tiles.length) {
        const rawEnd = startedAtRef.current ? performance.now() - startedAtRef.current : elapsedMs;
        const total = Math.round(rawEnd + (calmNoTimer ? 0 : penaltyMs));
        stopTimer();
        setElapsedMs(rawEnd);
        if (!calmNoTimer) {
          const beatRecord = saveMatchBestMs(recordKey, total);
          setIsNewBest(beatRecord);
        } else {
          setIsNewBest(false);
        }
        recordSpeedrunSessionComplete();
        onStatsChange?.();
        setPhase('finished');
      }
    } else {
      setWrongTileIds([first.tileId, tile.tileId]);
      setSelectedTileId(null);
      setMistakes((m) => m + 1);
      recordSpeedrunAnswer(false);
      onStatsChange?.();
      if (!calmNoTimer) {
        setPenaltyMs((p) => p + 1500);
      }
      wrongTimerRef.current = window.setTimeout(() => {
        setWrongTileIds(null);
      }, 360);
    }
  };

  if (items.length < 3) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-3">
        <Grid2x2 className="w-7 h-7 text-slate-400 dark:text-zinc-500 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
            {tr(lang, 'Potrzeba min. 3 pojęć do Siatki Dopasowań', 'Need at least 3 items for Rapid Match Grid')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Dodaj więcej kart lub wygeneruj zestaw Speedrun powyżej.',
              'Add more cards or generate a Speedrun pack above.',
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

  const totalDisplayMs = Math.round(elapsedMs + penaltyMs);

  if (phase === 'setup') {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
            {calmNoTimer
              ? tr(lang, 'Siatka Dopasowań (tryb bez presji czasu)', 'Match Grid (Calm No-Timer Mode)')
              : tr(lang, 'Siatka Dopasowań na czas', 'Rapid Match Grid Speedrun')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {calmNoTimer
              ? tr(
                  lang,
                  'Połącz wszystkie pary pytań i odpowiedzi we własnym tempie — stoper i kary czasowe są wyłączone.',
                  'Match every question and answer pair at your own pace — stopwatch and time penalties are turned off.',
                )
              : tr(
                  lang,
                  'Połącz wszystkie pary pytań i odpowiedzi jak najszybciej. Każda pomyłka dolicza +1.5s kary.',
                  'Clear every matching term and answer as fast as you can. Each mismatch adds a +1.5s penalty.',
                )}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
              {tr(lang, 'Rozmiar planszy', 'Grid Size')}
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setPairTarget(6)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                  pairTarget === 6
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, '6 par (4×3)', '6 pairs (4×3)')}
              </button>
              <button
                type="button"
                disabled={items.length < 7}
                onClick={() => setPairTarget(8)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 ${
                  pairTarget === 8
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, '8 par (4×4)', '8 pairs (4×4)')}
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-zinc-400 sm:text-right font-mono tabular-nums">
            <div>{sourceLabel}</div>
            {!calmNoTimer && personalBestMs !== null && (
              <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {tr(lang, 'Twój rekord:', 'Personal Best:')} {formatSec(personalBestMs)}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => startRound(effectivePairs)}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold transition-colors"
        >
          <Play className="w-4 h-4" />
          <span>
            {calmNoTimer
              ? tr(lang, 'Start planszy', 'Start Matching')
              : tr(lang, 'Start stopera', 'Start Stopwatch')}
          </span>
        </button>
      </div>
    );
  }

  if (phase === 'finished') {
    const deltaMs = personalBestMs !== null && !isNewBest ? totalDisplayMs - personalBestMs : null;
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-4">
        <Trophy
          className={`w-10 h-10 mx-auto ${
            isNewBest ? 'text-amber-500' : 'text-emerald-600 dark:text-emerald-400'
          }`}
        />
        <div className="space-y-1">
          {calmNoTimer ? (
            <div className="text-xl font-extrabold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Plansza wyczyszczona!', 'Board cleared!')}
            </div>
          ) : (
            <>
              <div className="font-mono text-3xl font-extrabold tabular-nums text-slate-900 dark:text-zinc-50">
                {formatSec(totalDisplayMs)}
              </div>
              <div className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                {isNewBest
                  ? tr(lang, 'Nowy rekord życiowy!', 'New Personal Best!')
                  : deltaMs !== null
                    ? tr(
                        lang,
                        `+${formatSec(Math.max(0, deltaMs))} do rekordu (${formatSec(personalBestMs!)})`,
                        `+${formatSec(Math.max(0, deltaMs))} behind PB (${formatSec(personalBestMs!)})`,
                      )
                    : tr(lang, 'Plansza wyczyszczona!', 'Board cleared!')}
              </div>
            </>
          )}
          <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {tr(
              lang,
              `Pary: ${tiles.length / 2} · Pomyłki: ${mistakes}${!calmNoTimer && penaltyMs > 0 ? ` (+${formatSec(penaltyMs)} kary)` : ''}`,
              `Pairs: ${tiles.length / 2} · Mistakes: ${mistakes}${!calmNoTimer && penaltyMs > 0 ? ` (+${formatSec(penaltyMs)} penalty)` : ''}`,
            )}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 min-h-[42px] text-xs font-semibold rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200"
          >
            {tr(lang, 'Ustawienia', 'Options')}
          </button>
          <button
            type="button"
            onClick={() => startRound(effectivePairs)}
            className="inline-flex items-center gap-1.5 px-5 min-h-[42px] text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Rewanż (nowe tasowanie)', 'Rematch (New Shuffle)')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Live Speedrun Bar */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          {!calmNoTimer ? (
            <>
              <Timer className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="text-base font-bold text-slate-900 dark:text-zinc-50">
                {formatSec(totalDisplayMs)}
              </span>
              {penaltyMs > 0 && (
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  +{formatSec(penaltyMs)}
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
            </>
          ) : (
            <span className="font-sans font-semibold text-slate-700 dark:text-zinc-300">
              {tr(lang, 'Bez timera', 'Calm mode')} ·
            </span>
          )}
          <span className="text-slate-500 dark:text-zinc-400">
            {Math.floor(matchedTileIds.size / 2)}/{tiles.length / 2}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {!calmNoTimer && personalBestMs !== null && (
            <span className="hidden sm:inline font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
              PB {formatSec(personalBestMs)}
            </span>
          )}
          <button
            type="button"
            onClick={() => startRound(effectivePairs)}
            className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {tr(lang, 'Reset', 'Restart')}
          </button>
        </div>
      </div>

      {/* Match Tile Board */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {tiles.map((tile) => {
          const isMatched = matchedTileIds.has(tile.tileId);
          const isSelected = selectedTileId === tile.tileId;
          const isWrong =
            wrongTileIds !== null &&
            (wrongTileIds[0] === tile.tileId || wrongTileIds[1] === tile.tileId);

          if (isMatched) {
            return (
              <div
                key={tile.tileId}
                aria-hidden="true"
                className="min-h-[82px] rounded-xl border border-dashed border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/10 opacity-35 transition-opacity duration-150"
              />
            );
          }

          return (
            <button
              key={tile.tileId}
              type="button"
              onClick={() => handleTapTile(tile)}
              className={`min-h-[82px] p-3 rounded-xl border text-left text-xs sm:text-[13px] font-medium leading-snug transition-all duration-150 flex flex-col justify-between ${
                isWrong
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-200 scale-[0.98]'
                  : isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-600 text-blue-950 dark:text-blue-100 ring-2 ring-blue-500/30'
                    : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-100 hover:border-blue-400 dark:hover:border-blue-600'
              }`}
            >
              <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                {tile.side === 'front' ? 'Q' : 'A'}
              </span>
              <span className="line-clamp-3 break-words">{tile.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
