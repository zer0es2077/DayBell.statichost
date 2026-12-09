import { useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BookOpen,
  Check,
  ClipboardPaste,
  Copy,
  ImagePlus,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  ExamSyllabusTopic,
  FlashcardDeck,
  FlashcardItem,
  SchoolTest,
  SubjectNote,
} from '../types';
import { tr } from '../utils/i18n';
import {
  buildSuperSelfAiPrompt,
  mergeCardsIntoDeck,
  normalizeMatchKey,
  parseBulkStudyText,
  parseSuperSelfAiResponse,
  type SelfAiDifficulty,
  type SelfAiPoolSize,
} from '../utils/speedrunEngines';

export type PackCreatorInitialTab = 'self-ai' | 'gemini' | 'bulk';

interface SpeedrunPackCreatorModalProps {
  lang: AppLanguage;
  todayYmd: string;
  isOpen: boolean;
  initialTab?: PackCreatorInitialTab;
  initialDeckId?: string | null;
  subjects: string[];
  decks: FlashcardDeck[];
  tests: SchoolTest[];
  notes: SubjectNote[];
  syllabi: ExamSyllabusTopic[];
  ownerAiToken?: string | null;
  onSaveDecks: (decks: FlashcardDeck[]) => void;
  onSelectDeck?: (deckId: string) => void;
  onClose: () => void;
}

export function SpeedrunPackCreatorModal({
  lang,
  todayYmd,
  isOpen,
  initialTab = 'self-ai',
  initialDeckId = null,
  subjects,
  decks,
  tests,
  notes,
  syllabi,
  ownerAiToken,
  onSaveDecks,
  onSelectDeck,
  onClose,
}: SpeedrunPackCreatorModalProps) {
  const [tab, setTab] = useState<PackCreatorInitialTab>(initialTab);
  const [targetMode, setTargetMode] = useState<'new' | 'append'>(
    initialDeckId && decks.some((d) => d.id === initialDeckId) ? 'append' : 'new',
  );
  const [appendDeckId, setAppendDeckId] = useState<string>(
    initialDeckId || decks[0]?.id || '',
  );

  // Shared context fields
  const [subject, setSubject] = useState<string>(subjects[0] || 'Matematyka');
  const [topic, setTopic] = useState<string>('');
  const [linkedTestId, setLinkedTestId] = useState<string>('');
  const [notesInput, setNotesInput] = useState<string>('');

  // Self-AI controls
  const [poolSize, setPoolSize] = useState<SelfAiPoolSize>(35);
  const [difficulty, setDifficulty] = useState<SelfAiDifficulty>('standard');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [selfAiRaw, setSelfAiRaw] = useState('');

  // Built-in Gemini controls
  const [geminiCount, setGeminiCount] = useState<15 | 25 | 40>(25);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [geminiPreview, setGeminiPreview] = useState<{
    title: string;
    subject: string;
    cards: FlashcardItem[];
  } | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string | null>(null);

  // Bulk paste controls
  const [bulkRaw, setBulkRaw] = useState('');
  const [swapSides, setSwapSides] = useState(false);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const appendDeck = useMemo(
    () => decks.find((d) => d.id === appendDeckId) ?? null,
    [decks, appendDeckId],
  );

  const effectiveSubject = targetMode === 'append' && appendDeck ? appendDeck.subject : subject;
  const effectiveTopic =
    topic.trim() ||
    (targetMode === 'append' && appendDeck ? appendDeck.title : '') ||
    tests.find((t) => t.id === linkedTestId)?.title ||
    effectiveSubject;

  const existingFrontsForStacking = useMemo(() => {
    if (targetMode !== 'append' || !appendDeck) return [];
    return appendDeck.cards.map((c) => c.front);
  }, [targetMode, appendDeck]);

  const handlePickExam = (testId: string) => {
    setLinkedTestId(testId);
    const t = tests.find((x) => x.id === testId);
    if (!t) return;
    setSubject(t.subject);
    setTopic(t.title);

    // Pull exam notes + syllabus + matching lesson notes automatically
    const parts: string[] = [];
    if (t.description?.trim()) parts.push(t.description.trim());
    (t.sharedNotes ?? []).forEach((n) => {
      if (n.text.trim()) parts.push(n.text.trim());
    });
    const matchedSyllabi = syllabi
      .filter((s) => s.linkedTestId === t.id)
      .map((s) => `- ${s.title}`);
    if (matchedSyllabi.length > 0) {
      parts.push(`${tr(lang, 'Zagadnienia:', 'Syllabus:')}\n${matchedSyllabi.join('\n')}`);
    }
    const subjNorm = normalizeMatchKey(t.subject);
    const matchedNotes = notes
      .filter((n) => n.linkedTestId === t.id || normalizeMatchKey(n.subject) === subjNorm)
      .slice(0, 4);
    matchedNotes.forEach((n) => {
      if (n.content.trim()) {
        parts.push(`[${n.title}]\n${n.content.trim().slice(0, 1800)}`);
      }
    });
    if (parts.length > 0) {
      setNotesInput(parts.join('\n\n').slice(0, 8000));
    }
  };

  const handlePullSubjectNotes = () => {
    const subjNorm = normalizeMatchKey(effectiveSubject);
    const matched = notes
      .filter((n) => normalizeMatchKey(n.subject) === subjNorm)
      .sort((a, b) => (b.lessonDate || b.updatedAt).localeCompare(a.lessonDate || a.updatedAt))
      .slice(0, 5);
    if (matched.length === 0) {
      setErrorMessage(
        tr(
          lang,
          `Brak zapisanych notatek dla przedmiotu „${effectiveSubject}”.`,
          `No saved notes found for "${effectiveSubject}".`,
        ),
      );
      return;
    }
    setErrorMessage(null);
    const combined = matched
      .map((n) => `## ${n.title}${n.lessonDate ? ` (${n.lessonDate})` : ''}\n${n.content.trim()}`)
      .join('\n\n')
      .slice(0, 8000);
    setNotesInput(combined);
  };

  const selfAiParsed = useMemo(() => {
    if (!selfAiRaw.trim()) return null;
    return parseSuperSelfAiResponse(selfAiRaw, todayYmd, effectiveSubject, effectiveTopic);
  }, [selfAiRaw, todayYmd, effectiveSubject, effectiveTopic]);

  const bulkParsed = useMemo(() => {
    if (!bulkRaw.trim()) return [];
    return parseBulkStudyText(bulkRaw, { swapSides, todayYmd });
  }, [bulkRaw, swapSides, todayYmd]);

  const handleCopySuperPrompt = async () => {
    const prompt = buildSuperSelfAiPrompt({
      subject: effectiveSubject,
      topic: effectiveTopic,
      notesText: notesInput,
      poolSize,
      difficulty,
      lang,
      existingFronts: existingFrontsForStacking,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2400);
    } catch {
      setErrorMessage(
        tr(lang, 'Nie udało się skopiować do schowka.', 'Could not copy prompt to clipboard.'),
      );
    }
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setGeminiError(tr(lang, 'Obsługiwane formaty: PNG, JPG, WebP.', 'Only PNG, JPG, WebP supported.'));
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setGeminiError(tr(lang, 'Maksymalny rozmiar zdjęcia to 4,5 MB.', 'Maximum image size is 4.5 MB.'));
      return;
    }
    setGeminiError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPhotoPreviewUrl(dataUrl);
      setPhotoMime(file.type);
      setPhotoBase64(dataUrl.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.readAsDataURL(file);
  };

  const handleRunGeminiGenerator = async () => {
    if (!ownerAiToken) {
      setGeminiError(
        tr(
          lang,
          'Wbudowane AI wymaga odblokowania PIN-em w Ustawieniach — albo użyj darmowej zakładki „Własne AI (20–75+)” obok!',
          'Built-in AI requires Owner PIN unlock in Settings — or use the zero-cost Self-AI Mega-Pool tab right next to this!',
        ),
      );
      return;
    }
    if (!effectiveTopic.trim() && !notesInput.trim() && !photoBase64) {
      setGeminiError(
        tr(
          lang,
          'Wpisz temat, wklej notatki albo dodaj zdjęcie kartki/podręcznika.',
          'Enter a topic, paste notes, or attach a worksheet photo.',
        ),
      );
      return;
    }
    setGeminiLoading(true);
    setGeminiError(null);
    setGeminiPreview(null);
    try {
      const resp = await fetch('/api/ai/generate-quiz-pack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerAiToken}`,
        },
        body: JSON.stringify({
          subject: effectiveSubject,
          topic: effectiveTopic,
          notesText: notesInput,
          count: geminiCount,
          difficulty,
          lang,
          today: todayYmd,
          existingFronts: existingFrontsForStacking,
          imageBase64: photoBase64 || undefined,
          imageMimeType: photoMime || undefined,
        }),
      });
      const data = (await resp.json()) as {
        pack?: { title: string; subject: string; cards: FlashcardItem[] };
        error?: string;
      };
      if (!resp.ok || !data.pack || data.pack.cards.length === 0) {
        setGeminiError(
          data.error ||
            tr(lang, 'Nie udało się wygenerować pakietu pytań.', 'Failed to generate quiz pack.'),
        );
        return;
      }
      setGeminiPreview(data.pack);
    } catch {
      setGeminiError(
        tr(lang, 'Błąd połączenia z serwerem AI.', 'Could not reach the AI server.'),
      );
    } finally {
      setGeminiLoading(false);
    }
  };

  const commitCards = (cards: FlashcardItem[], deckTitle: string, deckSubject: string) => {
    if (cards.length === 0) return;
    const nowIso = new Date().toISOString();

    if (targetMode === 'append' && appendDeck) {
      const { mergedCards, addedCount, updatedCount } = mergeCardsIntoDeck(appendDeck.cards, cards);
      const nextDecks = decks.map((d) =>
        d.id === appendDeck.id ? { ...d, cards: mergedCards, updatedAt: nowIso } : d,
      );
      onSaveDecks(nextDecks);
      onSelectDeck?.(appendDeck.id);
      setStatusMessage(
        tr(
          lang,
          `Dodano ${addedCount} nowych pytań${updatedCount > 0 ? ` i wzbogacono ${updatedCount}` : ''} do „${appendDeck.title}” (razem: ${mergedCards.length}).`,
          `Added ${addedCount} new items${updatedCount > 0 ? ` and enriched ${updatedCount}` : ''} in "${appendDeck.title}" (total: ${mergedCards.length}).`,
        ),
      );
      setTimeout(() => onClose(), 650);
      return;
    }

    const created: FlashcardDeck = {
      id: `deck-${Date.now()}`,
      title: deckTitle.trim() || effectiveTopic || effectiveSubject,
      subject: deckSubject.trim() || effectiveSubject || 'Szkoła',
      linkedTestId: linkedTestId || undefined,
      cards,
      updatedAt: nowIso,
    };
    onSaveDecks([created, ...decks]);
    onSelectDeck?.(created.id);
    setStatusMessage(
      tr(
        lang,
        `Utworzono zestaw „${created.title}” (${cards.length} pytań).`,
        `Created "${created.title}" (${cards.length} items).`,
      ),
    );
    setTimeout(() => onClose(), 550);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Kreator pakietu do szybkiej nauki', 'Speedrun Pack Creator')}
    >
      <div className="w-full max-w-3xl max-h-[92vh] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate">
              {tr(lang, 'Generuj lub importuj pakiet Speedrun', 'Generate or Import Speedrun Pack')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Własne AI (20–75+ bogatych pytań), wbudowany generator AI albo wklejenie listy z Quizleta',
                'Self-AI Mega-Pool (20–75+ rich questions), built-in AI generator, or instant Quizlet/Bulk paste',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Input Switcher */}
        <div className="px-5 pt-3.5 pb-2 border-b border-slate-100 dark:border-zinc-800/80 shrink-0">
          <div
            role="tablist"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800"
          >
            {(
              [
                { id: 'self-ai', label: tr(lang, 'Własne AI (20–75+)', 'Self-AI (20–75+)'), icon: Sparkles },
                { id: 'gemini', label: tr(lang, 'Generator AI + Foto', 'AI + Photo'), icon: Layers },
                { id: 'bulk', label: tr(lang, 'Quizlet / Lista', 'Quizlet / Paste'), icon: ClipboardPaste },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setTab(item.id);
                    setErrorMessage(null);
                  }}
                  className={`min-h-[40px] px-2.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {/* Destination: New Deck vs Stack into Existing Deck */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-5 space-y-1">
              <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                {tr(lang, 'Gdzie zapisać pytania?', 'Destination')}
              </span>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setTargetMode('new')}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                    targetMode === 'new'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {tr(lang, 'Nowy zestaw', 'New Deck')}
                </button>
                <button
                  type="button"
                  disabled={decks.length === 0}
                  onClick={() => setTargetMode('append')}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 ${
                    targetMode === 'append'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {tr(lang, 'Dopisz do puli', 'Stack into Deck')}
                </button>
              </div>
            </div>

            {targetMode === 'append' && decks.length > 0 ? (
              <div className="sm:col-span-7 space-y-1">
                <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                  {tr(lang, 'Docelowy zestaw (automatyczna deduplikacja)', 'Target Deck (auto-deduplicated)')}
                </label>
                <select
                  value={appendDeckId}
                  onChange={(e) => setAppendDeckId(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.subject} — {d.title} ({d.cards.length})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div className="sm:col-span-3 space-y-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Przedmiot', 'Subject')}
                  </label>
                  <input
                    type="text"
                    list="speedrun-creator-subjects"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={tr(lang, 'np. Biologia', 'e.g. Biology')}
                    className="w-full min-h-[40px] px-3 text-xs font-medium rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
                  />
                  <datalist id="speedrun-creator-subjects">
                    {subjects.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Temat / Nazwa zestawu', 'Topic / Deck Title')}
                  </label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={tr(lang, 'np. Genetyka klasyczna', 'e.g. Genetics & Mitosis')}
                    className="w-full min-h-[40px] px-3 text-xs font-medium rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
                  />
                </div>
              </>
            )}
          </div>

          {/* Optional Exam Scope Auto-Fill (for Self-AI & Gemini) */}
          {tab !== 'bulk' && (
            <div className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-zinc-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <select
                    value={linkedTestId}
                    onChange={(e) => handlePickExam(e.target.value)}
                    className="flex-1 min-h-[38px] px-3 text-xs rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-800 dark:text-zinc-200"
                  >
                    <option value="">
                      {tr(lang, 'Opcjonalnie: wczytaj zakres ze sprawdzianu…', 'Optional: auto-fill from an upcoming exam…')}
                    </option>
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.date} · {t.subject} — {t.title}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handlePullSubjectNotes}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Wczytaj notatki', 'Load Subject Notes')}</span>
                </button>
              </div>

              <textarea
                rows={4}
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
                placeholder={tr(
                  lang,
                  'Wklej notatki z lekcji, rozdział podręcznika lub zagadnienia do sprawdzianu (opcjonalnie — bez notatek AI użyje podstawy programowej)…',
                  'Paste lesson notes, textbook excerpt, or exam syllabus (optional — AI uses curriculum knowledge if empty)…',
                )}
                className="w-full p-3 text-xs leading-relaxed rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500"
              />
            </div>
          )}

          {/* TAB 1: SELF-AI MEGA-POOL (20 / 35 / 50 / 75+) */}
          {tab === 'self-ai' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Wielkość puli pytań w 1 partii', 'Questions per batch')}
                  </span>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    {([20, 35, 50, 75] as SelfAiPoolSize[]).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPoolSize(n)}
                        className={`min-h-[36px] rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                          poolSize === n
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Poziom i pułapki', 'Depth & Trap Level')}
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    {(
                      [
                        ['basics', tr(lang, 'Podstawy', 'Core')],
                        ['standard', tr(lang, 'Sprawdzian', 'Exam')],
                        ['boss', tr(lang, 'Pułapki', 'Boss')],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDifficulty(id)}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                          difficulty === id
                            ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    {tr(
                      lang,
                      `Krok 1: Skopiuj Mega-Prompt na ${poolSize} pytań do ChatGPT / Gemini / Claude`,
                      `Step 1: Copy ${poolSize}-question Mega-Prompt to ChatGPT / Gemini / Claude`,
                    )}
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400">
                    {tr(
                      lang,
                      'Generuje fiszki + 3 wiarygodne zmyłki + luki {{...}} + Prawda/Fałsz + podpowiedzi + wyjaśnienia.',
                      'Generates cards + 3 smart distractors + {{cloze}} + True/False traps + hints + explanations.',
                    )}
                    {existingFrontsForStacking.length > 0 && (
                      <span>
                        {' '}
                        ·{' '}
                        {tr(
                          lang,
                          `Pomija ${existingFrontsForStacking.length} istniejących pytań`,
                          `Avoids ${existingFrontsForStacking.length} existing prompts`,
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySuperPrompt()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedPrompt
                      ? tr(lang, 'Skopiowano!', 'Copied!')
                      : tr(lang, `Kopiuj prompt (${poolSize})`, `Copy Prompt (${poolSize})`)}
                  </span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Krok 2: Wklej odpowiedź JSON z AI (obsługuje też ucięty JSON z długich odpowiedzi)',
                    'Step 2: Paste AI JSON response (auto-salvages even if long output got cut off)',
                  )}
                </label>
                <textarea
                  rows={5}
                  value={selfAiRaw}
                  onChange={(e) => {
                    setSelfAiRaw(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder='{"title":"...","subject":"...","cards":[{"f":"...","b":"...","d":[...],"c":"... {{...}}","tf":"...","tft":true,"h":"...","ex":"..."}]}'
                  className="w-full p-3 font-mono text-xs rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600"
                />
              </div>

              {selfAiParsed && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" />
                      <span className="font-mono tabular-nums">
                        {tr(
                          lang,
                          `Rozpoznano ${selfAiParsed.cards.length} pytań (${selfAiParsed.richCount} z bogatymi trybami)`,
                          `Parsed ${selfAiParsed.cards.length} items (${selfAiParsed.richCount} rich multi-mode)`,
                        )}
                      </span>
                    </div>
                    {selfAiParsed.wasSalvaged && (
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        {tr(lang, 'Uratowano ucięty JSON', 'Salvaged truncated JSON')}
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-emerald-200/60 dark:divide-emerald-900/40 text-xs">
                    {selfAiParsed.cards.slice(0, 3).map((c) => (
                      <div key={c.id} className="py-1.5 flex items-baseline justify-between gap-3">
                        <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                          {c.front}
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 truncate max-w-[45%]">
                          {c.back}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: BUILT-IN GEMINI GENERATOR (NOTES + WORKSHEET PHOTO) */}
          {tab === 'gemini' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Liczba pytań', 'Question Count')}
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    {([15, 25, 40] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setGeminiCount(n)}
                        className={`min-h-[36px] rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                          geminiCount === n
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-700 dark:text-zinc-300'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Poziom', 'Difficulty')}
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    {(
                      [
                        ['basics', tr(lang, 'Podstawy', 'Core')],
                        ['standard', tr(lang, 'Sprawdzian', 'Exam')],
                        ['boss', tr(lang, 'Pułapki', 'Boss')],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDifficulty(id)}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                          difficulty === id
                            ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                            : 'text-slate-600 dark:text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Optional Worksheet / Textbook Photo Upload */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <div className="flex items-center gap-3 min-w-0">
                  {photoPreviewUrl ? (
                    <img
                      src={photoPreviewUrl}
                      alt={tr(lang, 'Zdjęcie notatki lub podręcznika', 'Worksheet or textbook photo')}
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-zinc-800 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-200/70 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                      <ImagePlus className="w-4 h-4 text-slate-500 dark:text-zinc-400" />
                    </div>
                  )}
                  <div className="min-w-0 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">
                      {tr(lang, 'Opcjonalnie: zdjęcie strony podręcznika lub karty pracy', 'Optional: textbook page or worksheet photo')}
                    </div>
                    <div className="text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'AI odczyta pojęcia, wzory i daty prosto ze zdjęcia', 'AI extracts definitions, formulas, and dates straight from the photo')}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 transition-colors">
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{photoPreviewUrl ? tr(lang, 'Zmień', 'Replace') : tr(lang, 'Dodaj zdjęcie', 'Add Photo')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                  {photoPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreviewUrl(null);
                        setPhotoBase64(null);
                        setPhotoMime(null);
                      }}
                      aria-label={tr(lang, 'Usuń zdjęcie', 'Remove photo')}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {!ownerAiToken && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
                  <span>
                    {tr(
                      lang,
                      'Wbudowane AI jest zablokowane (wymaga PIN-u w Ustawieniach). Możesz od razu użyć darmowego „Własne AI (20–75+)”!',
                      'Built-in AI is locked (requires Owner PIN in Settings). Switch to the free Self-AI Mega-Pool tab anytime!',
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('self-ai')}
                    className="px-3 min-h-[34px] rounded-lg bg-amber-600 text-white font-semibold whitespace-nowrap shrink-0"
                  >
                    {tr(lang, 'Użyj Własnego AI', 'Use Self-AI')}
                  </button>
                </div>
              )}

              {geminiError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{geminiError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={geminiLoading}
                onClick={() => void handleRunGeminiGenerator()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
              >
                {geminiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{tr(lang, `Generuję ${geminiCount} bogatych pytań…`, `Generating ${geminiCount} rich items…`)}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{tr(lang, `Wygeneruj ${geminiCount} pytań Speedrun`, `Generate ${geminiCount} Speedrun Items`)}</span>
                  </>
                )}
              </button>

              {geminiPreview && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-2">
                  <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span className="font-mono tabular-nums">
                      {tr(
                        lang,
                        `Gotowe: ${geminiPreview.cards.length} pytań z podpowiedziami, lukami i Prawda/Fałsz`,
                        `Ready: ${geminiPreview.cards.length} items with hints, cloze & True/False`,
                      )}
                    </span>
                  </div>
                  <div className="divide-y divide-emerald-200/60 dark:divide-emerald-900/40 text-xs">
                    {geminiPreview.cards.slice(0, 4).map((c) => (
                      <div key={c.id} className="py-1.5 flex items-baseline justify-between gap-3">
                        <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">
                          {c.front}
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 truncate max-w-[45%]">
                          {c.back}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: BULK / QUIZLET / TSV / MARKDOWN PASTE */}
          {tab === 'bulk' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Wklej prosto z Quizleta (Tab), CSV (;), albo listy „Pojęcie - Definicja” / „Pojęcie: Definicja”.',
                    'Paste directly from Quizlet (Tab), CSV (;), or "Term - Definition" / "Term: Definition" lines.',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setSwapSides((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[34px] rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                    swapSides
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                      : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Zamień przód/tył', 'Swap Sides')}</span>
                </button>
              </div>

              <textarea
                rows={7}
                value={bulkRaw}
                onChange={(e) => setBulkRaw(e.target.value)}
                placeholder={tr(
                  lang,
                  'Mitochondrium - centrum energetyczne komórki\n1410 : Bitwa pod Grunwaldem\nphotosynthesis\tfotosynteza',
                  'Mitochondria - powerhouse of the cell\n1969 : First moon landing\nphotosynthesis\tconverting light to chemical energy',
                )}
                className="w-full p-3 font-mono text-xs leading-relaxed rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
              />

              {bulkParsed.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200 font-mono tabular-nums">
                    {tr(
                      lang,
                      `Podgląd: ${bulkParsed.length} rozpoznanych par`,
                      `Preview: ${bulkParsed.length} parsed pairs`,
                    )}
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-zinc-800 text-xs">
                    {bulkParsed.slice(0, 5).map((c) => (
                      <div key={c.id} className="py-1.5 flex items-baseline justify-between gap-3">
                        <span className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                          {c.front}
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 truncate max-w-[48%]">
                          {c.back}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/60 dark:bg-zinc-950/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 min-h-[42px] text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 rounded-xl"
          >
            {tr(lang, 'Anuluj', 'Cancel')}
          </button>

          {tab === 'self-ai' && (
            <button
              type="button"
              disabled={!selfAiParsed}
              onClick={() =>
                selfAiParsed &&
                commitCards(selfAiParsed.cards, selfAiParsed.title, selfAiParsed.subject)
              }
              className="px-5 min-h-[42px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl transition-colors whitespace-nowrap"
            >
              {selfAiParsed
                ? targetMode === 'append'
                  ? tr(lang, `Dopisz ${selfAiParsed.cards.length} pytań`, `Stack ${selfAiParsed.cards.length} Items`)
                  : tr(lang, `Zapisz zestaw (${selfAiParsed.cards.length})`, `Save Deck (${selfAiParsed.cards.length})`)
                : tr(lang, 'Wklej odpowiedź AI powyżej', 'Paste AI JSON above')}
            </button>
          )}

          {tab === 'gemini' && (
            <button
              type="button"
              disabled={!geminiPreview}
              onClick={() =>
                geminiPreview &&
                commitCards(geminiPreview.cards, geminiPreview.title, geminiPreview.subject)
              }
              className="px-5 min-h-[42px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl transition-colors whitespace-nowrap"
            >
              {geminiPreview
                ? targetMode === 'append'
                  ? tr(lang, `Dopisz ${geminiPreview.cards.length} pytań`, `Stack ${geminiPreview.cards.length} Items`)
                  : tr(lang, `Zapisz zestaw (${geminiPreview.cards.length})`, `Save Deck (${geminiPreview.cards.length})`)
                : tr(lang, 'Najpierw wygeneruj pytania', 'Generate items first')}
            </button>
          )}

          {tab === 'bulk' && (
            <button
              type="button"
              disabled={bulkParsed.length === 0}
              onClick={() =>
                commitCards(bulkParsed, effectiveTopic, effectiveSubject)
              }
              className="px-5 min-h-[42px] text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl transition-colors whitespace-nowrap"
            >
              {bulkParsed.length > 0
                ? targetMode === 'append'
                  ? tr(lang, `Dopisz ${bulkParsed.length} fiszek`, `Stack ${bulkParsed.length} Cards`)
                  : tr(lang, `Importuj ${bulkParsed.length} fiszek`, `Import ${bulkParsed.length} Cards`)
                : tr(lang, 'Wklej listę powyżej', 'Paste list above')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
