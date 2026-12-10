import { useMemo, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  CheckSquare,
  ClipboardCopy,
  Clock,
  FileText,
  Layers,
  Pin,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  AppLanguage,
  CustomFormula,
  ExamSyllabusTopic,
  FocusLaunchContext,
  SchoolTest,
  SharedPackPayload,
  SpeedrunLaunchRequest,
  SubjectNote,
  SyllabusConfidence,
} from '../types';
import {
  formatClassTimerClock,
  type LiveClassTimerState,
} from '../utils/classTimerEngine';
import { BUILTIN_CKE_FORMULAS } from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import { extractFlashcardsFromNoteContent } from '../utils/oralRadarEngine';
import { formatShortDate } from '../utils/packingEngine';
import { WhiteboardPhotoStrip } from './WhiteboardPhotoStrip';

type NotebookSection = 'notes' | 'syllabus' | 'formulas';

interface StudyNotebooksTabProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  tests: SchoolTest[];
  notes: SubjectNote[];
  syllabi: ExamSyllabusTopic[];
  customFormulas: CustomFormula[];
  bookmarkedFormulaIds: string[];
  onSaveNotes: (notes: SubjectNote[]) => void;
  onSaveSyllabi: (topics: ExamSyllabusTopic[]) => void;
  onSaveCustomFormulas: (formulas: CustomFormula[]) => void;
  onSaveBookmarkedFormulas: (ids: string[]) => void;
  onLaunchFocus: (ctx: FocusLaunchContext) => void;
  onLaunchSpeedrun?: (req: SpeedrunLaunchRequest) => void;
  liveClassTimer?: LiveClassTimerState;
  onStartManualClassTimer?: (minutes: number, label?: string) => void;
  onShowClassTimerOverlay?: () => void;
  onSharePack: (payload: SharedPackPayload) => void;
  onCreateFlashcardsFromNote?: (
    subject: string,
    title: string,
    pairs: Array<{ front: string; back: string }>,
    linkedTestId?: string,
  ) => void;
}

const FORMULA_SUBJECTS = [
  'Wszystkie',
  'Matematyka',
  'Fizyka',
  'Chemia',
  'Język polski',
  'Język angielski',
] as const;

function renderSafeMarkdownPreview(
  content: string,
  onToggleCheckboxLine?: (lineIndex: number) => void,
) {
  const lines = content.split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-slate-800 dark:text-zinc-200">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-2" />;
        }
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
              onClick={() => onToggleCheckboxLine?.(idx)}
              className="w-full text-left flex items-start gap-2 py-0.5 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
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
        if (trimmed.startsWith('```') || trimmed.startsWith('> ')) {
          const codeText = trimmed.replace(/^>\s*/, '').replace(/^```/, '').trim();
          if (!codeText) return null;
          return (
            <div
              key={idx}
              className="font-mono text-xs px-3 py-2 rounded-lg bg-slate-100 dark:bg-zinc-950 text-slate-800 dark:text-zinc-200 border border-slate-200/80 dark:border-zinc-800"
            >
              {codeText}
            </div>
          );
        }
        return <p key={idx}>{line}</p>;
      })}
    </div>
  );
}

export function StudyNotebooksTab({
  lang,
  todayYmd,
  subjects,
  tests,
  notes,
  syllabi,
  customFormulas,
  bookmarkedFormulaIds,
  onSaveNotes,
  onSaveSyllabi,
  onSaveCustomFormulas,
  onSaveBookmarkedFormulas,
  onLaunchFocus,
  onLaunchSpeedrun,
  liveClassTimer,
  onStartManualClassTimer,
  onShowClassTimerOverlay,
  onSharePack,
  onCreateFlashcardsFromNote,
}: StudyNotebooksTabProps) {
  const [section, setSection] = useState<NotebookSection>('notes');
  const [searchQuery, setSearchQuery] = useState('');

  // Notes state
  const [noteKindFilter, setNoteKindFilter] = useState<'all' | 'lesson' | 'subject'>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(notes[0]?.id ?? null);
  const [previewMode, setPreviewMode] = useState(false);
  const [showNoteComposer, setShowNoteComposer] = useState(false);
  const [newNoteKind, setNewNoteKind] = useState<'lesson' | 'subject'>('lesson');
  const [newNoteLessonDate, setNewNoteLessonDate] = useState(todayYmd);
  const [newNoteSubject, setNewNoteSubject] = useState(subjects[0] ?? 'Matematyka');
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [newNoteTestId, setNewNoteTestId] = useState('');
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [madeCardsNotice, setMadeCardsNotice] = useState<number | null>(null);

  // Syllabus state
  const [selectedSyllabusTarget, setSelectedSyllabusTarget] = useState<string>(
    tests.find((t) => t.date >= todayYmd)?.id ?? 'GENERAL',
  );
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicSubject, setNewTopicSubject] = useState(subjects[0] ?? 'Matematyka');
  const [bulkTopicsText, setBulkTopicsText] = useState('');
  const [showBulkTopics, setShowBulkTopics] = useState(false);

  // Formula state
  const [formulaSubject, setFormulaSubject] = useState<string>('Wszystkie');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [showFormulaComposer, setShowFormulaComposer] = useState(false);
  const [cfSubject, setCfSubject] = useState(subjects[0] ?? 'Matematyka');
  const [cfTitle, setCfTitle] = useState('');
  const [cfFormula, setCfFormula] = useState('');
  const [cfExplanation, setCfExplanation] = useState('');
  const [cfError, setCfError] = useState<string | null>(null);

  const allSubjects = useMemo(() => {
    const set = new Set<string>(subjects);
    notes.forEach((n) => n.subject.trim() && set.add(n.subject.trim()));
    syllabi.forEach((s) => s.subject.trim() && set.add(s.subject.trim()));
    if (set.size === 0) {
      ['Matematyka', 'Język polski', 'Język angielski', 'Historia', 'Biologia', 'Fizyka', 'Chemia'].forEach((s) =>
        set.add(s),
      );
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [subjects, notes, syllabi]);

  const upcomingTests = useMemo(
    () => [...tests].sort((a, b) => a.date.localeCompare(b.date)),
    [tests],
  );

  const lessonNotesCount = useMemo(
    () => notes.filter((n) => n.noteKind === 'lesson').length,
    [notes],
  );

  // Filtered notes
  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...notes]
      .filter((n) => {
        if (noteKindFilter === 'lesson') return n.noteKind === 'lesson';
        if (noteKindFilter === 'subject') return n.noteKind !== 'lesson';
        return true;
      })
      .filter((n) => (subjectFilter === 'ALL' ? true : n.subject === subjectFilter))
      .filter((n) =>
        !q
          ? true
          : n.title.toLowerCase().includes(q) ||
            n.content.toLowerCase().includes(q) ||
            n.subject.toLowerCase().includes(q) ||
            (n.lessonDate || '').includes(q),
      )
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        const aDate = a.lessonDate || a.updatedAt.slice(0, 10);
        const bDate = b.lessonDate || b.updatedAt.slice(0, 10);
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [notes, noteKindFilter, subjectFilter, searchQuery]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? filteredNotes[0] ?? null,
    [notes, selectedNoteId, filteredNotes],
  );

  const activeNoteExtractedCards = useMemo(
    () => (activeNote ? extractFlashcardsFromNoteContent(activeNote.content) : []),
    [activeNote],
  );

  const handleCreateNote = (e: FormEvent) => {
    e.preventDefault();
    const title = newNoteTitle.trim();
    const subject = newNoteSubject.trim();
    if (!title || !subject) {
      setNoteFormError(tr(lang, 'Podaj przedmiot i tytuł notatki.', 'Enter a subject and note title.'));
      return;
    }
    setNoteFormError(null);
    const created: SubjectNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject,
      title,
      content:
        newNoteContent.trim() ||
        tr(
          lang,
          '## Najważniejsze pojęcia\n- [ ] Przeczytać notatki z lekcji\n- [ ] Zrobić przykładowe zadania\n',
          '## Key concepts\n- [ ] Review lesson notes\n- [ ] Solve practice examples\n',
        ),
      pinned: false,
      linkedTestId: newNoteTestId || undefined,
      noteKind: newNoteKind,
      lessonDate: newNoteKind === 'lesson' ? newNoteLessonDate || todayYmd : undefined,
      updatedAt: new Date().toISOString(),
    };
    onSaveNotes([created, ...notes]);
    setSelectedNoteId(created.id);
    setNewNoteTitle('');
    setNewNoteContent('');
    setNewNoteTestId('');
    setShowNoteComposer(false);
    setPreviewMode(false);
  };

  const handleUpdateActiveNote = (patch: Partial<SubjectNote>) => {
    if (!activeNote) return;
    onSaveNotes(
      notes.map((n) =>
        n.id === activeNote.id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n,
      ),
    );
  };

  const handleToggleNoteCheckbox = (lineIdx: number) => {
    if (!activeNote) return;
    const lines = activeNote.content.split('\n');
    const line = lines[lineIdx];
    if (!line) return;
    if (/^-\s*\[\s\]/.test(line.trim())) {
      lines[lineIdx] = line.replace(/\[\s\]/, '[x]');
    } else if (/^-\s*\[[xX]\]/.test(line.trim())) {
      lines[lineIdx] = line.replace(/\[[xX]\]/, '[ ]');
    }
    handleUpdateActiveNote({ content: lines.join('\n') });
  };

  const handleDeleteNote = (noteId: string) => {
    const remaining = notes.filter((n) => n.id !== noteId);
    onSaveNotes(remaining);
    if (selectedNoteId === noteId) {
      setSelectedNoteId(remaining[0]?.id ?? null);
    }
  };

  const handleCopyAiStudyPrompt = () => {
    if (!activeNote) return;
    const prompt =
      lang === 'pl'
        ? `Jesteś korepetytorem dla ucznia polskiej szkoły. Na podstawie poniższej notatki z przedmiotu "${activeNote.subject}" (${activeNote.title}):\n1. Wypisz 5 najczęstszych pytań ze sprawdzianu i krótkie odpowiedzi.\n2. Wypisz 6 fiszek w formacie "Pytanie :: Odpowiedź".\n\nNOTATKA:\n${activeNote.content}`
        : `You are a study tutor. Based on this "${activeNote.subject}" note (${activeNote.title}):\n1. List 5 likely exam questions with concise answers.\n2. Create 6 flashcards in "Front :: Back" format.\n\nNOTE:\n${activeNote.content}`;
    void navigator.clipboard?.writeText(prompt);
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 2200);
  };

  const handleShareActiveNote = () => {
    if (!activeNote) return;
    if (activeNote.noteKind === 'lesson') {
      onSharePack({
        v: 1,
        kind: 'lesson-note',
        subject: activeNote.subject,
        title: activeNote.title,
        lessonDate: activeNote.lessonDate || todayYmd,
        lessonNumber: activeNote.lessonNumber,
        teacher: activeNote.teacher,
        room: activeNote.room,
        content: activeNote.content.trim() || activeNote.title,
      });
      return;
    }
    const lines = activeNote.content
      .split('\n')
      .map((l) => l.trim().slice(0, 280))
      .filter(Boolean)
      .slice(0, 35);
    const linked = activeNote.linkedTestId
      ? tests.find((t) => t.id === activeNote.linkedTestId)
      : undefined;
    onSharePack({
      v: 1,
      kind: 'exam-notes',
      subject: activeNote.subject,
      title: activeNote.title,
      date: linked?.date ?? todayYmd,
      category: linked?.category ?? tr(lang, 'Notatka', 'Study Note'),
      notes: lines.length > 0 ? lines : [activeNote.title],
    });
  };

  // Syllabus logic
  const activeSyllabusTest = useMemo(
    () =>
      selectedSyllabusTarget !== 'GENERAL'
        ? tests.find((t) => t.id === selectedSyllabusTarget) ?? null
        : null,
    [tests, selectedSyllabusTarget],
  );

  const effectiveSyllabusTarget = activeSyllabusTest ? activeSyllabusTest.id : 'GENERAL';

  const visibleSyllabi = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return syllabi
      .filter((s) =>
        effectiveSyllabusTarget === 'GENERAL'
          ? !s.linkedTestId
          : s.linkedTestId === effectiveSyllabusTarget,
      )
      .filter((s) =>
        !q ? true : s.title.toLowerCase().includes(q) || s.subject.toLowerCase().includes(q),
      );
  }, [syllabi, effectiveSyllabusTarget, searchQuery]);

  const syllabusDoneCount = visibleSyllabi.filter((s) => s.done).length;
  const syllabusPercent =
    visibleSyllabi.length > 0 ? Math.round((syllabusDoneCount / visibleSyllabi.length) * 100) : 0;

  const handleAddSyllabusTopic = (e: FormEvent) => {
    e.preventDefault();
    const title = newTopicTitle.trim();
    if (!title) return;
    const subject = activeSyllabusTest?.subject ?? (newTopicSubject.trim() || 'Ogólne');
    const created: ExamSyllabusTopic = {
      id: `syl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject,
      linkedTestId: activeSyllabusTest?.id,
      title,
      done: false,
      confidence: 'medium',
    };
    onSaveSyllabi([...syllabi, created]);
    setNewTopicTitle('');
  };

  const handleImportBulkSyllabus = () => {
    const lines = bulkTopicsText
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((l) => l.length >= 2);
    if (lines.length === 0) return;
    const subject = activeSyllabusTest?.subject ?? (newTopicSubject.trim() || 'Ogólne');
    const created: ExamSyllabusTopic[] = lines.map((line, i) => ({
      id: `syl-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      subject,
      linkedTestId: activeSyllabusTest?.id,
      title: line,
      done: false,
      confidence: 'medium',
    }));
    onSaveSyllabi([...syllabi, ...created]);
    setBulkTopicsText('');
    setShowBulkTopics(false);
  };

  const cycleConfidence = (topic: ExamSyllabusTopic) => {
    const order: SyllabusConfidence[] = ['low', 'medium', 'high'];
    const next = order[(order.indexOf(topic.confidence) + 1) % order.length];
    onSaveSyllabi(syllabi.map((s) => (s.id === topic.id ? { ...s, confidence: next } : s)));
  };

  // Formula library logic
  const combinedFormulas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const bookmarkedSet = new Set(bookmarkedFormulaIds);

    const builtIn = BUILTIN_CKE_FORMULAS.map((f) => ({
      id: f.id,
      subject: f.subject as string,
      category: f.category,
      title: f.title,
      formula: f.formula,
      explanation: f.explanation,
      levelTag: f.levelTag as string,
      isCustom: false,
      bookmarked: bookmarkedSet.has(f.id),
    }));

    const custom = customFormulas.map((f) => ({
      id: f.id,
      subject: f.subject,
      category: tr(lang, 'Własny wzór', 'Custom formula'),
      title: f.title,
      formula: f.formula,
      explanation: f.explanation,
      levelTag: tr(lang, 'Własny', 'Custom'),
      isCustom: true,
      bookmarked: Boolean(f.bookmarked) || bookmarkedSet.has(f.id),
    }));

    return [...custom, ...builtIn]
      .filter((item) => (formulaSubject === 'Wszystkie' ? true : item.subject === formulaSubject))
      .filter((item) => (onlyBookmarked ? item.bookmarked : true))
      .filter((item) =>
        !q
          ? true
          : item.title.toLowerCase().includes(q) ||
            item.formula.toLowerCase().includes(q) ||
            item.explanation.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q) ||
            item.subject.toLowerCase().includes(q),
      );
  }, [customFormulas, bookmarkedFormulaIds, formulaSubject, onlyBookmarked, searchQuery, lang]);

  const toggleBookmark = (id: string, isCustom: boolean) => {
    if (isCustom) {
      onSaveCustomFormulas(
        customFormulas.map((f) => (f.id === id ? { ...f, bookmarked: !f.bookmarked } : f)),
      );
    } else {
      const exists = bookmarkedFormulaIds.includes(id);
      onSaveBookmarkedFormulas(
        exists ? bookmarkedFormulaIds.filter((x) => x !== id) : [...bookmarkedFormulaIds, id],
      );
    }
  };

  const handleAddCustomFormula = (e: FormEvent) => {
    e.preventDefault();
    if (!cfTitle.trim() || !cfFormula.trim()) {
      setCfError(tr(lang, 'Wpisz nazwę i treść wzoru lub reguły.', 'Enter both a title and formula/rule.'));
      return;
    }
    setCfError(null);
    const created: CustomFormula = {
      id: `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: cfSubject.trim() || 'Matematyka',
      title: cfTitle.trim(),
      formula: cfFormula.trim(),
      explanation: cfExplanation.trim(),
      bookmarked: true,
    };
    onSaveCustomFormulas([created, ...customFormulas]);
    setCfTitle('');
    setCfFormula('');
    setCfExplanation('');
    setShowFormulaComposer(false);
  };

  return (
    <div className="space-y-5">
      {/* Top Workspace Controls: Mode Switcher + Live Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={tr(lang, 'Sekcje notatnika', 'Notebook sections')}
          className="inline-grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'notes'}
            onClick={() => setSection('notes')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'notes'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Notatki', 'Notes')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'syllabus'}
            onClick={() => setSection('syllabus')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'syllabus'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Zagadnienia', 'Syllabi')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'formulas'}
            onClick={() => setSection('formulas')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              section === 'formulas'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Karta wzorów', 'Formulas')}</span>
          </button>
        </div>

        <div className="relative flex-1 md:max-w-xs">
          <Search className="w-4 h-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr(lang, 'Szukaj notatek, zagadnień, wzorów...', 'Search notes, topics, formulas...')}
            className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500"
          />
        </div>
      </div>

      {/* SECTION 1: SUBJECT NOTES */}
      {section === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Subject Filter + Notes List */}
          <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Notatki z lekcji i zeszyty', 'Lesson & Subject Notes')}
              </h2>
              <button
                type="button"
                onClick={() => setShowNoteComposer((v) => !v)}
                className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Nowa', 'New')}</span>
              </button>
            </div>

            {/* Lesson vs Subject segmented filter */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setNoteKindFilter('all')}
                className={`min-h-[32px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  noteKindFilter === 'all'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, 'Wszystkie', 'All')}
              </button>
              <button
                type="button"
                onClick={() => setNoteKindFilter('lesson')}
                className={`min-h-[32px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  noteKindFilter === 'lesson'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, `Z lekcji (${lessonNotesCount})`, `Lessons (${lessonNotesCount})`)}
              </button>
              <button
                type="button"
                onClick={() => setNoteKindFilter('subject')}
                className={`min-h-[32px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  noteKindFilter === 'subject'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {tr(lang, 'Zeszyt', 'Subject')}
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSubjectFilter('ALL')}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  subjectFilter === 'ALL'
                    ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-slate-900'
                }`}
              >
                {tr(lang, 'Wszystkie', 'All')}
              </button>
              {allSubjects.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setSubjectFilter(sub)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    subjectFilter === sub
                      ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-slate-900'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>

            {showNoteComposer && (
              <form
                onSubmit={handleCreateNote}
                className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewNoteKind('lesson')}
                    className={`min-h-[36px] rounded-lg border text-xs font-semibold transition-colors ${
                      newNoteKind === 'lesson'
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    {tr(lang, 'Notatka z lekcji', 'Lesson note')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewNoteKind('subject')}
                    className={`min-h-[36px] rounded-lg border text-xs font-semibold transition-colors ${
                      newNoteKind === 'subject'
                        ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    {tr(lang, 'Notatka przedmiotowa', 'Subject note')}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      list="notebook-subject-options"
                      value={newNoteSubject}
                      onChange={(e) => setNewNoteSubject(e.target.value)}
                      placeholder={tr(lang, 'Przedmiot (np. Historia)', 'Subject (e.g. History)')}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                    />
                    {newNoteKind === 'lesson' && (
                      <input
                        type="date"
                        value={newNoteLessonDate}
                        onChange={(e) => setNewNoteLessonDate(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-mono tabular-nums text-slate-900 dark:text-zinc-100"
                      />
                    )}
                  </div>
                  <datalist id="notebook-subject-options">
                    {allSubjects.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                  <input
                    type="text"
                    value={newNoteTitle}
                    onChange={(e) => setNewNoteTitle(e.target.value)}
                    placeholder={
                      newNoteKind === 'lesson'
                        ? tr(lang, 'Temat lekcji (np. Funkcja kwadratowa)', 'Lesson topic')
                        : tr(lang, 'Tytuł notatki (np. II Wojna Światowa)', 'Note title')
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  <select
                    value={newNoteTestId}
                    onChange={(e) => setNewNoteTestId(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-700 dark:text-zinc-300"
                  >
                    <option value="">{tr(lang, 'Opcjonalnie: przypnij do sprawdzianu', 'Optional: link to exam')}</option>
                    {upcomingTests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subject}: {t.title} ({t.date})
                      </option>
                    ))}
                  </select>
                  <textarea
                    rows={3}
                    value={newNoteContent}
                    onChange={(e) => setNewNoteContent(e.target.value)}
                    placeholder={tr(
                      lang,
                      'Treść notatki (obsługuje # Nagłówki, - listy, - [ ] zadania)...',
                      'Note content (supports # Headings, - bullets, - [ ] checklists)...',
                    )}
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                </div>
                {noteFormError && (
                  <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{noteFormError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNoteComposer(false)}
                    className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    {tr(lang, 'Anuluj', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    className="min-h-[36px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Zapisz notatkę', 'Save note')}
                  </button>
                </div>
              </form>
            )}

            {/* Notes list */}
            {filteredNotes.length === 0 ? (
              <div className="py-8 text-center space-y-2 border-t border-slate-100 dark:border-zinc-800">
                <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Brak notatek dla tego filtra', 'No notes for this filter')}
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Zapisuj streszczenia działów, definicje i listy powtórkowe do sprawdzianów.',
                    'Capture chapter summaries, definitions, and exam review checklists.',
                  )}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
                {filteredNotes.map((note) => {
                  const selected = activeNote?.id === note.id;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => setSelectedNoteId(note.id)}
                      className={`w-full text-left py-3 px-2.5 transition-colors rounded-lg ${
                        selected
                          ? 'bg-blue-50/80 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {note.title}
                        </span>
                        {note.pinned && (
                          <Pin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5">
                        <span className="truncate">{note.subject}</span>
                        {note.noteKind === 'lesson' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-700 dark:text-sky-400 font-medium shrink-0">
                              {tr(lang, 'Lekcja', 'Lesson')}
                              {note.lessonNumber ? ` ${note.lessonNumber}` : ''}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {formatShortDate(note.lessonDate || note.updatedAt.slice(0, 10), lang)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Active Note Editor / Preview */}
          <div className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            {!activeNote ? (
              <div className="py-16 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-300 dark:text-zinc-600 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                    {tr(lang, 'Stwórz pierwszą notatkę przedmiotową', 'Create your first subject note')}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                    {tr(
                      lang,
                      'Notatki działają w 100% offline, synchronizują się z Dyskiem Google i możesz je udostępnić klasie kodem QR.',
                      'Notes work 100% offline, back up with Google Drive, and can be shared with classmates via QR code.',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNoteComposer(true)}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{tr(lang, 'Dodaj notatkę', 'Add note')}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="text"
                      value={activeNote.title}
                      onChange={(e) => handleUpdateActiveNote({ title: e.target.value })}
                      className="w-full text-lg font-bold text-slate-900 dark:text-zinc-50 bg-transparent focus:outline-none"
                    />
                    <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
                      <span>{activeNote.subject}</span>
                      {activeNote.noteKind === 'lesson' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-700 dark:text-sky-400 font-medium">
                            {tr(lang, 'Notatka z lekcji', 'Lesson note')}
                            {activeNote.lessonDate
                              ? ` · ${formatShortDate(activeNote.lessonDate, lang)}`
                              : ''}
                            {activeNote.lessonNumber
                              ? ` · ${tr(lang, `lekcja ${activeNote.lessonNumber}`, `period ${activeNote.lessonNumber}`)}`
                              : ''}
                          </span>
                        </>
                      )}
                      {activeNote.room && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {tr(lang, 's.', 'rm')} {activeNote.room}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeNote.content.trim().split(/\s+/).filter(Boolean).length}{' '}
                        {tr(lang, 'słów', 'words')}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewMode((v) => !v)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      {previewMode ? tr(lang, 'Edytuj', 'Edit') : tr(lang, 'Podgląd', 'Preview')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateActiveNote({ pinned: !activeNote.pinned })}
                      title={tr(lang, 'Przypnij notatkę', 'Pin note')}
                      className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center transition-colors ${
                        activeNote.pinned
                          ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40'
                          : 'border-slate-200 dark:border-zinc-800 text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    {onCreateFlashcardsFromNote && activeNoteExtractedCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onCreateFlashcardsFromNote(
                            activeNote.subject,
                            activeNote.title,
                            activeNoteExtractedCards,
                            activeNote.linkedTestId,
                          );
                          setMadeCardsNotice(activeNoteExtractedCards.length);
                          window.setTimeout(() => setMadeCardsNotice(null), 2600);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        <span>
                          {madeCardsNotice !== null
                            ? tr(lang, `Dodano ${madeCardsNotice}`, `Added ${madeCardsNotice}`)
                            : tr(
                                lang,
                                `Fiszki (${activeNoteExtractedCards.length})`,
                                `Cards (${activeNoteExtractedCards.length})`,
                              )}
                        </span>
                      </button>
                    )}
                    {onLaunchSpeedrun && (
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchSpeedrun({
                            noteId: activeNote.id,
                            testId: activeNote.linkedTestId,
                            strictNotes: true,
                            tab: 'self-ai',
                          })
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:border-blue-500 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{tr(lang, 'Speedrun AI', 'Speedrun AI')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyAiStudyPrompt}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {copiedPrompt ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <ClipboardCopy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedPrompt
                          ? tr(lang, 'Skopiowano prompt AI', 'AI prompt copied')
                          : tr(lang, 'Prompt do AI', 'Own-AI prompt')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleShareActiveNote}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Udostępnij QR', 'Share QR')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(activeNote.id)}
                      aria-label={tr(lang, 'Usuń notatkę', 'Delete note')}
                      className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {previewMode ? (
                  <div className="min-h-[260px]">
                    {renderSafeMarkdownPreview(activeNote.content, handleToggleNoteCheckbox)}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                      <span>
                        {tr(
                          lang,
                          'Składnia: # Nagłówek · - punkt · - [ ] checklista · > wzór/cytat',
                          'Syntax: # Heading · - bullet · - [ ] checklist · > formula/quote',
                        )}
                      </span>
                      <div className="flex items-center gap-3">
                        {liveClassTimer && liveClassTimer.mode !== 'idle' ? (
                          <button
                            type="button"
                            onClick={() => onShowClassTimerOverlay?.()}
                            className="text-sky-600 dark:text-sky-400 font-mono tabular-nums font-semibold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Clock className="w-3 h-3" />
                            <span>
                              {tr(lang, 'Timer', 'Timer')}{' '}
                              {formatClassTimerClock(liveClassTimer.remainingSeconds)}
                            </span>
                          </button>
                        ) : (
                          onStartManualClassTimer && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartManualClassTimer(45, activeNote.subject)
                              }
                              className="text-sky-600 dark:text-sky-400 font-semibold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Clock className="w-3 h-3" />
                              <span>{tr(lang, 'Timer lekcji 45m', '45m Class Timer')}</span>
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchFocus({
                              label: `${activeNote.subject}: ${activeNote.title}`,
                              subject: activeNote.subject,
                            })
                          }
                          className="text-blue-600 dark:text-blue-400 font-semibold hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Play className="w-3 h-3" />
                          <span>{tr(lang, 'Ucz się w Focus', 'Study in Focus')}</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={12}
                      value={activeNote.content}
                      onChange={(e) => handleUpdateActiveNote({ content: e.target.value })}
                      className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm leading-relaxed font-sans text-slate-900 dark:text-zinc-100 focus:border-blue-500"
                    />
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800">
                  <WhiteboardPhotoStrip
                    lang={lang}
                    photoIds={activeNote.photoIds ?? []}
                    onChangePhotoIds={(photoIds) => handleUpdateActiveNote({ photoIds })}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: EXAM SYLLABUS CHECKLISTS (ZAGADNIENIA) */}
      {section === 'syllabus' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Exam Selector */}
          <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50 pb-1">
              {tr(lang, 'Zakres na sprawdzian', 'Exam Syllabi')}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedSyllabusTarget('GENERAL')}
              className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                effectiveSyllabusTarget === 'GENERAL'
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                  : 'hover:bg-slate-50 dark:hover:bg-zinc-800/60 text-slate-700 dark:text-zinc-300'
              }`}
            >
              <div className="text-sm">{tr(lang, 'Ogólne działy i powtórki', 'General Chapters')}</div>
              <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                {syllabi.filter((s) => !s.linkedTestId && s.done).length}/
                {syllabi.filter((s) => !s.linkedTestId).length} {tr(lang, 'opanowane', 'done')}
              </div>
            </button>

            <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800 pt-1">
              {upcomingTests.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                  {tr(
                    lang,
                    'Dodaj sprawdziany w Kalendarzu, aby przypisać im listy zagadnień.',
                    'Add exams in Calendar to attach syllabus checklists.',
                  )}
                </p>
              ) : (
                upcomingTests.map((t) => {
                  const testTopics = syllabi.filter((s) => s.linkedTestId === t.id);
                  const doneCount = testTopics.filter((s) => s.done).length;
                  const active = selectedSyllabusTarget === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedSyllabusTarget(t.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/60 text-slate-800 dark:text-zinc-200'
                      }`}
                    >
                      <div className="text-sm font-semibold truncate">
                        {t.subject}: {t.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono tabular-nums">{formatShortDate(t.date, lang)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {doneCount}/{testTopics.length} {tr(lang, 'zagadnień', 'topics')}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Active Checklist */}
          <div className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {activeSyllabusTest
                    ? `${activeSyllabusTest.subject}: ${activeSyllabusTest.title}`
                    : tr(lang, 'Ogólne zagadnienia do powtórki', 'General Revision Topics')}
                </h3>
                <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-2 mt-0.5">
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-zinc-200">
                    {syllabusDoneCount}/{visibleSyllabi.length} ({syllabusPercent}%)
                  </span>
                  {activeSyllabusTest && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatShortDate(activeSyllabusTest.date, lang)}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkTopics((v) => !v)}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                {tr(lang, 'Wklej listę zagadnień', 'Paste topic list')}
              </button>
            </div>

            {/* Readiness Progress Bar */}
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${syllabusPercent}%` }}
              />
            </div>

            {showBulkTopics && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Wklej zagadnienia z Librusa lub zeszytu — każda linia stanie się osobnym punktem do odhaczenia.',
                    'Paste topics from Librus or notes — each line becomes a trackable checkbox.',
                  )}
                </p>
                <textarea
                  rows={4}
                  value={bulkTopicsText}
                  onChange={(e) => setBulkTopicsText(e.target.value)}
                  placeholder={tr(lang, '1. Budowa komórki\n2. Mitoza i mejoza\n3. Fotosynteza', '1. Cell structure\n2. Mitosis & meiosis')}
                  className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkTopics(false)}
                    className="min-h-[36px] px-3 rounded-lg text-xs text-slate-500 hover:bg-slate-200/60 dark:hover:bg-zinc-800"
                  >
                    {tr(lang, 'Anuluj', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleImportBulkSyllabus}
                    className="min-h-[36px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Dodaj wszystkie', 'Import all')}
                  </button>
                </div>
              </div>
            )}

            {/* Single topic quick add */}
            <form onSubmit={handleAddSyllabusTopic} className="flex flex-col sm:flex-row gap-2">
              {!activeSyllabusTest && (
                <input
                  type="text"
                  value={newTopicSubject}
                  onChange={(e) => setNewTopicSubject(e.target.value)}
                  placeholder={tr(lang, 'Przedmiot', 'Subject')}
                  className="sm:w-36 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                />
              )}
              <input
                type="text"
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                placeholder={tr(lang, 'Dodaj zagadnienie (np. Twierdzenie Talesa)...', 'Add syllabus topic...')}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{tr(lang, 'Dodaj', 'Add')}</span>
              </button>
            </form>

            {visibleSyllabi.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-8 text-center">
                {tr(
                  lang,
                  'Brak zagadnień — wpisz pojedyncze tematy powyżej albo wklej całą listę z wiadomości nauczyciela.',
                  'No topics yet — add items above or paste the teacher’s exam scope list.',
                )}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {visibleSyllabi.map((topic) => {
                  const confidenceLabel =
                    topic.confidence === 'high'
                      ? tr(lang, 'Pewne', 'Confident')
                      : topic.confidence === 'low'
                        ? tr(lang, 'Do powtórki', 'Needs work')
                        : tr(lang, 'Średnio', 'Okay');
                  const confidenceTone =
                    topic.confidence === 'high'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : topic.confidence === 'low'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400';

                  return (
                    <div
                      key={topic.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onSaveSyllabi(
                            syllabi.map((s) => (s.id === topic.id ? { ...s, done: !s.done } : s)),
                          )
                        }
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left min-h-[40px]"
                      >
                        {topic.done ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`text-sm font-medium ${
                              topic.done
                                ? 'line-through text-slate-400 dark:text-zinc-500'
                                : 'text-slate-900 dark:text-zinc-100'
                            }`}
                          >
                            {topic.title}
                          </div>
                          {!activeSyllabusTest && (
                            <div className="text-xs text-slate-500 dark:text-zinc-400">
                              {topic.subject}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => cycleConfidence(topic)}
                          className={`min-h-[34px] px-2 rounded-lg text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap ${confidenceTone}`}
                        >
                          {confidenceLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchFocus({
                              label: `${topic.subject}: ${topic.title}`,
                              subject: topic.subject,
                            })
                          }
                          title={tr(lang, 'Ucz się w Focus', 'Study in Focus')}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-zinc-800 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-center"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onSaveSyllabi(syllabi.filter((s) => s.id !== topic.id))}
                          aria-label={tr(lang, 'Usuń zagadnienie', 'Delete topic')}
                          className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: OFFLINE POLISH FORMULA & REFERENCE SHEETS */}
      {section === 'formulas' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {FORMULA_SUBJECTS.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setFormulaSubject(sub)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    formulaSubject === sub
                      ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  {sub === 'Wszystkie' ? tr(lang, 'Wszystkie', 'All') : sub}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOnlyBookmarked((v) => !v)}
                className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                  onlyBookmarked
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Zapisane', 'Pinned')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFormulaComposer((v) => !v)}
                className="min-h-[36px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Dodaj własny wzór', 'Add custom formula')}</span>
              </button>
            </div>
          </div>

          {showFormulaComposer && (
            <form
              onSubmit={handleAddCustomFormula}
              className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={cfSubject}
                  onChange={(e) => setCfSubject(e.target.value)}
                  placeholder={tr(lang, 'Przedmiot', 'Subject')}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                />
                <input
                  type="text"
                  value={cfTitle}
                  onChange={(e) => setCfTitle(e.target.value)}
                  placeholder={tr(lang, 'Nazwa wzoru lub zasady', 'Formula or rule name')}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>
              <input
                type="text"
                value={cfFormula}
                onChange={(e) => setCfFormula(e.target.value)}
                placeholder={tr(lang, 'Wzór (np. E = mc²)', 'Formula (e.g. E = mc²)')}
                className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-sm text-slate-900 dark:text-zinc-100"
              />
              <input
                type="text"
                value={cfExplanation}
                onChange={(e) => setCfExplanation(e.target.value)}
                placeholder={tr(lang, 'Krótkie wyjaśnienie / jednostki', 'Short explanation / units')}
                className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
              />
              {cfError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{cfError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowFormulaComposer(false)}
                  className="min-h-[36px] px-3 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  {tr(lang, 'Anuluj', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="min-h-[36px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                >
                  {tr(lang, 'Zapisz wzór', 'Save formula')}
                </button>
              </div>
            </form>
          )}

          {combinedFormulas.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Brak pasujących wzorów.', 'No matching formulas found.')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {combinedFormulas.map((item) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          {item.subject} · {item.category} · {item.levelTag}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50 mt-0.5">
                          {item.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleBookmark(item.id, item.isCustom)}
                          aria-label={tr(lang, 'Zapisz wzór', 'Bookmark formula')}
                          className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition-colors ${
                            item.bookmarked
                              ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200'
                          }`}
                        >
                          <Bookmark className="w-4 h-4" />
                        </button>
                        {item.isCustom && (
                          <button
                            type="button"
                            onClick={() =>
                              onSaveCustomFormulas(customFormulas.filter((f) => f.id !== item.id))
                            }
                            aria-label={tr(lang, 'Usuń wzór', 'Delete formula')}
                            className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="font-mono text-xs sm:text-sm font-medium px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 break-words">
                      {item.formula}
                    </div>
                  </div>

                  {item.explanation && (
                    <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                      {item.explanation}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
