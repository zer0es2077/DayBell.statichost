import { useMemo } from 'react';
import { BookOpen, Link2 } from 'lucide-react';
import type {
  AppLanguage,
  LessonSlot,
  ScheduleExemption,
  StudyStartAnchor,
  UserSettings,
} from '../types';
import { tr } from '../utils/i18n';
import { formatWeekdayShort, getMondayYmd } from '../utils/packingEngine';
import {
  describePersonalBlockAnchor,
  describeStudyStartAnchor,
  isBlockStudyAnchored,
  resolveStudyStartTimeForDate,
} from '../utils/shortsBuilder';
import { getWeekDatesFromMonday } from '../utils/smartEngine';

const STUDY_OFFSET_PRESETS = [0, 10, 15, 20, 30, 45, 60];

interface StudyStartAnchorControlProps {
  settings: UserSettings;
  timetable: LessonSlot[];
  exemptions: ScheduleExemption[];
  referenceDateYmd: string;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  compact?: boolean;
}

export function StudyStartAnchorControl({
  settings,
  timetable,
  exemptions,
  referenceDateYmd,
  onUpdateSettings,
  compact = false,
}: StudyStartAnchorControlProps) {
  const lang: AppLanguage = settings.language || 'pl';
  const allBlocks = settings.personalTimeBlocks ?? [];

  const eligibleBlocks = useMemo(
    () => allBlocks.filter((b) => !isBlockStudyAnchored(b, allBlocks)),
    [allBlocks],
  );

  const currentAnchor: StudyStartAnchor = settings.studyStartAnchor ?? 'fixed';
  const offsetMinutes = Math.max(0, Math.round(settings.studyStartOffsetMinutes ?? 0));
  const selectedBlockId =
    settings.studyStartBlockId && eligibleBlocks.some((b) => b.id === settings.studyStartBlockId)
      ? settings.studyStartBlockId
      : (eligibleBlocks[0]?.id ?? '');

  const weekDates = useMemo(
    () => getWeekDatesFromMonday(getMondayYmd(referenceDateYmd)),
    [referenceDateYmd],
  );

  const weeklyPreview = useMemo(() => {
    return weekDates.map((date) => {
      const resolved = resolveStudyStartTimeForDate({
        date,
        settings,
        timetable,
        exemptions,
        lang,
      });
      return { date, ...resolved };
    });
  }, [weekDates, settings, timetable, exemptions, lang]);

  const handleSelectAnchor = (nextAnchor: StudyStartAnchor) => {
    if (nextAnchor === 'after-block') {
      if (eligibleBlocks.length === 0) return;
      onUpdateSettings({
        studyStartAnchor: 'after-block',
        studyStartBlockId: selectedBlockId || eligibleBlocks[0].id,
      });
      return;
    }
    onUpdateSettings({
      studyStartAnchor: nextAnchor,
    });
  };

  const summaryBadge = describeStudyStartAnchor(settings, lang);

  return (
    <div
      className={
        compact
          ? 'p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl space-y-3.5'
          : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4'
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-zinc-800">
        <div className="flex items-start gap-2.5 min-w-0">
          <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Kiedy zaczyna się nauka?', 'When Should Studying Begin?')}
            </h2>
            {!compact && (
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {tr(
                  lang,
                  'Wybierz blok (np. po obiedzie), koniec lekcji albo stałą godzinę.',
                  'Start after a routine block (like dinner), after school ends, or at a fixed time.',
                )}
              </p>
            )}
          </div>
        </div>
        <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
          {summaryBadge}
        </div>
      </div>

      {/* 3 Anchor Mode Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          disabled={eligibleBlocks.length === 0}
          onClick={() => handleSelectAnchor('after-block')}
          className={`min-h-[42px] px-3 text-xs font-semibold rounded-xl border transition-colors text-center ${
            currentAnchor === 'after-block'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed'
          }`}
        >
          {tr(lang, 'Po wybranym bloku', 'After a block')}
        </button>
        <button
          type="button"
          onClick={() => handleSelectAnchor('after-school-end')}
          className={`min-h-[42px] px-3 text-xs font-semibold rounded-xl border transition-colors text-center ${
            currentAnchor === 'after-school-end'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
          }`}
        >
          {tr(lang, 'Po lekcjach', 'After school ends')}
        </button>
        <button
          type="button"
          onClick={() => handleSelectAnchor('fixed')}
          className={`min-h-[42px] px-3 text-xs font-semibold rounded-xl border transition-colors text-center ${
            currentAnchor === 'fixed'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
          }`}
        >
          {tr(lang, 'Stała godzina', 'Fixed time')}
        </button>
      </div>

      {/* Block Picker */}
      {currentAnchor === 'after-block' && eligibleBlocks.length > 0 && (
        <div>
          <label
            htmlFor={compact ? 'study-anchor-block-compact' : 'study-anchor-block'}
            className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5"
          >
            {tr(lang, 'Zacznij naukę zaraz po bloku:', 'Start studying right after:')}
          </label>
          <select
            id={compact ? 'study-anchor-block-compact' : 'study-anchor-block'}
            value={selectedBlockId}
            onChange={(e) =>
              onUpdateSettings({
                studyStartAnchor: 'after-block',
                studyStartBlockId: e.target.value,
              })
            }
            className="w-full min-h-[42px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
          >
            {eligibleBlocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({describePersonalBlockAnchor(b, allBlocks, lang)})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Rest / Buffer */}
      {currentAnchor !== 'fixed' && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600 dark:text-zinc-400 flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            {tr(lang, 'Przerwa przed nauką:', 'Rest buffer before studying:')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STUDY_OFFSET_PRESETS.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => onUpdateSettings({ studyStartOffsetMinutes: mins })}
                className={`px-3 min-h-[36px] font-mono text-xs font-semibold rounded-lg border transition-colors ${
                  offsetMinutes === mins
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                }`}
              >
                {mins === 0 ? tr(lang, 'Od razu', 'Right away') : `+${mins}m`}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Time Input */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <label
          htmlFor={compact ? 'study-fallback-time-compact' : 'study-fallback-time'}
          className="text-xs text-slate-600 dark:text-zinc-400"
        >
          {currentAnchor === 'fixed'
            ? tr(lang, 'Godzina rozpoczęcia nauki:', 'Study start time:')
            : tr(lang, 'Godzina zapasowa (gdy brak bloku):', 'Fallback time (no classes/block):')}
        </label>
        <input
          id={compact ? 'study-fallback-time-compact' : 'study-fallback-time'}
          type="time"
          value={settings.studyStartTime || '17:00'}
          onChange={(e) => onUpdateSettings({ studyStartTime: e.target.value })}
          className="w-32 min-h-[40px] px-3 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
        />
      </div>

      {/* Mon–Fri Preview */}
      {currentAnchor !== 'fixed' && (
        <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
          <span className="font-sans text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Ten tydzień:', 'This week:')}
          </span>
          {weeklyPreview.map((item) => (
            <span key={item.date} className="text-slate-700 dark:text-zinc-300">
              <span className="text-slate-400 dark:text-zinc-500">{formatWeekdayShort(item.date, lang)} </span>
              <span className={item.usedFallback ? 'text-slate-500 dark:text-zinc-400' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                {item.startTime}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
