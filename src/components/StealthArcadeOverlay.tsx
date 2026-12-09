import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  EyeOff,
  Flag,
  Grid3X3,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppLanguage, StealthArcadeSettings } from '../types';
import { tr } from '../utils/i18n';
import {
  GameConnect4,
  GameFlappyBell,
  GameSolitaire,
} from './StealthArcadeWave2Games';

type ArcadeGameId =
  | '2048'
  | 'snake'
  | 'minesweeper'
  | 'blocks'
  | 'connect4'
  | 'flappy'
  | 'solitaire';
type GameStatus = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER' | 'VICTORY';

interface HighScores {
  g2048: number;
  snake: number;
  blocks: number;
  minesweeperBestSec: number | null;
  connect4Wins?: number;
  flappyBest?: number;
  solitaireWins?: number;
}

const SCORES_KEY = 'daybell_arcade_scores_v1';

function readScores(): HighScores {
  try {
    const raw = window.localStorage.getItem(SCORES_KEY);
    if (!raw) return { g2048: 0, snake: 0, blocks: 0, minesweeperBestSec: null };
    const parsed = JSON.parse(raw) as Partial<HighScores>;
    return {
      g2048: Number(parsed.g2048) || 0,
      snake: Number(parsed.snake) || 0,
      blocks: Number(parsed.blocks) || 0,
      minesweeperBestSec:
        typeof parsed.minesweeperBestSec === 'number' ? parsed.minesweeperBestSec : null,
    };
  } catch {
    return { g2048: 0, snake: 0, blocks: 0, minesweeperBestSec: null };
  }
}

function writeScores(scores: HighScores): void {
  try {
    window.localStorage.setItem(SCORES_KEY, JSON.stringify(scores));
  } catch {
    // ignore storage errors
  }
}

// Gentle optional Web Audio API chime (strictly muted unless user enables sound)
let audioCtxRef: AudioContext | null = null;
function playQuietTone(enabled: boolean, freq: number, durationMs = 55, gainVal = 0.04) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtxRef) audioCtxRef = new Ctx();
    if (audioCtxRef.state === 'suspended') {
      void audioCtxRef.resume();
    }
    const osc = audioCtxRef.createOscillator();
    const gain = audioCtxRef.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainVal, audioCtxRef.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtxRef.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(audioCtxRef.destination);
    osc.start();
    osc.stop(audioCtxRef.currentTime + durationMs / 1000);
  } catch {
    // ignore audio failures
  }
}

// ============================= GAME 1: 2048 =============================
function createEmpty2048(): number[][] {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

function addRandomTile(board: number[][]): number[][] {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return board;
  const [rr, cc] = empty[Math.floor(Math.random() * empty.length)];
  const next = board.map((row) => [...row]);
  next[rr][cc] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function initBoard2048(): number[][] {
  return addRandomTile(addRandomTile(createEmpty2048()));
}

function slideRowLeft(row: number[]): { row: number[]; gained: number; moved: boolean } {
  const compact = row.filter((v) => v !== 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < compact.length; i++) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const merged = compact[i] * 2;
      out.push(merged);
      gained += merged;
      i += 1;
    } else {
      out.push(compact[i]);
    }
  }
  while (out.length < 4) out.push(0);
  const moved = out.some((v, idx) => v !== row[idx]);
  return { row: out, gained, moved };
}

function rotateCW(board: number[][]): number[][] {
  return board[0].map((_, c) => board.map((row) => row[c]).reverse());
}

function moveBoard2048(
  board: number[][],
  dir: 'left' | 'right' | 'up' | 'down',
): { board: number[][]; gained: number; moved: boolean } {
  let working = board.map((r) => [...r]);
  const rotations = dir === 'left' ? 0 : dir === 'down' ? 1 : dir === 'right' ? 2 : 3;
  for (let i = 0; i < rotations; i++) working = rotateCW(working);

  let totalGained = 0;
  let anyMoved = false;
  working = working.map((r) => {
    const res = slideRowLeft(r);
    totalGained += res.gained;
    if (res.moved) anyMoved = true;
    return res.row;
  });

  const unrot = (4 - rotations) % 4;
  for (let i = 0; i < unrot; i++) working = rotateCW(working);
  return { board: working, gained: totalGained, moved: anyMoved };
}

function hasValidMove2048(board: number[][]): boolean {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c] === 0) return true;
      if (r < 3 && board[r][c] === board[r + 1][c]) return true;
      if (c < 3 && board[r][c] === board[r][c + 1]) return true;
    }
  }
  return false;
}

function tile2048Class(value: number, disguise: boolean): string {
  if (value === 0) {
    return disguise
      ? 'bg-slate-100 dark:bg-zinc-900 text-transparent border border-slate-200 dark:border-zinc-800'
      : 'bg-slate-200/70 dark:bg-zinc-800/80 text-transparent';
  }
  if (disguise) {
    if (value >= 128) return 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border border-slate-700';
    if (value >= 16) return 'bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700';
    return 'bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 border border-slate-300 dark:border-zinc-700';
  }
  const map: Record<number, string> = {
    2: 'bg-slate-100 dark:bg-zinc-800 text-slate-800 dark:text-zinc-100',
    4: 'bg-amber-100 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200',
    8: 'bg-orange-300 dark:bg-orange-800 text-orange-950 dark:text-orange-50',
    16: 'bg-orange-500 text-white',
    32: 'bg-rose-500 text-white',
    64: 'bg-rose-600 text-white',
    128: 'bg-amber-500 text-white',
    256: 'bg-amber-600 text-white',
    512: 'bg-emerald-500 text-white',
    1024: 'bg-sky-600 text-white',
    2048: 'bg-blue-600 text-white',
  };
  return map[value] || 'bg-indigo-700 text-white';
}

function Game2048({
  lang,
  active,
  disguise,
  soundEnabled,
  bestScore,
  onNewBest,
}: {
  lang: AppLanguage;
  active: boolean;
  disguise: boolean;
  soundEnabled: boolean;
  bestScore: number;
  onNewBest: (score: number) => void;
}) {
  const [board, setBoard] = useState<number[][]>(() => initBoard2048());
  const [prevState, setPrevState] = useState<{ board: number[][]; score: number } | null>(null);
  const [score, setScore] = useState(0);
  const [status, setStatus] = useState<GameStatus>('PLAYING');
  const [keptPlayingAfter2048, setKeptPlayingAfter2048] = useState(false);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const reset = useCallback(() => {
    setBoard(initBoard2048());
    setPrevState(null);
    setScore(0);
    setStatus('PLAYING');
    setKeptPlayingAfter2048(false);
  }, []);

  const handleMove = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (!active || status === 'GAME_OVER' || status === 'VICTORY') return;
      const res = moveBoard2048(board, dir);
      if (!res.moved) return;
      setPrevState({ board, score });
      const withTile = addRandomTile(res.board);
      const nextScore = score + res.gained;
      setBoard(withTile);
      setScore(nextScore);
      if (nextScore > bestScore) onNewBest(nextScore);
      playQuietTone(soundEnabled, res.gained > 0 ? 520 : 320, 45);

      const reached2048 = withTile.some((r) => r.some((v) => v >= 2048));
      if (reached2048 && !keptPlayingAfter2048) {
        setStatus('VICTORY');
      } else if (!hasValidMove2048(withTile)) {
        setStatus('GAME_OVER');
      }
    },
    [active, bestScore, board, keptPlayingAfter2048, onNewBest, score, soundEnabled, status],
  );

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        handleMove('left');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        handleMove('right');
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        handleMove('up');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleMove('down');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, handleMove]);

  const handleTouchStart = (e: TouchEvent) => {
    const t = e.changedTouches[0];
    touchRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: TouchEvent) => {
    if (!touchRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchRef.current.x;
    const dy = t.clientY - touchRef.current.y;
    touchRef.current = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      handleMove(dx > 0 ? 'right' : 'left');
    } else {
      handleMove(dy > 0 ? 'down' : 'up');
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <div>
            <span className="text-slate-500 dark:text-zinc-400">{tr(lang, 'Wynik', 'Score')}: </span>
            <span className="font-bold text-slate-900 dark:text-zinc-50 text-sm">{score}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-zinc-400">{tr(lang, 'Rekord', 'Best')}: </span>
            <span className="font-bold text-slate-900 dark:text-zinc-50 text-sm">{bestScore}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!prevState}
            onClick={() => {
              if (!prevState) return;
              setBoard(prevState.board);
              setScore(prevState.score);
              setPrevState(null);
              setStatus('PLAYING');
            }}
            className="min-h-[36px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            {tr(lang, 'Cofnij', 'Undo')}
          </button>
          <button
            type="button"
            onClick={reset}
            className="min-h-[36px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-blue-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {tr(lang, 'Nowa gra', 'Reset')}
          </button>
        </div>
      </div>

      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative aspect-square w-full rounded-2xl p-2.5 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 grid grid-cols-4 gap-2 touch-none select-none"
      >
        {board.flat().map((val, i) => (
          <div
            key={i}
            className={`rounded-xl flex items-center justify-center font-mono font-bold tabular-nums transition-transform duration-100 ${
              val >= 1024 ? 'text-lg sm:text-xl' : val >= 128 ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'
            } ${tile2048Class(val, disguise)}`}
          >
            {val > 0 ? val : ''}
          </div>
        ))}

        {(status === 'GAME_OVER' || status === 'VICTORY') && (
          <div className="absolute inset-0 rounded-2xl bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-3">
            <div className="text-xl font-bold text-white">
              {status === 'VICTORY'
                ? tr(lang, 'Osiągnięto 2048!', '2048 Reached!')
                : tr(lang, 'Koniec ruchów', 'No Moves Left')}
            </div>
            <div className="font-mono text-sm text-slate-200 tabular-nums">
              {tr(lang, 'Wynik', 'Score')}: {score}
            </div>
            <div className="flex items-center gap-2">
              {status === 'VICTORY' && (
                <button
                  type="button"
                  onClick={() => {
                    setKeptPlayingAfter2048(true);
                    setStatus('PLAYING');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-white text-slate-900 text-xs font-semibold"
                >
                  {tr(lang, 'Graj dalej', 'Keep Playing')}
                </button>
              )}
              <button
                type="button"
                onClick={reset}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                {tr(lang, 'Zagraj ponownie', 'Play Again')}
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="text-center text-xs text-slate-500 dark:text-zinc-400">
        {tr(lang, 'Strzałki / WASD lub przesuń palcem po planszy.', 'Arrow keys / WASD or swipe on the grid.')}
      </p>
    </div>
  );
}

// ============================= GAME 2: SNAKE =============================
const SNAKE_GRID = 18;
type SnakePoint = { x: number; y: number };
type SnakeSpeed = 'chill' | 'normal' | 'fast';
const SNAKE_SPEED_MS: Record<SnakeSpeed, number> = { chill: 155, normal: 112, fast: 76 };

function spawnFood(occupied: SnakePoint[]): SnakePoint {
  const occupiedSet = new Set(occupied.map((p) => `${p.x},${p.y}`));
  const free: SnakePoint[] = [];
  for (let y = 0; y < SNAKE_GRID; y++) {
    for (let x = 0; x < SNAKE_GRID; x++) {
      if (!occupiedSet.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (free.length === 0) return { x: 0, y: 0 };
  return free[Math.floor(Math.random() * free.length)];
}

function GameSnake({
  lang,
  active,
  disguise,
  soundEnabled,
  bestScore,
  onNewBest,
}: {
  lang: AppLanguage;
  active: boolean;
  disguise: boolean;
  soundEnabled: boolean;
  bestScore: number;
  onNewBest: (score: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<GameStatus>('TITLE_MENU');
  const [speed, setSpeed] = useState<SnakeSpeed>('normal');
  const [score, setScore] = useState(0);

  const snakeRef = useRef<SnakePoint[]>([
    { x: 9, y: 9 },
    { x: 8, y: 9 },
    { x: 7, y: 9 },
  ]);
  const dirRef = useRef<SnakePoint>({ x: 1, y: 0 });
  const nextDirRef = useRef<SnakePoint>({ x: 1, y: 0 });
  const foodRef = useRef<SnakePoint>({ x: 13, y: 9 });
  const scoreRef = useRef(0);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = canvas.width;
    const cell = size / SNAKE_GRID;
    const isDark = document.documentElement.classList.contains('dark');

    ctx.fillStyle = disguise
      ? isDark
        ? '#18181b'
        : '#f8fafc'
      : isDark
        ? '#09090b'
        : '#f1f5f9';
    ctx.fillRect(0, 0, size, size);

    // Subtle grid lines
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)';
    ctx.lineWidth = 1;
    for (let i = 1; i < SNAKE_GRID; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(size, i * cell);
      ctx.stroke();
    }

    const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, r);
      } else {
        ctx.rect(x, y, w, h);
      }
      ctx.fill();
    };

    // Food
    const food = foodRef.current;
    ctx.fillStyle = disguise ? (isDark ? '#a1a1aa' : '#334155') : '#e11d48';
    drawRoundedRect(food.x * cell + 3, food.y * cell + 3, cell - 6, cell - 6, 4);

    // Snake
    snakeRef.current.forEach((seg, idx) => {
      if (disguise) {
        ctx.fillStyle = idx === 0 ? (isDark ? '#fafafa' : '#0f172a') : isDark ? '#71717a' : '#64748b';
      } else {
        ctx.fillStyle = idx === 0 ? '#2563eb' : '#3b82f6';
      }
      drawRoundedRect(seg.x * cell + 1.5, seg.y * cell + 1.5, cell - 3, cell - 3, idx === 0 ? 5 : 3);
    });
  }, [disguise]);

  const startNew = useCallback(() => {
    snakeRef.current = [
      { x: 9, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 9 },
    ];
    dirRef.current = { x: 1, y: 0 };
    nextDirRef.current = { x: 1, y: 0 };
    foodRef.current = spawnFood(snakeRef.current);
    scoreRef.current = 0;
    setScore(0);
    setStatus('PLAYING');
    draw();
  }, [draw]);

  const queueDir = useCallback((dx: number, dy: number) => {
    const cur = dirRef.current;
    if (cur.x + dx === 0 && cur.y + dy === 0) return;
    nextDirRef.current = { x: dx, y: dy };
  }, []);

  // Auto-pause immediately when hidden (Boss Key) or switching game tab
  useEffect(() => {
    if (!active && status === 'PLAYING') {
      setStatus('PAUSED');
    }
  }, [active, status]);

  useEffect(() => {
    draw();
  }, [draw, status]);

  useEffect(() => {
    if (!active || status !== 'PLAYING') return;
    const id = window.setInterval(() => {
      dirRef.current = nextDirRef.current;
      const head = snakeRef.current[0];
      const next: SnakePoint = {
        x: head.x + dirRef.current.x,
        y: head.y + dirRef.current.y,
      };
      const hitWall = next.x < 0 || next.y < 0 || next.x >= SNAKE_GRID || next.y >= SNAKE_GRID;
      const hitSelf = snakeRef.current.some((s) => s.x === next.x && s.y === next.y);
      if (hitWall || hitSelf) {
        playQuietTone(soundEnabled, 180, 120);
        setStatus('GAME_OVER');
        return;
      }

      const ate = next.x === foodRef.current.x && next.y === foodRef.current.y;
      const updated = [next, ...snakeRef.current];
      if (!ate) {
        updated.pop();
      } else {
        scoreRef.current += 10;
        setScore(scoreRef.current);
        if (scoreRef.current > bestScore) onNewBest(scoreRef.current);
        foodRef.current = spawnFood(updated);
        playQuietTone(soundEnabled, 640, 50);
      }
      snakeRef.current = updated;
      draw();
    }, SNAKE_SPEED_MS[speed]);
    return () => window.clearInterval(id);
  }, [active, bestScore, draw, onNewBest, soundEnabled, speed, status]);

  const nudgeDir = useCallback(
    (dx: number, dy: number) => {
      if (status === 'TITLE_MENU' || status === 'GAME_OVER') {
        startNew();
      } else if (status === 'PAUSED') {
        setStatus('PLAYING');
      }
      queueDir(dx, dy);
    },
    [queueDir, startNew, status],
  );

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        nudgeDir(0, -1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        nudgeDir(0, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        nudgeDir(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        nudgeDir(1, 0);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (status === 'PLAYING') setStatus('PAUSED');
        else if (status === 'PAUSED') setStatus('PLAYING');
        else startNew();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, nudgeDir, startNew, status]);

  return (
    <div className="max-w-md mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <span>
            <span className="text-slate-500 dark:text-zinc-400">{tr(lang, 'Wynik', 'Score')}: </span>
            <strong className="text-slate-900 dark:text-zinc-50 text-sm">{score}</strong>
          </span>
          <span>
            <span className="text-slate-500 dark:text-zinc-400">{tr(lang, 'Rekord', 'Best')}: </span>
            <strong className="text-slate-900 dark:text-zinc-50 text-sm">{bestScore}</strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg">
            {(['chill', 'normal', 'fast'] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`px-2 min-h-[28px] text-[11px] font-semibold rounded-md transition-colors ${
                  speed === sp
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {sp === 'chill'
                  ? tr(lang, 'Wolno', 'Chill')
                  : sp === 'normal'
                    ? tr(lang, 'Normal', 'Normal')
                    : tr(lang, 'Szybko', 'Fast')}
              </button>
            ))}
          </div>
          {status === 'PLAYING' ? (
            <button
              type="button"
              onClick={() => setStatus('PAUSED')}
              className="min-h-[32px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          ) : status === 'PAUSED' ? (
            <button
              type="button"
              onClick={() => setStatus('PLAYING')}
              className="min-h-[32px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg bg-blue-600 text-white"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="relative aspect-square w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 touch-none select-none"
        onTouchStart={(e) => {
          const t = e.changedTouches[0];
          touchRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchRef.current.x;
          const dy = t.clientY - touchRef.current.y;
          touchRef.current = null;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
          if (Math.abs(dx) > Math.abs(dy)) nudgeDir(dx > 0 ? 1 : -1, 0);
          else nudgeDir(0, dy > 0 ? 1 : -1);
        }}
      >
        <canvas ref={canvasRef} width={360} height={360} className="w-full h-full block" />
        {status !== 'PLAYING' && (
          <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center gap-3">
            <div className="text-lg font-bold text-white">
              {status === 'TITLE_MENU'
                ? 'Snake'
                : status === 'PAUSED'
                  ? tr(lang, 'Wstrzymano', 'Paused')
                  : tr(lang, 'Koniec gry', 'Game Over')}
            </div>
            {status === 'GAME_OVER' && (
              <div className="font-mono text-sm text-slate-200 tabular-nums">
                {tr(lang, 'Wynik', 'Score')}: {score}
              </div>
            )}
            <div className="flex items-center gap-2">
              {status === 'PAUSED' && (
                <button
                  type="button"
                  onClick={() => setStatus('PLAYING')}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                >
                  {tr(lang, 'Wznów', 'Resume')}
                </button>
              )}
              <button
                type="button"
                onClick={startNew}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold ${
                  status === 'PAUSED'
                    ? 'bg-white/15 text-white hover:bg-white/25'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}
              >
                {status === 'TITLE_MENU'
                  ? tr(lang, 'Start gry', 'Start Game')
                  : tr(lang, 'Zagraj ponownie', 'Play Again')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile ergonomic D-pad */}
      <div className="grid grid-cols-3 gap-2 max-w-[200px] mx-auto pt-1">
        <div />
        <button
          type="button"
          onClick={() => nudgeDir(0, -1)}
          aria-label="Up"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-700 dark:text-zinc-200 active:scale-95"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <div />
        <button
          type="button"
          onClick={() => nudgeDir(-1, 0)}
          aria-label="Left"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-700 dark:text-zinc-200 active:scale-95"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => nudgeDir(0, 1)}
          aria-label="Down"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-700 dark:text-zinc-200 active:scale-95"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => nudgeDir(1, 0)}
          aria-label="Right"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-700 dark:text-zinc-200 active:scale-95"
        >
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// ============================= GAME 3: MINESWEEPER =============================
interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}

function createBlankMines(size: number): MineCell[][] {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({
      mine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    })),
  );
}

function populateMines(size: number, mineCount: number, safeR: number, safeC: number): MineCell[][] {
  const grid = createBlankMines(size);
  let placed = 0;
  while (placed < mineCount) {
    const r = Math.floor(Math.random() * size);
    const c = Math.floor(Math.random() * size);
    if (grid[r][c].mine) continue;
    if (Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) continue;
    grid[r][c].mine = true;
    placed += 1;
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c].mine) continue;
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && grid[nr][nc].mine) count += 1;
        }
      }
      grid[r][c].adjacent = count;
    }
  }
  return grid;
}

function floodReveal(grid: MineCell[][], startR: number, startC: number): MineCell[][] {
  const size = grid.length;
  const next = grid.map((row) => row.map((cell) => ({ ...cell })));
  const queue: Array<[number, number]> = [[startR, startC]];
  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    if (next[r][c].revealed || next[r][c].flagged) continue;
    next[r][c].revealed = true;
    if (next[r][c].adjacent === 0 && !next[r][c].mine) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && !next[nr][nc].revealed) {
            queue.push([nr, nc]);
          }
        }
      }
    }
  }
  return next;
}

function GameMinesweeper({
  lang,
  active,
  disguise,
  soundEnabled,
  bestSec,
  onNewBestSec,
}: {
  lang: AppLanguage;
  active: boolean;
  disguise: boolean;
  soundEnabled: boolean;
  bestSec: number | null;
  onNewBestSec: (sec: number) => void;
}) {
  const [boardSize, setBoardSize] = useState<9 | 12>(9);
  const mineTotal = boardSize === 9 ? 10 : 22;
  const [grid, setGrid] = useState<MineCell[][]>(() => createBlankMines(9));
  const [seeded, setSeeded] = useState(false);
  const [flagMode, setFlagMode] = useState(false);
  const [status, setStatus] = useState<GameStatus>('PLAYING');
  const [elapsedSec, setElapsedSec] = useState(0);

  const reset = useCallback((nextSize: 9 | 12 = boardSize) => {
    setBoardSize(nextSize);
    setGrid(createBlankMines(nextSize));
    setSeeded(false);
    setStatus('PLAYING');
    setElapsedSec(0);
  }, [boardSize]);

  useEffect(() => {
    if (!active || !seeded || status !== 'PLAYING') return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [active, seeded, status]);

  const flaggedCount = grid.flat().filter((c) => c.flagged).length;

  const toggleFlag = (r: number, c: number) => {
    if (status !== 'PLAYING') return;
    setGrid((prev) => {
      if (prev[r][c].revealed) return prev;
      const next = prev.map((row) => row.map((cell) => ({ ...cell })));
      next[r][c].flagged = !next[r][c].flagged;
      return next;
    });
    playQuietTone(soundEnabled, 380, 35);
  };

  const revealCell = (r: number, c: number) => {
    if (status !== 'PLAYING') return;
    if (flagMode) {
      toggleFlag(r, c);
      return;
    }
    let working = grid;
    if (!seeded) {
      working = populateMines(boardSize, mineTotal, r, c);
      setSeeded(true);
    }
    if (working[r][c].flagged || working[r][c].revealed) return;

    if (working[r][c].mine) {
      const revealedAll = working.map((row) =>
        row.map((cell) => (cell.mine ? { ...cell, revealed: true } : cell)),
      );
      setGrid(revealedAll);
      setStatus('GAME_OVER');
      playQuietTone(soundEnabled, 160, 140);
      return;
    }

    const next = floodReveal(working, r, c);
    setGrid(next);
    playQuietTone(soundEnabled, 460, 35);

    const remainingSafe = next.flat().filter((cell) => !cell.mine && !cell.revealed).length;
    if (remainingSafe === 0) {
      setStatus('VICTORY');
      if (boardSize === 9 && (bestSec === null || elapsedSec < bestSec)) {
        onNewBestSec(elapsedSec);
      }
      playQuietTone(soundEnabled, 740, 110);
    }
  };

  const numColor = (n: number) => {
    if (disguise) return 'text-slate-800 dark:text-zinc-200';
    const colors: Record<number, string> = {
      1: 'text-blue-600 dark:text-blue-400',
      2: 'text-emerald-600 dark:text-emerald-400',
      3: 'text-rose-600 dark:text-rose-400',
      4: 'text-indigo-600 dark:text-indigo-400',
      5: 'text-amber-700 dark:text-amber-400',
    };
    return colors[n] || 'text-slate-900 dark:text-zinc-100';
  };

  return (
    <div className="max-w-md mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
          <span>
            {tr(lang, 'Miny', 'Mines')}: <strong>{Math.max(0, mineTotal - flaggedCount)}</strong>
          </span>
          <span>
            {tr(lang, 'Czas', 'Time')}: <strong>{elapsedSec}s</strong>
          </span>
          {bestSec !== null && (
            <span className="text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Rekord', 'Best')}: {bestSec}s
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg">
            {([9, 12] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => reset(sz)}
                className={`px-2 min-h-[28px] text-[11px] font-mono font-semibold rounded-md ${
                  boardSize === sz
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {sz}×{sz}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setFlagMode((v) => !v)}
            className={`min-h-[32px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border transition-colors ${
              flagMode
                ? 'bg-amber-600 border-amber-600 text-white'
                : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            {tr(lang, 'Flaga', 'Flag')}
          </button>
          <button
            type="button"
            onClick={() => reset(boardSize)}
            className="min-h-[32px] px-2.5 inline-flex items-center text-xs font-semibold rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        className="w-full rounded-2xl p-2 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 grid gap-1 select-none"
        style={{ gridTemplateColumns: `repeat(${boardSize}, minmax(0, 1fr))` }}
      >
        {grid.map((row, r) =>
          row.map((cell, c) => (
            <button
              key={`${r}-${c}`}
              type="button"
              onClick={() => revealCell(r, c)}
              onContextMenu={(e) => {
                e.preventDefault();
                toggleFlag(r, c);
              }}
              className={`aspect-square rounded-md flex items-center justify-center font-mono text-xs sm:text-sm font-bold transition-colors ${
                cell.revealed
                  ? cell.mine
                    ? disguise
                      ? 'bg-slate-800 text-white'
                      : 'bg-rose-600 text-white'
                    : 'bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800/80'
                  : 'bg-slate-200/90 dark:bg-zinc-800 hover:bg-slate-300 dark:hover:bg-zinc-700 border border-slate-300/60 dark:border-zinc-700/60'
              }`}
            >
              {cell.revealed ? (
                cell.mine ? (
                  '×'
                ) : cell.adjacent > 0 ? (
                  <span className={numColor(cell.adjacent)}>{cell.adjacent}</span>
                ) : (
                  ''
                )
              ) : cell.flagged ? (
                <Flag className={`h-3 w-3 ${disguise ? 'text-slate-700 dark:text-zinc-300' : 'text-amber-600 dark:text-amber-400'}`} />
              ) : (
                ''
              )}
            </button>
          )),
        )}
      </div>

      {(status === 'GAME_OVER' || status === 'VICTORY') && (
        <div className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {status === 'VICTORY'
              ? tr(lang, `Wygrana w ${elapsedSec}s!`, `Cleared in ${elapsedSec}s!`)
              : tr(lang, 'Trafiłeś na minę.', 'Hit a mine.')}
          </span>
          <button
            type="button"
            onClick={() => reset(boardSize)}
            className="min-h-[34px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            {tr(lang, 'Zagraj ponownie', 'Play Again')}
          </button>
        </div>
      )}
    </div>
  );
}

// ============================= GAME 4: BLOCK DROP (TETROMINO) =============================
const BD_COLS = 10;
const BD_ROWS = 18;
const TETROMINOES: Array<{ shape: number[][]; color: string }> = [
  { shape: [[1, 1, 1, 1]], color: '#0284c7' }, // I
  { shape: [[1, 1], [1, 1]], color: '#ca8a04' }, // O
  { shape: [[0, 1, 0], [1, 1, 1]], color: '#7c3aed' }, // T
  { shape: [[0, 1, 1], [1, 1, 0]], color: '#059669' }, // S
  { shape: [[1, 1, 0], [0, 1, 1]], color: '#dc2626' }, // Z
  { shape: [[1, 0, 0], [1, 1, 1]], color: '#2563eb' }, // J
  { shape: [[0, 0, 1], [1, 1, 1]], color: '#ea580c' }, // L
];

interface ActivePiece {
  shape: number[][];
  color: string;
  x: number;
  y: number;
}

function randomPiece(): ActivePiece {
  const def = TETROMINOES[Math.floor(Math.random() * TETROMINOES.length)];
  return {
    shape: def.shape.map((r) => [...r]),
    color: def.color,
    x: Math.floor((BD_COLS - def.shape[0].length) / 2),
    y: 0,
  };
}

function rotateMatrixCW(mat: number[][]): number[][] {
  return mat[0].map((_, c) => mat.map((row) => row[c]).reverse());
}

function createEmptyWell(): (string | null)[][] {
  return Array.from({ length: BD_ROWS }, () => Array.from({ length: BD_COLS }, () => null));
}

function collides(well: (string | null)[][], piece: ActivePiece, dx = 0, dy = 0, shape = piece.shape): boolean {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = piece.x + c + dx;
      const ny = piece.y + r + dy;
      if (nx < 0 || nx >= BD_COLS || ny >= BD_ROWS) return true;
      if (ny >= 0 && well[ny][nx] !== null) return true;
    }
  }
  return false;
}

function GameBlockDrop({
  lang,
  active,
  disguise,
  soundEnabled,
  bestScore,
  onNewBest,
}: {
  lang: AppLanguage;
  active: boolean;
  disguise: boolean;
  soundEnabled: boolean;
  bestScore: number;
  onNewBest: (score: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<GameStatus>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);

  const wellRef = useRef<(string | null)[][]>(createEmptyWell());
  const pieceRef = useRef<ActivePiece>(randomPiece());
  const nextRef = useRef<ActivePiece>(randomPiece());
  const scoreRef = useRef(0);
  const linesRef = useRef(0);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cell = canvas.width / BD_COLS;
    const isDark = document.documentElement.classList.contains('dark');

    ctx.fillStyle = isDark ? '#09090b' : '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.05)';
    for (let c = 1; c < BD_COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * cell, 0);
      ctx.lineTo(c * cell, canvas.height);
      ctx.stroke();
    }
    for (let r = 1; r < BD_ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * cell);
      ctx.lineTo(canvas.width, r * cell);
      ctx.stroke();
    }

    // Settled cells
    for (let r = 0; r < BD_ROWS; r++) {
      for (let c = 0; c < BD_COLS; c++) {
        const col = wellRef.current[r][c];
        if (!col) continue;
        ctx.fillStyle = disguise ? (isDark ? '#71717a' : '#64748b') : col;
        ctx.fillRect(c * cell + 1, r * cell + 1, cell - 2, cell - 2);
      }
    }

    // Ghost landing preview
    const piece = pieceRef.current;
    let ghostDy = 0;
    while (!collides(wellRef.current, piece, 0, ghostDy + 1)) ghostDy += 1;
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)';
    for (let r = 0; r < piece.shape.length; r++) {
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (!piece.shape[r][c]) continue;
        const gy = piece.y + r + ghostDy;
        if (gy >= 0) ctx.fillRect((piece.x + c) * cell + 2, gy * cell + 2, cell - 4, cell - 4);
      }
    }

    // Active piece
    ctx.fillStyle = disguise ? (isDark ? '#e4e4e7' : '#0f172a') : piece.color;
    for (let r = 0; r < piece.shape.length; r++) {
      for (let c = 0; c < piece.shape[r].length; c++) {
        if (!piece.shape[r][c]) continue;
        const py = piece.y + r;
        if (py >= 0) ctx.fillRect((piece.x + c) * cell + 1, py * cell + 1, cell - 2, cell - 2);
      }
    }
  }, [disguise]);

  const lockPiece = useCallback(() => {
    const well = wellRef.current.map((r) => [...r]);
    const p = pieceRef.current;
    for (let r = 0; r < p.shape.length; r++) {
      for (let c = 0; c < p.shape[r].length; c++) {
        if (!p.shape[r][c]) continue;
        const wy = p.y + r;
        if (wy < 0) {
          setStatus('GAME_OVER');
          return;
        }
        well[wy][p.x + c] = p.color;
      }
    }
    let cleared = 0;
    const kept = well.filter((row) => {
      const full = row.every((cell) => cell !== null);
      if (full) cleared += 1;
      return !full;
    });
    while (kept.length < BD_ROWS) {
      kept.unshift(Array.from({ length: BD_COLS }, () => null));
    }
    wellRef.current = kept;

    if (cleared > 0) {
      const pts = [0, 100, 300, 500, 800][cleared] || 800;
      scoreRef.current += pts;
      linesRef.current += cleared;
      setScore(scoreRef.current);
      setLines(linesRef.current);
      if (scoreRef.current > bestScore) onNewBest(scoreRef.current);
      playQuietTone(soundEnabled, 620, 70);
    }

    const spawned = nextRef.current;
    nextRef.current = randomPiece();
    pieceRef.current = spawned;
    if (collides(wellRef.current, spawned)) {
      setStatus('GAME_OVER');
      playQuietTone(soundEnabled, 180, 120);
    }
    draw();
  }, [bestScore, draw, onNewBest, soundEnabled]);

  const stepDown = useCallback(() => {
    if (!collides(wellRef.current, pieceRef.current, 0, 1)) {
      pieceRef.current = { ...pieceRef.current, y: pieceRef.current.y + 1 };
      draw();
    } else {
      lockPiece();
    }
  }, [draw, lockPiece]);

  const moveX = useCallback(
    (dx: number) => {
      if (status !== 'PLAYING') return;
      if (!collides(wellRef.current, pieceRef.current, dx, 0)) {
        pieceRef.current = { ...pieceRef.current, x: pieceRef.current.x + dx };
        draw();
      }
    },
    [draw, status],
  );

  const rotatePiece = useCallback(() => {
    if (status !== 'PLAYING') return;
    const rotated = rotateMatrixCW(pieceRef.current.shape);
    for (const kick of [0, -1, 1, -2, 2]) {
      if (!collides(wellRef.current, pieceRef.current, kick, 0, rotated)) {
        pieceRef.current = { ...pieceRef.current, x: pieceRef.current.x + kick, shape: rotated };
        playQuietTone(soundEnabled, 420, 30);
        draw();
        return;
      }
    }
  }, [draw, soundEnabled, status]);

  const hardDrop = useCallback(() => {
    if (status !== 'PLAYING') return;
    let dy = 0;
    while (!collides(wellRef.current, pieceRef.current, 0, dy + 1)) dy += 1;
    pieceRef.current = { ...pieceRef.current, y: pieceRef.current.y + dy };
    scoreRef.current += dy * 2;
    setScore(scoreRef.current);
    if (scoreRef.current > bestScore) onNewBest(scoreRef.current);
    lockPiece();
  }, [bestScore, lockPiece, onNewBest, status]);

  const startNew = useCallback(() => {
    wellRef.current = createEmptyWell();
    pieceRef.current = randomPiece();
    nextRef.current = randomPiece();
    scoreRef.current = 0;
    linesRef.current = 0;
    setScore(0);
    setLines(0);
    setStatus('PLAYING');
    draw();
  }, [draw]);

  useEffect(() => {
    if (!active && status === 'PLAYING') setStatus('PAUSED');
  }, [active, status]);

  useEffect(() => {
    draw();
  }, [draw, status]);

  useEffect(() => {
    if (!active || status !== 'PLAYING') return;
    const levelDelay = Math.max(140, 560 - Math.floor(lines / 5) * 45);
    const id = window.setInterval(stepDown, levelDelay);
    return () => window.clearInterval(id);
  }, [active, lines, status, stepDown]);

  const ensurePlaying = useCallback(() => {
    if (status === 'TITLE_MENU' || status === 'GAME_OVER') {
      startNew();
      return false;
    }
    if (status === 'PAUSED') {
      setStatus('PLAYING');
      return false;
    }
    return true;
  }, [startNew, status]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === ' ' || e.key === 'Enter') && status !== 'PLAYING') {
        e.preventDefault();
        if (status === 'PAUSED') setStatus('PLAYING');
        else startNew();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        if (ensurePlaying()) moveX(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        if (ensurePlaying()) moveX(1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (ensurePlaying()) stepDown();
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        if (ensurePlaying()) rotatePiece();
      } else if (e.key === ' ') {
        e.preventDefault();
        hardDrop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, ensurePlaying, hardDrop, moveX, rotatePiece, startNew, status, stepDown]);

  return (
    <div className="max-w-sm mx-auto space-y-3">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
        <div className="flex items-center gap-3">
          <span>
            {tr(lang, 'Wynik', 'Score')}: <strong>{score}</strong>
          </span>
          <span>
            {tr(lang, 'Linie', 'Lines')}: <strong>{lines}</strong>
          </span>
          <span className="text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Rekord', 'Best')}: {bestScore}
          </span>
        </div>
        {status === 'PLAYING' ? (
          <button
            type="button"
            onClick={() => setStatus('PAUSED')}
            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800"
          >
            <Pause className="h-3.5 w-3.5" />
          </button>
        ) : status === 'PAUSED' ? (
          <button
            type="button"
            onClick={() => setStatus('PLAYING')}
            className="min-h-[32px] px-2.5 rounded-lg bg-blue-600 text-white"
          >
            <Play className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="relative mx-auto w-[240px] sm:w-[260px] rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800">
        <canvas ref={canvasRef} width={240} height={432} className="w-full h-auto block" />
        {status !== 'PLAYING' && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center gap-3">
            <div className="text-lg font-bold text-white">
              {status === 'TITLE_MENU'
                ? 'Block Drop'
                : status === 'PAUSED'
                  ? tr(lang, 'Wstrzymano', 'Paused')
                  : tr(lang, 'Koniec gry', 'Game Over')}
            </div>
            {status === 'GAME_OVER' && (
              <div className="font-mono text-sm text-slate-200 tabular-nums">
                {tr(lang, 'Wynik', 'Score')}: {score}
              </div>
            )}
            <div className="flex items-center gap-2">
              {status === 'PAUSED' && (
                <button
                  type="button"
                  onClick={() => setStatus('PLAYING')}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                >
                  {tr(lang, 'Wznów', 'Resume')}
                </button>
              )}
              <button
                type="button"
                onClick={startNew}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                {status === 'TITLE_MENU'
                  ? tr(lang, 'Start gry', 'Start Game')
                  : tr(lang, 'Nowa gra', 'Play Again')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2 max-w-[260px] mx-auto">
        <button
          type="button"
          onClick={() => {
            if (ensurePlaying()) moveX(-1);
          }}
          aria-label="Left"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (ensurePlaying()) rotatePiece();
          }}
          aria-label="Rotate"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (ensurePlaying()) hardDrop();
          }}
          aria-label="Drop"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            if (ensurePlaying()) moveX(1);
          }}
          aria-label="Right"
          className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center"
        >
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// ============================= OVERLAY SHELL =============================
interface StealthArcadeOverlayProps {
  lang: AppLanguage;
  isOpen: boolean;
  settings: StealthArcadeSettings;
  onUpdateSettings: (patch: Partial<StealthArcadeSettings>) => void;
  onInstantHide: () => void;
}

export function StealthArcadeOverlay({
  lang,
  isOpen,
  settings,
  onUpdateSettings,
  onInstantHide,
}: StealthArcadeOverlayProps) {
  const [activeGame, setActiveGame] = useState<ArcadeGameId>('2048');
  const [scores, setScores] = useState<HighScores>(() => readScores());
  const overlayRef = useRef<HTMLDivElement | null>(null);

  // Move keyboard focus onto the overlay container on open or tab switch so Space/Enter never re-click header buttons
  useEffect(() => {
    if (!isOpen) return;
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && activeEl !== overlayRef.current) {
      activeEl.blur?.();
    }
    overlayRef.current?.focus({ preventScroll: true });
  }, [isOpen, activeGame]);

  const updateScore = useCallback((patch: Partial<HighScores>) => {
    setScores((prev) => {
      const next = { ...prev, ...patch };
      writeScores(next);
      return next;
    });
  }, []);

  // Kept mounted & hidden with CSS so pressing Boss Key hides in 0ms while preserving paused game state
  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      className={
        isOpen
          ? 'fixed inset-0 z-50 bg-slate-50 dark:bg-zinc-950 flex flex-col overflow-hidden outline-none'
          : 'hidden'
      }
      role="dialog"
      aria-modal={isOpen}
      aria-label={tr(lang, 'Ukryta strefa gier', 'Stealth Arcade')}
    >
      {/* Top Bar — Disguisable header with instant 0ms Boss Key button */}
      <header className="h-14 shrink-0 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Grid3X3 className="h-4 w-4 text-slate-600 dark:text-zinc-400 shrink-0" />
          <span className="text-sm font-bold text-slate-900 dark:text-zinc-50 truncate">
            {settings.disguiseMode
              ? tr(lang, 'Notatnik matrycowy', 'Grid Scratchpad')
              : tr(lang, 'Ukryta przerwa', 'Stealth Break')}
          </span>
          <span className="hidden sm:inline text-xs font-mono text-slate-400 dark:text-zinc-500">
            · {settings.bossKeyCode} {tr(lang, 'ukrywa natychmiast', 'hides instantly')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                hideTargetPage: settings.hideTargetPage === 'decoy' ? 2 : 'decoy',
              })
            }
            title={tr(
              lang,
              'Po wciśnięciu Esc otwórz realistyczną kartę z notatkami z lekcji',
              'Snap to a realistic Lesson Notes decoy sheet when Boss Key is pressed',
            )}
            className={`min-h-[36px] px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
              settings.hideTargetPage === 'decoy'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {settings.hideTargetPage === 'decoy'
                ? tr(lang, 'Decoy: Notatki', 'Decoy: Notes')
                : tr(lang, 'Decoy: Plan', 'Decoy: App')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ disguiseMode: !settings.disguiseMode })}
            title={tr(lang, 'Tryb kamuflażu (czarno-biały)', 'Monochrome disguise skin')}
            className={`min-h-[36px] px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
              settings.disguiseMode
                ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{tr(lang, 'Kamuflaż', 'Disguise')}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
            aria-label={settings.soundEnabled ? tr(lang, 'Wycisz', 'Mute') : tr(lang, 'Włącz dźwięk', 'Unmute')}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300"
          >
            {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          {/* Instant 0ms Panic Hide Button (especially handy on mobile) */}
          <button
            type="button"
            onClick={onInstantHide}
            className="min-h-[36px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{tr(lang, 'Nauka (Esc)', 'Study (Esc)')}</span>
          </button>
        </div>
      </header>

      {/* Game Picker Tabs */}
      <div className="shrink-0 border-b border-slate-200 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/80 px-4 py-2">
        <div className="max-w-3xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: '2048', label: '2048' },
              { id: 'snake', label: 'Snake' },
              { id: 'minesweeper', label: tr(lang, 'Saper', 'Minesweeper') },
              { id: 'blocks', label: 'Block Drop' },
              { id: 'connect4', label: tr(lang, '4 w rzędzie', 'Connect 4') },
              { id: 'flappy', label: 'Flappy Bell' },
              { id: 'solitaire', label: tr(lang, 'Pasjans', 'Solitaire') },
            ] as const
          ).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGame(g.id)}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeGame === g.id
                  ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                  : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Game Arena */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5">
        <div className={activeGame === '2048' ? 'block' : 'hidden'}>
          <Game2048
            lang={lang}
            active={isOpen && activeGame === '2048'}
            disguise={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            bestScore={scores.g2048}
            onNewBest={(v) => updateScore({ g2048: v })}
          />
        </div>
        <div className={activeGame === 'snake' ? 'block' : 'hidden'}>
          <GameSnake
            lang={lang}
            active={isOpen && activeGame === 'snake'}
            disguise={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            bestScore={scores.snake}
            onNewBest={(v) => updateScore({ snake: v })}
          />
        </div>
        <div className={activeGame === 'minesweeper' ? 'block' : 'hidden'}>
          <GameMinesweeper
            lang={lang}
            active={isOpen && activeGame === 'minesweeper'}
            disguise={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            bestSec={scores.minesweeperBestSec}
            onNewBestSec={(v) => updateScore({ minesweeperBestSec: v })}
          />
        </div>
        <div className={activeGame === 'blocks' ? 'block' : 'hidden'}>
          <GameBlockDrop
            lang={lang}
            active={isOpen && activeGame === 'blocks'}
            disguise={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            bestScore={scores.blocks}
            onNewBest={(v) => updateScore({ blocks: v })}
          />
        </div>
        {isOpen && activeGame === 'connect4' && (
          <GameConnect4
            lang={lang}
            disguiseMode={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            onPlayBeep={(freq, ms) => playQuietTone(settings.soundEnabled, freq, ms)}
            onReportBest={(_k, v) => updateScore({ connect4Wins: v })}
          />
        )}
        {isOpen && activeGame === 'flappy' && (
          <GameFlappyBell
            lang={lang}
            disguiseMode={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            onPlayBeep={(freq, ms) => playQuietTone(settings.soundEnabled, freq, ms)}
            onReportBest={(_k, v) => updateScore({ flappyBest: v })}
          />
        )}
        {isOpen && activeGame === 'solitaire' && (
          <GameSolitaire
            lang={lang}
            disguiseMode={settings.disguiseMode}
            soundEnabled={settings.soundEnabled}
            onPlayBeep={(freq, ms) => playQuietTone(settings.soundEnabled, freq, ms)}
            onReportBest={(_k, v) => updateScore({ solitaireWins: v })}
          />
        )}
      </div>
    </div>
  );
}
