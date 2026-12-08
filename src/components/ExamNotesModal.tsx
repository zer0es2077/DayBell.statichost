import { useState, type FormEvent } from 'react';
import { CloudUpload, FileText, Plus, QrCode, Trash2, Users, X } from 'lucide-react';
import type { AppLanguage, SchoolTest, SharedClassLink, SharedPackPayload } from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';
import { WhiteboardPhotoStrip } from './WhiteboardPhotoStrip';

interface ExamNotesModalProps {
  test: SchoolTest;
  lang: AppLanguage;
  classLink: SharedClassLink | null;
  onAddNote: (testId: string, text: string) => void;
  onDeleteNote: (testId: string, noteId: string) => void;
  onUpdatePhotoIds?: (testId: string, photoIds: string[]) => void;
  onOpenSyncPanel: () => void;
  onSharePack?: (payload: SharedPackPayload) => void;
  onClose: () => void;
}

function formatNoteTime(iso: string, lang: AppLanguage): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function ExamNotesModal({
  test,
  lang,
  classLink,
  onAddNote,
  onDeleteNote,
  onUpdatePhotoIds,
  onOpenSyncPanel,
  onSharePack,
  onClose,
}: ExamNotesModalProps) {
  const [draft, setDraft] = useState('');
  const notes = test.sharedNotes ?? [];
  const hasDistinctScope =
    Boolean(test.description?.trim()) &&
    test.description.trim().toLowerCase() !== test.title.trim().toLowerCase();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    onAddNote(test.id, cleaned);
    setDraft('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Wspólne notatki do sprawdzianu', 'Shared Exam Notes')}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full sm:max-w-xl max-h-[90dvh] bg-white dark:bg-zinc-900 border-t sm:border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col sheet-enter shadow-xl">
        <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-rose-600 dark:text-rose-400">{test.category}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
              <span className="font-mono text-slate-500 dark:text-zinc-400 tabular-nums">
                {formatShortDate(test.date, lang)}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
              <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium">
                <Users className="h-3 w-3" />
                {tr(lang, 'Wspólne z klasą', 'Shared with class')}
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-50 leading-snug">
              {test.subject}: {test.title}
            </h2>
            {hasDistinctScope && (
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed whitespace-pre-wrap">
                {test.description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onSharePack && (
              <button
                type="button"
                onClick={() => {
                  const packedNotes = notes.map((n) => n.text);
                  if (packedNotes.length === 0 && test.description?.trim()) {
                    packedNotes.push(test.description.trim());
                  }
                  onSharePack({
                    v: 1,
                    kind: 'exam-notes',
                    subject: test.subject,
                    title: test.title,
                    date: test.date,
                    category: test.category,
                    notes: packedNotes.length > 0 ? packedNotes : [test.title],
                  });
                }}
                aria-label={tr(lang, 'Udostępnij przez kod QR', 'Share via QR code')}
                className="min-h-[40px] px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400 border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 rounded-xl transition-colors"
              >
                <QrCode className="h-4 w-4" />
                <span className="hidden sm:inline">{tr(lang, 'QR', 'QR')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(lang, 'Zamknij notatki', 'Close notes')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Notes List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
          {notes.length === 0 ? (
            <div className="p-6 bg-slate-50 dark:bg-zinc-950 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl text-center space-y-1.5">
              <FileText className="h-5 w-5 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                {tr(lang, 'Brak notatek do tego sprawdzianu', 'No shared notes yet')}
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                {tr(
                  lang,
                  'Dodaj strony z podręcznika, zagadnienia lub wzory — cała klasa zobaczy je po synchronizacji.',
                  'Add textbook pages, key topics, or formulas — classmates will see them after syncing.',
                )}
              </p>
            </div>
          ) : (
            notes.map((note) => (
              <div
                key={note.id}
                className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 rounded-xl space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-blue-600 dark:text-blue-400 truncate">
                      {note.author}
                    </span>
                    <span className="font-mono text-slate-400 dark:text-zinc-500 tabular-nums shrink-0">
                      {formatNoteTime(note.updatedAt, lang)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(test.id, note.id)}
                    aria-label={tr(lang, 'Usuń notatkę', 'Delete note')}
                    className="p-1.5 text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-sm text-slate-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
                  {note.text}
                </p>
              </div>
            ))
          )}

          {onUpdatePhotoIds && (
            <div className="pt-3 border-t border-slate-100 dark:border-zinc-800">
              <WhiteboardPhotoStrip
                lang={lang}
                compact
                photoIds={test.photoIds ?? []}
                onChangePhotoIds={(nextIds) => onUpdatePhotoIds(test.id, nextIds)}
              />
            </div>
          )}
        </div>

        {/* Add Note Form */}
        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 bg-slate-50 dark:bg-zinc-950 border-t border-slate-200 dark:border-zinc-800 space-y-3 shrink-0"
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            placeholder={tr(
              lang,
              'Dodaj notatkę dla klasy (np. strony 42–58, wzory, zadania)...',
              'Add a class note (e.g. pages 42–58, formulas, exercises)...',
            )}
            className="w-full resize-none px-3.5 py-2.5 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {classLink ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSyncPanel();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <CloudUpload className="h-3.5 w-3.5 shrink-0" />
                {tr(lang, `Wyślij do klasy ${classLink.className}`, `Push to Class ${classLink.className}`)}
              </button>
            ) : (
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Synchronizowane z planem klasy w Ustawieniach.', 'Synced with Shared Class in Settings.')}
              </span>
            )}

            <button
              type="submit"
              disabled={!draft.trim()}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {tr(lang, 'Dodaj notatkę', 'Add Note')}
            </button>
          </div>
          <div className="pb-safe" />
        </form>
      </div>
    </div>
  );
}
