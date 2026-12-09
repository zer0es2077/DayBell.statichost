import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Backpack,
  ChevronDown,
  ChevronUp,
  Clock,
  Mic,
  ShieldCheck,
  Sparkles,
  Sunrise,
} from 'lucide-react';
import type {
  AppLanguage,
  GradeEntry,
  LessonSlot,
  LuckyNumberInfo,
  OralTrackerRecord,
  ScheduleExemption,
} from '../types';
import { tr } from '../utils/i18n';
import { computeOralSubjectRisks } from '../utils/oralRadarEngine';

interface MorningBriefingCardProps {
  lang: AppLanguage;
  selectedDate: string;
  todayYmd: string;
  timetable: LessonSlot[];
  exemptions: ScheduleExemption[];
  luckyNumber?: LuckyNumberInfo | null;
  diaryNumber?: number;
  unpackedBagCount: number;
  bagTotalCount: number;
  onGoToBag: () => void;
  grades?: GradeEntry[];
  oralTrackers?: Record<string, OralTrackerRecord>;
  onOpenOralRadar?: () => void;
}

function toMinutes(hhmm: string | undefined): number {
  const [h, m] = (hhmm || '').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function getJsWeekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0).getDay(); // 0 Sun .. 6 Sat
}

export function MorningBriefingCard({
  lang,
  selectedDate,
  todayYmd,
  timetable,
  exemptions,
  luckyNumber,
  diaryNumber,
  unpackedBagCount,
  bagTotalCount,
  onGoToBag,
  grades = [],
  oralTrackers = {},
  onOpenOralRadar,
}: MorningBriefingCardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showChangesDetail, setShowChangesDetail] = useState(false);

  const summary = useMemo(() => {
    const weekday = getJsWeekday(selectedDate);
    const exactDateLessons = timetable.filter((l) => l.date === selectedDate);
    const dayLessons =
      exactDateLessons.length > 0
        ? exactDateLessons
        : weekday >= 1 && weekday <= 5
          ? timetable.filter((l) => l.dayOfWeek === weekday)
          : [];

    const sortedAll = [...dayLessons].sort(
      (a, b) => (a.lessonNumber ?? 0) - (b.lessonNumber ?? 0),
    );
    const dayExemptions = exemptions.filter((e) => e.date === selectedDate);
    const skippedSubjects = new Set(
      dayExemptions
        .filter((e) => e.kind === 'skip-subject' && e.subject)
        .map((e) => (e.subject || '').toLowerCase()),
    );

    const cancelled = sortedAll.filter(
      (l) => l.isCancelled || skippedSubjects.has((l.subject || '').toLowerCase()),
    );
    const substitutions = sortedAll.filter((l) => l.isSubstitution && !l.isCancelled);
    const active = sortedAll.filter(
      (l) => !l.isCancelled && !skippedSubjects.has((l.subject || '').toLowerCase()),
    );

    let sleepInMinutes = 0;
    let earlyFinishMinutes = 0;
    const firstActive = active[0];
    const lastActive = active[active.length - 1];

    if (sortedAll.length > 0 && active.length > 0) {
      const normalStart = Math.min(...sortedAll.map((l) => toMinutes(l.startTime)));
      const activeStart = toMinutes(firstActive.startTime);
      if (activeStart > normalStart) {
        sleepInMinutes = activeStart - normalStart;
      }

      const normalEnd = Math.max(...sortedAll.map((l) => toMinutes(l.endTime)));
      const activeEnd = toMinutes(lastActive.endTime);
      if (activeEnd < normalEnd) {
        earlyFinishMinutes = normalEnd - activeEnd;
      }
    }

    const earlyDismissalEx = dayExemptions.find((e) => e.kind === 'early-dismissal' && e.customDismissalTime);
    const effectiveEndTime = earlyDismissalEx?.customDismissalTime || lastActive?.endTime || null;
    if (earlyDismissalEx?.customDismissalTime && sortedAll.length > 0) {
      const normalEnd = Math.max(...sortedAll.map((l) => toMinutes(l.endTime)));
      const customEnd = toMinutes(earlyDismissalEx.customDismissalTime);
      if (customEnd < normalEnd) {
        earlyFinishMinutes = Math.max(earlyFinishMinutes, normalEnd - customEnd);
      }
    }

    return {
      totalScheduled: sortedAll.length,
      activeCount: active.length,
      firstStart: firstActive?.startTime || null,
      lastEnd: effectiveEndTime,
      cancelled,
      substitutions,
      sleepInMinutes,
      earlyFinishMinutes,
      hasScheduleChanges: cancelled.length > 0 || substitutions.length > 0 || Boolean(earlyDismissalEx),
    };
  }, [exemptions, selectedDate, timetable]);

  const showLucky = Boolean(
    luckyNumber &&
      (luckyNumber.date === selectedDate || (selectedDate === todayYmd && luckyNumber.number > 0)),
  );
  const isMyLuckyDay = Boolean(showLucky && diaryNumber && luckyNumber?.number === diaryNumber);

  const todayOralHighRisk = useMemo(() => {
    if (summary.activeCount === 0) return [];
    const activeSubjects = Array.from(
      new Set(
        timetable
          .filter((l) => !l.isCancelled)
          .map((l) => l.subject.trim())
          .filter(Boolean),
      ),
    );
    const risks = computeOralSubjectRisks({
      subjects: activeSubjects,
      todayYmd,
      selectedDateYmd: selectedDate,
      timetable,
      grades,
      oralTrackers,
      luckyNumber,
      diaryNumber,
    });
    return risks.filter((r) => r.hasClassToday && r.riskLevel === 'high').slice(0, 3);
  }, [summary.activeCount, timetable, todayYmd, selectedDate, grades, oralTrackers, luckyNumber, diaryNumber]);

  // Only show Morning Briefing when there are lessons, schedule changes, or a lucky number to report
  if (summary.totalScheduled === 0 && !showLucky) {
    return null;
  }

  return (
    <section
      aria-label={tr(lang, 'Poranny raport dnia', 'Morning Briefing')}
      className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden"
    >
      <div className="px-4 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex-1 min-w-0 min-h-[36px] flex items-center gap-2 text-left"
        >
          <Sunrise className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 whitespace-nowrap">
            {selectedDate === todayYmd
              ? tr(lang, 'Poranny raport', 'Morning Briefing')
              : tr(lang, 'Raport dnia', 'Day Briefing')}
          </span>
          {summary.sleepInMinutes > 0 && (
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate">
              · {tr(lang, `Śpisz +${summary.sleepInMinutes} min`, `Sleep in +${summary.sleepInMinutes}m`)}
            </span>
          )}
          {summary.sleepInMinutes === 0 && summary.earlyFinishMinutes > 0 && (
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">
              · {tr(lang, `Koniec o ${summary.lastEnd}`, `Early finish ${summary.lastEnd}`)}
            </span>
          )}
          {showLucky && luckyNumber && (
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 hidden sm:inline">
              · {tr(lang, 'Numerek', 'Lucky #')}: <strong className="text-slate-900 dark:text-zinc-100">{luckyNumber.number}</strong>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={collapsed ? tr(lang, 'Rozwiń raport', 'Expand briefing') : tr(lang, 'Zwiń raport', 'Collapse briefing')}
          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 rounded-lg"
        >
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>

      {!collapsed && (
        <div className="px-4 pb-3.5 pt-1 border-t border-slate-100 dark:border-zinc-800/80 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1.5">
            {/* 1. Bell Shift / School Window */}
            <div className="space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <Clock className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{tr(lang, 'Dzwonki', 'School Hours')}</span>
              </div>
              {summary.activeCount > 0 ? (
                <>
                  <div className="font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-50 tabular-nums">
                    {summary.firstStart}–{summary.lastEnd}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {summary.sleepInMinutes > 0
                      ? tr(lang, `Śpisz +${summary.sleepInMinutes} min dłużej`, `Sleep in +${summary.sleepInMinutes} min`)
                      : summary.earlyFinishMinutes > 0
                        ? tr(lang, `Koniec ${summary.earlyFinishMinutes} min szybciej`, `Finish ${summary.earlyFinishMinutes} min early`)
                        : tr(lang, `${summary.activeCount} lekcji`, `${summary.activeCount} lessons`)}
                  </div>
                </>
              ) : (
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {tr(lang, 'Brak aktywnych lekcji', 'No active classes')}
                </div>
              )}
            </div>

            {/* 2. Substitutions & Cancellations */}
            <div className="space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <AlertTriangle
                  className={`h-3 w-3 shrink-0 ${
                    summary.hasScheduleChanges
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-400 dark:text-zinc-500'
                  }`}
                />
                <span>{tr(lang, 'Zmiany w planie', 'Plan Changes')}</span>
              </div>
              {summary.hasScheduleChanges ? (
                <button
                  type="button"
                  onClick={() => setShowChangesDetail((v) => !v)}
                  className="text-left group"
                >
                  <div className="text-xs sm:text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums group-hover:underline">
                    {summary.cancelled.length > 0 &&
                      tr(lang, `${summary.cancelled.length} odwoł.`, `${summary.cancelled.length} cancel.`)}
                    {summary.cancelled.length > 0 && summary.substitutions.length > 0 ? ' · ' : ''}
                    {summary.substitutions.length > 0 &&
                      tr(lang, `${summary.substitutions.length} zast.`, `${summary.substitutions.length} sub.`)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {showChangesDetail
                      ? tr(lang, 'Ukryj szczegóły', 'Hide details')
                      : tr(lang, 'Zobacz listę', 'View list')}
                  </div>
                </button>
              ) : (
                <>
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-100">
                    {tr(lang, 'Plan bez zmian', 'Normal schedule')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Brak zastępstw', 'No substitutions')}
                  </div>
                </>
              )}
            </div>

            {/* 3. Lucky Number */}
            <div className="space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{tr(lang, 'Szczęśliwy numerek', 'Lucky Number')}</span>
              </div>
              {showLucky && luckyNumber ? (
                <>
                  <div
                    className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                      isMyLuckyDay
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-zinc-50'
                    }`}
                  >
                    #{luckyNumber.number}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    {isMyLuckyDay
                      ? tr(lang, 'Twój numer — bez pytania!', 'Your number — safe today!')
                      : diaryNumber
                        ? tr(lang, `Twój nr: ${diaryNumber}`, `Your #: ${diaryNumber}`)
                        : tr(lang, 'Ustaw swój nr w Ustawieniach', 'Set your # in Settings')}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono text-xs sm:text-sm font-bold text-slate-400 dark:text-zinc-500">
                    —
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Zsynchronizuj z Librusa', 'Sync from Librus')}
                  </div>
                </>
              )}
            </div>

            {/* 4. Bag Readiness */}
            <div className="space-y-0.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                <Backpack className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{tr(lang, 'Plecak', 'Bag Check')}</span>
              </div>
              <button
                type="button"
                onClick={onGoToBag}
                className="text-left group inline-flex flex-col"
              >
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-50 tabular-nums flex items-center gap-1 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                  <span>
                    {bagTotalCount === 0
                      ? tr(lang, 'Gotowy', 'Ready')
                      : unpackedBagCount === 0
                        ? tr(lang, 'Spakowany', 'All packed')
                        : tr(lang, `${unpackedBagCount} do spak.`, `${unpackedBagCount} left`)}
                  </span>
                  <ArrowRight className="h-3 w-3" />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Otwórz listę', 'Open checklist')}
                </div>
              </button>
            </div>
          </div>

          {showChangesDetail && summary.hasScheduleChanges && (
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-1">
              {summary.cancelled.map((l) => (
                <div
                  key={`c-${l.id}`}
                  className="text-xs text-rose-700 dark:text-rose-400 flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    <span className="font-mono tabular-nums mr-1.5">{l.startTime}</span>
                    <strong>{l.subject}</strong> — {tr(lang, 'Odwołana', 'Cancelled')}
                  </span>
                </div>
              ))}
              {summary.substitutions.map((l) => (
                <div
                  key={`s-${l.id}`}
                  className="text-xs text-amber-700 dark:text-amber-400 flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    <span className="font-mono tabular-nums mr-1.5">{l.startTime}</span>
                    <strong>{l.subject}</strong>
                    {l.room ? ` (${tr(lang, 'sala', 'rm')} ${l.room})` : ''}
                    {l.note ? ` · ${l.note}` : ` · ${tr(lang, 'Zastępstwo', 'Substitution')}`}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Compact Oral Questioning / NP Radar Strip */}
          {summary.activeCount > 0 && (isMyLuckyDay || todayOralHighRisk.length > 0) && (
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              {isMyLuckyDay ? (
                <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tr(
                      lang,
                      'Tarcza numerka aktywna — brak ryzyka niezapowiedzianej odpowiedzi.',
                      'Lucky Number shield active — safe from surprise oral calls today.',
                    )}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-zinc-300 min-w-0">
                  <Mic className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="truncate">
                    <strong className="text-slate-900 dark:text-zinc-100">
                      {tr(lang, 'Ryzyko pytania:', 'Oral risk:')}
                    </strong>{' '}
                    {todayOralHighRisk
                      .map((r) => `${r.subject} (${r.npRemaining}/${r.npAllowance} NP)`)
                      .join(' · ')}
                  </span>
                </div>
              )}

              {onOpenOralRadar && (
                <button
                  type="button"
                  onClick={onOpenOralRadar}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>{tr(lang, 'Radar NP', 'NP Radar')}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
