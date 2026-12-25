import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  BookMarked,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  FilePlus2,
  FileText,
  Images,
  Loader2,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  LessonSlot,
  ScheduleExemption,
  SubjectNote,
} from '../types';
import {
  appendPagesToScanBook,
  createPdfBook,
  createScanPackBook,
  deleteDigitalBook,
  formatBytes,
  getBookVaultStats,
  isSupportedImageFile,
  isSupportedPdfFile,
  listDigitalBooks,
  updateDigitalBook,
  type BookVaultStorageStats,
  type DigitalBookCategory,
  type DigitalBookRecord,
} from '../utils/bookVault';
import type { LiveClassTimerState } from '../utils/classTimerEngine';
import { tr } from '../utils/i18n';
import { getDaySchedule, subjectMatches } from '../utils/smartEngine';
import { BookReaderOverlay } from './BookReaderOverlay';

interface StudyBooksTabProps {
  lang: AppLanguage;
  todayYmd: string;
  subjects: string[];
  timetable: LessonSlot[];
  exemptions: ScheduleExemption[];
  notes: SubjectNote[];
  liveClassTimer?: LiveClassTimerState;
  initialSubjectFilter?: string | null;
  onConsumeInitialSubject?: () => void;
  onSaveNotes: (notes: SubjectNote[]) => void;
}

const BOOK_CATEGORIES: Array<{
  id: DigitalBookCategory;
  pl: string;
  en: string;
}> = [
  { id: 'textbook', pl: 'Podręcznik', en: 'Textbook' },
  { id: 'workbook', pl: 'Ćwiczenia', en: 'Workbook' },
  { id: 'scans', pl: 'Skany stron', en: 'Page Scans' },
  { id: 'handout', pl: 'Karty pracy', en: 'Worksheets' },
  { id: 'reader', pl: 'Lektura / Inne', en: 'Reading / Other' },
];

function categoryLabel(cat: DigitalBookCategory, lang: AppLanguage): string {
  const found = BOOK_CATEGORIES.find((c) => c.id === cat);
  if (!found) return cat;
  return lang === 'pl' ? found.pl : found.en;
}

function subjectTintClasses(subject: string): {
  bg: string;
  text: string;
} {
  const s = subject.toLowerCase();
  if (s.includes('mat')) {
    return {
      bg: 'bg-sky-50 dark:bg-sky-950/35',
      text: 'text-sky-800 dark:text-sky-300',
    };
  }
  if (s.includes('pol') || s.includes('hist')) {
    return {
      bg: 'bg-amber-50 dark:bg-amber-950/30',
      text: 'text-amber-900 dark:text-amber-300',
    };
  }
  if (s.includes('biol') || s.includes('geo')) {
    return {
      bg: 'bg-emerald-50 dark:bg-emerald-950/30',
      text: 'text-emerald-900 dark:text-emerald-300',
    };
  }
  if (s.includes('fiz') || s.includes('chem') || s.includes('inf')) {
    return {
      bg: 'bg-indigo-50 dark:bg-indigo-950/35',
      text: 'text-indigo-900 dark:text-indigo-300',
    };
  }
  if (s.includes('ang') || s.includes('niem') || s.includes('hiszp')) {
    return {
      bg: 'bg-rose-50 dark:bg-rose-950/30',
      text: 'text-rose-900 dark:text-rose-300',
    };
  }
  return {
    bg: 'bg-slate-100 dark:bg-zinc-800/70',
    text: 'text-slate-800 dark:text-zinc-200',
  };
}

export function StudyBooksTab({
  lang,
  todayYmd,
  subjects,
  timetable,
  exemptions,
  notes,
  liveClassTimer,
  initialSubjectFilter = null,
  onConsumeInitialSubject,
  onSaveNotes,
}: StudyBooksTabProps) {
  const [books, setBooks] = useState<DigitalBookRecord[]>([]);
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});
  const [stats, setStats] = useState<BookVaultStorageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [vaultError, setVaultError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DigitalBookCategory>('ALL');
  const [todayOnly, setTodayOnly] = useState(false);

  // Active full-screen reader
  const [readingBookId, setReadingBookId] = useState<string | null>(null);

  // Upload / Create Book Modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'pdf' | 'scan-pack'>('scan-pack');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [formTitle, setFormTitle] = useState('');
  const [formSubject, setFormSubject] = useState(subjects[0] || 'Matematyka');
  const [formCustomSubject, setFormCustomSubject] = useState('');
  const [formCategory, setFormCategory] = useState<DigitalBookCategory>('textbook');
  const [formAuthor, setFormAuthor] = useState('');
  const [formReplacesPaper, setFormReplacesPaper] = useState(true);
  const [savingBook, setSavingBook] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Edit metadata modal
  const [editingBook, setEditingBook] = useState<DigitalBookRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editCategory, setEditCategory] = useState<DigitalBookCategory>('textbook');
  const [editAuthor, setEditAuthor] = useState('');
  const [editReplacesPaper, setEditReplacesPaper] = useState(true);

  // Quick-append scans to existing scan-pack book
  const [appendTargetBookId, setAppendTargetBookId] = useState<string | null>(null);
  const [appendingBookId, setAppendingBookId] = useState<string | null>(null);
  const appendInputRef = useRef<HTMLInputElement | null>(null);
  const pdfQuickInputRef = useRef<HTMLInputElement | null>(null);
  const scanQuickInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);
  const coverCacheRef = useRef<Map<string, { blob: Blob; url: string }>>(new Map());

  // Two-step delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadLibrary = async () => {
    setLoading(true);
    setVaultError(null);
    try {
      const list = await listDigitalBooks();
      setBooks(list);
      const s = await getBookVaultStats(list);
      setStats(s);
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się otworzyć biblioteki offline.', 'Could not open offline library.'),
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cache cover object URLs by book id + Blob reference so page-turn saves never flicker or leak
  useEffect(() => {
    const cache = coverCacheRef.current;
    const activeIds = new Set(books.map((b) => b.id));
    for (const [id, entry] of cache.entries()) {
      if (!activeIds.has(id)) {
        URL.revokeObjectURL(entry.url);
        cache.delete(id);
      }
    }
    const nextUrls: Record<string, string> = {};
    books.forEach((b) => {
      if (!b.coverBlob) {
        const prev = cache.get(b.id);
        if (prev) {
          URL.revokeObjectURL(prev.url);
          cache.delete(b.id);
        }
        return;
      }
      const existing = cache.get(b.id);
      if (existing && existing.blob === b.coverBlob) {
        nextUrls[b.id] = existing.url;
      } else {
        if (existing) URL.revokeObjectURL(existing.url);
        const url = URL.createObjectURL(b.coverBlob);
        cache.set(b.id, { blob: b.coverBlob, url });
        nextUrls[b.id] = url;
      }
    });
    setCoverUrls(nextUrls);
  }, [books]);

  useEffect(() => {
    const cache = coverCacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  const todaySubjects = useMemo(() => {
    const sched = getDaySchedule(todayYmd, timetable, exemptions);
    const set = new Set<string>();
    sched.activeLessons.forEach((l) => {
      if (l.subject.trim()) set.add(l.subject.trim());
    });
    return Array.from(set);
  }, [todayYmd, timetable, exemptions]);

  const allSubjects = useMemo(() => {
    const set = new Set<string>(subjects);
    books.forEach((b) => b.subject.trim() && set.add(b.subject.trim()));
    if (liveClassTimer?.currentLesson?.subject?.trim()) {
      set.add(liveClassTimer.currentLesson.subject.trim());
    }
    if (set.size === 0) {
      [
        'Matematyka',
        'Język polski',
        'Język angielski',
        'Historia',
        'Biologia',
        'Fizyka',
        'Chemia',
        'Geografia',
      ].forEach((s) => set.add(s));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [subjects, books, liveClassTimer?.currentLesson?.subject]);

  useEffect(() => {
    if (initialSubjectFilter) {
      const matched = allSubjects.find((s) => subjectMatches(s, initialSubjectFilter));
      setSubjectFilter(matched || 'ALL');
      setTodayOnly(false);
      onConsumeInitialSubject?.();
    }
  }, [initialSubjectFilter, allSubjects, onConsumeInitialSubject]);

  const todayBooksCount = useMemo(() => {
    if (todaySubjects.length === 0) return 0;
    return books.filter((b) =>
      todaySubjects.some((ts) => subjectMatches(ts, b.subject)),
    ).length;
  }, [books, todaySubjects]);

  const paperlessCount = useMemo(
    () => books.filter((b) => b.replacesPaperBook).length,
    [books],
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((b) => {
      if (todayOnly && todaySubjects.length > 0) {
        if (!todaySubjects.some((ts) => subjectMatches(ts, b.subject))) {
          return false;
        }
      }
      if (subjectFilter !== 'ALL' && !subjectMatches(b.subject, subjectFilter)) {
        return false;
      }
      if (categoryFilter !== 'ALL' && b.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const matchesMeta =
          b.title.toLowerCase().includes(q) ||
          b.subject.toLowerCase().includes(q) ||
          b.authorOrPublisher.toLowerCase().includes(q) ||
          b.bookmarks.some((bm) => bm.label.toLowerCase().includes(q));
        if (!matchesMeta) return false;
      }
      return true;
    });
  }, [books, todayOnly, todaySubjects, subjectFilter, categoryFilter, searchQuery]);

  const activeReadingBook = useMemo(
    () => books.find((b) => b.id === readingBookId) ?? null,
    [books, readingBookId],
  );

  const openComposerWithFiles = (files: File[], preferredMode?: 'pdf' | 'scan-pack') => {
    const pdfFile = files.find(isSupportedPdfFile);
    const imageFiles = files.filter(isSupportedImageFile);

    const mode: 'pdf' | 'scan-pack' =
      preferredMode || (pdfFile ? 'pdf' : 'scan-pack');
    const selected = mode === 'pdf' ? (pdfFile ? [pdfFile] : []) : imageFiles;

    setComposerMode(mode);
    setStagedFiles(selected);
    const first = selected[0];
    setFormTitle(
      first
        ? first.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
        : '',
    );
    const desiredSubject =
      subjectFilter !== 'ALL'
        ? subjectFilter
        : liveClassTimer?.currentLesson?.subject || allSubjects[0] || 'Matematyka';
    if (allSubjects.includes(desiredSubject)) {
      setFormSubject(desiredSubject);
      setFormCustomSubject('');
    } else {
      setFormSubject('__custom__');
      setFormCustomSubject(desiredSubject);
    }
    setFormCategory(mode === 'pdf' ? 'textbook' : 'scans');
    setFormAuthor('');
    setFormReplacesPaper(true);
    setFormError(null);
    setComposerOpen(true);
  };

  const handleShelfDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleShelfDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  };

  const handleShelfDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;
    openComposerWithFiles(files);
  };

  const handleStageFilesChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    if (composerMode === 'pdf') {
      const pdf = files.find(isSupportedPdfFile);
      if (!pdf) {
        setFormError(tr(lang, 'Wybierz plik PDF.', 'Please select a PDF file.'));
        return;
      }
      setStagedFiles([pdf]);
      if (!formTitle.trim()) {
        setFormTitle(pdf.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
      }
    } else {
      const imgs = files.filter(isSupportedImageFile);
      if (imgs.length === 0) {
        setFormError(tr(lang, 'Wybierz pliki graficzne (JPG, PNG, WebP).', 'Select image files (JPG, PNG, WebP).'));
        return;
      }
      setStagedFiles((prev) => [...prev, ...imgs]);
      if (!formTitle.trim() && imgs[0]) {
        setFormTitle(imgs[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
      }
    }
    setFormError(null);
  };

  const handleCreateBook = async (e: FormEvent) => {
    e.preventDefault();
    if (stagedFiles.length === 0) {
      setFormError(
        composerMode === 'pdf'
          ? tr(lang, 'Dodaj plik PDF podręcznika.', 'Attach a PDF file first.')
          : tr(lang, 'Dodaj co najmniej jedno zdjęcie/skan strony.', 'Add at least one scan image.'),
      );
      return;
    }

    const resolvedSubject =
      formSubject === '__custom__'
        ? formCustomSubject.trim() || tr(lang, 'Inne', 'Other')
        : formSubject;

    setSavingBook(true);
    setFormError(null);
    try {
      let created: DigitalBookRecord;
      if (composerMode === 'pdf') {
        created = await createPdfBook({
          file: stagedFiles[0],
          title: formTitle,
          subject: resolvedSubject,
          category: formCategory,
          authorOrPublisher: formAuthor,
          replacesPaperBook: formReplacesPaper,
        });
      } else {
        created = await createScanPackBook({
          files: stagedFiles,
          title: formTitle,
          subject: resolvedSubject,
          category: formCategory,
          authorOrPublisher: formAuthor,
          replacesPaperBook: formReplacesPaper,
        });
      }

      const nextList = [created, ...books].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt);
      });
      setBooks(nextList);
      setStats(await getBookVaultStats(nextList));
      setComposerOpen(false);
      setStagedFiles([]);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się zapisać pozycji.', 'Could not save item.'),
      );
    } finally {
      setSavingBook(false);
    }
  };

  const handleBookUpdated = (updated: DigitalBookRecord) => {
    setBooks((prev) => {
      const next = prev.map((b) => (b.id === updated.id ? updated : b));
      void getBookVaultStats(next).then(setStats);
      return next;
    });
  };

  const handleTogglePin = async (book: DigitalBookRecord) => {
    try {
      const updated = await updateDigitalBook(book.id, { pinned: !book.pinned });
      setBooks((prev) =>
        prev
          .map((b) => (b.id === updated.id ? updated : b))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return (b.lastOpenedAt || b.updatedAt).localeCompare(a.lastOpenedAt || a.updatedAt);
          }),
      );
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się przypiąć książki.', 'Could not update pin.'),
      );
    }
  };

  const handleOpenEdit = (book: DigitalBookRecord) => {
    setEditingBook(book);
    setEditTitle(book.title);
    setEditSubject(book.subject);
    setEditCategory(book.category);
    setEditAuthor(book.authorOrPublisher);
    setEditReplacesPaper(book.replacesPaperBook);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingBook) return;
    try {
      const updated = await updateDigitalBook(editingBook.id, {
        title: editTitle.trim() || editingBook.title,
        subject: editSubject.trim() || editingBook.subject,
        category: editCategory,
        authorOrPublisher: editAuthor.trim(),
        replacesPaperBook: editReplacesPaper,
      });
      handleBookUpdated(updated);
      setEditingBook(null);
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się zapisać zmian.', 'Could not save book changes.'),
      );
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    try {
      await deleteDigitalBook(bookId);
      const next = books.filter((b) => b.id !== bookId);
      setBooks(next);
      setStats(await getBookVaultStats(next));
      setConfirmDeleteId(null);
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się usunąć pozycji.', 'Could not delete item.'),
      );
    }
  };

  const handleTriggerAppendScans = (bookId: string) => {
    setAppendTargetBookId(bookId);
    appendInputRef.current?.click();
  };

  const handleAppendScansSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(isSupportedImageFile);
    e.target.value = '';
    if (!appendTargetBookId || files.length === 0) return;
    const targetId = appendTargetBookId;
    setAppendTargetBookId(null);
    setAppendingBookId(targetId);
    setVaultError(null);
    try {
      const res = await appendPagesToScanBook(targetId, files);
      handleBookUpdated(res.book);
    } catch (err) {
      setVaultError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się dodać skanów.', 'Could not append scanned pages.'),
      );
    } finally {
      setAppendingBookId(null);
    }
  };

  return (
    <div
      className="space-y-5"
      onDragEnter={handleShelfDragEnter}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={handleShelfDragLeave}
      onDrop={handleShelfDrop}
    >
      {/* Hidden quick pickers */}
      <input
        ref={appendInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleAppendScansSelected}
        className="hidden"
      />
      <input
        ref={pdfQuickInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) openComposerWithFiles(files, 'pdf');
        }}
        className="hidden"
      />
      <input
        ref={scanQuickInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) openComposerWithFiles(files, 'scan-pack');
        }}
        className="hidden"
      />

      {/* Shelf Header + Storage Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Cyfrowa półka z podręcznikami', 'Digital Books & Scans')}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            <span className="font-mono tabular-nums">
              {books.length} {tr(lang, 'pozycji', 'items')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {formatBytes(stats?.totalBytes || 0)} {tr(lang, 'offline', 'offline')}
            </span>
            {paperlessCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  {tr(
                    lang,
                    `${paperlessCount} zastępuje papier`,
                    `${paperlessCount} replacing paper`,
                  )}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openComposerWithFiles([], 'scan-pack')}
            className="min-h-[40px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{tr(lang, 'Dodaj książkę lub skany', 'Add Book or Scans')}</span>
          </button>
        </div>
      </div>

      {/* Filter Bar: Today's Classes + Search + Subject + Category */}
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 flex flex-wrap items-center gap-2.5">
        {todaySubjects.length > 0 && (
          <button
            type="button"
            onClick={() => setTodayOnly((v) => !v)}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              todayOnly
                ? 'bg-sky-600 text-white'
                : 'border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-200 hover:border-sky-500'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>
              {tr(lang, 'Dzisiejsze lekcje', "Today's Classes")}{' '}
              <span className="font-mono tabular-nums opacity-85">({todayBooksCount})</span>
            </span>
          </button>
        )}

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={tr(lang, 'Szukaj tytułu, wydawnictwa, zakładki...', 'Search title, publisher, bookmark...')}
            className="w-full min-h-[40px] pl-8 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
          />
        </div>

        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          aria-label={tr(lang, 'Filtruj po przedmiocie', 'Filter by subject')}
          className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-medium text-slate-800 dark:text-zinc-200"
        >
          <option value="ALL">{tr(lang, 'Wszystkie przedmioty', 'All subjects')}</option>
          {allSubjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as 'ALL' | DigitalBookCategory)
          }
          aria-label={tr(lang, 'Filtruj po typie', 'Filter by category')}
          className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-medium text-slate-800 dark:text-zinc-200"
        >
          <option value="ALL">{tr(lang, 'Wszystkie typy', 'All types')}</option>
          {BOOK_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {lang === 'pl' ? c.pl : c.en}
            </option>
          ))}
        </select>
      </div>

      {/* Drag & Drop Visual Cue */}
      {dragActive && (
        <div className="rounded-xl border-2 border-dashed border-sky-500 bg-sky-50/70 dark:bg-sky-950/30 p-8 text-center">
          <Upload className="w-6 h-6 text-sky-600 dark:text-sky-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-sky-900 dark:text-sky-200">
            {tr(
              lang,
              'Upuść plik PDF lub zdjęcia stron, aby zapisać je offline na półce',
              'Drop a PDF file or scanned page images to save them offline',
            )}
          </p>
        </div>
      )}

      {vaultError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          {vaultError}
        </div>
      )}

      {/* Bookshelf Content */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 py-14 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin text-sky-600" />
          <span className="text-xs">{tr(lang, 'Wczytywanie półki...', 'Loading library...')}</span>
        </div>
      ) : books.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-8 sm:p-10 text-center space-y-4">
          <BookMarked className="w-9 h-9 text-sky-600 dark:text-sky-400 mx-auto" />
          <div className="max-w-lg mx-auto space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
              {tr(
                lang,
                'Zastąp ciężkie papierowe podręczniki cyfrową półką',
                'Replace heavy paper textbooks with an offline digital shelf',
              )}
            </h3>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Wrzuć pełne podręczniki PDF albo zdjęcia zeskanowanych stron i kart pracy. Wszystko zapisuje się lokalnie na laptopie lub tablecie (działa w szkole bez internetu), z trybem 2 stron obok siebie i notatkami obok tekstu.',
                'Store full PDF textbooks or multi-page scans of chapters and worksheets. Everything stays stored offline on your laptop or tablet with two-page spread view, scan contrast boost, bookmarks, and side-by-side notes.',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => pdfQuickInputRef.current?.click()}
              className="min-h-[42px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <FileText className="w-4 h-4" />
              <span>{tr(lang, 'Wgraj podręcznik PDF', 'Upload PDF Textbook')}</span>
            </button>
            <button
              type="button"
              onClick={() => scanQuickInputRef.current?.click()}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-100 inline-flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>{tr(lang, 'Dodaj skany stron (zdjęcia)', 'Add Scanned Pages (Photos)')}</span>
            </button>
          </div>
        </div>
      ) : filteredBooks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 py-12 px-6 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
            {tr(lang, 'Brak książek pasujących do filtrów', 'No books match your filters')}
          </p>
          <button
            type="button"
            onClick={() => {
              setTodayOnly(false);
              setSubjectFilter('ALL');
              setCategoryFilter('ALL');
              setSearchQuery('');
            }}
            className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
          >
            {tr(lang, 'Wyczyść filtry', 'Clear filters')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBooks.map((book) => {
            const coverUrl = coverUrls[book.id];
            const tint = subjectTintClasses(book.subject);
            const isTodayBook = todaySubjects.some((ts) =>
              subjectMatches(ts, book.subject),
            );
            return (
              <article
                key={book.id}
                className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden flex flex-col transition-colors hover:border-slate-300 dark:hover:border-zinc-700"
              >
                {/* Cover Preview (Clickable to open reader directly) */}
                <button
                  type="button"
                  onClick={() => setReadingBookId(book.id)}
                  className="relative w-full aspect-[16/10] text-left overflow-hidden border-b border-slate-100 dark:border-zinc-800 group focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  {coverUrl ? (
                    <>
                      <img
                        src={coverUrl}
                        alt={book.title}
                        className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between gap-2 text-white">
                        <span className="text-[11px] font-semibold truncate">
                          {book.subject}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums opacity-90 whitespace-nowrap">
                          {book.pageCount} {tr(lang, 'str.', 'p.')}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div
                      className={`w-full h-full p-4 pl-6 flex flex-col justify-between relative ${tint.bg}`}
                    >
                      {/* Subtle book spine groove */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 left-3 w-px bg-black/10 dark:bg-white/10"
                      />
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold opacity-80">
                        <span className={`truncate ${tint.text}`}>{book.subject}</span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-400">
                          {book.format === 'pdf' ? 'PDF' : tr(lang, 'SKANY', 'SCANS')}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-base font-bold leading-snug text-slate-900 dark:text-zinc-50 line-clamp-2">
                          {book.title}
                        </div>
                        {book.authorOrPublisher && (
                          <div className="text-[11px] text-slate-600 dark:text-zinc-400 truncate">
                            {book.authorOrPublisher}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </button>

                {/* Book Metadata & Actions */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50 line-clamp-1">
                        {book.title}
                      </h3>
                      {book.pinned && (
                        <Pin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      )}
                    </div>

                    {/* Unboxed Metadata */}
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
                      <span className="font-medium text-slate-700 dark:text-zinc-300">
                        {book.subject}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{categoryLabel(book.category, lang)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {book.format === 'scan-pack'
                          ? `${book.pageCount} ${tr(lang, 'str.', 'pp.')}`
                          : 'PDF'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatBytes(book.totalBytes)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                      {isTodayBook && (
                        <span className="text-sky-700 dark:text-sky-400 font-semibold">
                          {tr(lang, 'Na dzisiejsze lekcje', 'For today')}
                        </span>
                      )}
                      {isTodayBook && (book.replacesPaperBook || book.bookmarks.length > 0) && (
                        <span aria-hidden="true">·</span>
                      )}
                      {book.replacesPaperBook && (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {tr(lang, 'Zastępuje papier', 'Paperless')}
                        </span>
                      )}
                      {book.replacesPaperBook && book.bookmarks.length > 0 && (
                        <span aria-hidden="true">·</span>
                      )}
                      {book.bookmarks.length > 0 && (
                        <span className="font-mono tabular-nums">
                          {book.bookmarks.length}{' '}
                          {tr(lang, 'zakł.', 'bkmk')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Row */}
                  {confirmDeleteId === book.id ? (
                    <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
                        {tr(lang, 'Usunąć z urządzenia?', 'Remove from device?')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-600 dark:text-zinc-300"
                        >
                          {tr(lang, 'Anuluj', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteBook(book.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                        >
                          {tr(lang, 'Usuń', 'Delete')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setReadingBookId(book.id)}
                        className="min-h-[38px] px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>
                          {book.lastPage > 1
                            ? tr(lang, `Wznów (str. ${book.lastPage})`, `Resume (p. ${book.lastPage})`)
                            : tr(lang, 'Otwórz', 'Open')}
                        </span>
                      </button>

                      <div className="flex items-center gap-1">
                        {book.format === 'scan-pack' && (
                          <button
                            type="button"
                            disabled={appendingBookId === book.id}
                            onClick={() => handleTriggerAppendScans(book.id)}
                            title={tr(lang, 'Doskanuj kolejne strony', 'Add more scan pages')}
                            className="min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            {appendingBookId === book.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FilePlus2 className="w-3.5 h-3.5" />
                            )}
                            <span className="hidden xl:inline">{tr(lang, '+ Strony', '+ Pages')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(book)}
                          aria-label={tr(lang, 'Przypnij książkę', 'Pin book')}
                          className={`min-h-[38px] min-w-[36px] rounded-lg inline-flex items-center justify-center transition-colors ${
                            book.pinned
                              ? 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40'
                              : 'text-slate-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(book)}
                          aria-label={tr(lang, 'Edytuj dane książki', 'Edit book details')}
                          className="min-h-[38px] min-w-[36px] rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(book.id)}
                          aria-label={tr(lang, 'Usuń książkę', 'Delete book')}
                          className="min-h-[38px] min-w-[36px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add Book / Scans Modal */}
      {composerOpen && (
        <div
          data-no-swipe="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Dodaj podręcznik lub skany', 'Add book or scans')}
        >
          <form
            onSubmit={(e) => void handleCreateBook(e)}
            className="w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, 'Dodaj na cyfrową półkę', 'Add to Digital Shelf')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Zapisane lokalnie na urządzeniu — działa w szkole bez Wi-Fi',
                    'Saved locally on this device — works offline in school',
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={savingBook}
                onClick={() => setComposerOpen(false)}
                aria-label={tr(lang, 'Zamknij', 'Close')}
                className="min-h-[40px] min-w-[40px] rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Format segmented control */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setComposerMode('scan-pack');
                    setStagedFiles([]);
                    setFormCategory('scans');
                  }}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    composerMode === 'scan-pack'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  <Images className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Skany stron (zdjęcia)', 'Page Scans (Images)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComposerMode('pdf');
                    setStagedFiles([]);
                    setFormCategory('textbook');
                  }}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    composerMode === 'pdf'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Plik PDF', 'PDF Textbook')}</span>
                </button>
              </div>

              {/* File picker dropzone */}
              <label className="block rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-950/60 hover:border-sky-500 p-4 text-center cursor-pointer transition-colors">
                <input
                  type="file"
                  accept={composerMode === 'pdf' ? 'application/pdf,.pdf' : 'image/*'}
                  multiple={composerMode === 'scan-pack'}
                  onChange={handleStageFilesChange}
                  className="hidden"
                />
                <Upload className="w-5 h-5 text-sky-600 dark:text-sky-400 mx-auto mb-1.5" />
                <div className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                  {composerMode === 'pdf'
                    ? tr(lang, 'Wybierz plik PDF (np. podręcznik lub ćwiczenia)', 'Select a PDF file (textbook or workbook)')
                    : tr(lang, 'Wybierz lub zrób zdjęcia stron (możesz zaznaczyć wiele naraz)', 'Select or capture scanned pages (multi-select supported)')}
                </div>
                {stagedFiles.length > 0 && (
                  <div className="mt-2 text-[11px] font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    {composerMode === 'pdf'
                      ? `${stagedFiles[0].name} · ${formatBytes(stagedFiles[0].size)}`
                      : tr(
                          lang,
                          `Wybrano ${stagedFiles.length} stron (${formatBytes(stagedFiles.reduce((s, f) => s + f.size, 0))})`,
                          `${stagedFiles.length} pages selected (${formatBytes(stagedFiles.reduce((s, f) => s + f.size, 0))})`,
                        )}
                  </div>
                )}
              </label>

              {/* Title */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Tytuł książki lub rozdziału', 'Book or chapter title')}
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={tr(lang, 'np. MATeMAtyka 2 · Dział 4', 'e.g. Calculus Ch. 4')}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              {/* Subject + Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Przedmiot', 'Subject')}
                  </label>
                  <select
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    {allSubjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="__custom__">
                      {tr(lang, '+ Inny przedmiot...', '+ Custom subject...')}
                    </option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Rodzaj materiału', 'Material type')}
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as DigitalBookCategory)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    {BOOK_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'pl' ? c.pl : c.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formSubject === '__custom__' && (
                <input
                  type="text"
                  required
                  value={formCustomSubject}
                  onChange={(e) => setFormCustomSubject(e.target.value)}
                  placeholder={tr(lang, 'Wpisz nazwę przedmiotu...', 'Enter subject name...')}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
                />
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Wydawnictwo / Autor (opcjonalnie)', 'Publisher / Author (optional)')}
                </label>
                <input
                  type="text"
                  value={formAuthor}
                  onChange={(e) => setFormAuthor(e.target.value)}
                  placeholder={tr(lang, 'np. Nowa Era, WSiP, Pazdro', 'e.g. Oxford, Pearson')}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formReplacesPaper}
                  onChange={(e) => setFormReplacesPaper(e.target.checked)}
                  className="w-4 h-4 rounded accent-sky-600"
                />
                <span>
                  {tr(
                    lang,
                    'Zastępuje papierowy podręcznik w plecaku (tryb laptop / tablet)',
                    'Replaces paper textbook in my bag (laptop / tablet mode)',
                  )}
                </span>
              </label>

              {formError && (
                <p className="text-xs text-rose-700 dark:text-rose-400">{formError}</p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingBook}
                onClick={() => setComposerOpen(false)}
                className="min-h-[40px] px-4 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingBook || stagedFiles.length === 0}
                className="min-h-[40px] px-4 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {savingBook ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {savingBook
                    ? tr(lang, 'Zapisywanie offline...', 'Saving offline...')
                    : tr(lang, 'Zapisz na półce', 'Save to Shelf')}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editingBook && (
        <div
          data-no-swipe="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Edytuj dane książki', 'Edit book details')}
        >
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Edytuj pozycję', 'Edit Book Details')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBook(null)}
                aria-label={tr(lang, 'Zamknij', 'Close')}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Tytuł', 'Title')}
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Przedmiot', 'Subject')}
                  </label>
                  <input
                    type="text"
                    required
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Rodzaj', 'Category')}
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as DigitalBookCategory)}
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100"
                  >
                    {BOOK_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'pl' ? c.pl : c.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Wydawnictwo / Autor', 'Publisher / Author')}
                </label>
                <input
                  type="text"
                  value={editAuthor}
                  onChange={(e) => setEditAuthor(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editReplacesPaper}
                  onChange={(e) => setEditReplacesPaper(e.target.checked)}
                  className="w-4 h-4 rounded accent-sky-600"
                />
                <span>
                  {tr(lang, 'Zastępuje papierowy podręcznik', 'Replaces paper textbook')}
                </span>
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBook(null)}
                className="min-h-[38px] px-3.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-400"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
              >
                {tr(lang, 'Zapisz zmiany', 'Save Changes')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen Digital Book & Scan Reader */}
      {activeReadingBook && (
        <BookReaderOverlay
          lang={lang}
          book={activeReadingBook}
          todayYmd={todayYmd}
          notes={notes}
          liveClassTimer={liveClassTimer}
          onSaveNotes={onSaveNotes}
          onBookUpdated={handleBookUpdated}
          onClose={() => setReadingBookId(null)}
        />
      )}
    </div>
  );
}
