import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowRight,
  Backpack,
  BellRing,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  FileText,
  FileWarning,
  Layers,
  LayoutList,
  Loader2,
  Megaphone,
  Mic,
  PackageMinus,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  CommutePlace,
  CustomPackingItem,
  DerivedSmartTask,
  ExtractedPackingItem,
  FeedViewMode,
  FocusLaunchContext,
  GradeEntry,
  HomeworkItem,
  LessonSlot,
  LibrusSyncDiffSummary,
  LuckyNumberInfo,
  MessageConvertDraft,
  OneOffTask,
  OptionalDecision,
  OralTrackerRecord,
  ScheduleExemption,
  SchoolMessage,
  SchoolProject,
  SchoolTest,
  SmartRule,
  StudyPlan,
  SubjectKit,
  SubjectNote,
  UserSettings,
} from '../types';
import { tr } from '../utils/i18n';
import {
  formatRequirementBadge,
  getSemanticItemVisual,
  type SemanticItemType,
} from '../utils/librusClassifier';
import { formatSyncDiffSummary } from '../utils/librusSmartMerge';
import { analyzeMessageLinks, getActiveNoticesForDate } from '../utils/messageLinker';
import {
  buildDailyPackingPlan,
  formatCountdownLabel,
  formatShortDate,
  formatWeekdayLong,
  formatWeekdayShort,
  getNextSchoolDayYmd,
  getPrevSchoolDayYmd,
  getUpcomingSchoolDays,
  type ClassifiedTest,
} from '../utils/packingEngine';
import { useSavedScroll, readSavedScrollPosition, writeSavedScrollPosition } from '../hooks/useSavedScroll';
import {
  buildMomentFeedSections,
  buildMomentShortsStream,
  type MomentShortCard,
} from '../utils/shortsBuilder';
import { findNotesForLesson } from './LessonNoteDrawer';
import { LiveBellBar } from './LiveBellBar';
import { MorningBriefingCard } from './MorningBriefingCard';

type TimelineGroupItem =
  | { type: 'card'; card: MomentShortCard }
  | {
      type: 'bag-group';
      groupKey: string;
      mode: 'pack' | 'unpack';
      timeLabel: string;
      kicker: string;
      items: MomentShortCard[];
    };

function groupTimelineCards(sectionId: string, items: MomentShortCard[]): TimelineGroupItem[] {
  const result: TimelineGroupItem[] = [];
  let currentGroup: Extract<TimelineGroupItem, { type: 'bag-group' }> | null = null;

  const flushGroup = () => {
    if (currentGroup) {
      result.push(currentGroup);
      currentGroup = null;
    }
  };

  for (const card of items) {
    const isPack = card.kind === 'morning-pack' || card.kind === 'evening-pack';
    const isUnpack = card.kind === 'morning-unpack' || card.kind === 'evening-unpack';

    if (isPack || isUnpack) {
      const mode: 'pack' | 'unpack' = isPack ? 'pack' : 'unpack';
      if (currentGroup && currentGroup.mode === mode) {
        currentGroup.items.push(card);
      } else {
        flushGroup();
        currentGroup = {
          type: 'bag-group',
          groupKey: `${sectionId}-${mode}-${card.id}`,
          mode,
          timeLabel: card.timeRangeLabel || card.timeLabel,
          kicker: card.kicker,
          items: [card],
        };
      }
    } else {
      flushGroup();
      result.push({ type: 'card', card });
    }
  }
  flushGroup();
  return result;
}

type TodayTypeFilter = 'all' | 'exams' | 'work' | 'lessons' | 'bag';

function cardKindToSemanticType(kind: MomentShortCard['kind']): SemanticItemType {
  switch (kind) {
    case 'test-study':
      return 'study';
    case 'homework':
      return 'homework';
    case 'urgent-oneoff':
    case 'dismissal-errand':
      return 'task';
    case 'lesson':
      return 'lesson';
    case 'morning-pack':
    case 'evening-pack':
    case 'morning-unpack':
    case 'evening-unpack':
      return 'bag';
    case 'personal-block':
    case 'free-time':
      return 'personal';
    default:
      return 'notice';
  }
}

function cardMatchesTypeFilter(card: MomentShortCard, filter: TodayTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'exams') return card.kind === 'test-study';
  if (filter === 'work') {
    return (
      card.kind === 'homework' ||
      card.kind === 'urgent-oneoff' ||
      card.kind === 'dismissal-errand'
    );
  }
  if (filter === 'lessons') return card.kind === 'lesson';
  if (filter === 'bag') {
    return (
      card.kind === 'morning-pack' ||
      card.kind === 'evening-pack' ||
      card.kind === 'morning-unpack' ||
      card.kind === 'evening-unpack'
    );
  }
  return true;
}

interface MomentShortsPageProps {
  isActivePage: boolean;
  todayYmd: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  timetable: LessonSlot[];
  tests: SchoolTest[];
  classifiedTests: ClassifiedTest[];
  homework: HomeworkItem[];
  commutePlaces: CommutePlace[];
  oneOffTasks: OneOffTask[];
  exemptions: ScheduleExemption[];
  smartRules: SmartRule[];
  derivedTasks: DerivedSmartTask[];
  subjectKits: SubjectKit[];
  extractedPackingItems: ExtractedPackingItem[];
  customPackingItems: CustomPackingItem[];
  checkedPackIds: Record<string, boolean>;
  completedStudyIds: Record<string, boolean>;
  studyPlans: Record<string, StudyPlan>;
  generatingStudyTestId: string | null;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onTogglePackItem: (id: string) => void;
  onToggleSmartTask: (id: string) => void;
  onToggleOneOffTask: (id: string) => void;
  onToggleHomework: (id: string) => void;
  onToggleStudyDay: (studyKey: string) => void;
  onDeleteHomework: (id: string) => void;
  onDeleteTest: (id: string) => void;
  onOpenExamNotes: (test: SchoolTest) => void;
  onGenerateInlineStudyPlan: (test: SchoolTest) => void;
  onPreviewTaskAlert: (task: DerivedSmartTask) => void;
  onOpenQuickAddSheet: () => void;
  onOpenImportModal: () => void;
  onGoToBag: () => void;
  onLoadExampleWeek: () => void;
  onClearExampleSchedule: () => void;
  isExampleWorkspace: boolean;
  hasWorkspace: boolean;
  ownerAiUnlocked: boolean;
  recentSyncDiff?: LibrusSyncDiffSummary | null;
  onDismissSyncDiff?: () => void;
  onOpenLibrusSyncSettings?: () => void;
  messages?: SchoolMessage[];
  onToggleMessageRead?: (messageId: string, unread: boolean) => void;
  onToggleMessageDismissed?: (messageId: string, dismissed: boolean) => void;
  onConvertMessage?: (draft: MessageConvertDraft) => void;
  onOpenInbox?: () => void;
  onOpenQuestCapture?: (tab?: 'chat-drop' | 'class-capture') => void;
  onUpdateOptionalDecision?: (
    kind: 'test' | 'homework' | 'task',
    id: string,
    decision: OptionalDecision,
  ) => void;
  projects?: SchoolProject[];
  onToggleProjectMilestone?: (projectId: string, milestoneId: string) => void;
  onLaunchFocus?: (ctx: FocusLaunchContext) => void;
  luckyNumber?: LuckyNumberInfo | null;
  subjectNotes?: SubjectNote[];
  grades?: GradeEntry[];
  oralTrackers?: Record<string, OralTrackerRecord>;
  onOpenLessonNote?: (lesson: LessonSlot) => void;
  onOpenOralRadar?: () => void;
}

export function MomentShortsPage({
  isActivePage,
  todayYmd,
  selectedDate,
  onSelectDate,
  timetable,
  tests,
  classifiedTests,
  homework,
  commutePlaces,
  oneOffTasks,
  exemptions,
  smartRules,
  derivedTasks,
  subjectKits,
  extractedPackingItems,
  customPackingItems,
  checkedPackIds,
  completedStudyIds,
  studyPlans,
  generatingStudyTestId,
  settings,
  onUpdateSettings,
  onTogglePackItem,
  onToggleSmartTask,
  onToggleOneOffTask,
  onToggleHomework,
  onToggleStudyDay,
  onDeleteHomework,
  onDeleteTest,
  onOpenExamNotes,
  onGenerateInlineStudyPlan,
  onPreviewTaskAlert,
  onOpenQuickAddSheet,
  onOpenImportModal,
  onGoToBag,
  onLoadExampleWeek,
  onClearExampleSchedule,
  isExampleWorkspace,
  hasWorkspace,
  ownerAiUnlocked,
  recentSyncDiff,
  onDismissSyncDiff,
  onOpenLibrusSyncSettings,
  messages = [],
  onToggleMessageRead,
  onToggleMessageDismissed,
  onConvertMessage,
  onOpenInbox,
  onOpenQuestCapture,
  onUpdateOptionalDecision,
  projects = [],
  onToggleProjectMilestone,
  onLaunchFocus,
  luckyNumber,
  subjectNotes = [],
  grades = [],
  oralTrackers = {},
  onOpenLessonNote,
  onOpenOralRadar,
}: MomentShortsPageProps) {
  const lang: AppLanguage = settings.language || 'pl';
  const viewMode: FeedViewMode = settings.feedViewMode === 'focus' ? 'focus' : 'plan';
  const groupingMode: 'type' | 'time' = settings.todayGroupingMode === 'time' ? 'time' : 'type';
  const [typeFilter, setTypeFilter] = useState<TodayTypeFilter>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [expandedBagGroups, setExpandedBagGroups] = useState<Record<string, boolean>>({});
  const [dayNoticesOpen, setDayNoticesOpen] = useState(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const timetableSubjects = useMemo(
    () => Array.from(new Set(timetable.map((l) => l.subject.trim()).filter(Boolean))),
    [timetable],
  );

  const todayActiveNotices = useMemo(
    () => getActiveNoticesForDate(messages, selectedDate, timetableSubjects, todayYmd).dayNotices,
    [messages, selectedDate, timetableSubjects, todayYmd],
  );

  const planScroll = useSavedScroll(
    `today-plan-${selectedDate}`,
    isActivePage && viewMode === 'plan',
  );
  const focusScrollKey = `today-focus-${selectedDate}`;
  const focusScroll = useSavedScroll(focusScrollKey, isActivePage && viewMode === 'focus');
  const feedRef = focusScroll.containerRef;

  const dayTabs = useMemo(() => {
    const upcoming = getUpcomingSchoolDays(todayYmd, 5);
    const base = upcoming.includes(todayYmd) ? upcoming : [todayYmd, ...upcoming.slice(0, 4)];
    if (!base.includes(selectedDate)) {
      return [selectedDate, ...base];
    }
    return base;
  }, [todayYmd, selectedDate]);

  const { slides, sections, nextPackPlan } = useMemo(() => {
    const prevDay = getPrevSchoolDayYmd(selectedDate);
    const nextDay = getNextSchoolDayYmd(selectedDate);
    const prevPackPlan = buildDailyPackingPlan({
      date: prevDay,
      timetable,
      subjectKits,
      extractedItems: extractedPackingItems,
      customItems: customPackingItems,
      tests,
      homework,
      exemptions,
      smartRules,
      dailyEssentials: settings.dailyEssentials,
      packingSteps: settings.packingSteps,
      lang,
    });
    const packPlan = buildDailyPackingPlan({
      date: selectedDate,
      timetable,
      subjectKits,
      extractedItems: extractedPackingItems,
      customItems: customPackingItems,
      tests,
      homework,
      exemptions,
      smartRules,
      dailyEssentials: settings.dailyEssentials,
      packingSteps: settings.packingSteps,
      lang,
    });
    const computedNextPack = buildDailyPackingPlan({
      date: nextDay,
      timetable,
      subjectKits,
      extractedItems: extractedPackingItems,
      customItems: customPackingItems,
      tests,
      homework,
      exemptions,
      smartRules,
      dailyEssentials: settings.dailyEssentials,
      packingSteps: settings.packingSteps,
      lang,
    });
    const feedParams = {
      date: selectedDate,
      todayYmd,
      nextSchoolDayYmd: nextDay,
      timetable,
      exemptions,
      prevPackingPlan: prevPackPlan,
      packingPlan: packPlan,
      nextPackingPlan: computedNextPack,
      derivedTasks,
      oneOffTasks,
      homework,
      projects,
      classifiedTests,
      commutePlaces,
      checkedPackIds,
      completedStudyIds,
      studyPlans,
      settings,
    };
    return {
      slides: buildMomentShortsStream(feedParams),
      sections: buildMomentFeedSections(feedParams),
      nextPackPlan: computedNextPack,
    };
  }, [
    selectedDate,
    todayYmd,
    timetable,
    exemptions,
    smartRules,
    subjectKits,
    extractedPackingItems,
    customPackingItems,
    tests,
    homework,
    projects,
    derivedTasks,
    oneOffTasks,
    classifiedTests,
    commutePlaces,
    checkedPackIds,
    completedStudyIds,
    studyPlans,
    settings,
    lang,
  ]);

  const planTotals = useMemo(() => {
    let checkable = 0;
    let done = 0;
    for (const sec of sections) {
      checkable += sec.checkableCount;
      done += sec.completedCount;
    }
    return { checkable, done };
  }, [sections]);

  const nextActionable = useMemo(
    () =>
      sections
        .flatMap((s) => s.items)
        .find((c) => c.toggleType && !c.completed) ?? null,
    [sections],
  );

  const upcomingExams = useMemo(
    () => classifiedTests.filter((t) => t.bucket !== 'past').slice(0, 3),
    [classifiedTests],
  );

  const nextBagPacked = nextPackPlan.items.filter((i) => Boolean(checkedPackIds[i.id])).length;
  const nextBagTotal = nextPackPlan.items.length;

  // Sync activeIdx with saved Focus Mode scroll position when switching dates or reopening
  useEffect(() => {
    if (viewMode !== 'focus') return;
    const savedTop = readSavedScrollPosition(focusScrollKey);
    const container = feedRef.current;
    if (container && container.clientHeight > 0 && savedTop > 0) {
      const idx = Math.max(0, Math.min(slides.length - 1, Math.round(savedTop / container.clientHeight)));
      setActiveIdx(idx);
    } else {
      setActiveIdx(0);
    }
  }, [selectedDate, focusScrollKey, viewMode, slides.length, feedRef]);

  useEffect(() => {
    setActiveIdx((prev) => (slides.length === 0 ? 0 : Math.min(prev, slides.length - 1)));
  }, [slides.length]);

  const scrollToSlide = (index: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    setActiveIdx(clamped);
    const container = feedRef.current;
    if (!container) return;
    const nextTop = clamped * container.clientHeight;
    writeSavedScrollPosition(focusScrollKey, nextTop);
    container.scrollTo({
      top: nextTop,
      behavior: 'smooth',
    });
  };

  const scrollToSlideById = (slideId: string) => {
    const idx = slides.findIndex((s) => s.id === slideId);
    if (idx >= 0) scrollToSlide(idx);
  };

  const jumpToSection = (sectionId: string) => {
    setCollapsedSections((prev) => (prev[sectionId] ? { ...prev, [sectionId]: false } : prev));
    window.requestAnimationFrame(() => {
      const el = sectionRefs.current[sectionId];
      const container = planScroll.containerRef.current;
      if (!el || !container) return;
      const offsetTop = Math.max(0, el.offsetTop - 12);
      container.scrollTo({ top: offsetTop, behavior: 'smooth' });
    });
  };

  useEffect(() => {
    if (!isActivePage || viewMode !== 'focus' || slides.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToSlide(activeIdx + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToSlide(activeIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActivePage, viewMode, slides.length, activeIdx]);

  const handleScrollSync = () => {
    focusScroll.handleScroll();
    const container = feedRef.current;
    if (!container || container.clientHeight === 0) return;
    const idx = Math.round(container.scrollTop / container.clientHeight);
    if (idx !== activeIdx && idx >= 0 && idx < slides.length) {
      setActiveIdx(idx);
    }
  };

  const toggleCardEntity = (card: MomentShortCard) => {
    if (!card.toggleType || !card.toggleEntityId) return;
    if (card.toggleType === 'pack') {
      onTogglePackItem(card.toggleEntityId);
    } else if (card.toggleType === 'smart') {
      onToggleSmartTask(card.toggleEntityId);
    } else if (card.toggleType === 'oneoff') {
      onToggleOneOffTask(card.toggleEntityId);
    } else if (card.toggleType === 'homework') {
      onToggleHomework(card.toggleEntityId);
    } else if (card.toggleType === 'study') {
      onToggleStudyDay(card.toggleEntityId);
    } else if (card.toggleType === 'project-milestone' && onToggleProjectMilestone) {
      const [projectId, milestoneId] = card.toggleEntityId.split('::');
      if (projectId && milestoneId) {
        onToggleProjectMilestone(projectId, milestoneId);
      }
    }
  };

  const handleToggleSlide = (slide: MomentShortCard, idx: number) => {
    if (!slide.toggleType || !slide.toggleEntityId) return;
    const wasCompleted = slide.completed;
    toggleCardEntity(slide);

    if (!wasCompleted && settings.autoAdvanceOnCheck && idx < slides.length - 1) {
      setTimeout(() => scrollToSlide(idx + 1), 220);
    }
  };

  const toneTextClass = (tone: MomentShortCard['tone']) => {
    if (tone === 'crimson') return 'text-rose-600 dark:text-rose-400';
    if (tone === 'amber') return 'text-amber-600 dark:text-amber-400';
    if (tone === 'emerald') return 'text-emerald-600 dark:text-emerald-400';
    if (tone === 'blue') return 'text-blue-600 dark:text-blue-400';
    return 'text-slate-500 dark:text-zinc-400';
  };

  const renderCardActions = (card: MomentShortCard) => {
    const isGenerating = Boolean(card.testItem && generatingStudyTestId === card.testItem.id);
    const canSkipOptional = Boolean(
      card.isOptional && card.sourceEntityKind && card.sourceEntityId && onUpdateOptionalDecision,
    );
    const canLaunchFocus = Boolean(
      onLaunchFocus &&
        !card.completed &&
        (card.kind === 'test-study' || card.kind === 'homework' || card.kind === 'urgent-oneoff'),
    );
    const matchedLesson: LessonSlot | null = (() => {
      if (card.kind !== 'lesson' || !onOpenLessonNote) return null;
      const rawId = card.id.replace(/^feed-lesson-/, '');
      const found =
        timetable.find((l) => l.id === rawId) ||
        timetable.find(
          (l) => l.subject === card.title && l.startTime === card.timeLabel,
        );
      if (!found) return null;
      return { ...found, date: selectedDate };
    })();
    const lessonNotesCount = matchedLesson
      ? findNotesForLesson(subjectNotes, matchedLesson).length
      : 0;

    const hasActions =
      Boolean(card.testItem) ||
      (card.kind === 'homework' && card.toggleType === 'homework') ||
      Boolean(card.derivedTask) ||
      Boolean(matchedLesson) ||
      canSkipOptional ||
      canLaunchFocus;

    if (!hasActions) return null;

    return (
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {matchedLesson && onOpenLessonNote && (
          <button
            type="button"
            onClick={() => onOpenLessonNote(matchedLesson)}
            className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              lessonNotesCount > 0
                ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/70 hover:bg-blue-100 dark:hover:bg-blue-950/70'
                : 'text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 border-transparent hover:bg-slate-200/80 dark:hover:bg-zinc-700'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            {lessonNotesCount > 0
              ? tr(lang, `Zrób notatkę (${lessonNotesCount})`, `Make Note (${lessonNotesCount})`)
              : tr(lang, 'Zrób notatkę', 'Make Note')}
          </button>
        )}

        {canLaunchFocus && (
          <button
            type="button"
            onClick={() =>
              onLaunchFocus!({
                label: card.title,
                subject: card.testItem?.subject || card.kicker,
                toggleType:
                  card.toggleType === 'homework' ||
                  card.toggleType === 'study' ||
                  card.toggleType === 'oneoff' ||
                  card.toggleType === 'project-milestone'
                    ? card.toggleType
                    : undefined,
                toggleEntityId: card.toggleEntityId,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 border border-sky-200/80 dark:border-sky-900/70 rounded-lg transition-colors whitespace-nowrap"
          >
            <Timer className="h-3.5 w-3.5" />
            {tr(lang, 'Skupienie', 'Focus')}
          </button>
        )}

        {canSkipOptional && (
          <button
            type="button"
            onClick={() =>
              onUpdateOptionalDecision!(card.sourceEntityKind!, card.sourceEntityId!, 'skipped')
            }
            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 dark:hover:bg-violet-950/70 border border-violet-200/80 dark:border-violet-800/60 rounded-lg transition-colors whitespace-nowrap"
          >
            <SkipForward className="h-3.5 w-3.5" />
            {tr(lang, 'Pomiń opcjonalne', 'Skip Optional')}
          </button>
        )}

        {card.testItem && (
          <>
            <button
              type="button"
              onClick={() => onOpenExamNotes(card.testItem!)}
              className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              {card.testItem.sharedNotes?.length
                ? tr(
                    lang,
                    `Notatki (${card.testItem.sharedNotes.length})`,
                    `Notes (${card.testItem.sharedNotes.length})`,
                  )
                : tr(lang, 'Notatki klasy', 'Class Notes')}
            </button>
            {ownerAiUnlocked && (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => onGenerateInlineStudyPlan(card.testItem!)}
                className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                )}
                {studyPlans[card.testItem.id]
                  ? tr(lang, 'Odśwież plan nauki', 'Refresh Plan')
                  : tr(lang, 'Plan nauki AI', 'AI Study Plan')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteTest(card.testItem!.id)}
              aria-label={tr(lang, 'Usuń sprawdzian', 'Delete exam')}
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}

        {card.kind === 'homework' && card.toggleType === 'homework' && card.toggleEntityId && (
          <button
            type="button"
            onClick={() => onDeleteHomework(card.toggleEntityId!)}
            aria-label={tr(lang, 'Usuń pracę domową', 'Delete homework')}
            className="inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{tr(lang, 'Usuń', 'Delete')}</span>
          </button>
        )}

        {card.derivedTask && (
          <button
            type="button"
            onClick={() => onPreviewTaskAlert(card.derivedTask!)}
            className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            {tr(lang, 'Podgląd alertu', 'Preview Alert')}
          </button>
        )}
      </div>
    );
  };

  const displayedPlanSections = useMemo(() => {
    const allCards = sections.flatMap((s) => s.items).filter((c) => cardMatchesTypeFilter(c, typeFilter));

    if (groupingMode === 'time') {
      return sections
        .map((sec) => {
          const filtered = sec.items.filter((c) => cardMatchesTypeFilter(c, typeFilter));
          const checkable = filtered.filter((i) => Boolean(i.toggleType));
          const completedCount = checkable.filter((i) => i.completed).length;
          return {
            ...sec,
            items: filtered,
            checkableCount: checkable.length,
            completedCount,
          };
        })
        .filter((sec) => sec.items.length > 0);
    }

    // By Type grouping: crystal-clear buckets so the student knows what is what at a 1-second glance
    const mustDo: MomentShortCard[] = [];
    const optionalQuests: MomentShortCard[] = [];
    const lessonsCards: MomentShortCard[] = [];
    const bagAndRoutine: MomentShortCard[] = [];

    for (const card of allCards) {
      if (card.kind === 'lesson') {
        lessonsCards.push(card);
      } else if (
        card.kind === 'morning-pack' ||
        card.kind === 'evening-pack' ||
        card.kind === 'morning-unpack' ||
        card.kind === 'evening-unpack' ||
        card.kind === 'personal-block' ||
        card.kind === 'free-time'
      ) {
        bagAndRoutine.push(card);
      } else if (card.isOptional) {
        optionalQuests.push(card);
      } else {
        mustDo.push(card);
      }
    }

    const makeGroup = (
      id: string,
      title: string,
      items: MomentShortCard[],
      accentDotClass: string,
    ) => {
      const checkable = items.filter((i) => Boolean(i.toggleType));
      const completedCount = checkable.filter((i) => i.completed).length;
      return {
        id,
        title,
        timeLabel: items[0]?.timeLabel || '',
        items,
        completedCount,
        checkableCount: checkable.length,
        allComplete: checkable.length > 0 && completedCount === checkable.length,
        completionHeadline: '',
        completionSubtext: '',
        accentDotClass,
      };
    };

    const grouped = [
      makeGroup(
        `type-mustdo-${selectedDate}`,
        tr(lang, 'Do zrobienia dziś (Obowiązkowe)', 'Must-Do Today'),
        mustDo,
        'bg-rose-500',
      ),
      makeGroup(
        `type-optional-${selectedDate}`,
        tr(lang, 'Zadania opcjonalne (Wybrane)', 'Optional Quests (Accepted)'),
        optionalQuests,
        'bg-violet-500',
      ),
      makeGroup(
        `type-lessons-${selectedDate}`,
        tr(lang, 'Dzisiejsze lekcje', "Today's Classes"),
        lessonsCards,
        'bg-teal-500',
      ),
      makeGroup(
        `type-bag-${selectedDate}`,
        tr(lang, 'Plecak i rutyna', 'Bag & Routine'),
        bagAndRoutine,
        'bg-emerald-500',
      ),
    ].filter((g) => g.items.length > 0);

    return grouped;
  }, [sections, groupingMode, typeFilter, selectedDate, lang]);

  return (
    <div className="h-full w-full overflow-hidden flex flex-col">
      {/* Compact Day Strip Header (stays calm and 100% scrollable on all phone sizes) */}
      <div className="shrink-0 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-3 pb-2.5 border-b border-slate-200/80 dark:border-zinc-800/90 space-y-2.5">
        {/* Full-Width Horizontal Day Strip */}
        <div
          data-no-swipe="true"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {dayTabs.map((d) => {
            const active = d === selectedDate;
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDate(d)}
                className={`px-3.5 min-h-[44px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
                }`}
              >
                <span>{d === todayYmd ? tr(lang, 'Dziś', 'Today') : formatWeekdayShort(d, lang)}</span>
                <span className={`font-mono tabular-nums ${active ? 'text-blue-100' : 'text-slate-400 dark:text-zinc-500'}`}>
                  {formatShortDate(d, lang)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quiet Inline View Controls (never collides with day tabs) */}
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
            <span className="font-semibold text-slate-800 dark:text-zinc-200 capitalize">
              {formatWeekdayLong(selectedDate, lang)}
            </span>
            {planTotals.checkable > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">
                  {planTotals.done}/{planTotals.checkable} {tr(lang, 'zrobione', 'done')}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenQuestCapture && (
              <button
                type="button"
                onClick={() => onOpenQuestCapture('class-capture')}
                title={tr(lang, 'Przechwyć na lekcji (głos lub tablica)', 'In-Class Capture (voice or whiteboard)')}
                className="inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-xs font-semibold rounded-lg border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-blue-600 dark:text-blue-400 hover:border-blue-500 transition-colors whitespace-nowrap"
              >
                <Mic className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Na lekcji', 'Capture')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onUpdateSettings({ showLessonsInFeed: !settings.showLessonsInFeed })}
              className={`px-2.5 min-h-[34px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                settings.showLessonsInFeed
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400'
              }`}
            >
              {settings.showLessonsInFeed
                ? tr(lang, 'Lekcje', 'Classes')
                : tr(lang, 'Bez lekcji', 'Classes Off')}
            </button>

            <div
              role="group"
              aria-label={tr(lang, 'Układ dnia', 'Day layout')}
              className="flex items-center p-0.5 bg-slate-200/70 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => onUpdateSettings({ feedViewMode: 'plan' })}
                title={tr(lang, 'Oś czasu dnia', 'Day Timeline')}
                className={`inline-flex items-center gap-1 px-2.5 min-h-[30px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'plan'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Plan', 'Timeline')}</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ feedViewMode: 'focus' })}
                title={tr(lang, 'Tryb skupienia (1 rzecz naraz)', 'Focus Mode (1 at a time)')}
                className={`inline-flex items-center gap-1 px-2.5 min-h-[30px] text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'focus'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr(lang, 'Skupienie', 'Focus')}</span>
              </button>
            </div>
          </div>
        </div>

        {selectedDate === todayYmd && (
          <LiveBellBar
            lang={lang}
            todayYmd={todayYmd}
            timetable={timetable}
            exemptions={exemptions}
            subjectNotes={subjectNotes}
            onOpenLessonNote={onOpenLessonNote}
          />
        )}
      </div>

      {/* Body: Empty State | Chronological Timeline (default) | Focus Mode */}
      {slides.length === 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-5 pb-24 lg:pb-10">
          <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 text-center space-y-5">
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-zinc-50">
                {hasWorkspace
                  ? tr(lang, 'Wolny dzień w planie', 'Nothing scheduled today')
                  : tr(lang, 'Witaj w DayBell', 'Welcome to DayBell')}
              </h2>
              <p className="text-sm text-slate-500 dark:text-zinc-400 leading-relaxed">
                {hasWorkspace
                  ? tr(
                      lang,
                      'Wybierz inny dzień szkolny na górze albo dodaj zadanie przyciskiem +.',
                      'Pick another school day above or tap + to add a task.',
                    )
                  : tr(
                      lang,
                      'Zaimportuj swój plan lekcji z Librusa albo wypróbuj gotowy przykładowy tydzień, żeby zobaczyć jak działa oś dnia.',
                      'Import your school timetable from Librus or try the example week to see your timeline in action.',
                    )}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={hasWorkspace ? onOpenQuickAddSheet : onOpenImportModal}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[48px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap"
              >
                {hasWorkspace ? <Plus className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                {hasWorkspace
                  ? tr(lang, 'Dodaj zadanie', 'Add Task')
                  : tr(lang, 'Importuj plan', 'Import Timetable')}
              </button>

              {!hasWorkspace && (
                <button
                  type="button"
                  onClick={onLoadExampleWeek}
                  className="inline-flex items-center justify-center gap-2 px-5 min-h-[48px] text-sm font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl transition-colors whitespace-nowrap"
                >
                  {tr(lang, 'Wypróbuj przykład', 'Try Example Week')}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : viewMode === 'plan' ? (
        <div
          ref={planScroll.containerRef}
          onScroll={planScroll.handleScroll}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative"
        >
          <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 pb-28 lg:pb-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Main Timeline Column */}
            <div className="lg:col-span-8 space-y-4">
              {/* Calm Dismissible "What Changed" Strip (appears ONLY when auto-sync detected new changes) */}
              {recentSyncDiff && recentSyncDiff.totalChanges > 0 && (
                <div className="px-4 py-2.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RefreshCw className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        {tr(lang, 'Librus zsynchronizowany', 'Librus synced')}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {formatSyncDiffSummary(recentSyncDiff, lang)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onOpenLibrusSyncSettings && (
                      <button
                        type="button"
                        onClick={onOpenLibrusSyncSettings}
                        className="px-2.5 min-h-[36px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg whitespace-nowrap"
                      >
                        {tr(lang, 'Szczegóły', 'Details')}
                      </button>
                    )}
                    {onDismissSyncDiff && (
                      <button
                        type="button"
                        onClick={onDismissSyncDiff}
                        aria-label={tr(lang, 'Zamknij podsumowanie zmian', 'Dismiss sync summary')}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100 rounded-lg"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Calm Inline Example Schedule Banner */}
              {isExampleWorkspace && (
                <div className="px-4 py-2.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      {tr(lang, 'Przykładowy tydzień', 'Viewing example week')}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                      {tr(lang, 'Wyczyść go jednym kliknięciem, gdy chcesz dodać własny plan.', 'Clear it in one tap when ready to add your own schedule.')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClearExampleSchedule}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-900/60 rounded-xl whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {tr(lang, 'Wyczyść przykład', 'Clear Example')}
                  </button>
                </div>
              )}

              {/* Morning Briefing & Bell-Shift Radar */}
              <MorningBriefingCard
                lang={lang}
                selectedDate={selectedDate}
                todayYmd={todayYmd}
                timetable={timetable}
                exemptions={exemptions}
                luckyNumber={luckyNumber}
                diaryNumber={settings.diaryNumber}
                unpackedBagCount={Math.max(0, nextBagTotal - nextBagPacked)}
                bagTotalCount={nextBagTotal}
                onGoToBag={onGoToBag}
                grades={grades}
                oralTrackers={oralTrackers}
                onOpenOralRadar={onOpenOralRadar}
              />

              {/* Collapsible School Notices Banner for Selected Day (only when active announcements match) */}
              {todayActiveNotices.length > 0 && (
                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                  <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const nextOpen = !dayNoticesOpen;
                        setDayNoticesOpen(nextOpen);
                        if (nextOpen && onToggleMessageRead) {
                          todayActiveNotices.forEach(({ message }) => {
                            if (message.unread !== false) onToggleMessageRead(message.id, false);
                          });
                        }
                      }}
                      className="min-w-0 flex-1 min-h-[40px] flex items-center gap-2.5 text-left"
                    >
                      <Megaphone className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                          <span>{tr(lang, 'Ogłoszenia na ten dzień', 'School Notices for This Day')}</span>
                          <span className="font-mono text-[11px] tabular-nums text-blue-600 dark:text-blue-400">
                            ({todayActiveNotices.length})
                          </span>
                        </div>
                        {!dayNoticesOpen && (
                          <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                            {todayActiveNotices[0].message.title}
                          </div>
                        )}
                      </div>
                      {dayNoticesOpen ? (
                        <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                    </button>

                    {onOpenInbox && (
                      <button
                        type="button"
                        onClick={onOpenInbox}
                        className="px-2.5 min-h-[34px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg whitespace-nowrap shrink-0"
                      >
                        {tr(lang, 'Skrzynka', 'Inbox')}
                      </button>
                    )}
                  </div>

                  {dayNoticesOpen && (
                    <div className="border-t border-slate-100 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800/80 bg-slate-50/50 dark:bg-zinc-950/50">
                      {todayActiveNotices.map(({ message }) => {
                        const links = analyzeMessageLinks(message, timetableSubjects, todayYmd);
                        return (
                          <div key={message.id} className="px-4 py-3 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-zinc-100">
                                  {message.title}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                                  {message.author} ·{' '}
                                  <span className="font-mono tabular-nums">{message.date}</span>
                                  {links.linkedSubjects.length > 0 && (
                                    <span className="text-blue-600 dark:text-blue-400">
                                      {' '}· {links.linkedSubjects.slice(0, 2).join(', ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {onToggleMessageDismissed && (
                                <button
                                  type="button"
                                  onClick={() => onToggleMessageDismissed(message.id, true)}
                                  aria-label={tr(lang, 'Ukryj ogłoszenie', 'Dismiss notice')}
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg shrink-0"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            {message.body && message.body !== message.title && (
                              <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                                {message.body}
                              </p>
                            )}
                            {onConvertMessage && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConvertMessage({
                                      kind: 'homework',
                                      title: message.title.slice(0, 110),
                                      subject: links.primarySubject,
                                      date: links.primaryDate,
                                      notes: message.body.trim().slice(0, 260),
                                      sourceMessageId: message.id,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                                >
                                  <BookOpen className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                                  {tr(lang, '+ Zad. domowe', '+ Homework')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConvertMessage({
                                      kind: 'exam',
                                      title: message.title.slice(0, 110),
                                      subject: links.primarySubject,
                                      date: links.primaryDate,
                                      notes: message.body.trim().slice(0, 260),
                                      sourceMessageId: message.id,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                                >
                                  <FileWarning className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                                  {tr(lang, '+ Sprawdzian', '+ Exam')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConvertMessage({
                                      kind: 'task',
                                      title: message.title.slice(0, 110),
                                      subject: links.primarySubject,
                                      date: links.primaryDate,
                                      notes: message.body.trim().slice(0, 260),
                                      sourceMessageId: message.id,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 min-h-[32px] text-[11px] font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg"
                                >
                                  <CheckSquare className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                                  {tr(lang, '+ Zadanie', '+ Task')}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Mobile Summary Cards (parity with Desktop Right Summary Rail) */}
              <section className="lg:hidden space-y-2.5" aria-label={tr(lang, 'Podsumowanie dnia', 'Daily summary')}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Up Next Card */}
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {tr(lang, 'Następne zadanie', 'Up Next')}
                      </span>
                      {planTotals.checkable > 0 && (
                        <span className="font-mono tabular-nums">
                          {planTotals.done}/{planTotals.checkable}
                        </span>
                      )}
                    </div>
                    {nextActionable ? (
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400 tabular-nums truncate">
                            {nextActionable.timeRangeLabel || nextActionable.timeLabel} · {nextActionable.kicker}
                          </div>
                          <div className="text-xs font-bold text-slate-900 dark:text-zinc-50 leading-snug truncate">
                            {nextActionable.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleCardEntity(nextActionable)}
                          className="min-h-[36px] px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap shrink-0"
                        >
                          {tr(lang, 'Odhacz', 'Done')}
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        {tr(lang, 'Wszystkie zadania na ten dzień zostały odhaczone.', 'All tasks for this day are checked off.')}
                      </p>
                    )}
                  </div>

                  {/* Next Day Bag Card */}
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-zinc-100">
                        <Backpack className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>{tr(lang, 'Plecak na jutro', 'Next Day Bag')}</span>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-zinc-300">
                        {nextBagPacked}/{nextBagTotal}
                      </span>
                    </div>
                    {nextBagTotal > 0 && (
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 dark:bg-blue-500 transition-all"
                          style={{ width: `${Math.round((nextBagPacked / nextBagTotal) * 100)}%` }}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={onGoToBag}
                      className="w-full min-h-[36px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 rounded-xl flex items-center justify-between transition-colors"
                    >
                      <span>{tr(lang, 'Otwórz listę pakowania', 'Open Packing Checklist')}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Upcoming Exams Quick Access */}
                {upcomingExams.length > 0 && (
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl px-3.5 py-3 space-y-1.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                      {tr(lang, 'Nadchodzące sprawdziany', 'Upcoming Exams')}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {upcomingExams.slice(0, 3).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onOpenExamNotes(t)}
                          className="w-full py-2 text-left hover:opacity-85 transition-opacity space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-rose-600 dark:text-rose-400 truncate">
                              {t.subject}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                              {formatCountdownLabel(t.daysUntil, lang)}
                            </span>
                          </div>
                          <div className="text-xs text-slate-700 dark:text-zinc-300 truncate">
                            {t.title}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Clarity Controls: By Type / By Time toggle + 1-line Type Filter Strip */}
              <div
                data-no-swipe="true"
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 flex-1 min-w-0">
                  {(
                    [
                      { id: 'all', label: tr(lang, 'Wszystkie', 'All') },
                      { id: 'exams', label: tr(lang, 'Sprawdziany', 'Exams & Study') },
                      { id: 'work', label: tr(lang, 'Prace i zadania', 'Homework & Tasks') },
                      { id: 'lessons', label: tr(lang, 'Lekcje', 'Classes') },
                      { id: 'bag', label: tr(lang, 'Plecak', 'Bag') },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTypeFilter(f.id)}
                      className={`px-3 min-h-[36px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                        typeFilter === f.id
                          ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                          : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-700'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Compact Grouping Switch: By Type vs By Time */}
                <div className="inline-flex p-0.5 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ todayGroupingMode: 'type' })}
                    className={`px-2.5 min-h-[32px] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      groupingMode === 'type'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {tr(lang, 'Wg typu', 'By Type')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ todayGroupingMode: 'time' })}
                    className={`px-2.5 min-h-[32px] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      groupingMode === 'time'
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {tr(lang, 'Wg czasu', 'By Time')}
                  </button>
                </div>
              </div>

              {/* Empty state when active filter has 0 matches */}
              {displayedPlanSections.length === 0 && (
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                    {tr(lang, 'Brak pozycji w tej kategorii na wybrany dzień.', 'No items in this category for this day.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTypeFilter('all')}
                    className="px-3.5 min-h-[38px] text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 rounded-xl"
                  >
                    {tr(lang, 'Pokaż wszystko', 'Show all items')}
                  </button>
                </div>
              )}

              {/* Grouped / Chronological Sections (collapsible + compact grouped bag rows) */}
              {displayedPlanSections.map((section) => {
                const isCollapsed = Boolean(collapsedSections[section.id]);
                const groupedEntries = groupTimelineCards(section.id, section.items);

                return (
                  <section
                    key={section.id}
                    ref={(el) => {
                      sectionRefs.current[section.id] = el;
                    }}
                    className="space-y-2"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedSections((prev) => ({
                          ...prev,
                          [section.id]: !prev[section.id],
                        }))
                      }
                      className="w-full min-h-[38px] px-1 flex items-center justify-between gap-2 text-left group"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {'accentDotClass' in section && section.accentDotClass && (
                          <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${section.accentDotClass}`} />
                        )}
                        <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 truncate">
                          {section.title}
                        </h2>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-zinc-500">
                          ({groupedEntries.length})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {section.timeLabel}
                          {section.checkableCount > 0 && (
                            <span>
                              {' '}· {section.completedCount}/{section.checkableCount}
                            </span>
                          )}
                        </span>
                        {isCollapsed ? (
                          <ChevronDown className="h-4 w-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-zinc-200" />
                        ) : (
                          <ChevronUp className="h-4 w-4 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-zinc-200" />
                        )}
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl divide-y divide-slate-100 dark:divide-zinc-800/80 overflow-hidden">
                        {groupedEntries.map((entry) => {
                          if (entry.type === 'bag-group') {
                            const expanded = Boolean(expandedBagGroups[entry.groupKey]);
                            const doneCount = entry.items.filter((i) => i.completed).length;
                            const totalCount = entry.items.length;
                            const allDone = entry.mode === 'pack' && doneCount === totalCount && totalCount > 0;

                            return (
                              <div
                                key={entry.groupKey}
                                className="bg-white dark:bg-zinc-900 border-l-[3px] border-l-emerald-500"
                              >
                                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedBagGroups((prev) => ({
                                        ...prev,
                                        [entry.groupKey]: !prev[entry.groupKey],
                                      }))
                                    }
                                    className="min-w-0 flex-1 min-h-[44px] flex items-center gap-3 text-left"
                                  >
                                    <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                                      {entry.mode === 'pack' ? (
                                        <Backpack className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                      ) : (
                                        <PackageMinus className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2 text-xs">
                                        <span className="font-mono tabular-nums font-semibold text-slate-500 dark:text-zinc-400">
                                          {entry.timeLabel}
                                        </span>
                                        <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700">·</span>
                                        <span
                                          className={`font-medium ${
                                            entry.mode === 'pack'
                                              ? 'text-blue-600 dark:text-blue-400'
                                              : 'text-amber-600 dark:text-amber-400'
                                          }`}
                                        >
                                          {entry.mode === 'pack'
                                            ? tr(lang, 'Pakowanie', 'Bag Packing')
                                            : tr(lang, 'Wypakuj z plecaka', 'Unpack Bag')}
                                        </span>
                                      </div>
                                      <div
                                        className={`text-sm font-semibold leading-snug ${
                                          allDone
                                            ? 'line-through text-slate-400 dark:text-zinc-500'
                                            : 'text-slate-900 dark:text-zinc-50'
                                        }`}
                                      >
                                        {entry.mode === 'pack'
                                          ? tr(
                                              lang,
                                              `${doneCount}/${totalCount} rzeczy spakowanych`,
                                              `${doneCount}/${totalCount} items packed`,
                                            )
                                          : tr(
                                              lang,
                                              `${totalCount} rzeczy do wyjęcia`,
                                              `${totalCount} items to take out`,
                                            )}
                                      </div>
                                    </div>
                                    {expanded ? (
                                      <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                                    ) : (
                                      <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={onGoToBag}
                                    className="px-3 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg whitespace-nowrap shrink-0"
                                  >
                                    {tr(lang, 'Plecak', 'Bag')}
                                  </button>
                                </div>

                                {expanded && (
                                  <div className="border-t border-slate-100 dark:border-zinc-800/80 divide-y divide-slate-100 dark:divide-zinc-800/60 bg-slate-50/70 dark:bg-zinc-950/60">
                                    {entry.items.map((itemCard) => {
                                      const canToggle = Boolean(itemCard.toggleType && itemCard.toggleEntityId);
                                      return (
                                        <div
                                          key={itemCard.id}
                                          className="px-4 py-2 flex items-center gap-3"
                                        >
                                          {canToggle ? (
                                            <button
                                              type="button"
                                              onClick={() => toggleCardEntity(itemCard)}
                                              className="min-w-0 flex-1 min-h-[40px] flex items-center gap-3 text-left"
                                            >
                                              <span
                                                className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                                  itemCard.completed
                                                    ? 'bg-blue-600 border-blue-600 text-white'
                                                    : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                                                }`}
                                              >
                                                {itemCard.completed && <Check className="h-3 w-3 stroke-[3]" />}
                                              </span>
                                              <span
                                                className={`text-xs sm:text-sm font-medium ${
                                                  itemCard.completed
                                                    ? 'line-through text-slate-400 dark:text-zinc-500'
                                                    : 'text-slate-800 dark:text-zinc-200'
                                                }`}
                                              >
                                                {itemCard.title}
                                              </span>
                                            </button>
                                          ) : (
                                            <div className="min-w-0 flex-1 py-1 text-xs sm:text-sm text-slate-700 dark:text-zinc-300">
                                              {itemCard.title}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          const card = entry.card;
                          const checkable = Boolean(card.toggleType && card.toggleEntityId);
                          const semVisual = getSemanticItemVisual(cardKindToSemanticType(card.kind), lang);
                          const showRequirementBadge =
                            card.kind === 'test-study' ||
                            card.kind === 'homework' ||
                            card.kind === 'urgent-oneoff';
                          const reqBadge = showRequirementBadge
                            ? formatRequirementBadge(Boolean(card.isOptional), lang)
                            : null;

                          return (
                            <div
                              key={card.id}
                              className={`px-3.5 py-3 flex items-start gap-3 transition-colors ${semVisual.leftBorderClass} ${
                                card.completed ? 'opacity-65' : ''
                              }`}
                            >
                              {/* Left: Check button or clean category icon */}
                              {checkable ? (
                                <button
                                  type="button"
                                  onClick={() => toggleCardEntity(card)}
                                  aria-label={card.completed ? tr(lang, 'Odznacz', 'Uncheck') : tr(lang, 'Odhacz', 'Mark done')}
                                  className="min-h-[44px] min-w-[44px] -m-2 flex items-center justify-center shrink-0"
                                >
                                  <span
                                    className={`h-6 w-6 rounded-lg border flex items-center justify-center transition-colors ${
                                      card.completed
                                        ? 'bg-blue-600 border-blue-600 text-white'
                                        : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-950 hover:border-blue-500'
                                    }`}
                                  >
                                    {card.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                                  </span>
                                </button>
                              ) : (
                                <div className={`h-7 w-7 mt-0.5 rounded-lg flex items-center justify-center shrink-0 ${semVisual.iconBgClass}`}>
                                  {card.kind === 'free-time' ? (
                                    <Coffee className={`h-3.5 w-3.5 ${semVisual.textClass}`} />
                                  ) : card.kind === 'personal-block' ? (
                                    <Clock className={`h-3.5 w-3.5 ${semVisual.textClass}`} />
                                  ) : (
                                    <BookOpen className={`h-3.5 w-3.5 ${semVisual.textClass}`} />
                                  )}
                                </div>
                              )}

                              {/* Main Item Content */}
                              <div className="min-w-0 flex-1 space-y-1">
                                {/* Color-coded Type Tag + Mandatory/Optional badge + Time */}
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold ${semVisual.tagClass}`}>
                                    {semVisual.label}
                                  </span>
                                  {reqBadge && (
                                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${reqBadge.className}`}>
                                      {reqBadge.label}
                                    </span>
                                  )}
                                  <span className="font-mono tabular-nums font-semibold text-slate-600 dark:text-zinc-400">
                                    {card.timeRangeLabel || card.timeLabel}
                                  </span>
                                  {card.kicker && (
                                    <span className={`text-[11px] font-medium truncate ${toneTextClass(card.tone)}`}>
                                      · {card.kicker}
                                    </span>
                                  )}
                                </div>

                                <div
                                  className={`text-sm sm:text-[15px] font-semibold leading-snug ${
                                    card.completed
                                      ? 'line-through text-slate-400 dark:text-zinc-500'
                                      : 'text-slate-900 dark:text-zinc-50'
                                  }`}
                                >
                                  {card.title}
                                </div>

                                {card.description && (
                                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                                    {card.description}
                                  </p>
                                )}

                                {card.metaLine && (
                                  <div className="text-xs text-slate-400 dark:text-zinc-500">
                                    {card.metaLine}
                                  </div>
                                )}

                                {card.studyTasks && card.studyTasks.length > 0 && (
                                  <ul className="pt-1 space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                                    {card.studyTasks.map((step, i) => (
                                      <li key={i} className="flex items-start gap-2">
                                        <span className="font-mono text-slate-400 dark:text-zinc-500">
                                          {i + 1}.
                                        </span>
                                        <span>{step}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}

                                {renderCardActions(card)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            {/* Desktop Right Summary Rail (expands cleanly on 1024px+ screens) */}
            <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-5">
              {/* Up Next Card */}
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                  <span className="font-semibold text-slate-900 dark:text-zinc-100">
                    {tr(lang, 'Następne zadanie', 'Up Next')}
                  </span>
                  {planTotals.checkable > 0 && (
                    <span className="font-mono tabular-nums">
                      {planTotals.done}/{planTotals.checkable}
                    </span>
                  )}
                </div>
                {nextActionable ? (
                  <div className="space-y-2">
                    <div className="font-mono text-xs text-blue-600 dark:text-blue-400 tabular-nums">
                      {nextActionable.timeRangeLabel || nextActionable.timeLabel} · {nextActionable.kicker}
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-zinc-50 leading-snug">
                      {nextActionable.title}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleCardEntity(nextActionable)}
                      className="w-full min-h-[40px] px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors"
                    >
                      {tr(lang, 'Odhacz jako zrobione', 'Mark Done')}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Wszystkie zadania na ten dzień zostały odhaczone.', 'All tasks for this day are checked off.')}
                  </p>
                )}
              </div>

              {/* Bag Readiness Card */}
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-zinc-100">
                    <Backpack className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>{tr(lang, 'Plecak na jutro', 'Next Day Bag')}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-zinc-300">
                    {nextBagPacked}/{nextBagTotal}
                  </span>
                </div>
                {nextBagTotal > 0 && (
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-500 transition-all"
                      style={{ width: `${Math.round((nextBagPacked / nextBagTotal) * 100)}%` }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={onGoToBag}
                  className="w-full min-h-[40px] px-3.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200/80 dark:hover:bg-zinc-700 rounded-xl flex items-center justify-between transition-colors"
                >
                  <span>{tr(lang, 'Otwórz listę pakowania', 'Open Packing Checklist')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Upcoming Exams Card */}
              {upcomingExams.length > 0 && (
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                  <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                    {tr(lang, 'Nadchodzące sprawdziany', 'Upcoming Exams')}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {upcomingExams.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onOpenExamNotes(t)}
                        className="w-full py-2.5 text-left hover:opacity-85 transition-opacity space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {t.subject}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {formatCountdownLabel(t.daysUntil, lang)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 dark:text-zinc-300 truncate">
                          {t.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      ) : (
        /* Focus Mode: Clean 1-Thing-at-a-Time Snap Stream */
        <div className="flex-1 min-h-0 relative overflow-hidden">
          <div
            ref={feedRef}
            onScroll={handleScrollSync}
            className="h-full w-full overflow-y-auto snap-y snap-mandatory no-scrollbar"
          >
            {slides.map((slide, idx) => {
              const checkable = Boolean(slide.toggleType && slide.toggleEntityId);
              const isMilestone = slide.kind === 'section-end';
              const slideVisual = getSemanticItemVisual(cardKindToSemanticType(slide.kind), lang);
              const slideShowReq =
                slide.kind === 'test-study' ||
                slide.kind === 'homework' ||
                slide.kind === 'urgent-oneoff';
              const slideReq = slideShowReq
                ? formatRequirementBadge(Boolean(slide.isOptional), lang)
                : null;

              return (
                <section
                  key={slide.id}
                  className="h-full w-full snap-start snap-always flex items-center justify-center px-4 sm:px-6 py-6 pb-24 lg:pb-10"
                >
                  <div className={`w-full max-w-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-6 sm:p-8 space-y-5 ${isMilestone ? '' : slideVisual.leftBorderClass}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isMilestone && (
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${slideVisual.tagClass}`}>
                            {slideVisual.label}
                          </span>
                        )}
                        {slideReq && (
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${slideReq.className}`}>
                            {slideReq.label}
                          </span>
                        )}
                        <span className={`font-semibold ${toneTextClass(slide.tone)}`}>
                          {slide.kicker}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {slide.timeRangeLabel || slide.timeLabel} · {idx + 1}/{slides.length}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-zinc-50 leading-snug">
                        {slide.title}
                      </h2>
                      {slide.description && (
                        <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
                          {slide.description}
                        </p>
                      )}
                      {slide.metaLine && (
                        <div className="text-xs text-slate-400 dark:text-zinc-500 pt-1">
                          {slide.metaLine}
                        </div>
                      )}
                    </div>

                    {slide.studyTasks && slide.studyTasks.length > 0 && (
                      <ul className="space-y-1.5 text-sm text-slate-700 dark:text-zinc-300 border-t border-slate-100 dark:border-zinc-800 pt-4">
                        {slide.studyTasks.map((step, i) => (
                          <li key={i} className="flex items-start gap-2.5">
                            <span className="font-mono text-xs text-slate-400 dark:text-zinc-500 mt-0.5">
                              {i + 1}.
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {renderCardActions(slide)}

                    <div className="pt-2 flex flex-wrap items-center gap-2.5">
                      {checkable && (
                        <button
                          type="button"
                          onClick={() => handleToggleSlide(slide, idx)}
                          className={`flex-1 min-h-[48px] px-5 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors ${
                            slide.completed
                              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                              : 'bg-blue-600 text-white hover:bg-blue-500'
                          }`}
                        >
                          {slide.completed ? (
                            <>
                              <RotateCcw className="h-4 w-4" />
                              {tr(lang, 'Zrobione (cofnij)', 'Completed (Undo)')}
                            </>
                          ) : (
                            <>
                              <Check className="h-4 w-4 stroke-[2.5]" />
                              {slide.actionLabel || tr(lang, 'Odhacz jako zrobione', 'Mark Done')}
                            </>
                          )}
                        </button>
                      )}

                      {isMilestone && slide.milestoneFirstUncheckedId && (
                        <button
                          type="button"
                          onClick={() => scrollToSlideById(slide.milestoneFirstUncheckedId!)}
                          className="flex-1 min-h-[48px] px-5 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-xl"
                        >
                          {tr(lang, 'Wróć do pominiętego zadania', 'Jump to Unchecked Item')}
                        </button>
                      )}

                      {idx < slides.length - 1 && (
                        <button
                          type="button"
                          onClick={() => scrollToSlide(idx + 1)}
                          className="min-h-[48px] px-4 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span>{tr(lang, 'Dalej', 'Next')}</span>
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Desktop subtle up/down step controls */}
          {slides.length > 1 && (
            <div className="hidden lg:flex flex-col gap-1.5 fixed right-8 top-1/2 -translate-y-1/2 z-10">
              <button
                type="button"
                disabled={activeIdx === 0}
                onClick={() => scrollToSlide(activeIdx - 1)}
                aria-label={tr(lang, 'Poprzednia karta', 'Previous card')}
                className="h-11 w-11 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-600 dark:text-zinc-300 disabled:opacity-30 hover:border-blue-500 transition-colors"
              >
                <ChevronUp className="h-5 w-5" />
              </button>
              <button
                type="button"
                disabled={activeIdx >= slides.length - 1}
                onClick={() => scrollToSlide(activeIdx + 1)}
                aria-label={tr(lang, 'Następna karta', 'Next card')}
                className="h-11 w-11 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 flex items-center justify-center text-slate-600 dark:text-zinc-300 disabled:opacity-30 hover:border-blue-500 transition-colors"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
