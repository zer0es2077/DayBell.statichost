import type {
  LessonSlot,
  ScheduleExemption,
} from '../types';
import { getDaySchedule } from './smartEngine';

export type ClassTimerMode = 'in-class' | 'break' | 'manual' | 'idle';

export type ClassTimerUrgency = 'normal' | 'soon' | 'final';

export interface ManualClassTimer {
  label: string;
  durationSec: number;
  startedAtMs: number;
  endsAtMs: number;
}

export interface ClassTimerOverlayPrefs {
  collapsed: boolean;
  position: 'top' | 'bottom';
  dismissedSlotKey: string | null;
  manualTimer: ManualClassTimer | null;
}

export interface LiveClassTimerState {
  mode: ClassTimerMode;
  slotKey: string;
  title: string;
  subtitle: string;
  timeRange: string | null;
  currentLesson: LessonSlot | null;
  nextLesson: LessonSlot | null;
  remainingSeconds: number;
  elapsedSeconds: number;
  totalSeconds: number;
  progressPct: number;
  urgency: ClassTimerUrgency;
  hasScheduledLessonsToday: boolean;
  manualTimer: ManualClassTimer | null;
}

const PREFS_STORAGE_KEY = 'daybell_class_timer_prefs_v1';

export const DEFAULT_CLASS_TIMER_PREFS: ClassTimerOverlayPrefs = {
  collapsed: false,
  position: 'top',
  dismissedSlotKey: null,
  manualTimer: null,
};

export function loadClassTimerPrefs(): ClassTimerOverlayPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_CLASS_TIMER_PREFS;
    const parsed = JSON.parse(raw) as Partial<ClassTimerOverlayPrefs>;
    return {
      collapsed: Boolean(parsed.collapsed),
      position: parsed.position === 'bottom' ? 'bottom' : 'top',
      dismissedSlotKey:
        typeof parsed.dismissedSlotKey === 'string' ? parsed.dismissedSlotKey : null,
      manualTimer:
        parsed.manualTimer &&
        typeof parsed.manualTimer.endsAtMs === 'number' &&
        typeof parsed.manualTimer.startedAtMs === 'number' &&
        typeof parsed.manualTimer.durationSec === 'number' &&
        parsed.manualTimer.endsAtMs > Date.now()
          ? {
              label: String(parsed.manualTimer.label || '').trim(),
              durationSec: Math.max(60, parsed.manualTimer.durationSec),
              startedAtMs: parsed.manualTimer.startedAtMs,
              endsAtMs: parsed.manualTimer.endsAtMs,
            }
          : null,
    };
  } catch {
    return DEFAULT_CLASS_TIMER_PREFS;
  }
}

export function saveClassTimerPrefs(prefs: ClassTimerOverlayPrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function hhmmToSeconds(hhmm: string): number {
  const [hStr, mStr] = (hhmm || '00:00').split(':');
  const h = Math.max(0, Math.min(23, Number.parseInt(hStr || '0', 10) || 0));
  const m = Math.max(0, Math.min(59, Number.parseInt(mStr || '0', 10) || 0));
  return h * 3600 + m * 60;
}

export function formatClassTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatNowHhmm(now: Date): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function computeUrgency(remainingSeconds: number): ClassTimerUrgency {
  if (remainingSeconds <= 60) return 'final';
  if (remainingSeconds <= 300) return 'soon';
  return 'normal';
}

export function computeLiveClassTimer(params: {
  now: Date;
  todayYmd: string;
  timetable: LessonSlot[];
  exemptions: ScheduleExemption[];
  manualTimer?: ManualClassTimer | null;
}): LiveClassTimerState {
  const {
    now,
    todayYmd,
    timetable,
    exemptions,
    manualTimer = null,
  } = params;

  const schedule = getDaySchedule(todayYmd, timetable, exemptions);
  const activeLessons = schedule.activeLessons
    .map((lesson) => ({
      ...lesson,
      date: todayYmd,
    }))
    .sort(
      (a, b) =>
        hhmmToSeconds(a.startTime) - hhmmToSeconds(b.startTime) ||
        a.lessonNumber - b.lessonNumber,
    );

  const nowMs = now.getTime();
  const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

  // Next scheduled lesson after nowSec
  const upcomingLesson =
    activeLessons.find((lesson) => hhmmToSeconds(lesson.startTime) > nowSec) ?? null;

  // 1. Explicit manual timer takes precedence while running so students can time drills or off-schedule classes
  if (manualTimer && manualTimer.endsAtMs > nowMs) {
    const remainingSeconds = Math.max(0, Math.ceil((manualTimer.endsAtMs - nowMs) / 1000));
    const totalSeconds = Math.max(1, manualTimer.durationSec);
    const elapsedSeconds = Math.max(0, Math.min(totalSeconds, totalSeconds - remainingSeconds));
    const progressPct = Math.max(0, Math.min(100, (elapsedSeconds / totalSeconds) * 100));
    const endDate = new Date(manualTimer.endsAtMs);
    const startDate = new Date(manualTimer.startedAtMs);
    return {
      mode: 'manual',
      slotKey: `manual:${manualTimer.startedAtMs}`,
      title: manualTimer.label || 'Timer lekcji',
      subtitle: '',
      timeRange: `${formatNowHhmm(startDate)}–${formatNowHhmm(endDate)}`,
      currentLesson: null,
      nextLesson: upcomingLesson,
      remainingSeconds,
      elapsedSeconds,
      totalSeconds,
      progressPct,
      urgency: computeUrgency(remainingSeconds),
      hasScheduledLessonsToday: activeLessons.length > 0,
      manualTimer,
    };
  }

  // 2. Currently inside a scheduled lesson
  for (let i = 0; i < activeLessons.length; i++) {
    const lesson = activeLessons[i];
    const startSec = hhmmToSeconds(lesson.startTime);
    const endSec = hhmmToSeconds(lesson.endTime);
    if (endSec <= startSec) continue;
    if (nowSec >= startSec && nowSec < endSec) {
      const totalSeconds = endSec - startSec;
      const elapsedSeconds = nowSec - startSec;
      const remainingSeconds = endSec - nowSec;
      const progressPct = Math.max(0, Math.min(100, (elapsedSeconds / totalSeconds) * 100));
      const nextLesson = activeLessons[i + 1] ?? null;
      const metaParts: string[] = [];
      if (lesson.lessonNumber > 0) metaParts.push(`#${lesson.lessonNumber}`);
      if (lesson.room) metaParts.push(lesson.room);
      return {
        mode: 'in-class',
        slotKey: `lesson:${todayYmd}:${lesson.id}`,
        title: lesson.subject,
        subtitle: metaParts.join(' · '),
        timeRange: `${lesson.startTime}–${lesson.endTime}`,
        currentLesson: lesson,
        nextLesson,
        remainingSeconds,
        elapsedSeconds,
        totalSeconds,
        progressPct,
        urgency: computeUrgency(remainingSeconds),
        hasScheduledLessonsToday: activeLessons.length > 0,
        manualTimer: null,
      };
    }
  }

  // 3. Currently on a passing break between two scheduled lessons today (up to 40 min)
  for (let i = 0; i < activeLessons.length - 1; i++) {
    const prev = activeLessons[i];
    const next = activeLessons[i + 1];
    const breakStart = hhmmToSeconds(prev.endTime);
    const breakEnd = hhmmToSeconds(next.startTime);
    const breakLen = breakEnd - breakStart;
    if (breakLen > 0 && breakLen <= 40 * 60 && nowSec >= breakStart && nowSec < breakEnd) {
      const elapsedSeconds = nowSec - breakStart;
      const remainingSeconds = breakEnd - nowSec;
      const progressPct = Math.max(0, Math.min(100, (elapsedSeconds / breakLen) * 100));
      return {
        mode: 'break',
        slotKey: `break:${todayYmd}:${next.id}`,
        title: next.subject,
        subtitle: next.room ? next.room : '',
        timeRange: `${prev.endTime}–${next.startTime}`,
        currentLesson: null,
        nextLesson: next,
        remainingSeconds,
        elapsedSeconds,
        totalSeconds: breakLen,
        progressPct,
        urgency: computeUrgency(remainingSeconds),
        hasScheduledLessonsToday: activeLessons.length > 0,
        manualTimer: null,
      };
    }
  }

  return {
    mode: 'idle',
    slotKey: 'idle',
    title: '',
    subtitle: '',
    timeRange: null,
    currentLesson: null,
    nextLesson: upcomingLesson,
    remainingSeconds: 0,
    elapsedSeconds: 0,
    totalSeconds: 0,
    progressPct: 0,
    urgency: 'normal',
    hasScheduledLessonsToday: activeLessons.length > 0,
    manualTimer: null,
  };
}
