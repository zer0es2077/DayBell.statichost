import { useMemo, useState, type FormEvent } from 'react';
import { Award, Check, FlaskConical, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { AppLanguage, GradeEntry } from '../types';
import { tr } from '../utils/i18n';
import { computeWeightedAverage, parsePolishGradeValue } from '../utils/studyEngines';

interface SimulatedGradeItem {
  id: string;
  subject: string;
  label: string;
  numericValue: number;
  weight: number;
}

interface GradeWhatIfSandboxProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  realGrades: GradeEntry[];
  onPromoteToRealGrade: (entry: GradeEntry) => void;
}

const SIM_QUICK_GRADES = ['6', '5+', '5', '4+', '4', '3+', '3', '2', '1'];

function computeOverallGpa(grades: GradeEntry[]): {
  overall: number | null;
  bySubject: Map<string, number>;
} {
  const grouped = new Map<string, GradeEntry[]>();
  for (const g of grades) {
    const key = g.subject.trim() || 'Szkoła';
    const list = grouped.get(key) ?? [];
    list.push(g);
    grouped.set(key, list);
  }
  const bySubject = new Map<string, number>();
  const avgs: number[] = [];
  for (const [sub, list] of grouped.entries()) {
    const res = computeWeightedAverage(list);
    if (res.average !== null) {
      bySubject.set(sub, res.average);
      avgs.push(res.average);
    }
  }
  const overall =
    avgs.length > 0
      ? Number((avgs.reduce((acc, v) => acc + v, 0) / avgs.length).toFixed(2))
      : null;
  return { overall, bySubject };
}

export function GradeWhatIfSandbox({
  lang,
  todayYmd,
  subjects,
  realGrades,
  onPromoteToRealGrade,
}: GradeWhatIfSandboxProps) {
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [goalGpa, setGoalGpa] = useState<number>(4.75);
  const [simSubject, setSimSubject] = useState<string>(subjects[0] || 'Matematyka');
  const [simLabel, setSimLabel] = useState<string>('5');
  const [simWeight, setSimWeight] = useState<number>(3);
  const [simulated, setSimulated] = useState<SimulatedGradeItem[]>([]);

  const baseline = useMemo(() => computeOverallGpa(realGrades), [realGrades]);

  const projected = useMemo(() => {
    if (simulated.length === 0) return baseline;
    const merged: GradeEntry[] = [
      ...realGrades,
      ...simulated.map((s) => ({
        id: s.id,
        subject: s.subject,
        label: s.label,
        numericValue: s.numericValue,
        weight: s.weight,
        category: tr(lang, 'Symulacja', 'Simulation'),
        date: todayYmd,
        countsToAverage: true,
        gradeKind: 'constituent' as const,
      })),
    ];
    return computeOverallGpa(merged);
  }, [baseline, lang, realGrades, simulated, todayYmd]);

  const activeGpa = projected.overall ?? baseline.overall;
  const gpaDelta =
    baseline.overall !== null && projected.overall !== null && simulated.length > 0
      ? Number((projected.overall - baseline.overall).toFixed(2))
      : 0;
  const reachesGoal = activeGpa !== null && activeGpa >= goalGpa;
  const gapToGoal =
    activeGpa !== null ? Number(Math.max(0, goalGpa - activeGpa).toFixed(2)) : null;
  const progressPct =
    activeGpa !== null ? Math.min(100, Math.max(0, Math.round((activeGpa / 6) * 100))) : 0;
  const goalMarkerPct = Math.min(100, Math.max(0, Math.round((goalGpa / 6) * 100)));

  const affectedSubjects = useMemo(() => {
    const names = Array.from(new Set(simulated.map((s) => s.subject)));
    return names.map((sub) => ({
      subject: sub,
      before: baseline.bySubject.get(sub) ?? null,
      after: projected.bySubject.get(sub) ?? null,
    }));
  }, [baseline.bySubject, projected.bySubject, simulated]);

  const handleAddSimulated = (e: FormEvent) => {
    e.preventDefault();
    const subject = simSubject.trim() || subjects[0] || 'Matematyka';
    const numericValue = parsePolishGradeValue(simLabel);
    if (numericValue === null || numericValue <= 0) return;
    setSimulated((prev) => [
      ...prev,
      {
        id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subject,
        label: simLabel.trim(),
        numericValue,
        weight: Math.max(1, Math.min(6, simWeight)),
      },
    ]);
  };

  const handlePromote = (item: SimulatedGradeItem) => {
    onPromoteToRealGrade({
      id: `grade-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: item.subject,
      label: item.label,
      numericValue: item.numericValue,
      weight: item.weight,
      category: tr(lang, 'Sprawdzian', 'Exam'),
      date: todayYmd,
      source: 'manual',
      countsToAverage: true,
      gradeKind: 'constituent',
    });
    setSimulated((prev) => prev.filter((x) => x.id !== item.id));
  };

  return (
    <section className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
      {/* Top Red-Stripe (Pasek 4.75) Goal Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
            <Award className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>
              {tr(lang, 'Cel paska i symulator „Co jeśli?”', 'Red-Stripe Goal & What-If Sandbox')}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {activeGpa === null
              ? tr(
                  lang,
                  'Dodaj lub pobierz oceny, aby sprawdzić dystans do świadectwa z paskiem (4.75).',
                  'Log or sync grades to track your distance to the 4.75 honors goal.',
                )
              : reachesGoal
                ? tr(
                    lang,
                    `Cel ${goalGpa.toFixed(2)} osiągnięty — aktualna średnia: ${activeGpa.toFixed(2)}`,
                    `Target ${goalGpa.toFixed(2)} reached — current GPA: ${activeGpa.toFixed(2)}`,
                  )
                : tr(
                    lang,
                    `Brakuje +${gapToGoal?.toFixed(2)} do celu ${goalGpa.toFixed(2)} (obecnie ${activeGpa.toFixed(2)})`,
                    `Need +${gapToGoal?.toFixed(2)} to hit ${goalGpa.toFixed(2)} (currently ${activeGpa.toFixed(2)})`,
                  )}
            {simulated.length > 0 && gpaDelta !== 0 && (
              <span
                className={`ml-1.5 font-mono font-semibold tabular-nums ${
                  gpaDelta > 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                ({gpaDelta > 0 ? `+${gpaDelta.toFixed(2)}` : gpaDelta.toFixed(2)}{' '}
                {tr(lang, 'w symulacji', 'simulated')})
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg">
            {[4.0, 4.75, 5.0].map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => setGoalGpa(target)}
                className={`px-2 min-h-[30px] text-[11px] font-mono font-semibold rounded-md transition-colors ${
                  goalGpa === target
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                {target.toFixed(2)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSandboxOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              sandboxOpen || simulated.length > 0
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:border-blue-500'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>
              {simulated.length > 0
                ? tr(lang, `Symulator (${simulated.length})`, `What-If (${simulated.length})`)
                : tr(lang, 'Symuluj oceny', 'Simulate Grades')}
            </span>
          </button>
        </div>
      </div>

      {/* GPA Progress Bar with Target Marker */}
      <div className="relative h-2 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
        <div
          className={`h-full transition-all ${reachesGoal ? 'bg-emerald-500' : 'bg-blue-600 dark:bg-blue-500'}`}
          style={{ width: `${progressPct}%` }}
        />
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60 dark:bg-white/70"
          style={{ left: `${goalMarkerPct}%` }}
          title={`${goalGpa.toFixed(2)}`}
        />
      </div>

      {/* Multi-Grade What-If Sandbox Drawer */}
      {sandboxOpen && (
        <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-3">
          <form onSubmit={handleAddSimulated} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                {tr(lang, 'Przedmiot', 'Subject')}
              </label>
              <input
                type="text"
                list="daybell-whatif-subjects"
                value={simSubject}
                onChange={(e) => setSimSubject(e.target.value)}
                placeholder={tr(lang, 'np. Matematyka', 'e.g. Math')}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-xs text-slate-900 dark:text-zinc-100"
              />
              <datalist id="daybell-whatif-subjects">
                {subjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                {tr(lang, 'Hipotetyczna ocena', 'Hypothetical grade')}
              </label>
              <select
                value={simLabel}
                onChange={(e) => setSimLabel(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-2.5 text-xs font-mono text-slate-900 dark:text-zinc-100"
              >
                {SIM_QUICK_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                {tr(lang, 'Waga', 'Weight')}
              </label>
              <select
                value={simWeight}
                onChange={(e) => setSimWeight(Number(e.target.value))}
                className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-2.5 text-xs font-mono text-slate-900 dark:text-zinc-100"
              >
                {[1, 2, 3, 4, 5, 6].map((w) => (
                  <option key={w} value={w}>
                    ×{w}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                {tr(lang, 'Testuj', 'Test')}
              </button>
            </div>
          </form>

          {simulated.length > 0 && (
            <div className="space-y-2.5">
              {/* Subject Impact Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {affectedSubjects.map((row) => (
                  <div
                    key={row.subject}
                    className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800 dark:text-zinc-200 truncate">
                      {row.subject}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                      {row.before !== null ? row.before.toFixed(2) : '—'} →{' '}
                      <strong className="text-blue-600 dark:text-blue-400">
                        {row.after !== null ? row.after.toFixed(2) : '—'}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>

              {/* Queued Hypothetical Grades */}
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 rounded-lg border border-slate-200 dark:border-zinc-800">
                {simulated.map((item) => (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {item.subject}
                      </span>
                      <span className="text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                        {' '}· {item.label} (×{item.weight})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePromote(item)}
                        className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-md text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                      >
                        <Check className="h-3 w-3" />
                        {tr(lang, 'Zapisz ocenę', 'Save Real')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSimulated((prev) => prev.filter((x) => x.id !== item.id))}
                        aria-label={tr(lang, 'Usuń z symulacji', 'Remove')}
                        className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Symulowane oceny nie zmieniają Twojego prawdziwego dziennika.',
                    'Simulated grades never alter your real gradebook until saved.',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setSimulated([])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  {tr(lang, 'Wyczyść', 'Clear')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
