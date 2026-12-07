import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  Megaphone,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  ExemptionKind,
  HomeworkItem,
  ImportBatchResult,
  OneOffTask,
  OptionalDecision,
  ScheduleExemption,
  SchoolMessage,
  SchoolTest,
} from '../types';
import { tr } from '../utils/i18n';
import {
  formatRequirementBadge,
  getSemanticItemVisual,
  type ClassifiedLibrusKind,
  type SemanticItemType,
} from '../utils/librusClassifier';

interface ImportReviewModalProps {
  open: boolean;
  sourceLabel: string;
  batch: ImportBatchResult | null;
  lang: AppLanguage;
  onClose: () => void;
  onConfirm: (reviewedBatch: ImportBatchResult) => void;
}

interface ReviewDraftItem {
  uid: string;
  originalId: string;
  externalId?: string;
  kind: ClassifiedLibrusKind;
  included: boolean;
  title: string;
  subject: string;
  date: string;
  details?: string;
  examCategory?: string;
  teacher?: string;
  neededSupplies?: string[];
  exemptionKind?: ExemptionKind;
  isOptional: boolean;
  optionalDecision: OptionalDecision;
}

function kindToSemanticType(kind: ClassifiedLibrusKind): SemanticItemType {
  switch (kind) {
    case 'exam':
      return 'exam';
    case 'homework':
      return 'homework';
    case 'task':
      return 'task';
    case 'exemption':
      return 'exemption';
    case 'notice':
    default:
      return 'notice';
  }
}

function KindIcon({ kind, className }: { kind: ClassifiedLibrusKind; className?: string }) {
  switch (kind) {
    case 'exam':
      return <AlertCircle className={className} />;
    case 'homework':
      return <BookOpen className={className} />;
    case 'task':
      return <ClipboardList className={className} />;
    case 'exemption':
      return <Calendar className={className} />;
    case 'notice':
    default:
      return <Megaphone className={className} />;
  }
}

function isActionableKind(kind: ClassifiedLibrusKind): boolean {
  return kind === 'exam' || kind === 'homework' || kind === 'task';
}

function buildDraftsFromBatch(batch: ImportBatchResult): ReviewDraftItem[] {
  const drafts: ReviewDraftItem[] = [];
  let idx = 0;

  for (const t of batch.tests ?? []) {
    const isOpt = Boolean(t.isOptional);
    drafts.push({
      uid: `draft-${idx++}-${t.id}`,
      originalId: t.id,
      externalId: t.externalId,
      kind: 'exam',
      included: true,
      title: t.title,
      subject: t.subject || 'Szkoła',
      date: t.date,
      details: t.description && t.description !== t.title ? t.description : undefined,
      examCategory: t.category || 'Sprawdzian',
      teacher: t.teacher,
      isOptional: isOpt,
      optionalDecision: isOpt ? (t.optionalDecision ?? 'pending') : 'accepted',
    });
  }

  for (const h of batch.homework ?? []) {
    const isOpt = Boolean(h.isOptional);
    drafts.push({
      uid: `draft-${idx++}-${h.id}`,
      originalId: h.id,
      externalId: h.externalId,
      kind: 'homework',
      included: true,
      title: h.title,
      subject: h.subject || 'Szkoła',
      date: h.dueDate,
      details: h.notes,
      neededSupplies: h.neededSupplies,
      isOptional: isOpt,
      optionalDecision: isOpt ? (h.optionalDecision ?? 'pending') : 'accepted',
    });
  }

  for (const task of batch.oneOffTasks ?? []) {
    const isOpt = Boolean(task.isOptional);
    drafts.push({
      uid: `draft-${idx++}-${task.id}`,
      originalId: task.id,
      externalId: task.externalId,
      kind: 'task',
      included: true,
      title: task.title,
      subject: 'Szkoła',
      date: task.deadlineDate || '',
      details: task.notes,
      neededSupplies: undefined,
      isOptional: isOpt,
      optionalDecision: isOpt ? (task.optionalDecision ?? 'pending') : 'accepted',
    });
  }

  for (const ex of batch.exemptions ?? []) {
    drafts.push({
      uid: `draft-${idx++}-${ex.id}`,
      originalId: ex.id,
      externalId: ex.externalId,
      kind: 'exemption',
      included: true,
      title: ex.reason,
      subject: ex.subject || 'Szkoła',
      date: ex.date,
      exemptionKind: ex.kind,
      isOptional: false,
      optionalDecision: 'accepted',
    });
  }

  for (const msg of batch.messages ?? []) {
    drafts.push({
      uid: `draft-${idx++}-${msg.id}`,
      originalId: msg.id,
      externalId: msg.externalId,
      kind: 'notice',
      included: true,
      title: msg.title,
      subject: msg.author || 'Szkoła',
      date: msg.date,
      details: msg.body && msg.body !== msg.title ? msg.body : undefined,
      teacher: msg.author,
      isOptional: false,
      optionalDecision: 'accepted',
    });
  }

  return drafts;
}

export const ImportReviewModal: React.FC<ImportReviewModalProps> = ({
  open,
  sourceLabel,
  batch,
  lang,
  onClose,
  onConfirm,
}) => {
  const [drafts, setDrafts] = useState<ReviewDraftItem[]>([]);
  const [includeLessons, setIncludeLessons] = useState(true);
  const [includeGrades, setIncludeGrades] = useState(true);
  const [filterKind, setFilterKind] = useState<'all' | ClassifiedLibrusKind>('all');

  useEffect(() => {
    if (open && batch) {
      setDrafts(buildDraftsFromBatch(batch));
      setIncludeLessons(true);
      setIncludeGrades(true);
      setFilterKind('all');
    }
  }, [open, batch]);

  const optionalDrafts = useMemo(
    () => drafts.filter((d) => d.included && isActionableKind(d.kind) && d.isOptional),
    [drafts],
  );

  const pendingOptionalCount = useMemo(
    () => optionalDrafts.filter((d) => d.optionalDecision === 'pending').length,
    [optionalDrafts],
  );

  const counts = useMemo(() => {
    const active = drafts.filter((d) => d.included);
    const skipped = active.filter((d) => d.isOptional && d.optionalDecision === 'skipped').length;
    return {
      total: active.length,
      activeToDo: active.length - skipped,
      skipped,
      exam: active.filter((d) => d.kind === 'exam').length,
      homework: active.filter((d) => d.kind === 'homework').length,
      task: active.filter((d) => d.kind === 'task').length,
      exemption: active.filter((d) => d.kind === 'exemption').length,
      notice: active.filter((d) => d.kind === 'notice').length,
    };
  }, [drafts]);

  const visibleDrafts = useMemo(() => {
    if (filterKind === 'all') return drafts;
    return drafts.filter((d) => d.kind === filterKind);
  }, [drafts, filterKind]);

  if (!open || !batch) return null;

  const updateDraft = (uid: string, patch: Partial<ReviewDraftItem>) => {
    setDrafts((prev) => prev.map((item) => (item.uid === uid ? { ...item, ...patch } : item)));
  };

  const setAllOptionalDecision = (decision: OptionalDecision) => {
    setDrafts((prev) =>
      prev.map((item) =>
        item.included && isActionableKind(item.kind) && item.isOptional
          ? { ...item, optionalDecision: decision }
          : item,
      ),
    );
  };

  const handleConfirm = () => {
    const nextTests: SchoolTest[] = [];
    const nextHomework: HomeworkItem[] = [];
    const nextTasks: OneOffTask[] = [];
    const nextExemptions: ScheduleExemption[] = [];
    const nextMessages: SchoolMessage[] = [];
    const fallbackDate = new Date().toISOString().slice(0, 10);

    for (const d of drafts) {
      if (!d.included) continue;
      const dateStr = d.date || fallbackDate;
      // If student didn't explicitly tap Do it / Skip on an optional item before saving,
      // treat it as accepted if they kept it included, or preserve explicit skipped/accepted.
      const finalDecision: OptionalDecision | undefined = d.isOptional
        ? d.optionalDecision === 'pending'
          ? 'accepted'
          : d.optionalDecision
        : undefined;

      if (d.kind === 'exam') {
        nextTests.push({
          id: d.originalId,
          externalId: d.externalId,
          date: dateStr,
          subject: d.subject || 'Szkoła',
          category: d.examCategory || (d.isOptional ? 'Poprawa / Opcjonalny' : 'Sprawdzian'),
          title: d.title,
          description: d.details || d.title,
          teacher: d.teacher || '',
          source: 'librus-import',
          isOptional: d.isOptional,
          optionalDecision: finalDecision,
        });
      } else if (d.kind === 'homework') {
        nextHomework.push({
          id: d.originalId,
          externalId: d.externalId,
          subject: d.subject || 'Szkoła',
          dueDate: dateStr,
          title: d.title,
          notes: d.details,
          neededSupplies: d.neededSupplies ?? [],
          completed: false,
          source: 'import',
          isOptional: d.isOptional,
          optionalDecision: finalDecision,
        });
      } else if (d.kind === 'task') {
        nextTasks.push({
          id: d.originalId,
          externalId: d.externalId,
          title:
            d.subject && d.subject !== 'Szkoła' && !d.title.toLowerCase().startsWith(d.subject.toLowerCase())
              ? `${d.subject}: ${d.title}`
              : d.title,
          notes: d.neededSupplies?.length ? d.neededSupplies.join(', ') : d.details,
          priority: 'normal',
          location: 'anywhere',
          deadlineDate: dateStr,
          targetDate: dateStr,
          completed: false,
          isOptional: d.isOptional,
          optionalDecision: finalDecision,
        });
      } else if (d.kind === 'exemption') {
        nextExemptions.push({
          id: d.originalId,
          externalId: d.externalId,
          date: dateStr,
          kind: d.exemptionKind || 'skip-subject',
          subject: d.subject && d.subject !== 'Szkoła' ? d.subject : undefined,
          reason: d.title,
        });
      } else {
        nextMessages.push({
          id: d.originalId,
          externalId: d.externalId,
          kind: 'announcement',
          channel: 'librus',
          title: d.title,
          author: d.teacher || d.subject || 'Szkoła',
          date: dateStr,
          body: d.details || d.title,
          unread: true,
          source: 'import',
        });
      }
    }

    const lessonsToSave = includeLessons ? batch.lessons : [];
    const gradesToSave = includeGrades ? (batch.grades ?? []) : [];
    const summaryParts: string[] = [];
    if (lessonsToSave.length > 0) summaryParts.push(`${lessonsToSave.length} ${tr(lang, 'lekcji', 'lessons')}`);
    if (gradesToSave.length > 0) summaryParts.push(`${gradesToSave.length} ${tr(lang, 'ocen', 'grades')}`);
    if (nextTests.length > 0) summaryParts.push(`${nextTests.length} ${tr(lang, 'sprawdzianów', 'exams')}`);
    if (nextHomework.length > 0) summaryParts.push(`${nextHomework.length} ${tr(lang, 'prac dom.', 'homework')}`);
    if (nextTasks.length > 0) summaryParts.push(`${nextTasks.length} ${tr(lang, 'zadań', 'tasks')}`);
    if (nextExemptions.length > 0) summaryParts.push(`${nextExemptions.length} ${tr(lang, 'zmian', 'changes')}`);
    if (nextMessages.length > 0) summaryParts.push(`${nextMessages.length} ${tr(lang, 'ogłoszeń', 'notices')}`);

    onConfirm({
      lessons: lessonsToSave,
      tests: nextTests,
      homework: nextHomework,
      oneOffTasks: nextTasks,
      exemptions: nextExemptions,
      messages: nextMessages,
      grades: gradesToSave,
      summary: summaryParts.join(' · ') || batch.summary,
    });
  };

  const lessonsCount = batch.lessons?.length ?? 0;
  const gradesCount = batch.grades?.length ?? 0;
  const totalSavingCount =
    counts.activeToDo + (includeLessons ? lessonsCount : 0) + (includeGrades ? gradesCount : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Przegląd importowanych elementów', 'Review Imported Items')}
    >
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <FileText className="w-3.5 h-3.5" />
                {sourceLabel}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {tr(lang, 'Sprawdź, co jest czym przed zapisaniem', 'Check what is what before saving')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                lang,
                'Możesz zmienić typ każdego wpisu jednym kliknięciem oraz zdecydować o zadaniach opcjonalnych.',
                'Re-tag any misclassified item in one tap and decide whether to take on optional tasks.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            aria-label={tr(lang, 'Zamknij', 'Close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* 1. Optional Tasks Triage Zone */}
          {optionalDrafts.length > 0 && (
            <section className="rounded-2xl border-2 border-violet-300 dark:border-violet-700/70 bg-violet-50/80 dark:bg-violet-950/25 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-violet-900 dark:text-violet-200">
                    <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span>
                      {tr(
                        lang,
                        `Zadania opcjonalne (${optionalDrafts.length}) — chcesz je zrobić?`,
                        `Optional tasks (${optionalDrafts.length}) — want to do them?`,
                      )}
                    </span>
                  </div>
                  <p className="text-xs text-violet-800/80 dark:text-violet-300/80 mt-0.5">
                    {tr(
                      lang,
                      'Pominięte zadania nie pojawią się na ekranie Dziś i DayBell zapamięta Twój wybór.',
                      'Skipped optional tasks stay off Today and DayBell remembers your choice on future syncs.',
                    )}
                  </p>
                </div>
                {optionalDrafts.length > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAllOptionalDecision('accepted')}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                    >
                      {tr(lang, 'Robię wszystkie', 'Do all')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAllOptionalDecision('skipped')}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      {tr(lang, 'Pomiń wszystkie', 'Skip all')}
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {optionalDrafts.map((item) => {
                  const vis = getSemanticItemVisual(kindToSemanticType(item.kind), lang);
                  const accepted = item.optionalDecision === 'accepted';
                  const skipped = item.optionalDecision === 'skipped';
                  return (
                    <div
                      key={`opt-${item.uid}`}
                      className={`rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${vis.leftBorderClass} p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${vis.tagClass}`}>
                            {vis.label}
                          </span>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {item.subject}
                          </span>
                          {item.date && (
                            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {item.date}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 break-words">
                          {item.title}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateDraft(item.uid, { optionalDecision: 'accepted' })}
                          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                            accepted
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          {tr(lang, 'Tak, robię', 'Yes, do it')}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateDraft(item.uid, { optionalDecision: 'skipped' })}
                          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                            skipped
                              ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 shadow-sm'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <SkipForward className="w-4 h-4" />
                          {tr(lang, 'Pomiń', 'Skip')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Timetable lessons toggle if present */}
          {lessonsCount > 0 && (
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/60 dark:bg-teal-950/20 border-l-[3px] border-l-teal-500 px-4 py-3 cursor-pointer">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={includeLessons}
                  onChange={(e) => setIncludeLessons(e.target.checked)}
                  className="w-5 h-5 rounded accent-teal-600 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {tr(lang, `Plan lekcji (${lessonsCount} zajęć)`, `Timetable (${lessonsCount} lessons)`)}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {tr(
                      lang,
                      'Zaktualizuje plan tygodnia i wykryte zastępstwa / odwołania.',
                      'Updates your weekly timetable plus any cancellations or substitutions.',
                    )}
                  </p>
                </div>
              </div>
            </label>
          )}

          {/* 2b. Grades toggle if present */}
          {gradesCount > 0 && (
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/60 dark:bg-sky-950/20 border-l-[3px] border-l-sky-500 px-4 py-3 cursor-pointer">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  checked={includeGrades}
                  onChange={(e) => setIncludeGrades(e.target.checked)}
                  className="w-5 h-5 rounded accent-sky-600 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {tr(lang, `Oceny z Librusa (${gradesCount})`, `Librus Grades (${gradesCount})`)}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {tr(
                      lang,
                      'Zaktualizuje oceny, wagi i średnie w zakładce Nauka → Oceny (zachowuje Twoje ręczne oceny).',
                      'Updates grades, weights, and averages in Study → Grades (preserves your manual grades).',
                    )}
                  </p>
                </div>
              </div>
            </label>
          )}

          {/* 3. Filter bar & All detected items list */}
          {drafts.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {tr(lang, `Wykryte wpisy (${drafts.length})`, `Detected items (${drafts.length})`)}
                </h3>

                {drafts.length > 3 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'all', label: tr(lang, 'Wszystkie', 'All'), count: drafts.length },
                        { id: 'exam', label: tr(lang, 'Sprawdziany', 'Exams'), count: counts.exam },
                        { id: 'homework', label: tr(lang, 'Prace', 'Homework'), count: counts.homework },
                        { id: 'task', label: tr(lang, 'Zadania', 'Tasks'), count: counts.task },
                        { id: 'notice', label: tr(lang, 'Ogłoszenia', 'Notices'), count: counts.notice },
                      ] as const
                    )
                      .filter((tab) => tab.id === 'all' || tab.count > 0)
                      .map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFilterKind(tab.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            filterKind === tab.id
                              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {tab.label} ({tab.count})
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {visibleDrafts.map((item) => {
                  const vis = getSemanticItemVisual(kindToSemanticType(item.kind), lang);
                  const reqBadge = formatRequirementBadge(item.isOptional, lang);
                  const actionable = isActionableKind(item.kind);
                  const isSkipped = actionable && item.isOptional && item.optionalDecision === 'skipped';

                  return (
                    <div
                      key={item.uid}
                      className={`rounded-2xl border border-slate-200 dark:border-slate-800 ${vis.leftBorderClass} p-3.5 transition-opacity ${
                        !item.included
                          ? 'opacity-45 bg-slate-50 dark:bg-slate-900/40'
                          : isSkipped
                            ? 'opacity-70 bg-slate-50/80 dark:bg-slate-900/60'
                            : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {/* Include Checkbox */}
                        <label className="min-h-[44px] min-w-[32px] flex items-start pt-1 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={item.included}
                            onChange={(e) => updateDraft(item.uid, { included: e.target.checked })}
                            className="w-5 h-5 rounded accent-indigo-600"
                            aria-label={tr(lang, 'Uwzględnij wpis', 'Include item')}
                          />
                        </label>

                        {/* Main body */}
                        <div className="flex-1 min-w-0 space-y-2">
                          {/* Top metadata row: Type selector + Mandatory/Optional toggle + Date */}
                          <div className="flex flex-wrap items-center gap-2">
                            <div className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 ${vis.tagClass}`}>
                              <KindIcon kind={item.kind} className="w-3.5 h-3.5 shrink-0" />
                              <select
                                value={item.kind}
                                onChange={(e) => {
                                  const nextKind = e.target.value as ClassifiedLibrusKind;
                                  updateDraft(item.uid, {
                                    kind: nextKind,
                                    isOptional: isActionableKind(nextKind) ? item.isOptional : false,
                                  });
                                }}
                                className="bg-transparent text-xs font-bold focus:outline-none cursor-pointer pr-1"
                                aria-label={tr(lang, 'Typ wpisu', 'Item type')}
                              >
                                <option value="exam" className="text-slate-900 bg-white">
                                  {tr(lang, 'Sprawdzian / Kartkówka', 'Exam / Quiz')}
                                </option>
                                <option value="homework" className="text-slate-900 bg-white">
                                  {tr(lang, 'Praca domowa', 'Homework')}
                                </option>
                                <option value="task" className="text-slate-900 bg-white">
                                  {tr(lang, 'Zadanie / Do zrobienia', 'Task / To-do')}
                                </option>
                                <option value="notice" className="text-slate-900 bg-white">
                                  {tr(lang, 'Ogłoszenie / Info', 'Notice / Info')}
                                </option>
                                <option value="exemption" className="text-slate-900 bg-white">
                                  {tr(lang, 'Zmiana w planie', 'Schedule Change')}
                                </option>
                              </select>
                            </div>

                            {actionable && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextOpt = !item.isOptional;
                                  updateDraft(item.uid, {
                                    isOptional: nextOpt,
                                    optionalDecision: nextOpt ? 'pending' : 'accepted',
                                  });
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${reqBadge.className}`}
                                title={tr(
                                  lang,
                                  'Kliknij, aby przełączyć między Obowiązkowe a Opcjonalne',
                                  'Tap to switch between Mandatory and Optional',
                                )}
                              >
                                {reqBadge.label}
                              </button>
                            )}

                            {item.date && (
                              <span className="ml-auto text-xs font-mono tabular-nums font-medium text-slate-500 dark:text-slate-400">
                                {item.date}
                              </span>
                            )}
                          </div>

                          {/* Subject & Title */}
                          <div>
                            {item.subject && item.subject !== 'Szkoła' && (
                              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-1.5">
                                {item.subject} ·
                              </span>
                            )}
                            <span
                              className={`text-sm font-semibold text-slate-900 dark:text-slate-100 break-words ${
                                isSkipped ? 'line-through text-slate-500 dark:text-slate-400' : ''
                              }`}
                            >
                              {item.title}
                            </span>
                            {item.details && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 break-words">
                                {item.details}
                              </p>
                            )}
                          </div>

                          {/* Supplies & Inline Optional Decision if Optional */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(item.neededSupplies ?? []).map((sup) => (
                                <span
                                  key={sup}
                                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50"
                                >
                                  + {sup}
                                </span>
                              ))}
                            </div>

                            {actionable && item.isOptional && item.included && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => updateDraft(item.uid, { optionalDecision: 'accepted' })}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold transition-colors ${
                                    item.optionalDecision === 'accepted'
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {tr(lang, 'Robię', 'Do it')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateDraft(item.uid, { optionalDecision: 'skipped' })}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold transition-colors ${
                                    item.optionalDecision === 'skipped'
                                      ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {tr(lang, 'Pomiń', 'Skip')}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            lessonsCount === 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {tr(lang, 'Nie wykryto nowych wpisów do zapisania.', 'No new items detected to save.')}
              </div>
            )
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {tr(lang, `Do zapisania: ${totalSavingCount}`, `Ready to save: ${totalSavingCount}`)}
            </span>
            {counts.skipped > 0 && (
              <span className="ml-2 text-slate-500">
                · {tr(lang, `${counts.skipped} opcjonalnych pominiętych`, `${counts.skipped} optional skipped`)}
              </span>
            )}
            {pendingOptionalCount > 0 && (
              <div className="text-[11px] text-violet-700 dark:text-violet-300 font-medium mt-0.5">
                {tr(
                  lang,
                  `Masz ${pendingOptionalCount} opcjonalnych bez decyzji (wybierz wyżej lub zapisz, by dodać).`,
                  `${pendingOptionalCount} optional item(s) undecided (pick above or save to include).`,
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
            >
              {tr(lang, 'Anuluj', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={counts.total === 0 && (!includeLessons || lessonsCount === 0)}
              className="min-h-[44px] px-5 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white inline-flex items-center gap-2 shadow-sm transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              {tr(lang, 'Zapisz w DayBell', 'Save to DayBell')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
