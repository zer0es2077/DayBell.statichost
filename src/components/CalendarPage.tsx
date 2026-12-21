import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowRight,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Download,
  FileText,
  FileWarning,
  Megaphone,
  PenLine,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiCatchUpDigest,
  AppLanguage,
  CommutePlace,
  DayOfWeek,
  DerivedSmartTask,
  DigestAnalysis,
  ExamSyllabusTopic,
  FlashcardDeck,
  FocusLaunchContext,
  HomeworkItem,
  LessonSlot,
  MessageConvertDraft,
  OneOffTask,
  OptionalDecision,
  ScheduleExemption,
  SchoolMessage,
  SchoolProject,
  SchoolTest,
  SharedPackPayload,
  SubjectNote,
  UserSettings,
} from '../types';
import { getPolishSchoolMarkersForMonth } from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import {
  formatRequirementBadge,
  getSemanticItemVisual,
  isSkippedOptional,
} from '../utils/librusClassifier';
import {
  addDaysYmd,
  formatShortDate,
  formatWeekdayLong,
  getMondayYmd,
  parseYmd,
  formatYmd,
} from '../utils/packingEngine';
import { useSavedScroll } from '../hooks/useSavedScroll';
import { getDaySchedule } from '../utils/smartEngine';
import {
  analyzeMessageLinks,
  getActiveNoticesForDate,
  normalizePolishText,
} from '../utils/messageLinker';
import { CalendarProjectsView } from './CalendarProjectsView';
import { findNotesForLesson } from './LessonNoteDrawer';
import { MessagesView } from './MessagesView';
import { PersonalBlocksManager } from './PersonalBlocksManager';
import { StudyStartAnchorControl } from './StudyStartAnchorControl';
import { TeacherDirectoryView } from './TeacherDirectoryView';
import { buildSchoolIcsCalendar, downloadIcsFile } from '../utils/studyEngines';

export type ScheduleSubView = 'week' | 'month' | 'projects' | 'upcoming' | 'notices' | 'directory';

interface CalendarPageProps {
  todayYmd: string;
  weekStartYmd: string;
  timetable: LessonSlot[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  messages: SchoolMessage[];
  commutePlaces: CommutePlace[];
  oneOffTasks: OneOffTask[];
  exemptions: ScheduleExemption[];
  derivedTasks: DerivedSmartTask[];
  digest: DigestAnalysis | null;
  lastAiCatchUpDigest?: AiCatchUpDigest | null;
  analyzingMessages: boolean;
  aiMessagesError: string | null;
  ownerAiUnlocked: boolean;
  settings: UserSettings;
  initialSubView?: ScheduleSubView;
  initialOpenLessonComposer?: boolean;
  onChangeSubView?: (view: ScheduleSubView) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onUpdateTimetable: (lessons: LessonSlot[]) => void;
  onOpenDayInShorts: (date: string) => void;
  onOpenQuickAddSheet: () => void;
  onOpenExamNotes: (test: SchoolTest) => void;
  onToggleHomework: (homeworkId: string) => void;
  onDeleteTest: (testId: string) => void;
  onDeleteHomework: (homeworkId: string) => void;
  onDeleteOneOff: (taskId: string) => void;
  onDeleteExemption: (exId: string) => void;
  onRunMessagesAnalysis: () => void;
  onAddManualMessage: (msg: Omit<SchoolMessage, 'id' | 'source'>) => void;
  onToggleMessageRead: (messageId: string, unread: boolean) => void;
  onToggleMessageDismissed: (messageId: string, dismissed: boolean) => void;
  onMarkAllMessagesRead: () => void;
  onConvertMessage: (draft: MessageConvertDraft) => void;
  onOpenAiCatchUpPaste: (targetMessageIds: string[]) => void;
  onOpenLastAiSummary: () => void;
  onOpenQuestCapture?: (tab?: 'chat-drop' | 'class-capture') => void;
  onUpdateOptionalDecision?: (
    kind: 'test' | 'homework' | 'task',
    id: string,
    decision: OptionalDecision,
  ) => void;
  onToggleItemOptional?: (
    kind: 'test' | 'homework' | 'task',
    id: string,
    nextOptional: boolean,
  ) => void;
  projects?: SchoolProject[];
  onSaveProjects?: (projects: SchoolProject[]) => void;
  onLaunchFocus?: (ctx: FocusLaunchContext) => void;
  teacherNotes?: Record<string, string>;
  onSaveTeacherNotes?: (notes: Record<string, string>) => void;
  subjectNotes?: SubjectNote[];
  examSyllabi?: ExamSyllabusTopic[];
  flashcardDecks?: FlashcardDeck[];
  onOpenLessonNote?: (lesson: LessonSlot) => void;
  onSharePack?: (payload: SharedPackPayload) => void;
  onOpenPasteDrop?: () => void;
}

const WEEKDAYS: DayOfWeek[] = [1, 2, 3, 4, 5];

const DEFAULT_BELL_SLOTS: Array<{ start: string; end: string }> = [
  { start: '08:00', end: '08:45' },
  { start: '08:55', end: '09:40' },
  { start: '09:50', end: '10:35' },
  { start: '10:50', end: '11:35' },
  { start: '11:50', end: '12:35' },
  { start: '12:45', end: '13:30' },
  { start: '13:45', end: '14:30' },
  { start: '14:40', end: '15:25' },
  { start: '15:35', end: '16:20' },
];

function weekdayShortLabel(day: DayOfWeek, lang: AppLanguage): string {
  const pl: Record<DayOfWeek, string> = { 1: 'Pon', 2: 'Wt', 3: 'Śr', 4: 'Czw', 5: 'Pt' };
  const en: Record<DayOfWeek, string> = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri' };
  return lang === 'pl' ? pl[day] : en[day];
}

function getMonthDaysGrid(year: number, monthIndex: number): Array<{ date: string; inMonth: boolean }> {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const gridStart = new Date(year, monthIndex, 1 - startOffset);
  const cells: Array<{ date: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    cells.push({
      date: formatYmd(d),
      inMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function CalendarPage({
  todayYmd,
  weekStartYmd,
  timetable,
  tests,
  homework,
  messages,
  oneOffTasks,
  exemptions,
  digest,
  lastAiCatchUpDigest,
  analyzingMessages,
  aiMessagesError,
  ownerAiUnlocked,
  settings,
  initialSubView,
  initialOpenLessonComposer,
  onChangeSubView,
  onUpdateSettings,
  onUpdateTimetable,
  onOpenDayInShorts,
  onOpenQuickAddSheet,
  onOpenExamNotes,
  onToggleHomework,
  onDeleteTest,
  onDeleteHomework,
  onDeleteOneOff,
  onDeleteExemption,
  onRunMessagesAnalysis,
  onAddManualMessage,
  onToggleMessageRead,
  onToggleMessageDismissed,
  onMarkAllMessagesRead,
  onConvertMessage,
  onOpenAiCatchUpPaste,
  onOpenLastAiSummary,
  onOpenQuestCapture,
  onUpdateOptionalDecision,
  onToggleItemOptional,
  projects = [],
  onSaveProjects,
  onLaunchFocus,
  teacherNotes = {},
  onSaveTeacherNotes,
  subjectNotes = [],
  examSyllabi = [],
  flashcardDecks = [],
  onOpenLessonNote,
  onSharePack,
  onOpenPasteDrop,
}: CalendarPageProps) {
  const lang: AppLanguage = settings.language || 'pl';
  const [subView, setSubViewState] = useState<ScheduleSubView>(initialSubView ?? 'week');
  const setSubView = (next: ScheduleSubView) => {
    setSubViewState(next);
    onChangeSubView?.(next);
  };

  const scroll = useSavedScroll(`schedule-${subView}`);

  // Week Timetable Editor State
  const initialDow = (() => {
    try {
      const saved = Number(window.localStorage.getItem('daybell_schedule_weekday_v1'));
      if (saved >= 1 && saved <= 5) return saved as DayOfWeek;
    } catch {
      // ignore
    }
    const js = parseYmd(todayYmd).getDay();
    return js >= 1 && js <= 5 ? (js as DayOfWeek) : 1;
  })();
  const [selectedWeekday, setSelectedWeekdayState] = useState<DayOfWeek>(initialDow);
  const setSelectedWeekday = (dow: DayOfWeek) => {
    setSelectedWeekdayState(dow);
    try {
      window.localStorage.setItem('daybell_schedule_weekday_v1', String(dow));
    } catch {
      // ignore
    }
  };
  const [showRoutineSection, setShowRoutineSection] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [upcomingQuery, setUpcomingQuery] = useState('');
  const [showSkippedOptional, setShowSkippedOptional] = useState(false);
  const [lessonFormOpen, setLessonFormOpen] = useState(Boolean(initialOpenLessonComposer));
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonSubject, setLessonSubject] = useState('');
  const [lessonRoom, setLessonRoom] = useState('');
  const [lessonStart, setLessonStart] = useState('08:00');
  const [lessonEnd, setLessonEnd] = useState('08:45');

  // Month Calendar State
  const todayDateObj = useMemo(() => parseYmd(todayYmd), [todayYmd]);
  const [viewYear, setViewYear] = useState(todayDateObj.getFullYear());
  const [viewMonth, setViewMonth] = useState(todayDateObj.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [monthFilterExams, setMonthFilterExams] = useState(true);
  const [monthFilterHw, setMonthFilterHw] = useState(true);
  const [monthFilterProjects, setMonthFilterProjects] = useState(true);
  const [monthFilterHolidays, setMonthFilterHolidays] = useState(true);

  const monthSchoolMarkers = useMemo(
    () => getPolishSchoolMarkersForMonth(viewYear, viewMonth),
    [viewYear, viewMonth],
  );
  const selectedDaySchoolMarkers = useMemo(
    () => monthSchoolMarkers.filter((m) => m.date === selectedDate),
    [monthSchoolMarkers, selectedDate],
  );
  const selectedDayProjectMilestones = useMemo(() => {
    const hits: Array<{ project: SchoolProject; milestone: SchoolProject['milestones'][number] }> = [];
    for (const p of projects) {
      for (const ms of p.milestones) {
        if (ms.dueDate === selectedDate) {
          hits.push({ project: p, milestone: ms });
        }
      }
    }
    return hits;
  }, [projects, selectedDate]);
  const activeProjectsCount = useMemo(
    () => projects.filter((p) => p.milestones.some((m) => !m.completed)).length,
    [projects],
  );

  const [weekNoticesExpanded, setWeekNoticesExpanded] = useState(false);
  const [expandedLessonNoticeKey, setExpandedLessonNoticeKey] = useState<string | null>(null);

  const dayLessons = useMemo(
    () =>
      timetable
        .filter((l) => l.dayOfWeek === selectedWeekday)
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.lessonNumber - b.lessonNumber),
    [timetable, selectedWeekday],
  );

  const timetableSubjects = useMemo(
    () => Array.from(new Set(timetable.map((l) => l.subject.trim()).filter(Boolean))),
    [timetable],
  );

  const selectedWeekdayDateYmd = useMemo(() => {
    const monday = getMondayYmd(weekStartYmd || todayYmd);
    return addDaysYmd(monday, selectedWeekday - 1);
  }, [weekStartYmd, todayYmd, selectedWeekday]);

  const weekDateNotices = useMemo(
    () => getActiveNoticesForDate(messages, selectedWeekdayDateYmd, timetableSubjects, todayYmd),
    [messages, selectedWeekdayDateYmd, timetableSubjects, todayYmd],
  );

  const unreadNoticesCount = useMemo(
    () => messages.filter((m) => !m.dismissed && m.unread !== false).length,
    [messages],
  );

  const convertNoticeQuick = (msg: SchoolMessage, kind: 'homework' | 'exam' | 'task') => {
    const links = analyzeMessageLinks(msg, timetableSubjects, todayYmd);
    onConvertMessage({
      kind,
      title: msg.title.slice(0, 110),
      subject: links.primarySubject,
      date: links.primaryDate,
      notes: msg.body.trim().slice(0, 260),
      sourceMessageId: msg.id,
    });
  };

  const openNewLessonForm = () => {
    const nextIdx = dayLessons.length;
    const preset = DEFAULT_BELL_SLOTS[Math.min(nextIdx, DEFAULT_BELL_SLOTS.length - 1)];
    setEditingLessonId(null);
    setLessonSubject('');
    setLessonRoom('');
    setLessonStart(preset.start);
    setLessonEnd(preset.end);
    setLessonFormOpen(true);
  };

  const openEditLessonForm = (lesson: LessonSlot) => {
    setEditingLessonId(lesson.id);
    setLessonSubject(lesson.subject);
    setLessonRoom(lesson.room || '');
    setLessonStart(lesson.startTime);
    setLessonEnd(lesson.endTime);
    setLessonFormOpen(true);
  };

  const handleSaveLesson = (e: FormEvent) => {
    e.preventDefault();
    const cleanSubject = lessonSubject.trim();
    if (!cleanSubject) return;
    const monday = getMondayYmd(weekStartYmd || todayYmd);
    const slotDate = addDaysYmd(monday, selectedWeekday - 1);

    let updated: LessonSlot[];
    if (editingLessonId) {
      updated = timetable.map((l) =>
        l.id === editingLessonId
          ? {
              ...l,
              subject: cleanSubject,
              room: lessonRoom.trim(),
              startTime: lessonStart,
              endTime: lessonEnd,
            }
          : l,
      );
    } else {
      const nextNum = dayLessons.length + 1;
      const newSlot: LessonSlot = {
        id: `lesson-${selectedWeekday}-${Date.now()}`,
        dayOfWeek: selectedWeekday,
        date: slotDate,
        lessonNumber: nextNum,
        startTime: lessonStart,
        endTime: lessonEnd,
        subject: cleanSubject,
        room: lessonRoom.trim(),
        teacher: '',
      };
      updated = [...timetable, newSlot];
    }

    // Re-index lesson numbers cleanly per day sorted by startTime
    const reindexed = updated
      .slice()
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));
    const counts = new Map<DayOfWeek, number>();
    const normalized = reindexed.map((l) => {
      const n = (counts.get(l.dayOfWeek) ?? 0) + 1;
      counts.set(l.dayOfWeek, n);
      return { ...l, lessonNumber: n };
    });

    onUpdateTimetable(normalized);
    setLessonFormOpen(false);
    setEditingLessonId(null);
    setLessonSubject('');
    setLessonRoom('');
  };

  const handleDeleteLesson = (id: string) => {
    onUpdateTimetable(timetable.filter((l) => l.id !== id));
  };

  // Month helpers
  const monthCells = useMemo(() => getMonthDaysGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthLabel = useMemo(() => {
    const dt = new Date(viewYear, viewMonth, 1);
    return dt.toLocaleDateString(lang === 'pl' ? 'pl-PL' : 'en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth, lang]);

  const monthWeekdayHeaders =
    lang === 'pl'
      ? ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const selectedDaySchedule = useMemo(
    () => getDaySchedule(selectedDate, timetable, exemptions),
    [selectedDate, timetable, exemptions],
  );
  const selectedDayTests = useMemo(
    () => tests.filter((t) => t.date === selectedDate && !isSkippedOptional(t)),
    [tests, selectedDate],
  );
  const selectedDayHomework = useMemo(
    () => homework.filter((h) => h.dueDate === selectedDate && !isSkippedOptional(h)),
    [homework, selectedDate],
  );
  const selectedDayOneOffs = useMemo(
    () =>
      oneOffTasks.filter(
        (t) =>
          (t.targetDate === selectedDate || t.deadlineDate === selectedDate) &&
          !isSkippedOptional(t),
      ),
    [oneOffTasks, selectedDate],
  );
  const selectedMonthDayNotices = useMemo(
    () => getActiveNoticesForDate(messages, selectedDate, timetableSubjects, todayYmd).dayNotices,
    [messages, selectedDate, timetableSubjects, todayYmd],
  );

  const sortedUpcomingTests = useMemo(() => {
    const q = upcomingQuery.trim().toLowerCase();
    return [...tests]
      .filter(
        (t) =>
          !q ||
          t.subject.toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [tests, upcomingQuery]);
  const sortedUpcomingHomework = useMemo(() => {
    const q = upcomingQuery.trim().toLowerCase();
    return [...homework]
      .filter(
        (h) =>
          !q ||
          h.subject.toLowerCase().includes(q) ||
          h.title.toLowerCase().includes(q),
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [homework, upcomingQuery]);
  const sortedUpcomingTasks = useMemo(() => {
    const q = upcomingQuery.trim().toLowerCase();
    return [...oneOffTasks]
      .filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          (t.beforeSubject || '').toLowerCase().includes(q),
      )
      .sort((a, b) => a.deadlineDate.localeCompare(b.deadlineDate));
  }, [oneOffTasks, upcomingQuery]);

  const activeUpcomingTests = useMemo(
    () => sortedUpcomingTests.filter((t) => !isSkippedOptional(t)),
    [sortedUpcomingTests],
  );
  const skippedOptionalTests = useMemo(
    () => sortedUpcomingTests.filter((t) => isSkippedOptional(t)),
    [sortedUpcomingTests],
  );
  const activeUpcomingHomework = useMemo(
    () => sortedUpcomingHomework.filter((h) => !isSkippedOptional(h)),
    [sortedUpcomingHomework],
  );
  const skippedOptionalHomework = useMemo(
    () => sortedUpcomingHomework.filter((h) => isSkippedOptional(h)),
    [sortedUpcomingHomework],
  );
  const activeUpcomingTasks = useMemo(
    () => sortedUpcomingTasks.filter((t) => !isSkippedOptional(t)),
    [sortedUpcomingTasks],
  );
  const skippedOptionalTasks = useMemo(
    () => sortedUpcomingTasks.filter((t) => isSkippedOptional(t)),
    [sortedUpcomingTasks],
  );
  const totalSkippedOptional =
    skippedOptionalTests.length + skippedOptionalHomework.length + skippedOptionalTasks.length;

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return (
    <div
      ref={scroll.containerRef}
      onScroll={scroll.handleScroll}
      className="h-full w-full overflow-y-auto overscroll-contain"
    >
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-28 lg:pb-10 space-y-5">
        {/* Header + 3-Way Segmented Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Plan i kalendarz', 'Schedule')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(
                lang,
                'Lekcje, bloki dnia, miesiąc oraz nadchodzące sprawdziany i zadania',
                'Weekly lessons, personal routine, monthly calendar, and upcoming exams',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              data-no-swipe="true"
              aria-label={tr(lang, 'Widok planu', 'Schedule views')}
              className="flex items-center p-1 bg-slate-200/70 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto no-scrollbar"
            >
              {(
                [
                  ['week', tr(lang, 'Tydzień', 'Week')],
                  ['month', tr(lang, 'Miesiąc', 'Month')],
                  ['projects', tr(lang, 'Projekty', 'Projects')],
                  ['upcoming', tr(lang, 'Nadchodzące', 'Upcoming')],
                  ['notices', tr(lang, 'Ogłoszenia', 'Notices')],
                  ['directory', tr(lang, 'Nauczyciele', 'Directory')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={subView === id}
                  onClick={() => setSubView(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    subView === id
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <span>{label}</span>
                  {id === 'projects' && activeProjectsCount > 0 && (
                    <span className="font-mono text-[11px] font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {activeProjectsCount}
                    </span>
                  )}
                  {id === 'notices' && unreadNoticesCount > 0 && (
                    <span className="font-mono text-[11px] font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {unreadNoticesCount}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {onSharePack && timetable.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const sorted = [...timetable].sort(
                    (a, b) => a.dayOfWeek - b.dayOfWeek || a.lessonNumber - b.lessonNumber,
                  );
                  const monday = getMondayYmd(weekStartYmd || todayYmd);
                  onSharePack({
                    v: 1,
                    kind: 'timetable-week',
                    weekStart: monday,
                    lessons: sorted.slice(0, 60).map((l) => ({
                      d: l.date || addDaysYmd(monday, l.dayOfWeek - 1),
                      dow: l.dayOfWeek,
                      n: l.lessonNumber,
                      s: l.startTime,
                      e: l.endTime,
                      sub: l.subject,
                      r: l.room || undefined,
                      t: l.teacher || undefined,
                      c: l.isCancelled ? 1 : undefined,
                      u: l.isSubstitution ? 1 : undefined,
                      note: l.note || undefined,
                    })),
                  });
                }}
                title={tr(lang, 'Udostępnij plan tygodnia kodem QR / linkiem', 'Share weekly timetable via QR / link')}
                className="inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{tr(lang, 'Plan QR', 'Share QR')}</span>
              </button>
            )}

            {onOpenPasteDrop && (
              <button
                type="button"
                onClick={onOpenPasteDrop}
                title={tr(lang, 'Wklej link pakietu od znajomego z klasy', 'Paste a classmate share link')}
                className="inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Wklej pakiet', 'Paste Drop')}</span>
              </button>
            )}

            {onSharePack && timetable.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const sorted = [...timetable].sort(
                    (a, b) => a.dayOfWeek - b.dayOfWeek || a.lessonNumber - b.lessonNumber,
                  );
                  const monday = getMondayYmd(weekStartYmd || todayYmd);
                  onSharePack({
                    v: 1,
                    kind: 'timetable-week',
                    weekStart: monday,
                    lessons: sorted.slice(0, 60).map((l) => ({
                      d: l.date || addDaysYmd(monday, l.dayOfWeek - 1),
                      dow: l.dayOfWeek,
                      n: l.lessonNumber,
                      s: l.startTime,
                      e: l.endTime,
                      sub: l.subject,
                      r: l.room || undefined,
                      t: l.teacher || undefined,
                      c: l.isCancelled ? 1 : undefined,
                      u: l.isSubstitution ? 1 : undefined,
                      note: l.note || undefined,
                    })),
                  });
                }}
                title={tr(lang, 'Udostępnij plan tygodnia kodem QR / linkiem', 'Share weekly timetable via QR / link')}
                className="inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{tr(lang, 'Plan QR', 'Share QR')}</span>
              </button>
            )}

            {onOpenPasteDrop && (
              <button
                type="button"
                onClick={onOpenPasteDrop}
                title={tr(lang, 'Wklej link pakietu od znajomego z klasy', 'Paste a classmate share link')}
                className="inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Wklej pakiet', 'Paste Drop')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const ics = buildSchoolIcsCalendar({
                  timetable,
                  tests,
                  homework,
                  weekStartYmd,
                  lang,
                });
                downloadIcsFile(ics, 'daybell-schedule.ics');
              }}
              title={tr(
                lang,
                'Eksportuj plan lekcji, sprawdziany i zadania do Kalendarza Apple / Google / Outlook (.ics)',
                'Export timetable, exams, and homework to Apple / Google / Outlook Calendar (.ics)',
              )}
              className="inline-flex items-center gap-1.5 px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-400 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.ics</span>
            </button>
          </div>
        </div>

        {/* SUBVIEW 1: WEEK (School Timetable + Personal Routine + Study Start Anchor) */}
        {subView === 'week' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: School Timetable Editor by Weekday */}
            <section className="lg:col-span-6 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                    {tr(lang, 'Plan lekcji', 'School Timetable')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Wybierz dzień i dodaj lub popraw lekcje', 'Pick a weekday to add or edit classes')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewLessonForm}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  {tr(lang, 'Dodaj lekcję', 'Add Lesson')}
                </button>
              </div>

              {/* Mon–Fri Picker */}
              <div className="grid grid-cols-5 gap-1.5">
                {WEEKDAYS.map((dow) => {
                  const active = selectedWeekday === dow;
                  const count = timetable.filter((l) => l.dayOfWeek === dow).length;
                  return (
                    <button
                      key={dow}
                      type="button"
                      onClick={() => {
                        setSelectedWeekday(dow);
                        setLessonFormOpen(false);
                      }}
                      className={`min-h-[46px] px-2 py-1.5 rounded-xl border text-center transition-colors ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      <div className="text-xs font-semibold">{weekdayShortLabel(dow, lang)}</div>
                      <div
                        className={`font-mono text-[10px] tabular-nums ${
                          active ? 'text-blue-100' : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      >
                        {count}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Inline Add / Edit Lesson Form */}
              {lessonFormOpen && (
                <form
                  onSubmit={handleSaveLesson}
                  className="p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                      {editingLessonId
                        ? tr(lang, 'Edytuj lekcję', 'Edit Lesson')
                        : `${tr(lang, 'Nowa lekcja', 'New Lesson')} · ${weekdayShortLabel(selectedWeekday, lang)}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLessonFormOpen(false)}
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={lessonSubject}
                      onChange={(e) => setLessonSubject(e.target.value)}
                      placeholder={tr(lang, 'Przedmiot (np. Matematyka)', 'Subject (e.g. Math)')}
                      className="min-h-[42px] px-3 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                    <input
                      type="text"
                      value={lessonRoom}
                      onChange={(e) => setLessonRoom(e.target.value)}
                      placeholder={tr(lang, 'Sala (opcjonalnie, np. 204)', 'Room (optional, e.g. 204)')}
                      className="min-h-[42px] px-3 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Start', 'Start')}
                      </span>
                      <input
                        type="time"
                        required
                        value={lessonStart}
                        onChange={(e) => setLessonStart(e.target.value)}
                        className="w-full min-h-[42px] px-3 text-sm font-mono bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Koniec', 'End')}
                      </span>
                      <input
                        type="time"
                        required
                        value={lessonEnd}
                        onChange={(e) => setLessonEnd(e.target.value)}
                        className="w-full min-h-[42px] px-3 text-sm font-mono bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setLessonFormOpen(false)}
                      className="px-3.5 min-h-[40px] text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-xl"
                    >
                      {tr(lang, 'Anuluj', 'Cancel')}
                    </button>
                    <button
                      type="submit"
                      className="px-4 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
                    >
                      {editingLessonId ? tr(lang, 'Zapisz zmiany', 'Save Changes') : tr(lang, 'Dodaj', 'Add')}
                    </button>
                  </div>
                </form>
              )}

              {/* Day Ogłoszenia Banner for the selected weekday (only shown when announcements match) */}
              {weekDateNotices.dayNotices.length > 0 && (
                <div className="bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setWeekNoticesExpanded((v) => !v)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 dark:hover:bg-zinc-900/70 transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <Megaphone className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {tr(
                          lang,
                          `Ogłoszenia na ${weekdayShortLabel(selectedWeekday, lang)} (${weekDateNotices.dayNotices.length})`,
                          `${weekdayShortLabel(selectedWeekday, lang)} Notices (${weekDateNotices.dayNotices.length})`,
                        )}
                      </span>
                      {!weekNoticesExpanded && (
                        <span className="text-xs text-slate-500 dark:text-zinc-400 truncate hidden sm:inline">
                          — {weekDateNotices.dayNotices[0].message.title}
                        </span>
                      )}
                    </div>
                    {weekNoticesExpanded ? (
                      <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                  </button>

                  {weekNoticesExpanded && (
                    <div className="border-t border-slate-200/80 dark:border-zinc-800 divide-y divide-slate-200/60 dark:divide-zinc-800/80">
                      {weekDateNotices.dayNotices.map(({ message }) => (
                        <div key={message.id} className="px-3.5 py-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                                {message.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                                {message.author} ·{' '}
                                <span className="font-mono tabular-nums">{message.date}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onToggleMessageDismissed(message.id, true)}
                              aria-label={tr(lang, 'Ukryj ogłoszenie', 'Dismiss notice')}
                              className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg shrink-0"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {message.body && message.body !== message.title && (
                            <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                              {message.body}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => convertNoticeQuick(message, 'homework')}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                            >
                              <BookOpen className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                              {tr(lang, '+ Zad. domowe', '+ Homework')}
                            </button>
                            <button
                              type="button"
                              onClick={() => convertNoticeQuick(message, 'exam')}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                            >
                              <FileWarning className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                              {tr(lang, '+ Sprawdzian', '+ Exam')}
                            </button>
                            <button
                              type="button"
                              onClick={() => convertNoticeQuick(message, 'task')}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                            >
                              <CheckSquare className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                              {tr(lang, '+ Zadanie', '+ Task')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Lesson List */}
              {dayLessons.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-zinc-400 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl">
                  {tr(lang, 'Brak lekcji w ten dzień. Kliknij „Dodaj lekcję”.', 'No classes on this day yet. Tap "Add Lesson".')}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
                  {dayLessons.map((lesson) => {
                    const subjectNotices =
                      weekDateNotices.noticesBySubject[normalizePolishText(lesson.subject)] ?? [];
                    const noticeKey = `${lesson.id}-notice`;
                    const isNoticeOpen = expandedLessonNoticeKey === noticeKey;

                    const lessonVisual = getSemanticItemVisual(
                      lesson.isCancelled || lesson.isSubstitution ? 'exemption' : 'lesson',
                      lang,
                    );

                    return (
                      <div
                        key={lesson.id}
                        className={`bg-white dark:bg-zinc-900 ${lessonVisual.leftBorderClass}`}
                      >
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex items-center gap-3">
                            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                              {lesson.startTime}–{lesson.endTime}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                                {lesson.subject}
                              </div>
                              {lesson.room && (
                                <div className="text-xs text-slate-500 dark:text-zinc-400">
                                  {tr(lang, 'Sala', 'Room')} {lesson.room}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onOpenLessonNote && (() => {
                              const slotWithDate: LessonSlot = {
                                ...lesson,
                                date: selectedWeekdayDateYmd,
                              };
                              const noteCount = findNotesForLesson(subjectNotes, slotWithDate).length;
                              return (
                                <button
                                  type="button"
                                  onClick={() => onOpenLessonNote(slotWithDate)}
                                  title={tr(
                                    lang,
                                    'Zrób nową notatkę z tej lekcji',
                                    'Make a new note for this lesson',
                                  )}
                                  className={`min-h-[36px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                                    noteCount > 0
                                      ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/60'
                                      : 'text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400'
                                  }`}
                                >
                                  <PenLine className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">
                                    {noteCount > 0
                                      ? tr(lang, `Nowa notatka (${noteCount})`, `Make Note (${noteCount})`)
                                      : tr(lang, 'Nowa notatka', 'Make Note')}
                                  </span>
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => openEditLessonForm(lesson)}
                              aria-label={tr(lang, 'Edytuj lekcję', 'Edit lesson')}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded-lg"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteLesson(lesson.id)}
                              aria-label={tr(lang, 'Usuń lekcję', 'Delete lesson')}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Subtle inline subject-linked notice attached directly to matching lesson */}
                        {subjectNotices.length > 0 && (
                          <div className="px-3.5 pb-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLessonNoticeKey((prev) =>
                                  prev === noticeKey ? null : noticeKey,
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/35 border border-blue-200/60 dark:border-blue-900/50 flex items-center justify-between gap-2 text-left"
                            >
                              <span className="min-w-0 flex items-center gap-1.5 text-xs text-blue-700 dark:text-blue-300 truncate">
                                <Megaphone className="h-3 w-3 shrink-0" />
                                <span className="truncate font-medium">
                                  {subjectNotices[0].message.title}
                                </span>
                                {subjectNotices.length > 1 && (
                                  <span className="font-mono text-[10px] tabular-nums shrink-0">
                                    +{subjectNotices.length - 1}
                                  </span>
                                )}
                              </span>
                              {isNoticeOpen ? (
                                <ChevronUp className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                              )}
                            </button>

                            {isNoticeOpen && (
                              <div className="mt-1.5 p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2.5">
                                {subjectNotices.map(({ message }) => (
                                  <div key={message.id} className="space-y-1.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                                        {message.title}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => onToggleMessageDismissed(message.id, true)}
                                        className="text-[11px] text-slate-400 hover:text-rose-500 whitespace-nowrap"
                                      >
                                        {tr(lang, 'Ukryj', 'Dismiss')}
                                      </button>
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed">
                                      {message.body}
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => convertNoticeQuick(message, 'task')}
                                        className="px-2 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                      >
                                        {tr(lang, '+ Zadanie', '+ Task')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => convertNoticeQuick(message, 'exam')}
                                        className="px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                                      >
                                        {tr(lang, '+ Sprawdzian', '+ Exam')}
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Collapsible Personal Routine Blocks + Study Start Anchor */}
            <div className="lg:col-span-6 space-y-4">
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowRoutineSection((v) => !v)}
                  className="w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
                >
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                      <Clock className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{tr(lang, 'Rutyna dnia i start nauki', 'Daily Routine & Study Start')}</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                      {(settings.personalTimeBlocks ?? []).length}{' '}
                      {tr(lang, 'bloków', 'blocks')} · {tr(lang, 'Nauka', 'Study')} {settings.studyStartTime}
                    </p>
                  </div>
                  {showRoutineSection ? (
                    <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {showRoutineSection && (
                  <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-4">
                    <StudyStartAnchorControl
                      settings={settings}
                      timetable={timetable}
                      exemptions={exemptions}
                      referenceDateYmd={todayYmd}
                      onUpdateSettings={onUpdateSettings}
                    />

                    <PersonalBlocksManager
                      blocks={settings.personalTimeBlocks ?? []}
                      timetable={timetable}
                      exemptions={exemptions}
                      referenceDateYmd={todayYmd}
                      lang={lang}
                      settings={settings}
                      homework={homework}
                      tests={tests}
                      onSaveBlocks={(personalTimeBlocks) => onUpdateSettings({ personalTimeBlocks })}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* SUBVIEW 2: MONTH CALENDAR */}
        {subView === 'month' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 capitalize">
                  {monthLabel}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label={tr(lang, 'Poprzedni miesiąc', 'Previous month')}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewYear(todayDateObj.getFullYear());
                      setViewMonth(todayDateObj.getMonth());
                      setSelectedDate(todayYmd);
                    }}
                    className="px-3 min-h-[40px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    {tr(lang, 'Dziś', 'Today')}
                  </button>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label={tr(lang, 'Następny miesiąc', 'Next month')}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Interactive Layer Filters */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    [monthFilterExams, () => setMonthFilterExams((v) => !v), tr(lang, 'Sprawdziany', 'Exams'), 'bg-rose-500'],
                    [monthFilterHw, () => setMonthFilterHw((v) => !v), tr(lang, 'Zadania', 'Homework'), 'bg-amber-500'],
                    [monthFilterProjects, () => setMonthFilterProjects((v) => !v), tr(lang, 'Projekty', 'Projects'), 'bg-violet-500'],
                    [monthFilterHolidays, () => setMonthFilterHolidays((v) => !v), tr(lang, 'Wolne / CKE', 'Holidays / CKE'), 'bg-emerald-500'],
                  ] as const
                ).map(([active, toggle, label, dotCls]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={toggle}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                        : 'border-slate-200 dark:border-zinc-800 text-slate-400 dark:text-zinc-500'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${dotCls} ${active ? '' : 'opacity-30'}`} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {monthWeekdayHeaders.map((w) => (
                  <div key={w} className="py-1 text-[11px] font-semibold text-slate-400 dark:text-zinc-500">
                    {w}
                  </div>
                ))}
                {monthCells.map((cell) => {
                  const isSelected = cell.date === selectedDate;
                  const isToday = cell.date === todayYmd;
                  const hasTest =
                    monthFilterExams && tests.some((t) => t.date === cell.date && !isSkippedOptional(t));
                  const hasHw =
                    monthFilterHw &&
                    homework.some(
                      (h) => h.dueDate === cell.date && !h.completed && !isSkippedOptional(h),
                    );
                  const hasProject =
                    monthFilterProjects &&
                    projects.some(
                      (p) =>
                        p.milestones.some((ms) => ms.dueDate === cell.date && !ms.completed) ||
                        (p.deadlineDate === cell.date &&
                          (p.milestones.length === 0 || p.milestones.some((ms) => !ms.completed))),
                    );
                  const hasHolidayOrEx =
                    (monthFilterHolidays && monthSchoolMarkers.some((m) => m.date === cell.date)) ||
                    exemptions.some((e) => e.date === cell.date);
                  const dayNum = Number(cell.date.slice(8, 10));

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => setSelectedDate(cell.date)}
                      className={`min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-1 transition-colors border ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600'
                          : isToday
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                            : cell.inMonth
                              ? 'bg-transparent border-transparent hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                              : 'bg-transparent border-transparent text-slate-300 dark:text-zinc-600'
                      }`}
                    >
                      <span className="font-mono text-xs font-semibold tabular-nums">{dayNum}</span>
                      <span className="flex items-center gap-0.5 h-1.5">
                        {hasTest && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-rose-500'}`}
                          />
                        )}
                        {hasHw && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-blue-200' : 'bg-amber-500'}`}
                          />
                        )}
                        {hasProject && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-violet-200' : 'bg-violet-500'}`}
                          />
                        )}
                        {hasHolidayOrEx && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-emerald-200' : 'bg-emerald-500'}`}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Selected Day Summary Panel */}
            <section className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-zinc-800">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50 capitalize">
                    {formatWeekdayLong(selectedDate, lang)}
                  </h3>
                  <div className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    {formatShortDate(selectedDate, lang)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDayInShorts(selectedDate)}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                >
                  <span>{tr(lang, 'Otwórz w Dziś', 'Open in Today')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {selectedDaySchoolMarkers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {tr(lang, 'Kalendarz roku szkolnego', 'School Year Calendar')}
                  </div>
                  {selectedDaySchoolMarkers.map((mk, idx) => (
                    <div
                      key={`${mk.date}-${idx}`}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 text-xs font-medium text-slate-800 dark:text-zinc-200"
                    >
                      {lang === 'en' ? mk.labelEn : mk.labelPl}
                    </div>
                  ))}
                </div>
              )}

              {selectedDayProjectMilestones.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-violet-600 dark:text-violet-400">
                    {tr(lang, 'Etapy projektów', 'Project Milestones')}
                  </div>
                  {selectedDayProjectMilestones.map(({ project, milestone }) => (
                    <div
                      key={milestone.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 text-sm text-slate-800 dark:text-zinc-200"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onSaveProjects?.(
                            projects.map((p) =>
                              p.id === project.id
                                ? {
                                    ...p,
                                    milestones: p.milestones.map((m) =>
                                      m.id === milestone.id ? { ...m, completed: !m.completed } : m,
                                    ),
                                  }
                                : p,
                            ),
                          )
                        }
                        className="flex-1 min-w-0 text-left flex items-start gap-2"
                      >
                        <CheckSquare
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            milestone.completed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-300 dark:text-zinc-600'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className={`font-semibold truncate ${milestone.completed ? 'line-through opacity-50' : ''}`}>
                            {milestone.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                            {project.subject} · {project.title}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubView('projects')}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        {tr(lang, 'Projekt', 'Project')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedMonthDayNotices.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    {tr(lang, 'Ogłoszenia', 'School Notices')}
                  </div>
                  {selectedMonthDayNotices.map(({ message }) => (
                    <div
                      key={message.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 space-y-1"
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {message.title}
                      </div>
                      {message.body && message.body !== message.title && (
                        <p className="text-xs text-slate-500 dark:text-zinc-400 line-clamp-2">
                          {message.body}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {selectedDayTests.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {tr(lang, 'Sprawdziany', 'Exams')}
                  </div>
                  {selectedDayTests.map((t) => {
                    const vis = getSemanticItemVisual('exam', lang);
                    return (
                      <div
                        key={t.id}
                        className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} flex items-center justify-between gap-2`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                            {t.subject}: {t.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400">
                            {t.category}
                            {t.isOptional && ` · ${tr(lang, 'Opcjonalne', 'Optional')}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenExamNotes(t)}
                          className="px-2.5 min-h-[34px] text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                        >
                          {tr(lang, 'Notatki', 'Notes')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedDayHomework.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                    {tr(lang, 'Prace domowe', 'Homework')}
                  </div>
                  {selectedDayHomework.map((h) => {
                    const vis = getSemanticItemVisual('homework', lang);
                    return (
                      <div
                        key={h.id}
                        className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} text-sm text-slate-800 dark:text-zinc-200`}
                      >
                        <span className="font-semibold">{h.subject}:</span> {h.title}
                        {h.isOptional && (
                          <span className="ml-1.5 text-xs text-sky-600 dark:text-sky-400 font-medium">
                            ({tr(lang, 'Opcjonalne', 'Optional')})
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedDayOneOffs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    {tr(lang, 'Zadania', 'Tasks')}
                  </div>
                  {selectedDayOneOffs.map((task) => {
                    const vis = getSemanticItemVisual('task', lang);
                    return (
                      <div
                        key={task.id}
                        className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} flex items-center justify-between gap-2 text-sm text-slate-800 dark:text-zinc-200`}
                      >
                        <span className="truncate">
                          {task.title}
                          {task.isOptional && (
                            <span className="ml-1.5 text-xs text-sky-600 dark:text-sky-400 font-medium">
                              ({tr(lang, 'Opcjonalne', 'Optional')})
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteOneOff(task.id)}
                          className="p-1 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  {tr(lang, `Lekcje (${selectedDaySchedule.activeLessons.length})`, `Classes (${selectedDaySchedule.activeLessons.length})`)}
                </div>
                {selectedDaySchedule.activeLessons.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-zinc-500">
                    {tr(lang, 'Brak lekcji tego dnia.', 'No classes on this day.')}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {selectedDaySchedule.activeLessons.map((l) => {
                      const slotWithDate: LessonSlot = { ...l, date: selectedDate };
                      const noteCount = findNotesForLesson(subjectNotes, slotWithDate).length;
                      return (
                        <div key={l.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 dark:text-zinc-200 truncate">{l.subject}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                              {l.startTime}–{l.endTime}
                            </span>
                            {onOpenLessonNote && (
                              <button
                                type="button"
                                onClick={() => onOpenLessonNote(slotWithDate)}
                                className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                                  noteCount > 0
                                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                                    : 'text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400'
                                }`}
                              >
                                <PenLine className="h-3 w-3" />
                                <span>
                                  {noteCount > 0
                                    ? tr(lang, `Nowa notatka (${noteCount})`, `Make Note (${noteCount})`)
                                    : tr(lang, 'Nowa notatka', 'Make Note')}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* SUBVIEW 2.5: PROJECTS & MILESTONES */}
        {subView === 'projects' && onSaveProjects && (
          <CalendarProjectsView
            lang={lang}
            todayYmd={todayYmd}
            subjects={timetableSubjects}
            projects={projects}
            onSaveProjects={onSaveProjects}
            onLaunchFocus={onLaunchFocus}
          />
        )}

        {/* SUBVIEW 3: UPCOMING EXAMS, HOMEWORK & EXEMPTIONS */}
        {subView === 'upcoming' && (
          <div className="space-y-4">
            {/* Fast lookup filter so finding any exam or homework takes 1 second */}
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 dark:text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={upcomingQuery}
                onChange={(e) => setUpcomingQuery(e.target.value)}
                placeholder={tr(
                  lang,
                  'Szukaj przedmiotu, sprawdzianu lub pracy domowej...',
                  'Search subject, exam, or homework...',
                )}
                className="w-full min-h-[44px] pl-10 pr-4 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* Upcoming Exams */}
              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                  <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0" />
                    <span>
                      {tr(
                        lang,
                        `Sprawdziany (${activeUpcomingTests.length})`,
                        `Exams & Quizzes (${activeUpcomingTests.length})`,
                      )}
                    </span>
                  </h2>
                  <button
                    type="button"
                    onClick={onOpenQuickAddSheet}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    + {tr(lang, 'Dodaj', 'Add')}
                  </button>
                </div>
                {activeUpcomingTests.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                    {tr(lang, 'Brak zapisanych sprawdzianów.', 'No exams scheduled.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeUpcomingTests.map((t) => {
                      const noteCount = t.sharedNotes?.length ?? 0;
                      const visual = getSemanticItemVisual('exam', lang);
                      const reqBadge = formatRequirementBadge(t.isOptional, lang);
                      return (
                        <div
                          key={t.id}
                          className={`p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 ${visual.leftBorderClass} flex items-start justify-between gap-3`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-md ${visual.tagClass}`}
                              >
                                {t.category || visual.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => onToggleItemOptional?.('test', t.id, !t.isOptional)}
                                title={tr(
                                  lang,
                                  'Kliknij, aby przełączyć Obowiązkowe / Opcjonalne',
                                  'Click to toggle Mandatory / Optional',
                                )}
                                className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-md transition-opacity hover:opacity-80 ${reqBadge.className}`}
                              >
                                {reqBadge.label}
                              </button>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatShortDate(t.date, lang)}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                              {t.subject}: {t.title}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {t.isOptional && onUpdateOptionalDecision && (
                              <button
                                type="button"
                                onClick={() => onUpdateOptionalDecision('test', t.id, 'skipped')}
                                title={tr(lang, 'Pomiń opcjonalny sprawdzian', 'Skip optional exam')}
                                className="min-h-[36px] px-2 flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg"
                              >
                                <SkipForward className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">{tr(lang, 'Pomiń', 'Skip')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenExamNotes(t)}
                              className="inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg whitespace-nowrap"
                            >
                              <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              <span>{noteCount > 0 ? noteCount : tr(lang, 'Notatki', 'Notes')}</span>
                            </button>
                            {onSharePack && (
                              <button
                                type="button"
                                onClick={() => {
                                  const linkedSyllabus = examSyllabi
                                    .filter((s) => s.linkedTestId === t.id)
                                    .map((s) => s.title.trim())
                                    .filter(Boolean);
                                  const linkedDeck =
                                    flashcardDecks.find((d) => d.linkedTestId === t.id) ||
                                    flashcardDecks.find(
                                      (d) =>
                                        d.subject.trim().toLowerCase() ===
                                        t.subject.trim().toLowerCase(),
                                    );
                                  const notesArr = (t.sharedNotes ?? [])
                                    .map((n) => n.text.trim())
                                    .filter(Boolean);
                                  if (notesArr.length === 0 && t.description?.trim()) {
                                    notesArr.push(t.description.trim());
                                  }
                                  onSharePack({
                                    v: 1,
                                    kind: 'exam-bundle',
                                    subject: t.subject,
                                    title: t.title,
                                    date: t.date,
                                    category: t.category,
                                    description: t.description || undefined,
                                    notes: notesArr.slice(0, 20),
                                    syllabus:
                                      linkedSyllabus.length > 0
                                        ? linkedSyllabus.slice(0, 30)
                                        : undefined,
                                    cards:
                                      linkedDeck && linkedDeck.cards.length > 0
                                        ? linkedDeck.cards
                                            .slice(0, 30)
                                            .map((c) => ({ f: c.front, b: c.back }))
                                        : undefined,
                                  });
                                }}
                                title={tr(
                                  lang,
                                  'Udostępnij pakiet sprawdzianu (notatki + zagadnienia + fiszki) przez QR',
                                  'Share exam bundle (notes + syllabus + flashcards) via QR',
                                )}
                                className="inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-medium text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg whitespace-nowrap"
                              >
                                <QrCode className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
                                <span className="hidden sm:inline">
                                  {tr(lang, 'Pakiet QR', 'QR')}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteTest(t.id)}
                              aria-label={tr(lang, 'Usuń sprawdzian', 'Delete exam')}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Homework, Tasks & Exemptions */}
              <div className="space-y-5">
                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                    <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shrink-0" />
                      <span>
                        {tr(
                          lang,
                          `Prace domowe (${activeUpcomingHomework.length})`,
                          `Homework (${activeUpcomingHomework.length})`,
                        )}
                      </span>
                    </h2>
                  </div>
                  {activeUpcomingHomework.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                      {tr(lang, 'Brak zapisanych prac domowych.', 'No homework saved.')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {activeUpcomingHomework.map((h) => {
                        const visual = getSemanticItemVisual('homework', lang);
                        const reqBadge = formatRequirementBadge(h.isOptional, lang);
                        return (
                          <div
                            key={h.id}
                            className={`p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 ${visual.leftBorderClass} flex items-start justify-between gap-2.5`}
                          >
                            <button
                              type="button"
                              onClick={() => onToggleHomework(h.id)}
                              className="min-w-0 flex-1 flex items-start gap-2.5 text-left"
                            >
                              <span
                                className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                  h.completed
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                                }`}
                              >
                                {h.completed && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-md ${visual.tagClass}`}
                                  >
                                    {h.subject}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                                    {formatShortDate(h.dueDate, lang)}
                                  </span>
                                </div>
                                <div
                                  className={`text-sm font-medium ${
                                    h.completed
                                      ? 'line-through text-slate-400 dark:text-zinc-500'
                                      : 'text-slate-900 dark:text-zinc-100'
                                  }`}
                                >
                                  {h.title}
                                </div>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onToggleItemOptional?.('homework', h.id, !h.isOptional)}
                                title={tr(
                                  lang,
                                  'Przełącz Obowiązkowe / Opcjonalne',
                                  'Toggle Mandatory / Optional',
                                )}
                                className={`min-h-[30px] px-2 text-[10px] font-semibold rounded-md transition-opacity hover:opacity-80 ${reqBadge.className}`}
                              >
                                {h.isOptional
                                  ? tr(lang, 'Opcjonalne', 'Optional')
                                  : tr(lang, 'Obow.', 'Req.')}
                              </button>
                              {h.isOptional && onUpdateOptionalDecision && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateOptionalDecision('homework', h.id, 'skipped')}
                                  aria-label={tr(lang, 'Pomiń opcjonalną pracę domową', 'Skip optional homework')}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-zinc-100 rounded-lg"
                                >
                                  <SkipForward className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteHomework(h.id)}
                                aria-label={tr(lang, 'Usuń pracę domową', 'Delete homework')}
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {activeUpcomingTasks.length > 0 && (
                  <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-zinc-800">
                      <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-blue-500 shrink-0" />
                        <span>
                          {tr(
                            lang,
                            `Zadania i sprawy (${activeUpcomingTasks.length})`,
                            `Tasks & Errands (${activeUpcomingTasks.length})`,
                          )}
                        </span>
                      </h2>
                    </div>
                    <div className="space-y-2">
                      {activeUpcomingTasks.map((task) => {
                        const visual = getSemanticItemVisual('task', lang);
                        const reqBadge = formatRequirementBadge(task.isOptional, lang);
                        return (
                          <div
                            key={task.id}
                            className={`p-3 rounded-xl bg-slate-50/70 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 ${visual.leftBorderClass} flex items-start justify-between gap-2.5`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-md ${visual.tagClass}`}
                                >
                                  {visual.label}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                                  {formatShortDate(task.deadlineDate, lang)}
                                </span>
                              </div>
                              <div
                                className={`text-sm font-medium ${
                                  task.completed
                                    ? 'line-through text-slate-400 dark:text-zinc-500'
                                    : 'text-slate-900 dark:text-zinc-100'
                                }`}
                              >
                                {task.title}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onToggleItemOptional?.('task', task.id, !task.isOptional)}
                                className={`min-h-[30px] px-2 text-[10px] font-semibold rounded-md transition-opacity hover:opacity-80 ${reqBadge.className}`}
                              >
                                {task.isOptional
                                  ? tr(lang, 'Opcjonalne', 'Optional')
                                  : tr(lang, 'Obow.', 'Req.')}
                              </button>
                              {task.isOptional && onUpdateOptionalDecision && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateOptionalDecision('task', task.id, 'skipped')}
                                  aria-label={tr(lang, 'Pomiń opcjonalne zadanie', 'Skip optional task')}
                                  className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-zinc-100 rounded-lg"
                                >
                                  <SkipForward className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteOneOff(task.id)}
                                aria-label={tr(lang, 'Usuń zadanie', 'Delete task')}
                                className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {exemptions.length > 0 && (
                  <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-orange-500 shrink-0" />
                      <span>
                        {tr(
                          lang,
                          `Zmiany planu i zwolnienia (${exemptions.length})`,
                          `Schedule Changes (${exemptions.length})`,
                        )}
                      </span>
                    </h2>
                    <div className="space-y-2">
                      {exemptions.map((ex) => {
                        const visual = getSemanticItemVisual('exemption', lang);
                        return (
                          <div
                            key={ex.id}
                            className={`p-2.5 rounded-xl bg-slate-50/70 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 ${visual.leftBorderClass} flex items-center justify-between gap-2 text-xs`}
                          >
                            <span className="text-slate-800 dark:text-zinc-200">
                              <span className="font-mono text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatShortDate(ex.date, lang)}
                              </span>{' '}
                              · {ex.reason}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteExemption(ex.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            </div>

            {/* Collapsible Skipped Optional Tasks Restore Tray */}
            {totalSkippedOptional > 0 && (
              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSkippedOptional((v) => !v)}
                  className="w-full min-h-[52px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <SkipForward className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                        {tr(
                          lang,
                          `Pominięte opcjonalne (${totalSkippedOptional})`,
                          `Skipped Optional Tasks (${totalSkippedOptional})`,
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {tr(
                          lang,
                          'Ukryte z planu dnia i pakowania. Możesz przywrócić w każdej chwili.',
                          'Hidden from Today & packing. Restore any item back to your plan anytime.',
                        )}
                      </div>
                    </div>
                  </div>
                  {showSkippedOptional ? (
                    <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {showSkippedOptional && (
                  <div className="px-5 pb-4 pt-2 border-t border-slate-100 dark:border-zinc-800 space-y-2">
                    {skippedOptionalTests.map((t) => {
                      const vis = getSemanticItemVisual('exam', lang);
                      return (
                        <div
                          key={`skip-t-${t.id}`}
                          className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} flex flex-wrap items-center justify-between gap-2`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className={`px-1.5 py-0.5 font-semibold rounded-md ${vis.tagClass}`}>
                                {t.category || vis.label}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatShortDate(t.date, lang)}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-slate-700 dark:text-zinc-300 mt-0.5">
                              {t.subject}: {t.title}
                            </div>
                          </div>
                          {onUpdateOptionalDecision && (
                            <button
                              type="button"
                              onClick={() => onUpdateOptionalDecision('test', t.id, 'accepted')}
                              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-950 rounded-xl whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{tr(lang, 'Dodaj do planu', 'Add back to plan')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {skippedOptionalHomework.map((h) => {
                      const vis = getSemanticItemVisual('homework', lang);
                      return (
                        <div
                          key={`skip-h-${h.id}`}
                          className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} flex flex-wrap items-center justify-between gap-2`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className={`px-1.5 py-0.5 font-semibold rounded-md ${vis.tagClass}`}>
                                {h.subject}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatShortDate(h.dueDate, lang)}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-slate-700 dark:text-zinc-300 mt-0.5">
                              {h.title}
                            </div>
                          </div>
                          {onUpdateOptionalDecision && (
                            <button
                              type="button"
                              onClick={() => onUpdateOptionalDecision('homework', h.id, 'accepted')}
                              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-950 rounded-xl whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{tr(lang, 'Dodaj do planu', 'Add back to plan')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {skippedOptionalTasks.map((task) => {
                      const vis = getSemanticItemVisual('task', lang);
                      return (
                        <div
                          key={`skip-task-${task.id}`}
                          className={`p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 ${vis.leftBorderClass} flex flex-wrap items-center justify-between gap-2`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className={`px-1.5 py-0.5 font-semibold rounded-md ${vis.tagClass}`}>
                                {vis.label}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-zinc-400 tabular-nums">
                                {formatShortDate(task.deadlineDate, lang)}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-slate-700 dark:text-zinc-300 mt-0.5">
                              {task.title}
                            </div>
                          </div>
                          {onUpdateOptionalDecision && (
                            <button
                              type="button"
                              onClick={() => onUpdateOptionalDecision('task', task.id, 'accepted')}
                              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-950 rounded-xl whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{tr(lang, 'Dodaj do planu', 'Add back to plan')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* SUBVIEW 4: NOTICES & MESSAGES INBOX */}
        {subView === 'notices' && (
          <MessagesView
            messages={messages}
            timetable={timetable}
            digest={digest}
            lastAiCatchUpDigest={lastAiCatchUpDigest}
            analyzing={analyzingMessages}
            aiError={aiMessagesError}
            onRunAnalysis={onRunMessagesAnalysis}
            onAddManualMessage={onAddManualMessage}
            onToggleRead={onToggleMessageRead}
            onToggleDismissed={onToggleMessageDismissed}
            onMarkAllRead={onMarkAllMessagesRead}
            onConvertMessage={onConvertMessage}
            onOpenAiCatchUpPaste={onOpenAiCatchUpPaste}
            onOpenLastAiSummary={onOpenLastAiSummary}
            onOpenQuestCapture={onOpenQuestCapture}
            todayYmd={todayYmd}
            ownerAiUnlocked={ownerAiUnlocked}
            lang={lang}
          />
        )}

        {/* SUBVIEW 5: TEACHER & CLASSROOM DIRECTORY */}
        {subView === 'directory' && (
          <TeacherDirectoryView
            lang={lang}
            todayYmd={todayYmd}
            timetable={timetable}
            tests={tests}
            messages={messages}
            teacherNotes={teacherNotes}
            onSaveTeacherNotes={(next) => onSaveTeacherNotes?.(next)}
          />
        )}
      </div>
    </div>
  );
}
