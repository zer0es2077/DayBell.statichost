import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  ExamSyllabusTopic,
  FlashcardDeck,
  FlashcardItem,
  MistakeLogEntry,
  SchoolTest,
  SubjectNote,
} from '../types';
import { tr } from '../utils/i18n';
import {
  buildSuperSelfAiPrompt,
  DEFAULT_GENERATOR_CONFIG,
  deleteGeneratorPreset,
  loadGeneratorPresets,
  mergeCardsIntoDeck,
  normalizeMatchKey,
  parseBulkStudyText,
  parseSuperSelfAiResponse,
  saveGeneratorPreset,
  type SelfAiDifficulty,
  type SelfAiPoolSize,
  type SpeedrunAnswerLength,
  type SpeedrunAppendStrategy,
  type SpeedrunGeneratorConfig,
  type SpeedrunGeneratorPreset,
  type SpeedrunGroundingMode,
  type SpeedrunLanguageMode,
  type SpeedrunQuestionFocus,
} from '../utils/speedrunEngines';

export type PackCreatorInitialTab = 'self-ai' | 'gemini' | 'bulk';

interface SpeedrunPackCreatorModalProps {
  lang: AppLanguage;
  todayYmd: string;
  isOpen: boolean;
  initialTab?: PackCreatorInitialTab;
  initialDeckId?: string | null;
  initialNoteId?: string | null;
  initialTestId?: string | null;
  initialStrictNotes?: boolean;
  initialAppendStrategy?: SpeedrunAppendStrategy;
  subjects: string[];
  decks: FlashcardDeck[];
  tests: SchoolTest[];
  notes: SubjectNote[];
  syllabi: ExamSyllabusTopic[];
  mistakeLogs?: MistakeLogEntry[];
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
  initialNoteId = null,
  initialTestId = null,
  initialStrictNotes = false,
  initialAppendStrategy = 'add-new',
  subjects,
  decks,
  tests,
  notes,
  syllabi,
  mistakeLogs = [],
  ownerAiToken,
  onSaveDecks,
  onSelectDeck,
  onClose,
}: SpeedrunPackCreatorModalProps) {
  const initialNote = useMemo(
    () => (initialNoteId ? notes.find((n) => n.id === initialNoteId) ?? null : null),
    [initialNoteId, notes],
  );
  const initialTest = useMemo(
    () => (initialTestId ? tests.find((t) => t.id === initialTestId) ?? null : null),
    [initialTestId, tests],
  );

  const [tab, setTab] = useState<PackCreatorInitialTab>(initialTab);
  const [targetMode, setTargetMode] = useState<'new' | 'append'>(
    initialDeckId && decks.some((d) => d.id === initialDeckId) ? 'append' : 'new',
  );
  const [appendDeckId, setAppendDeckId] = useState<string>(initialDeckId || decks[0]?.id || '');

  // Shared context fields
  const [subject, setSubject] = useState<string>(
    initialNote?.subject || initialTest?.subject || subjects[0] || 'Matematyka',
  );
  const [topic, setTopic] = useState<string>(
    initialNote?.title || initialTest?.title || '',
  );
  const [linkedTestId, setLinkedTestId] = useState<string>(
    initialTest?.id || initialNote?.linkedTestId || '',
  );

  // Checkbox Material Composer selections
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>(() =>
    initialNote ? [initialNote.id] : [],
  );
  const [selectedSyllabusIds, setSelectedSyllabusIds] = useState<string[]>(() => {
    if (!initialTest) return [];
    return syllabi.filter((s) => s.linkedTestId === initialTest.id).map((s) => s.id);
  });
  const [includeMistakes, setIncludeMistakes] = useState<boolean>(Boolean(initialTest));
  const [manualNotesInput, setManualNotesInput] = useState<string>(() => {
    if (!initialTest) return '';
    const bits = [
      initialTest.description?.trim() || '',
      ...(initialTest.sharedNotes ?? []).map((n) => n.text.trim()),
    ].filter(Boolean);
    return bits.join('\n\n');
  });
  const [pickerExpanded, setPickerExpanded] = useState<boolean>(
    Boolean(initialNote || initialTest || notes.length > 0),
  );
  const [showAllSubjectNotes, setShowAllSubjectNotes] = useState<boolean>(false);

  // Adjustable Generator Variables (Speedrun 2.0)
  const [config, setConfig] = useState<SpeedrunGeneratorConfig>(() => ({
    ...DEFAULT_GENERATOR_CONFIG,
    grounding: initialStrictNotes || initialNote ? 'strict-notes' : 'hybrid',
    languageMode: lang === 'en' ? 'en' : 'pl',
    appendStrategy: initialAppendStrategy,
  }));

  // Reusable Presets
  const [presets, setPresets] = useState<SpeedrunGeneratorPreset[]>(() =>
    loadGeneratorPresets(lang),
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(
    initialStrictNotes || initialNote ? 'preset-strict-notes' : null,
  );
  const [savingPresetOpen, setSavingPresetOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  // Self-AI live editable prompt preview
  const [promptPreviewOpen, setPromptPreviewOpen] = useState(false);
  const [customEditedPrompt, setCustomEditedPrompt] = useState<string | null>(null);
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

  // Plain cards inside appendDeck that lack rich Speedrun metadata (for Enrich Existing mode)
  const plainCardsToEnrich = useMemo(() => {
    if (targetMode !== 'append' || !appendDeck) return [];
    const plain = appendDeck.cards.filter(
      (c) => !c.distractors?.length || !c.cloze || !c.tfStatement || !c.hint,
    );
    const list = plain.length > 0 ? plain : appendDeck.cards;
    return list.map((c) => ({ front: c.front, back: c.back }));
  }, [targetMode, appendDeck]);

  // Filter notes & syllabus shown in Checkbox Material Composer
  const subjectMatchedNotes = useMemo(() => {
    const subjNorm = normalizeMatchKey(effectiveSubject);
    const sorted = [...notes].sort((a, b) =>
      (b.lessonDate || b.updatedAt).localeCompare(a.lessonDate || a.updatedAt),
    );
    if (showAllSubjectNotes || !subjNorm) return sorted;
    const filtered = sorted.filter(
      (n) => normalizeMatchKey(n.subject) === subjNorm || selectedNoteIds.includes(n.id),
    );
    return filtered.length > 0 ? filtered : sorted;
  }, [notes, effectiveSubject, showAllSubjectNotes, selectedNoteIds]);

  const subjectMatchedSyllabi = useMemo(() => {
    const subjNorm = normalizeMatchKey(effectiveSubject);
    return syllabi.filter(
      (s) =>
        (linkedTestId && s.linkedTestId === linkedTestId) ||
        normalizeMatchKey(s.subject) === subjNorm ||
        selectedSyllabusIds.includes(s.id),
    );
  }, [syllabi, effectiveSubject, linkedTestId, selectedSyllabusIds]);

  const subjectActiveMistakes = useMemo(() => {
    const subjNorm = normalizeMatchKey(effectiveSubject);
    return mistakeLogs.filter(
      (m) =>
        m.status === 'review' &&
        ((linkedTestId && m.linkedTestId === linkedTestId) ||
          normalizeMatchKey(m.subject) === subjNorm),
    );
  }, [mistakeLogs, effectiveSubject, linkedTestId]);

  // Dynamically compiled grounded material payload from checked sources + manual textarea
  const compiledMaterialText = useMemo(() => {
    const sections: string[] = [];

    const pickedNotes = notes.filter((n) => selectedNoteIds.includes(n.id));
    pickedNotes.forEach((n) => {
      if (n.content.trim()) {
        sections.push(
          `[Notatka: ${n.title}${n.lessonDate ? ` · ${n.lessonDate}` : ''}]\n${n.content.trim()}`,
        );
      }
    });

    const pickedSyl = syllabi.filter((s) => selectedSyllabusIds.includes(s.id));
    if (pickedSyl.length > 0) {
      sections.push(
        `[${tr(lang, 'Zagadnienia do sprawdzianu', 'Exam Syllabus Topics')}]\n${pickedSyl
          .map((s) => `- ${s.title}`)
          .join('\n')}`,
      );
    }

    if (includeMistakes && subjectActiveMistakes.length > 0) {
      sections.push(
        `[${tr(lang, 'Wcześniejsze błędy ucznia (warto przećwiczyć)', 'Student Past Mistakes (prioritize)')}]\n${subjectActiveMistakes
          .slice(0, 15)
          .map((m) => `- ${m.prompt} => ${m.correction}`)
          .join('\n')}`,
      );
    }

    if (manualNotesInput.trim()) {
      sections.push(manualNotesInput.trim());
    }

    return sections.join('\n\n').slice(0, 10000);
  }, [
    notes,
    selectedNoteIds,
    syllabi,
    selectedSyllabusIds,
    includeMistakes,
    subjectActiveMistakes,
    manualNotesInput,
    lang,
  ]);

  const updateConfig = (patch: Partial<SpeedrunGeneratorConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    setActivePresetId(null);
    setCustomEditedPrompt(null);
  };

  const handleApplyPreset = (preset: SpeedrunGeneratorPreset) => {
    setConfig({ ...preset.config });
    setActivePresetId(preset.id);
    setCustomEditedPrompt(null);
  };

  const handleSaveNewPreset = () => {
    if (!newPresetName.trim()) return;
    const saved = saveGeneratorPreset(newPresetName, config);
    setPresets(loadGeneratorPresets(lang));
    setActivePresetId(saved.id);
    setNewPresetName('');
    setSavingPresetOpen(false);
  };

  const handleDeletePreset = (id: string) => {
    deleteGeneratorPreset(id);
    setPresets(loadGeneratorPresets(lang));
    if (activePresetId === id) setActivePresetId(null);
  };

  const handlePickExam = (testId: string) => {
    setLinkedTestId(testId);
    setCustomEditedPrompt(null);
    const t = tests.find((x) => x.id === testId);
    if (!t) return;
    setSubject(t.subject);
    setTopic(t.title);

    const subjNorm = normalizeMatchKey(t.subject);
    const matchedNoteIds = notes
      .filter((n) => n.linkedTestId === t.id || normalizeMatchKey(n.subject) === subjNorm)
      .slice(0, 4)
      .map((n) => n.id);
    setSelectedNoteIds(matchedNoteIds);

    const matchedSylIds = syllabi
      .filter((s) => s.linkedTestId === t.id)
      .map((s) => s.id);
    setSelectedSyllabusIds(matchedSylIds);
    setIncludeMistakes(true);

    const extraBits = [
      t.description?.trim() || '',
      ...(t.sharedNotes ?? []).map((n) => n.text.trim()),
    ].filter(Boolean);
    if (extraBits.length > 0) {
      setManualNotesInput(extraBits.join('\n\n'));
    }
  };

  const toggleNoteId = (id: string) => {
    setCustomEditedPrompt(null);
    setSelectedNoteIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length > 0 && config.grounding === 'curriculum') {
        setConfig((c) => ({ ...c, grounding: 'strict-notes' }));
      }
      return next;
    });
  };

  const toggleSyllabusId = (id: string) => {
    setCustomEditedPrompt(null);
    setSelectedSyllabusIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  // Auto-generated Self-AI prompt reflecting EVERY active variable & checked source
  const autoGeneratedPrompt = useMemo(
    () =>
      buildSuperSelfAiPrompt({
        subject: effectiveSubject,
        topic: effectiveTopic,
        notesText: compiledMaterialText,
        poolSize: config.poolSize,
        difficulty: config.difficulty,
        lang,
        existingFronts: existingFrontsForStacking,
        grounding: config.grounding,
        focus: config.focus,
        answerLength: config.answerLength,
        languageMode: config.languageMode,
        appendStrategy: targetMode === 'append' ? config.appendStrategy : 'add-new',
        enrichCards:
          targetMode === 'append' && config.appendStrategy === 'enrich-existing'
            ? plainCardsToEnrich
            : [],
        customRule: config.customRule,
      }),
    [
      effectiveSubject,
      effectiveTopic,
      compiledMaterialText,
      config,
      lang,
      existingFrontsForStacking,
      targetMode,
      plainCardsToEnrich,
    ],
  );

  const effectivePromptText = customEditedPrompt !== null ? customEditedPrompt : autoGeneratedPrompt;

  const selfAiParsed = useMemo(() => {
    if (!selfAiRaw.trim()) return null;
    return parseSuperSelfAiResponse(selfAiRaw, todayYmd, effectiveSubject, effectiveTopic);
  }, [selfAiRaw, todayYmd, effectiveSubject, effectiveTopic]);

  const bulkParsed = useMemo(() => {
    if (!bulkRaw.trim()) return [];
    return parseBulkStudyText(bulkRaw, { swapSides, todayYmd });
  }, [bulkRaw, swapSides, todayYmd]);

  const committingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      committingRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopySuperPrompt = async () => {
    try {
      await navigator.clipboard.writeText(effectivePromptText);
      setCopiedPrompt(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedPrompt(false);
      }, 2400);
    } catch {
      setErrorMessage(
        tr(lang, 'Nie udało się skopiować do schowka.', 'Could not copy prompt to clipboard.'),
      );
    }
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const isSupportedType =
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type.toLowerCase()) ||
      /\.(png|jpe?g|webp)$/i.test(lowerName);
    if (!isSupportedType) {
      setGeminiError(tr(lang, 'Obsługiwane formaty: PNG, JPG, WebP.', 'Only PNG, JPG, WebP supported.'));
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setGeminiError(tr(lang, 'Maksymalny rozmiar zdjęcia to 4,5 MB.', 'Maximum image size is 4.5 MB.'));
      return;
    }
    const normalizedMime =
      file.type.toLowerCase() === 'image/png' || lowerName.endsWith('.png')
        ? 'image/png'
        : file.type.toLowerCase() === 'image/webp' || lowerName.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
    setGeminiError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setPhotoPreviewUrl(dataUrl);
      setPhotoMime(normalizedMime);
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
    const isEnrich = targetMode === 'append' && config.appendStrategy === 'enrich-existing';
    if (!effectiveTopic.trim() && !compiledMaterialText.trim() && !photoBase64 && !isEnrich) {
      setGeminiError(
        tr(
          lang,
          'Wpisz temat, zaznacz notatki albo dodaj zdjęcie kartki/podręcznika.',
          'Enter a topic, select notes, or attach a worksheet photo.',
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
          notesText: compiledMaterialText,
          count: geminiCount,
          difficulty: config.difficulty,
          lang,
          today: todayYmd,
          existingFronts: existingFrontsForStacking,
          grounding: config.grounding,
          focus: config.focus,
          answerLength: config.answerLength,
          languageMode: config.languageMode,
          appendStrategy: isEnrich ? 'enrich-existing' : 'add-new',
          enrichCards: isEnrich ? plainCardsToEnrich : undefined,
          customRule: config.customRule,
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
    if (cards.length === 0 || committingRef.current) return;
    committingRef.current = true;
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
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 650);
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
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 550);
  };

  if (!isOpen) return null;

  const isEnrichMode = targetMode === 'append' && config.appendStrategy === 'enrich-existing';
  const checkedSourcesCount =
    selectedNoteIds.length + selectedSyllabusIds.length + (includeMistakes && subjectActiveMistakes.length > 0 ? 1 : 0);

  return (
    <div
      data-no-swipe="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Kreator pakietu do szybkiej nauki', 'Speedrun Pack Creator')}
    >
      <div className="w-full max-w-3xl max-h-[93vh] bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate">
              {tr(lang, 'Generator i Import Speedrun', 'Speedrun Pack Creator')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Zaznacz notatki, ustaw zmienne promptu bez ręcznego poprawiania lub wzbogać istniejący zestaw',
                'Check exact notes, tune prompt variables with zero workarounds, or expand an existing deck',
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

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. DESTINATION: New Deck vs Expand / Enrich Existing Deck */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-6 space-y-1">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Cel zapisu', 'Destination')}
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setTargetMode('new');
                      setCustomEditedPrompt(null);
                    }}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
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
                    onClick={() => {
                      setTargetMode('append');
                      if (!appendDeckId && decks[0]) setAppendDeckId(decks[0].id);
                      setCustomEditedPrompt(null);
                    }}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${
                      targetMode === 'append'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {tr(lang, 'Rozszerz zestaw', 'Expand Deck')}
                  </button>
                </div>
              </div>

              {targetMode === 'append' ? (
                <div className="sm:col-span-6 space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Rozszerzany zestaw', 'Target deck')}
                  </label>
                  <select
                    value={appendDeckId}
                    onChange={(e) => {
                      setAppendDeckId(e.target.value);
                      setCustomEditedPrompt(null);
                    }}
                    className="w-full min-h-[42px] px-3 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100"
                  >
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.subject}: {d.title} ({d.cards.length})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="sm:col-span-6 space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Auto-wypełnij ze sprawdzianu (opcjonalnie)', 'Auto-fill from exam (optional)')}
                  </label>
                  <select
                    value={linkedTestId}
                    onChange={(e) => handlePickExam(e.target.value)}
                    className="w-full min-h-[42px] px-3 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100"
                  >
                    <option value="">{tr(lang, '— Bez powiązanego sprawdzianu —', '— No linked exam —')}</option>
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subject}: {t.title} ({t.date})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Expand Deck Strategy Switch (Add New vs Enrich Existing Plain Cards) */}
            {targetMode === 'append' && appendDeck && tab !== 'bulk' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateConfig({ appendStrategy: 'add-new' })}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    config.appendStrategy === 'add-new'
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35'
                      : 'border-slate-200 dark:border-zinc-800 hover:border-blue-500/60'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                    {tr(lang, '+ Dodaj nowe pytania (bez powtórek)', '+ Add New Non-Duplicate Questions')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    {tr(
                      lang,
                      `Omija istniejące ${appendDeck.cards.length} pytań i powiększa pulę.`,
                      `Skips existing ${appendDeck.cards.length} prompts and expands your pool.`,
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={appendDeck.cards.length === 0}
                  onClick={() => updateConfig({ appendStrategy: 'enrich-existing' })}
                  className={`p-3 rounded-xl border text-left transition-colors disabled:opacity-40 ${
                    config.appendStrategy === 'enrich-existing'
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35'
                      : 'border-slate-200 dark:border-zinc-800 hover:border-blue-500/60'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                    {tr(
                      lang,
                      `Wzbogać istniejące fiszki (${plainCardsToEnrich.length})`,
                      `Enrich Existing Cards (${plainCardsToEnrich.length})`,
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    {tr(
                      lang,
                      'Dodaje zmyłki, {{luki}}, P/F i podpowiedzi bez utraty postępów SM-2.',
                      'Adds distractors, {{cloze}}, T/F & hints in-place without losing SM-2.',
                    )}
                  </div>
                </button>
              </div>
            )}

            {/* Subject & Topic when creating new deck */}
            {targetMode === 'new' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value);
                    setCustomEditedPrompt(null);
                  }}
                  placeholder={tr(lang, 'Przedmiot (np. Biologia, Historia)', 'Subject (e.g. Biology, History)')}
                  className="min-h-[42px] px-3 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => {
                    setTopic(e.target.value);
                    setCustomEditedPrompt(null);
                  }}
                  placeholder={tr(lang, 'Temat / nazwa zestawu (np. Genetyka)', 'Topic / deck title (e.g. Genetics)')}
                  className="min-h-[42px] px-3 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            )}
          </div>

          {/* 2. PRESETS + ADJUSTABLE VARIABLES (Self-AI & Gemini tabs) */}
          {tab !== 'bulk' && (
            <>
              {/* Reusable Preset Bar */}
              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Bookmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>{tr(lang, 'Gotowe i zapisane presety', 'Quick & Saved Presets')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSavingPresetOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Zapisz obecne ustawienia', 'Save Current Preset')}</span>
                  </button>
                </div>

                {savingPresetOpen && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder={tr(lang, 'Nazwa presetu (np. Niemiecki słówka)', 'Preset name (e.g. History Strict)')}
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={!newPresetName.trim()}
                      onClick={handleSaveNewPreset}
                      className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {tr(lang, 'Zapisz', 'Save')}
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {presets.map((p) => {
                    const active = activePresetId === p.id;
                    return (
                      <div key={p.id} className="inline-flex items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => handleApplyPreset(p)}
                          className={`min-h-[36px] px-3 text-xs font-semibold border transition-colors whitespace-nowrap ${
                            !p.builtIn ? 'rounded-l-xl border-r-0' : 'rounded-xl'
                          } ${
                            active
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-500'
                          }`}
                        >
                          {p.name}
                        </button>
                        {!p.builtIn && (
                          <button
                            type="button"
                            onClick={() => handleDeletePreset(p.id)}
                            aria-label={tr(lang, 'Usuń preset', 'Delete preset')}
                            className={`min-h-[36px] px-2 rounded-r-xl border transition-colors ${
                              active
                                ? 'bg-blue-600 border-blue-600 text-white/80 hover:text-white'
                                : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-400 hover:text-rose-500'
                            }`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Checkbox Material Composer (hidden only when enriching existing cards without notes) */}
              {!isEnrichMode && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPickerExpanded((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-200 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>
                        {tr(lang, 'Wybierz notatki i źródła', 'Select Notes & Sources')}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        ({checkedSourcesCount} · {compiledMaterialText.length} {tr(lang, 'znaków', 'chars')})
                      </span>
                      {pickerExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {notes.length > 0 && pickerExpanded && (
                      <button
                        type="button"
                        onClick={() => setShowAllSubjectNotes((v) => !v)}
                        className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {showAllSubjectNotes
                          ? tr(lang, `Tylko ${effectiveSubject}`, `Only ${effectiveSubject}`)
                          : tr(lang, `Pokaż wszystkie notatki (${notes.length})`, `Show all notes (${notes.length})`)}
                      </button>
                    )}
                  </div>

                  {pickerExpanded && (
                    <div className="space-y-2.5">
                      {subjectMatchedNotes.length > 0 ? (
                        <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
                          {subjectMatchedNotes.map((n) => {
                            const checked = selectedNoteIds.includes(n.id);
                            return (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => toggleNoteId(n.id)}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2.5 text-xs transition-colors ${
                                  checked
                                    ? 'bg-blue-50/70 dark:bg-blue-950/35 text-slate-900 dark:text-zinc-50'
                                    : 'bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {checked ? (
                                    <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-400 dark:text-zinc-600 shrink-0" />
                                  )}
                                  <span className="font-semibold truncate">{n.title}</span>
                                </div>
                                <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500 shrink-0">
                                  {n.subject} · {n.content.trim().length}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {tr(
                            lang,
                            'Brak zapisanych notatek z lekcji — możesz wkleić materiał bezpośrednio poniżej.',
                            'No saved lesson notes yet — paste your material directly below.',
                          )}
                        </p>
                      )}

                      {/* Syllabus checkboxes + Mistake Log checkbox */}
                      {(subjectMatchedSyllabi.length > 0 || subjectActiveMistakes.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {subjectActiveMistakes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setIncludeMistakes((v) => !v);
                                setCustomEditedPrompt(null);
                              }}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
                                includeMistakes
                                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35 text-blue-700 dark:text-blue-300'
                                  : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                              }`}
                            >
                              {includeMistakes ? (
                                <CheckSquare className="w-3.5 h-3.5" />
                              ) : (
                                <Square className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {tr(
                                  lang,
                                  `Zeszyt błędów (${subjectActiveMistakes.length})`,
                                  `Mistake Log (${subjectActiveMistakes.length})`,
                                )}
                              </span>
                            </button>
                          )}
                          {subjectMatchedSyllabi.slice(0, 10).map((s) => {
                            const checked = selectedSyllabusIds.includes(s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => toggleSyllabusId(s.id)}
                                className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 max-w-[240px] transition-colors ${
                                  checked
                                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35 text-blue-700 dark:text-blue-300'
                                    : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400'
                                }`}
                              >
                                {checked ? (
                                  <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span className="truncate">{s.title}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Optional extra pasted text */}
                  <textarea
                    rows={3}
                    value={manualNotesInput}
                    onChange={(e) => {
                      setManualNotesInput(e.target.value);
                      setCustomEditedPrompt(null);
                    }}
                    placeholder={tr(
                      lang,
                      'Dodatkowy wklejony tekst / fragment podręcznika / wymagania (opcjonalnie)...',
                      'Additional pasted notes, textbook excerpt, or requirements (optional)...',
                    )}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              {/* 6 Adjustable Prompt Variables */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{tr(lang, 'Zmienne generatora', 'Adjustable Generator Variables')}</span>
                </div>

                {/* Row 1: Grounding Strictness (only when not enriching existing cards) */}
                {!isEnrichMode && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'Oparcie na materiale', 'Source Grounding')}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['strict-notes', tr(lang, 'Tylko moje notatki', 'Strict: Only Notes')],
                          ['hybrid', tr(lang, 'Notatki + program', 'Notes + Context')],
                          ['curriculum', tr(lang, 'Podstawa ogólna', 'General Curriculum')],
                        ] as Array<[SpeedrunGroundingMode, string]>
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => updateConfig({ grounding: val })}
                          className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap truncate ${
                            config.grounding === val
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-blue-500'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Row 2: Question Focus + Language Direction */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {!isEnrichMode && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Styl pytań', 'Question Style / Focus')}
                      </label>
                      <select
                        value={config.focus}
                        onChange={(e) =>
                          updateConfig({ focus: e.target.value as SpeedrunQuestionFocus })
                        }
                        className="w-full min-h-[40px] px-3 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100"
                      >
                        <option value="balanced">{tr(lang, 'Zbalansowany sprawdzian', 'Balanced Exam Mix')}</option>
                        <option value="definitions">{tr(lang, 'Definicje i pojęcia', 'Definitions & Terms')}</option>
                        <option value="dates-formulas">{tr(lang, 'Daty, wzory i liczby', 'Dates, Formulas & Numbers')}</option>
                        <option value="traps">{tr(lang, 'Pułapki i porównania', 'Exam Traps & Comparisons')}</option>
                        <option value="cause-effect">{tr(lang, 'Przyczyny i skutki', 'Cause & Effect / Processes')}</option>
                        <option value="vocab">{tr(lang, 'Słówka i zwroty językowe', 'Language Vocabulary')}</option>
                      </select>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'Język / kierunek fiszek', 'Language & Direction')}
                    </label>
                    <select
                      value={config.languageMode}
                      onChange={(e) =>
                        updateConfig({ languageMode: e.target.value as SpeedrunLanguageMode })
                      }
                      className="w-full min-h-[40px] px-3 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100"
                    >
                      <option value="pl">{tr(lang, 'Polski (PL)', 'Polish (PL)')}</option>
                      <option value="en">{tr(lang, 'Angielski (EN)', 'English (EN)')}</option>
                      <option value="pl-en">{tr(lang, 'Słówka: Polski → Angielski', 'Vocab: Polish → English')}</option>
                      <option value="en-pl">{tr(lang, 'Słówka: Angielski → Polski', 'Vocab: English → Polish')}</option>
                      <option value="pl-de">{tr(lang, 'Słówka: Polski → Niemiecki', 'Vocab: Polish → German')}</option>
                      <option value="de-pl">{tr(lang, 'Słówka: Niemiecki → Polski', 'Vocab: German → Polish')}</option>
                      <option value="pl-es">{tr(lang, 'Słówka: Polski → Hiszpański', 'Vocab: Polish → Spanish')}</option>
                      <option value="pl-fr">{tr(lang, 'Słówka: Polski → Francuski', 'Vocab: Polish → French')}</option>
                    </select>
                  </div>
                </div>

                {/* Row 3: Answer Length + Difficulty + Pool Size */}
                {!isEnrichMode && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Długość odpowiedzi', 'Answer Length')}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ['ultra-short', tr(lang, '1–4 sł.', 'Short')],
                            ['concise', tr(lang, 'Zwięzłe', 'Medium')],
                            ['detailed', tr(lang, 'Pełne', 'Full')],
                          ] as Array<[SpeedrunAnswerLength, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => updateConfig({ answerLength: val })}
                            className={`min-h-[38px] rounded-xl border text-[11px] font-semibold transition-colors ${
                              config.answerLength === val
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Poziom trudności', 'Difficulty')}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            ['basics', tr(lang, 'Podst.', 'Basics')],
                            ['standard', tr(lang, 'Norma', 'Exam')],
                            ['boss', tr(lang, 'Boss', 'Boss')],
                          ] as Array<[SelfAiDifficulty, string]>
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => updateConfig({ difficulty: val })}
                            className={`min-h-[38px] rounded-xl border text-[11px] font-semibold transition-colors ${
                              config.difficulty === val
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Liczba pytań', 'Question Pool')}
                      </div>
                      {tab === 'self-ai' ? (
                        <div className="grid grid-cols-4 gap-1">
                          {([20, 35, 50, 75] as SelfAiPoolSize[]).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => updateConfig({ poolSize: sz })}
                              className={`min-h-[38px] rounded-xl border text-xs font-mono font-bold transition-colors ${
                                config.poolSize === sz
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1">
                          {([15, 25, 40] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => setGeminiCount(sz)}
                              className={`min-h-[38px] rounded-xl border text-xs font-mono font-bold transition-colors ${
                                geminiCount === sz
                                  ? 'bg-blue-600 border-blue-600 text-white'
                                  : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Row 4: Custom 1-line extra rule */}
                <input
                  type="text"
                  value={config.customRule}
                  onChange={(e) => updateConfig({ customRule: e.target.value })}
                  placeholder={tr(
                    lang,
                    'Dodatkowa reguła (np. „pomiń daty sprzed 1900 r.” albo „pytaj o wzory z jednostkami SI”)...',
                    'Extra custom rule (e.g. "skip dates before 1900" or "always include SI units")...',
                  )}
                  className="w-full min-h-[40px] px-3 text-xs rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </>
          )}

          {/* ================================================================ */}
          {/* TAB 1: SELF-AI MEGA-POOL (20-75+) + LIVE EDITABLE PROMPT PREVIEW */}
          {/* ================================================================ */}
          {tab === 'self-ai' && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySuperPrompt}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedPrompt
                      ? tr(lang, 'Skopiowano prompt — wklej do ChatGPT / Gemini / Claude', 'Prompt copied — paste into ChatGPT / Gemini / Claude')
                      : isEnrichMode
                        ? tr(
                            lang,
                            `1. Kopiuj prompt wzbogacania (${plainCardsToEnrich.length} kart)`,
                            `1. Copy Enrichment Prompt (${plainCardsToEnrich.length} cards)`,
                          )
                        : tr(
                            lang,
                            `1. Kopiuj gotowy prompt (${config.poolSize} pytań)`,
                            `1. Copy Configured Prompt (${config.poolSize} items)`,
                          )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPromptPreviewOpen((v) => !v)}
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-500 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {promptPreviewOpen
                      ? tr(lang, 'Ukryj prompt', 'Hide Prompt')
                      : tr(lang, 'Podgląd / Edytuj', 'Preview / Edit')}
                  </span>
                </button>
              </div>

              {promptPreviewOpen && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-zinc-400">
                      {customEditedPrompt !== null
                        ? tr(lang, 'Edytowano ręcznie — kopiujesz swoją wersję', 'Manually edited — your custom version will be copied')
                        : tr(lang, 'Podgląd na żywo — możesz dopisać własne poprawki', 'Live preview — edit directly if needed')}
                    </span>
                    {customEditedPrompt !== null && (
                      <button
                        type="button"
                        onClick={() => setCustomEditedPrompt(null)}
                        className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{tr(lang, 'Przywróć automatyczny', 'Reset to auto')}</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={7}
                    value={effectivePromptText}
                    onChange={(e) => setCustomEditedPrompt(e.target.value)}
                    className="w-full px-3 py-2 text-[11px] font-mono leading-relaxed rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-800 dark:text-zinc-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {tr(lang, '2. Wklej odpowiedź z AI (obsługuje nawet ucięty JSON)', '2. Paste AI Response (salvages even truncated JSON)')}
                </label>
                <textarea
                  rows={5}
                  value={selfAiRaw}
                  onChange={(e) => {
                    setSelfAiRaw(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder={tr(
                    lang,
                    'Wklej tu cały blok JSON wygenerowany przez Twoje AI...',
                    'Paste the full JSON output from your AI chat here...',
                  )}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {selfAiParsed && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-emerald-900 dark:text-emerald-200 font-mono tabular-nums">
                    <strong>{selfAiParsed.cards.length}</strong> {tr(lang, 'pytań gotowych', 'items ready')} ·{' '}
                    {selfAiParsed.richCount} {tr(lang, 'z bogatymi zmyłkami/lukami/P-F', 'rich multi-mode')}
                    {selfAiParsed.wasSalvaged
                      ? ` · ${tr(lang, 'uratowano z uciętego JSON', 'salvaged truncated JSON')}`
                      : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      commitCards(selfAiParsed.cards, selfAiParsed.title, selfAiParsed.subject)
                    }
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {targetMode === 'append'
                      ? tr(lang, 'Połącz z zestawem', 'Merge Into Deck')
                      : tr(lang, 'Zapisz zestaw i ucz się', 'Save Deck & Study')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: BUILT-IN GEMINI GENERATOR + PHOTO UPLOAD */}
          {/* ================================================================ */}
          {tab === 'gemini' && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              {!isEnrichMode && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-500 cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>
                      {photoPreviewUrl
                        ? tr(lang, 'Zmień zdjęcie kartki / tablicy', 'Change Worksheet Photo')
                        : tr(lang, 'Dodaj zdjęcie notatki / podręcznika', 'Attach Worksheet / Textbook Photo')}
                    </span>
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
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Usuń zdjęcie', 'Remove photo')}</span>
                    </button>
                  )}
                </div>
              )}

              {photoPreviewUrl && !isEnrichMode && (
                <img
                  src={photoPreviewUrl}
                  alt={tr(lang, 'Podgląd zdjęcia materiału', 'Study material preview')}
                  className="max-h-40 rounded-xl border border-slate-200 dark:border-zinc-800 object-contain"
                />
              )}

              <button
                type="button"
                disabled={geminiLoading}
                onClick={handleRunGeminiGenerator}
                className="w-full min-h-[46px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                {geminiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{tr(lang, 'Generuję pakiet Speedrun...', 'Generating Speedrun pack...')}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {isEnrichMode
                        ? tr(lang, `Wzbogać ${plainCardsToEnrich.length} kart wbudowanym AI`, `Enrich ${plainCardsToEnrich.length} Cards with AI`)
                        : tr(lang, `Wygeneruj ${geminiCount} bogatych pytań`, `Generate ${geminiCount} Rich Questions`)}
                    </span>
                  </>
                )}
              </button>

              {geminiError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{geminiError}</span>
                </div>
              )}

              {geminiPreview && (
                <div className="space-y-3 p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 font-mono tabular-nums">
                      {geminiPreview.title} · {geminiPreview.cards.length} {tr(lang, 'pytań', 'items')}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        commitCards(geminiPreview.cards, geminiPreview.title, geminiPreview.subject)
                      }
                      className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      {targetMode === 'append'
                        ? tr(lang, 'Połącz z zestawem', 'Merge Into Deck')
                        : tr(lang, 'Zapisz zestaw', 'Save Deck')}
                    </button>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-emerald-200/60 dark:divide-emerald-900/50 text-xs">
                    {geminiPreview.cards.slice(0, 6).map((c) => (
                      <div key={c.id} className="py-1.5">
                        <div className="font-semibold text-slate-900 dark:text-zinc-100">{c.front}</div>
                        <div className="text-slate-600 dark:text-zinc-400">{c.back}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 3: QUIZLET / TSV / CSV / MARKDOWN BULK PASTE */}
          {/* ================================================================ */}
          {tab === 'bulk' && (
            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-600 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Wklej eksport z Quizleta (Tab), CSV (;), albo linie „Pojęcie :: Definicja” lub „Słówko - Tłumaczenie”.',
                    'Paste Quizlet exports (Tab), CSV (;), or "Term :: Definition" / "Word - Translation" lines.',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setSwapSides((v) => !v)}
                  className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
                    swapSides
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Zamień Przód ↔ Tył', 'Swap Front ↔ Back')}</span>
                </button>
              </div>

              <textarea
                rows={7}
                value={bulkRaw}
                onChange={(e) => setBulkRaw(e.target.value)}
                placeholder={tr(
                  lang,
                  'Mitochondrium :: Centrum energetyczne komórki\nPhotosynthesis\tFotosynteza\n1410 - Bitwa pod Grunwaldem',
                  'Mitochondria :: Powerhouse of the cell\nPhotosynthesis\tLight to chemical energy\n1789 - French Revolution begins',
                )}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
              />

              {bulkParsed.length > 0 && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                    {tr(lang, 'Rozpoznano', 'Parsed')}: <strong>{bulkParsed.length}</strong>{' '}
                    {tr(lang, 'fiszek', 'cards')}
                  </div>
                  <button
                    type="button"
                    onClick={() => commitCards(bulkParsed, effectiveTopic, effectiveSubject)}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    {targetMode === 'append'
                      ? tr(lang, 'Dodaj do zestawu', 'Append to Deck')
                      : tr(lang, 'Utwórz zestaw', 'Create Deck')}
                  </button>
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300">
              {errorMessage}
            </div>
          )}
          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900/60 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              {statusMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
