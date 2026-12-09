import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Flame,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  AppLanguage,
  DailyHabit,
  FocusSessionLog,
  GradeEntry,
  HabitCategory,
  HomeworkItem,
  LessonSlot,
  LuckyNumberInfo,
  OneOffTask,
  OralTrackerRecord,
  PersonalTimeBlock,
  SchoolTest,
  WeeklyReviewEntry,
} from '../types';
import { getStarterHabits } from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import { parseYmd } from '../utils/packingEngine';
import { computeHabitStreak, getLast7Dates } from '../utils/studentOsEngines';
import {
  buildWorkloadRadarDays,
  computeFocusStreaks,
  type WorkloadRadarDay,
} from '../utils/studyEngines';
import { ExamRevisionSchedulerCard } from './ExamRevisionSchedulerCard';
import { OralRadarCard } from './OralRadarCard';

interface StudyRadarTabProps {
  lang: AppLanguage;
  todayYmd: string;
  weekStartYmd: string;
  subjects?: string[];
  timetable: LessonSlot[];
  personalBlocks?: PersonalTimeBlock[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  oneOffTasks: OneOffTask[];
  focusLogs: FocusSessionLog[];
  weeklyReviews: WeeklyReviewEntry[];
  habits: DailyHabit[];
  grades?: GradeEntry[];
  oralTrackers?: Record<string, OralTrackerRecord>;
  luckyNumber?: LuckyNumberInfo | null;
  diaryNumber?: number;
  onSaveOralTrackers?: (trackers: Record<string, OralTrackerRecord>) => void;
  onSaveHabits: (habits: DailyHabit[]) => void;
  onSaveWeeklyReview: (entry: WeeklyReviewEntry) => void;
  onApplyRevisionTasks?: (tasks: OneOffTask[]) => void;
  onClearRevisionTasks?: () => void;
  onOpenDayInToday: (dateYmd: string) => void;
}

const WEEKDAY_PL = ['Nd', 'Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb'];
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatShortDay(ymd: string, lang: AppLanguage): { weekday: string; dayNum: string } {
  const d = parseYmd(ymd);
  const dow = d.getDay();
  return {
    weekday: lang === 'en' ? WEEKDAY_EN[dow] : WEEKDAY_PL[dow],
    dayNum: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`,
  };
}

export function StudyRadarTab({
  lang,
  todayYmd,
  weekStartYmd,
  subjects = [],
  timetable,
  personalBlocks = [],
  tests,
  homework,
  oneOffTasks,
  focusLogs,
  weeklyReviews,
  habits,
  grades = [],
  oralTrackers = {},
  luckyNumber,
  diaryNumber,
  onSaveOralTrackers,
  onSaveHabits,
  onSaveWeeklyReview,
  onApplyRevisionTasks,
  onClearRevisionTasks,
  onOpenDayInToday,
}: StudyRadarTabProps) {
  const [showHabitForm, setShowHabitForm] = useState(false);
  const [newHabitTitle, setNewHabitTitle] = useState('');
  const [newHabitCategory, setNewHabitCategory] = useState<HabitCategory>('study');
  const [newHabitTarget, setNewHabitTarget] = useState(5);

  const last7Dates = useMemo(() => getLast7Dates(todayYmd), [todayYmd]);
  const activeHabits = useMemo(() => habits.filter((h) => !h.archived), [habits]);

  const toggleHabitDate = (habitId: string, ymd: string) => {
    onSaveHabits(
      habits.map((h) => {
        if (h.id !== habitId) return h;
        const exists = h.completedDates.includes(ymd);
        return {
          ...h,
          completedDates: exists
            ? h.completedDates.filter((d) => d !== ymd)
            : [...h.completedDates, ymd].sort(),
        };
      }),
    );
  };

  const handleAddHabit = (e: FormEvent) => {
    e.preventDefault();
    const title = newHabitTitle.trim();
    if (!title) return;
    const created: DailyHabit = {
      id: `hab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      category: newHabitCategory,
      targetDaysPerWeek: Math.max(1, Math.min(7, newHabitTarget)),
      completedDates: [],
    };
    onSaveHabits([...habits, created]);
    setNewHabitTitle('');
    setShowHabitForm(false);
  };
  const radarDays = useMemo(
    () => buildWorkloadRadarDays(todayYmd, 14, tests, homework, oneOffTasks),
    [todayYmd, tests, homework, oneOffTasks],
  );

  const streakStats = useMemo(
    () => computeFocusStreaks(focusLogs, todayYmd),
    [focusLogs, todayYmd],
  );

  const peakDay = useMemo<WorkloadRadarDay | null>(() => {
    let best: WorkloadRadarDay | null = null;
    for (const d of radarDays) {
      if (d.score > 0 && (!best || d.score > best.score)) {
        best = d;
      }
    }
    return best;
  }, [radarDays]);

  const existingThisWeek = useMemo(
    () => weeklyReviews.find((r) => r.weekStart === weekStartYmd) ?? null,
    [weeklyReviews, weekStartYmd],
  );

  const [wins, setWins] = useState(existingThisWeek?.wins ?? '');
  const [focusNextWeek, setFocusNextWeek] = useState(existingThisWeek?.focusNextWeek ?? '');
  const [energyRating, setEnergyRating] = useState<1 | 2 | 3 | 4 | 5>(
    existingThisWeek?.energyRating ?? 4,
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setWins(existingThisWeek?.wins ?? '');
    setFocusNextWeek(existingThisWeek?.focusNextWeek ?? '');
    setEnergyRating(existingThisWeek?.energyRating ?? 4);
  }, [existingThisWeek?.id, existingThisWeek?.completedAt]);

  const handleSaveReview = (e: FormEvent) => {
    e.preventDefault();
    if (!wins.trim() && !focusNextWeek.trim()) return;
    const entry: WeeklyReviewEntry = {
      id: existingThisWeek?.id ?? `wr-${weekStartYmd}`,
      weekStart: weekStartYmd,
      completedAt: new Date().toISOString(),
      wins: wins.trim(),
      focusNextWeek: focusNextWeek.trim(),
      energyRating,
    };
    onSaveWeeklyReview(entry);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const levelClasses = (level: WorkloadRadarDay['level']) => {
    switch (level) {
      case 'critical':
        return 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200';
      case 'heavy':
        return 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200';
      case 'moderate':
        return 'border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200';
      default:
        return 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300';
    }
  };

  const levelLabel = (level: WorkloadRadarDay['level']) => {
    switch (level) {
      case 'critical':
        return tr(lang, 'Szczyt', 'Peak');
      case 'heavy':
        return tr(lang, 'Ciężki', 'Heavy');
      case 'moderate':
        return tr(lang, 'Średni', 'Busy');
      default:
        return tr(lang, 'Spokojny', 'Light');
    }
  };

  const existingRevisionCount = useMemo(
    () => oneOffTasks.filter((t) => t.sourceTag === 'revision-plan' && !t.completed).length,
    [oneOffTasks],
  );

  return (
    <div className="space-y-5">
      {/* Oral Questioning Radar & Semester NP Tracker */}
      {onSaveOralTrackers && (
        <OralRadarCard
          lang={lang}
          todayYmd={todayYmd}
          subjects={subjects}
          timetable={timetable}
          grades={grades}
          oralTrackers={oralTrackers}
          luckyNumber={luckyNumber}
          diaryNumber={diaryNumber}
          onSaveOralTrackers={onSaveOralTrackers}
        />
      )}

      {/* Smart Auto Exam Study Scheduler */}
      {onApplyRevisionTasks && onClearRevisionTasks && (
        <ExamRevisionSchedulerCard
          lang={lang}
          todayYmd={todayYmd}
          tests={tests}
          timetable={timetable}
          personalBlocks={personalBlocks}
          existingRevisionCount={existingRevisionCount}
          onApplyRevisionTasks={onApplyRevisionTasks}
          onClearRevisionTasks={onClearRevisionTasks}
        />
      )}

      {/* Streak & Focus KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            {tr(lang, 'Aktualna seria', 'Current Streak')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {streakStats.currentStreak}{' '}
            <span className="text-xs font-sans font-medium text-slate-500 dark:text-zinc-400">
              {tr(lang, 'dni', 'days')}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-zinc-400">
            <Trophy className="w-3.5 h-3.5 text-sky-500" />
            {tr(lang, 'Najlepsza seria', 'Best Streak')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {streakStats.bestStreak}{' '}
            <span className="text-xs font-sans font-medium text-slate-500 dark:text-zinc-400">
              {tr(lang, 'dni', 'days')}
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Skupienie dziś', 'Focus Today')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {streakStats.todayMinutes}{' '}
            <span className="text-xs font-sans font-medium text-slate-500 dark:text-zinc-400">
              min
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Ostatnie 7 dni', 'Last 7 Days')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {streakStats.weekMinutes}{' '}
            <span className="text-xs font-sans font-medium text-slate-500 dark:text-zinc-400">
              min
            </span>
          </div>
        </div>
      </div>

      {/* 7-Day Focus Activity Bar */}
      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {tr(lang, 'Aktywność skupienia (7 dni)', 'Focus Activity (Last 7 Days)')}
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-zinc-400">
            {streakStats.totalSessions} {tr(lang, 'sesji łącznie', 'sessions total')}
          </span>
        </div>
        <div className="grid grid-cols-7 gap-2">
          {streakStats.last7Days.map((d) => {
            const { weekday, dayNum } = formatShortDay(d.date, lang);
            const heightPct = Math.min(100, Math.max(d.minutes > 0 ? 18 : 6, (d.minutes / 60) * 100));
            return (
              <div key={d.date} className="flex flex-col items-center gap-1.5">
                <div className="h-14 w-full max-w-[36px] rounded-md bg-slate-100 dark:bg-zinc-800 flex items-end overflow-hidden">
                  <div
                    className={`w-full rounded-t-sm transition-all ${
                      d.active ? 'bg-sky-600 dark:bg-sky-500' : 'bg-slate-200 dark:bg-zinc-700'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                  {weekday}
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-500">
                  {d.minutes > 0 ? `${d.minutes}m` : dayNum}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Daily Habits 7-Day Matrix */}
      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              {tr(lang, 'Codzienne nawyki ucznia', 'Daily Student Habits')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Małe codzienne kroki budują formę na sprawdziany i egzaminy',
                'Small daily check-ins that compound across the school term',
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeHabits.length === 0 && (
              <button
                type="button"
                onClick={() => onSaveHabits(getStarterHabits(lang))}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                {tr(lang, 'Wczytaj gotowe nawyki', 'Load starter habits')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHabitForm((v) => !v)}
              className="min-h-[36px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Nowy nawyk', 'New habit')}</span>
            </button>
          </div>
        </div>

        {showHabitForm && (
          <form
            onSubmit={handleAddHabit}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800"
          >
            <input
              type="text"
              value={newHabitTitle}
              onChange={(e) => setNewHabitTitle(e.target.value)}
              placeholder={tr(lang, 'np. 15 min słówek z angielskiego', 'e.g. 15 min English vocab')}
              className="sm:col-span-6 min-h-[40px] px-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
            />
            <select
              value={newHabitCategory}
              onChange={(e) => setNewHabitCategory(e.target.value as HabitCategory)}
              className="sm:col-span-2 min-h-[40px] px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-800 dark:text-zinc-200"
            >
              <option value="study">{tr(lang, 'Nauka', 'Study')}</option>
              <option value="health">{tr(lang, 'Zdrowie', 'Health')}</option>
              <option value="routine">{tr(lang, 'Rutyna', 'Routine')}</option>
            </select>
            <select
              value={newHabitTarget}
              onChange={(e) => setNewHabitTarget(Number(e.target.value))}
              className="sm:col-span-2 min-h-[40px] px-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
            >
              {[3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  {d}x / {tr(lang, 'tydz.', 'wk')}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
            >
              {tr(lang, 'Dodaj', 'Add')}
            </button>
          </form>
        )}

        {activeHabits.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
            {tr(
              lang,
              'Brak nawyków — kliknij „Wczytaj gotowe nawyki” lub dodaj własny.',
              'No habits yet — click "Load starter habits" or create your own.',
            )}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[520px] space-y-2">
              <div className="grid grid-cols-12 items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-zinc-500 px-1">
                <div className="col-span-5">{tr(lang, 'Nawyk', 'Habit')}</div>
                {last7Dates.map((d) => {
                  const { weekday } = formatShortDay(d, lang);
                  const isToday = d === todayYmd;
                  return (
                    <div
                      key={d}
                      className={`col-span-1 text-center ${
                        isToday ? 'text-blue-600 dark:text-blue-400 font-bold' : ''
                      }`}
                    >
                      {weekday}
                    </div>
                  );
                })}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
                {activeHabits.map((habit) => {
                  const streak = computeHabitStreak(habit, todayYmd);
                  const weekHits = last7Dates.filter((d) => habit.completedDates.includes(d)).length;
                  return (
                    <div key={habit.id} className="grid grid-cols-12 items-center gap-1 py-2 px-1">
                      <div className="col-span-5 pr-2 min-w-0 flex items-center justify-between gap-1">
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {habit.title}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {weekHits}/{habit.targetDaysPerWeek} {tr(lang, 'tydz.', 'wk')} ·{' '}
                            {tr(lang, 'seria', 'streak')} {streak}d
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSaveHabits(habits.filter((h) => h.id !== habit.id))}
                          aria-label={tr(lang, 'Usuń nawyk', 'Delete habit')}
                          className="text-slate-300 dark:text-zinc-600 hover:text-rose-500 p-1 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {last7Dates.map((d) => {
                        const checked = habit.completedDates.includes(d);
                        return (
                          <div key={d} className="col-span-1 flex justify-center">
                            <button
                              type="button"
                              onClick={() => toggleHabitDate(habit.id, d)}
                              aria-label={`${habit.title} ${d}`}
                              className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                                checked
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 hover:border-blue-500 text-transparent'
                              }`}
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 14-Day Workload Radar */}
      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {tr(lang, '14-dniowy radar obciążenia', '14-Day Workload Radar')}
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(
                lang,
                'Kliknij dowolny dzień, aby otworzyć go na karcie Dziś i zaplanować naukę wcześniej.',
                'Tap any day to open it in Today and start prepping before crunch days hit.',
              )}
            </p>
          </div>
          {peakDay && (peakDay.level === 'heavy' || peakDay.level === 'critical') && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {tr(
                lang,
                `Najcięższy dzień: ${formatShortDay(peakDay.date, lang).weekday} ${formatShortDay(peakDay.date, lang).dayNum}`,
                `Peak day: ${formatShortDay(peakDay.date, lang).weekday} ${formatShortDay(peakDay.date, lang).dayNum}`,
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
          {radarDays.map((day) => {
            const { weekday, dayNum } = formatShortDay(day.date, lang);
            const isToday = day.date === todayYmd;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => onOpenDayInToday(day.date)}
                title={day.highlights.join(' · ') || tr(lang, 'Brak terminów', 'Clear day')}
                className={`min-h-[86px] rounded-lg border p-2.5 text-left flex flex-col justify-between transition-colors hover:border-sky-500 dark:hover:border-sky-400 ${levelClasses(
                  day.level,
                )} ${isToday ? 'ring-2 ring-sky-500/60' : ''}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">
                    {weekday}{' '}
                    <span className="font-mono font-normal opacity-80">{dayNum}</span>
                  </span>
                  {isToday && (
                    <span className="text-[10px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                      {tr(lang, 'Dziś', 'Now')}
                    </span>
                  )}
                </div>

                <div className="space-y-0.5 mt-1">
                  <div className="text-[11px] font-semibold">{levelLabel(day.level)}</div>
                  <div className="text-[11px] font-mono opacity-85">
                    {day.examCount > 0 && `${day.examCount} ${tr(lang, 'spr', 'ex')}`}
                    {day.examCount > 0 && (day.homeworkCount > 0 || day.taskCount > 0) && ' · '}
                    {day.homeworkCount > 0 && `${day.homeworkCount} ${tr(lang, 'pd', 'hw')}`}
                    {day.homeworkCount > 0 && day.taskCount > 0 && ' · '}
                    {day.taskCount > 0 && `${day.taskCount} ${tr(lang, 'zad', 't')}`}
                    {day.examCount === 0 && day.homeworkCount === 0 && day.taskCount === 0 && '—'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2-Minute Weekly Review */}
      <form
        onSubmit={handleSaveReview}
        className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <NotebookPen className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {tr(lang, '2-minutowy przegląd tygodnia', '2-Minute Weekly Review')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {tr(lang, `Tydzień od ${weekStartYmd}`, `Week of ${weekStartYmd}`)}
              </p>
            </div>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              {tr(lang, 'Zapisano', 'Saved')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              {tr(lang, 'Co poszło dobrze w tym tygodniu?', 'What went well this week?')}
            </label>
            <textarea
              rows={2}
              value={wins}
              onChange={(e) => setWins(e.target.value)}
              placeholder={tr(
                lang,
                'np. Udało się przygotować do matematyki 3 dni wcześniej...',
                'e.g. Prepped for math 3 days early...',
              )}
              className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-2.5 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              {tr(lang, 'Priorytet #1 na kolejny tydzień', '#1 Focus for next week')}
            </label>
            <textarea
              rows={2}
              value={focusNextWeek}
              onChange={(e) => setFocusNextWeek(e.target.value)}
              placeholder={tr(
                lang,
                'np. Poprawić kartkówkę z chemii i 20 min fiszek dziennie...',
                'e.g. Retake chemistry quiz and 20 min of daily flashcards...',
              )}
              className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-2.5 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              {tr(lang, 'Energia (1–5):', 'Energy (1–5):')}
            </span>
            <div className="flex items-center gap-1">
              {([1, 2, 3, 4, 5] as const).map((rating) => (
                <button
                  key={rating}
                  type="button"
                  onClick={() => setEnergyRating(rating)}
                  className={`min-h-[36px] min-w-[36px] rounded-lg text-xs font-mono font-bold border transition-colors ${
                    energyRating === rating
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {rating}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="min-h-[42px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            {tr(lang, 'Zapisz przegląd', 'Save Review')}
          </button>
        </div>

        {weeklyReviews.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Poprzednie przeglądy', 'Recent Reviews')}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {weeklyReviews.slice(0, 4).map((r) => (
                <div key={r.id} className="py-2 text-xs space-y-0.5">
                  <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400">
                    <span className="font-mono">{r.weekStart}</span>
                    <span className="font-mono">
                      {tr(lang, 'Energia', 'Energy')}: {r.energyRating}/5
                    </span>
                  </div>
                  {r.wins && (
                    <p className="text-slate-800 dark:text-zinc-200">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {tr(lang, 'Plus:', 'Win:')}{' '}
                      </span>
                      {r.wins}
                    </p>
                  )}
                  {r.focusNextWeek && (
                    <p className="text-slate-700 dark:text-zinc-300">
                      <span className="font-semibold text-sky-700 dark:text-sky-400">
                        {tr(lang, 'Cel:', 'Focus:')}{' '}
                      </span>
                      {r.focusNextWeek}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
