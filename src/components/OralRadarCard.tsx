import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import type {
  AppLanguage,
  GradeEntry,
  LessonSlot,
  LuckyNumberInfo,
  OralTrackerRecord,
} from '../types';
import { tr } from '../utils/i18n';
import {
  computeOralSubjectRisks,
  isLuckyNumberActiveForUser,
} from '../utils/oralRadarEngine';
import { formatShortDate } from '../utils/packingEngine';

interface OralRadarCardProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  timetable: LessonSlot[];
  grades: GradeEntry[];
  oralTrackers: Record<string, OralTrackerRecord>;
  luckyNumber?: LuckyNumberInfo | null;
  diaryNumber?: number;
  onSaveOralTrackers: (trackers: Record<string, OralTrackerRecord>) => void;
}

export function OralRadarCard({
  lang,
  todayYmd,
  subjects,
  timetable,
  grades,
  oralTrackers,
  luckyNumber,
  diaryNumber,
  onSaveOralTrackers,
}: OralRadarCardProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'today'>('all');
  const [newSubject, setNewSubject] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const luckyShield = isLuckyNumberActiveForUser(
    luckyNumber,
    diaryNumber,
    todayYmd,
    todayYmd,
  );

  const risks = useMemo(
    () =>
      computeOralSubjectRisks({
        subjects,
        todayYmd,
        selectedDateYmd: todayYmd,
        timetable,
        grades,
        oralTrackers,
        luckyNumber,
        diaryNumber,
      }),
    [subjects, todayYmd, timetable, grades, oralTrackers, luckyNumber, diaryNumber],
  );

  const todayCount = useMemo(
    () => risks.filter((r) => r.hasClassToday).length,
    [risks],
  );

  const visibleRisks = useMemo(
    () => (filterMode === 'today' ? risks.filter((r) => r.hasClassToday) : risks),
    [filterMode, risks],
  );

  const updateSubjectTracker = (
    subject: string,
    updater: (prev: OralTrackerRecord) => OralTrackerRecord,
  ) => {
    const existing =
      oralTrackers[subject] ?? {
        subject,
        npAllowance: 2,
        npUsedDates: [],
      };
    onSaveOralTrackers({
      ...oralTrackers,
      [subject]: updater(existing),
    });
  };

  const handleUseNp = (subject: string) => {
    updateSubjectTracker(subject, (prev) => {
      if (prev.npUsedDates.length >= prev.npAllowance) return prev;
      return {
        ...prev,
        npUsedDates: [...prev.npUsedDates, todayYmd],
      };
    });
  };

  const handleUndoNp = (subject: string) => {
    updateSubjectTracker(subject, (prev) => {
      if (prev.npUsedDates.length === 0) return prev;
      return {
        ...prev,
        npUsedDates: prev.npUsedDates.slice(0, -1),
      };
    });
  };

  const handleCalledToday = (subject: string) => {
    updateSubjectTracker(subject, (prev) => ({
      ...prev,
      lastCalledDate: todayYmd,
    }));
  };

  const handleAdjustAllowance = (subject: string, delta: number) => {
    updateSubjectTracker(subject, (prev) => ({
      ...prev,
      npAllowance: Math.max(0, Math.min(6, prev.npAllowance + delta)),
    }));
  };

  const handleAddSubject = (e: FormEvent) => {
    e.preventDefault();
    const clean = newSubject.trim();
    if (!clean) return;
    if (!oralTrackers[clean]) {
      onSaveOralTrackers({
        ...oralTrackers,
        [clean]: { subject: clean, npAllowance: 2, npUsedDates: [] },
      });
    }
    setNewSubject('');
  };

  const handleResetSemesterNps = () => {
    const next: Record<string, OralTrackerRecord> = {};
    for (const [key, rec] of Object.entries(oralTrackers)) {
      next[key] = { ...rec, npUsedDates: [] };
    }
    onSaveOralTrackers(next);
    setConfirmReset(false);
  };

  return (
    <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Radar odpowiedzi ustnych i NP', 'Oral Questioning Radar & NP Tracker')}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {tr(
              lang,
              'Śledź wykorzystane nieprzygotowania (NP) w semestrze oraz kiedy ostatnio byłeś pytany.',
              'Track semester NP ("unprepared") allowances and when you were last called up per subject.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-0.5">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                filterMode === 'all'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {tr(lang, `Wszystkie (${risks.length})`, `All (${risks.length})`)}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('today')}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                filterMode === 'today'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {tr(lang, `Dziś (${todayCount})`, `Today (${todayCount})`)}
            </button>
          </div>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tr(lang, 'Reset NP', 'Reset NPs')}
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetSemesterNps}
                className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                {tr(lang, 'Wyzeruj NP?', 'Clear all NPs?')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[36px] px-2 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Lucky Number Active Banner */}
      {luckyShield && luckyNumber && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong className="font-semibold">
              {tr(
                lang,
                `Szczęśliwy numerek #${luckyNumber.number} aktywny dzisiaj`,
                `Lucky Number #${luckyNumber.number} active today`,
              )}
            </strong>{' '}
            ·{' '}
            {tr(
              lang,
              'Tarcza przed niezapowiedzianą odpowiedzią na wszystkich lekcjach.',
              'Oral questioning shield is active across all classes today.',
            )}
          </span>
        </div>
      )}

      {/* Tabular Subject Ledger */}
      {visibleRisks.length === 0 ? (
        <div className="py-8 text-center border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
          <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
            {filterMode === 'today'
              ? tr(lang, 'Brak aktywnych lekcji w planie na dziś.', 'No active classes scheduled today.')
              : tr(lang, 'Brak przedmiotów do śledzenia.', 'No subjects to track yet.')}
          </p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Zsynchronizuj plan z Librusa lub dodaj przedmiot poniżej.',
              'Sync your timetable from Librus or add a subject below.',
            )}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
          {visibleRisks.map((row) => {
            const riskMeta =
              row.riskLevel === 'lucky-shield'
                ? {
                    label: tr(lang, 'Chroniony (Numerek)', 'Lucky Shield'),
                    cls: 'text-emerald-700 dark:text-emerald-400',
                    Icon: ShieldCheck,
                  }
                : row.riskLevel === 'low'
                  ? {
                      label: tr(lang, 'Niskie ryzyko', 'Low risk'),
                      cls: 'text-emerald-700 dark:text-emerald-400',
                      Icon: CheckCircle2,
                    }
                  : row.riskLevel === 'moderate'
                    ? {
                        label: tr(lang, 'Średnie ryzyko', 'Moderate'),
                        cls: 'text-amber-700 dark:text-amber-400',
                        Icon: AlertTriangle,
                      }
                    : {
                        label: tr(lang, 'Wysokie ryzyko', 'High risk'),
                        cls: 'text-rose-700 dark:text-rose-400',
                        Icon: AlertTriangle,
                      };
            const RiskIcon = riskMeta.Icon;

            return (
              <div
                key={row.subject}
                className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                {/* Left: Subject + Last Called + Risk Status */}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {row.subject}
                    </span>
                    {row.hasClassToday && (
                      <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                        · {tr(lang, 'Dziś w planie', 'Today')}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${riskMeta.cls}`}
                    >
                      <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
                      <RiskIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{riskMeta.label}</span>
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>
                      {row.lastCalledDate
                        ? tr(
                            lang,
                            `Ostatnio pytany: ${formatShortDate(row.lastCalledDate, lang)} (${row.daysSinceCalled} dni temu${row.lastCalledSource === 'grade' ? ' · z oceny' : ''})`,
                            `Last called: ${formatShortDate(row.lastCalledDate, lang)} (${row.daysSinceCalled}d ago${row.lastCalledSource === 'grade' ? ' · from grade' : ''})`,
                          )
                        : tr(lang, 'Jeszcze nieodnotowano odpowiedzi', 'No oral call logged yet')}
                    </span>
                  </div>
                </div>

                {/* Right: NP Quota Counter + 1-Tap Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {/* NP Remaining + Quota stepper */}
                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-2 py-1">
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400 mr-0.5">NP</span>
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        row.npRemaining === 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : row.npRemaining === 1
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {row.npRemaining}/{row.npAllowance}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAdjustAllowance(row.subject, -1)}
                      aria-label={tr(lang, 'Zmniejsz limit NP', 'Decrease NP limit')}
                      className="min-h-[26px] min-w-[26px] inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustAllowance(row.subject, 1)}
                      aria-label={tr(lang, 'Zwiększ limit NP', 'Increase NP limit')}
                      className="min-h-[26px] min-w-[26px] inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={row.npRemaining === 0}
                    onClick={() => handleUseNp(row.subject)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-zinc-100 whitespace-nowrap"
                  >
                    {tr(lang, 'Użyj NP', 'Use NP')}
                  </button>

                  {row.npUsedDates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleUndoNp(row.subject)}
                      title={tr(lang, 'Cofnij ostatnie NP', 'Undo last NP')}
                      aria-label={tr(lang, 'Cofnij ostatnie NP', 'Undo last NP')}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCalledToday(row.subject)}
                    className="min-h-[36px] px-3 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap"
                  >
                    {tr(lang, 'Pytany dziś', 'Called Today')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add custom subject row */}
      <form
        onSubmit={handleAddSubject}
        className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={newSubject}
          onChange={(e) => setNewSubject(e.target.value)}
          placeholder={tr(lang, 'Dodaj przedmiot do radaru NP (np. Fizyka)...', 'Add subject to NP radar...')}
          className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400"
        />
        <button
          type="submit"
          disabled={!newSubject.trim()}
          className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          {tr(lang, 'Dodaj', 'Add')}
        </button>
      </form>
    </section>
  );
}
