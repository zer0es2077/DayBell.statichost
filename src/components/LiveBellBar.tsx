import { useEffect, useMemo, useState } from 'react';
import { Bell, Clock, FileText, MapPin } from 'lucide-react';
import type { AppLanguage, LessonSlot, ScheduleExemption, SubjectNote } from '../types';
import { tr } from '../utils/i18n';
import { getDaySchedule } from '../utils/smartEngine';
import { findNotesForLesson } from './LessonNoteDrawer';

interface LiveBellBarProps {
  lang: AppLanguage;
  todayYmd: string;
  timetable: LessonSlot[];
  exemptions: ScheduleExemption[];
  subjectNotes?: SubjectNote[];
  onOpenLessonNote?: (lesson: LessonSlot) => void;
}

function toSecondsOfDay(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr || '0', 10);
  const m = Number.parseInt(mStr || '0', 10);
  return h * 3600 + m * 60;
}

function formatCountdown(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LiveBellBar({
  lang,
  todayYmd,
  timetable,
  exemptions,
  subjectNotes = [],
  onOpenLessonNote,
}: LiveBellBarProps) {
  const [nowSec, setNowSec] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  });

  const activeLessons = useMemo(() => {
    const res = getDaySchedule(todayYmd, timetable, exemptions);
    return res.activeLessons
      .map((lesson) => ({ ...lesson, date: todayYmd }))
      .sort(
        (a, b) => toSecondsOfDay(a.startTime) - toSecondsOfDay(b.startTime),
      );
  }, [todayYmd, timetable, exemptions]);

  useEffect(() => {
    if (activeLessons.length === 0) return;
    const id = window.setInterval(() => {
      const d = new Date();
      setNowSec(d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeLessons.length]);

  if (activeLessons.length === 0) return null;

  const firstStart = toSecondsOfDay(activeLessons[0].startTime);
  const lastEnd = toSecondsOfDay(activeLessons[activeLessons.length - 1].endTime);

  // Hide after school ends or more than 3 hours before first bell
  if (nowSec >= lastEnd || nowSec < firstStart - 3 * 3600) {
    return null;
  }

  // Case 1: Before first class
  if (nowSec < firstStart) {
    const first = activeLessons[0];
    const remaining = firstStart - nowSec;
    const noteCount = findNotesForLesson(subjectNotes, first).length;
    return (
      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bell className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <div className="min-w-0 text-xs sm:text-sm">
            <span className="font-semibold text-slate-900 dark:text-zinc-100">
              {tr(lang, 'Pierwsza lekcja:', 'First class:')}{' '}
            </span>
            <span className="text-slate-700 dark:text-zinc-300">{first.subject}</span>
            {first.room && (
              <span className="ml-2 inline-flex items-center gap-0.5 text-slate-500 dark:text-zinc-400">
                <MapPin className="w-3 h-3" />
                {tr(lang, 's.', 'rm')} {first.room}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {onOpenLessonNote && (
            <button
              type="button"
              onClick={() => onOpenLessonNote(first)}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              {noteCount > 0
                ? tr(lang, `Zrób notatkę (${noteCount})`, `Make Note (${noteCount})`)
                : tr(lang, 'Zrób notatkę', 'Make Note')}
            </button>
          )}
          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums font-bold text-sky-700 dark:text-sky-400">
            <Clock className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Za', 'In')} {formatCountdown(remaining)}</span>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Currently in a class
  const currentIdx = activeLessons.findIndex(
    (l) => nowSec >= toSecondsOfDay(l.startTime) && nowSec < toSecondsOfDay(l.endTime),
  );
  if (currentIdx >= 0) {
    const current = activeLessons[currentIdx];
    const next = activeLessons[currentIdx + 1] ?? null;
    const startSec = toSecondsOfDay(current.startTime);
    const endSec = toSecondsOfDay(current.endTime);
    const remaining = endSec - nowSec;
    const progress = Math.min(100, Math.max(0, ((nowSec - startSec) / Math.max(1, endSec - startSec)) * 100));
    const noteCount = findNotesForLesson(subjectNotes, current).length;

    return (
      <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
            <span className="font-semibold text-sky-700 dark:text-sky-400 shrink-0">
              {tr(lang, 'Teraz lekcja', 'In Class')}
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
            <span className="font-bold text-slate-900 dark:text-zinc-100 truncate">
              {current.subject}
            </span>
            {current.room && (
              <span className="text-slate-500 dark:text-zinc-400 shrink-0">
                ({tr(lang, 's.', 'rm')} {current.room})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenLessonNote && (
              <button
                type="button"
                onClick={() => onOpenLessonNote(current)}
                className="min-h-[34px] px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                {noteCount > 0
                  ? tr(lang, `Zrób notatkę (${noteCount})`, `Make Note (${noteCount})`)
                  : tr(lang, 'Zrób notatkę', 'Make Note')}
              </button>
            )}
            <div className="text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
              {formatCountdown(remaining)} {tr(lang, 'do dzwonka', 'left')}
            </div>
          </div>
        </div>

        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-sky-600 dark:bg-sky-500 transition-all duration-1000"
            style={{ width: `${progress}%` }}
          />
        </div>

        {next && (
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center justify-between">
            <span>
              {tr(lang, 'Następna:', 'Next:')} <strong className="text-slate-700 dark:text-zinc-300">{next.subject}</strong>
              {next.room ? ` · ${tr(lang, 's.', 'rm')} ${next.room}` : ''}
            </span>
            <span className="font-mono tabular-nums">{next.startTime}</span>
          </div>
        )}
      </div>
    );
  }

  // Case 3: Currently on break before next class
  const nextLesson = activeLessons.find((l) => toSecondsOfDay(l.startTime) > nowSec);
  if (!nextLesson) return null;
  const remaining = toSecondsOfDay(nextLesson.startTime) - nowSec;

  return (
    <div className="rounded-xl bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
        <span className="font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
          {tr(lang, 'Przerwa', 'Break')}
        </span>
        <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
        <span className="text-slate-700 dark:text-zinc-300 truncate">
          {tr(lang, 'Następna:', 'Next:')} <strong className="text-slate-900 dark:text-zinc-100">{nextLesson.subject}</strong>
        </span>
        {nextLesson.room && (
          <span className="text-slate-500 dark:text-zinc-400 shrink-0">
            ({tr(lang, 's.', 'rm')} {nextLesson.room})
          </span>
        )}
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
        {onOpenLessonNote && (
          <button
            type="button"
            onClick={() => onOpenLessonNote(nextLesson)}
            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            {tr(lang, 'Zrób notatkę', 'Make Note')}
          </button>
        )}
        <div className="text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
          {tr(lang, 'Dzwonek za', 'Bell in')} {formatCountdown(remaining)}
        </div>
      </div>
    </div>
  );
}
