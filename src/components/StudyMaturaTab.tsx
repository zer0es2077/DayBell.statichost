import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Play,
  Plus,
  Square,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  AppLanguage,
  FocusLaunchContext,
  MajorExamProfile,
  MajorExamSubject,
  MajorExamTrack,
} from '../types';
import {
  MATURA_EXTENSION_PRESETS,
  createStarterMajorExamProfile,
} from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import { computeMajorExamSubjectStats } from '../utils/studentOsEngines';
import { formatShortDate } from '../utils/packingEngine';

interface StudyMaturaTabProps {
  lang: AppLanguage;
  todayYmd: string;
  profile: MajorExamProfile | undefined;
  onSaveProfile: (profile: MajorExamProfile) => void;
  onLaunchFocus: (ctx: FocusLaunchContext) => void;
}

export function StudyMaturaTab({
  lang,
  todayYmd,
  profile,
  onSaveProfile,
  onLaunchFocus,
}: StudyMaturaTabProps) {
  const activeProfile = useMemo(
    () => profile ?? createStarterMajorExamProfile('matura', todayYmd),
    [profile, todayYmd],
  );

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    activeProfile.subjects[0]?.id ?? '',
  );
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [customSubName, setCustomSubName] = useState('');
  const [customSubLevel, setCustomSubLevel] = useState<'podstawowy' | 'rozszerzony'>('rozszerzony');
  const [customSubDate, setCustomSubDate] = useState(`${activeProfile.examYear}-05-12`);
  const [customSubTarget, setCustomSubTarget] = useState('75');

  // Mock score logger
  const [mockTitle, setMockTitle] = useState('');
  const [mockPercent, setMockPercent] = useState('');
  const [mockDate, setMockDate] = useState(todayYmd);
  const [mockError, setMockError] = useState<string | null>(null);

  const selectedSubject = useMemo(
    () =>
      activeProfile.subjects.find((s) => s.id === selectedSubjectId) ??
      activeProfile.subjects[0] ??
      null,
    [activeProfile.subjects, selectedSubjectId],
  );

  const overallStats = useMemo(() => {
    const subs = activeProfile.subjects;
    const totalTopics = subs.reduce((acc, s) => acc + s.topics.length, 0);
    const doneTopics = subs.reduce((acc, s) => acc + s.topics.filter((t) => t.done).length, 0);
    const readiness = totalTopics > 0 ? Math.round((doneTopics / totalTopics) * 100) : 0;
    const soonestDays = subs.reduce((min, s) => {
      const d = computeMajorExamSubjectStats(s, todayYmd).daysRemaining;
      return d < min ? d : min;
    }, Number.POSITIVE_INFINITY);
    return {
      totalTopics,
      doneTopics,
      readiness,
      soonestDays: Number.isFinite(soonestDays) ? soonestDays : 0,
    };
  }, [activeProfile.subjects, todayYmd]);

  const handleSwitchTrack = (track: MajorExamTrack) => {
    const next = createStarterMajorExamProfile(track, todayYmd, activeProfile.examYear);
    onSaveProfile(next);
    setSelectedSubjectId(next.subjects[0]?.id ?? '');
  };

  const yearOptions = useMemo(() => {
    const baseYear = Math.max(2025, Number(todayYmd.slice(0, 4)) || new Date().getFullYear());
    const set = new Set<number>([activeProfile.examYear]);
    for (let i = 0; i < 5; i++) set.add(baseYear + i);
    return Array.from(set).sort((a, b) => a - b);
  }, [todayYmd, activeProfile.examYear]);

  const handleChangeYear = (year: number) => {
    if (!Number.isFinite(year) || year < 2025 || year > 2040) return;
    setCustomSubDate(`${year}-05-12`);
    onSaveProfile({
      ...activeProfile,
      examYear: year,
      subjects: activeProfile.subjects.map((s) => ({
        ...s,
        examDate: `${year}${s.examDate.slice(4)}`,
      })),
    });
  };

  const updateSubject = (subjectId: string, updater: (s: MajorExamSubject) => MajorExamSubject) => {
    onSaveProfile({
      ...activeProfile,
      subjects: activeProfile.subjects.map((s) => (s.id === subjectId ? updater(s) : s)),
    });
  };

  const handleAddExtensionPreset = (presetName: string) => {
    const preset = MATURA_EXTENSION_PRESETS.find((p) => p.name === presetName);
    if (!preset) return;
    const alreadyExists = activeProfile.subjects.some(
      (s) => s.level === 'rozszerzony' && s.name.toLowerCase() === preset.name.toLowerCase(),
    );
    if (alreadyExists) return;
    const created: MajorExamSubject = {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: preset.name,
      level: 'rozszerzony',
      examDate: `${activeProfile.examYear}-05-12`,
      targetPercent: 75,
      topics: preset.topics.map((t, idx) => ({
        id: `t-${Date.now()}-${idx}`,
        title: t,
        done: false,
      })),
      mockScores: [],
    };
    onSaveProfile({
      ...activeProfile,
      subjects: [...activeProfile.subjects, created],
    });
    setSelectedSubjectId(created.id);
    setShowAddSubject(false);
  };

  const handleAddCustomSubject = (e: FormEvent) => {
    e.preventDefault();
    const name = customSubName.trim();
    if (!name) return;
    const target = Math.max(30, Math.min(100, Number(customSubTarget) || 75));
    const created: MajorExamSubject = {
      id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      level: customSubLevel,
      examDate: customSubDate || `${activeProfile.examYear}-05-12`,
      targetPercent: target,
      topics: [],
      mockScores: [],
    };
    onSaveProfile({
      ...activeProfile,
      subjects: [...activeProfile.subjects, created],
    });
    setSelectedSubjectId(created.id);
    setCustomSubName('');
    setShowAddSubject(false);
  };

  const handleRemoveSubject = (subjectId: string) => {
    const remaining = activeProfile.subjects.filter((s) => s.id !== subjectId);
    onSaveProfile({ ...activeProfile, subjects: remaining });
    if (selectedSubject?.id === subjectId) {
      setSelectedSubjectId(remaining[0]?.id ?? '');
    }
  };

  const handleAddTopic = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSubject || !newTopicTitle.trim()) return;
    updateSubject(selectedSubject.id, (s) => ({
      ...s,
      topics: [
        ...s.topics,
        {
          id: `mt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title: newTopicTitle.trim(),
          done: false,
        },
      ],
    }));
    setNewTopicTitle('');
  };

  const handleLogMockScore = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSubject) return;
    if (mockPercent.trim() === '') {
      setMockError(tr(lang, 'Podaj wynik procentowy od 0 do 100.', 'Enter a percentage from 0 to 100.'));
      return;
    }
    const pct = Number(mockPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setMockError(tr(lang, 'Podaj wynik procentowy od 0 do 100.', 'Enter a percentage from 0 to 100.'));
      return;
    }
    setMockError(null);
    updateSubject(selectedSubject.id, (s) => ({
      ...s,
      mockScores: [
        ...s.mockScores,
        {
          id: `mock-${Date.now()}`,
          date: mockDate || todayYmd,
          title: mockTitle.trim() || tr(lang, 'Arkusz próbny CKE', 'Practice Mock Paper'),
          percent: Math.round(pct),
        },
      ],
    }));
    setMockTitle('');
    setMockPercent('');
  };

  const selectedStats = selectedSubject
    ? computeMajorExamSubjectStats(selectedSubject, todayYmd)
    : null;

  return (
    <div className="space-y-5">
      {/* Header Control Bar: Track Switcher + Exam Year + Overall KPI Strip */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
              {activeProfile.track === 'e8'
                ? tr(lang, 'Egzamin Ósmoklasisty (E8)', '8th Grade Exam (E8)')
                : tr(lang, 'Centrum Maturalne (CKE)', 'Matura Exam Hub (CKE)')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Odliczanie dni, sylabus zagadnień, wymagane tempo nauki i wyniki próbnych arkuszy',
                'Live countdowns, CKE syllabus readiness, weekly pace calculator, and mock exam scores',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-1">
              <button
                type="button"
                onClick={() => handleSwitchTrack('matura')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeProfile.track === 'matura'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                Matura
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTrack('e8')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeProfile.track === 'e8'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, 'Ósmoklasisty (E8)', 'E8 Exam')}
              </button>
            </div>

            <select
              aria-label={tr(lang, 'Rok egzaminu', 'Exam year')}
              value={activeProfile.examYear}
              onChange={(e) => handleChangeYear(Number(e.target.value))}
              className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-zinc-100"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Clean 3-metric summary row */}
        <div className="grid grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-zinc-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Do pierwszego egzaminu', 'Days until first exam')}
            </div>
            <div className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
              {overallStats.soonestDays >= 0
                ? `${overallStats.soonestDays} ${tr(lang, 'dni', 'days')}`
                : tr(lang, 'Po terminie', 'Passed')}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Gotowość sylabusa', 'Syllabus readiness')}
            </div>
            <div className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {overallStats.readiness}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Opanowane działy', 'Topics completed')}
            </div>
            <div className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
              {overallStats.doneTopics}/{overallStats.totalTopics}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-column split: Subjects list + Selected Subject Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Subjects & Add Extension */}
        <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Twoje egzaminy', 'Your Exams')}
            </h3>
            <button
              type="button"
              onClick={() => setShowAddSubject((v) => !v)}
              className="min-h-[34px] px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Dodaj przedmiot', 'Add subject')}</span>
            </button>
          </div>

          {showAddSubject && (
            <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-3">
              {activeProfile.track === 'matura' && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Szybkie rozszerzenie CKE:', 'Quick CKE extension preset:')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MATURA_EXTENSION_PRESETS.map((p) => {
                      const added = activeProfile.subjects.some(
                        (s) =>
                          s.level === 'rozszerzony' && s.name.toLowerCase() === p.name.toLowerCase(),
                      );
                      return (
                        <button
                          key={p.name}
                          type="button"
                          disabled={added}
                          onClick={() => handleAddExtensionPreset(p.name)}
                          className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium ${
                            added
                              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 cursor-default'
                              : 'bg-slate-100 dark:bg-zinc-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-700 dark:text-zinc-200'
                          }`}
                        >
                          {added ? `✓ ${p.name} (PR)` : `+ ${p.name} (PR)`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <form onSubmit={handleAddCustomSubject} className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <input
                  type="text"
                  value={customSubName}
                  onChange={(e) => setCustomSubName(e.target.value)}
                  placeholder={tr(lang, 'Własny przedmiot (np. WOS)', 'Custom subject')}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={customSubLevel}
                    onChange={(e) => setCustomSubLevel(e.target.value as 'podstawowy' | 'rozszerzony')}
                    className="min-h-[38px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-800 dark:text-zinc-200"
                  >
                    <option value="podstawowy">{tr(lang, 'Podstawowy (PP)', 'Basic (PP)')}</option>
                    <option value="rozszerzony">{tr(lang, 'Rozszerzony (PR)', 'Extended (PR)')}</option>
                  </select>
                  <input
                    type="date"
                    value={customSubDate}
                    onChange={(e) => setCustomSubDate(e.target.value)}
                    className="min-h-[38px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={30}
                    max={100}
                    value={customSubTarget}
                    onChange={(e) => setCustomSubTarget(e.target.value)}
                    placeholder="Cel %"
                    className="w-24 min-h-[38px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
                  />
                  <button
                    type="submit"
                    className="flex-1 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Dodaj egzamin', 'Add exam')}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
            {activeProfile.subjects.map((sub) => {
              const st = computeMajorExamSubjectStats(sub, todayYmd);
              const isSelected = selectedSubject?.id === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedSubjectId(sub.id)}
                  className={`w-full text-left py-3 px-2.5 rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {sub.name}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                      {st.daysRemaining >= 0 ? `${st.daysRemaining}d` : '—'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5">
                    <span>{sub.level === 'rozszerzony' ? 'PR' : 'PP'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{st.readinessPercent}%</span>
                    {st.latestMockPercent !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {tr(lang, 'Próbny', 'Mock')} {st.latestMockPercent}%
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Selected Subject Syllabus & Mock Scores */}
        <div className="lg:col-span-8 space-y-5">
          {!selectedSubject || !selectedStats ? (
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Dodaj pierwszy przedmiot egzaminacyjny.', 'Add your first exam subject.')}
            </div>
          ) : (
            <>
              {/* Subject Overview + Editable Date/Target */}
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-zinc-50">
                      {selectedSubject.name}{' '}
                      <span className="text-sm font-medium text-slate-500 dark:text-zinc-400">
                        ({selectedSubject.level === 'rozszerzony' ? 'Rozszerzony' : 'Podstawowy'})
                      </span>
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-2 mt-1">
                      <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        {selectedStats.daysRemaining >= 0
                          ? `${selectedStats.daysRemaining} ${tr(lang, 'dni do egzaminu', 'days left')}`
                          : tr(lang, 'Termin minął', 'Date passed')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {tr(lang, 'Tempo:', 'Pace:')} {selectedStats.weeklyPaceNeeded}{' '}
                        {tr(lang, 'działu/tydz.', 'topics/wk')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label={tr(lang, 'Data egzaminu', 'Exam date')}
                      value={selectedSubject.examDate}
                      onChange={(e) =>
                        updateSubject(selectedSubject.id, (s) => ({ ...s, examDate: e.target.value }))
                      }
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                      <Target className="w-3.5 h-3.5" />
                      <input
                        type="number"
                        min={30}
                        max={100}
                        value={selectedSubject.targetPercent}
                        onChange={(e) =>
                          updateSubject(selectedSubject.id, (s) => ({
                            ...s,
                            targetPercent: Math.max(30, Math.min(100, Number(e.target.value) || 30)),
                          }))
                        }
                        className="w-16 min-h-[36px] px-2 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs tabular-nums text-slate-900 dark:text-zinc-100"
                      />
                      <span>%</span>
                    </label>
                    {activeProfile.subjects.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSubject(selectedSubject.id)}
                        aria-label={tr(lang, 'Usuń przedmiot', 'Remove subject')}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Sylabus i działy CKE', 'CKE Syllabus Progress')}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {selectedStats.completedTopics}/{selectedStats.totalTopics} ({selectedStats.readinessPercent}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${selectedStats.readinessPercent}%` }}
                    />
                  </div>
                </div>

                {/* Add syllabus topic */}
                <form onSubmit={handleAddTopic} className="flex gap-2">
                  <input
                    type="text"
                    value={newTopicTitle}
                    onChange={(e) => setNewTopicTitle(e.target.value)}
                    placeholder={tr(lang, 'Dodaj dział lub lekturę do powtórki...', 'Add a syllabus topic...')}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {tr(lang, 'Dodaj', 'Add')}
                  </button>
                </form>

                {/* Topics checklist */}
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {selectedSubject.topics.map((topic) => (
                    <div key={topic.id} className="py-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateSubject(selectedSubject.id, (s) => ({
                            ...s,
                            topics: s.topics.map((t) => (t.id === topic.id ? { ...t, done: !t.done } : t)),
                          }))
                        }
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left min-h-[38px]"
                      >
                        {topic.done ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                        )}
                        <span
                          className={`text-sm ${
                            topic.done
                              ? 'line-through text-slate-400 dark:text-zinc-500'
                              : 'text-slate-900 dark:text-zinc-100'
                          }`}
                        >
                          {topic.title}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchFocus({
                              label: `${selectedSubject.name}: ${topic.title}`,
                              subject: selectedSubject.name,
                            })
                          }
                          title={tr(lang, 'Ucz się w Focus', 'Study in Focus')}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-zinc-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-center"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSubject(selectedSubject.id, (s) => ({
                              ...s,
                              topics: s.topics.filter((t) => t.id !== topic.id),
                            }))
                          }
                          aria-label={tr(lang, 'Usuń dział', 'Delete topic')}
                          className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mock Exam Scores Logger (Próbne arkusze %) */}
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>{tr(lang, 'Próbne arkusze (%)', 'Mock Exam Scores (%)')}</span>
                    </h4>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
                      {tr(lang, 'Cel:', 'Target:')} {selectedSubject.targetPercent}%
                      {selectedStats.averageMockPercent !== null &&
                        ` · ${tr(lang, 'Średnia:', 'Average:')} ${selectedStats.averageMockPercent}%`}
                    </div>
                  </div>
                </div>

                <form onSubmit={handleLogMockScore} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={mockTitle}
                    onChange={(e) => setMockTitle(e.target.value)}
                    placeholder={tr(lang, 'Nazwa (np. CKE Maj 2024)', 'Paper name (e.g. CKE May 2024)')}
                    className="sm:col-span-5 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={mockPercent}
                    onChange={(e) => setMockPercent(e.target.value)}
                    placeholder="%"
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-sm tabular-nums text-slate-900 dark:text-zinc-100"
                  />
                  <input
                    type="date"
                    value={mockDate}
                    onChange={(e) => setMockDate(e.target.value)}
                    className="sm:col-span-3 min-h-[40px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
                  />
                  <button
                    type="submit"
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {tr(lang, 'Zapisz', 'Log')}
                  </button>
                </form>
                {mockError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{mockError}</p>
                )}

                {selectedSubject.mockScores.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-3">
                    {tr(
                      lang,
                      'Wpisuj wyniki rozwiązanych arkuszy CKE, aby śledzić jak zbliżasz się do swojego celu.',
                      'Log solved practice papers to track progress toward your target score.',
                    )}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {[...selectedSubject.mockScores]
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((m) => {
                        const hitTarget = m.percent >= selectedSubject.targetPercent;
                        const passedMin = m.percent >= 30;
                        const barColor = hitTarget
                          ? 'bg-emerald-500'
                          : passedMin
                            ? 'bg-blue-500'
                            : 'bg-rose-500';
                        return (
                          <div key={m.id} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0 truncate">
                                <span className="font-semibold text-slate-900 dark:text-zinc-100">
                                  {m.title}
                                </span>
                                <span className="text-slate-400 dark:text-zinc-500 ml-2 font-mono tabular-nums">
                                  {formatShortDate(m.date, lang)}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`font-mono font-bold tabular-nums ${
                                    hitTarget
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : passedMin
                                        ? 'text-slate-900 dark:text-zinc-100'
                                        : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {m.percent}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSubject(selectedSubject.id, (s) => ({
                                      ...s,
                                      mockScores: s.mockScores.filter((x) => x.id !== m.id),
                                    }))
                                  }
                                  aria-label={tr(lang, 'Usuń wynik', 'Delete score')}
                                  className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                              <div className={`h-full ${barColor}`} style={{ width: `${m.percent}%` }} />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
