import { useMemo, useState } from 'react';
import { CalendarPlus, Check, Clock, Sparkles, Trash2 } from 'lucide-react';
import type {
  AppLanguage,
  LessonSlot,
  OneOffTask,
  PersonalTimeBlock,
  RevisionIntensity,
  SchoolTest,
} from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate, formatWeekdayShort } from '../utils/packingEngine';
import {
  generateExamRevisionPlan,
  revisionBlocksToOneOffTasks,
} from '../utils/revisionScheduler';

interface ExamRevisionSchedulerCardProps {
  lang: AppLanguage;
  todayYmd: string;
  tests: SchoolTest[];
  timetable: LessonSlot[];
  personalBlocks?: PersonalTimeBlock[];
  existingRevisionCount: number;
  onApplyRevisionTasks: (tasks: OneOffTask[]) => void;
  onClearRevisionTasks: () => void;
}

export function ExamRevisionSchedulerCard({
  lang,
  todayYmd,
  tests,
  timetable,
  personalBlocks = [],
  existingRevisionCount,
  onApplyRevisionTasks,
  onClearRevisionTasks,
}: ExamRevisionSchedulerCardProps) {
  const [intensity, setIntensity] = useState<RevisionIntensity>('balanced');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [appliedNotice, setAppliedNotice] = useState(false);

  const upcomingTests = useMemo(() => {
    return tests
      .filter((t) => !(t.isOptional && t.optionalDecision === 'skipped') && t.date > todayYmd)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
  }, [tests, todayYmd]);

  const selectedIds = useMemo(() => {
    const s = new Set<string>();
    upcomingTests.forEach((t) => {
      if (!excludedIds.has(t.id)) s.add(t.id);
    });
    return s;
  }, [excludedIds, upcomingTests]);

  const previewBlocks = useMemo(
    () =>
      generateExamRevisionPlan({
        todayYmd,
        tests: upcomingTests,
        timetable,
        personalBlocks,
        intensity,
        selectedTestIds: selectedIds,
        lang,
      }),
    [intensity, lang, personalBlocks, selectedIds, timetable, todayYmd, upcomingTests],
  );

  const groupedByDay = useMemo(() => {
    const map = new Map<string, typeof previewBlocks>();
    for (const block of previewBlocks) {
      const list = map.get(block.targetDate) ?? [];
      list.push(block);
      map.set(block.targetDate, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [previewBlocks]);

  const toggleExam = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAppliedNotice(false);
  };

  const handleApply = () => {
    const tasks = revisionBlocksToOneOffTasks(previewBlocks, lang);
    onApplyRevisionTasks(tasks);
    setAppliedNotice(true);
    window.setTimeout(() => setAppliedNotice(false), 3500);
  };

  return (
    <section className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{tr(lang, 'Auto-Planer Powtórek do Sprawdzianów', 'Smart Exam Study Scheduler')}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {tr(
              lang,
              'Rozkłada krótkie bloki nauki na Twoje wolne popołudnia po lekcjach, bez zakuwania na ostatnią chwilę.',
              'Spreads bite-sized revision sessions across your free afternoons after school dismissal.',
            )}
          </p>
        </div>

        <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg shrink-0">
          {(
            [
              { id: 'light', label: tr(lang, 'Lekki (25m)', 'Light (25m)') },
              { id: 'balanced', label: tr(lang, 'Średni (35m)', 'Balanced (35m)') },
              { id: 'intensive', label: tr(lang, 'Mocny (45m)', 'Intensive (45m)') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setIntensity(opt.id);
                setAppliedNotice(false);
              }}
              className={`px-2.5 min-h-[32px] text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                intensity === opt.id
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {upcomingTests.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-zinc-400 py-2">
          {tr(
            lang,
            'Brak nadchodzących sprawdzianów w najbliższych 3 tygodniach — gdy pojawią się w terminarzu, automatycznie ułożymy dla nich plan nauki.',
            'No upcoming exams in the next 3 weeks — once exams are on your schedule, revision sessions will auto-plan here.',
          )}
        </p>
      ) : (
        <>
          {/* Select which exams to include */}
          <div className="flex flex-wrap items-center gap-1.5">
            {upcomingTests.map((t) => {
              const active = !excludedIds.has(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleExam(t.id)}
                  className={`px-2.5 min-h-[32px] rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                      : 'bg-white dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 border-slate-200 dark:border-zinc-800 line-through'
                  }`}
                >
                  {t.subject} · {formatShortDate(t.date, lang)}
                </button>
              );
            })}
          </div>

          {/* Day-by-day preview */}
          {groupedByDay.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {groupedByDay.slice(0, 6).map(([dateYmd, blocks]) => {
                const totalMin = blocks.reduce((acc, b) => acc + b.minutes, 0);
                return (
                  <div
                    key={dateYmd}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-zinc-100">
                        {formatWeekdayShort(dateYmd, lang)}, {formatShortDate(dateYmd, lang)}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-blue-600 dark:text-blue-400 flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {totalMin}m
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {blocks.map((b) => (
                        <div key={b.id} className="text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-semibold text-slate-800 dark:text-zinc-200 truncate">
                              {b.subject}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                              {b.startTime}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {b.focusLabel}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Apply / Clear controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
              {tr(
                lang,
                `${previewBlocks.length} bloków powtórek · ${previewBlocks.reduce((a, b) => a + b.minutes, 0)} min łącznie`,
                `${previewBlocks.length} revision sessions · ${previewBlocks.reduce((a, b) => a + b.minutes, 0)} min total`,
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {existingRevisionCount > 0 && (
                <button
                  type="button"
                  onClick={onClearRevisionTasks}
                  className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {tr(lang, `Usuń z planu (${existingRevisionCount})`, `Clear Scheduled (${existingRevisionCount})`)}
                </button>
              )}
              <button
                type="button"
                disabled={previewBlocks.length === 0}
                onClick={handleApply}
                className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-40 transition-colors"
              >
                {appliedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    {tr(lang, 'Dodano do Dzisiaj!', 'Added to Today!')}
                  </>
                ) : (
                  <>
                    <CalendarPlus className="h-3.5 w-3.5" />
                    {tr(lang, 'Dodaj plan do Dzisiaj', 'Apply Plan to Today')}
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
