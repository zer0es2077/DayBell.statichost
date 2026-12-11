import type {
  AppLanguage,
  CardDifficulty,
  CardMasteryState,
  ExamSyllabusTopic,
  FlashcardDeck,
  FlashcardItem,
  MistakeLogEntry,
  SchoolTest,
  SubjectNote,
} from '../types';
import { extractFlashcardsFromNoteContent } from './oralRadarEngine';
import { evaluateTypedAnswer } from './studentOsEngines';
import { getDueCardsForDeck } from './studyEngines';

// ============================================================================
// 1. UNIFIED SPEEDRUN ITEM & MATERIAL SOURCE ASSEMBLER
// ============================================================================

export type SpeedrunSourceId =
  | `deck:${string}`
  | `exam:${string}`
  | 'all-due'
  | 'notes-terms'
  | 'mistakes';

export interface SpeedrunItem {
  id: string;
  cardId?: string;
  deckId?: string;
  subject: string;
  front: string;
  back: string;
  distractors?: string[];
  cloze?: string;
  tfStatement?: string;
  tfIsTrue?: boolean;
  hint?: string;
  explanation?: string;
  difficulty?: CardDifficulty;
  topic?: string;
  masteryLevel: CardMasteryState;
  origin: 'deck' | 'note' | 'syllabus' | 'mistake';
}

export function normalizeMatchKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shuffleList<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function inferCardMastery(card: FlashcardItem): CardMasteryState {
  if (card.masteryLevel) return card.masteryLevel;
  if ((card.repetitions ?? 0) >= 2 && (card.intervalDays ?? 0) >= 6) return 'mastered';
  if ((card.repetitions ?? 0) >= 1) return 'learning';
  return 'new';
}

export function cardToSpeedrunItem(card: FlashcardItem, deck: FlashcardDeck): SpeedrunItem {
  return {
    id: `${deck.id}::${card.id}`,
    cardId: card.id,
    deckId: deck.id,
    subject: deck.subject,
    front: card.front.trim(),
    back: card.back.trim(),
    distractors: card.distractors?.filter((d) => d.trim().length > 0),
    cloze: card.cloze?.trim() || undefined,
    tfStatement: card.tfStatement?.trim() || undefined,
    tfIsTrue: typeof card.tfIsTrue === 'boolean' ? card.tfIsTrue : undefined,
    hint: card.hint?.trim() || undefined,
    explanation: card.explanation?.trim() || undefined,
    difficulty: card.difficulty,
    topic: card.topic?.trim() || undefined,
    masteryLevel: inferCardMastery(card),
    origin: 'deck',
  };
}

export interface AssembledMaterialPack {
  items: SpeedrunItem[];
  sourceLabel: string;
  subject: string;
  breakdown: {
    fromDecks: number;
    fromNotes: number;
    fromSyllabus: number;
    fromMistakes: number;
  };
  mastery: {
    newCount: number;
    learningCount: number;
    masteredCount: number;
  };
}

export function assembleSpeedrunMaterial(params: {
  sourceId: SpeedrunSourceId;
  todayYmd: string;
  decks: FlashcardDeck[];
  tests: SchoolTest[];
  notes: SubjectNote[];
  syllabi: ExamSyllabusTopic[];
  mistakeLogs: MistakeLogEntry[];
  lang: AppLanguage;
}): AssembledMaterialPack {
  const { sourceId, todayYmd, decks, tests, notes, syllabi, mistakeLogs, lang } = params;
  const collected: SpeedrunItem[] = [];
  const seenFronts = new Set<string>();
  const breakdown = { fromDecks: 0, fromNotes: 0, fromSyllabus: 0, fromMistakes: 0 };

  const pushUnique = (item: SpeedrunItem) => {
    if (!item.front.trim() || !item.back.trim()) return;
    const key = normalizeMatchKey(item.front);
    if (!key || seenFronts.has(key)) return;
    seenFronts.add(key);
    collected.push(item);
    if (item.origin === 'deck') breakdown.fromDecks += 1;
    else if (item.origin === 'note') breakdown.fromNotes += 1;
    else if (item.origin === 'syllabus') breakdown.fromSyllabus += 1;
    else breakdown.fromMistakes += 1;
  };

  let sourceLabel = '';
  let subject = '';

  if (sourceId.startsWith('deck:')) {
    const deckId = sourceId.slice(5);
    const deck = decks.find((d) => d.id === deckId) ?? decks[0];
    if (deck) {
      sourceLabel = deck.title;
      subject = deck.subject;
      for (const card of deck.cards) {
        pushUnique(cardToSpeedrunItem(card, deck));
      }
    }
  } else if (sourceId.startsWith('exam:')) {
    const testId = sourceId.slice(5);
    const test = tests.find((t) => t.id === testId);
    if (test) {
      sourceLabel = `${test.subject}: ${test.title}`;
      subject = test.subject;
      const subjNorm = normalizeMatchKey(test.subject);

      // 1. Linked decks first, then subject-matching decks
      const linkedDecks = decks.filter((d) => d.linkedTestId === test.id);
      const subjectDecks =
        linkedDecks.length > 0
          ? linkedDecks
          : decks.filter((d) => normalizeMatchKey(d.subject) === subjNorm);
      for (const deck of subjectDecks) {
        for (const card of deck.cards) {
          pushUnique(cardToSpeedrunItem(card, deck));
        }
      }

      // 2. Unresolved mistakes for this exam or subject
      const relevantMistakes = mistakeLogs.filter(
        (m) =>
          m.status === 'review' &&
          (m.linkedTestId === test.id || normalizeMatchKey(m.subject) === subjNorm),
      );
      for (const m of relevantMistakes) {
        pushUnique({
          id: `mistake::${m.id}`,
          subject: m.subject,
          front: m.prompt,
          back: m.correction,
          explanation: m.mistakeNote || undefined,
          difficulty: 'hard',
          masteryLevel: 'learning',
          origin: 'mistake',
        });
      }

      // 3. Linked notes or subject notes containing Term: Definition pairs
      const matchingNotes = notes.filter(
        (n) => n.linkedTestId === test.id || normalizeMatchKey(n.subject) === subjNorm,
      );
      for (const note of matchingNotes) {
        const pairs = extractFlashcardsFromNoteContent(note.content);
        pairs.forEach((p, idx) => {
          pushUnique({
            id: `note::${note.id}::${idx}`,
            subject: note.subject,
            front: p.front,
            back: p.back,
            topic: note.title,
            masteryLevel: 'new',
            origin: 'note',
          });
        });
      }

      // 4. Syllabus topics that aren't mastered yet (converted into active recall prompts)
      const linkedSyllabi = syllabi.filter(
        (s) =>
          (s.linkedTestId === test.id || normalizeMatchKey(s.subject) === subjNorm) &&
          !s.done,
      );
      for (const topic of linkedSyllabi) {
        if (topic.title.includes(':') || topic.title.includes(' - ')) {
          const split = topic.title.split(/\s*[:—–-]\s*/);
          if (split.length >= 2 && split[0].length >= 2 && split.slice(1).join(' - ').length >= 2) {
            pushUnique({
              id: `syl::${topic.id}`,
              subject: topic.subject,
              front: split[0].trim(),
              back: split.slice(1).join(' - ').trim(),
              masteryLevel: topic.confidence === 'high' ? 'mastered' : 'new',
              origin: 'syllabus',
            });
          }
        }
      }
    }
  } else if (sourceId === 'all-due') {
    sourceLabel = lang === 'pl' ? 'Wszystkie zaległe (SM-2)' : 'All Due Cards (SM-2)';
    subject = lang === 'pl' ? 'Miks przedmiotów' : 'Mixed Subjects';
    for (const deck of decks) {
      for (const card of getDueCardsForDeck(deck, todayYmd)) {
        pushUnique(cardToSpeedrunItem(card, deck));
      }
    }
  } else if (sourceId === 'notes-terms') {
    sourceLabel = lang === 'pl' ? 'Pojęcia z notatek z lekcji' : 'Lesson Notes Terms';
    subject = notes[0]?.subject || (lang === 'pl' ? 'Notatki' : 'Notes');
    for (const note of notes) {
      const pairs = extractFlashcardsFromNoteContent(note.content);
      pairs.forEach((p, idx) => {
        pushUnique({
          id: `note::${note.id}::${idx}`,
          subject: note.subject,
          front: p.front,
          back: p.back,
          topic: note.title,
          masteryLevel: 'new',
          origin: 'note',
        });
      });
    }
  } else if (sourceId === 'mistakes') {
    sourceLabel = lang === 'pl' ? 'Zeszyt błędów (do poprawy)' : 'Active Mistake Log';
    subject = mistakeLogs[0]?.subject || (lang === 'pl' ? 'Błędy' : 'Mistakes');
    for (const m of mistakeLogs.filter((x) => x.status === 'review')) {
      pushUnique({
        id: `mistake::${m.id}`,
        subject: m.subject,
        front: m.prompt,
        back: m.correction,
        explanation: m.mistakeNote || undefined,
        difficulty: 'hard',
        masteryLevel: 'learning',
        origin: 'mistake',
      });
    }
  }

  let newCount = 0;
  let learningCount = 0;
  let masteredCount = 0;
  for (const item of collected) {
    if (item.masteryLevel === 'mastered') masteredCount += 1;
    else if (item.masteryLevel === 'learning') learningCount += 1;
    else newCount += 1;
  }

  return {
    items: collected,
    sourceLabel,
    subject,
    breakdown,
    mastery: { newCount, learningCount, masteredCount },
  };
}

// ============================================================================
// 2. SMART DISTRACTORS, CLOZE & TRUE/FALSE SYNTHESIZERS
// ============================================================================

export function buildSmartMcOptions(
  item: SpeedrunItem,
  pool: SpeedrunItem[],
  fallbackPool: SpeedrunItem[] = [],
): { options: string[]; correctIndex: number } {
  const correct = item.back.trim();
  const correctNorm = normalizeMatchKey(correct);
  const picked: string[] = [];
  const seen = new Set<string>([correctNorm]);

  // 1. Prioritize AI-authored custom distractors
  for (const d of item.distractors ?? []) {
    const clean = d.trim();
    const norm = normalizeMatchKey(clean);
    if (clean && norm && !seen.has(norm)) {
      seen.add(norm);
      picked.push(clean);
      if (picked.length === 3) break;
    }
  }

  // 2. Fill remaining slots from same-source pool (preferring closest answer length)
  const addFromPool = (candidates: SpeedrunItem[]) => {
    const scored = candidates
      .filter((c) => c.id !== item.id)
      .map((c) => ({
        text: c.back.trim(),
        sameSubj: normalizeMatchKey(c.subject) === normalizeMatchKey(item.subject) ? 0 : 1,
        lenDiff: Math.abs(c.back.trim().length - correct.length),
        jitter: Math.random() * 14,
      }))
      .sort((a, b) => a.sameSubj - b.sameSubj || a.lenDiff + a.jitter - (b.lenDiff + b.jitter));

    for (const s of scored) {
      if (picked.length >= 3) break;
      const norm = normalizeMatchKey(s.text);
      if (s.text && norm && !seen.has(norm)) {
        seen.add(norm);
        picked.push(s.text);
      }
    }
  };

  if (picked.length < 3) addFromPool(pool);
  if (picked.length < 3 && fallbackPool.length > 0) addFromPool(fallbackPool);

  const options = shuffleList([correct, ...picked]);
  return {
    options,
    correctIndex: options.indexOf(correct),
  };
}

export interface ClozeQuestion {
  item: SpeedrunItem;
  before: string;
  after: string;
  answer: string;
  wordBank: string[];
}

export function buildClozeQuestion(
  item: SpeedrunItem,
  pool: SpeedrunItem[],
  fallbackPool: SpeedrunItem[] = [],
): ClozeQuestion {
  // Use AI-authored cloze if present with {{blank}}
  if (item.cloze && /\{\{.+?\}\}/.test(item.cloze)) {
    const match = item.cloze.match(/^(.*?)\{\{(.+?)\}\}(.*)$/s);
    if (match) {
      const answer = match[2].trim();
      const { options } = buildSmartMcOptions(
        { ...item, back: answer },
        pool,
        fallbackPool,
      );
      return {
        item,
        before: match[1],
        after: match[3],
        answer,
        wordBank: options,
      };
    }
  }

  // Deterministic cloze fallback: mask the longest/key token if back is a multi-word sentence,
  // or prompt "Front -> [blank]" when back is a concise term/formula/year
  const words = item.back.trim().split(/\s+/);
  if (words.length >= 5) {
    // Prefer a year/number or the longest meaningful word (>= 5 chars)
    let targetIdx = words.findIndex((w) => /\d{2,4}/.test(w));
    if (targetIdx < 0) {
      let bestLen = 0;
      words.forEach((w, idx) => {
        const cleanLen = w.replace(/[^a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ0-9]/g, '').length;
        if (cleanLen > bestLen) {
          bestLen = cleanLen;
          targetIdx = idx;
        }
      });
    }
    if (targetIdx >= 0) {
      const rawTarget = words[targetIdx];
      const cleanAnswer = rawTarget.replace(/^[("'„]+|[.,;:!?)"'”]+$/g, '');
      const prefixPunct = rawTarget.slice(0, rawTarget.indexOf(cleanAnswer));
      const suffixPunct = rawTarget.slice(rawTarget.indexOf(cleanAnswer) + cleanAnswer.length);
      const before = `${item.front}: ${words.slice(0, targetIdx).join(' ')} ${prefixPunct}`.replace(
        /\s+/g,
        ' ',
      );
      const after = `${suffixPunct} ${words.slice(targetIdx + 1).join(' ')}`.trim();

      // Build word-bank distractors from similar-length words in pool
      const seen = new Set<string>([normalizeMatchKey(cleanAnswer)]);
      const distractors: string[] = [];
      const candidateWords = shuffleList(
        [...pool, ...fallbackPool]
          .filter((p) => p.id !== item.id)
          .flatMap((p) => p.back.split(/\s+/))
          .map((w) => w.replace(/^[("'„]+|[.,;:!?)"'”]+$/g, ''))
          .filter((w) => w.length >= Math.max(3, cleanAnswer.length - 4)),
      );
      for (const w of candidateWords) {
        const norm = normalizeMatchKey(w);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          distractors.push(w);
          if (distractors.length === 3) break;
        }
      }
      return {
        item,
        before: before.endsWith(' ') ? before : `${before} `,
        after: after ? ` ${after}` : '',
        answer: cleanAnswer,
        wordBank: shuffleList([cleanAnswer, ...distractors]),
      };
    }
  }

  const { options } = buildSmartMcOptions(item, pool, fallbackPool);
  return {
    item,
    before: `${item.front} — `,
    after: '',
    answer: item.back.trim(),
    wordBank: options,
  };
}

export interface TrueFalseQuestion {
  item: SpeedrunItem;
  statement: string;
  isTrue: boolean;
  correction: string;
}

export function buildTrueFalseQuestion(
  item: SpeedrunItem,
  pool: SpeedrunItem[],
  fallbackPool: SpeedrunItem[] = [],
  lang: AppLanguage = 'pl',
): TrueFalseQuestion {
  if (item.tfStatement && typeof item.tfIsTrue === 'boolean') {
    return {
      item,
      statement: item.tfStatement,
      isTrue: item.tfIsTrue,
      correction:
        item.explanation ||
        `${item.front} → ${item.back}`,
    };
  }

  const makeTrue = Math.random() < 0.5;
  if (makeTrue) {
    return {
      item,
      statement: `${item.front} — ${item.back}`,
      isTrue: true,
      correction: item.explanation || `${item.front} → ${item.back}`,
    };
  }

  const { options } = buildSmartMcOptions(item, pool, fallbackPool);
  const wrongOption = options.find(
    (o) => normalizeMatchKey(o) !== normalizeMatchKey(item.back),
  );
  if (!wrongOption) {
    return {
      item,
      statement: `${item.front} — ${item.back}`,
      isTrue: true,
      correction: item.explanation || `${item.front} → ${item.back}`,
    };
  }

  return {
    item,
    statement: `${item.front} — ${wrongOption}`,
    isTrue: false,
    correction:
      item.explanation ||
      (lang === 'pl'
        ? `Poprawna odpowiedź: ${item.back}`
        : `Correct answer: ${item.back}`),
  };
}

// ============================================================================
// 3. SUPER SELF-AI MEGA-POOL PROMPT & RESILIENT PARSER (20 / 35 / 50 / 75+)
// ============================================================================

export type SelfAiPoolSize = 20 | 35 | 50 | 75;
export type SelfAiDifficulty = 'basics' | 'standard' | 'boss';
export type SpeedrunGroundingMode = 'strict-notes' | 'hybrid' | 'curriculum';
export type SpeedrunQuestionFocus =
  | 'balanced'
  | 'definitions'
  | 'dates-formulas'
  | 'traps'
  | 'cause-effect'
  | 'vocab';
export type SpeedrunAnswerLength = 'ultra-short' | 'concise' | 'detailed';
export type SpeedrunLanguageMode =
  | 'pl'
  | 'en'
  | 'pl-en'
  | 'en-pl'
  | 'pl-de'
  | 'de-pl'
  | 'pl-es'
  | 'pl-fr';
export type SpeedrunAppendStrategy = 'add-new' | 'enrich-existing';

export interface SpeedrunGeneratorConfig {
  grounding: SpeedrunGroundingMode;
  focus: SpeedrunQuestionFocus;
  answerLength: SpeedrunAnswerLength;
  languageMode: SpeedrunLanguageMode;
  difficulty: SelfAiDifficulty;
  poolSize: SelfAiPoolSize;
  appendStrategy: SpeedrunAppendStrategy;
  customRule: string;
}

export const DEFAULT_GENERATOR_CONFIG: SpeedrunGeneratorConfig = {
  grounding: 'hybrid',
  focus: 'balanced',
  answerLength: 'ultra-short',
  languageMode: 'pl',
  difficulty: 'standard',
  poolSize: 35,
  appendStrategy: 'add-new',
  customRule: '',
};

export interface SpeedrunGeneratorPreset {
  id: string;
  name: string;
  config: SpeedrunGeneratorConfig;
  builtIn?: boolean;
}

const PRESETS_KEY = 'daybell_speedrun_presets_v1';

export function getBuiltInGeneratorPresets(lang: AppLanguage): SpeedrunGeneratorPreset[] {
  const defaultLang: SpeedrunLanguageMode = lang === 'en' ? 'en' : 'pl';
  return [
    {
      id: 'preset-strict-notes',
      name: lang === 'pl' ? 'Tylko z notatek' : 'Strict from Notes',
      builtIn: true,
      config: {
        ...DEFAULT_GENERATOR_CONFIG,
        grounding: 'strict-notes',
        focus: 'balanced',
        answerLength: 'ultra-short',
        languageMode: defaultLang,
        poolSize: 35,
      },
    },
    {
      id: 'preset-vocab-pl-en',
      name: lang === 'pl' ? 'Słówka PL → EN' : 'Vocab PL → EN',
      builtIn: true,
      config: {
        ...DEFAULT_GENERATOR_CONFIG,
        grounding: 'strict-notes',
        focus: 'vocab',
        answerLength: 'ultra-short',
        languageMode: 'pl-en',
        poolSize: 50,
      },
    },
    {
      id: 'preset-dates-formulas',
      name: lang === 'pl' ? 'Daty i Wzory' : 'Dates & Formulas',
      builtIn: true,
      config: {
        ...DEFAULT_GENERATOR_CONFIG,
        grounding: 'hybrid',
        focus: 'dates-formulas',
        answerLength: 'ultra-short',
        languageMode: defaultLang,
        poolSize: 35,
      },
    },
    {
      id: 'preset-boss-traps',
      name: lang === 'pl' ? 'Pułapki na 6' : 'Boss Exam Traps',
      builtIn: true,
      config: {
        ...DEFAULT_GENERATOR_CONFIG,
        grounding: 'hybrid',
        focus: 'traps',
        answerLength: 'concise',
        languageMode: defaultLang,
        difficulty: 'boss',
        poolSize: 35,
      },
    },
  ];
}

export function loadGeneratorPresets(lang: AppLanguage): SpeedrunGeneratorPreset[] {
  const builtIns = getBuiltInGeneratorPresets(lang);
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return builtIns;
    const saved = JSON.parse(raw) as SpeedrunGeneratorPreset[];
    if (!Array.isArray(saved)) return builtIns;
    const validCustom = saved.filter(
      (p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.config,
    );
    return [...validCustom, ...builtIns];
  } catch {
    return builtIns;
  }
}

export function saveGeneratorPreset(
  name: string,
  config: SpeedrunGeneratorConfig,
): SpeedrunGeneratorPreset {
  const cleanName = name.trim().slice(0, 48) || 'Preset';
  const preset: SpeedrunGeneratorPreset = {
    id: `custom-preset-${Date.now()}`,
    name: cleanName,
    config: { ...config },
    builtIn: false,
  };
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    const existing = raw ? (JSON.parse(raw) as SpeedrunGeneratorPreset[]) : [];
    const next = [preset, ...(Array.isArray(existing) ? existing : [])].slice(0, 20);
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return preset;
}

export function deleteGeneratorPreset(presetId: string): void {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return;
    const existing = JSON.parse(raw) as SpeedrunGeneratorPreset[];
    if (!Array.isArray(existing)) return;
    localStorage.setItem(
      PRESETS_KEY,
      JSON.stringify(existing.filter((p) => p.id !== presetId)),
    );
  } catch {
    // ignore storage errors
  }
}

function describeLanguageMode(mode: SpeedrunLanguageMode, uiLang: AppLanguage): string {
  const isEn = uiLang === 'en';
  switch (mode) {
    case 'en':
      return isEn ? 'Write ALL questions, answers, distractors, cloze, T/F, hints, and explanations in English.' : 'Napisz WSZYSTKIE pytania, odpowiedzi, zmyłki, luki, P/F i wyjaśnienia po angielsku.';
    case 'pl-en':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in Polish, Back (b) and distractors (d) in English.'
        : 'Kierunek słówek: Przód (f) po POLSKU, Tył (b) i zmyłki (d) po ANGIELSKU.';
    case 'en-pl':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in English, Back (b) and distractors (d) in Polish.'
        : 'Kierunek słówek: Przód (f) po ANGIELSKU, Tył (b) i zmyłki (d) po POLSKU.';
    case 'pl-de':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in Polish, Back (b) and distractors (d) in German (include articles der/die/das where relevant).'
        : 'Kierunek słówek: Przód (f) po POLSKU, Tył (b) i zmyłki (d) po NIEMIECKU (z rodzajnikami der/die/das tam gdzie trzeba).';
    case 'de-pl':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in German, Back (b) and distractors (d) in Polish.'
        : 'Kierunek słówek: Przód (f) po NIEMIECKU, Tył (b) i zmyłki (d) po POLSKU.';
    case 'pl-es':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in Polish, Back (b) and distractors (d) in Spanish.'
        : 'Kierunek słówek: Przód (f) po POLSKU, Tył (b) i zmyłki (d) po HISZPAŃSKU.';
    case 'pl-fr':
      return isEn
        ? 'Bilingual vocab direction: Front (f) in Polish, Back (b) and distractors (d) in French.'
        : 'Kierunek słówek: Przód (f) po POLSKU, Tył (b) i zmyłki (d) po FRANCUSKU.';
    default:
      return isEn ? 'Write ALL items in Polish.' : 'Napisz WSZYSTKIE pytania, odpowiedzi, zmyłki, luki, P/F i wyjaśnienia po polsku.';
  }
}

export function buildSuperSelfAiPrompt(params: {
  subject: string;
  topic: string;
  notesText: string;
  poolSize: SelfAiPoolSize;
  difficulty: SelfAiDifficulty;
  lang: AppLanguage;
  existingFronts?: string[];
  grounding?: SpeedrunGroundingMode;
  focus?: SpeedrunQuestionFocus;
  answerLength?: SpeedrunAnswerLength;
  languageMode?: SpeedrunLanguageMode;
  appendStrategy?: SpeedrunAppendStrategy;
  enrichCards?: Array<{ front: string; back: string }>;
  customRule?: string;
}): string {
  const {
    subject,
    topic,
    notesText,
    poolSize,
    difficulty,
    lang,
    existingFronts = [],
    grounding = notesText.trim() ? 'hybrid' : 'curriculum',
    focus = 'balanced',
    answerLength = 'ultra-short',
    languageMode = lang === 'en' ? 'en' : 'pl',
    appendStrategy = 'add-new',
    enrichCards = [],
    customRule = '',
  } = params;

  const snippet = notesText.trim().slice(0, 10000);
  const cleanCustomRule = customRule.trim().slice(0, 240);

  // Special mode: Enrich existing plain Front/Back cards in-place without changing their fronts!
  if (appendStrategy === 'enrich-existing' && enrichCards.length > 0) {
    const sample = enrichCards.slice(0, 45);
    const listText = sample
      .map((c, idx) => `${idx + 1}. "${c.front}" => "${c.back}"`)
      .join('\n');

    if (lang === 'en') {
      return [
        `ENRICH the following ${sample.length} existing study flashcards for ${subject || 'School'} — "${topic || 'Deck'}".`,
        `CRITICAL: Keep EVERY "f" (front) and "b" (back) EXACTLY identical to the list below so DayBell merges them in place without losing review progress.`,
        describeLanguageMode(languageMode, lang),
        cleanCustomRule ? `Extra rule: ${cleanCustomRule}` : '',
        `Return ONLY valid compact JSON with all ${sample.length} enriched items:`,
        `{"title":"${topic || subject}","subject":"${subject || 'School'}","cards":[{"f":"EXACT original front","b":"EXACT original back","d":["Plausible wrong 1","Plausible wrong 2","Plausible wrong 3"],"c":"Sentence with {{exact blank}}","tf":"True OR subtly false statement","tft":true,"h":"Short hint","ex":"1-line explanation","lv":"easy|medium|hard","tp":"Subtopic"}]}`,
        `\nExisting cards to enrich:\n${listText}`,
      ]
        .filter(Boolean)
        .join('\n');
    }

    return [
      `WZBOGAĆ poniższe ${sample.length} istniejących fiszek z przedmiotu: ${subject || 'Szkoła'} — „${topic || 'Zestaw'}”.`,
      `WAŻNE: Zachowaj każde pole "f" (przód) i "b" (tył) DOKŁADNIE takie samo jak na liście poniżej, aby DayBell zaktualizował istniejące karty bez utraty postępów SM-2.`,
      describeLanguageMode(languageMode, lang),
      cleanCustomRule ? `Dodatkowa zasada: ${cleanCustomRule}` : '',
      `Zwróć WYŁĄCZNIE poprawny kompaktowy JSON ze wszystkimi ${sample.length} wzbogaconymi kartami:`,
      `{"title":"${topic || subject}","subject":"${subject || 'Szkoła'}","cards":[{"f":"DOKŁADNY oryginalny przód","b":"DOKŁADNY oryginalny tył","d":["Wiarygodna zmyłka 1","Wiarygodna zmyłka 2","Wiarygodna zmyłka 3"],"c":"Zdanie z luką {{dokładne słowo}}","tf":"Stwierdzenie prawdziwe LUB podchwytliwie fałszywe","tft":true,"h":"Krótka podpowiedź","ex":"Jednozdaniowe wyjaśnienie","lv":"easy|medium|hard","tp":"Podtemat"}]}`,
      `\nIstniejące fiszki do wzbogacenia:\n${listText}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const avoidList = existingFronts
    .map((f) => f.trim())
    .filter(Boolean)
    .slice(0, 45);

  if (lang === 'en') {
    const diffDesc =
      difficulty === 'basics'
        ? 'Core foundations, clear definitions, dates, and essential formulas.'
        : difficulty === 'boss'
          ? 'Hard exam-level traps, subtle distinctions, multi-step cause-and-effect, and common student mistakes.'
          : 'Balanced exam standard: 40% key definitions/facts, 40% understanding/comparisons, 20% tricky exam questions.';

    const focusDesc: Record<SpeedrunQuestionFocus, string> = {
      balanced: 'Mix definitions, facts, comparisons, cause/effect, and teacher traps.',
      definitions: 'Focus primarily on key terminology, precise definitions, and conceptual distinctions.',
      'dates-formulas': 'Focus heavily on exact dates, years, formulas, units, constants, and quick calculations.',
      traps: 'Focus on tricky distinctions, exceptions, false-friend traps, and common exam mistakes.',
      'cause-effect': 'Focus on causes, consequences, chronological processes, and "why / what happens if" reasoning.',
      vocab: 'Focus on clean vocabulary / idiom translation pairs with realistic same-category distractors.',
    };

    const lenDesc: Record<SpeedrunAnswerLength, string> = {
      'ultra-short': 'Keep answers ultra-short (1–4 words, a term, date, or formula) for rapid typing & matching.',
      concise: 'Keep answers concise (5–14 words or 1 tight sentence).',
      detailed: 'Allow clear 1–2 sentence answers when full nuance matters, while keeping cloze blanks short.',
    };

    const groundingRule =
      grounding === 'strict-notes' && snippet
        ? `STRICT GROUNDING RULE: Base EVERY single question ONLY on the provided notes/material below. Do NOT invent outside textbook facts. If the source material only supports fewer than ${poolSize} distinct non-trivial questions, output the maximum genuinely supported count rather than padding with outside facts.`
        : grounding === 'hybrid' && snippet
          ? `GROUNDING: Prioritize the provided notes/material below first (~75% of questions), and fill remaining exam-critical gaps from standard school curriculum.`
          : `GROUNDING: Use standard high-school curriculum depth for this subject and topic.`;

    return [
      `Create ${grounding === 'strict-notes' && snippet ? `UP TO ${poolSize} (aim for ${poolSize} if material permits)` : `EXACTLY ${poolSize}`} high-yield active-recall study questions for ${subject || 'School'} — Topic: "${topic || 'Exam Prep'}".`,
      groundingRule,
      `Question focus: ${focusDesc[focus]}`,
      `Difficulty profile: ${diffDesc}`,
      `Answer length: ${lenDesc[answerLength]}`,
      describeLanguageMode(languageMode, lang),
      cleanCustomRule ? `User custom rule (MUST FOLLOW): ${cleanCustomRule}` : '',
      avoidList.length > 0
        ? `DO NOT repeat these existing questions (write fresh ones): ${avoidList.join(' | ')}`
        : '',
      `Return ONLY valid compact JSON (no prose, no markdown fences if possible) using these compact keys to fit all items cleanly:`,
      `{"title":"${topic || subject}","subject":"${subject || 'School'}","cards":[{"f":"Short question","b":"Exact answer","d":["Plausible wrong 1","Plausible wrong 2","Plausible wrong 3"],"c":"Fill-in sentence with {{exact blank}}","tf":"A true OR subtly false statement","tft":true,"h":"Short hint","ex":"1-line explanation","lv":"easy|medium|hard","tp":"Subtopic"}]}`,
      `Rules:`,
      `- Every item MUST include f, b, d (3 smart plausible distractors), c (using {{...}}), tf, tft (mix ~50% true and ~50% subtle false traps), h, and ex.`,
      snippet ? `\nSource material / lesson notes / exam scope:\n${snippet}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const diffDescPl =
    difficulty === 'basics'
      ? 'Podstawy, kluczowe definicje, daty i najważniejsze wzory.'
      : difficulty === 'boss'
        ? 'Trudne pytania sprawdzianowe, podchwytliwe pułapki, subtelne różnice, przyczyna-skutek i typowe błędy uczniów.'
        : 'Poziom sprawdzianu/Matury: 40% kluczowe definicje i fakty, 40% zrozumienie i porównania, 20% podchwytliwe pytania.';

  const focusDescPl: Record<SpeedrunQuestionFocus, string> = {
    balanced: 'Zróżnicowany miks: definicje, fakty, porównania, przyczyny-skutki i typowe pułapki.',
    definitions: 'Skup się głównie na kluczowych pojęciach, definicjach i różnicach terminologicznych.',
    'dates-formulas': 'Skup się mocno na dokładnych datach, latach, wzorach, jednostkach i krótkich obliczeniach.',
    traps: 'Skup się na podchwytliwych wyjątkach, mylonych pojęciach i najczęstszych błędach na sprawdzianach.',
    'cause-effect': 'Skup się na przyczynach, skutkach, przebiegu procesów i pytaniach „dlaczego / co się stanie gdy”.',
    vocab: 'Skup się na czystych parach słówek/zwrotów z realistycznymi zmyłkami z tej samej kategorii.',
  };

  const lenDescPl: Record<SpeedrunAnswerLength, string> = {
    'ultra-short': 'Odpowiedzi (b) muszą być ultrakrótkie (1–4 słowa, data lub wzór) — idealne do szybkiego wpisywania i parowania.',
    concise: 'Odpowiedzi (b) zwięzłe (5–14 słów lub 1 konkretne zdanie).',
    detailed: 'Odpowiedzi (b) mogą mieć 1–2 pełne zdania tam gdzie liczy się precyzja, ale luka w {{...}} ma być krótka.',
  };

  const groundingRulePl =
    grounding === 'strict-notes' && snippet
      ? `ŚCISŁE OPARCIE NA NOTATKACH: Twórz WSZYSTKIE pytania WYŁĄCZNIE na podstawie poniższego materiału/notatek. NIE dodawaj faktów spoza tekstu! Jeśli notatka jest krótka i pozwala sensownie ułożyć mniej niż ${poolSize} pytań bez lania wody, wygeneruj maksymalną liczbę pytań wynikającą wyłącznie z notatki.`
      : grounding === 'hybrid' && snippet
        ? `ŹRÓDŁO WIEDZY: W ok. 75% oprzyj się na poniższych notatkach/materiale, a resztę uzupełnij najważniejszymi zagadnieniami z podstawy programowej dla tego tematu.`
        : `ŹRÓDŁO WIEDZY: Oprzyj się na polskiej podstawie programowej dla szkoły podstawowej/średniej dla tego przedmiotu i tematu.`;

  return [
    `Stwórz ${grounding === 'strict-notes' && snippet ? `DO ${poolSize} (celuj w ${poolSize}, jeśli notatka na to pozwala)` : `DOKŁADNIE ${poolSize}`} konkretnych pytań do szybkiej nauki (speedrun) z przedmiotu: ${subject || 'Szkoła'} — Temat: „${topic || 'Sprawdzian'}”.`,
    groundingRulePl,
    `Styl pytań: ${focusDescPl[focus]}`,
    `Poziom trudności: ${diffDescPl}`,
    `Długość odpowiedzi: ${lenDescPl[answerLength]}`,
    describeLanguageMode(languageMode, lang),
    cleanCustomRule ? `Dodatkowa zasada ucznia (OBOWIĄZKOWA): ${cleanCustomRule}` : '',
    avoidList.length > 0
      ? `NIE powtarzaj poniższych pytań (ułóż wyłącznie nowe): ${avoidList.join(' | ')}`
      : '',
    `Zwróć WYŁĄCZNIE poprawny kompaktowy JSON (bez komentarzy przed i po) według tego krótkiego schematu, aby wszystkie pytania zmieściły się w całości:`,
    `{"title":"${topic || subject}","subject":"${subject || 'Szkoła'}","cards":[{"f":"Krótkie pytanie","b":"Dokładna odpowiedź","d":["Błędna opcja 1","Błędna opcja 2","Błędna opcja 3"],"c":"Zdanie z luką {{dokładne słowo}}","tf":"Stwierdzenie prawdziwe LUB podchwytliwie fałszywe","tft":true,"h":"Krótka podpowiedź","ex":"Jednozdaniowe wyjaśnienie","lv":"easy|medium|hard","tp":"Podtemat"}]}`,
    `Zasady:`,
    `- Każde pytanie MUSI mieć: f, b, d (3 wiarygodne zmyłki), c (z luką w {{...}}), tf, tft (ok. 50% true i 50% podchwytliwych false), h oraz ex.`,
    snippet ? `\nMateriał źródłowy / wybrane notatki z lekcji / zakres sprawdzianu:\n${snippet}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

interface RawParsedCard {
  front?: unknown;
  back?: unknown;
  f?: unknown;
  b?: unknown;
  q?: unknown;
  a?: unknown;
  question?: unknown;
  answer?: unknown;
  distractors?: unknown;
  d?: unknown;
  wrong?: unknown;
  cloze?: unknown;
  c?: unknown;
  tfStatement?: unknown;
  tf?: unknown;
  tfIsTrue?: unknown;
  tft?: unknown;
  hint?: unknown;
  h?: unknown;
  explanation?: unknown;
  ex?: unknown;
  difficulty?: unknown;
  lv?: unknown;
  topic?: unknown;
  tp?: unknown;
}

function normalizeRawCard(raw: RawParsedCard, idx: number, todayYmd: string): FlashcardItem | null {
  const front = String(raw.front ?? raw.f ?? raw.q ?? raw.question ?? '').trim();
  const back = String(raw.back ?? raw.b ?? raw.a ?? raw.answer ?? '').trim();
  if (!front || !back) return null;

  const rawDistractors = raw.distractors ?? raw.d ?? raw.wrong;
  const distractors = Array.isArray(rawDistractors)
    ? rawDistractors
        .map((x) => String(x ?? '').trim())
        .filter((x) => x.length > 0 && normalizeMatchKey(x) !== normalizeMatchKey(back))
        .slice(0, 3)
    : undefined;

  const clozeRaw = String(raw.cloze ?? raw.c ?? '').trim();
  const cloze = clozeRaw && /\{\{.+?\}\}/.test(clozeRaw) ? clozeRaw : undefined;

  const tfRaw = String(raw.tfStatement ?? raw.tf ?? '').trim();
  const rawBool = raw.tfIsTrue ?? raw.tft;
  const tfIsTrue =
    typeof rawBool === 'boolean'
      ? rawBool
      : typeof rawBool === 'string'
        ? rawBool.toLowerCase() === 'true'
          ? true
          : rawBool.toLowerCase() === 'false'
            ? false
            : undefined
        : undefined;

  const hint = String(raw.hint ?? raw.h ?? '').trim() || undefined;
  const explanation = String(raw.explanation ?? raw.ex ?? '').trim() || undefined;
  const diffRaw = String(raw.difficulty ?? raw.lv ?? '').toLowerCase();
  const difficulty: CardDifficulty | undefined =
    diffRaw === 'easy' || diffRaw === 'medium' || diffRaw === 'hard'
      ? diffRaw
      : undefined;
  const topic = String(raw.topic ?? raw.tp ?? '').trim() || undefined;

  return {
    id: `fc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    front,
    back,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewDate: todayYmd,
    distractors: distractors && distractors.length > 0 ? distractors : undefined,
    cloze,
    tfStatement: tfRaw && tfIsTrue !== undefined ? tfRaw : undefined,
    tfIsTrue: tfRaw && tfIsTrue !== undefined ? tfIsTrue : undefined,
    hint,
    explanation,
    difficulty,
    topic,
    masteryLevel: 'new',
  };
}

/**
 * Salvages complete JSON objects from a truncated LLM JSON response
 * (very common when a student asks ChatGPT for 60-75 items and output cuts off near the end).
 */
function salvageTruncatedCardsArray(text: string): RawParsedCard[] {
  const cardsKeyIdx = text.indexOf('"cards"');
  const searchFrom = cardsKeyIdx >= 0 ? cardsKeyIdx : 0;
  const bracketIdx = text.indexOf('[', searchFrom);
  if (bracketIdx < 0) return [];

  const salvaged: RawParsedCard[] = [];
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let objStart = -1;

  for (let i = bracketIdx + 1; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart >= 0) {
        const slice = text.slice(objStart, i + 1);
        try {
          const parsed = JSON.parse(slice) as RawParsedCard;
          if (parsed && typeof parsed === 'object') salvaged.push(parsed);
        } catch {
          // skip malformed fragment
        }
        objStart = -1;
      }
    }
  }
  return salvaged;
}

export interface ParsedStudyPackResult {
  title: string;
  subject: string;
  cards: FlashcardItem[];
  richCount: number;
  wasSalvaged: boolean;
}

export function parseSuperSelfAiResponse(
  raw: string,
  todayYmd: string,
  fallbackSubject: string,
  fallbackTitle: string,
): ParsedStudyPackResult | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  if (!cleaned) return null;

  let title = (fallbackTitle || 'Zestaw Speedrun').trim();
  let subject = (fallbackSubject || 'Szkoła').trim();
  let rawCards: RawParsedCard[] = [];
  let wasSalvaged = false;

  // 1. Standard JSON parse
  try {
    const startObj = cleaned.indexOf('{');
    const startArr = cleaned.indexOf('[');
    let parsed: unknown = null;
    if (startObj >= 0 && (startArr < 0 || startObj < startArr)) {
      const endObj = cleaned.lastIndexOf('}');
      if (endObj > startObj) {
        parsed = JSON.parse(cleaned.slice(startObj, endObj + 1));
      }
    } else if (startArr >= 0) {
      const endArr = cleaned.lastIndexOf(']');
      if (endArr > startArr) {
        parsed = { cards: JSON.parse(cleaned.slice(startArr, endArr + 1)) };
      }
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as {
        title?: unknown;
        subject?: unknown;
        cards?: unknown;
        questions?: unknown;
      };
      if (typeof obj.title === 'string' && obj.title.trim()) title = obj.title.trim();
      if (typeof obj.subject === 'string' && obj.subject.trim()) subject = obj.subject.trim();
      const arr = Array.isArray(obj.cards)
        ? obj.cards
        : Array.isArray(obj.questions)
          ? obj.questions
          : [];
      rawCards = arr as RawParsedCard[];
    }
  } catch {
    // Try salvage below
  }

  // 2. Salvage truncated JSON array if standard parse failed or returned empty
  if (rawCards.length === 0 && (cleaned.includes('"cards"') || cleaned.includes('"f"') || cleaned.includes('"front"'))) {
    const salvaged = salvageTruncatedCardsArray(cleaned);
    if (salvaged.length > 0) {
      rawCards = salvaged;
      wasSalvaged = true;
      const titleMatch = cleaned.match(/"title"\s*:\s*"([^"]+)"/);
      const subjMatch = cleaned.match(/"subject"\s*:\s*"([^"]+)"/);
      if (titleMatch?.[1]) title = titleMatch[1].trim();
      if (subjMatch?.[1]) subject = subjMatch[1].trim();
    }
  }

  // 3. Normalize cards
  let cards: FlashcardItem[] = rawCards
    .map((c, idx) => normalizeRawCard(c, idx, todayYmd))
    .filter((x): x is FlashcardItem => Boolean(x));

  // 4. Fallback to bulk text parsing if not JSON
  if (cards.length === 0) {
    cards = parseBulkStudyText(cleaned, { todayYmd });
  }

  if (cards.length === 0) return null;

  // Deduplicate by front inside batch
  const deduped: FlashcardItem[] = [];
  const seen = new Set<string>();
  for (const c of cards) {
    const key = normalizeMatchKey(c.front);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
  }

  const richCount = deduped.filter(
    (c) => Boolean(c.distractors?.length || c.cloze || c.tfStatement || c.hint || c.explanation),
  ).length;

  return {
    title,
    subject,
    cards: deduped,
    richCount,
    wasSalvaged,
  };
}

// ============================================================================
// 4. BULK / QUIZLET / TSV / CSV / MARKDOWN PASTE IMPORTER
// ============================================================================

export function parseBulkStudyText(
  raw: string,
  options: { swapSides?: boolean; todayYmd: string },
): FlashcardItem[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);

  const cards: FlashcardItem[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('#')) continue; // skip markdown headings

    let left = '';
    let right = '';

    // Priority order of delimiters: Tab (Quizlet) -> :: -> | -> ; -> " - " / " — " / " – " -> ": "
    if (line.includes('\t')) {
      const idx = line.indexOf('\t');
      left = line.slice(0, idx).trim();
      right = line.slice(idx + 1).replace(/\t+/g, ' ').trim();
    } else if (line.includes('::')) {
      const idx = line.indexOf('::');
      left = line.slice(0, idx).trim();
      right = line.slice(idx + 2).trim();
    } else if (line.includes('|')) {
      const idx = line.indexOf('|');
      left = line.slice(0, idx).trim();
      right = line.slice(idx + 1).trim();
    } else if (line.includes(';')) {
      const idx = line.indexOf(';');
      left = line.slice(0, idx).trim();
      right = line.slice(idx + 1).trim();
    } else {
      const dashMatch = line.match(/^(.+?)\s+[—–-]\s+(.+)$/);
      const colonMatch = !dashMatch ? line.match(/^([^:]{2,110}):\s+(.+)$/) : null;
      const m = dashMatch || colonMatch;
      if (m) {
        left = m[1].replace(/^\*\*|\*\*$/g, '').trim();
        right = m[2].replace(/^\*\*|\*\*$/g, '').trim();
      }
    }

    if (!left || !right) continue;
    const front = options.swapSides ? right : left;
    const back = options.swapSides ? left : right;
    const key = normalizeMatchKey(front);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    cards.push({
      id: `fc-bulk-${Date.now()}-${i}`,
      front,
      back,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      nextReviewDate: options.todayYmd,
      masteryLevel: 'new',
    });
  }

  return cards;
}

export function mergeCardsIntoDeck(
  existingCards: FlashcardItem[],
  incomingCards: FlashcardItem[],
): {
  mergedCards: FlashcardItem[];
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
} {
  const byKey = new Map<string, number>();
  const merged = existingCards.map((c, idx) => {
    byKey.set(normalizeMatchKey(c.front), idx);
    return { ...c };
  });

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const inc of incomingCards) {
    const key = normalizeMatchKey(inc.front);
    if (!key) continue;
    const existingIdx = byKey.get(key);
    if (existingIdx !== undefined) {
      const cur = merged[existingIdx];
      const hasRichUpgrade =
        (!cur.distractors?.length && Boolean(inc.distractors?.length)) ||
        (!cur.cloze && Boolean(inc.cloze)) ||
        (!cur.tfStatement && Boolean(inc.tfStatement)) ||
        (!cur.hint && Boolean(inc.hint)) ||
        (!cur.explanation && Boolean(inc.explanation));
      if (hasRichUpgrade) {
        merged[existingIdx] = {
          ...cur,
          distractors: cur.distractors?.length ? cur.distractors : inc.distractors,
          cloze: cur.cloze || inc.cloze,
          tfStatement: cur.tfStatement || inc.tfStatement,
          tfIsTrue: cur.tfIsTrue !== undefined ? cur.tfIsTrue : inc.tfIsTrue,
          hint: cur.hint || inc.hint,
          explanation: cur.explanation || inc.explanation,
          difficulty: cur.difficulty || inc.difficulty,
          topic: cur.topic || inc.topic,
        };
        updatedCount += 1;
      } else {
        skippedCount += 1;
      }
    } else {
      byKey.set(key, merged.length);
      merged.push(inc);
      addedCount += 1;
    }
  }

  return { mergedCards: merged, addedCount, updatedCount, skippedCount };
}

// ============================================================================
// 5. LOCAL SPEEDRUN PERSONAL BEST RECORDS
// ============================================================================

const MATCH_BEST_KEY = 'daybell_match_best_v1';
const SPRINT_BEST_KEY = 'daybell_sprint_best_v1';

export function loadMatchBestMs(key: string): number | null {
  try {
    const raw = localStorage.getItem(MATCH_BEST_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = map[key];
    return typeof val === 'number' && val > 0 ? val : null;
  } catch {
    return null;
  }
}

export function saveMatchBestMs(key: string, timeMs: number): boolean {
  try {
    const raw = localStorage.getItem(MATCH_BEST_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const prev = map[key];
    if (!prev || timeMs < prev) {
      map[key] = timeMs;
      localStorage.setItem(MATCH_BEST_KEY, JSON.stringify(map));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function loadSprintReadinessMap(): Record<string, { percent: number; date: string }> {
  try {
    const raw = localStorage.getItem(SPRINT_BEST_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, { percent: number; date: string }>;
  } catch {
    return {};
  }
}

export function saveSprintReadiness(testId: string, percent: number, todayYmd: string): void {
  try {
    const map = loadSprintReadinessMap();
    map[testId] = { percent, date: todayYmd };
    localStorage.setItem(SPRINT_BEST_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

// ============================================================================
// 6. SPEEDRUN STUDIO RUN OPTIONS (FILTER, ORDER, SWAP SIDES, CAP, TYPING)
// ============================================================================

export type SpeedrunRunFilter = 'all' | 'unmastered' | 'weak-first' | 'hard-only';
export type SpeedrunRunOrder = 'smart' | 'shuffled' | 'original';

export interface SpeedrunRunOptions {
  filter: SpeedrunRunFilter;
  order: SpeedrunRunOrder;
  limit: 0 | 10 | 20 | 35; // 0 = All
  swapSides: boolean;
  strictTyping: boolean;
  calmNoTimer: boolean;
}

export const DEFAULT_RUN_OPTIONS: SpeedrunRunOptions = {
  filter: 'all',
  order: 'smart',
  limit: 0,
  swapSides: false,
  strictTyping: false,
  calmNoTimer: false,
};

const RUN_OPTIONS_KEY = 'daybell_speedrun_run_options_v1';

export function loadRunOptions(): SpeedrunRunOptions {
  try {
    const raw = localStorage.getItem(RUN_OPTIONS_KEY);
    if (!raw) return { ...DEFAULT_RUN_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<SpeedrunRunOptions>;
    return {
      filter:
        parsed.filter === 'unmastered' ||
        parsed.filter === 'weak-first' ||
        parsed.filter === 'hard-only'
          ? parsed.filter
          : 'all',
      order:
        parsed.order === 'shuffled' || parsed.order === 'original' ? parsed.order : 'smart',
      limit:
        parsed.limit === 10 || parsed.limit === 20 || parsed.limit === 35 ? parsed.limit : 0,
      swapSides: Boolean(parsed.swapSides),
      strictTyping: Boolean(parsed.strictTyping),
      calmNoTimer: Boolean(parsed.calmNoTimer),
    };
  } catch {
    return { ...DEFAULT_RUN_OPTIONS };
  }
}

export function saveRunOptions(opts: SpeedrunRunOptions): void {
  try {
    localStorage.setItem(RUN_OPTIONS_KEY, JSON.stringify(opts));
  } catch {
    // ignore
  }
}

export function applySpeedrunRunOptions(
  items: SpeedrunItem[],
  options: SpeedrunRunOptions,
): SpeedrunItem[] {
  let list = [...items];

  // 1. Filter
  if (options.filter === 'unmastered') {
    const filtered = list.filter((i) => i.masteryLevel !== 'mastered');
    if (filtered.length > 0) list = filtered;
  } else if (options.filter === 'hard-only') {
    const filtered = list.filter(
      (i) => i.difficulty === 'hard' || i.origin === 'mistake' || i.masteryLevel === 'learning',
    );
    if (filtered.length > 0) list = filtered;
  }

  // 2. Order
  if (options.order === 'smart' || options.filter === 'weak-first') {
    const rank = (item: SpeedrunItem): number => {
      if (item.origin === 'mistake') return 0;
      if (item.masteryLevel === 'learning') return 1;
      if (item.masteryLevel === 'new') return 2;
      return 3;
    };
    list.sort((a, b) => rank(a) - rank(b));
  } else if (options.order === 'shuffled') {
    list = shuffleList(list);
  }

  // 3. Session cap
  if (options.limit > 0 && list.length > options.limit) {
    list = list.slice(0, options.limit);
  }

  // 4. Non-destructive Front <-> Back swap (keeps cardId/deckId for mastery write-back!)
  if (options.swapSides) {
    list = list.map((item) => ({
      ...item,
      front: item.back,
      back: item.front,
      // Clear single-direction distractors/cloze so smart distractors regenerate cleanly for the flipped answer
      distractors: undefined,
      cloze: undefined,
    }));
  }

  return list;
}

export function evaluateSpeedrunTypedAnswer(
  input: string,
  expected: string,
  strictTyping: boolean,
): boolean {
  if (!strictTyping) {
    return evaluateTypedAnswer(input, expected);
  }
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(input) === norm(expected);
}

// ============================================================================
// 7. AUTO-SAVED RESUMABLE QUIZ CHECKPOINTS & LIFETIME STATS
// ============================================================================

export type QuizCheckpointMode =
  | 'adaptive'
  | 'blitz'
  | 'sprint'
  | 'oral'
  | 'classic-quiz'
  | 'sm2-drill';

export interface SavedQuizCheckpoint<T = unknown> {
  version: 1;
  mode: QuizCheckpointMode;
  sourceKey: string;
  sourceLabel: string;
  savedAt: number;
  progressLabel: string;
  accuracyPct?: number;
  payload: T;
}

const CHECKPOINTS_KEY = 'daybell_quiz_checkpoints_v1';
const STATS_KEY = 'daybell_speedrun_stats_v1';

function readCheckpointMap(): Record<string, SavedQuizCheckpoint> {
  try {
    const raw = localStorage.getItem(CHECKPOINTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedQuizCheckpoint>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveQuizCheckpoint<T>(
  checkpoint: Omit<SavedQuizCheckpoint<T>, 'version' | 'savedAt'>,
): SavedQuizCheckpoint<T> | null {
  try {
    const map = readCheckpointMap();
    const entry: SavedQuizCheckpoint<T> = {
      ...checkpoint,
      version: 1,
      savedAt: Date.now(),
    };
    map[checkpoint.mode] = entry;
    localStorage.setItem(CHECKPOINTS_KEY, JSON.stringify(map));
    return entry;
  } catch {
    // ignore quota errors
    return null;
  }
}

export function loadQuizCheckpoint<T>(
  mode: QuizCheckpointMode,
  sourceKey?: string,
): SavedQuizCheckpoint<T> | null {
  const map = readCheckpointMap();
  const entry = map[mode] as SavedQuizCheckpoint<T> | undefined;
  if (!entry || entry.version !== 1) return null;
  if (sourceKey && entry.sourceKey !== sourceKey) return null;
  // Expire very stale checkpoints (> 14 days)
  if (Date.now() - entry.savedAt > 14 * 86400000) {
    clearQuizCheckpoint(mode);
    return null;
  }
  return entry;
}

export function clearQuizCheckpoint(mode: QuizCheckpointMode): void {
  try {
    const map = readCheckpointMap();
    if (mode in map) {
      delete map[mode];
      localStorage.setItem(CHECKPOINTS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

export function listActiveCheckpoints(): SavedQuizCheckpoint[] {
  const map = readCheckpointMap();
  const cutoff = Date.now() - 14 * 86400000;
  return Object.values(map)
    .filter((c) => c && c.version === 1 && c.savedAt >= cutoff)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function formatCheckpointAge(savedAt: number, lang: AppLanguage): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - savedAt) / 60000));
  if (diffMin < 1) return lang === 'pl' ? 'przed chwilą' : 'just now';
  if (diffMin < 60) return lang === 'pl' ? `${diffMin} min temu` : `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return lang === 'pl' ? `${diffHrs} godz. temu` : `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return lang === 'pl' ? `${diffDays} dn. temu` : `${diffDays}d ago`;
}

export interface SpeedrunLifetimeStats {
  totalAnswered: number;
  totalCorrect: number;
  bestStreak: number;
  sessionsCompleted: number;
  lastStudiedAt: number | null;
}

export function loadSpeedrunStats(): SpeedrunLifetimeStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) {
      return {
        totalAnswered: 0,
        totalCorrect: 0,
        bestStreak: 0,
        sessionsCompleted: 0,
        lastStudiedAt: null,
      };
    }
    const p = JSON.parse(raw) as Partial<SpeedrunLifetimeStats>;
    return {
      totalAnswered: typeof p.totalAnswered === 'number' ? p.totalAnswered : 0,
      totalCorrect: typeof p.totalCorrect === 'number' ? p.totalCorrect : 0,
      bestStreak: typeof p.bestStreak === 'number' ? p.bestStreak : 0,
      sessionsCompleted: typeof p.sessionsCompleted === 'number' ? p.sessionsCompleted : 0,
      lastStudiedAt: typeof p.lastStudiedAt === 'number' ? p.lastStudiedAt : null,
    };
  } catch {
    return {
      totalAnswered: 0,
      totalCorrect: 0,
      bestStreak: 0,
      sessionsCompleted: 0,
      lastStudiedAt: null,
    };
  }
}

export function recordSpeedrunAnswer(
  correct: boolean,
  currentStreak = 0,
): SpeedrunLifetimeStats {
  const stats = loadSpeedrunStats();
  const next: SpeedrunLifetimeStats = {
    ...stats,
    totalAnswered: stats.totalAnswered + 1,
    totalCorrect: stats.totalCorrect + (correct ? 1 : 0),
    bestStreak: Math.max(stats.bestStreak, currentStreak),
    lastStudiedAt: Date.now(),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function recordSpeedrunSessionComplete(): SpeedrunLifetimeStats {
  const stats = loadSpeedrunStats();
  const next: SpeedrunLifetimeStats = {
    ...stats,
    sessionsCompleted: stats.sessionsCompleted + 1,
    lastStudiedAt: Date.now(),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

