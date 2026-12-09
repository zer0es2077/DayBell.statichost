import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  Undo2,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';

export interface Wave2GameProps {
  lang: AppLanguage;
  disguiseMode: boolean;
  soundEnabled: boolean;
  onPlayBeep: (freq: number, ms?: number) => void;
  onReportBest?: (gameKey: string, score: number) => void;
}

// ============================================================================
// 1. CONNECT 4 VS CPU (7x6 Tactical Minimax AI)
// ============================================================================

const C4_ROWS = 6;
const C4_COLS = 7;
type C4Cell = 0 | 1 | 2; // 1 = Player, 2 = CPU

function createEmptyC4(): C4Cell[][] {
  return Array.from({ length: C4_ROWS }, () => Array<C4Cell>(C4_COLS).fill(0));
}

function getDropRow(board: C4Cell[][], col: number): number {
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) return r;
  }
  return -1;
}

function findC4Winner(board: C4Cell[][]): { winner: C4Cell; line: Array<[number, number]> } | null {
  const dirs: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (p === 0) continue;
      for (const [dr, dc] of dirs) {
        const line: Array<[number, number]> = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr >= 0 && nr < C4_ROWS && nc >= 0 && nc < C4_COLS && board[nr][nc] === p) {
            line.push([nr, nc]);
          } else {
            break;
          }
        }
        if (line.length === 4) {
          return { winner: p, line };
        }
      }
    }
  }
  return null;
}

function isC4Full(board: C4Cell[][]): boolean {
  return board[0].every((cell) => cell !== 0);
}

function scoreWindow(window: C4Cell[], piece: C4Cell): number {
  const opp: C4Cell = piece === 2 ? 1 : 2;
  let pCount = 0;
  let oCount = 0;
  let empty = 0;
  for (const v of window) {
    if (v === piece) pCount++;
    else if (v === opp) oCount++;
    else empty++;
  }
  if (pCount === 4) return 1000;
  if (pCount === 3 && empty === 1) return 12;
  if (pCount === 2 && empty === 2) return 3;
  if (oCount === 3 && empty === 1) return -16;
  return 0;
}

function evaluateC4(board: C4Cell[][], piece: C4Cell): number {
  let score = 0;
  const centerCol = Math.floor(C4_COLS / 2);
  for (let r = 0; r < C4_ROWS; r++) {
    if (board[r][centerCol] === piece) score += 4;
  }
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c <= C4_COLS - 4; c++) {
      score += scoreWindow([board[r][c], board[r][c + 1], board[r][c + 2], board[r][c + 3]], piece);
    }
  }
  for (let c = 0; c < C4_COLS; c++) {
    for (let r = 0; r <= C4_ROWS - 4; r++) {
      score += scoreWindow([board[r][c], board[r + 1][c], board[r + 2][c], board[r + 3][c]], piece);
    }
  }
  for (let r = 0; r <= C4_ROWS - 4; r++) {
    for (let c = 0; c <= C4_COLS - 4; c++) {
      score += scoreWindow([board[r][c], board[r + 1][c + 1], board[r + 2][c + 2], board[r + 3][c + 3]], piece);
      score += scoreWindow([board[r + 3][c], board[r + 2][c + 1], board[r + 1][c + 2], board[r][c + 3]], piece);
    }
  }
  return score;
}

function chooseCpuColumn(board: C4Cell[][], smart: boolean): number {
  const validCols: number[] = [];
  for (let c = 0; c < C4_COLS; c++) {
    if (getDropRow(board, c) >= 0) validCols.push(c);
  }
  if (validCols.length === 0) return -1;

  // Immediate win check
  for (const c of validCols) {
    const r = getDropRow(board, c);
    board[r][c] = 2;
    const win = findC4Winner(board)?.winner === 2;
    board[r][c] = 0;
    if (win) return c;
  }

  // Immediate block check
  for (const c of validCols) {
    const r = getDropRow(board, c);
    board[r][c] = 1;
    const oppWin = findC4Winner(board)?.winner === 1;
    board[r][c] = 0;
    if (oppWin && (smart || Math.random() < 0.65)) return c;
  }

  if (!smart) {
    return validCols[Math.floor(Math.random() * validCols.length)];
  }

  // 3-ply alpha-beta minimax for crisp smart play
  const minimax = (depth: number, alpha: number, beta: number, maximizing: boolean): number => {
    const res = findC4Winner(board);
    if (res?.winner === 2) return 10000 + depth;
    if (res?.winner === 1) return -10000 - depth;
    if (isC4Full(board) || depth === 0) return evaluateC4(board, 2);

    const cols = [3, 2, 4, 1, 5, 0, 6].filter((c) => getDropRow(board, c) >= 0);
    if (maximizing) {
      let best = -Infinity;
      for (const c of cols) {
        const r = getDropRow(board, c);
        board[r][c] = 2;
        const val = minimax(depth - 1, alpha, beta, false);
        board[r][c] = 0;
        best = Math.max(best, val);
        alpha = Math.max(alpha, val);
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const c of cols) {
        const r = getDropRow(board, c);
        board[r][c] = 1;
        const val = minimax(depth - 1, alpha, beta, true);
        board[r][c] = 0;
        best = Math.min(best, val);
        beta = Math.min(beta, val);
        if (beta <= alpha) break;
      }
      return best;
    }
  };

  let bestCol = validCols[0];
  let bestVal = -Infinity;
  for (const c of [3, 2, 4, 1, 5, 0, 6]) {
    const r = getDropRow(board, c);
    if (r < 0) continue;
    board[r][c] = 2;
    const val = minimax(3, -Infinity, Infinity, false);
    board[r][c] = 0;
    if (val > bestVal) {
      bestVal = val;
      bestCol = c;
    }
  }
  return bestCol;
}

export function GameConnect4({
  lang,
  disguiseMode,
  onPlayBeep,
  onReportBest,
}: Wave2GameProps) {
  const [board, setBoard] = useState<C4Cell[][]>(() => createEmptyC4());
  const [turn, setTurn] = useState<'player' | 'cpu'>('player');
  const [difficulty, setDifficulty] = useState<'easy' | 'smart'>('smart');
  const [winner, setWinner] = useState<C4Cell | 'draw' | null>(null);
  const [winLine, setWinLine] = useState<Array<[number, number]>>([]);
  const [wins, setWins] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('daybell_c4_wins_v1') || '0') || 0;
    } catch {
      return 0;
    }
  });
  const cpuTimerRef = useRef<number | null>(null);

  const resetGame = useCallback(() => {
    if (cpuTimerRef.current) {
      window.clearTimeout(cpuTimerRef.current);
      cpuTimerRef.current = null;
    }
    setBoard(createEmptyC4());
    setTurn('player');
    setWinner(null);
    setWinLine([]);
  }, []);

  useEffect(() => {
    return () => {
      if (cpuTimerRef.current) window.clearTimeout(cpuTimerRef.current);
    };
  }, []);

  const dropInColumn = useCallback(
    (col: number) => {
      if (winner !== null || turn !== 'player') return;
      const row = getDropRow(board, col);
      if (row < 0) return;

      const next = board.map((r) => [...r]);
      next[row][col] = 1;
      setBoard(next);
      onPlayBeep(440, 45);

      const res = findC4Winner(next);
      if (res) {
        setWinner(1);
        setWinLine(res.line);
        const nextWins = wins + 1;
        setWins(nextWins);
        try {
          localStorage.setItem('daybell_c4_wins_v1', String(nextWins));
        } catch {
          // ignore
        }
        onReportBest?.('connect4', nextWins);
        onPlayBeep(660, 140);
        return;
      }
      if (isC4Full(next)) {
        setWinner('draw');
        return;
      }

      setTurn('cpu');
      cpuTimerRef.current = window.setTimeout(() => {
        const clone = next.map((r) => [...r]);
        const cpuCol = chooseCpuColumn(clone, difficulty === 'smart');
        if (cpuCol < 0) {
          setWinner('draw');
          setTurn('player');
          return;
        }
        const cpuRow = getDropRow(clone, cpuCol);
        clone[cpuRow][cpuCol] = 2;
        setBoard(clone);
        onPlayBeep(330, 45);

        const cpuRes = findC4Winner(clone);
        if (cpuRes) {
          setWinner(2);
          setWinLine(cpuRes.line);
          onPlayBeep(210, 140);
        } else if (isC4Full(clone)) {
          setWinner('draw');
        }
        setTurn('player');
      }, 460);
    },
    [board, difficulty, onPlayBeep, onReportBest, turn, winner, wins],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '7') {
        e.preventDefault();
        dropInColumn(Number(e.key) - 1);
      } else if ((e.key === 'r' || e.key === 'R') && winner !== null) {
        e.preventDefault();
        resetGame();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dropInColumn, resetGame, winner]);

  const winSet = new Set(winLine.map(([r, c]) => `${r}-${c}`));

  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span className="font-semibold text-slate-900 dark:text-zinc-100">
            {winner === 1
              ? tr(lang, 'Wygrana!', 'You Win!')
              : winner === 2
                ? tr(lang, 'CPU wygrywa', 'CPU Wins')
                : winner === 'draw'
                  ? tr(lang, 'Remis', 'Draw')
                  : turn === 'cpu'
                    ? tr(lang, 'Ruch CPU...', 'CPU thinking...')
                    : tr(lang, 'Twój ruch (1–7)', 'Your turn (1–7)')}
          </span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Wygrane:', 'Wins:')} <strong className="text-slate-900 dark:text-zinc-100">{wins}</strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setDifficulty((d) => (d === 'smart' ? 'easy' : 'smart'));
              resetGame();
            }}
            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
          >
            <Bot className="w-3.5 h-3.5" />
            {difficulty === 'smart' ? tr(lang, 'CPU: Trudny', 'CPU: Smart') : tr(lang, 'CPU: Łatwy', 'CPU: Easy')}
          </button>
          <button
            type="button"
            onClick={resetGame}
            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr(lang, 'Nowa', 'Reset')}
          </button>
        </div>
      </div>

      {/* Column Drop Triggers */}
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: C4_COLS }, (_, col) => {
          const canDrop = winner === null && turn === 'player' && getDropRow(board, col) >= 0;
          return (
            <button
              key={`col-${col}`}
              type="button"
              disabled={!canDrop}
              onClick={() => dropInColumn(col)}
              className="min-h-[34px] rounded-lg border border-slate-200 dark:border-zinc-700 hover:border-sky-500 disabled:opacity-35 text-xs font-mono font-bold text-slate-600 dark:text-zinc-300 transition-colors"
            >
              {col + 1}
            </button>
          );
        })}
      </div>

      {/* 7x6 Board */}
      <div
        className={`rounded-2xl p-2.5 grid grid-cols-7 gap-1.5 border ${
          disguiseMode
            ? 'bg-slate-200 dark:bg-zinc-900 border-slate-300 dark:border-zinc-700'
            : 'bg-slate-800 dark:bg-zinc-900 border-slate-700 dark:border-zinc-700'
        }`}
      >
        {board.map((row, r) =>
          row.map((cell, c) => {
            const isWinCell = winSet.has(`${r}-${c}`);
            let discCls = disguiseMode
              ? 'bg-white dark:bg-zinc-950 border border-slate-300 dark:border-zinc-700'
              : 'bg-slate-900/90 dark:bg-zinc-950 border border-slate-700';

            if (cell === 1) {
              discCls = disguiseMode
                ? 'bg-slate-900 dark:bg-zinc-100 border-2 border-slate-900 dark:border-zinc-100'
                : 'bg-sky-500 border-2 border-sky-300';
            } else if (cell === 2) {
              discCls = disguiseMode
                ? 'bg-slate-400 dark:bg-zinc-500 border-2 border-slate-500'
                : 'bg-amber-400 border-2 border-amber-200';
            }

            return (
              <button
                key={`${r}-${c}`}
                type="button"
                aria-label={`Column ${c + 1}`}
                disabled={winner !== null || turn !== 'player'}
                onClick={() => dropInColumn(c)}
                className="aspect-square flex items-center justify-center rounded-lg focus:outline-none"
              >
                <span
                  className={`w-full h-full rounded-full transition-transform duration-150 ${discCls} ${
                    isWinCell ? 'ring-2 ring-emerald-400 scale-105' : ''
                  }`}
                />
              </button>
            );
          }),
        )}
      </div>

      {winner !== null && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={resetGame}
            className="min-h-[42px] px-5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" />
            {tr(lang, 'Zagraj ponownie', 'Play Again')}
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. FLAPPY BELL (60fps Canvas Side-Scroller)
// ============================================================================

interface Pipe {
  x: number;
  gapY: number;
  passed: boolean;
}

const FB_W = 360;
const FB_H = 420;
const FB_GAP = 122;
const FB_PIPE_W = 50;

export function GameFlappyBell({
  lang,
  disguiseMode,
  onPlayBeep,
  onReportBest,
}: Wave2GameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [gameState, setGameState] = useState<'TITLE_MENU' | 'PLAYING' | 'GAME_OVER'>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('daybell_flappy_best_v1') || '0') || 0;
    } catch {
      return 0;
    }
  });

  const stateRef = useRef({
    mode: 'TITLE_MENU' as 'TITLE_MENU' | 'PLAYING' | 'GAME_OVER',
    birdY: FB_H * 0.45,
    birdV: 0,
    pipes: [] as Pipe[],
    score: 0,
    best,
    lastTime: 0,
    spawnTimer: 0,
  });

  stateRef.current.best = best;

  const resetAndFlap = useCallback(
    (startImmediately = true) => {
      const s = stateRef.current;
      s.birdY = FB_H * 0.45;
      s.birdV = startImmediately ? -310 : 0;
      s.pipes = [];
      s.score = 0;
      s.spawnTimer = 0.6;
      s.lastTime = performance.now();
      s.mode = startImmediately ? 'PLAYING' : 'TITLE_MENU';
      setScore(0);
      setGameState(s.mode);
      if (startImmediately) onPlayBeep(520, 35);
    },
    [onPlayBeep],
  );

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (s.mode === 'TITLE_MENU' || s.mode === 'GAME_OVER') {
      resetAndFlap(true);
      return;
    }
    s.birdV = -315;
    onPlayBeep(520, 30);
  }, [onPlayBeep, resetAndFlap]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        flap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flap]);

  useEffect(() => {
    let rafId = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = FB_W * dpr;
    canvas.height = FB_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const draw = (now: number) => {
      const s = stateRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - (s.lastTime || now)) / 1000));
      s.lastTime = now;

      if (s.mode === 'PLAYING') {
        s.birdV += 880 * dt;
        s.birdY += s.birdV * dt;

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          s.spawnTimer = 1.48;
          const minGapY = 84;
          const maxGapY = FB_H - 84 - FB_GAP;
          s.pipes.push({
            x: FB_W + 24,
            gapY: minGapY + Math.random() * (maxGapY - minGapY),
            passed: false,
          });
        }

        const birdX = 88;
        const birdR = 13;

        for (const p of s.pipes) {
          p.x -= 155 * dt;
          if (!p.passed && p.x + FB_PIPE_W < birdX) {
            p.passed = true;
            s.score += 1;
            setScore(s.score);
            onPlayBeep(740, 40);
            if (s.score > s.best) {
              s.best = s.score;
              setBest(s.score);
              try {
                localStorage.setItem('daybell_flappy_best_v1', String(s.score));
              } catch {
                // ignore
              }
              onReportBest?.('flappy', s.score);
            }
          }

          // Collision check
          const withinX = birdX + birdR > p.x && birdX - birdR < p.x + FB_PIPE_W;
          const hitTop = birdYOut(s.birdY - birdR < p.gapY);
          const hitBottom = birdYOut(s.birdY + birdR > p.gapY + FB_GAP);
          if (withinX && (hitTop || hitBottom)) {
            s.mode = 'GAME_OVER';
            setGameState('GAME_OVER');
            onPlayBeep(190, 140);
          }
        }

        s.pipes = s.pipes.filter((p) => p.x + FB_PIPE_W > -20);

        if (s.birdY - birdR < 0 || s.birdY + birdR > FB_H - 18) {
          s.mode = 'GAME_OVER';
          setGameState('GAME_OVER');
          onPlayBeep(190, 140);
        }
      }

      // Render arena
      ctx.fillStyle = disguiseMode ? '#f8fafc' : '#0f172a';
      ctx.fillRect(0, 0, FB_W, FB_H);

      // Subtle ruled notebook grid when disguise mode is on
      if (disguiseMode) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        for (let y = 28; y < FB_H; y += 28) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(FB_W, y);
          ctx.stroke();
        }
      }

      // Pipes
      for (const p of s.pipes) {
        ctx.fillStyle = disguiseMode ? '#64748b' : '#334155';
        ctx.fillRect(p.x, 0, FB_PIPE_W, p.gapY);
        ctx.fillRect(p.x, p.gapY + FB_GAP, FB_PIPE_W, FB_H - (p.gapY + FB_GAP) - 18);

        ctx.fillStyle = disguiseMode ? '#475569' : '#0284c7';
        ctx.fillRect(p.x - 3, p.gapY - 12, FB_PIPE_W + 6, 12);
        ctx.fillRect(p.x - 3, p.gapY + FB_GAP, FB_PIPE_W + 6, 12);
      }

      // Ground bar
      ctx.fillStyle = disguiseMode ? '#cbd5e1' : '#1e293b';
      ctx.fillRect(0, FB_H - 18, FB_W, 18);

      // Bell Avatar
      const bx = 88;
      const by = s.mode === 'TITLE_MENU' ? FB_H * 0.45 + Math.sin(now / 260) * 8 : s.birdY;
      ctx.save();
      ctx.translate(bx, by);
      const tilt = s.mode === 'PLAYING' ? Math.max(-0.45, Math.min(0.85, s.birdV / 460)) : 0;
      ctx.rotate(tilt);

      ctx.fillStyle = disguiseMode ? '#0f172a' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, -2, 12, Math.PI, 0);
      ctx.lineTo(14, 9);
      ctx.lineTo(-14, 9);
      ctx.closePath();
      ctx.fill();

      // Clapper
      ctx.fillStyle = disguiseMode ? '#475569' : '#fde68a';
      ctx.beginPath();
      ctx.arc(0, 11, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [disguiseMode, onPlayBeep, onReportBest]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-full max-w-[360px] flex items-center justify-between text-xs font-mono tabular-nums">
        <span className="text-slate-600 dark:text-zinc-300">
          {tr(lang, 'Wynik:', 'Score:')}{' '}
          <strong className="text-slate-900 dark:text-zinc-50 text-sm">{score}</strong>
        </span>
        <span className="text-slate-500 dark:text-zinc-400">
          {tr(lang, 'Rekord:', 'Best:')}{' '}
          <strong className="text-slate-900 dark:text-zinc-100">{best}</strong>
        </span>
      </div>

      <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-800 touch-none select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            e.preventDefault();
            flap();
          }}
          className="block w-[320px] sm:w-[360px] h-auto cursor-pointer"
        />

        {gameState !== 'PLAYING' && (
          <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center p-5 text-center gap-3">
            <div className="text-base font-bold text-white">
              {gameState === 'GAME_OVER'
                ? tr(lang, `Koniec gry · ${score} pkt`, `Game Over · ${score} pts`)
                : tr(lang, 'Flappy Bell', 'Flappy Bell')}
            </div>
            <p className="text-xs text-slate-200 max-w-[220px]">
              {tr(
                lang,
                'Stuknij ekran lub naciśnij Spację / Strzałkę w górę, aby omijać filary.',
                'Tap or press Space / Up Arrow to hop between pillars.',
              )}
            </p>
            <button
              type="button"
              onClick={flap}
              className="min-h-[42px] px-5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {gameState === 'GAME_OVER'
                ? tr(lang, 'Jeszcze raz', 'Play Again')
                : tr(lang, 'Start', 'Start Game')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function birdYOut(cond: boolean): boolean {
  return cond;
}

// ============================================================================
// 3. KLONDIKE SOLITAIRE (Draw-1, Tap-to-Move, Undo & Auto-Complete)
// ============================================================================

type Suit = 'S' | 'H' | 'D' | 'C';
interface SolCard {
  id: string;
  suit: Suit;
  rank: number; // 1 = A .. 13 = K
  faceUp: boolean;
}

interface SolState {
  stock: SolCard[];
  waste: SolCard[];
  foundations: [SolCard[], SolCard[], SolCard[], SolCard[]];
  tableau: SolCard[][];
  moves: number;
}

const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_ORDER: Suit[] = ['S', 'H', 'D', 'C'];

function isRedSuit(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

function rankLabel(rank: number): string {
  if (rank === 1) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  return String(rank);
}

function dealSolitaire(): SolState {
  const deck: SolCard[] = [];
  for (const suit of SUIT_ORDER) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: `${suit}${rank}`, suit, rank, faceUp: false });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const tableau: SolCard[][] = [];
  let cursor = 0;
  for (let col = 0; col < 7; col++) {
    const pile: SolCard[] = [];
    for (let k = 0; k <= col; k++) {
      const card = { ...deck[cursor++], faceUp: k === col };
      pile.push(card);
    }
    tableau.push(pile);
  }
  const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));
  return {
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
    moves: 0,
  };
}

function cloneSol(s: SolState): SolState {
  return {
    stock: s.stock.map((c) => ({ ...c })),
    waste: s.waste.map((c) => ({ ...c })),
    foundations: [
      s.foundations[0].map((c) => ({ ...c })),
      s.foundations[1].map((c) => ({ ...c })),
      s.foundations[2].map((c) => ({ ...c })),
      s.foundations[3].map((c) => ({ ...c })),
    ],
    tableau: s.tableau.map((col) => col.map((c) => ({ ...c }))),
    moves: s.moves,
  };
}

function canPlaceOnFoundation(card: SolCard, pile: SolCard[]): boolean {
  if (pile.length === 0) return card.rank === 1;
  const top = pile[pile.length - 1];
  return top.suit === card.suit && card.rank === top.rank + 1;
}

function canPlaceOnTableau(card: SolCard, pile: SolCard[]): boolean {
  if (pile.length === 0) return card.rank === 13;
  const top = pile[pile.length - 1];
  if (!top.faceUp) return false;
  return isRedSuit(card.suit) !== isRedSuit(top.suit) && card.rank === top.rank - 1;
}

type SolSelection =
  | { zone: 'waste' }
  | { zone: 'tableau'; col: number; cardIndex: number }
  | null;

export function GameSolitaire({
  lang,
  disguiseMode,
  onPlayBeep,
  onReportBest,
}: Wave2GameProps) {
  const [state, setState] = useState<SolState>(() => dealSolitaire());
  const [history, setHistory] = useState<SolState[]>([]);
  const [selected, setSelected] = useState<SolSelection>(null);
  const [wins, setWins] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('daybell_solitaire_wins_v1') || '0') || 0;
    } catch {
      return 0;
    }
  });

  const isWon = state.foundations.every((f) => f.length === 13);
  const allRevealed =
    state.stock.length === 0 &&
    state.waste.length === 0 &&
    state.tableau.every((col) => col.every((c) => c.faceUp));

  const commit = (next: SolState) => {
    setHistory((h) => [...h.slice(-24), cloneSol(state)]);
    setState(next);
    setSelected(null);
    if (next.foundations.every((f) => f.length === 13)) {
      const nextWins = wins + 1;
      setWins(nextWins);
      try {
        localStorage.setItem('daybell_solitaire_wins_v1', String(nextWins));
      } catch {
        // ignore
      }
      onReportBest?.('solitaire', nextWins);
      onPlayBeep(720, 160);
    } else {
      onPlayBeep(460, 28);
    }
  };

  const handleDrawStock = () => {
    const next = cloneSol(state);
    if (next.stock.length > 0) {
      const drawn = next.stock.pop()!;
      drawn.faceUp = true;
      next.waste.push(drawn);
      next.moves += 1;
      commit(next);
    } else if (next.waste.length > 0) {
      next.stock = next.waste.reverse().map((c) => ({ ...c, faceUp: false }));
      next.waste = [];
      next.moves += 1;
      commit(next);
    }
  };

  const tryAutoMoveToFoundation = (src: SolSelection): boolean => {
    if (!src) return false;
    const next = cloneSol(state);
    let card: SolCard | undefined;
    if (src.zone === 'waste') {
      card = next.waste[next.waste.length - 1];
    } else if (src.zone === 'tableau') {
      const pile = next.tableau[src.col];
      if (src.cardIndex !== pile.length - 1) return false;
      card = pile[pile.length - 1];
    }
    if (!card) return false;

    for (let f = 0; f < 4; f++) {
      if (canPlaceOnFoundation(card, next.foundations[f])) {
        if (src.zone === 'waste') {
          next.waste.pop();
        } else {
          next.tableau[src.col].pop();
          const remaining = next.tableau[src.col];
          if (remaining.length > 0) remaining[remaining.length - 1].faceUp = true;
        }
        next.foundations[f].push(card);
        next.moves += 1;
        commit(next);
        return true;
      }
    }
    return false;
  };

  const handleClickFoundation = (fIdx: number) => {
    if (!selected) return;
    const next = cloneSol(state);
    let card: SolCard | undefined;
    if (selected.zone === 'waste') {
      card = next.waste[next.waste.length - 1];
    } else {
      const col = next.tableau[selected.col];
      if (selected.cardIndex !== col.length - 1) {
        setSelected(null);
        return;
      }
      card = col[col.length - 1];
    }
    if (card && canPlaceOnFoundation(card, next.foundations[fIdx])) {
      if (selected.zone === 'waste') {
        next.waste.pop();
      } else {
        next.tableau[selected.col].pop();
        const rem = next.tableau[selected.col];
        if (rem.length > 0) rem[rem.length - 1].faceUp = true;
      }
      next.foundations[fIdx].push(card);
      next.moves += 1;
      commit(next);
    } else {
      setSelected(null);
    }
  };

  const handleClickTableau = (colIdx: number, cardIdx: number) => {
    const pile = state.tableau[colIdx];
    const clickedCard = cardIdx >= 0 ? pile[cardIdx] : undefined;

    if (selected) {
      // Clicking same selected card tries auto-foundation
      if (selected.zone === 'tableau' && selected.col === colIdx && selected.cardIndex === cardIdx) {
        if (!tryAutoMoveToFoundation(selected)) setSelected(null);
        return;
      }

      const next = cloneSol(state);
      let movingCards: SolCard[] = [];
      if (selected.zone === 'waste') {
        const top = next.waste[next.waste.length - 1];
        if (top) movingCards = [top];
      } else if (selected.zone === 'tableau' && selected.col !== colIdx) {
        movingCards = next.tableau[selected.col].slice(selected.cardIndex);
      }

      if (movingCards.length > 0 && canPlaceOnTableau(movingCards[0], next.tableau[colIdx])) {
        if (selected.zone === 'waste') {
          next.waste.pop();
        } else {
          next.tableau[selected.col].splice(selected.cardIndex);
          const rem = next.tableau[selected.col];
          if (rem.length > 0) rem[rem.length - 1].faceUp = true;
        }
        next.tableau[colIdx].push(...movingCards);
        next.moves += 1;
        commit(next);
        return;
      }
    }

    if (clickedCard && clickedCard.faceUp) {
      setSelected({ zone: 'tableau', col: colIdx, cardIndex: cardIdx });
    } else {
      setSelected(null);
    }
  };

  const handleAutoComplete = () => {
    const next = cloneSol(state);
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let col = 0; col < 7; col++) {
        const pile = next.tableau[col];
        if (pile.length === 0) continue;
        const top = pile[pile.length - 1];
        for (let f = 0; f < 4; f++) {
          if (canPlaceOnFoundation(top, next.foundations[f])) {
            pile.pop();
            next.foundations[f].push(top);
            next.moves += 1;
            progressed = true;
            break;
          }
        }
      }
    }
    commit(next);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    setState(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setSelected(null);
  };

  const handleNewDeal = () => {
    setState(dealSolitaire());
    setHistory([]);
    setSelected(null);
  };

  const cardTextCls = (suit: Suit) => {
    if (disguiseMode) {
      return isRedSuit(suit) ? 'text-slate-600 dark:text-zinc-300' : 'text-slate-950 dark:text-zinc-50';
    }
    return isRedSuit(suit) ? 'text-rose-600' : 'text-slate-900';
  };

  return (
    <div className="max-w-2xl mx-auto space-y-3.5 select-none">
      {/* Top HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-mono tabular-nums text-slate-600 dark:text-zinc-300">
          <span>
            {tr(lang, 'Ruchy:', 'Moves:')}{' '}
            <strong className="text-slate-900 dark:text-zinc-50">{state.moves}</strong>
          </span>
          <span className="text-slate-400">·</span>
          <span>
            {tr(lang, 'Wygrane:', 'Wins:')}{' '}
            <strong className="text-slate-900 dark:text-zinc-50">{wins}</strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {allRevealed && !isWon && (
            <button
              type="button"
              onClick={handleAutoComplete}
              className="min-h-[34px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {tr(lang, 'Dokończ', 'Auto-Finish')}
            </button>
          )}
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleUndo}
            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 disabled:opacity-35 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
          >
            <Undo2 className="w-3.5 h-3.5" />
            {tr(lang, 'Cofnij', 'Undo')}
          </button>
          <button
            type="button"
            onClick={handleNewDeal}
            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr(lang, 'Nowe rozdanie', 'New Deal')}
          </button>
        </div>
      </div>

      {/* Table Surface */}
      <div
        className={`rounded-2xl p-3 sm:p-4 border space-y-4 ${
          disguiseMode
            ? 'bg-slate-100 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800'
            : 'bg-emerald-950/90 border-emerald-900'
        }`}
      >
        {/* Top Row: Stock + Waste + 4 Foundations */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {/* Stock */}
          <button
            type="button"
            onClick={handleDrawStock}
            aria-label={tr(lang, 'Dobierz kartę', 'Draw card')}
            className={`aspect-[5/7] rounded-lg border flex flex-col items-center justify-center text-xs font-mono font-bold transition-colors ${
              state.stock.length > 0
                ? disguiseMode
                  ? 'bg-slate-300 dark:bg-zinc-800 border-slate-400 dark:border-zinc-700 text-slate-800 dark:text-zinc-200'
                  : 'bg-sky-800 border-sky-600 text-sky-100'
                : 'border-dashed border-slate-400/50 text-slate-400'
            }`}
          >
            {state.stock.length > 0 ? state.stock.length : '↻'}
          </button>

          {/* Waste */}
          {(() => {
            const topWaste = state.waste[state.waste.length - 1];
            const isSel = selected?.zone === 'waste';
            return (
              <button
                type="button"
                disabled={!topWaste}
                onClick={() => {
                  if (!topWaste) return;
                  if (isSel) {
                    if (!tryAutoMoveToFoundation({ zone: 'waste' })) setSelected(null);
                  } else {
                    setSelected({ zone: 'waste' });
                  }
                }}
                className={`aspect-[5/7] rounded-lg border flex flex-col items-center justify-between p-1 sm:p-1.5 transition-transform ${
                  topWaste
                    ? `bg-white border-slate-300 ${cardTextCls(topWaste.suit)} ${
                        isSel ? 'ring-2 ring-sky-500 -translate-y-0.5' : ''
                      }`
                    : 'border-dashed border-slate-400/40'
                }`}
              >
                {topWaste ? (
                  <>
                    <span className="self-start text-[11px] sm:text-xs font-bold leading-none">
                      {rankLabel(topWaste.rank)}
                    </span>
                    <span className="text-base sm:text-lg leading-none">{SUIT_SYMBOL[topWaste.suit]}</span>
                    <span className="self-end text-[10px] leading-none opacity-60">
                      {rankLabel(topWaste.rank)}
                    </span>
                  </>
                ) : null}
              </button>
            );
          })()}

          <div />

          {/* 4 Foundations */}
          {state.foundations.map((pile, fIdx) => {
            const top = pile[pile.length - 1];
            return (
              <button
                key={`f-${fIdx}`}
                type="button"
                onClick={() => handleClickFoundation(fIdx)}
                className={`aspect-[5/7] rounded-lg border flex flex-col items-center justify-center p-1 transition-colors ${
                  top
                    ? `bg-white border-slate-300 ${cardTextCls(top.suit)}`
                    : 'border-dashed border-white/25 text-white/40 dark:text-zinc-500'
                }`}
              >
                {top ? (
                  <>
                    <span className="text-xs font-bold leading-none">{rankLabel(top.rank)}</span>
                    <span className="text-base sm:text-lg leading-none mt-0.5">
                      {SUIT_SYMBOL[top.suit]}
                    </span>
                  </>
                ) : (
                  <span className="text-sm font-bold">{SUIT_SYMBOL[SUIT_ORDER[fIdx]]}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* 7 Tableau Columns */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 min-h-[240px]">
          {state.tableau.map((pile, colIdx) => (
            <div key={`tab-${colIdx}`} className="relative flex flex-col">
              {pile.length === 0 ? (
                <button
                  type="button"
                  onClick={() => handleClickTableau(colIdx, -1)}
                  className="aspect-[5/7] w-full rounded-lg border border-dashed border-white/25 text-[10px] text-white/35 flex items-center justify-center"
                >
                  K
                </button>
              ) : (
                pile.map((card, cIdx) => {
                  const isSel =
                    selected?.zone === 'tableau' &&
                    selected.col === colIdx &&
                    cIdx >= selected.cardIndex;
                  const marginTop = cIdx === 0 ? 0 : card.faceUp ? -26 : -34;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => handleClickTableau(colIdx, cIdx)}
                      style={{ marginTop: cIdx === 0 ? 0 : `${marginTop}px` }}
                      className={`w-full aspect-[5/7] rounded-lg border px-1 py-1 flex flex-col justify-between text-left transition-transform ${
                        card.faceUp
                          ? `bg-white border-slate-300 shadow-xs ${cardTextCls(card.suit)} ${
                              isSel ? 'ring-2 ring-sky-500 z-10' : ''
                            }`
                          : disguiseMode
                            ? 'bg-slate-300 dark:bg-zinc-800 border-slate-400 dark:border-zinc-700'
                            : 'bg-sky-800 border-sky-600'
                      }`}
                    >
                      {card.faceUp ? (
                        <>
                          <div className="flex items-center justify-between w-full text-[10px] sm:text-xs font-bold leading-none">
                            <span>{rankLabel(card.rank)}</span>
                            <span>{SUIT_SYMBOL[card.suit]}</span>
                          </div>
                          <div className="text-center text-sm sm:text-base leading-none opacity-85">
                            {SUIT_SYMBOL[card.suit]}
                          </div>
                        </>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          ))}
        </div>
      </div>

      {isWon && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
            <Trophy className="w-4 h-4" />
            {tr(lang, `Pasjans ułożony w ${state.moves} ruchach!`, `Solitaire won in ${state.moves} moves!`)}
          </span>
          <button
            type="button"
            onClick={handleNewDeal}
            className="min-h-[34px] px-3 rounded-lg bg-emerald-600 text-white font-semibold"
          >
            {tr(lang, 'Zagraj ponownie', 'Play Again')}
          </button>
        </div>
      )}
    </div>
  );
}
