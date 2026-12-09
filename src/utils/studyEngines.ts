import type {
  AppLanguage,
  AttendanceSubjectRecord,
  DayOfWeek,
  FlashcardDeck,
  FlashcardItem,
  FocusSessionLog,
  GradeEntry,
  HomeworkItem,
  ImportBatchResult,
  LessonSlot,
  OneOffTask,
  ScheduleExemption,
  SchoolMessage,
  SchoolTest,
  SharedPackPayload,
  Sm2Rating,
} from '../types';
import { tr } from './i18n';
import { classifyLibrusEntry, isSkippedOptional } from './librusClassifier';
import { addDaysYmd, parseYmd } from './packingEngine';

// ============================================================================
// 1. ZERO-COST WEB AUDIO FOCUS SOUNDSCAPE ENGINE (OFFLINE, $0)
// ============================================================================

export type FocusNoiseKind = 'off' | 'brown' | 'rain' | 'lofi';

export class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private currentKind: FocusNoiseKind = 'off';
  private volume = 0.25;

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public start(kind: FocusNoiseKind, volume?: number): void {
    if (typeof volume === 'number') this.volume = Math.max(0, Math.min(1, volume));
    if (kind === 'off') {
      this.stop();
      return;
    }
    if (this.currentKind === kind && this.ctx && this.ctx.state === 'running') {
      this.setVolume(this.volume);
      return;
    }
    this.stop();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(0.01, this.volume), ctx.currentTime + 0.35);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;
    this.currentKind = kind;
    this.activeNodes = [master];

    if (kind === 'brown' || kind === 'rain') {
      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === 'brown') {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 3.2;
        } else {
          // Pink-ish soft rainfall texture
          lastOut = lastOut * 0.88 + white * 0.12;
          data[i] = lastOut * 1.9 + white * 0.08;
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = kind === 'brown' ? 'lowpass' : 'bandpass';
      filter.frequency.value = kind === 'brown' ? 320 : 1200;
      filter.Q.value = kind === 'brown' ? 0.8 : 0.45;

      source.connect(filter);
      filter.connect(master);
      source.start();
      this.activeNodes.push(source, filter);
    } else if (kind === 'lofi') {
      // Warm harmonic chord hum (Cmaj7 low register) with gentle lowpass sweep
      const freqs = [130.81, 164.81, 196.0, 246.94];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.connect(master);
      this.activeNodes.push(filter);

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.activeNodes.push(lfo, lfoGain);

      for (const f of freqs) {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = f;
        oscGain.gain.value = 0.14;
        osc.connect(oscGain);
        oscGain.connect(filter);
        osc.start();
        this.activeNodes.push(osc, oscGain);
      }
    }
  }

  public playBellChime(): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.95);
      window.setTimeout(() => void ctx.close(), 1100);
    } catch {
      // Audio playback blocked by autoplay policy
    }
  }

  public stop(): void {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    this.activeNodes = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.currentKind = 'off';
  }
}

// ============================================================================
// 2. SM-2 SPACED REPETITION ENGINE & OWN-AI FLASHCARD GENERATOR PROMPT
// ============================================================================

export function applySm2Review(
  card: FlashcardItem,
  rating: Sm2Rating,
  todayYmd: string,
): FlashcardItem {
  const qualityMap: Record<Sm2Rating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];
  let ef = card.easeFactor || 2.5;
  let reps = card.repetitions || 0;
  let interval = card.intervalDays || 0;

  if (q < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) {
      interval = rating === 'easy' ? 4 : 1;
    } else if (reps === 1) {
      interval = rating === 'hard' ? 3 : rating === 'easy' ? 8 : 6;
    } else {
      const mult = rating === 'hard' ? 1.2 : rating === 'easy' ? ef * 1.3 : ef;
      interval = Math.max(1, Math.round(interval * mult));
    }
    reps += 1;
  }

  ef = Math.max(1.3, Number((ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)));
  const nextReviewDate = rating === 'again' ? todayYmd : addDaysYmd(todayYmd, interval);

  return {
    ...card,
    easeFactor: ef,
    intervalDays: interval,
    repetitions: reps,
    nextReviewDate,
  };
}

export function getDueCardsForDeck(deck: FlashcardDeck, todayYmd: string): FlashcardItem[] {
  return deck.cards.filter((c) => !c.nextReviewDate || c.nextReviewDate <= todayYmd);
}

export function buildOwnAiFlashcardsPrompt(
  subject: string,
  topic: string,
  notesText: string,
  lang: AppLanguage,
): string {
  const snippet = notesText.trim().slice(0, 3500);
  if (lang === 'en') {
    return [
      `Create 10–15 concise active-recall study flashcards for ${subject || 'School'} (${topic || 'Upcoming exam'}).`,
      `Return ONLY valid JSON matching this exact schema (no markdown commentary):`,
      `{"title":"${topic || subject}","subject":"${subject || 'School'}","cards":[{"front":"Short clear question","back":"Concise exact answer"}]}`,
      snippet ? `\nStudy notes / scope:\n${snippet}` : `\nFocus on the most frequently tested definitions, formulas, and cause-and-effect questions.`,
    ].join('\n');
  }
  return [
    `Stwórz 10–15 zwięzłych fiszek do nauki aktywnego przypominania z przedmiotu: ${subject || 'Szkoła'} (temat: ${topic || 'Sprawdzian'}).`,
    `Zwróć WYŁĄCZNIE poprawny JSON zgodny z tym schematem (bez dodatkowego komentarza):`,
    `{"title":"${topic || subject}","subject":"${subject || 'Szkoła'}","cards":[{"front":"Krótkie, konkretne pytanie","back":"Zwięzła, dokładna odpowiedź"}]}`,
    snippet
      ? `\nNotatki / zakres materiału:\n${snippet}`
      : `\nSkup się na najważniejszych pojęciach, wzorach, datach i pytaniach, które najczęściej pojawiają się na sprawdzianach.`,
  ].join('\n');
}

export function parseOwnAiFlashcardsJson(
  raw: string,
  todayYmd: string,
  fallbackSubject: string,
  fallbackTitle: string,
): { title: string; subject: string; cards: FlashcardItem[] } | null {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  // Support either JSON or simple "Question :: Answer" / "Question - Answer" lines
  try {
    const startIdx = cleaned.indexOf('{');
    const arrIdx = cleaned.indexOf('[');
    let parsed: unknown;
    if (startIdx >= 0 && (arrIdx < 0 || startIdx < arrIdx)) {
      parsed = JSON.parse(cleaned.slice(startIdx, cleaned.lastIndexOf('}') + 1));
    } else if (arrIdx >= 0) {
      parsed = { cards: JSON.parse(cleaned.slice(arrIdx, cleaned.lastIndexOf(']') + 1)) };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as {
        title?: string;
        subject?: string;
        cards?: Array<{ front?: string; back?: string; f?: string; b?: string; q?: string; a?: string }>;
      };
      const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
      const cards: FlashcardItem[] = rawCards
        .map((c, idx) => {
          const front = String(c.front ?? c.f ?? c.q ?? '').trim();
          const back = String(c.back ?? c.b ?? c.a ?? '').trim();
          if (!front || !back) return null;
          return {
            id: `fc-${Date.now()}-${idx}`,
            front,
            back,
            easeFactor: 2.5,
            intervalDays: 0,
            repetitions: 0,
            nextReviewDate: todayYmd,
          };
        })
        .filter((x): x is FlashcardItem => Boolean(x));
      if (cards.length > 0) {
        return {
          title: (obj.title || fallbackTitle || 'Fiszki').trim(),
          subject: (obj.subject || fallbackSubject || 'Szkoła').trim(),
          cards,
        };
      }
    }
  } catch {
    // Fall through to plain-text line parsing
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const cards: FlashcardItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const sepMatch = lines[i].match(/^(.+?)\s*(?:::|\t|\|)\s*(.+)$/);
    if (sepMatch) {
      cards.push({
        id: `fc-${Date.now()}-${i}`,
        front: sepMatch[1].trim(),
        back: sepMatch[2].trim(),
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        nextReviewDate: todayYmd,
      });
    }
  }
  if (cards.length === 0) return null;
  return {
    title: fallbackTitle || 'Fiszki',
    subject: fallbackSubject || 'Szkoła',
    cards,
  };
}

// ============================================================================
// 3. POLISH WEIGHTED GRADES, GOAL SIMULATOR & 50% ATTENDANCE GUARD
// ============================================================================

export function parsePolishGradeValue(rawLabel: string): number | null {
  const clean = rawLabel.trim().replace(',', '.').replace(/=$/, '');
  if (!clean) return null;
  const plusMinus = clean.match(/^([1-6])([+-])$/);
  if (plusMinus) {
    const base = Number(plusMinus[1]);
    return plusMinus[2] === '+' ? Math.min(6, base + 0.5) : Math.max(1, base - 0.25);
  }
  const reversePlusMinus = clean.match(/^([+-])([1-6])$/);
  if (reversePlusMinus) {
    const base = Number(reversePlusMinus[2]);
    return reversePlusMinus[1] === '+' ? Math.min(6, base + 0.5) : Math.max(1, base - 0.25);
  }
  const slashGrade = clean.match(/^([1-6])\/([1-6])$/);
  if (slashGrade) {
    const a = Number(slashGrade[1]);
    const b = Number(slashGrade[2]);
    return Number(((a + b) / 2).toFixed(2));
  }
  const num = Number(clean);
  if (Number.isFinite(num) && num >= 1 && num <= 6) {
    return num;
  }
  return null;
}

export function computeWeightedAverage(grades: GradeEntry[]): {
  average: number | null;
  totalWeight: number;
  weightedSum: number;
} {
  let weightedSum = 0;
  let totalWeight = 0;
  for (const g of grades) {
    if (g.countsToAverage === false) continue;
    if (g.gradeKind && g.gradeKind !== 'constituent') continue;
    if (!Number.isFinite(g.numericValue) || g.numericValue <= 0 || g.weight <= 0) continue;
    weightedSum += g.numericValue * g.weight;
    totalWeight += g.weight;
  }
  if (totalWeight === 0) return { average: null, totalWeight: 0, weightedSum: 0 };
  return {
    average: Number((weightedSum / totalWeight).toFixed(2)),
    totalWeight,
    weightedSum,
  };
}

export function simulateNeededGrade(
  grades: GradeEntry[],
  targetAverage: number,
  nextWeight: number,
): {
  neededValue: number;
  achievable: boolean;
  alreadyMet: boolean;
  projectedIfMax: number;
} {
  const { average, totalWeight, weightedSum } = computeWeightedAverage(grades);
  const w = Math.max(1, nextWeight);
  const needed = (targetAverage * (totalWeight + w) - weightedSum) / w;
  const projectedIfMax = (weightedSum + 6 * w) / (totalWeight + w);
  return {
    neededValue: Number(Math.max(1, needed).toFixed(2)),
    achievable: needed <= 6.001,
    alreadyMet: average !== null && average >= targetAverage,
    projectedIfMax: Number(projectedIfMax.toFixed(2)),
  };
}

export function computeAttendanceStats(rec: AttendanceSubjectRecord): {
  total: number;
  presentEffective: number;
  percent: number;
  status: 'safe' | 'caution' | 'danger';
  safeAbsencesLeft: number;
  classesNeededToReach50: number;
} {
  const presentEffective = Math.max(0, rec.attended) + Math.max(0, rec.late);
  const absent = Math.max(0, rec.absent);
  const total = presentEffective + absent;
  if (total === 0) {
    return {
      total: 0,
      presentEffective: 0,
      percent: 100,
      status: 'safe',
      safeAbsencesLeft: 0,
      classesNeededToReach50: 0,
    };
  }
  const percent = Number(((presentEffective / total) * 100).toFixed(1));
  const status: 'safe' | 'caution' | 'danger' =
    percent >= 75 ? 'safe' : percent >= 55 ? 'caution' : 'danger';

  // How many MORE consecutive absences while staying > 50% (i.e. presentEffective / (total + x) > 0.5)
  // presentEffective > 0.5 * (presentEffective + absent + x) => x < presentEffective - absent
  const safeAbsencesLeft = Math.max(0, presentEffective - absent - 1);
  // How many consecutive attended classes needed to exceed 50%:
  // (presentEffective + y) / (total + y) > 0.5 => presentEffective + y > absent => y = absent - presentEffective + 1
  const classesNeededToReach50 =
    percent > 50 ? 0 : Math.max(1, absent - presentEffective + 1);

  return {
    total,
    presentEffective,
    percent,
    status,
    safeAbsencesLeft,
    classesNeededToReach50,
  };
}

export function parsePastedGradesText(raw: string, todayYmd: string): GradeEntry[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: GradeEntry[] = [];
  let currentSubject = 'Szkoła';
  let idx = 0;

  for (const line of lines) {
    // Pattern 1: "Matematyka: 5 (waga 3), 4+ (2), 3" or "Matematyka\t5, 4+, 3"
    const subPrefix = line.match(
      /^([A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż.\s-]{3,35})\s*(?::|\t|\|)\s*(.+)$/,
    );
    let body = line;
    if (subPrefix && !/^(waga|ocena|kategoria|data|średnia)/i.test(subPrefix[1].trim())) {
      currentSubject = subPrefix[1].trim();
      body = subPrefix[2].trim();
    } else if (/^[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż\s-]{2,32}$/.test(line) && !/\d/.test(line)) {
      currentSubject = line;
      continue;
    }

    // Match grade tokens like "5 (waga 3)", "4+ [2]", "3- x2", or standalone "5"
    const tokenRegex =
      /(?:^|[\s,;])([1-6][+-]?|[+-][1-6])(?:\s*(?:\((?:waga\s*)?(\d)\)|\[(\d)\]|x(\d)|w(\d)))?(?=$|[\s,;])/gi;
    let m: RegExpExecArray | null;
    while ((m = tokenRegex.exec(body)) !== null) {
      const label = m[1].trim();
      const val = parsePolishGradeValue(label);
      if (val === null) continue;
      const weightStr = m[2] || m[3] || m[4] || m[5];
      const weight = weightStr ? Math.max(1, Math.min(6, Number(weightStr))) : 1;
      out.push({
        id: `gr-${Date.now()}-${idx++}`,
        subject: currentSubject,
        label,
        numericValue: val,
        weight,
        category: weight >= 3 ? 'Sprawdzian' : weight === 2 ? 'Kartkówka' : 'Ocena',
        date: todayYmd,
      });
    }
  }
  return out;
}

// ============================================================================
// 4. 14-DAY WORKLOAD RADAR & STUDY STREAK ENGINE
// ============================================================================

export interface WorkloadRadarDay {
  date: string;
  examCount: number;
  homeworkCount: number;
  taskCount: number;
  score: number;
  level: 'light' | 'moderate' | 'heavy' | 'critical';
  highlights: string[];
}

export function buildWorkloadRadarDays(
  startDateYmd: string,
  daysCount: number,
  tests: SchoolTest[],
  homework: HomeworkItem[],
  oneOffTasks: OneOffTask[],
): WorkloadRadarDay[] {
  const activeTests = tests.filter((t) => !isSkippedOptional(t));
  const activeHw = homework.filter((h) => !h.completed && !isSkippedOptional(h));
  const activeTasks = oneOffTasks.filter((t) => !t.completed && !isSkippedOptional(t));

  const days: WorkloadRadarDay[] = [];
  for (let i = 0; i < daysCount; i++) {
    const date = addDaysYmd(startDateYmd, i);
    const dayTests = activeTests.filter((t) => t.date === date);
    const dayHw = activeHw.filter((h) => h.dueDate === date);
    const dayTasks = activeTasks.filter((t) => t.deadlineDate === date || t.targetDate === date);

    const score = dayTests.length * 3 + dayHw.length * 1.5 + dayTasks.length;
    const level: WorkloadRadarDay['level'] =
      score >= 6 || dayTests.length >= 2
        ? 'critical'
        : score >= 3.5 || dayTests.length === 1
          ? 'heavy'
          : score >= 1.5
            ? 'moderate'
            : 'light';

    const highlights: string[] = [
      ...dayTests.map((t) => `${t.subject}: ${t.title}`),
      ...dayHw.slice(0, 2).map((h) => `${h.subject}: ${h.title}`),
      ...dayTasks.slice(0, 1).map((t) => t.title),
    ];

    days.push({
      date,
      examCount: dayTests.length,
      homeworkCount: dayHw.length,
      taskCount: dayTasks.length,
      score,
      level,
      highlights,
    });
  }
  return days;
}

export function computeFocusStreaks(
  logs: FocusSessionLog[],
  todayYmd: string,
): {
  currentStreak: number;
  bestStreak: number;
  todayMinutes: number;
  weekMinutes: number;
  totalSessions: number;
  last7Days: Array<{ date: string; minutes: number; active: boolean }>;
} {
  const minutesByDate = new Map<string, number>();
  for (const log of logs) {
    minutesByDate.set(log.date, (minutesByDate.get(log.date) ?? 0) + log.minutes);
  }

  const todayMinutes = minutesByDate.get(todayYmd) ?? 0;

  // Current streak (counts today if active, or up to yesterday so streak doesn't break mid-day)
  let currentStreak = 0;
  const startOffset = todayMinutes > 0 ? 0 : -1;
  for (let offset = startOffset; offset >= -365; offset--) {
    const d = addDaysYmd(todayYmd, offset);
    if ((minutesByDate.get(d) ?? 0) > 0) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  // Best streak across recorded dates
  const sortedDates = Array.from(minutesByDate.entries())
    .filter(([, mins]) => mins > 0)
    .map(([d]) => d)
    .sort();
  let bestStreak = 0;
  let running = 0;
  let prev: string | null = null;
  for (const d of sortedDates) {
    if (prev && addDaysYmd(prev, 1) === d) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prev = d;
  }

  const last7Days: Array<{ date: string; minutes: number; active: boolean }> = [];
  let weekMinutes = 0;
  for (let i = -6; i <= 0; i++) {
    const date = addDaysYmd(todayYmd, i);
    const mins = minutesByDate.get(date) ?? 0;
    weekMinutes += mins;
    last7Days.push({ date, minutes: mins, active: mins > 0 });
  }

  return {
    currentStreak,
    bestStreak: Math.max(bestStreak, currentStreak),
    todayMinutes,
    weekMinutes,
    totalSessions: logs.length,
    last7Days,
  };
}

// ============================================================================
// 5. RFC 5545 .ICS CALENDAR EXPORT (APPLE / GOOGLE / OUTLOOK)
// ============================================================================

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsDate(ymd: string): string {
  return ymd.replace(/-/g, '');
}

function toIcsLocalDateTime(ymd: string, hhmm: string): string {
  const [h = '08', m = '00'] = hhmm.split(':');
  return `${toIcsDate(ymd)}T${h.padStart(2, '0')}${m.padStart(2, '0')}00`;
}

export function buildSchoolIcsCalendar(params: {
  timetable: LessonSlot[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  weekStartYmd: string;
  lang: AppLanguage;
}): string {
  const { timetable, tests, homework, weekStartYmd, lang } = params;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DayBell//School Companion//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(tr(lang, 'DayBell — Plan i Sprawdziany', 'DayBell — Schedule & Exams'))}`,
  ];

  // 1. Weekly recurring classes (RRULE:FREQ=WEEKLY)
  for (const lesson of timetable) {
    if (lesson.isCancelled) continue;
    const baseDate = addDaysYmd(weekStartYmd, Math.max(0, lesson.dayOfWeek - 1));
    lines.push(
      'BEGIN:VEVENT',
      `UID:daybell-lesson-${lesson.id}@daybell.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${toIcsLocalDateTime(baseDate, lesson.startTime)}`,
      `DTEND:${toIcsLocalDateTime(baseDate, lesson.endTime)}`,
      'RRULE:FREQ=WEEKLY;COUNT=20',
      `SUMMARY:${escapeIcsText(lesson.subject)}`,
      ...(lesson.room ? [`LOCATION:${escapeIcsText(`${tr(lang, 'Sala', 'Room')} ${lesson.room}`)}`] : []),
      'END:VEVENT',
    );
  }

  // 2. Upcoming Exams (all-day VEVENTs, excluding skipped optional)
  for (const test of tests) {
    if (isSkippedOptional(test)) continue;
    const nextDay = addDaysYmd(test.date, 1);
    const optTag = test.isOptional ? ` [${tr(lang, 'Opcjonalne', 'Optional')}]` : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:daybell-exam-${test.id}@daybell.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(test.date)}`,
      `DTEND;VALUE=DATE:${toIcsDate(nextDay)}`,
      `SUMMARY:${escapeIcsText(`[${test.category || tr(lang, 'Sprawdzian', 'Exam')}] ${test.subject}: ${test.title}${optTag}`)}`,
      ...(test.description ? [`DESCRIPTION:${escapeIcsText(test.description)}`] : []),
      'END:VEVENT',
    );
  }

  // 3. Active Homework Deadlines
  for (const hw of homework) {
    if (hw.completed || isSkippedOptional(hw)) continue;
    const nextDay = addDaysYmd(hw.dueDate, 1);
    const suppliesText =
      hw.neededSupplies.length > 0
        ? `\n${tr(lang, 'Materiały:', 'Supplies:')} ${hw.neededSupplies.join(', ')}`
        : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:daybell-hw-${hw.id}@daybell.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(hw.dueDate)}`,
      `DTEND;VALUE=DATE:${toIcsDate(nextDay)}`,
      `SUMMARY:${escapeIcsText(`[${tr(lang, 'Praca domowa', 'Homework')}] ${hw.subject}: ${hw.title}`)}`,
      `DESCRIPTION:${escapeIcsText(`${hw.notes || hw.title}${suppliesText}`)}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(content: string, filename = 'daybell-schedule.ics'): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// 6. VULCAN UONET+ PASTE PARSER (ROUTES INTO INTERACTIVE IMPORT REVIEW)
// ============================================================================

const POLISH_DAY_MAP: Record<string, DayOfWeek> = {
  poniedziałek: 1,
  poniedzialek: 1,
  pon: 1,
  wtorek: 2,
  wt: 2,
  środa: 3,
  sroda: 3,
  śr: 3,
  sr: 3,
  czwartek: 4,
  czw: 4,
  piątek: 5,
  piatek: 5,
  pt: 5,
};

function parseVulcanDate(text: string, fallbackYmd: string): string | null {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const dm = text.match(/\b(\d{1,2})\.(\d{1,2})\b/);
  if (dm) {
    const year = fallbackYmd.slice(0, 4);
    const m = Number(dm[2]);
    const d = Number(dm[1]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

export function parseVulcanTextLocally(
  rawText: string,
  todayYmd: string,
  weekStartYmd: string,
): ImportBatchResult {
  const lessons: LessonSlot[] = [];
  const tests: SchoolTest[] = [];
  const homework: HomeworkItem[] = [];
  const oneOffTasks: OneOffTask[] = [];
  const exemptions: ScheduleExemption[] = [];
  const messages: SchoolMessage[] = [];

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, ' ').trim())
    .filter(Boolean);

  let currentDay: DayOfWeek = 1;
  let currentDate = todayYmd;
  let seq = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.toLowerCase();

    // Detect day header like "Poniedziałek 12.05.2025" or "Wtorek"
    for (const [key, dow] of Object.entries(POLISH_DAY_MAP)) {
      if (lower === key || lower.startsWith(`${key} `) || lower.startsWith(`${key},`)) {
        currentDay = dow;
        const headerDate = parseVulcanDate(line, todayYmd);
        if (headerDate) currentDate = headerDate;
        break;
      }
    }

    const lineDate = parseVulcanDate(line, todayYmd);
    if (lineDate) {
      currentDate = lineDate;
      const dObj = parseYmd(lineDate);
      const jsDow = dObj.getDay();
      if (jsDow >= 1 && jsDow <= 5) currentDay = jsDow as DayOfWeek;
    }

    // Detect Vulcan timetable row: "1  08:00 - 08:45  Matematyka  s. 204"
    const lessonMatch = line.match(
      /^(?:(\d{1,2})\.?\s+)?(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})\s+(.+)$/,
    );
    if (lessonMatch) {
      const lessonNumber = lessonMatch[1] ? Number(lessonMatch[1]) : lessons.filter((l) => l.dayOfWeek === currentDay).length + 1;
      const startTime = lessonMatch[2].padStart(5, '0');
      const endTime = lessonMatch[3].padStart(5, '0');
      let rest = lessonMatch[4].trim();
      let room = '';
      const roomMatch = rest.match(/(?:sala|s\.)\s*([A-Za-z0-9-]+)/i);
      if (roomMatch) {
        room = roomMatch[1];
        rest = rest.replace(roomMatch[0], '').trim();
      }
      const isCancelled = /odwo[lł]an|nieobecno[sś][cć]|brak\s+zaj[eę][cć]/i.test(rest);
      const isSubstitution = /zast[eę]pstw/i.test(rest);
      const subject = rest
        .split(/\t|\s{2,}/)[0]
        .replace(/[-–]\s*$/, '')
        .trim();
      if (subject && subject.length >= 2) {
        lessons.push({
          id: `vulcan-lesson-${Date.now()}-${seq++}`,
          date: addDaysYmd(weekStartYmd, currentDay - 1),
          dayOfWeek: currentDay,
          lessonNumber,
          startTime,
          endTime,
          subject,
          teacher: '',
          room,
          isCancelled,
          isSubstitution,
        });
        continue;
      }
    }

    // Detect Vulcan Sprawdziany / Zadania domowe rows (tab-separated or labeled)
    if (line.length < 5 || /^(lp|godzina|lekcja|przedmiot|rodzaj|opis|data)\b/i.test(lower)) {
      continue;
    }
    const cols = line.split(/\t+|\s*\|\s*/).map((c) => c.trim()).filter(Boolean);
    let subject = 'Szkoła';
    let category = '';
    let content = line;

    if (cols.length >= 3) {
      const firstDate = parseVulcanDate(cols[0], todayYmd);
      if (firstDate) {
        currentDate = firstDate;
        subject = cols[1] || 'Szkoła';
        category = cols.length >= 4 ? cols[2] : '';
        content = cols.slice(cols.length >= 4 ? 3 : 2).join(' — ');
      } else {
        subject = cols[0];
        category = cols[1];
        content = cols.slice(2).join(' — ');
      }
    } else {
      const colonMatch = line.match(/^([A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż.\s-]{3,32}):\s*(.+)$/);
      if (colonMatch) {
        subject = colonMatch[1].trim();
        content = colonMatch[2].trim();
      }
    }

    // Skip standalone day headers we already processed
    if (Object.keys(POLISH_DAY_MAP).some((k) => lower === k || lower.startsWith(`${k} `)) && cols.length === 1) {
      continue;
    }

    const cls = classifyLibrusEntry({
      categoryName: category,
      title: content,
      content,
    });

    if (cls.kind === 'exam') {
      tests.push({
        id: `vulcan-test-${Date.now()}-${seq++}`,
        date: currentDate,
        subject,
        category: cls.examCategory || category || 'Sprawdzian',
        title: content.slice(0, 120),
        description: content,
        teacher: '',
        source: 'librus-import',
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'homework') {
      homework.push({
        id: `vulcan-hw-${Date.now()}-${seq++}`,
        subject,
        dueDate: currentDate,
        title: content.slice(0, 140),
        notes: content.length > 140 ? content : undefined,
        neededSupplies: cls.neededSupplies,
        completed: false,
        source: 'import',
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'task') {
      oneOffTasks.push({
        id: `vulcan-task-${Date.now()}-${seq++}`,
        title: subject !== 'Szkoła' ? `${subject}: ${content.slice(0, 120)}` : content.slice(0, 120),
        notes: cls.neededSupplies.length > 0 ? cls.neededSupplies.join(', ') : undefined,
        priority: 'normal',
        location: 'anywhere',
        deadlineDate: currentDate,
        targetDate: currentDate,
        completed: false,
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'exemption') {
      exemptions.push({
        id: `vulcan-ex-${Date.now()}-${seq++}`,
        date: currentDate,
        kind: cls.exemptionKind || 'skip-subject',
        subject: subject !== 'Szkoła' ? subject : undefined,
        reason: content.slice(0, 120),
      });
    } else if (content.length >= 8) {
      messages.push({
        id: `vulcan-msg-${Date.now()}-${seq++}`,
        kind: 'announcement',
        channel: 'librus',
        title: subject !== 'Szkoła' ? `${subject}: ${content.slice(0, 90)}` : content.slice(0, 90),
        author: 'Vulcan UONET+',
        date: currentDate,
        body: content,
        unread: true,
        source: 'import',
      });
    }
  }

  return {
    summary: `Vulcan UONET+: ${lessons.length} lekcji, ${tests.length} sprawdzianów, ${homework.length} prac domowych`,
    lessons,
    tests,
    homework,
    oneOffTasks,
    exemptions,
    messages,
  };
}

// ============================================================================
// 7. SERVERLESS COMPRESSED #share= QR PACK ENCODER / DECODER ($0)
// ============================================================================

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encodeSharedPackToUrl(payload: SharedPackPayload): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  let prefix = 'u_';
  let dataBytes = jsonBytes;

  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      void writer.write(jsonBytes);
      void writer.close();
      const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      if (compressed.length < jsonBytes.length) {
        prefix = 'z_';
        dataBytes = compressed;
      }
    } catch {
      // fallback to uncompressed UTF-8 base64url
    }
  }

  const encoded = `${prefix}${bytesToBase64Url(dataBytes)}`;
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#share=${encoded}`;
}

export async function decodeSharedPackFromText(input: string): Promise<SharedPackPayload | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hashMatch = trimmed.match(/#share=([zu]_[A-Za-z0-9_-]+)/);
  const directMatch = !hashMatch ? trimmed.match(/^([zu]_[A-Za-z0-9_-]+)$/) : null;
  const token = hashMatch?.[1] ?? directMatch?.[1];
  if (!token) return null;
  return decodeSharedPackFromHash(`#share=${token}`);
}

export async function decodeSharedPackFromHash(hash: string): Promise<SharedPackPayload | null> {
  const match = hash.match(/#share=([zu]_[A-Za-z0-9_-]+)/);
  if (!match) return null;
  const token = match[1];
  if (token.length > 24000) return null;

  const isCompressed = token.startsWith('z_');
  let rawBytes: Uint8Array;
  try {
    rawBytes = base64UrlToBytes(token.slice(2));
  } catch {
    return null;
  }

  let jsonBytes: Uint8Array;
  if (isCompressed && typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(new Uint8Array(rawBytes));
      void writer.close();
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const MAX_DECOMPRESSED_BYTES = 96000;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_DECOMPRESSED_BYTES) {
            void reader.cancel();
            return null;
          }
          chunks.push(value);
        }
      }
      jsonBytes = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        jsonBytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } catch {
      return null;
    }
  } else if (isCompressed) {
    return null;
  } else {
    if (rawBytes.byteLength > 96000) return null;
    jsonBytes = rawBytes;
  }

  try {
    const raw = JSON.parse(new TextDecoder().decode(jsonBytes)) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;

    if (raw.kind === 'flashcards') {
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 140) : '';
      const subject = typeof raw.subject === 'string' ? raw.subject.trim().slice(0, 80) : '';
      if (!title || !Array.isArray(raw.cards)) return null;
      const cards = raw.cards
        .slice(0, 80)
        .map((c) => {
          if (!c || typeof c !== 'object') return null;
          const obj = c as { f?: unknown; b?: unknown };
          const f = typeof obj.f === 'string' ? obj.f.trim().slice(0, 500) : '';
          const b = typeof obj.b === 'string' ? obj.b.trim().slice(0, 800) : '';
          return f && b ? { f, b } : null;
        })
        .filter((x): x is { f: string; b: string } => Boolean(x));
      if (cards.length === 0) return null;
      return {
        v: 1,
        kind: 'flashcards',
        title,
        subject: subject || 'Szkoła',
        cards,
      };
    }

    if (raw.kind === 'exam-notes') {
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 140) : '';
      const subject = typeof raw.subject === 'string' ? raw.subject.trim().slice(0, 80) : '';
      const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '';
      const category =
        typeof raw.category === 'string' && raw.category.trim()
          ? raw.category.trim().slice(0, 60)
          : 'Sprawdzian';
      if (!title || !subject || !date || !Array.isArray(raw.notes)) return null;
      const notes = raw.notes
        .slice(0, 40)
        .map((n) => (typeof n === 'string' ? n.trim().slice(0, 1200) : ''))
        .filter(Boolean);
      if (notes.length === 0) return null;
      return {
        v: 1,
        kind: 'exam-notes',
        subject,
        title,
        date,
        category,
        notes,
      };
    }

    if (raw.kind === 'lesson-note') {
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 160) : '';
      const subject = typeof raw.subject === 'string' ? raw.subject.trim().slice(0, 80) : '';
      const lessonDate =
        typeof raw.lessonDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lessonDate)
          ? raw.lessonDate
          : '';
      const content = typeof raw.content === 'string' ? raw.content.trim().slice(0, 8000) : '';
      if (!title || !subject || !lessonDate || !content) return null;
      const lessonNumber =
        typeof raw.lessonNumber === 'number' && Number.isFinite(raw.lessonNumber)
          ? Math.max(0, Math.min(14, Math.round(raw.lessonNumber)))
          : undefined;
      const teacher =
        typeof raw.teacher === 'string' && raw.teacher.trim()
          ? raw.teacher.trim().slice(0, 80)
          : undefined;
      const room =
        typeof raw.room === 'string' && raw.room.trim()
          ? raw.room.trim().slice(0, 30)
          : undefined;
      return {
        v: 1,
        kind: 'lesson-note',
        subject,
        title,
        lessonDate,
        lessonNumber,
        teacher,
        room,
        content,
      };
    }

    if (raw.kind === 'exam-bundle') {
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 140) : '';
      const subject = typeof raw.subject === 'string' ? raw.subject.trim().slice(0, 80) : '';
      const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '';
      const category =
        typeof raw.category === 'string' && raw.category.trim()
          ? raw.category.trim().slice(0, 60)
          : 'Sprawdzian';
      if (!title || !subject || !date) return null;
      const description =
        typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim().slice(0, 1200)
          : undefined;
      const notes = Array.isArray(raw.notes)
        ? raw.notes
            .slice(0, 40)
            .map((n) => (typeof n === 'string' ? n.trim().slice(0, 1200) : ''))
            .filter(Boolean)
        : [];
      const syllabus = Array.isArray(raw.syllabus)
        ? raw.syllabus
            .slice(0, 40)
            .map((s) => (typeof s === 'string' ? s.trim().slice(0, 200) : ''))
            .filter(Boolean)
        : undefined;
      const cards = Array.isArray(raw.cards)
        ? raw.cards
            .slice(0, 60)
            .map((c) => {
              if (!c || typeof c !== 'object') return null;
              const obj = c as { f?: unknown; b?: unknown };
              const f = typeof obj.f === 'string' ? obj.f.trim().slice(0, 400) : '';
              const b = typeof obj.b === 'string' ? obj.b.trim().slice(0, 600) : '';
              return f && b ? { f, b } : null;
            })
            .filter((x): x is { f: string; b: string } => Boolean(x))
        : undefined;
      return {
        v: 1,
        kind: 'exam-bundle',
        subject,
        title,
        date,
        category,
        description,
        notes,
        syllabus: syllabus && syllabus.length > 0 ? syllabus : undefined,
        cards: cards && cards.length > 0 ? cards : undefined,
      };
    }

    if (raw.kind === 'timetable-week') {
      const weekStart =
        typeof raw.weekStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.weekStart)
          ? raw.weekStart
          : '';
      if (!weekStart || !Array.isArray(raw.lessons)) return null;
      const schoolClass =
        typeof raw.schoolClass === 'string' && raw.schoolClass.trim()
          ? raw.schoolClass.trim().slice(0, 40)
          : undefined;
      const lessons = raw.lessons
        .slice(0, 65)
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const o = item as Record<string, unknown>;
          const d = typeof o.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.d) ? o.d : '';
          const dow = typeof o.dow === 'number' && o.dow >= 1 && o.dow <= 5 ? (o.dow as 1 | 2 | 3 | 4 | 5) : null;
          const n = typeof o.n === 'number' && Number.isFinite(o.n) ? Math.max(0, Math.min(14, Math.round(o.n))) : 1;
          const s = typeof o.s === 'string' && /^\d{2}:\d{2}$/.test(o.s) ? o.s : '';
          const e = typeof o.e === 'string' && /^\d{2}:\d{2}$/.test(o.e) ? o.e : '';
          const sub = typeof o.sub === 'string' ? o.sub.trim().slice(0, 80) : '';
          if (!d || !dow || !s || !e || !sub) return null;
          return {
            d,
            dow,
            n,
            s,
            e,
            sub,
            t: typeof o.t === 'string' && o.t.trim() ? o.t.trim().slice(0, 60) : undefined,
            r: typeof o.r === 'string' && o.r.trim() ? o.r.trim().slice(0, 24) : undefined,
            c: o.c === 1 ? (1 as const) : undefined,
            u: o.u === 1 ? (1 as const) : undefined,
            note: typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, 140) : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (lessons.length === 0) return null;
      return {
        v: 1,
        kind: 'timetable-week',
        weekStart,
        schoolClass,
        lessons,
      };
    }
  } catch {
    return null;
  }
  return null;
}
