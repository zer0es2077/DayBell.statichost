import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AppLanguage,
  FocusLaunchContext,
  FocusSessionLog,
  HomeworkItem,
  OneOffTask,
  SchoolTest,
} from '../types';
import { tr } from '../utils/i18n';
import { isSkippedOptional } from '../utils/librusClassifier';
import { FocusAudioEngine, type FocusNoiseKind } from '../utils/studyEngines';

interface StudyFocusTabProps {
  lang: AppLanguage;
  todayYmd: string;
  tests: SchoolTest[];
  homework: HomeworkItem[];
  oneOffTasks: OneOffTask[];
  focusLogs: FocusSessionLog[];
  launchContext: FocusLaunchContext | null;
  onClearLaunchContext: () => void;
  onLogFocusSession: (entry: Omit<FocusSessionLog, 'id' | 'completedAt'>) => void;
  onCompleteLinkedTask?: (
    toggleType: 'homework' | 'study' | 'oneoff' | 'project-milestone',
    entityId: string,
  ) => void;
}

type FocusPreset = { id: string; label: string; workMin: number; breakMin: number };

const PRESETS: FocusPreset[] = [
  { id: 'classic', label: '25 / 5', workMin: 25, breakMin: 5 },
  { id: 'deep', label: '50 / 10', workMin: 50, breakMin: 10 },
  { id: 'sprint', label: '15 / 3', workMin: 15, breakMin: 3 },
];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function StudyFocusTab({
  lang,
  todayYmd,
  tests,
  homework,
  oneOffTasks,
  focusLogs,
  launchContext,
  onClearLaunchContext,
  onLogFocusSession,
  onCompleteLinkedTask,
}: StudyFocusTabProps) {
  const [presetId, setPresetId] = useState<string>('classic');
  const [phase, setPhase] = useState<'work' | 'break'>('work');
  const [secondsLeft, setSecondsLeft] = useState<number>(25 * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [noiseKind, setNoiseKind] = useState<FocusNoiseKind>('off');
  const [volume, setVolume] = useState<number>(0.28);
  const [selectedTaskKey, setSelectedTaskKey] = useState<string>('');
  const [justFinishedMinutes, setJustFinishedMinutes] = useState<number | null>(null);

  const audioRef = useRef<FocusAudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new FocusAudioEngine();
  }

  const activePreset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const phaseDurationSec = (phase === 'work' ? activePreset.workMin : activePreset.breakMin) * 60;

  const taskOptions = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      subject?: string;
      toggleType?: 'homework' | 'study' | 'oneoff' | 'project-milestone';
      toggleEntityId?: string;
    }> = [];

    if (launchContext) {
      items.push({
        key: 'launch-ctx',
        label: launchContext.label,
        subject: launchContext.subject,
        toggleType: launchContext.toggleType,
        toggleEntityId: launchContext.toggleEntityId,
      });
    }

    for (const hw of homework) {
      if (hw.completed || isSkippedOptional(hw)) continue;
      items.push({
        key: `hw:${hw.id}`,
        label: `${hw.subject}: ${hw.title}`,
        subject: hw.subject,
        toggleType: 'homework',
        toggleEntityId: hw.id,
      });
    }
    for (const test of tests) {
      if (isSkippedOptional(test) || test.date < todayYmd) continue;
      items.push({
        key: `test:${test.id}`,
        label: `${tr(lang, 'Nauka do:', 'Study for:')} ${test.subject} — ${test.title}`,
        subject: test.subject,
      });
    }
    for (const task of oneOffTasks) {
      if (task.completed || isSkippedOptional(task)) continue;
      items.push({
        key: `task:${task.id}`,
        label: task.title,
        toggleType: 'oneoff',
        toggleEntityId: task.id,
      });
    }
    return items.slice(0, 20);
  }, [launchContext, homework, tests, oneOffTasks, todayYmd, lang]);

  useEffect(() => {
    if (launchContext) {
      setSelectedTaskKey('launch-ctx');
      setPhase('work');
      setSecondsLeft(activePreset.workMin * 60);
      setJustFinishedMinutes(null);
    }
  }, [launchContext, activePreset.workMin]);

  const activeTask = taskOptions.find((t) => t.key === selectedTaskKey) ?? null;

  // Pure 1-second countdown tick
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  // Handle phase completion side effects outside of state updater
  useEffect(() => {
    if (!running || secondsLeft > 0) return;
    setRunning(false);
    audioRef.current?.stop();
    audioRef.current?.playBellChime();
    if (phase === 'work') {
      onLogFocusSession({
        date: todayYmd,
        minutes: activePreset.workMin,
        subject: activeTask?.subject,
        taskLabel: activeTask?.label,
      });
      setJustFinishedMinutes(activePreset.workMin);
      setPhase('break');
      setSecondsLeft(activePreset.breakMin * 60);
    } else {
      setPhase('work');
      setSecondsLeft(activePreset.workMin * 60);
    }
  }, [running, secondsLeft, phase, activePreset, todayYmd, activeTask, onLogFocusSession]);

  // Sync Web Audio soundscape with running state
  useEffect(() => {
    const engine = audioRef.current;
    if (!engine) return;
    if (running && phase === 'work' && noiseKind !== 'off') {
      engine.start(noiseKind, volume);
    } else {
      engine.stop();
    }
  }, [running, phase, noiseKind, volume]);

  useEffect(() => {
    const engine = audioRef.current;
    return () => {
      engine?.stop();
    };
  }, []);

  const handleSelectPreset = (nextId: string) => {
    const preset = PRESETS.find((p) => p.id === nextId) ?? PRESETS[0];
    setPresetId(nextId);
    setRunning(false);
    setPhase('work');
    setSecondsLeft(preset.workMin * 60);
    setJustFinishedMinutes(null);
  };

  const handleReset = () => {
    setRunning(false);
    setSecondsLeft(phaseDurationSec);
  };

  const handleSkipPhase = () => {
    setRunning(false);
    if (phase === 'work') {
      const elapsedMin = Math.round((phaseDurationSec - secondsLeft) / 60);
      if (elapsedMin >= 5) {
        onLogFocusSession({
          date: todayYmd,
          minutes: elapsedMin,
          subject: activeTask?.subject,
          taskLabel: activeTask?.label,
        });
        setJustFinishedMinutes(elapsedMin);
      }
      setPhase('break');
      setSecondsLeft(activePreset.breakMin * 60);
    } else {
      setPhase('work');
      setSecondsLeft(activePreset.workMin * 60);
    }
  };

  const progress = Math.max(0, Math.min(1, 1 - secondsLeft / Math.max(1, phaseDurationSec)));
  const radius = 94;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const allTodayLogs = useMemo(
    () => focusLogs.filter((l) => l.date === todayYmd),
    [focusLogs, todayYmd],
  );
  const todayLogs = useMemo(() => allTodayLogs.slice(0, 8), [allTodayLogs]);
  const todayTotalMinutes = useMemo(
    () => allTodayLogs.reduce((sum, l) => sum + l.minutes, 0),
    [allTodayLogs],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Timer Column */}
      <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
              {phase === 'work'
                ? tr(lang, 'Sesja skupienia', 'Focus Session')
                : tr(lang, 'Krótka przerwa', 'Short Break')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(
                lang,
                'Wybierz rytm pracy i zadanie — czas automatycznie zasili Twoją serię nauki.',
                'Pick a rhythm and optional task — completed sessions automatically extend your streak.',
              )}
            </p>
          </div>

          <div
            role="group"
            aria-label={tr(lang, 'Tryb stopera', 'Timer presets')}
            className="flex items-center p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl"
          >
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p.id)}
                className={`px-3 min-h-[36px] text-xs font-mono font-semibold tabular-nums rounded-lg transition-colors whitespace-nowrap ${
                  presetId === p.id
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Linked Task Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Nad czym pracujesz?', 'Working on')}
          </label>
          <select
            value={selectedTaskKey}
            onChange={(e) => {
              setSelectedTaskKey(e.target.value);
              if (e.target.value !== 'launch-ctx' && launchContext) {
                onClearLaunchContext();
              }
            }}
            className="w-full min-h-[44px] px-3.5 text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
          >
            <option value="">{tr(lang, 'Dowolna nauka (bez przypisanego zadania)', 'Open focus session (no specific task)')}</option>
            {taskOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Circular Progress Timer */}
        <div className="flex flex-col items-center justify-center py-2">
          <div className="relative h-56 w-56 flex items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 220 220" aria-hidden="true">
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                strokeWidth="8"
                className="stroke-slate-100 dark:stroke-zinc-800"
              />
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className={
                  phase === 'work'
                    ? 'stroke-blue-600 dark:stroke-blue-500 transition-[stroke-dashoffset] duration-500'
                    : 'stroke-emerald-500 transition-[stroke-dashoffset] duration-500'
                }
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-5xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-zinc-50">
                {formatClock(secondsLeft)}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 mt-1.5">
                {phase === 'work'
                  ? tr(lang, 'Skupienie', 'Focus')
                  : tr(lang, 'Przerwa', 'Break')}{' '}
                · {activePreset.label} min
              </span>
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex items-center gap-3 mt-5">
            <button
              type="button"
              onClick={handleReset}
              aria-label={tr(lang, 'Resetuj', 'Reset timer')}
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setJustFinishedMinutes(null);
                setRunning((v) => !v);
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] min-w-[152px] px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors"
            >
              {running ? (
                <>
                  <Pause className="h-4 w-4" />
                  <span>{tr(lang, 'Pauza', 'Pause')}</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>{tr(lang, 'Start', 'Start')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSkipPhase}
              aria-label={tr(lang, 'Następna faza', 'Next phase')}
              title={tr(lang, 'Przejdź do przerwy / zapisz ukończone minuty', 'Skip phase / log elapsed minutes')}
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Session Completed Callout with 1-tap Task Check-off */}
        {justFinishedMinutes !== null && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-medium text-emerald-900 dark:text-emerald-200">
              {tr(
                lang,
                `Zapisano ${justFinishedMinutes} min skupienia do dzisiejszej serii!`,
                `Logged ${justFinishedMinutes} min of focus to today's streak!`,
              )}
            </div>
            {activeTask?.toggleType && activeTask?.toggleEntityId && onCompleteLinkedTask && (
              <button
                type="button"
                onClick={() => {
                  onCompleteLinkedTask(activeTask.toggleType!, activeTask.toggleEntityId!);
                  setJustFinishedMinutes(null);
                  setSelectedTaskKey('');
                  onClearLaunchContext();
                }}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{tr(lang, 'Odhacz zadanie', 'Mark task done')}</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Right Column: Offline Ambient Soundscapes + Today's Focus Log */}
      <div className="lg:col-span-5 space-y-5">
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Dźwięki w tle (offline)', 'Focus Soundscapes (Offline)')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {tr(
                  lang,
                  'Generowane lokalnie w przeglądarce — zero zużycia internetu.',
                  'Synthesized locally via Web Audio — zero bandwidth, works offline.',
                )}
              </p>
            </div>
            {noiseKind === 'off' ? (
              <VolumeX className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['off', tr(lang, 'Cisza', 'Silent')],
                ['brown', tr(lang, 'Szum brązowy', 'Brown Noise')],
                ['rain', tr(lang, 'Delikatny deszcz', 'Soft Rain')],
                ['lofi', tr(lang, 'Ciepły akord', 'Warm Drone')],
              ] as Array<[FocusNoiseKind, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setNoiseKind(k)}
                className={`min-h-[44px] px-3 text-xs font-semibold rounded-xl border transition-colors ${
                  noiseKind === k
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {noiseKind !== 'off' && (
            <label className="block space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>{tr(lang, 'Głośność', 'Volume')}</span>
                <span className="font-mono tabular-nums">{Math.round(volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.7}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
          )}
        </section>

        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Dzisiejsze sesje', "Today's Focus")}
            </h3>
            <span className="font-mono text-xs font-semibold tabular-nums text-blue-600 dark:text-blue-400">
              {todayTotalMinutes} min
            </span>
          </div>

          {todayLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400 py-3">
              {tr(
                lang,
                'Brak ukończonych sesji dzisiaj. Uruchom stoper, aby rozpocząć.',
                'No completed sessions today yet. Hit Start to begin.',
              )}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {todayLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {log.taskLabel || log.subject || tr(lang, 'Sesja skupienia', 'Focus session')}
                    </div>
                    <div className="text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                      {new Date(log.completedAt).toLocaleTimeString(lang === 'pl' ? 'pl-PL' : 'en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                    +{log.minutes} min
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
