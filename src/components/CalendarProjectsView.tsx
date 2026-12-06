import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  FolderKanban,
  Play,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  AppLanguage,
  FocusLaunchContext,
  SchoolProject,
} from '../types';
import { PROJECT_TEMPLATES } from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import { addDaysYmd, daysBetweenYmd, formatShortDate } from '../utils/packingEngine';
import { distributeMilestoneDates } from '../utils/studentOsEngines';

interface CalendarProjectsViewProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  projects: SchoolProject[];
  onSaveProjects: (projects: SchoolProject[]) => void;
  onLaunchFocus?: (ctx: FocusLaunchContext) => void;
}

export function CalendarProjectsView({
  lang,
  todayYmd,
  subjects,
  projects,
  onSaveProjects,
  onLaunchFocus,
}: CalendarProjectsViewProps) {
  const [composerOpen, setComposerOpen] = useState(projects.length === 0);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(subjects[0] || 'Historia');
  const [deadlineDate, setDeadlineDate] = useState(addDaysYmd(todayYmd, 14));
  const [description, setDescription] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(PROJECT_TEMPLATES[0].id);
  const [customStepsText, setCustomStepsText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [newStepDrafts, setNewStepDrafts] = useState<Record<string, string>>({});

  const sortedProjects = useMemo(() => {
    return [...projects].sort((a, b) => {
      const aDone = a.milestones.length > 0 && a.milestones.every((m) => m.completed);
      const bDone = b.milestones.length > 0 && b.milestones.every((m) => m.completed);
      if (aDone !== bDone) return aDone ? 1 : -1;
      return a.deadlineDate.localeCompare(b.deadlineDate);
    });
  }, [projects]);

  const handleCreateProject = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || !deadlineDate) {
      setFormError(
        tr(lang, 'Podaj nazwę projektu i datę oddania.', 'Enter a project title and deadline.'),
      );
      return;
    }
    setFormError(null);

    let stepTitles: string[] = [];
    const customLines = customStepsText
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);

    if (customLines.length > 0) {
      stepTitles = customLines;
    } else {
      const tpl = PROJECT_TEMPLATES.find((t) => t.id === selectedTemplateId) ?? PROJECT_TEMPLATES[0];
      stepTitles = lang === 'en' ? tpl.stepsEn : tpl.stepsPl;
    }

    const milestones = distributeMilestoneDates(stepTitles, todayYmd, deadlineDate);
    const created: SchoolProject = {
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      subject: subject.trim() || tr(lang, 'Projekt', 'Project'),
      deadlineDate,
      description: description.trim() || undefined,
      milestones,
      createdAt: new Date().toISOString(),
    };
    onSaveProjects([created, ...projects]);
    setTitle('');
    setDescription('');
    setCustomStepsText('');
    setComposerOpen(false);
  };

  const toggleMilestone = (projectId: string, milestoneId: string) => {
    onSaveProjects(
      projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              milestones: p.milestones.map((m) =>
                m.id === milestoneId ? { ...m, completed: !m.completed } : m,
              ),
            }
          : p,
      ),
    );
  };

  const updateMilestoneDate = (projectId: string, milestoneId: string, nextDate: string) => {
    onSaveProjects(
      projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              milestones: p.milestones.map((m) =>
                m.id === milestoneId ? { ...m, dueDate: nextDate } : m,
              ),
            }
          : p,
      ),
    );
  };

  const addMilestoneToProject = (projectId: string) => {
    const draft = (newStepDrafts[projectId] || '').trim();
    if (!draft) return;
    const proj = projects.find((p) => p.id === projectId);
    if (!proj) return;
    onSaveProjects(
      projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              milestones: [
                ...p.milestones,
                {
                  id: `ms-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  title: draft,
                  dueDate: proj.deadlineDate,
                  completed: false,
                  estimatedMinutes: 30,
                },
              ],
            }
          : p,
      ),
    );
    setNewStepDrafts((prev) => ({ ...prev, [projectId]: '' }));
  };

  const deleteMilestone = (projectId: string, milestoneId: string) => {
    onSaveProjects(
      projects.map((p) =>
        p.id === projectId
          ? { ...p, milestones: p.milestones.filter((m) => m.id !== milestoneId) }
          : p,
      ),
    );
  };

  return (
    <div className="space-y-5">
      {/* Header + New Project trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{tr(lang, 'Projekty i etapy pracy', 'Projects & Milestones')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {tr(
              lang,
              'Rozbij prezentację, rozprawkę lub projekt grupowy na małe kroki — trafią automatycznie do kalendarza i karty Dziś.',
              'Break big presentations, essays, or group projects into dated steps that flow into Month view and Today.',
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{tr(lang, 'Nowy projekt', 'New Project')}</span>
        </button>
      </div>

      {/* Composer */}
      {composerOpen && (
        <form
          onSubmit={handleCreateProject}
          className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr(lang, 'Nazwa projektu (np. Prezentacja: Układ Słoneczny)', 'Project title (e.g. History Presentation)')}
              className="sm:col-span-6 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
            />
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={tr(lang, 'Przedmiot', 'Subject')}
              className="sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
            />
            <input
              type="date"
              value={deadlineDate}
              onChange={(e) => setDeadlineDate(e.target.value)}
              aria-label={tr(lang, 'Termin oddania', 'Final deadline')}
              className="sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-xs text-slate-800 dark:text-zinc-200"
            />
          </div>

          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={tr(lang, 'Wymagania nauczyciela / krótki opis (opcjonalnie)', 'Teacher requirements / notes (optional)')}
            className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
          />

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-zinc-400">
              {tr(lang, 'Szablon etapów (daty rozłożą się automatycznie):', 'Starter milestone template (dates auto-spaced):')}
            </div>
            <div className="flex flex-wrap gap-2">
              {PROJECT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTemplateId(tpl.id)}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                    selectedTemplateId === tpl.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {lang === 'en' ? tpl.labelEn : tpl.labelPl}
                </button>
              ))}
            </div>
          </div>

          <textarea
            rows={3}
            value={customStepsText}
            onChange={(e) => setCustomStepsText(e.target.value)}
            placeholder={tr(
              lang,
              'Opcjonalnie wpisz własne etapy (jeden na linię) — zostaw puste, aby użyć wybranego szablonu.',
              'Optional: type custom steps (one per line) — leave empty to use the selected template.',
            )}
            className="w-full p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
          />

          {formError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{formError}</p>}

          <div className="flex justify-end gap-2">
            {projects.length > 0 && (
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="min-h-[38px] px-3 rounded-lg text-xs text-slate-500"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
            )}
            <button
              type="submit"
              className="min-h-[40px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
            >
              {tr(lang, 'Utwórz projekt z harmonogramem', 'Create project schedule')}
            </button>
          </div>
        </form>
      )}

      {/* Projects List */}
      {sortedProjects.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
            {tr(lang, 'Brak aktywnych projektów', 'No active projects yet')}
          </p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {tr(
              lang,
              'Dodaj większą pracę powyżej, a DayBell rozplanuje jej etapy przed terminem oddania.',
              'Add a multi-day assignment above and DayBell will space out milestones before the deadline.',
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {sortedProjects.map((project) => {
            const doneCount = project.milestones.filter((m) => m.completed).length;
            const totalCount = project.milestones.length;
            const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
            const daysLeft = daysBetweenYmd(todayYmd, project.deadlineDate);

            return (
              <section
                key={project.id}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
                      <span>{project.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {tr(lang, 'Oddanie:', 'Due:')} {formatShortDate(project.deadlineDate, lang)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          daysLeft < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : daysLeft <= 3
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {daysLeft >= 0
                          ? `${daysLeft}d`
                          : tr(lang, `${Math.abs(daysLeft)}d po terminie`, `${Math.abs(daysLeft)}d overdue`)}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50 mt-0.5">
                      {project.title}
                    </h3>
                    {project.description && (
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                        {project.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSaveProjects(projects.filter((p) => p.id !== project.id))}
                    aria-label={tr(lang, 'Usuń projekt', 'Delete project')}
                    className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Progress bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-slate-500 dark:text-zinc-400">
                      {doneCount}/{totalCount} {tr(lang, 'etapów', 'milestones')}
                    </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">{pct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Milestones list */}
                <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
                  {project.milestones.map((ms) => (
                    <div key={ms.id} className="py-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleMilestone(project.id, ms.id)}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left min-h-[36px]"
                      >
                        {ms.completed ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                        )}
                        <span
                          className={`text-sm truncate ${
                            ms.completed
                              ? 'line-through text-slate-400 dark:text-zinc-500'
                              : 'text-slate-800 dark:text-zinc-200'
                          }`}
                        >
                          {ms.title}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="date"
                          value={ms.dueDate}
                          onChange={(e) => updateMilestoneDate(project.id, ms.id, e.target.value)}
                          className="min-h-[32px] px-1.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-[11px] text-slate-700 dark:text-zinc-300"
                        />
                        {onLaunchFocus && !ms.completed && (
                          <button
                            type="button"
                            onClick={() =>
                              onLaunchFocus({
                                label: `${project.title}: ${ms.title}`,
                                subject: project.subject,
                                toggleType: 'project-milestone',
                                toggleEntityId: `${project.id}::${ms.id}`,
                              })
                            }
                            title={tr(lang, 'Uruchom w Focus', 'Launch in Focus')}
                            className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-zinc-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-center"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteMilestone(project.id, ms.id)}
                          aria-label={tr(lang, 'Usuń etap', 'Delete milestone')}
                          className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-rose-500 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Inline Add Milestone */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={newStepDrafts[project.id] ?? ''}
                    onChange={(e) =>
                      setNewStepDrafts((prev) => ({ ...prev, [project.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMilestoneToProject(project.id);
                      }
                    }}
                    placeholder={tr(lang, 'Dodaj kolejny etap...', 'Add another milestone...')}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => addMilestoneToProject(project.id)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    + {tr(lang, 'Etap', 'Step')}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
