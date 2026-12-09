import type {
  GradeEntry,
  LessonSlot,
  LuckyNumberInfo,
  OralTrackerRecord,
} from '../types';
import { parseYmd } from './packingEngine';

export type OralRiskLevel = 'lucky-shield' | 'low' | 'moderate' | 'high';

export interface OralSubjectRisk {
  subject: string;
  npAllowance: number;
  npUsedDates: string[];
  npRemaining: number;
  lastCalledDate: string | null;
  lastCalledSource: 'manual' | 'grade' | null;
  daysSinceCalled: number | null;
  riskLevel: OralRiskLevel;
  hasClassToday: boolean;
}

const ORAL_GRADE_CATEGORY_RE = /odpowied|ustn|pytan/i;
const DEFAULT_NP_ALLOWANCE = 2;

export function daysBetweenYmd(olderYmd: string, newerYmd: string): number {
  const a = parseYmd(olderYmd).getTime();
  const b = parseYmd(newerYmd).getTime();
  return Math.max(0, Math.round((b - a) / (24 * 60 * 60 * 1000)));
}

export function isLuckyNumberActiveForUser(
  luckyNumber: LuckyNumberInfo | null | undefined,
  diaryNumber: number | undefined,
  targetDateYmd: string,
  todayYmd: string,
): boolean {
  if (!luckyNumber || !diaryNumber || luckyNumber.number !== diaryNumber) {
    return false;
  }
  return luckyNumber.date === targetDateYmd || targetDateYmd === todayYmd;
}

export function computeOralSubjectRisks(params: {
  subjects: string[];
  todayYmd: string;
  selectedDateYmd?: string;
  timetable: LessonSlot[];
  grades: GradeEntry[];
  oralTrackers: Record<string, OralTrackerRecord>;
  luckyNumber?: LuckyNumberInfo | null;
  diaryNumber?: number;
}): OralSubjectRisk[] {
  const {
    subjects,
    todayYmd,
    selectedDateYmd = todayYmd,
    timetable,
    grades,
    oralTrackers,
    luckyNumber,
    diaryNumber,
  } = params;

  const luckyShield = isLuckyNumberActiveForUser(
    luckyNumber,
    diaryNumber,
    selectedDateYmd,
    todayYmd,
  );

  // Detect subjects scheduled on selectedDateYmd
  const targetDow = parseYmd(selectedDateYmd).getDay();
  const exactLessons = timetable.filter((l) => l.date === selectedDateYmd && !l.isCancelled);
  const dayLessons =
    exactLessons.length > 0
      ? exactLessons
      : targetDow >= 1 && targetDow <= 5
        ? timetable.filter((l) => l.dayOfWeek === targetDow && !l.isCancelled)
        : [];
  const todaySubjectsLower = new Set(dayLessons.map((l) => l.subject.trim().toLowerCase()));

  // Latest oral questioning grade per subject
  const latestOralGradeBySubject = new Map<string, string>();
  for (const g of grades) {
    if (!g.subject || !g.date) continue;
    const cat = `${g.category || ''} ${g.note || ''}`;
    if (!ORAL_GRADE_CATEGORY_RE.test(cat)) continue;
    const key = g.subject.trim().toLowerCase();
    const prev = latestOralGradeBySubject.get(key);
    if (!prev || g.date > prev) {
      latestOralGradeBySubject.set(key, g.date);
    }
  }

  // Merge all known subjects from timetable, subjects list, and trackers
  const allSubjectsMap = new Map<string, string>();
  for (const s of subjects) {
    const clean = s.trim();
    if (clean) allSubjectsMap.set(clean.toLowerCase(), clean);
  }
  for (const rec of Object.values(oralTrackers)) {
    const clean = rec.subject.trim();
    if (clean && !allSubjectsMap.has(clean.toLowerCase())) {
      allSubjectsMap.set(clean.toLowerCase(), clean);
    }
  }

  const results: OralSubjectRisk[] = [];

  for (const [lower, subject] of allSubjectsMap.entries()) {
    const tracker =
      oralTrackers[subject] ??
      Object.values(oralTrackers).find((r) => r.subject.trim().toLowerCase() === lower);

    const npAllowance =
      typeof tracker?.npAllowance === 'number'
        ? Math.max(0, Math.min(6, Math.round(tracker.npAllowance)))
        : DEFAULT_NP_ALLOWANCE;
    const npUsedDates = Array.isArray(tracker?.npUsedDates) ? tracker.npUsedDates : [];
    const npRemaining = Math.max(0, npAllowance - npUsedDates.length);

    const manualDate = tracker?.lastCalledDate || null;
    const gradeDate = latestOralGradeBySubject.get(lower) || null;

    let lastCalledDate: string | null = null;
    let lastCalledSource: 'manual' | 'grade' | null = null;

    if (manualDate && gradeDate) {
      if (manualDate >= gradeDate) {
        lastCalledDate = manualDate;
        lastCalledSource = 'manual';
      } else {
        lastCalledDate = gradeDate;
        lastCalledSource = 'grade';
      }
    } else if (manualDate) {
      lastCalledDate = manualDate;
      lastCalledSource = 'manual';
    } else if (gradeDate) {
      lastCalledDate = gradeDate;
      lastCalledSource = 'grade';
    }

    const daysSinceCalled = lastCalledDate ? daysBetweenYmd(lastCalledDate, selectedDateYmd) : null;

    let riskLevel: OralRiskLevel;
    if (luckyShield) {
      riskLevel = 'lucky-shield';
    } else if (daysSinceCalled !== null && daysSinceCalled <= 7) {
      riskLevel = 'low';
    } else if (daysSinceCalled !== null && daysSinceCalled <= 21) {
      riskLevel = npRemaining === 0 ? 'high' : 'moderate';
    } else {
      // Never called yet or >21 days ago
      riskLevel = 'high';
    }

    results.push({
      subject,
      npAllowance,
      npUsedDates,
      npRemaining,
      lastCalledDate,
      lastCalledSource,
      daysSinceCalled,
      riskLevel,
      hasClassToday: todaySubjectsLower.has(lower),
    });
  }

  // Sort: today's classes first, then high -> moderate -> low -> lucky-shield, then alphabetical
  const rank: Record<OralRiskLevel, number> = {
    high: 0,
    moderate: 1,
    low: 2,
    'lucky-shield': 3,
  };

  return results.sort((a, b) => {
    if (a.hasClassToday !== b.hasClassToday) return a.hasClassToday ? -1 : 1;
    if (rank[a.riskLevel] !== rank[b.riskLevel]) return rank[a.riskLevel] - rank[b.riskLevel];
    return a.subject.localeCompare(b.subject, 'pl');
  });
}

/**
 * Extracts `Term: Definition`, `Term — Definition`, `Term - Definition`, or `Q -> A` lines
 * from a Lesson Note into clean Flashcard pairs for 1-tap Cram Quiz creation.
 */
export function extractFlashcardsFromNoteContent(
  content: string,
): Array<{ front: string; back: string }> {
  const lines = content.split(/\r?\n/);
  const pairs: Array<{ front: string; back: string }> = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine
      .trim()
      .replace(/^[-*•]\s*(\[[ xX]\]\s*)?/, '')
      .replace(/^\d+[.)]\s*/, '')
      .trim();

    if (!line || line.startsWith('#') || line.length < 6) continue;

    // Try explicit separators: " -> ", " => ", ": ", " — ", " – ", " - "
    const sepMatch =
      line.match(/^(.{2,140}?)\s*(?:->|=>)\s*(.{2,400})$/) ||
      line.match(/^(.{2,140}?)\s*[—–]\s*(.{2,400})$/) ||
      line.match(/^([^:]{2,120}):\s+(.{2,400})$/) ||
      line.match(/^(.{2,120}?)\s+-\s+(.{2,400})$/);

    if (!sepMatch) continue;
    const front = sepMatch[1].replace(/\*\*/g, '').trim();
    const back = sepMatch[2].replace(/\*\*/g, '').trim();
    if (!front || !back || front.length < 2 || back.length < 2) continue;

    const dedupeKey = front.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    pairs.push({ front, back });
    if (pairs.length >= 40) break;
  }

  return pairs;
}
