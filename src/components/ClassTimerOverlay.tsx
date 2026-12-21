import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
  Minimize2,
  PenLine,
  Plus,
  Square,
} from 'lucide-react';
import type { AppLanguage, LessonSlot } from '../types';
import {
  formatClassTimerClock,
  type ClassTimerOverlayPrefs,
  type LiveClassTimerState,
} from '../utils/classTimerEngine';
import { tr } from '../utils/i18n';

interface ClassTimerOverlayProps {
  lang: AppLanguage;
  timer: LiveClassTimerState;
  prefs: ClassTimerOverlayPrefs;
  hidden?: boolean;
  onUpdatePrefs: (patch: Partial<ClassTimerOverlayPrefs>) => void;
  onOpenLessonNote?: (lesson: LessonSlot) => void;
  onOpenBooks?: (subject?: string) => void;
  onExtendManualTimer?: (extraMinutes: number) => void;
  onStopManualTimer?: () => void;
}

export function ClassTimerOverlay({
  lang,
  timer,
  prefs,
  hidden = false,
  onUpdatePrefs,
  onOpenLessonNote,
  onOpenBooks,
  onExtendManualTimer,
  onStopManualTimer,
}: ClassTimerOverlayProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (hidden) return null;
  if (timer.mode === 'idle') return null;
  if (prefs.dismissedSlotKey === timer.slotKey) return null;

  const clockText = formatClassTimerClock(timer.remainingSeconds);

  const isBreak = timer.mode === 'break';
  const isManual = timer.mode === 'manual';

  const barColorClass = isBreak
    ? 'bg-emerald-600 dark:bg-emerald-500'
    : timer.urgency === 'final'
      ? 'bg-rose-600 dark:bg-rose-500'
      : timer.urgency === 'soon'
        ? 'bg-amber-500 dark:bg-amber-400'
        : 'bg-sky-600 dark:bg-sky-500';

  const clockColorClass = isBreak
    ? 'text-emerald-700 dark:text-emerald-400'
    : timer.urgency === 'final'
      ? 'text-rose-700 dark:text-rose-400'
      : timer.urgency === 'soon'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-900 dark:text-zinc-50';

  const iconColorClass = isBreak
    ? 'text-emerald-600 dark:text-emerald-400'
    : timer.urgency === 'final'
      ? 'text-rose-600 dark:text-rose-400'
      : timer.urgency === 'soon'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-sky-600 dark:text-sky-400';

  const statusText = isBreak
    ? tr(lang, 'Przerwa', 'Break')
    : timer.urgency === 'final'
      ? tr(lang, 'Ostatnia minuta', 'Final minute')
      : timer.urgency === 'soon'
        ? tr(lang, 'Koniec wkrótce', 'Ending soon')
        : isManual
          ? tr(lang, 'Timer lekcji', 'Class timer')
          : tr(lang, 'Trwa lekcja', 'In class');

  const positionClass =
    prefs.position === 'bottom'
      ? 'fixed bottom-[76px] left-3 lg:bottom-5 lg:left-auto lg:right-5 z-[45]'
      : 'fixed top-[54px] right-3 lg:top-[68px] lg:right-5 z-[45]';

  // Ultra-compact chip when collapsed (40px tall, never blocks typing or mobile keyboard)
  if (prefs.collapsed) {
    return (
      <div
        data-no-swipe="true"
        role="region"
        aria-label={tr(lang, 'Timer lekcji', 'Class timer')}
        className={positionClass}
      >
        <button
          type="button"
          onClick={() => onUpdatePrefs({ collapsed: false })}
          title={tr(lang, 'Rozwiń timer lekcji', 'Expand class timer')}
          className="relative overflow-hidden min-h-[40px] px-3 rounded-xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-800 shadow-lg hover:border-slate-300 dark:hover:border-zinc-700 inline-flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-sky-600"
        >
          <Clock className={`w-3.5 h-3.5 shrink-0 ${iconColorClass}`} />
          <span className={`font-mono tabular-nums text-sm font-bold ${clockColorClass}`}>
            {clockText}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">
            ·
          </span>
          <span className="text-xs font-medium text-slate-700 dark:text-zinc-300 max-w-[116px] truncate">
            {isBreak ? `${tr(lang, 'Za', 'Next')}: ${timer.title}` : timer.title}
          </span>
          <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-slate-100 dark:bg-zinc-800">
            <div
              className={`h-full transition-[width] duration-700 ${barColorClass}`}
              style={{ width: `${timer.progressPct}%` }}
            />
          </div>
        </button>
      </div>
    );
  }

  const elapsedMin = Math.floor(timer.elapsedSeconds / 60);
  const remainingMin = Math.ceil(timer.remainingSeconds / 60);

  return (
    <aside
      data-no-swipe="true"
      role="region"
      aria-label={tr(lang, 'Timer lekcji', 'Class timer')}
      className={`${positionClass} w-[268px] sm:w-[292px] max-w-[calc(100vw-24px)] rounded-xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-800 shadow-lg overflow-hidden`}
    >
      {/* Primary Single-Row Readout */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-sky-600 rounded-md"
        >
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
            <Clock className={`w-3 h-3 shrink-0 ${iconColorClass}`} />
            <span className="font-medium truncate">{statusText}</span>
            {timer.subtitle && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums truncate">{timer.subtitle}</span>
              </>
            )}
          </div>
          <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate mt-0.5">
            {isBreak
              ? `${tr(lang, 'Następna', 'Next')}: ${timer.title}`
              : timer.title}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            aria-expanded={detailsOpen}
            aria-label={tr(lang, 'Szczegóły timera', 'Timer details')}
            className="min-h-[40px] px-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1 transition-colors"
          >
            <span className={`font-mono tabular-nums text-base font-bold ${clockColorClass}`}>
              {clockText}
            </span>
            {detailsOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setDetailsOpen(false);
              onUpdatePrefs({ collapsed: true });
            }}
            aria-label={tr(lang, 'Zwiń timer', 'Minimize timer')}
            title={tr(lang, 'Zwiń do paska', 'Minimize')}
            className="min-h-[40px] min-w-[36px] rounded-lg text-slate-400 dark:text-zinc-500 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Slim Linear Progress Bar */}
      <div className="h-[2.5px] w-full bg-slate-100 dark:bg-zinc-800">
        <div
          className={`h-full transition-[width] duration-700 ${barColorClass}`}
          style={{ width: `${timer.progressPct}%` }}
        />
      </div>

      {/* Optional Expandable Details & Quick Actions */}
      {detailsOpen && (
        <div className="px-3.5 py-2.5 border-t border-slate-100 dark:border-zinc-800/80 space-y-2.5 bg-slate-50/60 dark:bg-zinc-950/40">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            {timer.timeRange && <span>{timer.timeRange}</span>}
            {timer.timeRange && <span aria-hidden="true">·</span>}
            <span>
              {tr(
                lang,
                `${elapsedMin} min minęło · ${remainingMin} min do końca`,
                `${elapsedMin}m elapsed · ${remainingMin}m left`,
              )}
            </span>
          </div>

          {!isBreak && timer.nextLesson && (
            <div className="text-[11px] text-slate-600 dark:text-zinc-400 truncate">
              <span className="text-slate-400 dark:text-zinc-500">
                {tr(lang, 'Potem:', 'Next:')}{' '}
              </span>
              <span className="font-medium text-slate-800 dark:text-zinc-200">
                {timer.nextLesson.subject}
              </span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{timer.nextLesson.startTime}</span>
              {timer.nextLesson.room && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {tr(lang, 's.', 'rm')} {timer.nextLesson.room}
                  </span>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {timer.currentLesson && onOpenLessonNote && (
              <button
                type="button"
                onClick={() => onOpenLessonNote(timer.currentLesson!)}
                className="min-h-[36px] px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Nowa notatka', 'Make Note')}</span>
              </button>
            )}

            {onOpenBooks && (
              <button
                type="button"
                onClick={() =>
                  onOpenBooks(
                    timer.currentLesson?.subject ||
                      (!isBreak ? timer.title : timer.nextLesson?.subject),
                  )
                }
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <BookMarked className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>{tr(lang, 'Podręcznik', 'Book')}</span>
              </button>
            )}

            {isManual && onExtendManualTimer && (
              <button
                type="button"
                onClick={() => onExtendManualTimer(5)}
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>5 min</span>
              </button>
            )}

            {isManual && onStopManualTimer && (
              <button
                type="button"
                onClick={onStopManualTimer}
                className="min-h-[36px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-400 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Square className="w-3 h-3" />
                <span>{tr(lang, 'Zatrzymaj', 'Stop')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({
                  position: prefs.position === 'top' ? 'bottom' : 'top',
                })
              }
              title={
                prefs.position === 'top'
                  ? tr(lang, 'Przenieś na dół', 'Move to bottom')
                  : tr(lang, 'Przenieś na górę', 'Move to top')
              }
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              {prefs.position === 'top' ? (
                <ArrowDown className="w-3.5 h-3.5" />
              ) : (
                <ArrowUp className="w-3.5 h-3.5" />
              )}
              <span>
                {prefs.position === 'top'
                  ? tr(lang, 'Na dół', 'Bottom')
                  : tr(lang, 'Na górę', 'Top')}
              </span>
            </button>

            {!isManual && (
              <button
                type="button"
                onClick={() =>
                  onUpdatePrefs({
                    dismissedSlotKey: timer.slotKey,
                  })
                }
                title={tr(lang, 'Ukryj dla tej lekcji', 'Hide for this lesson')}
                className="min-h-[36px] px-2 rounded-lg text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1 whitespace-nowrap ml-auto"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Ukryj', 'Hide')}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
