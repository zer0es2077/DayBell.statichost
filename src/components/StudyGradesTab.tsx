import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardPaste,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Target,
  Trash2,
} from 'lucide-react';
import type {
  AppLanguage,
  AttendanceSubjectRecord,
  GradeEntry,
  GradeKind,
  PolishVoivodeship,
} from '../types';
import { tr } from '../utils/i18n';
import {
  computeAttendanceStats,
  computeWeightedAverage,
  parsePastedGradesText,
  parsePolishGradeValue,
  simulateNeededGrade,
} from '../utils/studyEngines';
import { GradeWhatIfSandbox } from './GradeWhatIfSandbox';
import { PolishHolidaysCard } from './PolishHolidaysCard';

interface StudyGradesTabProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  grades: GradeEntry[];
  subjectGradeTargets: Record<string, number>;
  attendance: AttendanceSubjectRecord[];
  onSaveGrades: (grades: GradeEntry[]) => void;
  onSaveGradeTargets: (targets: Record<string, number>) => void;
  onSaveAttendance: (records: AttendanceSubjectRecord[]) => void;
  onOpenLibrusSyncSettings?: () => void;
  voivodeship?: PolishVoivodeship;
  onChangeVoivodeship?: (v: PolishVoivodeship) => void;
}

type InnerMode = 'grades' | 'attendance';
type SemesterFilter = 'all' | 1 | 2;

function formatGradeKindLabel(kind: GradeKind | undefined, lang: AppLanguage): string {
  switch (kind) {
    case 'final':
      return tr(lang, 'Roczna', 'Final');
    case 'final-prop':
      return tr(lang, 'Prop. roczna', 'Prop. Final');
    case 'semester':
      return tr(lang, 'Śródroczna', 'Sem. Grade');
    case 'semester-prop':
      return tr(lang, 'Prop. śródroczna', 'Prop. Sem.');
    default:
      return '';
  }
}

const QUICK_GRADES = ['6', '5+', '5', '4+', '4', '3+', '3', '2+', '2', '1'];

export function StudyGradesTab({
  lang,
  todayYmd,
  subjects,
  grades,
  subjectGradeTargets,
  attendance,
  onSaveGrades,
  onSaveGradeTargets,
  onSaveAttendance,
  onOpenLibrusSyncSettings,
  voivodeship = 'mazowieckie',
  onChangeVoivodeship,
}: StudyGradesTabProps) {
  const [innerMode, setInnerMode] = useState<InnerMode>('grades');
  const [semesterFilter, setSemesterFilter] = useState<SemesterFilter>('all');
  const [selectedGradeId, setSelectedGradeId] = useState<string | null>(null);

  // Add grade form state
  const [subjectInput, setSubjectInput] = useState(subjects[0] || 'Matematyka');
  const [gradeLabel, setGradeLabel] = useState('5');
  const [weight, setWeight] = useState(2);
  const [category, setCategory] = useState(tr(lang, 'Sprawdzian', 'Exam'));
  const [gradeError, setGradeError] = useState<string | null>(null);

  // Paste importer state
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteStatus, setPasteStatus] = useState<string | null>(null);

  // Per-subject next weight for goal simulator
  const [simWeights, setSimWeights] = useState<Record<string, number>>({});
  const [expandedSimSubject, setExpandedSimSubject] = useState<string | null>(null);

  // Attendance custom subject add
  const [newAttSubject, setNewAttSubject] = useState('');

  // All known subjects (timetable + graded + attendance)
  const allSubjects = useMemo(() => {
    const set = new Set<string>();
    subjects.forEach((s) => s.trim() && set.add(s.trim()));
    grades.forEach((g) => g.subject.trim() && set.add(g.subject.trim()));
    attendance.forEach((a) => a.subject.trim() && set.add(a.subject.trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [subjects, grades, attendance]);

  const hasSemesters = useMemo(
    () => grades.some((g) => g.semester === 1 || g.semester === 2),
    [grades],
  );

  const librusGradeCount = useMemo(
    () => grades.filter((g) => g.source === 'librus').length,
    [grades],
  );

  const visibleGrades = useMemo(() => {
    if (semesterFilter === 'all') return grades;
    return grades.filter((g) => g.semester === semesterFilter || g.semester === undefined);
  }, [grades, semesterFilter]);

  // Group grades by subject
  const gradesBySubject = useMemo(() => {
    const map = new Map<string, GradeEntry[]>();
    for (const g of visibleGrades) {
      const key = g.subject.trim() || tr(lang, 'Szkoła', 'School');
      const list = map.get(key) ?? [];
      list.push(g);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pl'));
  }, [visibleGrades, lang]);

  // Overall GPA (average of subject weighted averages, Polish school convention)
  const overallSummary = useMemo(() => {
    const subjectAverages: number[] = [];
    for (const [, list] of gradesBySubject) {
      const res = computeWeightedAverage(list);
      if (res.average !== null) subjectAverages.push(res.average);
    }
    const overallGpa =
      subjectAverages.length > 0
        ? Number(
            (subjectAverages.reduce((acc, v) => acc + v, 0) / subjectAverages.length).toFixed(2),
          )
        : null;
    return {
      overallGpa,
      subjectCount: gradesBySubject.length,
      totalGrades: visibleGrades.length,
    };
  }, [gradesBySubject, visibleGrades.length]);

  // Attendance rows merging timetable subjects + saved records
  const attendanceRows = useMemo(() => {
    const bySub = new Map<string, AttendanceSubjectRecord>();
    for (const sub of allSubjects) {
      bySub.set(sub, { subject: sub, attended: 0, absent: 0, late: 0 });
    }
    for (const rec of attendance) {
      bySub.set(rec.subject, rec);
    }
    return Array.from(bySub.values())
      .map((rec) => ({ rec, stats: computeAttendanceStats(rec) }))
      .sort((a, b) => {
        // Put risk subjects first if they have data
        const aRisk = a.stats.total > 0 && a.stats.status !== 'safe' ? 0 : 1;
        const bRisk = b.stats.total > 0 && b.stats.status !== 'safe' ? 0 : 1;
        if (aRisk !== bRisk) return aRisk - bRisk;
        return a.rec.subject.localeCompare(b.rec.subject, 'pl');
      });
  }, [allSubjects, attendance]);

  const attendanceAtRiskCount = useMemo(
    () =>
      attendanceRows.filter((r) => r.stats.total > 0 && r.stats.status !== 'safe').length,
    [attendanceRows],
  );

  const handleAddGrade = (e: FormEvent) => {
    e.preventDefault();
    const numeric = parsePolishGradeValue(gradeLabel);
    const sub = subjectInput.trim();
    if (!sub) {
      setGradeError(tr(lang, 'Wpisz nazwę przedmiotu.', 'Enter a subject name.'));
      return;
    }
    if (numeric === null) {
      setGradeError(
        tr(
          lang,
          'Wpisz poprawną ocenę w skali 1–6 (np. 5, 4+, 3-, 4.5).',
          'Enter a valid grade from 1 to 6 (e.g. 5, 4+, 3-, 4.5).',
        ),
      );
      return;
    }
    setGradeError(null);
    const entry: GradeEntry = {
      id: `gr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: sub,
      label: gradeLabel.trim(),
      numericValue: numeric,
      weight: Math.max(1, Math.min(6, Number(weight) || 1)),
      category: category.trim() || tr(lang, 'Ocena', 'Grade'),
      date: todayYmd,
      source: 'manual',
      countsToAverage: true,
      gradeKind: 'constituent',
    };
    onSaveGrades([entry, ...grades]);
  };

  const handleDeleteGrade = (id: string) => {
    if (selectedGradeId === id) setSelectedGradeId(null);
    onSaveGrades(grades.filter((g) => g.id !== id));
  };

  const handlePasteImport = () => {
    const parsed = parsePastedGradesText(pasteText, todayYmd).map((g) => ({
      ...g,
      source: 'paste' as const,
      countsToAverage: true,
      gradeKind: 'constituent' as const,
    }));
    if (parsed.length === 0) {
      setPasteStatus(
        tr(
          lang,
          'Nie wykryto ocen. Przykład: Matematyka: 5 (waga 3), 4+ (2), 3',
          'No grades detected. Example: Math: 5 (3), 4+ (2), 3',
        ),
      );
      return;
    }
    onSaveGrades([...parsed, ...grades]);
    setPasteText('');
    setPasteStatus(
      tr(
        lang,
        `Dodano ${parsed.length} ocen z wklejonego tekstu.`,
        `Imported ${parsed.length} grades from pasted text.`,
      ),
    );
  };

  const updateAttendanceCount = (
    subject: string,
    field: 'attended' | 'absent' | 'late',
    delta: number,
  ) => {
    const existing = attendance.find((a) => a.subject === subject) ?? {
      subject,
      attended: 0,
      absent: 0,
      late: 0,
    };
    const nextRec: AttendanceSubjectRecord = {
      ...existing,
      [field]: Math.max(0, existing[field] + delta),
    };
    const filtered = attendance.filter((a) => a.subject !== subject);
    onSaveAttendance([...filtered, nextRec]);
  };

  const handleAddAttendanceSubject = (e: FormEvent) => {
    e.preventDefault();
    const clean = newAttSubject.trim();
    if (!clean) return;
    if (!attendance.some((a) => a.subject.toLowerCase() === clean.toLowerCase())) {
      onSaveAttendance([...attendance, { subject: clean, attended: 1, absent: 0, late: 0 }]);
    }
    setNewAttSubject('');
  };

  return (
    <div className="space-y-5">
      {/* Top KPI summary bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Średnia ogólna', 'Overall GPA')}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
              {overallSummary.overallGpa !== null ? overallSummary.overallGpa.toFixed(2) : '—'}
            </span>
            {overallSummary.overallGpa !== null && overallSummary.overallGpa >= 4.75 && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {tr(lang, 'Pasek', 'Honors')}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-500">
            {tr(lang, 'Próg paska: 4.75', 'Honors target: 4.75')}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Wpisane oceny', 'Grades logged')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
            {overallSummary.totalGrades}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-500">
            {tr(
              lang,
              `${overallSummary.subjectCount} przedmiotów`,
              `${overallSummary.subjectCount} subjects`,
            )}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Strażnik 50%', '50% Guard')}
          </div>
          <div
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              attendanceAtRiskCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {attendanceAtRiskCount === 0
              ? tr(lang, 'OK', 'OK')
              : `${attendanceAtRiskCount} ${tr(lang, 'alert', 'risk')}`}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-500">
            {tr(lang, 'Próg klasyfikacji >50%', 'Classification >50%')}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3.5 flex flex-col justify-between">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Widok sekcji', 'Section view')}
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setInnerMode('grades')}
              className={`min-h-[34px] rounded-md text-xs font-semibold transition-colors ${
                innerMode === 'grades'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              {tr(lang, 'Oceny', 'Grades')}
            </button>
            <button
              type="button"
              onClick={() => setInnerMode('attendance')}
              className={`min-h-[34px] rounded-md text-xs font-semibold transition-colors ${
                innerMode === 'attendance'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              {tr(lang, 'Frekwencja', 'Attendance')}
            </button>
          </div>
        </div>
      </div>

      {innerMode === 'grades' ? (
        <div className="space-y-4">
          {/* Red-Stripe (Pasek 4.75) Goal & Multi-Grade What-If Sandbox */}
          <GradeWhatIfSandbox
            lang={lang}
            todayYmd={todayYmd}
            subjects={allSubjects}
            realGrades={visibleGrades}
            onPromoteToRealGrade={(entry) => onSaveGrades([...grades, entry])}
          />

          {/* Quick add grade + paste toggle */}
          <form
            onSubmit={handleAddGrade}
            className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {tr(lang, 'Dodaj ocenę (skala 1–6 z wagą)', 'Add Grade (1–6 Weighted)')}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenLibrusSyncSettings && (
                  <button
                    type="button"
                    onClick={onOpenLibrusSyncSettings}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/70 hover:bg-blue-100 dark:hover:bg-blue-950/80 rounded-lg min-h-[34px] px-2.5 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {tr(lang, 'Pobierz z Librusa', 'Sync from Librus')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPasteOpen((v) => !v);
                    setPasteStatus(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline min-h-[34px] px-2"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  {tr(lang, 'Wklej tekst ocen', 'Paste Grades')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  {tr(lang, 'Przedmiot', 'Subject')}
                </label>
                <input
                  type="text"
                  list="daybell-grade-subjects"
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  placeholder={tr(lang, 'np. Matematyka', 'e.g. Mathematics')}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <datalist id="daybell-grade-subjects">
                  {allSubjects.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  {tr(lang, 'Ocena', 'Grade')}
                </label>
                <input
                  type="text"
                  value={gradeLabel}
                  onChange={(e) => setGradeLabel(e.target.value)}
                  placeholder="5, 4+, 3-"
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-sm font-mono text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  {tr(lang, 'Waga', 'Weight')}
                </label>
                <select
                  value={weight}
                  onChange={(e) => setWeight(Number(e.target.value))}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-sm font-mono text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                >
                  {[1, 2, 3, 4, 5, 6].map((w) => (
                    <option key={w} value={w}>
                      ×{w}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  {tr(lang, 'Kategoria', 'Category')}
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder={tr(lang, 'Sprawdzian', 'Exam')}
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  {tr(lang, 'Dodaj', 'Add')}
                </button>
              </div>
            </div>

            {/* Quick grade selector buttons */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-zinc-400 mr-1">
                {tr(lang, 'Szybki wybór:', 'Quick pick:')}
              </span>
              {QUICK_GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGradeLabel(g);
                    setGradeError(null);
                  }}
                  className={`min-h-[30px] min-w-[34px] px-2 rounded-md text-xs font-mono font-semibold border transition-colors ${
                    gradeLabel === g
                      ? 'bg-sky-600 border-sky-600 text-white'
                      : 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            {gradeError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{gradeError}</p>
            )}

            {/* Collapsible Librus / Vulcan grade text importer */}
            {pasteOpen && (
              <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Wklej oceny linia po linii (np. "Matematyka: 5 (waga 3), 4+ (2), 3" lub skopiowane z tabeli ocen).',
                    'Paste grades line by line (e.g. "Math: 5 (3), 4+ (2), 3" or copied from your gradebook table).',
                  )}
                </p>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={tr(
                    lang,
                    'Matematyka: 5 (waga 3), 4+ (2), 3\nJęzyk angielski: 6 (2), 5 (1)',
                    'Math: 5 (3), 4+ (2), 3\nEnglish: 6 (2), 5 (1)',
                  )}
                  className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-3 text-sm font-mono text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {pasteStatus ? (
                    <span className="text-xs text-sky-700 dark:text-sky-400 font-medium">
                      {pasteStatus}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={handlePasteImport}
                    className="min-h-[40px] px-4 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity"
                  >
                    {tr(lang, 'Importuj oceny', 'Import Grades')}
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Semester Filter & Librus Sync Indicator */}
          {(hasSemesters || librusGradeCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {hasSemesters ? (
                <div
                  role="group"
                  aria-label={tr(lang, 'Filtr semestru', 'Semester filter')}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-1"
                >
                  {(
                    [
                      ['all', tr(lang, 'Cały rok', 'All Year')],
                      [1, tr(lang, 'Semestr I', 'Semester 1')],
                      [2, tr(lang, 'Semestr II', 'Semester 2')],
                    ] as Array<[SemesterFilter, string]>
                  ).map(([val, lbl]) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setSemesterFilter(val)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                        semesterFilter === val
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}

              {librusGradeCount > 0 && (
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    `${librusGradeCount} ocen zsynchronizowanych z Librusa · kliknij ocenę, aby zobaczyć opis`,
                    `${librusGradeCount} grades synced from Librus · tap any grade for details`,
                  )}
                </span>
              )}
            </div>
          )}

          {/* Subject Gradebook & Goal Simulator list */}
          {gradesBySubject.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-8 text-center">
              <Calculator className="w-8 h-8 mx-auto text-slate-400 dark:text-zinc-600 mb-2" />
              <p className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                {tr(lang, 'Brak zapisanych ocen', 'No grades logged yet')}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                {tr(
                  lang,
                  'Pobierz oceny automatycznie z Librusa albo dodaj je ręcznie, aby zobaczyć średnią ważoną i policzyć, jakiej oceny potrzebujesz na lepszy stopień.',
                  'Pull your grades automatically from Librus or add them above to see weighted averages and calculate what grade you need next.',
                )}
              </p>
              {onOpenLibrusSyncSettings && (
                <button
                  type="button"
                  onClick={onOpenLibrusSyncSettings}
                  className="mt-4 min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {tr(lang, 'Połącz i pobierz oceny z Librusa', 'Connect & Pull Grades from Librus')}
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800">
              {gradesBySubject.map(([subject, list]) => {
                const constituentGrades = list.filter(
                  (g) => !g.gradeKind || g.gradeKind === 'constituent',
                );
                const classificationGrades = list.filter(
                  (g) => g.gradeKind && g.gradeKind !== 'constituent',
                );
                const stats = computeWeightedAverage(list);
                const target = subjectGradeTargets[subject] ?? 4.75;
                const nextW = simWeights[subject] ?? 3;
                const sim = simulateNeededGrade(list, target, nextW);
                const isExpanded = expandedSimSubject === subject;
                const selectedInSubject = list.find((g) => g.id === selectedGradeId) ?? null;

                return (
                  <div key={subject} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          {subject}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-zinc-400">
                          {tr(
                            lang,
                            `${constituentGrades.length} ocen · suma wag ${stats.totalWeight}`,
                            `${constituentGrades.length} grades · total weight ${stats.totalWeight}`,
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {classificationGrades.map((cg) => (
                          <button
                            key={cg.id}
                            type="button"
                            onClick={() =>
                              setSelectedGradeId((prev) => (prev === cg.id ? null : cg.id))
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5"
                          >
                            <span className="text-[11px] font-medium">
                              {formatGradeKindLabel(cg.gradeKind, lang)}:
                            </span>
                            <span className="font-mono font-bold">{cg.label}</span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSimSubject(isExpanded ? null : subject)
                          }
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors"
                        >
                          <Target className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          {tr(lang, 'Symulator celu', 'Goal Simulator')}
                        </button>
                        <div className="text-right min-w-[48px]">
                          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                            {stats.average !== null ? stats.average.toFixed(2) : '—'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Grade chips with tap-for-details + 1-tap remove */}
                    <div className="flex flex-wrap gap-1.5">
                      {constituentGrades.map((g) => {
                        const nonAvg = g.countsToAverage === false || g.weight <= 0 || g.numericValue <= 0;
                        const isSelected = selectedGradeId === g.id;
                        const tooltipText = [
                          g.category,
                          g.weight > 0 ? `${tr(lang, 'Waga', 'Weight')}: ×${g.weight}` : tr(lang, 'Nie liczy się do średniej', 'Not in average'),
                          g.date,
                          g.teacher,
                          g.note,
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <div
                            key={g.id}
                            title={tooltipText}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                              isSelected
                                ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/50'
                                : nonAvg
                                  ? 'border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-950/50 text-slate-500 dark:text-zinc-400'
                                  : 'border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedGradeId((prev) => (prev === g.id ? null : g.id))
                              }
                              className="inline-flex items-center gap-1.5 text-left"
                            >
                              <span
                                className={`font-mono font-bold ${
                                  nonAvg
                                    ? 'text-slate-600 dark:text-zinc-400'
                                    : 'text-slate-900 dark:text-zinc-100'
                                }`}
                              >
                                {g.label}
                              </span>
                              {!nonAvg && (
                                <span className="text-slate-500 dark:text-zinc-400 font-mono text-[11px]">
                                  ×{g.weight}
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGrade(g.id)}
                              aria-label={tr(lang, 'Usuń ocenę', 'Remove grade')}
                              className="ml-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Tap-to-inspect Librus / grade metadata detail bar */}
                    {selectedInSubject && (
                      <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 px-3 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900 dark:text-zinc-100">
                            <span className="font-mono text-sm">{selectedInSubject.label}</span>
                            <span>{selectedInSubject.category}</span>
                            {selectedInSubject.weight > 0 && selectedInSubject.countsToAverage !== false ? (
                              <span className="font-mono text-slate-500 dark:text-zinc-400">
                                ({tr(lang, 'waga', 'weight')} ×{selectedInSubject.weight})
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-zinc-400 font-normal">
                                ({tr(lang, 'nie wlicza się do średniej', 'excluded from average')})
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                            {selectedInSubject.date}
                            {selectedInSubject.semester ? ` · Sem. ${selectedInSubject.semester}` : ''}
                            {selectedInSubject.source === 'librus' ? ' · Librus' : ''}
                          </span>
                        </div>
                        {selectedInSubject.teacher && (
                          <div className="text-slate-600 dark:text-zinc-400">
                            {tr(lang, 'Nauczyciel:', 'Teacher:')} {selectedInSubject.teacher}
                          </div>
                        )}
                        {selectedInSubject.note && (
                          <div className="text-slate-700 dark:text-zinc-300 leading-relaxed">
                            {tr(lang, 'Komentarz:', 'Comment:')} {selectedInSubject.note}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Interactive Goal Simulator */}
                    {isExpanded && (
                      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800/80 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-zinc-400">
                            <span>{tr(lang, 'Cel średniej:', 'Target avg:')}</span>
                            <input
                              type="number"
                              min={1.5}
                              max={6}
                              step={0.05}
                              value={target}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (Number.isFinite(v) && v >= 1 && v <= 6) {
                                  onSaveGradeTargets({
                                    ...subjectGradeTargets,
                                    [subject]: v,
                                  });
                                }
                              }}
                              className="w-20 min-h-[34px] rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-2 font-mono text-slate-900 dark:text-zinc-100"
                            />
                          </label>

                          <label className="inline-flex items-center gap-2 text-slate-600 dark:text-zinc-400">
                            <span>{tr(lang, 'Waga kolejnej oceny:', 'Next weight:')}</span>
                            <select
                              value={nextW}
                              onChange={(e) =>
                                setSimWeights((prev) => ({
                                  ...prev,
                                  [subject]: Number(e.target.value),
                                }))
                              }
                              className="min-h-[34px] rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-2 font-mono text-slate-900 dark:text-zinc-100"
                            >
                              {[1, 2, 3, 4, 5, 6].map((w) => (
                                <option key={w} value={w}>
                                  ×{w}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="text-xs font-medium">
                          {sim.alreadyMet ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-4 h-4" />
                              {tr(
                                lang,
                                `Cel ${target.toFixed(2)} jest już osiągnięty!`,
                                `Target ${target.toFixed(2)} is already met!`,
                              )}
                            </span>
                          ) : sim.achievable ? (
                            <span className="text-sky-700 dark:text-sky-400">
                              {tr(
                                lang,
                                `Aby osiągnąć ${target.toFixed(2)}, potrzebujesz kolejnej oceny co najmniej `,
                                `To reach ${target.toFixed(2)}, your next grade (×${nextW}) must be at least `,
                              )}
                              <strong className="font-mono">{sim.neededValue.toFixed(2)}</strong>
                              {tr(lang, ` (waga ×${nextW}).`, '.')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              {tr(
                                lang,
                                `Jedna ocena (×${nextW}) nie wystarczy — nawet z 6 średnia wyniesie ${sim.projectedIfMax.toFixed(2)}.`,
                                `One grade (×${nextW}) isn't enough — even a 6 brings you to ${sim.projectedIfMax.toFixed(2)}.`,
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* 50% Attendance Guard View */
        <div className="space-y-4">
          <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {tr(lang, 'Strażnik frekwencji 50%', '50% Classification Attendance Guard')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {tr(
                  lang,
                  'Aby uzyskać klasyfikację z przedmiotu, musisz mieć ponad 50% obecności. Spóźnienia liczą się jako obecność.',
                  'To stay classified in a subject you must stay above 50% attendance. Late arrivals count as present.',
                )}
              </p>
            </div>
            <form onSubmit={handleAddAttendanceSubject} className="flex items-center gap-2">
              <input
                type="text"
                value={newAttSubject}
                onChange={(e) => setNewAttSubject(e.target.value)}
                placeholder={tr(lang, 'Dodaj przedmiot...', 'Add subject...')}
                className="min-h-[40px] w-44 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 px-3 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="submit"
                className="min-h-[40px] px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800">
            {attendanceRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                {tr(
                  lang,
                  'Dodaj plan lekcji albo wpisz przedmiot powyżej, aby śledzić frekwencję.',
                  'Import your timetable or add a subject above to track attendance.',
                )}
              </div>
            ) : (
              attendanceRows.map(({ rec, stats }) => {
                const statusColor =
                  stats.total === 0
                    ? 'text-slate-500 dark:text-zinc-400'
                    : stats.status === 'safe'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : stats.status === 'caution'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-700 dark:text-rose-400';

                const barColor =
                  stats.total === 0
                    ? 'bg-slate-300 dark:bg-zinc-700'
                    : stats.status === 'safe'
                      ? 'bg-emerald-500'
                      : stats.status === 'caution'
                        ? 'bg-amber-500'
                        : 'bg-rose-500';

                return (
                  <div key={rec.subject} className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                            {rec.subject}
                          </h4>
                          {stats.total > 0 && (
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${statusColor}`}
                            >
                              {stats.status === 'safe' ? (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              ) : (
                                <ShieldAlert className="w-3.5 h-3.5" />
                              )}
                              {stats.status === 'safe'
                                ? tr(lang, 'Bezpieczna', 'Safe')
                                : stats.status === 'caution'
                                  ? tr(lang, 'Uwaga', 'Caution')
                                  : tr(lang, 'Zagrożenie <50%', 'At Risk <50%')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                          {stats.total === 0
                            ? tr(lang, 'Brak wpisów', 'No lessons logged yet')
                            : stats.percent > 50
                              ? tr(
                                  lang,
                                  `Możesz opuścić maks. ${stats.safeAbsencesLeft} kolejnych lekcji powyżej 50%`,
                                  `Up to ${stats.safeAbsencesLeft} more absences before hitting 50%`,
                                )
                              : tr(
                                  lang,
                                  `Potrzebujesz ${stats.classesNeededToReach50} obecności z rzędu, aby przekroczyć 50%`,
                                  `Need ${stats.classesNeededToReach50} attended classes in a row to exceed 50%`,
                                )}
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                          {stats.total === 0 ? '—' : `${stats.percent.toFixed(1)}%`}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                          {rec.attended}✓ · {rec.absent}✗ · {rec.late}⏱
                        </div>
                      </div>
                    </div>

                    {/* Progress bar with 50% threshold tick */}
                    <div className="relative h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${barColor}`}
                        style={{ width: `${stats.total === 0 ? 0 : Math.min(100, stats.percent)}%` }}
                      />
                      <div
                        className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-slate-900/40 dark:bg-white/50"
                        title="50%"
                      />
                    </div>

                    {/* 1-tap attendance counters */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <div className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => updateAttendanceCount(rec.subject, 'attended', 1)}
                          className={`min-h-[40px] px-3 border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors ${
                            rec.attended > 0 ? 'rounded-l-lg' : 'rounded-lg'
                          }`}
                        >
                          + {tr(lang, 'Obecny', 'Present')} ({rec.attended})
                        </button>
                        {rec.attended > 0 && (
                          <button
                            type="button"
                            onClick={() => updateAttendanceCount(rec.subject, 'attended', -1)}
                            aria-label={tr(lang, 'Cofnij obecność', 'Decrease present')}
                            className="min-h-[40px] px-2 rounded-r-lg border border-l-0 border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                          >
                            −
                          </button>
                        )}
                      </div>

                      <div className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => updateAttendanceCount(rec.subject, 'absent', 1)}
                          className={`min-h-[40px] px-3 border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/40 text-xs font-semibold text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors ${
                            rec.absent > 0 ? 'rounded-l-lg' : 'rounded-lg'
                          }`}
                        >
                          + {tr(lang, 'Nieobecny', 'Absent')} ({rec.absent})
                        </button>
                        {rec.absent > 0 && (
                          <button
                            type="button"
                            onClick={() => updateAttendanceCount(rec.subject, 'absent', -1)}
                            aria-label={tr(lang, 'Cofnij nieobecność', 'Decrease absent')}
                            className="min-h-[40px] px-2 rounded-r-lg border border-l-0 border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 text-xs font-bold text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                          >
                            −
                          </button>
                        )}
                      </div>

                      <div className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => updateAttendanceCount(rec.subject, 'late', 1)}
                          className={`min-h-[40px] px-3 border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/40 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors ${
                            rec.late > 0 ? 'rounded-l-lg' : 'rounded-lg'
                          }`}
                        >
                          + {tr(lang, 'Spóźn.', 'Late')} ({rec.late})
                        </button>
                        {rec.late > 0 && (
                          <button
                            type="button"
                            onClick={() => updateAttendanceCount(rec.subject, 'late', -1)}
                            aria-label={tr(lang, 'Cofnij spóźnienie', 'Decrease late')}
                            className="min-h-[40px] px-2 rounded-r-lg border border-l-0 border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60"
                          >
                            −
                          </button>
                        )}
                      </div>
                      {stats.total > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const filtered = attendance.filter(
                              (a) => a.subject !== rec.subject,
                            );
                            onSaveAttendance(filtered);
                          }}
                          className="ml-auto min-h-[36px] px-2 text-xs text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          {tr(lang, 'Zeruj', 'Reset')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Polish School Holidays & Voivodeship Ferie Countdown */}
          <PolishHolidaysCard
            lang={lang}
            todayYmd={todayYmd}
            voivodeship={voivodeship}
            onChangeVoivodeship={(v) => onChangeVoivodeship?.(v)}
          />
        </div>
      )}
    </div>
  );
}
