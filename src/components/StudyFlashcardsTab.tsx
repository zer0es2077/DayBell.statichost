import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Flame,
  Grid2x2,
  Headphones,
  Layers,
  Play,
  Plus,
  QrCode,
  Rocket,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  TextCursorInput,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  AppLanguage,
  CardDifficulty,
  ExamSyllabusTopic,
  FlashcardDeck,
  FlashcardItem,
  MistakeLogEntry,
  SchoolTest,
  SharedPackPayload,
  Sm2Rating,
  SpeedrunLaunchRequest,
  SubjectNote,
} from '../types';
import { tr } from '../utils/i18n';
import {
  applySm2Review,
  getDueCardsForDeck,
} from '../utils/studyEngines';
import {
  buildQuizFromDeck,
  type QuizQuestion,
} from '../utils/studentOsEngines';
import {
  applySpeedrunRunOptions,
  assembleSpeedrunMaterial,
  cardToSpeedrunItem,
  clearQuizCheckpoint,
  evaluateSpeedrunTypedAnswer,
  formatCheckpointAge,
  loadQuizCheckpoint,
  loadRunOptions,
  loadSpeedrunStats,
  recordSpeedrunAnswer,
  recordSpeedrunSessionComplete,
  saveQuizCheckpoint,
  saveRunOptions,
  type SavedQuizCheckpoint,
  type SpeedrunAppendStrategy,
  type SpeedrunItem,
  type SpeedrunRunFilter,
  type SpeedrunRunOptions,
  type SpeedrunRunOrder,
  type SpeedrunSourceId,
} from '../utils/speedrunEngines';
import {
  isStudyFeatureUnlocked,
  type StudyFeatureId,
} from '../utils/studyEntitlements';
import { AdaptiveLearnPanel } from './AdaptiveLearnPanel';
import { AudioOralDrillPanel } from './AudioOralDrillPanel';
import { ClozeTrueFalseBlitzPanel } from './ClozeTrueFalseBlitzPanel';
import { ExamCramSprintPanel } from './ExamCramSprintPanel';
import { LightningCramPanel } from './LightningCramPanel';
import { RapidMatchGridPanel } from './RapidMatchGridPanel';
import {
  SpeedrunPackCreatorModal,
  type PackCreatorInitialTab,
} from './SpeedrunPackCreatorModal';

type FlashcardWorkspaceMode = 'studio' | 'sprint' | 'sm2' | 'quiz' | 'mistakes';
type StudioDrillMode = 'adaptive' | 'match' | 'blitz' | 'cram' | 'oral';
type QuizFormat = 'mc' | 'typed' | 'blurting';

interface Sm2CheckpointPayload {
  deckId: string;
  drillQueue: string[];
  drillCompletedCount: number;
}

interface ClassicQuizCheckpointPayload {
  quizDeckId: string;
  quizFormat: QuizFormat;
  quizQuestions: QuizQuestion[];
  quizIndex: number;
  quizScore: number;
  quizMissedItems: Array<{ prompt: string; correctAnswer: string; userAnswer: string }>;
}

interface StudyFlashcardsTabProps {
  lang: AppLanguage;
  todayYmd: string;
  decks: FlashcardDeck[];
  tests: SchoolTest[];
  subjects: string[];
  notes?: SubjectNote[];
  syllabi?: ExamSyllabusTopic[];
  mistakeLogs: MistakeLogEntry[];
  ownerAiToken?: string | null;
  launchRequest?: SpeedrunLaunchRequest | null;
  onConsumeLaunchRequest?: () => void;
  onSaveDecks: (decks: FlashcardDeck[]) => void;
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
  onSharePack: (payload: SharedPackPayload) => void;
}

export function StudyFlashcardsTab({
  lang,
  todayYmd,
  decks,
  tests,
  subjects,
  notes = [],
  syllabi = [],
  mistakeLogs,
  ownerAiToken = null,
  launchRequest = null,
  onConsumeLaunchRequest,
  onSaveDecks,
  onSaveMistakeLogs,
  onSharePack,
}: StudyFlashcardsTabProps) {
  const [mode, setMode] = useState<FlashcardWorkspaceMode>('studio');
  const [studioMode, setStudioMode] = useState<StudioDrillMode>('adaptive');
  const [studioSourceId, setStudioSourceId] = useState<SpeedrunSourceId>(() =>
    decks[0] ? `deck:${decks[0].id}` : notes.length > 0 ? 'notes-terms' : 'all-due',
  );

  // Speedrun Studio run controls & lifetime stats
  const [runOptions, setRunOptions] = useState<SpeedrunRunOptions>(() => loadRunOptions());
  const [showRunOptions, setShowRunOptions] = useState(false);
  const [statsTick, setStatsTick] = useState(0);
  const bumpStats = useCallback(() => setStatsTick((t) => t + 1), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lifetimeStats = useMemo(() => loadSpeedrunStats(), [statsTick]);

  const updateRunOptions = (patch: Partial<SpeedrunRunOptions>) => {
    setRunOptions((prev) => {
      const next = { ...prev, ...patch };
      saveRunOptions(next);
      return next;
    });
  };

  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(decks[0]?.id ?? null);
  const [creatingDeck, setCreatingDeck] = useState(false);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [newDeckSubject, setNewDeckSubject] = useState(subjects[0] || 'Matematyka');
  const [newDeckTestId, setNewDeckTestId] = useState('');

  // Inline add card state
  const [cardFront, setCardFront] = useState('');
  const [cardBack, setCardBack] = useState('');

  // Inline expandable & editable card state inside Decks & SM-2
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editHint, setEditHint] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [editD0, setEditD0] = useState('');
  const [editD1, setEditD1] = useState('');
  const [editD2, setEditD2] = useState('');
  const [editCloze, setEditCloze] = useState('');
  const [editTfStatement, setEditTfStatement] = useState('');
  const [editTfIsTrue, setEditTfIsTrue] = useState(true);
  const [editTopic, setEditTopic] = useState('');
  const [editDifficulty, setEditDifficulty] = useState<CardDifficulty | ''>('');

  // Unified Speedrun Pack Creator Modal (Self-AI 20-75+, Built-in Gemini + Photo, Quizlet/Bulk)
  const [packCreatorOpen, setPackCreatorOpen] = useState(false);
  const [packCreatorTab, setPackCreatorTab] = useState<PackCreatorInitialTab>('self-ai');
  const [packCreatorDeckId, setPackCreatorDeckId] = useState<string | null>(null);
  const [packCreatorNoteId, setPackCreatorNoteId] = useState<string | null>(null);
  const [packCreatorTestId, setPackCreatorTestId] = useState<string | null>(null);
  const [packCreatorStrictNotes, setPackCreatorStrictNotes] = useState(false);
  const [packCreatorAppendStrategy, setPackCreatorAppendStrategy] =
    useState<SpeedrunAppendStrategy>('add-new');

  // Active SM-2 drill state & saved checkpoint
  const [drillingDeckId, setDrillingDeckId] = useState<string | null>(null);
  const [drillQueue, setDrillQueue] = useState<string[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [drillCompletedCount, setDrillCompletedCount] = useState(0);
  const [savedSm2Checkpoint, setSavedSm2Checkpoint] =
    useState<SavedQuizCheckpoint<Sm2CheckpointPayload> | null>(() =>
      loadQuizCheckpoint<Sm2CheckpointPayload>('sm2-drill'),
    );

  // Practice Quiz state & saved checkpoint
  const [quizDeckId, setQuizDeckId] = useState<string>(decks[0]?.id ?? '');
  const [quizFormat, setQuizFormat] = useState<QuizFormat>('mc');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [quizActive, setQuizActive] = useState(false);
  const [quizFinished, setQuizFinished] = useState(false);
  const [quizSelectedOption, setQuizSelectedOption] = useState<string | null>(null);
  const [quizTypedInput, setQuizTypedInput] = useState('');
  const [quizBlurtingInput, setQuizBlurtingInput] = useState('');
  const [quizRevealed, setQuizRevealed] = useState(false);
  const [quizWasCorrect, setQuizWasCorrect] = useState<boolean | null>(null);
  const [quizMissedItems, setQuizMissedItems] = useState<Array<{ prompt: string; correctAnswer: string; userAnswer: string }>>([]);
  const [savedMistakeKeys, setSavedMistakeKeys] = useState<Record<string, boolean>>({});
  const [savedQuizCheckpoint, setSavedQuizCheckpoint] =
    useState<SavedQuizCheckpoint<ClassicQuizCheckpointPayload> | null>(() =>
      loadQuizCheckpoint<ClassicQuizCheckpointPayload>('classic-quiz'),
    );

  // Mistake Log state
  const [mistakeStatusFilter, setMistakeStatusFilter] = useState<'all' | 'review' | 'mastered'>('review');
  const [showMistakeForm, setShowMistakeForm] = useState(false);
  const [mSubject, setMSubject] = useState(subjects[0] || 'Matematyka');
  const [mPrompt, setMPrompt] = useState('');
  const [mNote, setMNote] = useState('');
  const [mCorrection, setMCorrection] = useState('');
  const [mError, setMError] = useState<string | null>(null);
  const [mistakeDrillQueue, setMistakeDrillQueue] = useState<MistakeLogEntry[]>([]);
  const [mistakeDrillRevealed, setMistakeDrillRevealed] = useState(false);

  const selectedDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId) ?? decks[0] ?? null,
    [decks, selectedDeckId],
  );

  const activeQuizDeck = useMemo(
    () => decks.find((d) => d.id === quizDeckId) ?? decks[0] ?? null,
    [decks, quizDeckId],
  );

  const drillingDeck = useMemo(
    () => (drillingDeckId ? decks.find((d) => d.id === drillingDeckId) ?? null : null),
    [decks, drillingDeckId],
  );

  const activeDrillCard = useMemo(() => {
    if (!drillingDeck || drillQueue.length === 0) return null;
    return drillingDeck.cards.find((c) => c.id === drillQueue[0]) ?? null;
  }, [drillingDeck, drillQueue]);

  const unmasteredMistakesCount = useMemo(
    () => mistakeLogs.filter((m) => m.status === 'review').length,
    [mistakeLogs],
  );

  const filteredMistakes = useMemo(
    () =>
      mistakeLogs.filter((m) =>
        mistakeStatusFilter === 'all' ? true : m.status === mistakeStatusFilter,
      ),
    [mistakeLogs, mistakeStatusFilter],
  );

  // Speedrun Studio: resolve active source safely if deck was deleted
  const effectiveStudioSourceId = useMemo<SpeedrunSourceId>(() => {
    if (studioSourceId.startsWith('deck:')) {
      const id = studioSourceId.slice(5);
      if (decks.some((d) => d.id === id)) return studioSourceId;
      if (decks[0]) return `deck:${decks[0].id}`;
      return 'notes-terms';
    }
    if (studioSourceId.startsWith('exam:')) {
      const id = studioSourceId.slice(5);
      if (tests.some((t) => t.id === id)) return studioSourceId;
      return decks[0] ? `deck:${decks[0].id}` : 'all-due';
    }
    return studioSourceId;
  }, [studioSourceId, decks, tests]);

  const assembledStudioPack = useMemo(
    () =>
      assembleSpeedrunMaterial({
        sourceId: effectiveStudioSourceId,
        todayYmd,
        decks,
        tests,
        notes,
        syllabi,
        mistakeLogs,
        lang,
      }),
    [effectiveStudioSourceId, todayYmd, decks, tests, notes, syllabi, mistakeLogs, lang],
  );

  const transformedStudioItems = useMemo(
    () => applySpeedrunRunOptions(assembledStudioPack.items, runOptions),
    [assembledStudioPack.items, runOptions],
  );

  const runOptionsKey = `${runOptions.filter}-${runOptions.order}-${runOptions.limit}-${runOptions.swapSides ? 'sw' : 'ns'}`;

  const activeRunControlCount =
    (runOptions.filter !== 'all' ? 1 : 0) +
    (runOptions.order !== 'smart' ? 1 : 0) +
    (runOptions.limit !== 0 ? 1 : 0) +
    (runOptions.swapSides ? 1 : 0) +
    (runOptions.strictTyping ? 1 : 0) +
    (runOptions.calmNoTimer ? 1 : 0);

  const allDeckFallbackPool = useMemo<SpeedrunItem[]>(
    () =>
      decks.flatMap((d) =>
        d.cards.map((c) => {
          const item = cardToSpeedrunItem(c, d);
          return runOptions.swapSides
            ? {
                ...item,
                front: item.back,
                back: item.front,
                distractors: undefined,
                cloze: undefined,
              }
            : item;
        }),
      ),
    [decks, runOptions.swapSides],
  );

  const upcomingTests = useMemo(
    () =>
      tests
        .filter((t) => t.date >= todayYmd)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [tests, todayYmd],
  );

  const handleCreateDeck = (e: FormEvent) => {
    e.preventDefault();
    const linked = tests.find((t) => t.id === newDeckTestId);
    const title = newDeckTitle.trim() || linked?.title || '';
    if (!title) return;
    const subject = (linked?.subject || newDeckSubject || 'Szkoła').trim();
    const created: FlashcardDeck = {
      id: `deck-${Date.now()}`,
      title,
      subject,
      linkedTestId: linked?.id,
      cards: [],
      updatedAt: new Date().toISOString(),
    };
    onSaveDecks([created, ...decks]);
    setSelectedDeckId(created.id);
    setQuizDeckId(created.id);
    setCreatingDeck(false);
    setNewDeckTitle('');
    setNewDeckTestId('');
  };

  const handleAddCard = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDeck || !cardFront.trim() || !cardBack.trim()) return;
    const nextCard: FlashcardItem = {
      id: `fc-${Date.now()}`,
      front: cardFront.trim(),
      back: cardBack.trim(),
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      nextReviewDate: todayYmd,
    };
    onSaveDecks(
      decks.map((d) =>
        d.id === selectedDeck.id
          ? { ...d, cards: [...d.cards, nextCard], updatedAt: new Date().toISOString() }
          : d,
      ),
    );
    setCardFront('');
    setCardBack('');
  };

  const toggleExpandCard = (card: FlashcardItem) => {
    if (expandedCardId === card.id) {
      setExpandedCardId(null);
      return;
    }
    setExpandedCardId(card.id);
    setEditFront(card.front);
    setEditBack(card.back);
    setEditHint(card.hint ?? '');
    setEditExplanation(card.explanation ?? '');
    setEditD0(card.distractors?.[0] ?? '');
    setEditD1(card.distractors?.[1] ?? '');
    setEditD2(card.distractors?.[2] ?? '');
    setEditCloze(card.cloze ?? '');
    setEditTfStatement(card.tfStatement ?? '');
    setEditTfIsTrue(card.tfIsTrue ?? true);
    setEditTopic(card.topic ?? '');
    setEditDifficulty(card.difficulty ?? '');
  };

  const handleSaveExpandedCard = (deckId: string, cardId: string) => {
    const cleanFront = editFront.trim();
    const cleanBack = editBack.trim();
    if (!cleanFront || !cleanBack) return;
    const distractors = [editD0, editD1, editD2]
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== cleanBack.toLowerCase());
    const cleanCloze = editCloze.trim();
    const cleanTf = editTfStatement.trim();

    onSaveDecks(
      decks.map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: d.cards.map((c) =>
                c.id === cardId
                  ? {
                      ...c,
                      front: cleanFront,
                      back: cleanBack,
                      hint: editHint.trim() || undefined,
                      explanation: editExplanation.trim() || undefined,
                      distractors: distractors.length > 0 ? distractors : undefined,
                      cloze: cleanCloze && /\{\{.+?\}\}/.test(cleanCloze) ? cleanCloze : undefined,
                      tfStatement: cleanTf || undefined,
                      tfIsTrue: cleanTf ? editTfIsTrue : undefined,
                      topic: editTopic.trim() || undefined,
                      difficulty: editDifficulty || undefined,
                    }
                  : c,
              ),
              updatedAt: new Date().toISOString(),
            }
          : d,
      ),
    );
    setExpandedCardId(null);
  };

  const handleDeleteCard = (deckId: string, cardId: string) => {
    if (expandedCardId === cardId) setExpandedCardId(null);
    onSaveDecks(
      decks.map((d) =>
        d.id === deckId
          ? { ...d, cards: d.cards.filter((c) => c.id !== cardId), updatedAt: new Date().toISOString() }
          : d,
      ),
    );
  };

  const handleDeleteDeck = (deckId: string) => {
    const next = decks.filter((d) => d.id !== deckId);
    onSaveDecks(next);
    if (selectedDeckId === deckId) {
      setSelectedDeckId(next[0]?.id ?? null);
    }
    if (drillingDeckId === deckId || savedSm2Checkpoint?.sourceKey === deckId) {
      setDrillingDeckId(null);
      setDrillQueue([]);
      clearQuizCheckpoint('sm2-drill');
      setSavedSm2Checkpoint(null);
    }
    if (quizDeckId === deckId) {
      setQuizDeckId(next[0]?.id ?? '');
      if (quizActive) {
        setQuizActive(false);
        setQuizFinished(false);
        setQuizQuestions([]);
      }
    }
    if (savedQuizCheckpoint?.sourceKey === deckId) {
      clearQuizCheckpoint('classic-quiz');
      setSavedQuizCheckpoint(null);
    }
  };

  const startDrill = (deck: FlashcardDeck, allCards = false) => {
    const due = allCards ? deck.cards : getDueCardsForDeck(deck, todayYmd);
    const pool = due.length > 0 ? due : deck.cards;
    if (pool.length === 0) return;
    clearQuizCheckpoint('sm2-drill');
    setSavedSm2Checkpoint(null);
    setDrillingDeckId(deck.id);
    setDrillQueue(pool.map((c) => c.id));
    setFlipped(false);
    setDrillCompletedCount(0);
  };

  const handleResumeSm2Drill = () => {
    if (!savedSm2Checkpoint) return;
    const p = savedSm2Checkpoint.payload;
    const targetDeck = decks.find((d) => d.id === p.deckId);
    if (!targetDeck) {
      clearQuizCheckpoint('sm2-drill');
      setSavedSm2Checkpoint(null);
      return;
    }
    const validIds = new Set(targetDeck.cards.map((c) => c.id));
    const filteredQueue = p.drillQueue.filter((id) => validIds.has(id));
    if (filteredQueue.length === 0) {
      clearQuizCheckpoint('sm2-drill');
      setSavedSm2Checkpoint(null);
      return;
    }
    setDrillingDeckId(targetDeck.id);
    setDrillQueue(filteredQueue);
    setDrillCompletedCount(p.drillCompletedCount);
    setFlipped(false);
  };

  // Auto-save SM-2 drill checkpoint whenever drilling
  useEffect(() => {
    if (drillingDeck && drillQueue.length > 0) {
      const total = drillCompletedCount + drillQueue.length;
      const saved = saveQuizCheckpoint<Sm2CheckpointPayload>({
        mode: 'sm2-drill',
        sourceKey: drillingDeck.id,
        sourceLabel: `${drillingDeck.subject}: ${drillingDeck.title}`,
        progressLabel: tr(
          lang,
          `Powtórzono ${drillCompletedCount}/${total}`,
          `Reviewed ${drillCompletedCount}/${total}`,
        ),
        payload: {
          deckId: drillingDeck.id,
          drillQueue,
          drillCompletedCount,
        },
      });
      if (saved) setSavedSm2Checkpoint(saved);
    }
  }, [drillingDeck, drillQueue, drillCompletedCount, lang]);

  const handleRateCard = (rating: Sm2Rating) => {
    if (!drillingDeck || !activeDrillCard) return;
    const updatedCard = applySm2Review(activeDrillCard, rating, todayYmd);
    onSaveDecks(
      decks.map((d) =>
        d.id === drillingDeck.id
          ? {
              ...d,
              cards: d.cards.map((c) => (c.id === updatedCard.id ? updatedCard : c)),
              updatedAt: new Date().toISOString(),
            }
          : d,
      ),
    );
    recordSpeedrunAnswer(rating !== 'again');
    bumpStats();

    const rest = drillQueue.slice(1);
    if (rating === 'again') {
      setDrillQueue([...rest, activeDrillCard.id]);
    } else {
      setDrillQueue(rest);
      setDrillCompletedCount((n) => n + 1);
      if (rest.length === 0) {
        clearQuizCheckpoint('sm2-drill');
        setSavedSm2Checkpoint(null);
        recordSpeedrunSessionComplete();
        bumpStats();
      }
    }
    setFlipped(false);
  };

  const openPackCreator = useCallback(
    (
      initialTab: PackCreatorInitialTab = 'self-ai',
      deckId: string | null = null,
      opts?: {
        noteId?: string | null;
        testId?: string | null;
        strictNotes?: boolean;
        appendStrategy?: SpeedrunAppendStrategy;
      },
    ) => {
      setPackCreatorTab(initialTab);
      setPackCreatorDeckId(deckId);
      setPackCreatorNoteId(opts?.noteId ?? null);
      setPackCreatorTestId(opts?.testId ?? null);
      setPackCreatorStrictNotes(Boolean(opts?.strictNotes));
      setPackCreatorAppendStrategy(opts?.appendStrategy ?? 'add-new');
      setPackCreatorOpen(true);
    },
    [],
  );

  // Consume external 1-click Speedrun launch requests (e.g. from Lesson Notes)
  useEffect(() => {
    if (!launchRequest) return;
    setMode('studio');
    openPackCreator(launchRequest.tab ?? 'self-ai', launchRequest.deckId ?? null, {
      noteId: launchRequest.noteId ?? null,
      testId: launchRequest.testId ?? null,
      strictNotes: launchRequest.strictNotes ?? false,
      appendStrategy: launchRequest.appendStrategy ?? 'add-new',
    });
    onConsumeLaunchRequest?.();
  }, [launchRequest, openPackCreator, onConsumeLaunchRequest]);

  const handleMarkSpeedrunResult = useCallback(
    (item: SpeedrunItem, mastered: boolean) => {
      if (!item.deckId || !item.cardId) return;
      onSaveDecks(
        decks.map((d) =>
          d.id === item.deckId
            ? {
                ...d,
                cards: d.cards.map((c) => {
                  if (c.id !== item.cardId) return c;
                  const reviewed = applySm2Review(c, mastered ? 'good' : 'again', todayYmd);
                  return {
                    ...reviewed,
                    masteryLevel: mastered ? 'mastered' : 'learning',
                  };
                }),
                updatedAt: new Date().toISOString(),
              }
            : d,
        ),
      );
    },
    [decks, onSaveDecks, todayYmd],
  );

  // --- QUIZ LOGIC ---
  const startQuiz = (targetDeck?: FlashcardDeck) => {
    const deckToUse = targetDeck ?? activeQuizDeck;
    if (!deckToUse || deckToUse.cards.length === 0) return;
    clearQuizCheckpoint('classic-quiz');
    setSavedQuizCheckpoint(null);
    const built = buildQuizFromDeck(deckToUse, decks, 20);
    if (built.length === 0) return;
    setQuizDeckId(deckToUse.id);
    setQuizQuestions(built);
    setQuizIndex(0);
    setQuizScore(0);
    setQuizActive(true);
    setQuizFinished(false);
    setQuizSelectedOption(null);
    setQuizTypedInput('');
    setQuizBlurtingInput('');
    setQuizRevealed(false);
    setQuizWasCorrect(null);
    setQuizMissedItems([]);
    setSavedMistakeKeys({});
  };

  const handleResumeClassicQuiz = () => {
    if (!savedQuizCheckpoint) return;
    const p = savedQuizCheckpoint.payload;
    setQuizDeckId(p.quizDeckId);
    setQuizFormat(p.quizFormat);
    setQuizQuestions(p.quizQuestions);
    setQuizIndex(p.quizIndex);
    setQuizScore(p.quizScore);
    setQuizMissedItems(p.quizMissedItems);
    setQuizSelectedOption(null);
    setQuizTypedInput('');
    setQuizBlurtingInput('');
    setQuizRevealed(false);
    setQuizWasCorrect(null);
    setQuizFinished(false);
    setQuizActive(true);
  };

  // Auto-save Classic Quiz checkpoint
  useEffect(() => {
    if (quizActive && quizQuestions.length > 0) {
      const nextIdx = quizRevealed ? quizIndex + 1 : quizIndex;
      if (nextIdx >= quizQuestions.length) {
        clearQuizCheckpoint('classic-quiz');
        setSavedQuizCheckpoint(null);
        return;
      }
      const accuracyPct =
        nextIdx > 0 ? Math.round((quizScore / nextIdx) * 100) : undefined;
      const saved = saveQuizCheckpoint<ClassicQuizCheckpointPayload>({
        mode: 'classic-quiz',
        sourceKey: quizDeckId,
        sourceLabel: activeQuizDeck
          ? `${activeQuizDeck.subject}: ${activeQuizDeck.title}`
          : tr(lang, 'Quiz', 'Quiz'),
        progressLabel: `${tr(lang, 'Pytanie', 'Q')} ${nextIdx + 1}/${quizQuestions.length}`,
        accuracyPct,
        payload: {
          quizDeckId,
          quizFormat,
          quizQuestions,
          quizIndex: nextIdx,
          quizScore,
          quizMissedItems,
        },
      });
      if (saved) setSavedQuizCheckpoint(saved);
    }
  }, [
    quizActive,
    quizQuestions,
    quizIndex,
    quizScore,
    quizMissedItems,
    quizRevealed,
    quizDeckId,
    quizFormat,
    activeQuizDeck,
    lang,
  ]);

  const currentQuestion = quizQuestions[quizIndex] ?? null;

  const submitMultipleChoice = (option: string) => {
    if (!currentQuestion || quizRevealed) return;
    const correct = option === currentQuestion.correctAnswer;
    setQuizSelectedOption(option);
    setQuizRevealed(true);
    setQuizWasCorrect(correct);
    recordSpeedrunAnswer(correct);
    bumpStats();
    if (correct) {
      setQuizScore((s) => s + 1);
    } else {
      setQuizMissedItems((prev) => [
        ...prev,
        {
          prompt: currentQuestion.prompt,
          correctAnswer: currentQuestion.correctAnswer,
          userAnswer: option,
        },
      ]);
    }
  };

  const submitTypedQuiz = (e: FormEvent) => {
    e.preventDefault();
    if (!currentQuestion || quizRevealed || !quizTypedInput.trim()) return;
    const correct = evaluateSpeedrunTypedAnswer(
      quizTypedInput,
      currentQuestion.correctAnswer,
      runOptions.strictTyping,
    );
    setQuizRevealed(true);
    setQuizWasCorrect(correct);
    recordSpeedrunAnswer(correct);
    bumpStats();
    if (correct) {
      setQuizScore((s) => s + 1);
    } else {
      setQuizMissedItems((prev) => [
        ...prev,
        {
          prompt: currentQuestion.prompt,
          correctAnswer: currentQuestion.correctAnswer,
          userAnswer: quizTypedInput.trim(),
        },
      ]);
    }
  };

  const gradeBlurtingSelf = (knewIt: boolean) => {
    if (!currentQuestion) return;
    setQuizWasCorrect(knewIt);
    recordSpeedrunAnswer(knewIt);
    bumpStats();
    if (knewIt) {
      setQuizScore((s) => s + 1);
    } else {
      setQuizMissedItems((prev) => [
        ...prev,
        {
          prompt: currentQuestion.prompt,
          correctAnswer: currentQuestion.correctAnswer,
          userAnswer: quizBlurtingInput.trim() || tr(lang, '(puste)', '(blank)'),
        },
      ]);
    }
    advanceQuizQuestion();
  };

  const advanceQuizQuestion = () => {
    if (quizIndex + 1 >= quizQuestions.length) {
      clearQuizCheckpoint('classic-quiz');
      setSavedQuizCheckpoint(null);
      recordSpeedrunSessionComplete();
      bumpStats();
      setQuizFinished(true);
      setQuizActive(false);
    } else {
      setQuizIndex((i) => i + 1);
      setQuizSelectedOption(null);
      setQuizTypedInput('');
      setQuizBlurtingInput('');
      setQuizRevealed(false);
      setQuizWasCorrect(null);
    }
  };

  const saveQuizMissToMistakeLog = (prompt: string, userAnswer: string, correctAnswer: string) => {
    const key = `${prompt}::${correctAnswer}`;
    if (savedMistakeKeys[key]) return;
    const entry: MistakeLogEntry = {
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: activeQuizDeck?.subject || 'Szkoła',
      linkedTestId: activeQuizDeck?.linkedTestId,
      prompt,
      mistakeNote: userAnswer
        ? tr(lang, `Moja odpowiedź: ${userAnswer}`, `My answer: ${userAnswer}`)
        : tr(lang, 'Wymaga powtórki z quizu', 'Missed in practice quiz'),
      correction: correctAnswer,
      status: 'review',
      createdAt: new Date().toISOString(),
    };
    onSaveMistakeLogs([entry, ...mistakeLogs]);
    setSavedMistakeKeys((prev) => ({ ...prev, [key]: true }));
  };

  // --- MISTAKE LOG LOGIC ---
  const handleAddMistake = (e: FormEvent) => {
    e.preventDefault();
    if (!mPrompt.trim() || !mCorrection.trim()) {
      setMError(
        tr(lang, 'Wpisz treść zadania/pytania oraz poprawne rozwiązanie.', 'Enter both the question and the correct solution.'),
      );
      return;
    }
    setMError(null);
    const created: MistakeLogEntry = {
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: mSubject.trim() || 'Matematyka',
      prompt: mPrompt.trim(),
      mistakeNote: mNote.trim() || tr(lang, 'Błąd ze sprawdzianu / zadania', 'Mistake from exam or homework'),
      correction: mCorrection.trim(),
      status: 'review',
      createdAt: new Date().toISOString(),
    };
    onSaveMistakeLogs([created, ...mistakeLogs]);
    setMPrompt('');
    setMNote('');
    setMCorrection('');
    setShowMistakeForm(false);
  };

  const startMistakeDrill = () => {
    const toReview = mistakeLogs.filter((m) => m.status === 'review');
    if (toReview.length === 0) return;
    setMistakeDrillQueue(toReview);
    setMistakeDrillRevealed(false);
  };

  const handleRateMistakeDrill = (mastered: boolean) => {
    const current = mistakeDrillQueue[0];
    if (!current) return;
    if (mastered) {
      onSaveMistakeLogs(
        mistakeLogs.map((m) =>
          m.id === current.id
            ? { ...m, status: 'mastered', lastReviewedAt: new Date().toISOString() }
            : m,
        ),
      );
      setMistakeDrillQueue((q) => q.slice(1));
    } else {
      setMistakeDrillQueue((q) => [...q.slice(1), current]);
    }
    setMistakeDrillRevealed(false);
  };

  // Active SM-2 Drill View
  if (drillingDeck) {
    return (
      <section className="max-w-2xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate">
              {drillingDeck.subject}: {drillingDeck.title}
            </h2>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Pozostało', 'Remaining')}: {drillQueue.length} ·{' '}
              {tr(lang, 'Ukończono', 'Done')}: {drillCompletedCount}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSavedSm2Checkpoint(loadQuizCheckpoint<Sm2CheckpointPayload>('sm2-drill'));
              setDrillingDeckId(null);
              setDrillQueue([]);
            }}
            className="min-h-[40px] px-3 text-xs font-semibold text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-zinc-800 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            {drillQueue.length > 0 ? tr(lang, 'Zapisz i wyjdź', 'Save & Exit') : tr(lang, 'Zakończ', 'Finish')}
          </button>
        </div>

        {!activeDrillCard ? (
          <div className="py-10 text-center space-y-3">
            <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
              {tr(lang, 'Świetna robota! Zestaw powtórzony.', 'All caught up! Deck reviewed.')}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Algorytm SM-2 zaplanował kolejne powtórki dokładnie zanim zapomnisz.',
                'SM-2 spaced repetition scheduled your next reviews right before you forget.',
              )}
            </p>
            <button
              type="button"
              onClick={() => setDrillingDeckId(null)}
              className="min-h-[44px] px-5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
            >
              {tr(lang, 'Wróć do zestawów', 'Back to Decks')}
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setFlipped((v) => !v)}
              className="w-full min-h-[220px] p-6 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 transition-colors flex flex-col items-center justify-center text-center gap-3"
            >
              <span className="text-xs font-medium text-slate-400 dark:text-zinc-500">
                {flipped
                  ? tr(lang, 'Odpowiedź', 'Answer')
                  : tr(lang, 'Pytanie · Stuknij, aby odwrócić', 'Question · Tap to reveal')}
              </span>
              <p className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-zinc-50 leading-relaxed whitespace-pre-wrap">
                {flipped ? activeDrillCard.back : activeDrillCard.front}
              </p>
              <RotateCw className="h-4 w-4 text-slate-400 mt-2" />
            </button>

            {flipped ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['again', tr(lang, 'Powtórz', 'Again'), 'bg-rose-600 hover:bg-rose-500 text-white'],
                    ['hard', tr(lang, 'Trudne', 'Hard'), 'bg-amber-600 hover:bg-amber-500 text-white'],
                    ['good', tr(lang, 'Dobrze', 'Good'), 'bg-blue-600 hover:bg-blue-500 text-white'],
                    ['easy', tr(lang, 'Łatwe', 'Easy'), 'bg-emerald-600 hover:bg-emerald-500 text-white'],
                  ] as Array<[Sm2Rating, string, string]>
                ).map(([rating, label, cls]) => (
                  <button
                    key={rating}
                    type="button"
                    onClick={() => handleRateCard(rating)}
                    className={`min-h-[48px] px-3 rounded-xl text-xs font-semibold transition-colors ${cls}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="w-full min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
              >
                {tr(lang, 'Pokaż odpowiedź', 'Show Answer')}
              </button>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Workspace Switcher: Speedrun Studio | Exam Sprint | Decks & SM-2 | Quiz & Blurting | Mistake Log */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={tr(lang, 'Tryby powtórek', 'Recall modes')}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-1 overflow-x-auto no-scrollbar max-w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'studio'}
            onClick={() => setMode('studio')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'studio'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Rocket className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{tr(lang, 'Speedrun Studio', 'Speedrun Studio')}</span>
          </button>
          {isStudyFeatureUnlocked('exam-cram-sprint') && (
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'sprint'}
              onClick={() => setMode('sprint')}
              className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'sprint'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>{tr(lang, 'Sprint przed sprawdzianem', 'Exam Sprint')}</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'sm2'}
            onClick={() => setMode('sm2')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'sm2'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Zestawy i SM-2', 'Decks & SM-2')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quiz'}
            onClick={() => setMode('quiz')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'quiz'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Brain className="w-3.5 h-3.5 shrink-0" />
            <span>{tr(lang, 'Quiz i Blurting', 'Quiz & Blurting')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'mistakes'}
            onClick={() => setMode('mistakes')}
            className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'mistakes'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {tr(lang, 'Zeszyt błędów', 'Mistake Log')}
              {unmasteredMistakesCount > 0 ? ` (${unmasteredMistakesCount})` : ''}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            openPackCreator(
              'self-ai',
              effectiveStudioSourceId.startsWith('deck:')
                ? effectiveStudioSourceId.slice(5)
                : selectedDeck?.id ?? null,
            )
          }
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{tr(lang, '+ Generuj / Importuj (20–75+)', '+ Generate / Import (20–75+)')}</span>
        </button>
      </div>

      {/* MODE 0: SPEEDRUN LEARNING STUDIO */}
      {mode === 'studio' && (
        <div className="space-y-5">
          {/* Unified Material Source Bar + 5-Mode Speedrun Picker */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="speedrun-source-select"
                    className="text-xs font-semibold text-slate-600 dark:text-zinc-400 shrink-0"
                  >
                    {tr(lang, 'Materiał do nauki:', 'Study material:')}
                  </label>
                  <select
                    id="speedrun-source-select"
                    value={effectiveStudioSourceId}
                    onChange={(e) => setStudioSourceId(e.target.value as SpeedrunSourceId)}
                    className="flex-1 min-w-[220px] max-w-md min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-blue-500"
                  >
                    {decks.length > 0 && (
                      <optgroup label={tr(lang, 'Zestawy fiszek', 'Flashcard Decks')}>
                        {decks.map((d) => (
                          <option key={d.id} value={`deck:${d.id}`}>
                            {d.subject}: {d.title} ({d.cards.length})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {upcomingTests.length > 0 && (
                      <optgroup label={tr(lang, 'Nadchodzące sprawdziany (auto-pakiet)', 'Upcoming Exams (auto-pack)')}>
                        {upcomingTests.map((t) => (
                          <option key={t.id} value={`exam:${t.id}`}>
                            {tr(lang, 'Sprawdzian', 'Exam')}: {t.subject} — {t.title} ({t.date})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={tr(lang, 'Inteligentne źródła', 'Smart Sources')}>
                      <option value="all-due">
                        {tr(lang, 'Wszystkie zaległe fiszki (SM-2)', 'All Due Cards (SM-2)')}
                      </option>
                      <option value="notes-terms">
                        {tr(lang, 'Pojęcia z notatek z lekcji', 'Terms from Lesson Notes')}
                      </option>
                      <option value="mistakes">
                        {tr(lang, 'Aktywny Zeszyt błędów', 'Active Mistake Log')}
                      </option>
                    </optgroup>
                  </select>
                </div>

                {/* Unboxed mastery + active run + lifetime stats summary */}
                <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                  <strong className="text-slate-900 dark:text-zinc-100">
                    {transformedStudioItems.length}
                  </strong>
                  {transformedStudioItems.length !== assembledStudioPack.items.length
                    ? `/${assembledStudioPack.items.length}`
                    : ''}{' '}
                  {tr(lang, 'aktywnych', 'active')} ·{' '}
                  {tr(lang, 'Nowe', 'New')} {assembledStudioPack.mastery.newCount} ·{' '}
                  {tr(lang, 'W trakcie', 'Learning')} {assembledStudioPack.mastery.learningCount} ·{' '}
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {tr(lang, 'Opanowane', 'Mastered')} {assembledStudioPack.mastery.masteredCount}
                  </span>
                  {runOptions.swapSides && (
                    <span className="text-blue-600 dark:text-blue-400 font-semibold">
                      {' '}· {tr(lang, 'Odwrócone strony', 'Swapped')}
                    </span>
                  )}
                  {lifetimeStats.totalAnswered > 0 && (
                    <span>
                      {' '}· {tr(lang, 'Łącznie', 'Total')} {lifetimeStats.totalAnswered} (
                      {Math.round(
                        (lifetimeStats.totalCorrect / Math.max(1, lifetimeStats.totalAnswered)) * 100,
                      )}
                      %{lifetimeStats.bestStreak >= 2 ? ` · ${lifetimeStats.bestStreak}x` : ''})
                    </span>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowRunOptions((v) => !v)}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                    showRunOptions || activeRunControlCount > 0
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:border-blue-500'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {tr(lang, 'Opcje rundy', 'Run Options')}
                    {activeRunControlCount > 0 ? ` (${activeRunControlCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openPackCreator(
                      'bulk',
                      effectiveStudioSourceId.startsWith('deck:')
                        ? effectiveStudioSourceId.slice(5)
                        : null,
                    )
                  }
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-blue-500 whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
                  <span>{tr(lang, 'Wklej Quizlet / Listę', 'Paste Quizlet / List')}</span>
                </button>
              </div>
            </div>

            {/* Collapsible Run Controls Strip */}
            {showRunOptions && (
              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Filtr kart', 'Card filter')}
                  </label>
                  <select
                    value={runOptions.filter}
                    onChange={(e) => updateRunOptions({ filter: e.target.value as SpeedrunRunFilter })}
                    className="w-full min-h-[38px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-900 dark:text-zinc-100"
                  >
                    <option value="all">{tr(lang, 'Wszystkie karty', 'All items')}</option>
                    <option value="unmastered">{tr(lang, 'Tylko nieopanowane', 'Unmastered only')}</option>
                    <option value="weak-first">{tr(lang, 'Najsłabsze najpierw', 'Weakest first')}</option>
                    <option value="hard-only">{tr(lang, 'Tylko trudne / błędy', 'Hard & mistakes only')}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Kolejność', 'Card order')}
                  </label>
                  <select
                    value={runOptions.order}
                    onChange={(e) => updateRunOptions({ order: e.target.value as SpeedrunRunOrder })}
                    className="w-full min-h-[38px] px-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-900 dark:text-zinc-100"
                  >
                    <option value="smart">{tr(lang, 'Inteligentna (błędy -> nowe)', 'Smart priority')}</option>
                    <option value="shuffled">{tr(lang, 'Losowa (tasowanie)', 'Shuffled')}</option>
                    <option value="original">{tr(lang, 'Oryginalna kolejność', 'Original order')}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <span className="block font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Limit sesji', 'Session cap')}
                  </span>
                  <div className="grid grid-cols-4 gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    {([10, 20, 35, 0] as const).map((cap) => (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => updateRunOptions({ limit: cap })}
                        className={`min-h-[34px] rounded-lg font-mono font-bold transition-colors ${
                          runOptions.limit === cap
                            ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      >
                        {cap === 0 ? tr(lang, 'Max', 'All') : cap}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block font-semibold text-slate-600 dark:text-zinc-400">
                    {tr(lang, 'Szybkie przełączniki', 'Quick toggles')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateRunOptions({ swapSides: !runOptions.swapSides })}
                      className={`min-h-[34px] px-2.5 rounded-lg border font-semibold inline-flex items-center gap-1 transition-colors ${
                        runOptions.swapSides
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>{tr(lang, 'Przód↔Tył', 'Swap')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRunOptions({ strictTyping: !runOptions.strictTyping })}
                      className={`min-h-[34px] px-2.5 rounded-lg border font-semibold transition-colors ${
                        runOptions.strictTyping
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {tr(lang, 'Ścisłe znaki', 'Strict typing')}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRunOptions({ calmNoTimer: !runOptions.calmNoTimer })}
                      className={`min-h-[34px] px-2.5 rounded-lg border font-semibold transition-colors ${
                        runOptions.calmNoTimer
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {tr(lang, 'Bez timera', 'No timer')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 5-Mode Speedrun Drill Picker */}
            <div
              role="tablist"
              aria-label={tr(lang, 'Tryby speedrunu', 'Speedrun learning modes')}
              className="grid grid-cols-2 sm:grid-cols-5 gap-2"
            >
              {(
                [
                  [
                    'adaptive',
                    'adaptive-learn',
                    Brain,
                    tr(lang, 'Adaptacyjny', 'Adaptive Learn'),
                    tr(lang, 'Rundy do 100%', 'Mastery loop'),
                  ],
                  [
                    'match',
                    'match-grid',
                    Grid2x2,
                    tr(lang, 'Siatka Par', 'Rapid Match'),
                    tr(lang, '4×3 / 4×4 na czas', 'Timed grid'),
                  ],
                  [
                    'blitz',
                    'cloze-tf-blitz',
                    TextCursorInput,
                    tr(lang, 'Luki i P/F', 'Cloze & T/F'),
                    tr(lang, 'Pułapki i luki', 'Traps & blanks'),
                  ],
                  [
                    'cram',
                    'lightning-cram',
                    Zap,
                    tr(lang, 'Lightning Cram', 'Lightning Cram'),
                    tr(lang, '60s/90s combo', '60s/90s combo'),
                  ],
                  [
                    'oral',
                    'audio-oral-drill',
                    Headphones,
                    tr(lang, 'Trening Audio', 'Audio Oral'),
                    tr(lang, 'Lektor na głos', 'Hands-free TTS'),
                  ],
                ] as Array<[StudioDrillMode, StudyFeatureId, typeof Brain, string, string]>
              )
                .filter(([, featureId]) => isStudyFeatureUnlocked(featureId))
                .map(([id, , Icon, label, sub]) => {
                  const active = studioMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStudioMode(id)}
                      className={`min-h-[54px] px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-slate-900 dark:text-zinc-50'
                          : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950/60 text-slate-700 dark:text-zinc-300 hover:border-blue-500/60'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                          {sub}
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>

          {/* Active Speedrun Studio Drill Panel */}
          {studioMode === 'adaptive' && (
            <AdaptiveLearnPanel
              key={`adaptive-${effectiveStudioSourceId}-${runOptionsKey}`}
              lang={lang}
              sourceKey={effectiveStudioSourceId}
              sourceLabel={assembledStudioPack.sourceLabel}
              items={transformedStudioItems}
              fallbackPool={allDeckFallbackPool}
              mistakeLogs={mistakeLogs}
              strictTyping={runOptions.strictTyping}
              onSaveMistakeLogs={onSaveMistakeLogs}
              onMarkItemResult={handleMarkSpeedrunResult}
              onOpenPackCreator={() => openPackCreator('self-ai', selectedDeck?.id ?? null)}
              onStatsChange={bumpStats}
            />
          )}

          {studioMode === 'match' && (
            <RapidMatchGridPanel
              key={`match-${effectiveStudioSourceId}-${runOptionsKey}`}
              lang={lang}
              sourceKey={effectiveStudioSourceId}
              sourceLabel={assembledStudioPack.sourceLabel}
              items={transformedStudioItems}
              calmNoTimer={runOptions.calmNoTimer}
              onOpenPackCreator={() => openPackCreator('self-ai', selectedDeck?.id ?? null)}
              onStatsChange={bumpStats}
            />
          )}

          {studioMode === 'blitz' && (
            <ClozeTrueFalseBlitzPanel
              key={`blitz-${effectiveStudioSourceId}-${runOptionsKey}`}
              lang={lang}
              sourceKey={effectiveStudioSourceId}
              sourceLabel={assembledStudioPack.sourceLabel}
              items={transformedStudioItems}
              fallbackPool={allDeckFallbackPool}
              mistakeLogs={mistakeLogs}
              strictTyping={runOptions.strictTyping}
              onSaveMistakeLogs={onSaveMistakeLogs}
              onOpenPackCreator={() => openPackCreator('self-ai', selectedDeck?.id ?? null)}
              onStatsChange={bumpStats}
            />
          )}

          {studioMode === 'cram' && (
            <LightningCramPanel
              lang={lang}
              todayYmd={todayYmd}
              decks={decks}
              tests={tests}
              notes={notes}
              mistakeLogs={mistakeLogs}
              onSaveMistakeLogs={onSaveMistakeLogs}
            />
          )}

          {studioMode === 'oral' && (
            <AudioOralDrillPanel
              key={`oral-${effectiveStudioSourceId}-${runOptionsKey}`}
              lang={lang}
              sourceKey={effectiveStudioSourceId}
              sourceLabel={assembledStudioPack.sourceLabel}
              items={transformedStudioItems}
              onMarkItemResult={handleMarkSpeedrunResult}
              onOpenPackCreator={() => openPackCreator('self-ai', selectedDeck?.id ?? null)}
              onStatsChange={bumpStats}
            />
          )}
        </div>
      )}

      {/* MODE: NIGHT-BEFORE EXAM CRAM SPRINT */}
      {mode === 'sprint' && (
        <ExamCramSprintPanel
          lang={lang}
          todayYmd={todayYmd}
          tests={tests}
          decks={decks}
          notes={notes}
          syllabi={syllabi}
          mistakeLogs={mistakeLogs}
          fallbackPool={allDeckFallbackPool}
          strictTyping={runOptions.strictTyping}
          onSaveMistakeLogs={onSaveMistakeLogs}
          onMarkItemResult={handleMarkSpeedrunResult}
          onOpenPackCreatorForTest={(testId) =>
            openPackCreator('self-ai', null, { testId })
          }
          onStatsChange={bumpStats}
        />
      )}

      {/* MODE 1: SM-2 FLASHCARDS */}
      {mode === 'sm2' && (
        <div className="space-y-4">
          {savedSm2Checkpoint && decks.some((d) => d.id === savedSm2Checkpoint.payload.deckId) && (
            <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                  {tr(lang, 'Zapisana powtórka SM-2', 'Saved SM-2 session')} ·{' '}
                  <span className="font-semibold">{savedSm2Checkpoint.sourceLabel}</span>
                </div>
                <div className="text-xs text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                  {savedSm2Checkpoint.progressLabel} · {formatCheckpointAge(savedSm2Checkpoint.savedAt, lang)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    clearQuizCheckpoint('sm2-drill');
                    setSavedSm2Checkpoint(null);
                  }}
                  className="px-3 min-h-[38px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  {tr(lang, 'Odrzuć', 'Discard')}
                </button>
                <button
                  type="button"
                  onClick={handleResumeSm2Drill}
                  className="px-4 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{tr(lang, 'Wznów powtórkę', 'Resume Drill')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Deck Directory */}
            <section className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, `Zestawy fiszek (${decks.length})`, `Flashcard Decks (${decks.length})`)}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Powtórki SM-2 działają całkowicie offline', 'SM-2 spaced repetition, 100% offline')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openPackCreator('self-ai', selectedDeck?.id ?? null)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{tr(lang, 'AI (20–75+)', 'AI (20–75+)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openPackCreator('bulk', selectedDeck?.id ?? null)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
                  <span>{tr(lang, 'Quizlet', 'Quizlet')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingDeck((v) => !v)}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr(lang, 'Nowy', 'New')}</span>
                </button>
              </div>
            </div>

            {creatingDeck && (
              <form
                onSubmit={handleCreateDeck}
                className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2.5"
              >
                <input
                  type="text"
                  value={newDeckTitle}
                  onChange={(e) => setNewDeckTitle(e.target.value)}
                  placeholder={tr(lang, 'Nazwa zestawu (np. Funkcja kwadratowa)', 'Deck title (e.g. Cell Biology)')}
                  className="w-full min-h-[42px] px-3 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newDeckSubject}
                    onChange={(e) => setNewDeckSubject(e.target.value)}
                    placeholder={tr(lang, 'Przedmiot', 'Subject')}
                    className="min-h-[42px] px-3 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                  />
                  <select
                    value={newDeckTestId}
                    onChange={(e) => setNewDeckTestId(e.target.value)}
                    className="min-h-[42px] px-2.5 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                  >
                    <option value="">{tr(lang, 'Bez sprawdzianu', 'No linked exam')}</option>
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.subject}: {t.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingDeck(false)}
                    className="px-3 min-h-[38px] text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-zinc-100"
                  >
                    {tr(lang, 'Anuluj', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    className="px-4 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
                  >
                    {tr(lang, 'Zapisz zestaw', 'Save Deck')}
                  </button>
                </div>
              </form>
            )}

            {decks.length === 0 ? (
              <div className="py-8 text-center space-y-2 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl px-4">
                <Layers className="h-5 w-5 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Dodaj pierwszy zestaw fiszek ręcznie lub wklej go ze swojego bezpłatnego AI.',
                    'Create your first flashcard deck manually or paste one from your own free AI chat.',
                  )}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
                {decks.map((deck) => {
                  const dueCount = getDueCardsForDeck(deck, todayYmd).length;
                  const active = selectedDeck?.id === deck.id;
                  return (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => setSelectedDeckId(deck.id)}
                      className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                        active
                          ? 'bg-blue-50/70 dark:bg-blue-950/35'
                          : 'bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {deck.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                          {deck.subject} ·{' '}
                          <span className="font-mono tabular-nums">{deck.cards.length}</span>{' '}
                          {tr(lang, 'kart', 'cards')}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          dueCount > 0
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {dueCount > 0
                          ? tr(lang, `${dueCount} do powtórki`, `${dueCount} due`)
                          : tr(lang, 'Gotowe', 'Done')}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Selected Deck Editor & Actions */}
          <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
            {!selectedDeck ? (
              <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Wybierz lub utwórz zestaw po lewej stronie.', 'Select or create a deck on the left.')}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-zinc-800">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                      {selectedDeck.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      {selectedDeck.subject} ·{' '}
                      <span className="font-mono tabular-nums">{selectedDeck.cards.length}</span>{' '}
                      {tr(lang, 'fiszek', 'cards')} ·{' '}
                      <span className="font-mono tabular-nums">
                        {getDueCardsForDeck(selectedDeck, todayYmd).length}
                      </span>{' '}
                      {tr(lang, 'na dziś', 'due today')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedDeck.cards.length === 0}
                      onClick={() => startDrill(selectedDeck)}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{tr(lang, 'Ucz się teraz', 'Study Now')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedDeck.cards.length === 0}
                      onClick={() => {
                        setStudioSourceId(`deck:${selectedDeck.id}`);
                        setMode('studio');
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 disabled:opacity-40 rounded-xl whitespace-nowrap"
                    >
                      <Rocket className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{tr(lang, 'Speedrun', 'Speedrun')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openPackCreator('self-ai', selectedDeck.id, { appendStrategy: 'add-new' })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{tr(lang, '+ Dogeneruj', '+ Expand AI')}</span>
                    </button>
                    {selectedDeck.cards.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          openPackCreator('self-ai', selectedDeck.id, {
                            appendStrategy: 'enrich-existing',
                          })
                        }
                        className="inline-flex items-center gap-1.5 min-h-[42px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
                      >
                        <Wand2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        <span>{tr(lang, 'Wzbogać fiszki', 'Enrich Cards')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={selectedDeck.cards.length === 0}
                      onClick={() =>
                        onSharePack({
                          v: 1,
                          kind: 'flashcards',
                          title: selectedDeck.title,
                          subject: selectedDeck.subject,
                          cards: selectedDeck.cards.slice(0, 45).map((c) => ({ f: c.front, b: c.back })),
                        })
                      }
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 disabled:opacity-40 rounded-xl whitespace-nowrap"
                    >
                      <QrCode className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{tr(lang, 'Udostępnij QR', 'Share QR')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDeck(selectedDeck.id)}
                      aria-label={tr(lang, 'Usuń zestaw', 'Delete deck')}
                      className="min-h-[42px] min-w-[42px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-xl border border-slate-200 dark:border-zinc-800"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Fast Add Card Row */}
                <form onSubmit={handleAddCard} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={cardFront}
                    onChange={(e) => setCardFront(e.target.value)}
                    placeholder={tr(lang, 'Przód (pytanie / pojęcie)', 'Front (question / term)')}
                    className="sm:col-span-5 min-h-[44px] px-3.5 text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    value={cardBack}
                    onChange={(e) => setCardBack(e.target.value)}
                    placeholder={tr(lang, 'Tył (odpowiedź / wzór)', 'Back (answer / definition)')}
                    className="sm:col-span-5 min-h-[44px] px-3.5 text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={!cardFront.trim() || !cardBack.trim()}
                    className="sm:col-span-2 min-h-[44px] px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl whitespace-nowrap"
                  >
                    + {tr(lang, 'Dodaj', 'Add')}
                  </button>
                </form>

                {selectedDeck.cards.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-6 text-center">
                    {tr(lang, 'Dodaj pierwszą fiszkę powyżej.', 'Add your first flashcard above.')}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {selectedDeck.cards.map((card) => {
                      const isExpanded = expandedCardId === card.id;
                      const richMarkers: string[] = [];
                      if (card.distractors?.length) {
                        richMarkers.push(
                          tr(lang, `${card.distractors.length} zmyłki`, `${card.distractors.length} distractors`),
                        );
                      }
                      if (card.cloze) richMarkers.push('Cloze');
                      if (card.tfStatement) richMarkers.push(tr(lang, 'P/F', 'T/F'));
                      if (card.hint) richMarkers.push(tr(lang, 'Podpowiedź', 'Hint'));
                      if (card.difficulty) richMarkers.push(card.difficulty);

                      return (
                        <div key={card.id} className="py-3 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleExpandCard(card)}
                              className="flex-1 min-w-0 text-left space-y-0.5 group"
                            >
                              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                {card.front}
                              </div>
                              <div className="text-xs text-slate-600 dark:text-zinc-400">
                                {card.back}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-zinc-500">
                                {tr(lang, 'Powtórka:', 'Next:')} {card.nextReviewDate} ·{' '}
                                {card.intervalDays}d
                                {richMarkers.length > 0 ? ` · ${richMarkers.join(' · ')}` : ''}
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleExpandCard(card)}
                                aria-label={
                                  isExpanded
                                    ? tr(lang, 'Zwiń fiszkę', 'Collapse card')
                                    : tr(lang, 'Rozwiń i edytuj fiszkę', 'Expand & edit card')
                                }
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCard(selectedDeck.id, card.id)}
                                aria-label={tr(lang, 'Usuń fiszkę', 'Delete card')}
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Inline Expanded Flashcard Editor */}
                          {isExpanded && (
                            <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-3 text-xs">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Przód (pytanie)', 'Front (question)')}
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editFront}
                                    onChange={(e) => setEditFront(e.target.value)}
                                    className="w-full p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Tył (odpowiedź)', 'Back (answer)')}
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={editBack}
                                    onChange={(e) => setEditBack(e.target.value)}
                                    className="w-full p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Podpowiedź (opcjonalna)', 'Hint (optional)')}
                                  </label>
                                  <input
                                    type="text"
                                    value={editHint}
                                    onChange={(e) => setEditHint(e.target.value)}
                                    className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Wyjaśnienie (po odpowiedzi)', 'Explanation (after reveal)')}
                                  </label>
                                  <input
                                    type="text"
                                    value={editExplanation}
                                    onChange={(e) => setEditExplanation(e.target.value)}
                                    className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                              </div>

                              <div className="space-y-1">
                                <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                  {tr(lang, '3 błędne opcje do ABCD (dystraktory)', '3 MC distractors (wrong options)')}
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <input
                                    type="text"
                                    value={editD0}
                                    onChange={(e) => setEditD0(e.target.value)}
                                    placeholder={tr(lang, 'Zmyłka 1', 'Distractor 1')}
                                    className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                  <input
                                    type="text"
                                    value={editD1}
                                    onChange={(e) => setEditD1(e.target.value)}
                                    placeholder={tr(lang, 'Zmyłka 2', 'Distractor 2')}
                                    className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                  <input
                                    type="text"
                                    value={editD2}
                                    onChange={(e) => setEditD2(e.target.value)}
                                    placeholder={tr(lang, 'Zmyłka 3', 'Distractor 3')}
                                    className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Zdanie z luką {{słowo}} (Cloze)', 'Cloze sentence with {{blank}}')}
                                  </label>
                                  <input
                                    type="text"
                                    value={editCloze}
                                    onChange={(e) => setEditCloze(e.target.value)}
                                    placeholder={tr(lang, 'np. Bitwa pod Grunwaldem odbyła się w {{1410}} r.', 'e.g. Mitochondria produce {{ATP}} energy.')}
                                    className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block font-semibold text-slate-600 dark:text-zinc-400">
                                    {tr(lang, 'Stwierdzenie Prawda / Fałsz', 'True / False statement')}
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editTfStatement}
                                      onChange={(e) => setEditTfStatement(e.target.value)}
                                      placeholder={tr(lang, 'Zdanie do trybu P/F', 'Statement for T/F Blitz')}
                                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setEditTfIsTrue((v) => !v)}
                                      className={`min-h-[38px] px-2.5 rounded-xl border font-bold whitespace-nowrap ${
                                        editTfIsTrue
                                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                          : 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                      }`}
                                    >
                                      {editTfIsTrue ? tr(lang, 'Prawda', 'True') : tr(lang, 'Fałsz', 'False')}
                                    </button>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={editTopic}
                                    onChange={(e) => setEditTopic(e.target.value)}
                                    placeholder={tr(lang, 'Podtemat', 'Subtopic')}
                                    className="w-36 min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-900 dark:text-zinc-100"
                                  />
                                  <select
                                    value={editDifficulty}
                                    onChange={(e) =>
                                      setEditDifficulty(e.target.value as CardDifficulty | '')
                                    }
                                    className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-800 dark:text-zinc-200"
                                  >
                                    <option value="">{tr(lang, 'Trudność: auto', 'Difficulty: auto')}</option>
                                    <option value="easy">{tr(lang, 'Łatwe', 'Easy')}</option>
                                    <option value="medium">{tr(lang, 'Średnie', 'Medium')}</option>
                                    <option value="hard">{tr(lang, 'Trudne', 'Hard')}</option>
                                  </select>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedCardId(null)}
                                    className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                                  >
                                    {tr(lang, 'Anuluj', 'Cancel')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!editFront.trim() || !editBack.trim()}
                                    onClick={() => handleSaveExpandedCard(selectedDeck.id, card.id)}
                                    className="min-h-[36px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold"
                                  >
                                    {tr(lang, 'Zapisz fiszkę', 'Save Card')}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
          </div>
        </div>
      )}

      {/* MODE 2: PRACTICE QUIZ (MULTIPLE CHOICE / TYPED / BLURTING) */}
      {mode === 'quiz' && (
        <section className="max-w-3xl mx-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
          {!quizActive && !quizFinished && (
            <div className="space-y-5">
              {savedQuizCheckpoint && (
                <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-bold text-blue-800 dark:text-blue-200">
                      {tr(lang, 'Zapisany quiz w toku', 'Saved quiz in progress')} ·{' '}
                      <span className="font-semibold">{savedQuizCheckpoint.sourceLabel}</span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                      {savedQuizCheckpoint.progressLabel}
                      {savedQuizCheckpoint.accuracyPct !== undefined
                        ? ` · ${savedQuizCheckpoint.accuracyPct}%`
                        : ''}
                      {` · ${formatCheckpointAge(savedQuizCheckpoint.savedAt, lang)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        clearQuizCheckpoint('classic-quiz');
                        setSavedQuizCheckpoint(null);
                      }}
                      className="px-3 min-h-[38px] rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                    >
                      {tr(lang, 'Od nowa', 'Start Fresh')}
                    </button>
                    <button
                      type="button"
                      onClick={handleResumeClassicQuiz}
                      className="px-4 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Wznów', 'Resume')}</span>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, 'Offline Tryb Quizu', 'Offline Practice Quiz')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {tr(
                    lang,
                    'Sprawdź wiedzę z dowolnego zestawu fiszek przed kartkówką. Błędne odpowiedzi wyślesz 1 kliknięciem do Zeszytu błędów.',
                    'Test yourself on any flashcard deck before an exam. Save missed questions straight to your Mistake Log.',
                  )}
                </p>
              </div>

              {decks.filter((d) => d.cards.length > 0).length === 0 ? (
                <div className="py-8 text-center space-y-2 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl px-4">
                  <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Najpierw dodaj zestaw fiszek z przynajmniej 1 kartą.', 'Create a flashcard deck with at least 1 card first.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMode('sm2')}
                    className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Przejdź do fiszek', 'Go to Flashcards')}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Wybierz zestaw fiszek', 'Choose flashcard deck')}
                    </label>
                    <select
                      value={activeQuizDeck?.id ?? ''}
                      onChange={(e) => setQuizDeckId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                    >
                      {decks
                        .filter((d) => d.cards.length > 0)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.subject}: {d.title} ({d.cards.length})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Format sprawdzianu', 'Quiz format')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          [
                            'mc',
                            tr(lang, 'Wybór A / B / C / D', 'Multiple Choice'),
                            tr(lang, 'Automatyczne dystraktory', 'Smart distractors'),
                          ],
                          [
                            'typed',
                            tr(lang, 'Wpisywanie odpowiedzi', 'Typed Answer'),
                            tr(lang, 'Toleruje polskie znaki', 'Accent-tolerant check'),
                          ],
                          [
                            'blurting',
                            tr(lang, 'Metoda Blurting / Feynman', 'Blurting / Feynman'),
                            tr(lang, 'Napisz z pamięci i porównaj', 'Recall blank sheet & compare'),
                          ],
                        ] as Array<[QuizFormat, string, string]>
                      ).map(([fmt, title, sub]) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setQuizFormat(fmt)}
                          className={`p-3 rounded-xl border text-left transition-colors ${
                            quizFormat === fmt
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                              : 'border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                            {title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {sub}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => startQuiz()}
                    className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4" />
                    <span>{tr(lang, 'Rozpocznij quiz', 'Start Quiz')}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Active Quiz Question */}
          {quizActive && currentQuestion && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-zinc-800">
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Pytanie', 'Question')} {quizIndex + 1}/{quizQuestions.length} ·{' '}
                  {tr(lang, 'Wynik', 'Score')}: {quizScore}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSavedQuizCheckpoint(
                      loadQuizCheckpoint<ClassicQuizCheckpointPayload>('classic-quiz'),
                    );
                    setQuizActive(false);
                    setQuizFinished(false);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                >
                  {tr(lang, 'Zapisz i wyjdź', 'Save & Exit')}
                </button>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <div className="text-xs text-slate-400 dark:text-zinc-500 mb-1">
                  {activeQuizDeck?.subject} · {activeQuizDeck?.title}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-zinc-50 whitespace-pre-wrap">
                  {currentQuestion.prompt}
                </div>
              </div>

              {quizFormat === 'mc' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {currentQuestion.options.map((opt, idx) => {
                    const isCorrectOpt = opt === currentQuestion.correctAnswer;
                    const isPicked = quizSelectedOption === opt;
                    let cls =
                      'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-blue-500 text-slate-900 dark:text-zinc-100';
                    if (quizRevealed) {
                      if (isCorrectOpt) {
                        cls =
                          'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200';
                      } else if (isPicked && !isCorrectOpt) {
                        cls =
                          'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200';
                      } else {
                        cls = 'border-slate-200 dark:border-zinc-800 opacity-50 text-slate-500';
                      }
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={quizRevealed}
                        onClick={() => submitMultipleChoice(opt)}
                        className={`min-h-[52px] p-3.5 rounded-xl border text-left text-sm font-medium transition-colors flex items-start gap-2.5 ${cls}`}
                      >
                        <span className="font-mono text-xs font-bold opacity-60 mt-0.5">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span className="break-words">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {quizFormat === 'typed' && (
                <form onSubmit={submitTypedQuiz} className="space-y-3">
                  <input
                    type="text"
                    disabled={quizRevealed}
                    value={quizTypedInput}
                    onChange={(e) => setQuizTypedInput(e.target.value)}
                    placeholder={tr(lang, 'Wpisz swoją odpowiedź...', 'Type your answer...')}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  {!quizRevealed && (
                    <button
                      type="submit"
                      disabled={!quizTypedInput.trim()}
                      className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-semibold"
                    >
                      {tr(lang, 'Sprawdź odpowiedź', 'Check answer')}
                    </button>
                  )}
                </form>
              )}

              {quizFormat === 'blurting' && (
                <div className="space-y-3">
                  <textarea
                    rows={4}
                    disabled={quizRevealed}
                    value={quizBlurtingInput}
                    onChange={(e) => setQuizBlurtingInput(e.target.value)}
                    placeholder={tr(
                      lang,
                      'Wypisz z pamięci wszystko, co wiesz na ten temat...',
                      'Write everything you remember from memory...',
                    )}
                    className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  {!quizRevealed ? (
                    <button
                      type="button"
                      onClick={() => setQuizRevealed(true)}
                      className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
                    >
                      {tr(lang, 'Porównaj z poprawną odpowiedzią', 'Compare with correct answer')}
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-slate-900 dark:text-zinc-100">
                        <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                          {tr(lang, 'Poprawna odpowiedź:', 'Expected answer:')}
                        </div>
                        {currentQuestion.correctAnswer}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => gradeBlurtingSelf(false)}
                          className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                        >
                          {tr(lang, 'Do powtórki', 'Need more review')}
                        </button>
                        <button
                          type="button"
                          onClick={() => gradeBlurtingSelf(true)}
                          className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                        >
                          {tr(lang, 'Pamiętałem dobrze', 'I knew it well')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Feedback & Next for MC / Typed */}
              {quizRevealed && quizFormat !== 'blurting' && (
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-sm">
                    {quizWasCorrect ? (
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {tr(lang, 'Dobrze!', 'Correct!')}
                      </span>
                    ) : (
                      <div className="space-y-1">
                        <div className="font-semibold text-rose-600 dark:text-rose-400">
                          {tr(lang, 'Poprawna odpowiedź:', 'Correct answer:')}{' '}
                          <span className="text-slate-900 dark:text-zinc-100">
                            {currentQuestion.correctAnswer}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            saveQuizMissToMistakeLog(
                              currentQuestion.prompt,
                              quizSelectedOption || quizTypedInput,
                              currentQuestion.correctAnswer,
                            )
                          }
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {savedMistakeKeys[`${currentQuestion.prompt}::${currentQuestion.correctAnswer}`]
                            ? tr(lang, 'Dodano do Zeszytu błędów', 'Saved to Mistake Log')
                            : tr(lang, '+ Zapisz do Zeszytu błędów', '+ Save to Mistake Log')}
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={advanceQuizQuestion}
                    className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {quizIndex + 1 >= quizQuestions.length
                      ? tr(lang, 'Zobacz wynik', 'See results')
                      : tr(lang, 'Następne pytanie', 'Next question')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Quiz Finished Summary */}
          {quizFinished && (
            <div className="space-y-5">
              <div className="text-center py-4 space-y-2">
                <div className="font-mono text-4xl font-bold tabular-nums text-slate-900 dark:text-zinc-50">
                  {Math.round((quizScore / Math.max(1, quizQuestions.length)) * 100)}%
                </div>
                <div className="text-sm font-semibold text-slate-700 dark:text-zinc-300 font-mono tabular-nums">
                  {quizScore}/{quizQuestions.length} {tr(lang, 'poprawnych odpowiedzi', 'correct')}
                </div>
              </div>

              {quizMissedItems.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
                  <div className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Pytania do powtórki', 'Questions to review')} ({quizMissedItems.length})
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {quizMissedItems.map((item, idx) => {
                      const key = `${item.prompt}::${item.correctAnswer}`;
                      const saved = Boolean(savedMistakeKeys[key]);
                      return (
                        <div key={idx} className="py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0 text-xs space-y-0.5">
                            <div className="font-semibold text-slate-900 dark:text-zinc-100">
                              {item.prompt}
                            </div>
                            <div className="text-emerald-700 dark:text-emerald-400">
                              {tr(lang, 'Poprawnie:', 'Correct:')} {item.correctAnswer}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={saved}
                            onClick={() =>
                              saveQuizMissToMistakeLog(item.prompt, item.userAnswer, item.correctAnswer)
                            }
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-blue-600 dark:text-blue-400 disabled:text-emerald-600 whitespace-nowrap"
                          >
                            {saved
                              ? tr(lang, 'W Zeszycie', 'Saved')
                              : tr(lang, '+ Zeszyt błędów', '+ Mistake Log')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => startQuiz()}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                >
                  {tr(lang, 'Powtórz quiz', 'Retake quiz')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuizFinished(false);
                    setQuizActive(false);
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  {tr(lang, 'Zmień ustawienia', 'Change settings')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* MODE 3: MISTAKE LOG (ZESZYT BŁĘDÓW) */}
      {mode === 'mistakes' && (
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
          {/* Active Mistake Re-Test Drill */}
          {mistakeDrillQueue.length > 0 ? (
            <div className="max-w-2xl mx-auto space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Powtórka błędów · Pozostało:', 'Mistake Drill · Remaining:')}{' '}
                  {mistakeDrillQueue.length}
                </div>
                <button
                  type="button"
                  onClick={() => setMistakeDrillQueue([])}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                >
                  {tr(lang, 'Zakończ', 'Close')}
                </button>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2">
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {mistakeDrillQueue[0].subject}
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-zinc-50">
                  {mistakeDrillQueue[0].prompt}
                </div>
                {mistakeDrillRevealed && (
                  <div className="pt-3 mt-3 border-t border-slate-200 dark:border-zinc-800 space-y-1.5 text-sm">
                    <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {tr(lang, 'Poprawne rozwiązanie:', 'Correct solution:')}{' '}
                      {mistakeDrillQueue[0].correction}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'Wcześniejszy błąd:', 'Previous trap:')} {mistakeDrillQueue[0].mistakeNote}
                    </div>
                  </div>
                )}
              </div>

              {!mistakeDrillRevealed ? (
                <button
                  type="button"
                  onClick={() => setMistakeDrillRevealed(true)}
                  className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
                >
                  {tr(lang, 'Pokaż rozwiązanie', 'Reveal solution')}
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRateMistakeDrill(false)}
                    className="min-h-[46px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Nadal trudne (powtórz)', 'Still tricky (retry)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRateMistakeDrill(true)}
                    className="min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    {tr(lang, 'Opanowane!', 'Mastered!')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                    {tr(lang, 'Zeszyt błędów', 'Mistake Log')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(
                      lang,
                      'Zapisuj zadania, na których potknąłeś się na kartkówce lub arkuszu, żeby już nigdy nie powtórzyć tego samego błędu.',
                      'Log problems you missed on tests or practice papers so they resurface before finals.',
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {unmasteredMistakesCount > 0 && (
                    <button
                      type="button"
                      onClick={startMistakeDrill}
                      className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {tr(lang, `Powtórz błędy (${unmasteredMistakesCount})`, `Drill mistakes (${unmasteredMistakesCount})`)}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMistakeForm((v) => !v)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tr(lang, 'Zapisz błąd', 'Log mistake')}</span>
                  </button>
                </div>
              </div>

              {showMistakeForm && (
                <form
                  onSubmit={handleAddMistake}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={mSubject}
                      onChange={(e) => setMSubject(e.target.value)}
                      placeholder={tr(lang, 'Przedmiot', 'Subject')}
                      className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={mPrompt}
                      onChange={(e) => setMPrompt(e.target.value)}
                      placeholder={tr(lang, 'Treść pytania / zadania', 'Question or problem')}
                      className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                    />
                  </div>
                  <input
                    type="text"
                    value={mNote}
                    onChange={(e) => setMNote(e.target.value)}
                    placeholder={tr(lang, 'Dlaczego był błąd? (np. zapomniałem zmienić znak przy dzieleniu przez -2)', 'Why did I miss it?')}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    value={mCorrection}
                    onChange={(e) => setMCorrection(e.target.value)}
                    placeholder={tr(lang, 'Poprawne rozwiązanie / zasada', 'Correct solution or rule')}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100"
                  />
                  {mError && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{mError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMistakeForm(false)}
                      className="min-h-[36px] px-3 rounded-lg text-xs text-slate-500"
                    >
                      {tr(lang, 'Anuluj', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      className="min-h-[36px] px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                    >
                      {tr(lang, 'Dodaj wpis', 'Save entry')}
                    </button>
                  </div>
                </form>
              )}

              {/* Filter row */}
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['review', tr(lang, 'Do powtórki', 'Needs review')],
                    ['mastered', tr(lang, 'Opanowane', 'Mastered')],
                    ['all', tr(lang, 'Wszystkie', 'All')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMistakeStatusFilter(key)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                      mistakeStatusFilter === key
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredMistakes.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-8 text-center">
                  {tr(lang, 'Brak wpisów w tej zakładce.', 'No mistake entries here yet.')}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
                  {filteredMistakes.map((entry) => (
                    <div key={entry.id} className="py-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs text-slate-500 dark:text-zinc-400">
                          {entry.subject} ·{' '}
                          <span
                            className={
                              entry.status === 'mastered'
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-amber-600 dark:text-amber-400 font-semibold'
                            }
                          >
                            {entry.status === 'mastered'
                              ? tr(lang, 'Opanowane', 'Mastered')
                              : tr(lang, 'Do powtórki', 'Needs review')}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          {entry.prompt}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-zinc-400">
                          {tr(lang, 'Błąd:', 'Trap:')} {entry.mistakeNote}
                        </div>
                        <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          {tr(lang, 'Poprawnie:', 'Solution:')} {entry.correction}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onSaveMistakeLogs(
                              mistakeLogs.map((m) =>
                                m.id === entry.id
                                  ? {
                                      ...m,
                                      status: m.status === 'mastered' ? 'review' : 'mastered',
                                      lastReviewedAt: new Date().toISOString(),
                                    }
                                  : m,
                              ),
                            )
                          }
                          title={tr(lang, 'Zmień status opanowania', 'Toggle mastered')}
                          className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center ${
                            entry.status === 'mastered'
                              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                              : 'border-slate-200 dark:border-zinc-800 text-slate-400 hover:text-emerald-600'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveMistakeLogs(mistakeLogs.filter((m) => m.id !== entry.id))
                          }
                          aria-label={tr(lang, 'Usuń wpis', 'Delete entry')}
                          className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-rose-600 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Unified Speedrun Pack Creator Modal */}
      {packCreatorOpen && (
        <SpeedrunPackCreatorModal
          lang={lang}
          todayYmd={todayYmd}
          isOpen={packCreatorOpen}
          initialTab={packCreatorTab}
          initialDeckId={packCreatorDeckId}
          initialNoteId={packCreatorNoteId}
          initialTestId={packCreatorTestId}
          initialStrictNotes={packCreatorStrictNotes}
          initialAppendStrategy={packCreatorAppendStrategy}
          subjects={subjects}
          decks={decks}
          tests={tests}
          notes={notes}
          syllabi={syllabi}
          mistakeLogs={mistakeLogs}
          ownerAiToken={ownerAiToken}
          onSaveDecks={onSaveDecks}
          onSelectDeck={(deckId) => {
            setSelectedDeckId(deckId);
            setQuizDeckId(deckId);
            setStudioSourceId(`deck:${deckId}`);
          }}
          onClose={() => setPackCreatorOpen(false)}
        />
      )}
    </div>
  );
}
