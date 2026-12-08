import { useMemo } from 'react';
import { CalendarDays, MapPin } from 'lucide-react';
import type { AppLanguage, PolishVoivodeship } from '../types';
import { tr } from '../utils/i18n';
import {
  formatShortDateRange,
  getUpcomingPolishSchoolBreaks,
  POLISH_VOIVODESHIPS,
} from '../utils/polishHolidays';

interface PolishHolidaysCardProps {
  lang: AppLanguage;
  todayYmd: string;
  voivodeship: PolishVoivodeship;
  onChangeVoivodeship: (v: PolishVoivodeship) => void;
}

export function PolishHolidaysCard({
  lang,
  todayYmd,
  voivodeship,
  onChangeVoivodeship,
}: PolishHolidaysCardProps) {
  const breaks = useMemo(
    () => getUpcomingPolishSchoolBreaks(todayYmd, voivodeship),
    [todayYmd, voivodeship],
  );

  return (
    <section className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{tr(lang, 'Odliczanie do przerw i ferii', 'Polish School Holidays Countdown')}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {tr(
              lang,
              'Ferie zimowe dopasowane do Twojego województwa + święta, majówka i wakacje.',
              'Regional winter break (Ferie zimowe) matched to your voivodeship plus national breaks.',
            )}
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300">
          <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <select
            value={voivodeship}
            onChange={(e) => onChangeVoivodeship(e.target.value as PolishVoivodeship)}
            aria-label={tr(lang, 'Województwo', 'Voivodeship')}
            className="min-h-[36px] rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-2.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
          >
            {POLISH_VOIVODESHIPS.map((v) => (
              <option key={v.id} value={v.id}>
                {lang === 'pl' ? v.labelPl : v.labelEn}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {breaks.slice(0, 6).map((brk) => (
          <div
            key={brk.id}
            className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">
                {lang === 'pl' ? brk.namePl : brk.nameEn}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                {formatShortDateRange(brk.startDate, brk.endDate, lang)} · {brk.totalDays}d
              </div>
            </div>
            <div className="text-right shrink-0">
              {brk.inProgress ? (
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  {tr(lang, 'Trwa!', 'Now!')}
                </span>
              ) : (
                <>
                  <div className="font-mono text-base font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {brk.daysUntil}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-zinc-400">
                    {brk.daysUntil === 1
                      ? tr(lang, 'dzień', 'day')
                      : tr(lang, 'dni', 'days')}
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
