import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  BookmarkPlus,
  BookOpen,
  Check,
  Clock,
  Columns2,
  Contrast,
  Download,
  FilePlus2,
  LayoutGrid,
  Loader2,
  Moon,
  PenLine,
  Plus,
  RotateCw,
  Square,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AppLanguage, SubjectNote } from '../types';
import {
  appendPagesToScanBook,
  deleteScanPage,
  formatBytes,
  getBookPages,
  getBookPdfBlob,
  isSupportedImageFile,
  reorderScanPages,
  updateDigitalBook,
  updateScanPage,
  type BookBookmark,
  type DigitalBookRecord,
  type StoredScanPage,
} from '../utils/bookVault';
import {
  formatClassTimerClock,
  type LiveClassTimerState,
} from '../utils/classTimerEngine';
import { tr } from '../utils/i18n';

type ScanFilterMode = 'original' | 'scan' | 'night';

interface BookReaderOverlayProps {
  lang: AppLanguage;
  book: DigitalBookRecord;
  todayYmd: string;
  notes: SubjectNote[];
  liveClassTimer?: LiveClassTimerState;
  onSaveNotes: (notes: SubjectNote[]) => void;
  onBookUpdated: (updated: DigitalBookRecord) => void;
  onClose: () => void;
}

export function BookReaderOverlay({
  lang,
  book,
  todayYmd,
  notes,
  liveClassTimer,
  onSaveNotes,
  onBookUpdated,
  onClose,
}: BookReaderOverlayProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Scan-pack state
  const [pages, setPages] = useState<StoredScanPage[]>([]);
  const [pageUrls, setPageUrls] = useState<Record<string, string>>({});
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, book.lastPage || 1));
  const [spreadMode, setSpreadMode] = useState<boolean>(false);
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [scanFilter, setScanFilter] = useState<ScanFilterMode>('original');
  const [filmstripOpen, setFilmstripOpen] = useState<boolean>(false);
  const [addingPages, setAddingPages] = useState<boolean>(false);
  const [editingLabelPageId, setEditingLabelPageId] = useState<string | null>(null);
  const [editingLabelValue, setEditingLabelValue] = useState<string>('');
  const addPagesInputRef = useRef<HTMLInputElement | null>(null);
  const createdUrlsRef = useRef<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  // PDF state
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string>(book.fileName || `${book.title}.pdf`);
  const [pdfPageInput, setPdfPageInput] = useState<string>(String(Math.max(1, book.lastPage || 1)));
  const [pdfTargetPage, setPdfTargetPage] = useState<number>(Math.max(1, book.lastPage || 1));
  const [pdfNavSeq, setPdfNavSeq] = useState<number>(0);

  // Bookmarks state
  const [bookmarksOpen, setBookmarksOpen] = useState<boolean>(false);
  const [bookmarks, setBookmarks] = useState<BookBookmark[]>(book.bookmarks || []);
  const [newBookmarkLabel, setNewBookmarkLabel] = useState<string>('');

  // Side-by-side Split Notes state (laptop/tablet digital desk)
  const [splitNotesOpen, setSplitNotesOpen] = useState<boolean>(false);
  const subjectNotes = useMemo(
    () =>
      notes
        .filter(
          (n) =>
            n.subject.trim().toLowerCase() === book.subject.trim().toLowerCase(),
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes, book.subject],
  );
  const [activeNoteId, setActiveNoteId] = useState<string>(
    () => subjectNotes[0]?.id ?? '__new__',
  );
  const activeNoteIdRef = useRef<string>(activeNoteId);
  activeNoteIdRef.current = activeNoteId;
  const [noteTitle, setNoteTitle] = useState<string>(
    () => subjectNotes[0]?.title ?? `${book.subject} — ${book.title}`,
  );
  const [noteContent, setNoteContent] = useState<string>(
    () => subjectNotes[0]?.content ?? '',
  );
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);
  const noteDirtyRef = useRef<boolean>(false);

  const registerObjectUrl = (blob: Blob): string => {
    const url = URL.createObjectURL(blob);
    createdUrlsRef.current.add(url);
    return url;
  };

  const revokeAllObjectUrls = () => {
    createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    createdUrlsRef.current.clear();
  };

  // Reset reader state when switching to a different book
  useEffect(() => {
    const initialPage = Math.max(1, book.lastPage || 1);
    setCurrentPage(initialPage);
    setPdfPageInput(String(initialPage));
    setPdfTargetPage(initialPage);
    setPdfNavSeq(0);
    setBookmarks(book.bookmarks || []);
    setActionError(null);
    const firstNote = subjectNotes[0];
    const nextNoteId = firstNote?.id ?? '__new__';
    setActiveNoteId(nextNoteId);
    activeNoteIdRef.current = nextNoteId;
    setNoteTitle(firstNote?.title ?? `${book.subject} — ${book.title}`);
    setNoteContent(firstNote?.content ?? '');
    setNoteSavedAt(null);
    noteDirtyRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  // Sync note editor when switching selected note
  const handleSelectSplitNote = (id: string) => {
    if (noteDirtyRef.current && (noteContent.trim() || activeNoteIdRef.current !== '__new__')) {
      persistSplitNote(noteTitle, noteContent);
    }
    setActiveNoteId(id);
    activeNoteIdRef.current = id;
    if (id === '__new__') {
      setNoteTitle(`${book.subject} — ${book.title}`);
      setNoteContent('');
    } else {
      const found = notes.find((n) => n.id === id);
      if (found) {
        setNoteTitle(found.title);
        setNoteContent(found.content);
      }
    }
    noteDirtyRef.current = false;
    setNoteSavedAt(null);
  };

  // Load book binary assets from IndexedDB
  useEffect(() => {
    let cancelled = false;
    revokeAllObjectUrls();
    setPdfUrl(null);
    setPageUrls({});
    setPages([]);

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        // Record lastOpenedAt right away
        const touched = await updateDigitalBook(book.id, {
          lastOpenedAt: new Date().toISOString(),
        });
        if (!cancelled) onBookUpdated(touched);

        if (book.format === 'pdf') {
          const pdfRec = await getBookPdfBlob(book.id);
          if (cancelled) return;
          if (!pdfRec) {
            setLoadError(
              tr(
                lang,
                'Nie znaleziono pliku PDF w pamięci lokalnej.',
                'PDF file not found in local storage.',
              ),
            );
          } else {
            const url = registerObjectUrl(pdfRec.blob);
            setPdfUrl(url);
            setPdfFileName(pdfRec.fileName || `${book.title}.pdf`);
          }
        } else {
          const loadedPages = await getBookPages(book.id);
          if (cancelled) return;
          const urlMap: Record<string, string> = {};
          loadedPages.forEach((p) => {
            urlMap[p.id] = registerObjectUrl(p.blob);
          });
          setPages(loadedPages);
          setPageUrls(urlMap);
          setCurrentPage((prev) =>
            Math.max(1, Math.min(prev, Math.max(1, loadedPages.length))),
          );
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : tr(lang, 'Nie udało się otworzyć książki.', 'Failed to open book.'),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      revokeAllObjectUrls();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, book.format]);

  // Persist lastPage whenever currentPage changes
  useEffect(() => {
    if (loading) return;
    if (currentPage === book.lastPage) return;
    const timer = window.setTimeout(() => {
      void updateDigitalBook(book.id, { lastPage: currentPage })
        .then((updated) => onBookUpdated(updated))
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, book.id, loading]);

  const handleCloseReader = () => {
    if (noteDirtyRef.current && (noteContent.trim() || activeNoteIdRef.current !== '__new__')) {
      persistSplitNote(noteTitle, noteContent);
    }
    if (!loading && currentPage !== book.lastPage) {
      void updateDigitalBook(book.id, { lastPage: currentPage })
        .then((updated) => onBookUpdated(updated))
        .catch(() => {});
    }
    onClose();
  };

  // Keyboard shortcuts (ArrowLeft / ArrowRight / Escape / +/-)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        e.stopPropagation();
        handleCloseReader();
        return;
      }
      if (isTyping || book.format !== 'scan-pack' || pages.length === 0) return;

      const step = spreadMode ? 2 : 1;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        setCurrentPage((p) => Math.min(pages.length, p + step));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setCurrentPage((p) => Math.max(1, p - step));
      } else if (e.key === '+' || e.key === '=') {
        setZoomPct((z) => Math.min(300, z + 25));
      } else if (e.key === '-') {
        setZoomPct((z) => Math.max(50, z - 25));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.format, pages.length, spreadMode, noteTitle, noteContent]);

  const visiblePages = useMemo(() => {
    if (book.format !== 'scan-pack' || pages.length === 0) return [];
    const idx = Math.max(0, Math.min(pages.length - 1, currentPage - 1));
    if (spreadMode && idx + 1 < pages.length) {
      return [pages[idx], pages[idx + 1]];
    }
    return [pages[idx]];
  }, [book.format, pages, currentPage, spreadMode]);

  const activeScanPage = visiblePages[0] ?? null;

  const scanFilterStyle = useMemo(() => {
    if (scanFilter === 'scan') {
      return 'grayscale(0.9) contrast(1.32) brightness(1.06)';
    }
    if (scanFilter === 'night') {
      return 'invert(0.92) hue-rotate(180deg) contrast(1.05)';
    }
    return 'none';
  }, [scanFilter]);

  const handleCycleScanFilter = () => {
    setScanFilter((prev) =>
      prev === 'original' ? 'scan' : prev === 'scan' ? 'night' : 'original',
    );
  };

  const handleRotateCurrentPage = async () => {
    if (!activeScanPage) return;
    const nextRot = ((activeScanPage.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    try {
      const updated = await updateScanPage(activeScanPage.id, { rotation: nextRot });
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch {
      // Ignore transient IDB errors
    }
  };

  const handleAppendScanPages = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const imageFiles = Array.from(fileList).filter(isSupportedImageFile);
    e.target.value = '';
    if (imageFiles.length === 0) return;

    setAddingPages(true);
    setActionError(null);
    try {
      const prevCount = pages.length;
      const result = await appendPagesToScanBook(book.id, imageFiles);
      const nextUrlMap: Record<string, string> = { ...pageUrls };
      result.pages.forEach((p) => {
        if (!nextUrlMap[p.id]) {
          nextUrlMap[p.id] = registerObjectUrl(p.blob);
        }
      });
      setPageUrls(nextUrlMap);
      setPages(result.pages);
      onBookUpdated(result.book);
      setCurrentPage(Math.min(result.pages.length, prevCount + 1));
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się dodać skanów.', 'Could not append scans.'),
      );
    } finally {
      setAddingPages(false);
    }
  };

  const handleMovePage = async (pageIndex: number, direction: -1 | 1) => {
    const targetIdx = pageIndex + direction;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    const nextOrder = [...pages];
    const [moved] = nextOrder.splice(pageIndex, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setActionError(null);
    try {
      const result = await reorderScanPages(
        book.id,
        nextOrder.map((p) => p.id),
      );
      setPages(result.pages);
      if (result.book) onBookUpdated(result.book);
      setCurrentPage(targetIdx + 1);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się zmienić kolejności stron.', 'Could not reorder pages.'),
      );
    }
  };

  const handleDeletePage = async (pageId: string) => {
    setActionError(null);
    try {
      const result = await deleteScanPage(book.id, pageId);
      const oldUrl = pageUrls[pageId];
      if (oldUrl) {
        URL.revokeObjectURL(oldUrl);
        createdUrlsRef.current.delete(oldUrl);
      }
      setPageUrls((prev) => {
        const next = { ...prev };
        delete next[pageId];
        return next;
      });
      setPages(result.pages);
      onBookUpdated(result.book);
      setCurrentPage((prev) => Math.max(1, Math.min(prev, Math.max(1, result.pages.length))));
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się usunąć strony.', 'Could not delete page.'),
      );
    }
  };

  const handleSavePageLabel = async (pageId: string) => {
    const clean = editingLabelValue.trim();
    setEditingLabelPageId(null);
    if (!clean) return;
    try {
      const updated = await updateScanPage(pageId, { label: clean });
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch {
      // Ignore transient IDB errors
    }
  };

  const handleAddBookmark = async (e: FormEvent) => {
    e.preventDefault();
    const label =
      newBookmarkLabel.trim() ||
      (activeScanPage?.label
        ? `${tr(lang, 'Strona', 'Page')} ${currentPage} (${activeScanPage.label})`
        : `${tr(lang, 'Strona', 'Page')} ${currentPage}`);
    const entry: BookBookmark = {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      page: currentPage,
      label,
      createdAt: new Date().toISOString(),
    };
    const next = [...bookmarks, entry].sort((a, b) => a.page - b.page);
    setBookmarks(next);
    setNewBookmarkLabel('');
    try {
      const updated = await updateDigitalBook(book.id, { bookmarks: next });
      onBookUpdated(updated);
    } catch {
      // Ignore transient IDB errors
    }
  };

  const handleDeleteBookmark = async (bmId: string) => {
    const next = bookmarks.filter((b) => b.id !== bmId);
    setBookmarks(next);
    try {
      const updated = await updateDigitalBook(book.id, { bookmarks: next });
      onBookUpdated(updated);
    } catch {
      // Ignore transient IDB errors
    }
  };

  const handleJumpToPage = (pageNum: number) => {
    const safe = Math.max(1, pageNum);
    if (book.format === 'scan-pack') {
      setCurrentPage(Math.min(Math.max(1, pages.length), safe));
    } else {
      setCurrentPage(safe);
      setPdfPageInput(String(safe));
      setPdfTargetPage(safe);
      setPdfNavSeq((s) => s + 1);
    }
  };

  const persistSplitNote = (nextTitle = noteTitle, nextContent = noteContent) => {
    const cleanTitle = nextTitle.trim() || `${book.subject} — ${book.title}`;
    const nowIso = new Date().toISOString();
    let targetId = activeNoteIdRef.current;
    if (targetId === '__new__') {
      targetId = `note-book-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      activeNoteIdRef.current = targetId;
      setActiveNoteId(targetId);
    }
    const existing = notes.find((n) => n.id === targetId);
    const record: SubjectNote = existing
      ? {
          ...existing,
          title: cleanTitle,
          content: nextContent,
          updatedAt: nowIso,
        }
      : {
          id: targetId,
          subject: book.subject,
          title: cleanTitle,
          content: nextContent,
          updatedAt: nowIso,
          noteKind: 'lesson',
          lessonDate: todayYmd,
        };
    const updatedNotes = existing
      ? notes.map((n) => (n.id === targetId ? record : n))
      : [record, ...notes];
    onSaveNotes(updatedNotes);
    noteDirtyRef.current = false;
    const dt = new Date();
    setNoteSavedAt(
      `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
    );
  };

  const appendToSplitNote = (snippet: string) => {
    const prefix = noteContent.trim().length > 0 ? `${noteContent.trimEnd()}\n` : '';
    const next = `${prefix}${snippet}`;
    setNoteContent(next);
    noteDirtyRef.current = true;
    persistSplitNote(noteTitle, next);
  };

  const toggleFilmstrip = () => {
    setFilmstripOpen((prev) => {
      const next = !prev;
      if (next && window.innerWidth < 768) {
        setBookmarksOpen(false);
        setSplitNotesOpen(false);
      }
      return next;
    });
  };

  const toggleBookmarks = () => {
    setBookmarksOpen((prev) => {
      const next = !prev;
      if (next && window.innerWidth < 768) {
        setFilmstripOpen(false);
        setSplitNotesOpen(false);
      }
      return next;
    });
  };

  const toggleSplitNotes = () => {
    setSplitNotesOpen((prev) => {
      const next = !prev;
      if (next && window.innerWidth < 768) {
        setFilmstripOpen(false);
        setBookmarksOpen(false);
      }
      return next;
    });
  };

  const pageStep = spreadMode ? 2 : 1;

  return (
    <div
      data-no-swipe="true"
      className="fixed inset-0 z-[55] flex flex-col bg-slate-100 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
      role="dialog"
      aria-modal="true"
      aria-label={book.title}
    >
      {/* Hidden file picker for appending more scanned pages */}
      <input
        ref={addPagesInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleAppendScanPages}
        className="hidden"
      />

      {/* Top Reader Bar */}
      <header className="min-h-[56px] px-3 sm:px-4 py-2 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Close + Title + Unboxed Metadata */}
        <div className="flex items-center gap-2.5 min-w-0 max-w-full sm:max-w-[40%]">
          <button
            type="button"
            onClick={handleCloseReader}
            aria-label={tr(lang, 'Zamknij czytnik', 'Close reader')}
            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50 truncate">
              {book.title}
            </h2>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400 truncate">
              <span className="font-medium text-sky-700 dark:text-sky-400 truncate">
                {book.subject}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {book.format === 'scan-pack'
                  ? `${tr(lang, 'str.', 'p.')} ${currentPage}/${Math.max(1, pages.length)}`
                  : `${tr(lang, 'PDF · str.', 'PDF · p.')} ${currentPage}`}
              </span>
              {liveClassTimer && liveClassTimer.mode !== 'idle' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums font-semibold whitespace-nowrap ${
                      liveClassTimer.mode === 'break'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : liveClassTimer.urgency === 'final'
                          ? 'text-rose-700 dark:text-rose-400'
                          : liveClassTimer.urgency === 'soon'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {formatClassTimerClock(liveClassTimer.remainingSeconds)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Reader Tools */}
        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {book.format === 'scan-pack' && (
            <>
              {/* Zoom group */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                  aria-label={tr(lang, 'Pomniejsz', 'Zoom out')}
                  className="min-h-[34px] min-w-[34px] rounded-md hover:bg-white dark:hover:bg-zinc-800 inline-flex items-center justify-center text-slate-600 dark:text-zinc-300"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPct(100)}
                  title={tr(lang, 'Resetuj powiększenie', 'Reset zoom')}
                  className="min-h-[34px] px-2 font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  {zoomPct}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.min(300, z + 25))}
                  aria-label={tr(lang, 'Powiększ', 'Zoom in')}
                  className="min-h-[34px] min-w-[34px] rounded-md hover:bg-white dark:hover:bg-zinc-800 inline-flex items-center justify-center text-slate-600 dark:text-zinc-300"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Single / Spread Toggle (tablet/laptop) */}
              <button
                type="button"
                onClick={() => setSpreadMode((v) => !v)}
                title={
                  spreadMode
                    ? tr(lang, 'Widok 1 strony', 'Single page view')
                    : tr(lang, 'Rozkładówka 2 strony', 'Two-page spread')
                }
                className={`hidden md:inline-flex min-h-[38px] px-2.5 rounded-lg border text-xs font-medium items-center gap-1.5 whitespace-nowrap transition-colors ${
                  spreadMode
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                {spreadMode ? <Columns2 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                <span>{spreadMode ? tr(lang, '2 strony', '2-Page') : tr(lang, '1 strona', '1-Page')}</span>
              </button>

              {/* Rotate 90 deg */}
              <button
                type="button"
                onClick={() => void handleRotateCurrentPage()}
                title={tr(lang, 'Obróć stronę o 90°', 'Rotate page 90°')}
                className="min-h-[38px] min-w-[38px] px-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 inline-flex items-center justify-center"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              {/* Readability Filter */}
              <button
                type="button"
                onClick={handleCycleScanFilter}
                title={tr(lang, 'Zmień filtr czytelności', 'Switch readability filter')}
                className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  scanFilter !== 'original'
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                {scanFilter === 'night' ? (
                  <Moon className="w-3.5 h-3.5" />
                ) : scanFilter === 'scan' ? (
                  <Contrast className="w-3.5 h-3.5" />
                ) : (
                  <Sun className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {scanFilter === 'night'
                    ? tr(lang, 'Nocny', 'Night')
                    : scanFilter === 'scan'
                      ? tr(lang, 'Kontrast', 'Crisp Scan')
                      : tr(lang, 'Oryginał', 'Original')}
                </span>
              </button>

              {/* Pages Filmstrip Toggle */}
              <button
                type="button"
                onClick={toggleFilmstrip}
                className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  filmstripOpen
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Strony', 'Pages')}</span>
              </button>
            </>
          )}

          {book.format === 'pdf' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Number.parseInt(pdfPageInput, 10);
                  if (Number.isFinite(parsed) && parsed >= 1) {
                    handleJumpToPage(parsed);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-2 min-h-[38px]"
              >
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Str.', 'P.')}
                </span>
                <input
                  type="number"
                  min={1}
                  value={pdfPageInput}
                  onChange={(e) => setPdfPageInput(e.target.value)}
                  className="w-12 bg-transparent font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-zinc-100 focus:outline-none"
                />
                <button
                  type="submit"
                  className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  {tr(lang, 'Idź', 'Go')}
                </button>
              </form>

              {pdfUrl && (
                <a
                  href={pdfUrl}
                  download={pdfFileName}
                  className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tr(lang, 'Pobierz', 'Download')}</span>
                </a>
              )}
            </>
          )}

          {/* Bookmarks Toggle */}
          <button
            type="button"
            onClick={toggleBookmarks}
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              bookmarksOpen
                ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{tr(lang, 'Zakładki', 'Bookmarks')}</span>
            {bookmarks.length > 0 && (
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                {bookmarks.length}
              </span>
            )}
          </button>

          {/* Side-by-Side Split Notes Toggle */}
          <button
            type="button"
            onClick={toggleSplitNotes}
            className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              splitNotesOpen
                ? 'bg-sky-600 text-white hover:bg-sky-700'
                : 'border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:border-sky-500'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>{tr(lang, 'Notatki obok', 'Split Notes')}</span>
          </button>
        </div>
      </header>

      {actionError && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-semibold hover:underline"
          >
            {tr(lang, 'Zamknij', 'Dismiss')}
          </button>
        </div>
      )}

      {/* Main Workspace: Optional Left Rail + Reader Canvas + Optional Right Split Notes */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left Rail: Filmstrip / Page Manager (Scan Packs) */}
        {book.format === 'scan-pack' && filmstripOpen && (
          <aside className="absolute inset-y-0 left-0 z-20 md:static w-64 max-w-[85vw] shrink-0 bg-white dark:bg-zinc-900 border-r border-slate-200 dark:border-zinc-800 shadow-xl md:shadow-none flex flex-col overflow-hidden">
            <div className="px-3 py-2.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                {tr(lang, 'Strony skanów', 'Scanned Pages')} ({pages.length})
              </span>
              <button
                type="button"
                disabled={addingPages}
                onClick={() => addPagesInputRef.current?.click()}
                className="min-h-[32px] px-2 rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                {addingPages ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <FilePlus2 className="w-3 h-3" />
                )}
                <span>{tr(lang, 'Dodaj', 'Add')}</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {pages.map((page, idx) => {
                const pageNum = idx + 1;
                const isActive =
                  pageNum === currentPage ||
                  (spreadMode && pageNum === currentPage + 1);
                return (
                  <div
                    key={page.id}
                    className={`rounded-lg border p-2 transition-colors ${
                      isActive
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30'
                        : 'border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className="w-full text-left flex items-center gap-2.5"
                    >
                      <div className="w-12 h-16 rounded-md overflow-hidden bg-slate-200 dark:bg-zinc-800 shrink-0 flex items-center justify-center">
                        {pageUrls[page.id] && (
                          <img
                            src={pageUrls[page.id]}
                            alt={page.label}
                            className="w-full h-full object-cover"
                            style={{ transform: `rotate(${page.rotation}deg)` }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {page.label}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                          {tr(lang, 'str.', 'p.')} {pageNum} · {formatBytes(page.sizeBytes)}
                        </div>
                      </div>
                    </button>

                    {editingLabelPageId === page.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSavePageLabel(page.id);
                        }}
                        className="mt-2 flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingLabelValue}
                          onChange={(e) => setEditingLabelValue(e.target.value)}
                          autoFocus
                          className="flex-1 min-w-0 px-2 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                        />
                        <button
                          type="submit"
                          className="p-1 text-emerald-600 dark:text-emerald-400"
                          aria-label={tr(lang, 'Zapisz nazwę', 'Save label')}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="mt-2 pt-1.5 border-t border-slate-200/70 dark:border-zinc-800 flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLabelPageId(page.id);
                            setEditingLabelValue(page.label);
                          }}
                          className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                        >
                          {tr(lang, 'Nazwij', 'Rename')}
                        </button>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleMovePage(idx, -1)}
                            aria-label={tr(lang, 'W górę', 'Move up')}
                            className="p-1 rounded text-slate-500 hover:bg-slate-200/60 dark:hover:bg-zinc-800 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pages.length - 1}
                            onClick={() => void handleMovePage(idx, 1)}
                            aria-label={tr(lang, 'W dół', 'Move down')}
                            className="p-1 rounded text-slate-500 hover:bg-slate-200/60 dark:hover:bg-zinc-800 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={pages.length <= 1}
                            onClick={() => void handleDeletePage(page.id)}
                            aria-label={tr(lang, 'Usuń stronę', 'Delete page')}
                            className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Left/Overlay Rail: Bookmarks Panel */}
        {bookmarksOpen && (
          <aside className="absolute inset-y-0 left-0 z-20 md:static w-64 max-w-[85vw] shrink-0 bg-white dark:bg-zinc-900 border-r border-slate-200 dark:border-zinc-800 shadow-xl md:shadow-none flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-zinc-100">
                {tr(lang, 'Zakładki i rozdziały', 'Bookmarks & Chapters')}
              </span>
              <button
                type="button"
                onClick={() => setBookmarksOpen(false)}
                aria-label={tr(lang, 'Zamknij zakładki', 'Close bookmarks')}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleAddBookmark(e)}
              className="p-3 border-b border-slate-200 dark:border-zinc-800 space-y-2"
            >
              <input
                type="text"
                value={newBookmarkLabel}
                onChange={(e) => setNewBookmarkLabel(e.target.value)}
                placeholder={tr(
                  lang,
                  `Nazwa dla str. ${currentPage} (np. Dział 3)...`,
                  `Label for p. ${currentPage} (e.g. Ch. 3)...`,
                )}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                className="w-full min-h-[36px] px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>
                  {tr(lang, `Dodaj zakładkę (str. ${currentPage})`, `Bookmark p. ${currentPage}`)}
                </span>
              </button>
            </form>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {bookmarks.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Zapisz ważne rozdziały i strony zadań, aby wracać do nich jednym kliknięciem.',
                    'Save key chapters and exercise pages to jump right back.',
                  )}
                </p>
              ) : (
                bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800/80 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPage(bm.page)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {bm.label}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'strona', 'page')} {bm.page}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBookmark(bm.id)}
                      aria-label={tr(lang, 'Usuń zakładkę', 'Delete bookmark')}
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* Center: Primary Document Canvas */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
              <span className="text-xs font-medium">
                {tr(lang, 'Wczytywanie z pamięci offline...', 'Loading from offline vault...')}
              </span>
            </div>
          ) : loadError ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                {loadError}
              </p>
            </div>
          ) : book.format === 'pdf' ? (
            <div className="flex-1 min-h-0 flex flex-col">
              {pdfUrl ? (
                <object
                  key={`${book.id}-${pdfNavSeq}`}
                  data={`${pdfUrl}#page=${pdfTargetPage}`}
                  type="application/pdf"
                  aria-label={book.title}
                  className="flex-1 w-full h-full bg-white"
                >
                  <iframe
                    src={`${pdfUrl}#page=${pdfTargetPage}`}
                    title={book.title}
                    className="w-full h-full border-0 bg-white"
                  />
                </object>
              ) : null}
              <div className="px-4 py-2 bg-white dark:bg-zinc-900 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                <span>
                  {tr(
                    lang,
                    'Zapisane offline na tym urządzeniu · użyj paska powyżej, aby skoczyć do strony lub dodać zakładkę',
                    'Stored offline on this device · use the bar above to jump pages or save bookmarks',
                  )}
                </span>
                {pdfUrl && (
                  <a
                    href={pdfUrl}
                    download={pdfFileName}
                    className="font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                  >
                    {tr(lang, 'Nie widać podglądu? Pobierz plik PDF', 'Preview blocked? Download PDF')}
                  </a>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Scrollable / Zoomable Scan Page Canvas */}
              <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-start justify-center">
                {visiblePages.length === 0 ? (
                  <div className="my-auto text-center space-y-3">
                    <p className="text-sm text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'Brak zeskanowanych stron.', 'No scanned pages yet.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => addPagesInputRef.current?.click()}
                      className="min-h-[40px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>{tr(lang, 'Dodaj skany stron', 'Add page scans')}</span>
                    </button>
                  </div>
                ) : (
                  <div
                    className={`flex items-start justify-center gap-4 ${
                      visiblePages.length === 2 ? 'flex-row' : 'flex-col'
                    }`}
                  >
                    {visiblePages.map((page) => {
                      const url = pageUrls[page.id];
                      const isRotatedSideways = page.rotation === 90 || page.rotation === 270;
                      const natW = Math.max(1, page.width || 1200);
                      const natH = Math.max(1, page.height || 1600);
                      const baseWidth = visiblePages.length === 2 ? 540 : 840;
                      const targetDisplayW = Math.round((baseWidth * zoomPct) / 100);
                      // Compute exact pre-rotation image dimensions so rotated bounding box never clips
                      const imgW = isRotatedSideways
                        ? Math.round((targetDisplayW * natW) / natH)
                        : targetDisplayW;
                      const imgH = Math.round((imgW * natH) / natW);
                      const boxW = isRotatedSideways ? imgH : imgW;
                      const boxH = isRotatedSideways ? imgW : imgH;
                      return (
                        <figure
                          key={page.id}
                          className="flex flex-col items-center shrink-0 max-w-full"
                        >
                          <div
                            className="relative rounded-lg overflow-hidden bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-md"
                            style={
                              isRotatedSideways
                                ? { width: `${boxW}px`, height: `${boxH}px` }
                                : { width: `${boxW}px`, maxWidth: zoomPct <= 100 ? '100%' : 'none' }
                            }
                          >
                            {url && (
                              <img
                                src={url}
                                alt={page.label}
                                style={
                                  isRotatedSideways
                                    ? {
                                        position: 'absolute',
                                        top: '50%',
                                        left: '50%',
                                        width: `${imgW}px`,
                                        height: `${imgH}px`,
                                        maxWidth: 'none',
                                        filter: scanFilterStyle,
                                        transform: `translate(-50%, -50%) rotate(${page.rotation}deg)`,
                                      }
                                    : {
                                        width: '100%',
                                        height: 'auto',
                                        filter: scanFilterStyle,
                                        transform: page.rotation
                                          ? `rotate(${page.rotation}deg)`
                                          : undefined,
                                      }
                                }
                                className="block select-none"
                              />
                            )}
                          </div>
                          <figcaption className="mt-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {page.label} · {tr(lang, 'str.', 'p.')} {page.order + 1}
                          </figcaption>
                        </figure>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Bottom Page Navigation Bar */}
              <div className="px-4 py-2.5 bg-white dark:bg-zinc-900 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - pageStep))}
                  className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{tr(lang, 'Poprzednia', 'Previous')}</span>
                </button>

                <div className="flex items-center gap-3 flex-1 max-w-md justify-center">
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                    {spreadMode && currentPage < pages.length
                      ? `${currentPage}–${currentPage + 1} / ${pages.length}`
                      : `${currentPage} / ${Math.max(1, pages.length)}`}
                  </span>
                  {pages.length > 1 && (
                    <input
                      type="range"
                      min={1}
                      max={pages.length}
                      value={currentPage}
                      onChange={(e) => setCurrentPage(Number(e.target.value))}
                      aria-label={tr(lang, 'Przejdź do strony', 'Scrub pages')}
                      className="flex-1 accent-sky-600 cursor-pointer"
                    />
                  )}
                  <button
                    type="button"
                    disabled={addingPages}
                    onClick={() => addPagesInputRef.current?.click()}
                    title={tr(lang, 'Doskanuj / dodaj kolejne strony', 'Add more scanned pages')}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    {addingPages ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden md:inline">{tr(lang, 'Dodaj strony', 'Add Pages')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={currentPage + pageStep - 1 >= pages.length}
                  onClick={() =>
                    setCurrentPage((p) => Math.min(Math.max(1, pages.length), p + pageStep))
                  }
                  className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span className="hidden sm:inline">{tr(lang, 'Następna', 'Next')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right Rail: Split-Screen Live Notes Beside Textbook */}
        {splitNotesOpen && (
          <aside className="w-full sm:w-[340px] lg:w-[400px] shrink-0 bg-white dark:bg-zinc-900 border-l border-slate-200 dark:border-zinc-800 flex flex-col overflow-hidden absolute inset-y-0 right-0 sm:static z-20 shadow-2xl sm:shadow-none">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, 'Notatki obok podręcznika', 'Split-Screen Notes')}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                  {book.subject}
                  {noteSavedAt ? ` · ${tr(lang, 'Zapisano', 'Saved')} ${noteSavedAt}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (noteDirtyRef.current && (noteContent.trim() || activeNoteIdRef.current !== '__new__')) {
                    persistSplitNote();
                  }
                  setSplitNotesOpen(false);
                }}
                aria-label={tr(lang, 'Zamknij panel notatek', 'Close notes panel')}
                className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 border-b border-slate-100 dark:border-zinc-800 space-y-2.5">
              <select
                value={activeNoteId}
                onChange={(e) => handleSelectSplitNote(e.target.value)}
                aria-label={tr(lang, 'Wybierz notatkę', 'Select note')}
                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-medium text-slate-900 dark:text-zinc-100"
              >
                <option value="__new__">
                  + {tr(lang, 'Nowa notatka do tego przedmiotu', 'New note for this subject')}
                </option>
                {subjectNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={noteTitle}
                onChange={(e) => {
                  setNoteTitle(e.target.value);
                  noteDirtyRef.current = true;
                }}
                onBlur={() => {
                  if (noteDirtyRef.current && (noteContent.trim() || activeNoteIdRef.current !== '__new__')) {
                    persistSplitNote();
                  }
                }}
                placeholder={tr(lang, 'Tytuł notatki...', 'Note title...')}
                className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-sky-500"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    appendToSplitNote(
                      `[${book.title}, ${tr(lang, 'str.', 'p.')} ${currentPage}] `,
                    )
                  }
                  className="min-h-[32px] px-2.5 rounded-md border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/40 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:border-sky-500 whitespace-nowrap"
                >
                  + {tr(lang, `str. ${currentPage}`, `p. ${currentPage}`)}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    appendToSplitNote(
                      tr(lang, 'Pojęcie: definicja', 'Term: definition'),
                    )
                  }
                  className="min-h-[32px] px-2.5 rounded-md border border-slate-200 dark:border-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  + {tr(lang, 'Pojęcie: def.', 'Term: def.')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    appendToSplitNote(
                      tr(lang, '- [ ] Zadanie do zrobienia', '- [ ] Exercise to solve'),
                    )
                  }
                  className="min-h-[32px] px-2.5 rounded-md border border-slate-200 dark:border-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  + {tr(lang, 'Zadanie', 'Task')}
                </button>
              </div>
            </div>

            <textarea
              value={noteContent}
              onChange={(e) => {
                setNoteContent(e.target.value);
                noteDirtyRef.current = true;
              }}
              onBlur={() => {
                if (noteDirtyRef.current && (noteContent.trim() || activeNoteIdRef.current !== '__new__')) {
                  persistSplitNote();
                }
              }}
              placeholder={tr(
                lang,
                'Pisz notatki, rozwiązania zadań i pojęcia patrząc na stronę obok...',
                'Write notes, solutions, and terms while reading the page beside you...',
              )}
              className="flex-1 w-full p-4 text-sm leading-relaxed bg-transparent text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 resize-none focus:outline-none"
            />

            <div className="px-4 py-3 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-zinc-950/60">
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                {noteContent.trim().split(/\s+/).filter(Boolean).length}{' '}
                {tr(lang, 'słów', 'words')}
              </span>
              <button
                type="button"
                onClick={() => persistSplitNote()}
                className="min-h-[38px] px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Zapisz notatkę', 'Save Note')}</span>
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
