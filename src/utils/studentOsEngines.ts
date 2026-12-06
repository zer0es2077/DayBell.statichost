import type {
  DailyHabit,
  FlashcardDeck,
  FlashcardItem,
  MajorExamSubject,
  ProjectMilestone,
} from '../types';
import { addDaysYmd, daysBetweenYmd } from './packingEngine';

export interface QuizQuestion {
  cardId: string;
  prompt: string;
  correctAnswer: string;
  options: string[];
}

function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Accent-tolerant answer evaluator for Polish & English typed quiz questions.
 */
export function evaluateTypedAnswer(userInput: string, expectedAnswer: string): boolean {
  const cleanInput = normalizeForCompare(userInput);
  const cleanExpected = normalizeForCompare(expectedAnswer);
  if (!cleanInput || !cleanExpected) return false;
  if (cleanInput === cleanExpected) return true;

  // Accept exact match against any slash/semicolon alternative in the card back
  const alternatives = expectedAnswer
    .split(/[;|/\n]/)
    .map((part) => normalizeForCompare(part))
    .filter((part) => part.length >= 2);
  if (alternatives.some((alt) => alt === cleanInput)) return true;

  // Allow 1-character typo for answers >= 6 chars (Levenshtein <= 1)
  if (cleanExpected.length >= 6 && Math.abs(cleanInput.length - cleanExpected.length) <= 1) {
    return levenshteinDistance(cleanInput, cleanExpected) <= 1;
  }
  return false;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Builds shuffled quiz questions from a flashcard deck with smart distractors drawn
 * from other cards in the same deck (or fallback decks).
 */
export function buildQuizFromDeck(
  deck: FlashcardDeck,
  allDecks: FlashcardDeck[],
  maxQuestions = 20,
): QuizQuestion[] {
  const validCards = deck.cards.filter((c) => c.front.trim() && c.back.trim());
  if (validCards.length === 0) return [];

  const poolSameDeck = Array.from(new Set(validCards.map((c) => c.back.trim())));
  const poolOtherDecks = Array.from(
    new Set(
      allDecks
        .filter((d) => d.id !== deck.id)
        .flatMap((d) => d.cards.map((c) => c.back.trim()))
        .filter(Boolean),
    ),
  );

  const selected = shuffleArray(validCards).slice(0, maxQuestions);
  return selected.map((card: FlashcardItem) => {
    const correct = card.back.trim();
    const sameDistractors = shuffleArray(poolSameDeck.filter((ans) => ans !== correct));
    const extraDistractors = shuffleArray(
      poolOtherDecks.filter((ans) => ans !== correct && !sameDistractors.includes(ans)),
    );
    const distractors = [...sameDistractors, ...extraDistractors].slice(0, 3);
    const options = shuffleArray([correct, ...distractors]);
    return {
      cardId: card.id,
      prompt: card.front.trim(),
      correctAnswer: correct,
      options,
    };
  });
}

/**
 * Evenly distributes project milestone due dates between todayYmd and deadlineDate.
 */
export function distributeMilestoneDates(
  stepTitles: string[],
  todayYmd: string,
  deadlineDate: string,
): ProjectMilestone[] {
  const cleanSteps = stepTitles.map((s) => s.trim()).filter(Boolean);
  if (cleanSteps.length === 0) return [];

  const totalSpan = Math.max(0, daysBetweenYmd(todayYmd, deadlineDate));
  return cleanSteps.map((title, idx) => {
    let dueDate = deadlineDate;
    if (cleanSteps.length === 1 || totalSpan === 0) {
      dueDate = deadlineDate;
    } else if (idx === cleanSteps.length - 1) {
      dueDate = deadlineDate;
    } else {
      const ratio = (idx + 1) / cleanSteps.length;
      const offset = Math.max(0, Math.min(totalSpan, Math.round(totalSpan * ratio)));
      dueDate = addDaysYmd(todayYmd, offset);
    }
    return {
      id: `ms-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      dueDate,
      completed: false,
      estimatedMinutes: 30,
    };
  });
}

export interface MajorExamSubjectStats {
  daysRemaining: number;
  completedTopics: number;
  totalTopics: number;
  readinessPercent: number;
  remainingTopics: number;
  weeklyPaceNeeded: number;
  latestMockPercent: number | null;
  averageMockPercent: number | null;
}

export function computeMajorExamSubjectStats(
  subject: MajorExamSubject,
  todayYmd: string,
): MajorExamSubjectStats {
  const daysRemaining = daysBetweenYmd(todayYmd, subject.examDate);
  const totalTopics = subject.topics.length;
  const completedTopics = subject.topics.filter((t) => t.done).length;
  const remainingTopics = Math.max(0, totalTopics - completedTopics);
  const readinessPercent = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  const weeksLeft = Math.max(1, daysRemaining / 7);
  const weeklyPaceNeeded =
    remainingTopics === 0 ? 0 : Math.ceil((remainingTopics / weeksLeft) * 10) / 10;

  const sortedMocks = [...subject.mockScores].sort((a, b) => a.date.localeCompare(b.date));
  const latestMockPercent = sortedMocks.length > 0 ? sortedMocks[sortedMocks.length - 1].percent : null;
  const averageMockPercent =
    sortedMocks.length > 0
      ? Math.round(sortedMocks.reduce((acc, m) => acc + m.percent, 0) / sortedMocks.length)
      : null;

  return {
    daysRemaining,
    completedTopics,
    totalTopics,
    readinessPercent,
    remainingTopics,
    weeklyPaceNeeded,
    latestMockPercent,
    averageMockPercent,
  };
}

/**
 * Computes current consecutive-day streak for a single daily habit up to todayYmd
 * (allowing streak to stay alive if completed yesterday and not yet checked today).
 */
export function computeHabitStreak(habit: DailyHabit, todayYmd: string): number {
  const completed = new Set(habit.completedDates);
  let cursor = todayYmd;
  if (!completed.has(cursor)) {
    const yesterday = addDaysYmd(todayYmd, -1);
    if (!completed.has(yesterday)) return 0;
    cursor = yesterday;
  }
  let streak = 0;
  while (completed.has(cursor) && streak < 365) {
    streak += 1;
    cursor = addDaysYmd(cursor, -1);
  }
  return streak;
}

/**
 * Returns the last 7 dates ending on todayYmd (oldest -> today).
 */
export function getLast7Dates(todayYmd: string): string[] {
  const result: string[] = [];
  for (let offset = -6; offset <= 0; offset++) {
    result.push(addDaysYmd(todayYmd, offset));
  }
  return result;
}
