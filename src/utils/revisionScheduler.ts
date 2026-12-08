import type {
  AppLanguage,
  LessonSlot,
  OneOffTask,
  PersonalTimeBlock,
  RevisionIntensity,
  ScheduledRevisionBlock,
  SchoolTest,
} from '../types';
import { tr } from './i18n';

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysYmd(ymd: string, days: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + days);
  return formatYmd(d);
}

function diffDays(fromYmd: string, toYmd: string): number {
  return Math.round((parseYmd(toYmd).getTime() - parseYmd(fromYmd).getTime()) / 86_400_000);
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 16) * 60 + (Number.isFinite(m) ? m : 0);
}

function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isMajorExamCategory(category: string, title: string): boolean {
  const hay = `${category} ${title}`.toLowerCase();
  return /sprawdzian|praca\s+klasowa|klasówka|klasowka|egzamin|matur|kolokw|diagnoz|exam|midterm/.test(
    hay,
  );
}

function getDismissalMinutesForDate(dateYmd: string, timetable: LessonSlot[]): number {
  const jsDay = parseYmd(dateYmd).getDay(); // 0 Sun .. 6 Sat
  if (jsDay === 0 || jsDay === 6) return 10 * 60; // Weekends open from 10:00
  const exact = timetable.filter((l) => l.date === dateYmd && !l.isCancelled);
  const fallback =
    exact.length > 0
      ? exact
      : timetable.filter((l) => l.dayOfWeek === jsDay && !l.isCancelled);
  if (fallback.length === 0) return 14 * 60 + 30;
  return Math.max(...fallback.map((l) => toMinutes(l.endTime || '14:30')));
}

function getBlockedEveningMinutes(dateYmd: string, blocks: PersonalTimeBlock[]): number {
  const jsDay = parseYmd(dateYmd).getDay();
  const ruleDay = jsDay === 0 ? 7 : jsDay;
  let busy = 0;
  for (const b of blocks) {
    if (!b.enabled) continue;
    if (!b.daysOfWeek.includes(ruleDay as 1 | 2 | 3 | 4 | 5 | 6 | 7)) continue;
    if (b.category === 'sleep') continue;
    const start = toMinutes(b.startTime);
    const end = toMinutes(b.endTime);
    if (end > start && start >= 14 * 60 && end <= 21 * 60) {
      busy += end - start;
    }
  }
  return busy;
}

const INTENSITY_CONFIG: Record<
  RevisionIntensity,
  { majorSessions: number; quizSessions: number; blockMinutes: number; maxDailyMinutes: number }
> = {
  light: { majorSessions: 2, quizSessions: 1, blockMinutes: 25, maxDailyMinutes: 60 },
  balanced: { majorSessions: 3, quizSessions: 2, blockMinutes: 35, maxDailyMinutes: 90 },
  intensive: { majorSessions: 4, quizSessions: 2, blockMinutes: 45, maxDailyMinutes: 120 },
};

const FOCUS_PHASES_PL = [
  'Przegląd notatek i kluczowych pojęć',
  'Zadania praktyczne i przykłady',
  'Powtórka słabszych punktów i quiz',
  'Szybka symulacja sprawdzianu',
];

const FOCUS_PHASES_EN = [
  'Review core notes & definitions',
  'Practice problems & examples',
  'Drill weak spots & recall check',
  'Timed mini mock test',
];

export function generateExamRevisionPlan(params: {
  todayYmd: string;
  tests: SchoolTest[];
  timetable: LessonSlot[];
  personalBlocks?: PersonalTimeBlock[];
  intensity: RevisionIntensity;
  selectedTestIds?: Set<string>;
  lang: AppLanguage;
}): ScheduledRevisionBlock[] {
  const {
    todayYmd,
    tests,
    timetable,
    personalBlocks = [],
    intensity,
    selectedTestIds,
    lang,
  } = params;

  const cfg = INTENSITY_CONFIG[intensity];
  const horizonEnd = addDaysYmd(todayYmd, 21);

  const upcomingTests = tests
    .filter((t) => {
      if (t.isOptional && t.optionalDecision === 'skipped') return false;
      if (t.date <= todayYmd || t.date > horizonEnd) return false;
      if (selectedTestIds && !selectedTestIds.has(t.id)) return false;
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  if (upcomingTests.length === 0) return [];

  // Track scheduled minutes per day to spread load evenly
  const dayLoadMinutes = new Map<string, number>();
  const dayNextStart = new Map<string, number>();
  const planned: ScheduledRevisionBlock[] = [];

  for (const test of upcomingTests) {
    const daysLeft = Math.max(1, diffDays(todayYmd, test.date));
    const major = isMajorExamCategory(test.category, test.title);
    const desiredSessions = Math.min(
      daysLeft,
      major ? cfg.majorSessions : cfg.quizSessions,
    );

    // Candidate days from today up to the day before the exam
    const leadWindow = Math.min(daysLeft, major ? 7 : 4);
    const startOffset = Math.max(0, daysLeft - leadWindow);
    const candidateDays: string[] = [];
    for (let offset = startOffset; offset < daysLeft; offset++) {
      candidateDays.push(addDaysYmd(todayYmd, offset));
    }

    // Score days by lowest current load + personal busy time so we balance afternoons
    const chosenDays: string[] = [];
    const usedForThisTest = new Set<string>();

    for (let s = 0; s < desiredSessions; s++) {
      let bestDay = candidateDays[0];
      let bestScore = Number.POSITIVE_INFINITY;

      for (const day of candidateDays) {
        if (usedForThisTest.has(day)) continue;
        const currentLoad = dayLoadMinutes.get(day) ?? 0;
        const busyEvening = getBlockedEveningMinutes(day, personalBlocks);
        const dismissal = getDismissalMinutesForDate(day, timetable);
        // Penalize days that would exceed the daily cap or end late at school
        const overCapPenalty = currentLoad + cfg.blockMinutes > cfg.maxDailyMinutes ? 1000 : 0;
        const score = currentLoad * 2 + busyEvening + Math.max(0, dismissal - 14 * 60) + overCapPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestDay = day;
        }
      }

      if (!bestDay || usedForThisTest.has(bestDay)) break;
      usedForThisTest.add(bestDay);
      chosenDays.push(bestDay);
      dayLoadMinutes.set(bestDay, (dayLoadMinutes.get(bestDay) ?? 0) + cfg.blockMinutes);
    }

    chosenDays.sort((a, b) => a.localeCompare(b));

    const phases = lang === 'pl' ? FOCUS_PHASES_PL : FOCUS_PHASES_EN;
    chosenDays.forEach((day, idx) => {
      const baseStart =
        dayNextStart.get(day) ??
        Math.max(15 * 60 + 30, getDismissalMinutesForDate(day, timetable) + 60);
      const startTime = fromMinutes(Math.min(20 * 60 + 30, baseStart));
      dayNextStart.set(day, baseStart + cfg.blockMinutes + 15);

      const phaseIdx =
        chosenDays.length === 1
          ? 2
          : Math.min(phases.length - 1, Math.round((idx / (chosenDays.length - 1)) * (phases.length - 1)));

      planned.push({
        id: `rev-${test.id}-${day}`,
        testId: test.id,
        subject: test.subject,
        examTitle: test.title,
        examDate: test.date,
        targetDate: day,
        startTime,
        minutes: cfg.blockMinutes,
        focusLabel: phases[phaseIdx],
      });
    });
  }

  return planned.sort((a, b) =>
    a.targetDate === b.targetDate
      ? a.startTime.localeCompare(b.startTime)
      : a.targetDate.localeCompare(b.targetDate),
  );
}

export function revisionBlocksToOneOffTasks(
  blocks: ScheduledRevisionBlock[],
  lang: AppLanguage,
): OneOffTask[] {
  return blocks.map((b) => ({
    id: `daybell-rev-${b.testId}-${b.targetDate}`,
    title: `${tr(lang, 'Powtórka', 'Revision')}: ${b.subject} (${b.minutes} min)`,
    notes: `${b.focusLabel} · ${b.examTitle}`,
    priority: 'normal',
    location: 'at-home',
    deadlineDate: b.examDate,
    targetDate: b.targetDate,
    triggerTime: b.startTime,
    completed: false,
    sourceTag: 'revision-plan',
  }));
}
