import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Layers,
  PenLine,
  Plus,
  QrCode,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  LessonSlot,
  SchoolTest,
  SharedPackPayload,
  SpeedrunLaunchRequest,
  SubjectNote,
} from '../types';
import {
  formatClassTimerClock,
  formatNowHhmm,
  type LiveClassTimerState,
} from '../utils/classTimerEngine';
import { tr } from '../utils/i18n';
import { extractFlashcardsFromNoteContent } from '../utils/oralRadarEngine';
import { formatShortDate } from '../utils/packingEngine';
import { WhiteboardPhotoStrip } from './WhiteboardPhotoStrip';

interface LessonNoteDrawerProps {
  lang: AppLanguage;
  lesson: LessonSlot | null;
  todayYmd: string;
  notes: SubjectNote[];
  tests: SchoolTest[];
  liveClassTimer?: LiveClassTimerState;
  onStartManualClassTimer?: (minutes: number, label?: string) => void;
  onStopManualClassTimer?: () => void;
  onSaveNotes: (notes: SubjectNote[]) => void;
  onCreateFlashcardsFromNote?: (subject: string, title: string, pairs: Array<{ front: string; back: string }>, linkedTestId?: string) => void;
  onLaunchSpeedrun?: (req: SpeedrunLaunchRequest) => void;
  onSharePack: (payload: SharedPackPayload) => void;
  onClose: () => void;
}

export function findNotesForLesson(
  notes: SubjectNote[],
  lesson: LessonSlot,
): SubjectNote[] {
  const subjLower = lesson.subject.trim().toLowerCase();
  return notes.filter((n) => {
    if (n.noteKind !== 'lesson') return false;
    const sameDate = !lesson.date || !n.lessonDate || n.lessonDate === lesson.date;
    if (!sameDate) return false;
    if (n.lessonSlotId && n.lessonSlotId === lesson.id) return true;
    return (
      n.lessonDate === lesson.date &&
      n.subject.trim().toLowerCase() === subjLower &&
      (n.lessonNumber === undefined || n.lessonNumber === lesson.lessonNumber)
    );
  });
}

export function findNoteForLesson(
  notes: SubjectNote[],
  lesson: LessonSlot,
): SubjectNote | undefined {
  return findNotesForLesson(notes, lesson)[0];
}

function renderLessonMarkdown(
  content: string,
  onToggleCheckboxLine: (lineIdx: number) => void,
) {
  const lines = content.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-slate-800 dark:text-zinc-200">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-2" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-sm font-bold text-slate-900 dark:text-zinc-50 pt-1">
              {trimmed.slice(4)}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-base font-bold text-slate-900 dark:text-zinc-50 pt-1.5">
              {trimmed.slice(3)}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="text-lg font-bold text-slate-900 dark:text-zinc-50 pt-1.5">
              {trimmed.slice(2)}
            </h2>
          );
        }
        const checkMatch = trimmed.match(/^-\s*\[([ xX])\]\s+(.+)$/);
        if (checkMatch) {
          const checked = checkMatch[1].toLowerCase() === 'x';
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onToggleCheckboxLine(idx)}
              className="w-full text-left flex items-start gap-2 py-0.5 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              {checked ? (
                <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
              ) : (
                <Square className="w-4 h-4 text-slate-400 dark:text-zinc-500 mt-0.5 shrink-0" />
              )}
              <span className={checked ? 'line-through text-slate-400 dark:text-zinc-500' : ''}>
                {checkMatch[2]}
              </span>
            </button>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-slate-400 dark:text-zinc-500 select-none">•</span>
              <span>{trimmed.slice(2)}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {line}
          </p>
        );
      })}
    </div>
  );
}

export function LessonNoteDrawer({
  lang,
  lesson,
  todayYmd,
  notes,
  tests,
  liveClassTimer,
  onStartManualClassTimer,
  onStopManualClassTimer,
  onSaveNotes,
  onCreateFlashcardsFromNote,
  onLaunchSpeedrun,
  onSharePack,
  onClose,
}: LessonNoteDrawerProps) {
  const lessonNotes = useMemo(
    () => (lesson ? findNotesForLesson(notes, lesson) : []),
    [lesson, notes],
  );

  const [noteId, setNoteId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [linkedTestId, setLinkedTestId] = useState<string>('');
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [savedLabel, setSavedLabel] = useState<string | null>(null);
  const [cardsCreatedCount, setCardsCreatedCount] = useState<number | null>(null);
  const loadedLessonKeyRef = useRef<string | null>(null);
  const dirtyRef = useRef<boolean>(false);

  const isSavedNote = Boolean(noteId && notes.some((n) => n.id === noteId));

  const buildDefaultTitle = (targetLesson: LessonSlot, existingCount: number) => {
    const base = `${targetLesson.subject} — ${formatShortDate(targetLesson.date, lang)}`;
    return existingCount > 0 ? `${base} #${existingCount + 1}` : base;
  };

  const resetToNewNote = (targetLesson: LessonSlot, existingCount: number) => {
    dirtyRef.current = false;
    setNoteId(
      `lnote-${targetLesson.date}-${targetLesson.lessonNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    );
    setTitle(buildDefaultTitle(targetLesson, existingCount));
    setContent('');
    setLinkedTestId('');
    setPhotoIds([]);
    setViewMode('edit');
    setSavedLabel(null);
    setCardsCreatedCount(null);
  };

  useEffect(() => {
    if (!lesson) {
      loadedLessonKeyRef.current = null;
      dirtyRef.current = false;
      return;
    }
    const lessonKey = `${lesson.id}|${lesson.date}`;
    // Only initialize a fresh note when opening the drawer or switching to a different lesson
    if (loadedLessonKeyRef.current === lessonKey) return;
    loadedLessonKeyRef.current = lessonKey;
    resetToNewNote(lesson, findNotesForLesson(notes, lesson).length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson, lang]);

  // Esc closes cleanly and flushes unsaved edits
  useEffect(() => {
    if (!lesson) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (dirtyRef.current && (content.trim() || photoIds.length > 0 || isSavedNote)) {
          persistCurrentNote();
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson, noteId, title, content, linkedTestId, photoIds, isSavedNote, onClose]);

  const subjectTests = useMemo(() => {
    if (!lesson) return [];
    const subjLower = lesson.subject.trim().toLowerCase();
    return tests
      .filter((t) => t.date >= todayYmd)
      .sort((a, b) => {
        const aSame = a.subject.trim().toLowerCase() === subjLower ? 0 : 1;
        const bSame = b.subject.trim().toLowerCase() === subjLower ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return a.date.localeCompare(b.date);
      });
  }, [lesson, tests, todayYmd]);

  const extractedPairs = useMemo(
    () => extractFlashcardsFromNoteContent(content),
    [content],
  );

  if (!lesson) return null;

  const persistCurrentNote = (
    nextTitle = title,
    nextContent = content,
    nextLinkedTestId = linkedTestId,
    nextPhotoIds = photoIds,
  ) => {
    const cleanTitle =
      nextTitle.trim() || `${lesson.subject} — ${formatShortDate(lesson.date, lang)}`;
    const nowIso = new Date().toISOString();
    const record: SubjectNote = {
      id: noteId || `lnote-${Date.now()}`,
      subject: lesson.subject,
      title: cleanTitle,
      content: nextContent,
      linkedTestId: nextLinkedTestId || undefined,
      photoIds: nextPhotoIds.length > 0 ? nextPhotoIds : undefined,
      updatedAt: nowIso,
      noteKind: 'lesson',
      lessonDate: lesson.date,
      lessonNumber: lesson.lessonNumber,
      lessonSlotId: lesson.id,
      teacher: lesson.teacher || undefined,
      room: lesson.room || undefined,
    };

    const exists = notes.some((n) => n.id === record.id);
    const updated = exists
      ? notes.map((n) => (n.id === record.id ? record : n))
      : [record, ...notes];
    onSaveNotes(updated);
    dirtyRef.current = false;
    const dt = new Date();
    setSavedLabel(
      `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
    );
    return record.id;
  };

  const flushIfDirty = () => {
    if (dirtyRef.current && (content.trim() || photoIds.length > 0 || isSavedNote)) {
      persistCurrentNote();
    }
  };

  const handleStartNewNote = () => {
    const wasUnsaved = !isSavedNote;
    const willSaveCurrent =
      wasUnsaved && dirtyRef.current && (content.trim().length > 0 || photoIds.length > 0);
    flushIfDirty();
    resetToNewNote(lesson, lessonNotes.length + (willSaveCurrent ? 1 : 0));
  };

  const handleSelectSavedNote = (target: SubjectNote) => {
    if (target.id === noteId) return;
    flushIfDirty();
    dirtyRef.current = false;
    setNoteId(target.id);
    setTitle(target.title);
    setContent(target.content);
    setLinkedTestId(target.linkedTestId || '');
    setPhotoIds(target.photoIds || []);
    setViewMode('edit');
    setSavedLabel(null);
    setCardsCreatedCount(null);
  };

  const appendSnippet = (snippet: string) => {
    const prefix = content.trim().length > 0 ? `${content.trimEnd()}\n\n` : '';
    const next = `${prefix}${snippet}`;
    setContent(next);
    setViewMode('edit');
    persistCurrentNote(title, next, linkedTestId, photoIds);
  };

  const handleTogglePreviewCheckbox = (lineIdx: number) => {
    const lines = content.split('\n');
    const target = lines[lineIdx];
    if (!target) return;
    if (/^(\s*-\s*\[)x(\]\s+)/i.test(target)) {
      lines[lineIdx] = target.replace(/^(\s*-\s*\[)x(\]\s+)/i, '$1 $2');
    } else if (/^(\s*-\s*\[) (\]\s+)/.test(target)) {
      lines[lineIdx] = target.replace(/^(\s*-\s*\[) (\]\s+)/, '$1x$2');
    }
    const next = lines.join('\n');
    setContent(next);
    persistCurrentNote(title, next, linkedTestId, photoIds);
  };

  const handleDelete = () => {
    if (!isSavedNote) {
      onClose();
      return;
    }
    onSaveNotes(notes.filter((n) => n.id !== noteId));
    onClose();
  };

  const handleShareLessonNote = () => {
    const trimmed = content.trim();
    if (!trimmed) return;
    persistCurrentNote();
    onSharePack({
      v: 1,
      kind: 'lesson-note',
      subject: lesson.subject,
      title: title.trim() || `${lesson.subject} — ${formatShortDate(lesson.date, lang)}`,
      lessonDate: lesson.date,
      lessonNumber: lesson.lessonNumber,
      teacher: lesson.teacher || undefined,
      room: lesson.room || undefined,
      content: trimmed,
    });
  };

  const handleMakeFlashcards = () => {
    if (!onCreateFlashcardsFromNote || extractedPairs.length === 0) return;
    persistCurrentNote();
    onCreateFlashcardsFromNote(
      lesson.subject,
      title.trim() || `${lesson.subject} — ${formatShortDate(lesson.date, lang)}`,
      extractedPairs,
      linkedTestId || undefined,
    );
    setCardsCreatedCount(extractedPairs.length);
  };

  const handleLaunchSpeedrunFromNote = () => {
    if (!onLaunchSpeedrun) return;
    const savedId = persistCurrentNote();
    onLaunchSpeedrun({
      noteId: savedId,
      testId: linkedTestId || undefined,
      strictNotes: true,
      tab: 'self-ai',
    });
    onClose();
  };

  return (
    <div
      data-no-swipe="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Notatka z lekcji', 'Lesson Note')}
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="font-semibold text-sky-700 dark:text-sky-400 truncate">
                {lesson.subject}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatShortDate(lesson.date, lang)}
              </span>
              {lesson.lessonNumber > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {tr(lang, `lekcja ${lesson.lessonNumber}`, `period ${lesson.lessonNumber}`)}
                  </span>
                </>
              )}
              {lesson.room && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {tr(lang, 's.', 'rm')} {lesson.room}
                  </span>
                </>
              )}
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                dirtyRef.current = true;
              }}
              onBlur={() => {
                if (dirtyRef.current && (content.trim() || photoIds.length > 0 || isSavedNote)) {
                  persistCurrentNote();
                }
              }}
              placeholder={tr(lang, 'Temat lekcji...', 'Lesson topic...')}
              className="mt-1 w-full bg-transparent text-base font-bold text-slate-900 dark:text-zinc-50 focus:outline-none focus:ring-0 placeholder:text-slate-400"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              flushIfDirty();
              onClose();
            }}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Existing notes switcher bar for this lesson (shown only if notes already exist for this date) */}
        {lessonNotes.length > 0 && (
          <div className="px-5 py-2 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={handleStartNewNote}
              className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors ${
                !isSavedNote
                  ? 'bg-sky-600 border-sky-600 text-white'
                  : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:border-sky-500'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Nowa notatka', 'New Note')}</span>
            </button>

            <span className="text-slate-300 dark:text-zinc-700 select-none shrink-0">|</span>

            {lessonNotes.map((saved) => {
              const active = saved.id === noteId;
              return (
                <button
                  key={saved.id}
                  type="button"
                  onClick={() => handleSelectSavedNote(saved)}
                  className={`min-h-[32px] max-w-[200px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                    active
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200 font-semibold'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <FileText className="w-3 h-3 shrink-0 text-sky-600 dark:text-sky-400" />
                  <span className="truncate">{saved.title}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Live In-Class Timer Strip (always visible while taking notes during class) */}
        {liveClassTimer && liveClassTimer.mode !== 'idle' && (
          <div className="relative px-5 py-2.5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <Clock
                className={`w-3.5 h-3.5 shrink-0 ${
                  liveClassTimer.mode === 'break'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : liveClassTimer.urgency === 'final'
                      ? 'text-rose-600 dark:text-rose-400'
                      : liveClassTimer.urgency === 'soon'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-sky-600 dark:text-sky-400'
                }`}
              />
              <span className="font-semibold text-slate-800 dark:text-zinc-100 truncate">
                {liveClassTimer.mode === 'break'
                  ? `${tr(lang, 'Przerwa przed', 'Break before')}: ${liveClassTimer.title}`
                  : liveClassTimer.title}
              </span>
              {liveClassTimer.timeRange && (
                <>
                  <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    {liveClassTimer.timeRange}
                  </span>
                </>
              )}
              {liveClassTimer.mode !== 'break' && liveClassTimer.urgency === 'soon' && (
                <>
                  <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    {tr(lang, 'Koniec wkrótce', 'Ending soon')}
                  </span>
                </>
              )}
              {liveClassTimer.mode !== 'break' && liveClassTimer.urgency === 'final' && (
                <>
                  <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
                    {tr(lang, 'Ostatnia minuta', 'Final minute')}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <span
                className={`font-mono tabular-nums text-sm font-bold ${
                  liveClassTimer.mode === 'break'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : liveClassTimer.urgency === 'final'
                      ? 'text-rose-700 dark:text-rose-400'
                      : liveClassTimer.urgency === 'soon'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-900 dark:text-zinc-50'
                }`}
              >
                {formatClassTimerClock(liveClassTimer.remainingSeconds)}
              </span>

              <button
                type="button"
                onClick={() => appendSnippet(`[${formatNowHhmm(new Date())}] `)}
                title={tr(lang, 'Wstaw aktualną godzinę do notatki', 'Insert current timestamp into note')}
                className="min-h-[30px] px-2 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-mono tabular-nums font-medium text-slate-600 dark:text-zinc-300 whitespace-nowrap"
              >
                + {formatNowHhmm(new Date())}
              </button>

              {liveClassTimer.mode === 'manual' && onStopManualClassTimer && (
                <button
                  type="button"
                  onClick={onStopManualClassTimer}
                  aria-label={tr(lang, 'Zatrzymaj timer', 'Stop timer')}
                  className="min-h-[30px] px-2 rounded-md border border-rose-200 dark:border-rose-900/60 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Square className="w-2.5 h-2.5" />
                  <span>{tr(lang, 'Stop', 'Stop')}</span>
                </button>
              )}
            </div>

            <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-200/70 dark:bg-zinc-800">
              <div
                className={`h-full transition-[width] duration-700 ${
                  liveClassTimer.mode === 'break'
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : liveClassTimer.urgency === 'final'
                      ? 'bg-rose-600 dark:bg-rose-500'
                      : liveClassTimer.urgency === 'soon'
                        ? 'bg-amber-500 dark:bg-amber-400'
                        : 'bg-sky-600 dark:bg-sky-500'
                }`}
                style={{ width: `${liveClassTimer.progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Quick template bar + Edit/Preview toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  appendSnippet(
                    tr(lang, '## Najważniejsze\n- ', '## Key Takeaways\n- '),
                  )
                }
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                + {tr(lang, 'Wnioski', 'Takeaways')}
              </button>
              <button
                type="button"
                onClick={() =>
                  appendSnippet(
                    tr(
                      lang,
                      '## Pojęcia i wzory\nPojęcie: definicja lub wzór',
                      '## Terms & Formulas\nTerm: definition or formula',
                    ),
                  )
                }
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                + {tr(lang, 'Pojęcie: definicja', 'Term: Definition')}
              </button>
              <button
                type="button"
                onClick={() =>
                  appendSnippet(
                    tr(
                      lang,
                      '### Na sprawdzian!\n- ',
                      '### Likely on exam!\n- ',
                    ),
                  )
                }
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                + {tr(lang, 'Na sprawdzian', 'Exam Hint')}
              </button>
              <button
                type="button"
                onClick={() =>
                  appendSnippet(
                    tr(
                      lang,
                      '- [ ] Do powtórzenia po lekcji',
                      '- [ ] Review after class',
                    ),
                  )
                }
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                + {tr(lang, 'Checklista', 'Checklist')}
              </button>
              {onStartManualClassTimer && (!liveClassTimer || liveClassTimer.mode === 'idle') && (
                <button
                  type="button"
                  onClick={() => onStartManualClassTimer(45, lesson.subject)}
                  className="min-h-[34px] px-2.5 rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/35 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:border-sky-500 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Timer 45 min', '45m Timer')}</span>
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                  viewMode === 'edit'
                    ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <PenLine className="w-3 h-3" />
                {tr(lang, 'Edycja', 'Edit')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                  viewMode === 'preview'
                    ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Eye className="w-3 h-3" />
                {tr(lang, 'Podgląd', 'Preview')}
              </button>
            </div>
          </div>

          {/* Editor / Preview */}
          {viewMode === 'edit' ? (
            <textarea
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                dirtyRef.current = true;
              }}
              onBlur={() => {
                if (dirtyRef.current && (content.trim() || photoIds.length > 0 || isSavedNote)) {
                  persistCurrentNote();
                }
              }}
              rows={9}
              placeholder={tr(
                lang,
                'Zapisuj notatki z lekcji...\nWskazówka: wiersze w formacie "Pojęcie: definicja" zamienisz 1 kliknięciem w fiszki do quizu.',
                'Write your class notes here...\nTip: lines written as "Term: definition" can be converted into flashcards in 1 click.',
              )}
              className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-950 px-3.5 py-3 text-sm leading-relaxed text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 dark:focus:border-sky-500 resize-y"
            />
          ) : (
            <div className="min-h-[210px] rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950 px-4 py-3">
              {content.trim() ? (
                renderLessonMarkdown(content, handleTogglePreviewCheckbox)
              ) : (
                <p className="text-sm text-slate-400 dark:text-zinc-500">
                  {tr(lang, 'Brak treści notatki.', 'No note content yet.')}
                </p>
              )}
            </div>
          )}

          {/* Optional Exam link */}
          {subjectTests.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label
                htmlFor="lesson-note-exam-link"
                className="text-xs font-medium text-slate-600 dark:text-zinc-400 whitespace-nowrap"
              >
                {tr(lang, 'Powiąż ze sprawdzianem:', 'Link to upcoming exam:')}
              </label>
              <select
                id="lesson-note-exam-link"
                value={linkedTestId}
                onChange={(e) => {
                  const val = e.target.value;
                  setLinkedTestId(val);
                  if (content.trim() || photoIds.length > 0 || isSavedNote) {
                    persistCurrentNote(title, content, val, photoIds);
                  }
                }}
                className="flex-1 min-h-[38px] rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 text-xs text-slate-800 dark:text-zinc-200"
              >
                <option value="">{tr(lang, 'Brak powiązania', 'None')}</option>
                {subjectTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.subject} · {t.title} ({formatShortDate(t.date, lang)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Offline Whiteboard Photos */}
          <div className="pt-1 border-t border-slate-100 dark:border-zinc-800">
            <WhiteboardPhotoStrip
              lang={lang}
              photoIds={photoIds}
              onChangePhotoIds={(nextIds) => {
                setPhotoIds(nextIds);
                persistCurrentNote(title, content, linkedTestId, nextIds);
              }}
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onCreateFlashcardsFromNote && (
              <button
                type="button"
                disabled={extractedPairs.length === 0}
                onClick={handleMakeFlashcards}
                title={tr(
                  lang,
                  'Użyj wierszy "Pojęcie: definicja" w notatce',
                  'Uses "Term: definition" lines in your note',
                )}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                {cardsCreatedCount !== null
                  ? tr(lang, `Dodano ${cardsCreatedCount} fiszek`, `Created ${cardsCreatedCount} cards`)
                  : tr(
                      lang,
                      `Zrób fiszki (${extractedPairs.length})`,
                      `Make Cards (${extractedPairs.length})`,
                    )}
              </button>
            )}

            {onLaunchSpeedrun && (
              <button
                type="button"
                disabled={!content.trim()}
                onClick={handleLaunchSpeedrunFromNote}
                className="min-h-[40px] px-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 hover:border-blue-500 disabled:opacity-40 text-xs font-semibold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {tr(lang, 'Speedrun AI', 'Speedrun AI')}
              </button>
            )}

            <button
              type="button"
              disabled={!content.trim()}
              onClick={handleShareLessonNote}
              className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              {tr(lang, 'Udostępnij QR', 'Share QR')}
            </button>

            {isSavedNote && (
              <button
                type="button"
                onClick={handleDelete}
                aria-label={tr(lang, 'Usuń notatkę', 'Delete note')}
                className="min-h-[40px] px-2.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 ml-auto">
            {savedLabel && (
              <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {tr(lang, 'Zapisano', 'Saved')} {savedLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                persistCurrentNote();
                onClose();
              }}
              className="min-h-[40px] px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              {tr(lang, 'Zapisz notatkę', 'Save Note')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
