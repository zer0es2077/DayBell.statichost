import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import {
  Backpack,
  Bell,
  BookMarked,
  BookOpenCheck,
  CalendarCheck2,
  CalendarDays,
  Loader2,
  Mail,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { AiCatchUpModal } from './components/AiCatchUpModal';
import { AlertCenterDrawer } from './components/AlertCenterDrawer';
import { BagPage } from './components/BagPage';
import { CalendarPage, type ScheduleSubView } from './components/CalendarPage';
import { ClassTimerOverlay } from './components/ClassTimerOverlay';
import { ExamNotesModal } from './components/ExamNotesModal';
import type { OwnerPinState } from './components/HomeImportPage';
import { ImportModal } from './components/ImportModal';
import { ImportReviewModal } from './components/ImportReviewModal';
import { LessonNoteDrawer } from './components/LessonNoteDrawer';
import { MessagesView } from './components/MessagesView';
import { MomentShortsPage } from './components/MomentShortsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { usePWAUpdate } from './hooks/usePWAInstall';
import { QuestCaptureModal, type QuestCaptureTab } from './components/QuestCaptureModal';
import { QuickActionSheet } from './components/QuickActionSheet';
import { QuickCaptureBar } from './components/QuickCaptureBar';
import { SettingsPage } from './components/SettingsPage';
import { SharePackModal } from './components/SharePackModal';
import { StealthArcadeOverlay } from './components/StealthArcadeOverlay';
import { StudyBooksTab } from './components/StudyBooksTab';
import { StudyHubPage, type StudySubTab } from './components/StudyHubPage';
import { StudyNotesDecoyOverlay } from './components/StudyNotesDecoyOverlay';
import { GoogleGIcon, type GoogleAccountSummary } from './components/GoogleDriveSyncPanel';
import type { WizardKind } from './components/StepAddWizard';
import { createExampleSchoolWeek } from './data/sampleSchedule';
import {
  DEFAULT_DISCORD_SYNC_SETTINGS,
  fetchDiscordServerStatus,
  mergeExternalMessages,
  syncDiscordChannels,
  type DiscordChannelSyncResult,
  type DiscordServerStatus,
} from './services/discordSync';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleLogout,
  googleSignIn,
  initGoogleAuth,
} from './services/googleAuth';
import {
  DriveAuthError,
  DriveScopeError,
  createSharedClassFileInDrive,
  loadPersonalSyncFromDrive,
  pullSharedClassFromDrive,
  pushSharedClassToDrive,
  savePersonalSyncToDrive,
  verifyDriveAccess,
} from './services/googleDriveSync';
import {
  DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS,
  GoogleSchoolAuthError,
  GoogleSchoolScopeError,
  mergeExternalHomework,
  mergeExternalTests,
  syncGoogleSchoolData,
  type GoogleClassroomCourse,
  type GoogleSchoolSyncSummary,
} from './services/googleSchoolSync';
import {
  DEFAULT_LIBRUS_SYNC_SETTINGS,
  computePayloadHash,
  decryptLibrusFeed,
  fetchEncryptedLibrusFeed,
  fetchLibrusServerStatus,
  getSavedSyncPassphrase,
  parseBookmarkletInput,
  triggerLiveServerLibrusSync,
  type LibrusServerStatus,
} from './services/librusAutoSync';
import type {
  AiCatchUpDigest,
  AppLanguage,
  AppNotification,
  AttendanceSubjectRecord,
  CustomFormula,
  CustomPackingItem,
  DailyHabit,
  DayOfWeek,
  DerivedSmartTask,
  DigestAnalysis,
  DiscordSyncSettings,
  ExamSharedNote,
  ExamSyllabusTopic,
  FlashcardDeck,
  FocusLaunchContext,
  FocusSessionLog,
  GoogleSchoolSyncSettings,
  GradeEntry,
  HomeworkItem,
  MajorExamProfile,
  MessageConvertDraft,
  MistakeLogEntry,
  ImportBatchResult,
  LessonSlot,
  LibrusSyncDiffSummary,
  LibrusSyncPayload,
  LibrusSyncSettings,
  LibrusWorkspaceData,
  OneOffTask,
  OptionalDecision,
  OralTrackerRecord,
  ParsedCommandIntent,
  PersonalSyncPayload,
  SchoolMessage,
  SchoolProject,
  SchoolTest,
  SharedClassLink,
  SharedClassPayload,
  SharedPackPayload,
  SmartRule,
  SpeedrunLaunchRequest,
  StealthArcadeSettings,
  StudyPlan,
  SubjectKit,
  SubjectNote,
  UserSettings,
  WeeklyReviewEntry,
} from './types';
import {
  computeLiveClassTimer,
  loadClassTimerPrefs,
  saveClassTimerPrefs,
  type ClassTimerOverlayPrefs,
} from './utils/classTimerEngine';
import { tr } from './utils/i18n';
import {
  formatSyncDiffSummary,
  reconcileMisclassifiedExams,
  smartMergeLibrusSync,
} from './utils/librusSmartMerge';
import {
  buildOwnAiMessagesDigestPrompt,
  getMessagesAfterLastRead,
} from './utils/messageLinker';
import {
  DEFAULT_PACKING_STEPS,
  DEFAULT_SUBJECT_KITS,
  addDaysYmd,
  buildDailyPackingPlan,
  classifyTestsByAdvanceNotice,
  getMondayYmd,
  getNextSchoolDayYmd,
  getPrevSchoolDayYmd,
  getTestLeadDays,
  getTodayYmd,
} from './utils/packingEngine';
import { buildMomentShortCards } from './utils/shortsBuilder';
import {
  buildScheduledNotifications,
  evaluateSmartRules,
  findNextSubjectDate,
} from './utils/smartEngine';
import { decodeSharedPackFromHash } from './utils/studyEngines';

type PageIndex = 0 | 1 | 2 | 3 | 4 | 5;

const DEFAULT_SETTINGS: UserSettings = {
  language: 'pl',
  theme: 'dark',
  feedViewMode: 'plan',
  showStudyBlocks: true,
  majorTestLeadDays: 5,
  quizLeadDays: 3,
  dailyStudyMinutes: 35,
  studyStartTime: '17:00',
  packReminderTime: '20:00',
  autoAdvanceOnCheck: true,
  showLessonsInFeed: true,
  packingSchedule: 'both',
  showUnpacking: true,
  packingSteps: DEFAULT_PACKING_STEPS,
  personalTimeBlocks: [],
  freeTimeMinutes: 30,
  librusSync: DEFAULT_LIBRUS_SYNC_SETTINGS,
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getInitialBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function createEmptyWorkspace(weekStart: string, lang: AppLanguage): LibrusWorkspaceData {
  return {
    studentName: tr(lang, 'Moje biurko szkolne', 'My School Desk'),
    schoolClass: tr(lang, 'Lokalny obszar roboczy', 'Local Workspace'),
    accountMode: 'local',
    lastUpdatedAt: new Date().toISOString(),
    weekStart,
    timetable: [],
    tests: [],
    messages: [],
    homework: [],
    commutePlaces: [
      {
        id: 'place-default-shop',
        name: tr(lang, 'Galeria / Sklep', 'Shopping Centre'),
        daysOfWeek: [1, 3, 4],
        when: 'after-school',
      },
    ],
    smartRules: [],
    oneOffTasks: [],
    exemptions: [],
  };
}

export default function App() {
  usePWAUpdate();
  const [todayYmd, setTodayYmd] = useState<string>(() => getTodayYmd());
  const defaultWeekStart = useMemo(() => getMondayYmd(todayYmd), [todayYmd]);

  // 0: Today, 1: Schedule, 2: Study, 3: Bag, 4: Books, 5: Settings
  const savedNav = useMemo(() => {
    const raw = readStorage<{
      activePage?: number;
      feedDate?: string;
      savedOnYmd?: string;
      scheduleSubView?: ScheduleSubView;
    } | null>('daybell_nav_state_v1', null);
    const today = getTodayYmd();

    // Respect PWA Home Screen shortcut query (?page=0..5) if launched from a shortcut
    let shortcutPage: PageIndex | null = null;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const rawPage = params.get('page');
      if (rawPage !== null && /^[0-5]$/.test(rawPage)) {
        shortcutPage = Number(rawPage) as PageIndex;
      }
      if (params.has('page') || params.has('_r')) {
        params.delete('page');
        params.delete('_r');
        const cleanQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', cleanUrl);
      }
    }

    const page: PageIndex =
      shortcutPage !== null
        ? shortcutPage
        : raw &&
            (raw.activePage === 0 ||
              raw.activePage === 1 ||
              raw.activePage === 2 ||
              raw.activePage === 3 ||
              raw.activePage === 4 ||
              raw.activePage === 5)
          ? raw.activePage
          : 0;
    const restoredFeedDate =
      raw?.feedDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.feedDate) &&
      raw.savedOnYmd === today
        ? raw.feedDate
        : today;
    const subView: ScheduleSubView =
      raw?.scheduleSubView === 'month' ||
      raw?.scheduleSubView === 'upcoming' ||
      raw?.scheduleSubView === 'projects' ||
      raw?.scheduleSubView === 'notices' ||
      raw?.scheduleSubView === 'directory'
        ? raw.scheduleSubView
        : 'week';
    return { page, restoredFeedDate, subView };
  }, []);

  const [activePage, setActivePage] = useState<PageIndex>(savedNav.page);
  const lastNonSettingsPageRef = useRef<PageIndex>(savedNav.page === 5 ? 0 : savedNav.page);
  useEffect(() => {
    if (activePage !== 5) {
      lastNonSettingsPageRef.current = activePage;
    }
  }, [activePage]);
  const handleToggleSettingsPage = useCallback(() => {
    setActivePage((prev) => (prev === 5 ? lastNonSettingsPageRef.current : 5));
  }, []);
  const [feedDate, setFeedDate] = useState<string>(savedNav.restoredFeedDate);
  const [scheduleSubView, setScheduleSubView] = useState<ScheduleSubView>(savedNav.subView);
  const [studySubTab, setStudySubTab] = useState<StudySubTab>('focus');
  const [booksInitialSubject, setBooksInitialSubject] = useState<string | null>(null);
  const [focusLaunchContext, setFocusLaunchContext] = useState<FocusLaunchContext | null>(null);
  const [speedrunLaunchRequest, setSpeedrunLaunchRequest] = useState<SpeedrunLaunchRequest | null>(null);
  const handleLaunchSpeedrun = useCallback((req: SpeedrunLaunchRequest) => {
    setSpeedrunLaunchRequest(req);
    setStudySubTab('flashcards');
    setActivePage(2);
  }, []);
  const handleOpenBooksForSubject = useCallback((subject?: string) => {
    setBooksInitialSubject(subject || null);
    setActivePage(4);
  }, []);
  const [sharePackPayload, setSharePackPayload] = useState<SharedPackPayload | null>(null);
  const [incomingSharePack, setIncomingSharePack] = useState<SharedPackPayload | null>(null);
  const [scheduleOpenLessonComposer, setScheduleOpenLessonComposer] = useState(false);
  const [scheduleNavSeq, setScheduleNavSeq] = useState(0);
  const [settingsOpenLibrusSync, setSettingsOpenLibrusSync] = useState(false);
  const [settingsNavSeq, setSettingsNavSeq] = useState(0);
  const [arcadeOpen, setArcadeOpen] = useState(false);
  const [studyDecoyOpen, setStudyDecoyOpen] = useState(false);
  const [activeLessonNoteSlot, setActiveLessonNoteSlot] = useState<LessonSlot | null>(null);
  const [pasteDropOpen, setPasteDropOpen] = useState(false);
  const [classTimerPrefs, setClassTimerPrefs] = useState<ClassTimerOverlayPrefs>(() =>
    loadClassTimerPrefs(),
  );
  const [classClockNow, setClassClockNow] = useState<Date>(() => new Date());
  const logoTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  // Persist current tab, selected date, and schedule subview so reopening returns to the exact spot
  useEffect(() => {
    const persistNav = () => {
      try {
        window.localStorage.setItem(
          'daybell_nav_state_v1',
          JSON.stringify({
            activePage,
            feedDate,
            savedOnYmd: todayYmd,
            scheduleSubView,
          }),
        );
      } catch {
        // ignore storage errors
      }
    };
    persistNav();
    const onHide = () => persistNav();
    const onVis = () => {
      if (document.visibilityState === 'hidden') persistNav();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [activePage, feedDate, todayYmd, scheduleSubView]);

  // Keep todayYmd live if the student leaves DayBell open overnight
  useEffect(() => {
    const syncToday = () => {
      const current = getTodayYmd();
      setTodayYmd((prev) => {
        if (prev !== current) {
          setFeedDate((fd) => (fd === prev ? current : fd));
          return current;
        }
        return prev;
      });
    };
    const interval = setInterval(syncToday, 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Slide-over drawers / dedicated overlays
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [messagesSheetOpen, setMessagesSheetOpen] = useState(false);
  const [quickActionSheetOpen, setQuickActionSheetOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [quickAddSheetOpen, setQuickAddSheetOpen] = useState(false);
  const [quickAddInitialKind, setQuickAddInitialKind] = useState<WizardKind | null>(null);
  const [quickAddDraft, setQuickAddDraft] = useState<MessageConvertDraft | null>(null);
  const [activeNotesTestId, setActiveNotesTestId] = useState<string | null>(null);
  const [lastAiCatchUpDigest, setLastAiCatchUpDigest] = useState<AiCatchUpDigest | null>(() =>
    readStorage<AiCatchUpDigest | null>('daybell_ai_catchup_v1', null),
  );
  const [aiCatchUpModal, setAiCatchUpModal] = useState<{
    open: boolean;
    mode: 'paste' | 'summary';
    targetMessageIds: string[];
  }>({ open: false, mode: 'paste', targetMessageIds: [] });
  const [questCaptureModal, setQuestCaptureModal] = useState<{
    open: boolean;
    tab: QuestCaptureTab;
  }>({ open: false, tab: 'chat-drop' });

  const [settings, setSettings] = useState<UserSettings>(() => {
    const saved = readStorage<Partial<UserSettings>>('librus_pack_settings_v1', {});
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      language: saved.language === 'en' ? 'en' : 'pl',
      theme: saved.theme === 'light' ? 'light' : 'dark',
      feedViewMode: saved.feedViewMode === 'focus' ? 'focus' : 'plan',
      showStudyBlocks: saved.showStudyBlocks ?? true,
      showLessonsInFeed: saved.showLessonsInFeed ?? true,
      packingSchedule: saved.packingSchedule ?? DEFAULT_SETTINGS.packingSchedule,
      showUnpacking: saved.showUnpacking ?? true,
      packingSteps:
        Array.isArray(saved.packingSteps) && saved.packingSteps.length > 0
          ? saved.packingSteps
          : DEFAULT_PACKING_STEPS,
      dailyEssentials: Array.isArray(saved.dailyEssentials)
        ? saved.dailyEssentials
        : undefined,
      personalTimeBlocks: Array.isArray(saved.personalTimeBlocks)
        ? saved.personalTimeBlocks
        : [],
      freeTimeMinutes:
        typeof saved.freeTimeMinutes === 'number' && !Number.isNaN(saved.freeTimeMinutes)
          ? Math.max(0, Math.min(240, Math.round(saved.freeTimeMinutes)))
          : 30,
      librusSync: {
        ...DEFAULT_LIBRUS_SYNC_SETTINGS,
        ...(saved.librusSync ?? {}),
        scope: {
          ...DEFAULT_LIBRUS_SYNC_SETTINGS.scope,
          ...(saved.librusSync?.scope ?? {}),
        },
      },
      discordSync: {
        ...DEFAULT_DISCORD_SYNC_SETTINGS,
        ...(saved.discordSync ?? {}),
        channels: Array.isArray(saved.discordSync?.channels) ? saved.discordSync.channels : [],
      },
      googleSchoolSync: {
        ...DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS,
        ...(saved.googleSchoolSync ?? {}),
        selectedCourseIds: Array.isArray(saved.googleSchoolSync?.selectedCourseIds)
          ? saved.googleSchoolSync.selectedCourseIds
          : [],
      },
    };
  });
  const lang: AppLanguage = settings.language || 'pl';
  const theme = settings.theme === 'light' ? 'light' : 'dark';

  const [subjectKits, setSubjectKits] = useState<SubjectKit[]>(() =>
    readStorage<SubjectKit[]>('librus_pack_kits', DEFAULT_SUBJECT_KITS),
  );
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>(() =>
    readStorage<Record<string, boolean>>('librus_pack_checked', {}),
  );
  const [completedSmartIds, setCompletedSmartIds] = useState<Record<string, boolean>>(() =>
    readStorage<Record<string, boolean>>('librus_pack_smart_done', {}),
  );
  const [completedStudyIds, setCompletedStudyIds] = useState<Record<string, boolean>>(() =>
    readStorage<Record<string, boolean>>('librus_pack_study_done', {}),
  );
  const [customItems] = useState<CustomPackingItem[]>(() =>
    readStorage<CustomPackingItem[]>('librus_pack_custom_items', []),
  );
  const [workspace, setWorkspace] = useState<LibrusWorkspaceData | null>(() => {
    const loaded = readStorage<LibrusWorkspaceData | null>('librus_pack_workspace_v2', null);
    if (!loaded || loaded.accountMode === 'sample') return loaded;
    const reconciled = reconcileMisclassifiedExams(loaded.tests ?? [], loaded.homework ?? []);
    if (reconciled.promotedCount === 0 && reconciled.dedupedHomeworkCount === 0) return loaded;
    return {
      ...loaded,
      tests: reconciled.tests,
      homework: reconciled.homework,
    };
  });

  const liveClassTimer = useMemo(
    () =>
      computeLiveClassTimer({
        now: classClockNow,
        todayYmd,
        timetable: workspace?.timetable ?? [],
        exemptions: workspace?.exemptions ?? [],
        manualTimer: classTimerPrefs.manualTimer,
      }),
    [
      classClockNow,
      todayYmd,
      workspace?.timetable,
      workspace?.exemptions,
      classTimerPrefs.manualTimer,
    ],
  );

  // Tick every 1s during active class / break / manual timer, otherwise low-power check
  useEffect(() => {
    const intervalMs =
      liveClassTimer.mode !== 'idle'
        ? 1000
        : liveClassTimer.hasScheduledLessonsToday
          ? 15000
          : 60000;
    const tick = () => setClassClockNow(new Date());
    const id = window.setInterval(tick, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [liveClassTimer.mode, liveClassTimer.hasScheduledLessonsToday]);

  // Clear expired manual timer cleanly
  useEffect(() => {
    if (
      classTimerPrefs.manualTimer &&
      classTimerPrefs.manualTimer.endsAtMs <= classClockNow.getTime()
    ) {
      setClassTimerPrefs((prev) => {
        const next = { ...prev, manualTimer: null };
        saveClassTimerPrefs(next);
        return next;
      });
    }
  }, [classTimerPrefs.manualTimer, classClockNow]);

  const handleUpdateClassTimerPrefs = useCallback(
    (patch: Partial<ClassTimerOverlayPrefs>) => {
      setClassTimerPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveClassTimerPrefs(next);
        return next;
      });
    },
    [],
  );

  const handleStartManualClassTimer = useCallback(
    (minutes: number, label?: string) => {
      const safeMin = Math.max(1, Math.min(180, Math.round(minutes)));
      const nowMs = Date.now();
      const durationSec = safeMin * 60;
      setClassClockNow(new Date(nowMs));
      setClassTimerPrefs((prev) => {
        const next: ClassTimerOverlayPrefs = {
          ...prev,
          collapsed: false,
          dismissedSlotKey: null,
          manualTimer: {
            label: (label || '').trim() || tr(lang, 'Lekcja', 'Class'),
            durationSec,
            startedAtMs: nowMs,
            endsAtMs: nowMs + durationSec * 1000,
          },
        };
        saveClassTimerPrefs(next);
        return next;
      });
    },
    [lang],
  );

  const handleExtendManualClassTimer = useCallback((extraMinutes: number) => {
    const extraSec = Math.max(1, Math.round(extraMinutes)) * 60;
    setClassTimerPrefs((prev) => {
      if (!prev.manualTimer) return prev;
      const next: ClassTimerOverlayPrefs = {
        ...prev,
        manualTimer: {
          ...prev.manualTimer,
          durationSec: prev.manualTimer.durationSec + extraSec,
          endsAtMs: prev.manualTimer.endsAtMs + extraSec * 1000,
        },
      };
      saveClassTimerPrefs(next);
      return next;
    });
  }, []);

  const handleStopManualClassTimer = useCallback(() => {
    setClassTimerPrefs((prev) => {
      const next: ClassTimerOverlayPrefs = {
        ...prev,
        manualTimer: null,
      };
      saveClassTimerPrefs(next);
      return next;
    });
  }, []);

  const handleShowClassTimerOverlay = useCallback(() => {
    setClassTimerPrefs((prev) => {
      const next: ClassTimerOverlayPrefs = {
        ...prev,
        collapsed: false,
        dismissedSlotKey: null,
      };
      saveClassTimerPrefs(next);
      return next;
    });
  }, []);

  const [digest, setDigest] = useState<DigestAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [studyPlans, setStudyPlans] = useState<Record<string, StudyPlan>>(() =>
    readStorage<Record<string, StudyPlan>>('librus_pack_study_plans_v1', {}),
  );
  const [generatingStudyTestId, setGeneratingStudyTestId] = useState<string | null>(null);

  // Owner AI PIN state — token is kept strictly in React memory (never persisted to storage)
  const [ownerPin, setOwnerPin] = useState<OwnerPinState>({
    available: false,
    configured: false,
    source: 'unclaimed',
    token: null,
  });

  // Google Drive Auth & Shared Class state (access token is STRICTLY in-memory only)
  const [googleUser, setGoogleUser] = useState<GoogleAccountSummary | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(() =>
    getGoogleAccessToken(),
  );
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [classLink, setClassLink] = useState<SharedClassLink | null>(() =>
    readStorage<SharedClassLink | null>('daybell_class_link_v1', null),
  );
  const [personalLastSyncedAt, setPersonalLastSyncedAt] = useState<string | null>(() =>
    readStorage<string | null>('daybell_personal_synced_at_v1', null),
  );
  const [pendingClassInvite, setPendingClassInvite] = useState<{
    fileId: string;
    className: string | null;
  } | null>(null);
  const [joiningInvite, setJoiningInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Notification states
  const [browserPermission, setBrowserPermission] = useState<
    NotificationPermission | 'unsupported'
  >(getInitialBrowserNotificationPermission);
  const [firedNotifIds, setFiredNotifIds] = useState<Record<string, boolean>>({});
  const [readNotifIds, setReadNotifIds] = useState<Record<string, boolean>>({});
  const [dismissedNotifIds, setDismissedNotifIds] = useState<Record<string, boolean>>({});
  const [toastAlert, setToastAlert] = useState<{ title: string; body: string } | null>(null);

  // Automated Librus Synergia Sync state
  const [librusServerStatus, setLibrusServerStatus] = useState<LibrusServerStatus>({
    available: false,
    envConfigured: false,
    feedExists: false,
  });
  const [librusSyncing, setLibrusSyncing] = useState(false);
  const [librusSyncError, setLibrusSyncError] = useState<string | null>(null);
  const [librusLastDiff, setLibrusLastDiff] = useState<LibrusSyncDiffSummary | null>(null);
  const [recentSyncDiff, setRecentSyncDiff] = useState<LibrusSyncDiffSummary | null>(null);
  const [pendingLibrusReview, setPendingLibrusReview] = useState<{
    payload: LibrusSyncPayload;
    batch: ImportBatchResult;
    sourceLabel: string;
    payloadHash: string;
  } | null>(null);
  const [discordServerStatus, setDiscordServerStatus] = useState<DiscordServerStatus>({
    available: false,
    configured: false,
    hasAllowlist: false,
    allowedChannelCount: 0,
  });
  const [discordSyncing, setDiscordSyncing] = useState(false);
  const [discordSyncError, setDiscordSyncError] = useState<string | null>(null);
  const [discordLastResults, setDiscordLastResults] = useState<DiscordChannelSyncResult[] | null>(
    null,
  );
  const [classroomCourses, setClassroomCourses] = useState<GoogleClassroomCourse[]>([]);
  const [googleSchoolSyncing, setGoogleSchoolSyncing] = useState(false);
  const [googleSchoolError, setGoogleSchoolError] = useState<string | null>(null);
  const [googleSchoolLastSummary, setGoogleSchoolLastSummary] =
    useState<GoogleSchoolSyncSummary | null>(null);
  const lastAutoSyncCheckRef = useRef<number>(0);
  const workspaceRef = useRef<LibrusWorkspaceData | null>(workspace);
  workspaceRef.current = workspace;

  // Horizontal touch swipe tracking (strictly separated from vertical Shorts scrolling)
  const touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);
  // Forces Google's consent screen on next sign-in if the user previously skipped Drive scopes
  const needsDriveReconsentRef = useRef(false);

  const openQuickAdd = useCallback((initialKind?: WizardKind) => {
    setQuickActionSheetOpen(false);
    setQuickAddDraft(null);
    setQuickAddInitialKind(initialKind ?? null);
    setQuickAddSheetOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddSheetOpen(false);
    setQuickAddInitialKind(null);
    setQuickAddDraft(null);
  }, []);

  const openQuestCapture = useCallback((tab: QuestCaptureTab = 'chat-drop') => {
    setQuickActionSheetOpen(false);
    setMessagesSheetOpen(false);
    setQuestCaptureModal({ open: true, tab });
  }, []);

  const handleConvertMessageToDraft = useCallback((draft: MessageConvertDraft) => {
    setMessagesSheetOpen(false);
    setQuickActionSheetOpen(false);
    setQuestCaptureModal((prev) => ({ ...prev, open: false }));
    setQuickAddInitialKind(null);
    setQuickAddDraft(draft);
    setQuickAddSheetOpen(true);
  }, []);

  const openSyncPanel = useCallback(() => {
    setActivePage(5);
  }, []);

  const openLibrusAutoSyncSettings = useCallback(() => {
    setSettingsOpenLibrusSync(true);
    setSettingsNavSeq((n) => n + 1);
    setActivePage(5);
  }, []);

  const openLessonComposerInSchedule = useCallback(() => {
    setScheduleSubView('week');
    setScheduleOpenLessonComposer(true);
    setScheduleNavSeq((n) => n + 1);
    setActivePage(1);
  }, []);

  const openRoutineInSchedule = useCallback(() => {
    setScheduleSubView('week');
    setScheduleOpenLessonComposer(false);
    setScheduleNavSeq((n) => n + 1);
    setActivePage(1);
  }, []);

  // Listen for serverless #share=... QR / Link Study Packs
  useEffect(() => {
    const checkHash = async () => {
      if (!window.location.hash.includes('#share=')) return;
      const decoded = await decodeSharedPackFromHash(window.location.hash);
      if (decoded) {
        setIncomingSharePack(decoded);
      }
    };
    void checkHash();
    const onHashChange = () => {
      void checkHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Detect ?class=<driveFileId>&name=<className> share invite link on initial load
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawClassId = params.get('class')?.trim() ?? '';
      if (/^[a-zA-Z0-9_-]{10,128}$/.test(rawClassId)) {
        const rawName = params.get('name')?.trim().slice(0, 40) || null;
        setPendingClassInvite({ fileId: rawClassId, className: rawName });
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  // Synchronize Tailwind dark class & browser theme-color meta tag
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#09090B' : '#F8FAFC');
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Load Owner AI PIN lock status from server on mount (stays available: false on static hosts)
  useEffect(() => {
    let active = true;
    fetch('/api/owner/status')
      .then((res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) return null;
        return res.json();
      })
      .then((data: { configured?: unknown; source?: 'env' | 'claimed' | 'unclaimed' } | null) => {
        if (!active || !data || typeof data.configured !== 'boolean') return;
        setOwnerPin((prev) => ({
          ...prev,
          available: true,
          configured: data.configured as boolean,
          source: data.source ?? 'unclaimed',
        }));
      })
      .catch(() => {
        // Static host (Cloudflare Pages / Vercel / Netlify) — backend-only Owner AI stays hidden
      });
    return () => {
      active = false;
    };
  }, []);

  // Check if backend live Librus & Discord sync routes are available on this host
  useEffect(() => {
    let active = true;
    void fetchLibrusServerStatus().then((status) => {
      if (active) setLibrusServerStatus(status);
    });
    void fetchDiscordServerStatus().then((status) => {
      if (active) setDiscordServerStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  // Initialize Firebase Google Auth listener (token remains strictly in memory)
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, token) => {
        setGoogleUser({ displayName: user.displayName, email: user.email });
        setGoogleAccessToken(token);
      },
      (user) => {
        setGoogleUser(user ? { displayName: user.displayName, email: user.email } : null);
        setGoogleAccessToken(null);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('librus_pack_settings_v1', JSON.stringify(settings));
      window.localStorage.setItem('librus_pack_kits', JSON.stringify(subjectKits));
      window.localStorage.setItem('librus_pack_checked', JSON.stringify(checkedIds));
      window.localStorage.setItem('librus_pack_smart_done', JSON.stringify(completedSmartIds));
      window.localStorage.setItem('librus_pack_study_done', JSON.stringify(completedStudyIds));
      window.localStorage.setItem('librus_pack_study_plans_v1', JSON.stringify(studyPlans));
      if (workspace) {
        window.localStorage.setItem('librus_pack_workspace_v2', JSON.stringify(workspace));
      } else {
        window.localStorage.removeItem('librus_pack_workspace_v2');
      }
      if (classLink) {
        window.localStorage.setItem('daybell_class_link_v1', JSON.stringify(classLink));
      } else {
        window.localStorage.removeItem('daybell_class_link_v1');
      }
      if (personalLastSyncedAt) {
        window.localStorage.setItem(
          'daybell_personal_synced_at_v1',
          JSON.stringify(personalLastSyncedAt),
        );
      } else {
        window.localStorage.removeItem('daybell_personal_synced_at_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, [
    settings,
    subjectKits,
    checkedIds,
    completedSmartIds,
    completedStudyIds,
    studyPlans,
    workspace,
    classLink,
    personalLastSyncedAt,
  ]);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const showToast = useCallback((title: string, body: string) => {
    setToastAlert({ title, body });
  }, []);

  useEffect(() => {
    if (!toastAlert) return;
    const t = setTimeout(() => setToastAlert(null), 6500);
    return () => clearTimeout(t);
  }, [toastAlert]);

  const fireBrowserOrInAppAlert = useCallback(
    (title: string, body: string) => {
      showToast(title, body);
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body });
        } catch {
          // Embedded iframe fallback already covered by in-app toast
        }
      }
    },
    [showToast],
  );

  const handleRequestBrowserPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserPermission(result);
      if (result === 'granted') {
        fireBrowserOrInAppAlert(
          tr(lang, 'Powiadomienia włączone', 'Browser alerts enabled'),
          tr(
            lang,
            'DayBell przypomni Ci o zaplanowanych regułach, sprawach po lekcjach i pilnych terminach.',
            'DayBell will notify you about your active rules, after-school tasks, and urgent deadlines.',
          ),
        );
      }
    } catch {
      setBrowserPermission('denied');
    }
  };

  const handleSetupOwnerPin = useCallback(
    async (pin: string): Promise<string | null> => {
      try {
        const res = await fetch('/api/owner/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin }),
        });
        const data = (await res.json()) as {
          token?: string;
          source?: 'env' | 'claimed' | 'unclaimed';
          error?: string;
        };
        if (!res.ok || !data.token) {
          return data.error || tr(lang, 'Nie udało się ustawić PIN-u.', 'Could not set Owner PIN.');
        }
        setOwnerPin({
          available: true,
          configured: true,
          source: data.source ?? 'claimed',
          token: data.token,
        });
        showToast(
          tr(lang, 'PIN właściciela ustawiony i odblokowany', 'Owner AI PIN set & unlocked'),
          tr(
            lang,
            'Wbudowane AI działa tylko w tej karcie przeglądarki. Znajomi nie zużyją Twojego limitu.',
            'Built-in AI is unlocked for this browser tab only. Friends cannot use your quota.',
          ),
        );
        return null;
      } catch {
        return tr(
          lang,
          'Błąd sieci podczas ustawiania PIN-u.',
          'Network error while setting Owner PIN.',
        );
      }
    },
    [showToast, lang],
  );

  const handleUnlockOwnerPin = useCallback(
    async (pin: string): Promise<string | null> => {
      try {
        const res = await fetch('/api/owner/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin }),
        });
        const data = (await res.json()) as {
          token?: string;
          source?: 'env' | 'claimed' | 'unclaimed';
          error?: string;
        };
        if (!res.ok || !data.token) {
          return data.error || tr(lang, 'Nieprawidłowy PIN właściciela.', 'Incorrect Owner PIN.');
        }
        setOwnerPin({
          available: true,
          configured: true,
          source: data.source ?? 'env',
          token: data.token,
        });
        showToast(
          tr(lang, 'AI właściciela odblokowane', 'Owner AI unlocked'),
          tr(
            lang,
            'Wbudowane funkcje AI są aktywne tylko dla tej sesji.',
            'Built-in AI features are active for this session.',
          ),
        );
        return null;
      } catch {
        return tr(
          lang,
          'Błąd sieci podczas sprawdzania PIN-u.',
          'Network error while verifying Owner PIN.',
        );
      }
    },
    [showToast, lang],
  );

  const handleLockOwnerPin = useCallback(() => {
    const tokenToRevoke = ownerPin.token;
    setOwnerPin((prev) => ({ ...prev, token: null }));
    if (tokenToRevoke) {
      void fetch('/api/owner/lock', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
    showToast(
      tr(lang, 'AI właściciela zablokowane', 'Owner AI locked'),
      tr(lang, 'Wbudowane AI na serwerze jest zablokowane.', 'Built-in server AI is now locked.'),
    );
  }, [ownerPin.token, showToast, lang]);

  const runAnalysisForWorkspace = useCallback(
    async (targetWorkspace: LibrusWorkspaceData) => {
      if (targetWorkspace.messages.length === 0) return;
      if (!ownerPin.token) {
        setAiError(
          tr(
            lang,
            'Wbudowane AI jest zablokowane. Odblokuj PIN-em właściciela, aby streścić wiadomości.',
            'Built-in AI is locked. Unlock with your Owner PIN to summarize messages.',
          ),
        );
        return;
      }
      setAnalyzing(true);
      setAiError(null);
      try {
        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerPin.token}`,
          },
          body: JSON.stringify({
            messages: targetWorkspace.messages,
            timetable: targetWorkspace.timetable,
            existingTests: targetWorkspace.tests,
            today: todayYmd,
          }),
        });
        const payload = (await res.json()) as { analysis?: DigestAnalysis; error?: string };
        if (res.status === 403) {
          setOwnerPin((prev) => ({ ...prev, token: null }));
        }
        if (!res.ok || !payload.analysis) {
          throw new Error(
            payload.error ||
              tr(lang, 'Nie udało się streścić wiadomości.', 'Could not summarize messages.'),
          );
        }
        setDigest(payload.analysis);
      } catch (err) {
        setAiError(
          err instanceof Error
            ? err.message
            : tr(lang, 'Błąd podsumowania AI.', 'AI summarization failed.'),
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [todayYmd, ownerPin.token, lang],
  );

  const mergedTests = useMemo(() => {
    const base = workspace?.tests ?? [];
    const fromAi = digest?.extractedTests ?? [];
    const combined = [...base];
    for (const candidate of fromAi) {
      const duplicate = combined.some(
        (existing) =>
          existing.date === candidate.date &&
          existing.subject.toLowerCase() === candidate.subject.toLowerCase(),
      );
      if (!duplicate) combined.push(candidate);
    }
    return combined;
  }, [workspace?.tests, digest?.extractedTests]);

  const activeNotesTest = useMemo(
    () => (activeNotesTestId ? mergedTests.find((t) => t.id === activeNotesTestId) ?? null : null),
    [activeNotesTestId, mergedTests],
  );

  const classifiedTests = useMemo(
    () =>
      classifyTestsByAdvanceNotice(
        mergedTests,
        todayYmd,
        settings.majorTestLeadDays,
        settings.quizLeadDays,
      ),
    [mergedTests, todayYmd, settings.majorTestLeadDays, settings.quizLeadDays],
  );

  const derivedTasks = useMemo(() => {
    if (!workspace) return [];
    return evaluateSmartRules({
      rules: workspace.smartRules,
      homework: workspace.homework,
      timetable: workspace.timetable,
      commutePlaces: workspace.commutePlaces,
      exemptions: workspace.exemptions,
      todayYmd,
      completedIds: completedSmartIds,
      lang,
    });
  }, [workspace, todayYmd, completedSmartIds, lang]);

  const notifications = useMemo(() => {
    if (!workspace) return [];
    return buildScheduledNotifications({
      derivedTasks,
      oneOffTasks: workspace.oneOffTasks,
      classifiedTests,
      todayYmd,
      leadDays: settings.majorTestLeadDays,
      firedIds: firedNotifIds,
      readIds: readNotifIds,
      dismissedIds: dismissedNotifIds,
      lang,
    });
  }, [
    workspace,
    derivedTasks,
    classifiedTests,
    todayYmd,
    settings.majorTestLeadDays,
    firedNotifIds,
    readNotifIds,
    dismissedNotifIds,
    lang,
  ]);

  useEffect(() => {
    if (notifications.length === 0) return;

    const checkDueAlerts = () => {
      const now = new Date();
      const nowYmd = getTodayYmd();
      const nowHhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      for (const notif of notifications) {
        if (notif.fired || notif.dismissed) continue;
        if (notif.targetDate === nowYmd && notif.triggerTime === nowHhmm) {
          setFiredNotifIds((prev) => ({ ...prev, [notif.id]: true }));
          fireBrowserOrInAppAlert(notif.title, notif.body);
        }
      }
    };

    checkDueAlerts();
    const timer = setInterval(checkDueAlerts, 30 * 1000);
    return () => clearInterval(timer);
  }, [notifications, fireBrowserOrInAppAlert]);

  const todayShortCards = useMemo(() => {
    if (!workspace) return [];
    const prevDay = getPrevSchoolDayYmd(todayYmd);
    const nextDay = getNextSchoolDayYmd(todayYmd);
    const prevPack = buildDailyPackingPlan({
      date: prevDay,
      timetable: workspace.timetable,
      subjectKits,
      extractedItems: digest?.extractedPackingItems ?? [],
      customItems,
      tests: mergedTests,
      homework: workspace.homework,
      exemptions: workspace.exemptions,
      smartRules: workspace.smartRules,
      packingSteps: settings.packingSteps,
      dailyEssentials: settings.dailyEssentials,
      lang,
    });
    const todayPack = buildDailyPackingPlan({
      date: todayYmd,
      timetable: workspace.timetable,
      subjectKits,
      extractedItems: digest?.extractedPackingItems ?? [],
      customItems,
      tests: mergedTests,
      homework: workspace.homework,
      exemptions: workspace.exemptions,
      smartRules: workspace.smartRules,
      packingSteps: settings.packingSteps,
      dailyEssentials: settings.dailyEssentials,
      lang,
    });
    const nextPack = buildDailyPackingPlan({
      date: nextDay,
      timetable: workspace.timetable,
      subjectKits,
      extractedItems: digest?.extractedPackingItems ?? [],
      customItems,
      tests: mergedTests,
      homework: workspace.homework,
      exemptions: workspace.exemptions,
      smartRules: workspace.smartRules,
      packingSteps: settings.packingSteps,
      dailyEssentials: settings.dailyEssentials,
      lang,
    });
    return buildMomentShortCards({
      date: todayYmd,
      todayYmd,
      nextSchoolDayYmd: nextDay,
      timetable: workspace.timetable,
      exemptions: workspace.exemptions,
      prevPackingPlan: prevPack,
      packingPlan: todayPack,
      nextPackingPlan: nextPack,
      derivedTasks,
      oneOffTasks: workspace.oneOffTasks,
      homework: workspace.homework,
      classifiedTests,
      commutePlaces: workspace.commutePlaces,
      checkedPackIds: checkedIds,
      completedStudyIds,
      studyPlans,
      settings,
    });
  }, [
    workspace,
    todayYmd,
    subjectKits,
    digest?.extractedPackingItems,
    customItems,
    mergedTests,
    derivedTasks,
    classifiedTests,
    checkedIds,
    completedStudyIds,
    studyPlans,
    settings,
    lang,
  ]);

  const pendingTodayCount = useMemo(
    () => todayShortCards.filter((c) => !c.completed).length,
    [todayShortCards],
  );
  const unreadAlertsCount = notifications.filter((n) => !n.read).length;
  const unreadMessagesCount = useMemo(
    () => (workspace?.messages ?? []).filter((m) => !m.dismissed && m.unread !== false).length,
    [workspace?.messages],
  );

  const updateWorkspace = (updater: (prev: LibrusWorkspaceData) => LibrusWorkspaceData) => {
    setWorkspace((prev) => {
      const base = prev ?? createEmptyWorkspace(defaultWeekStart, lang);
      return {
        ...updater(base),
        lastUpdatedAt: new Date().toISOString(),
      };
    });
  };

  useEffect(() => {
    try {
      if (lastAiCatchUpDigest) {
        window.localStorage.setItem('daybell_ai_catchup_v1', JSON.stringify(lastAiCatchUpDigest));
      } else {
        window.localStorage.removeItem('daybell_ai_catchup_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, [lastAiCatchUpDigest]);

  const handleToggleMessageRead = useCallback((messageId: string, unread: boolean) => {
    updateWorkspace((prev) => ({
      ...prev,
      messages: prev.messages.map((m) => (m.id === messageId ? { ...m, unread } : m)),
    }));
  }, []);

  const handleToggleMessageDismissed = useCallback((messageId: string, dismissed: boolean) => {
    updateWorkspace((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === messageId ? { ...m, dismissed, unread: dismissed ? false : m.unread } : m,
      ),
    }));
  }, []);

  const handleMarkAllMessagesRead = useCallback(() => {
    updateWorkspace((prev) => ({
      ...prev,
      messages: prev.messages.map((m) => (m.dismissed ? m : { ...m, unread: false })),
    }));
  }, []);

  const handleAddManualMessage = useCallback((msg: Omit<SchoolMessage, 'id' | 'source'>) => {
    const created: SchoolMessage = {
      ...msg,
      id: `man-msg-${Date.now()}`,
      source: 'manual',
    };
    updateWorkspace((prev) => ({ ...prev, messages: [created, ...prev.messages] }));
  }, []);

  const handleOpenAiCatchUpPaste = useCallback((targetMessageIds: string[]) => {
    setAiCatchUpModal({ open: true, mode: 'paste', targetMessageIds });
  }, []);

  const handleOpenLastAiSummary = useCallback(() => {
    if (!lastAiCatchUpDigest) return;
    setAiCatchUpModal({ open: true, mode: 'summary', targetMessageIds: [] });
  }, [lastAiCatchUpDigest]);

  const handleCopyAiCatchUpPromptAgain = useCallback(() => {
    const msgs = workspace?.messages ?? [];
    const target = getMessagesAfterLastRead(msgs);
    const chosen = target.length > 0 ? target : msgs.filter((m) => !m.dismissed).slice(0, 5);
    if (chosen.length === 0) return;
    const subjects = Array.from(
      new Set((workspace?.timetable ?? []).map((l) => l.subject.trim()).filter(Boolean)),
    );
    const prompt = buildOwnAiMessagesDigestPrompt({
      messages: chosen,
      timetableSubjects: subjects,
      todayYmd,
      lang,
    });
    void navigator.clipboard?.writeText(prompt);
  }, [workspace?.messages, workspace?.timetable, todayYmd, lang]);

  const handleCommitAiCatchUpDigest = useCallback(
    (payload: {
      digest: AiCatchUpDigest;
      selectedTestIndices: number[];
      selectedHomeworkIndices: number[];
      selectedTaskIndices: number[];
      selectedExemptionIndices: number[];
      skippedTestIndices?: number[];
      skippedHomeworkIndices?: number[];
      skippedTaskIndices?: number[];
      markProcessedRead: boolean;
    }) => {
      const {
        digest: incomingDigest,
        selectedTestIndices,
        selectedHomeworkIndices,
        selectedTaskIndices,
        selectedExemptionIndices,
        skippedTestIndices = [],
        skippedHomeworkIndices = [],
        skippedTaskIndices = [],
        markProcessedRead,
      } = payload;

      setLastAiCatchUpDigest(incomingDigest);

      let addedTests = 0;
      let addedHomework = 0;
      let addedTasks = 0;
      let addedExemptions = 0;

      const normKey = (s: string | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const nowStamp = Date.now();

      updateWorkspace((prev) => {
        const nextTests = [...prev.tests];
        const existingTestKeys = new Set(
          nextTests.map((t) => `${t.date}|${normKey(t.subject)}|${normKey(t.title).slice(0, 50)}`),
        );
        const testEntries = [
          ...selectedTestIndices.map((idx) => ({ idx, skipped: false })),
          ...skippedTestIndices.map((idx) => ({ idx, skipped: true })),
        ];
        testEntries.forEach(({ idx, skipped }, offset) => {
          const draft = incomingDigest.tests[idx];
          if (!draft) return;
          const key = `${draft.date}|${normKey(draft.subject)}|${normKey(draft.title).slice(0, 50)}`;
          if (existingTestKeys.has(key)) return;
          existingTestKeys.add(key);
          if (!skipped) addedTests += 1;
          nextTests.push({
            id: `ai-digest-test-${nowStamp}-${offset}`,
            date: draft.date,
            subject: draft.subject,
            category: draft.category || 'Sprawdzian',
            title: draft.title,
            description: draft.description || draft.title,
            teacher: '',
            source: 'ai-message',
            isOptional: Boolean(draft.isOptional),
            optionalDecision: draft.isOptional ? (skipped ? 'skipped' : 'accepted') : undefined,
          });
        });

        const nextHomework = [...prev.homework];
        const existingHwKeys = new Set(
          nextHomework.map((h) => `${h.dueDate}|${normKey(h.subject)}|${normKey(h.title).slice(0, 50)}`),
        );
        const hwEntries = [
          ...selectedHomeworkIndices.map((idx) => ({ idx, skipped: false })),
          ...skippedHomeworkIndices.map((idx) => ({ idx, skipped: true })),
        ];
        hwEntries.forEach(({ idx, skipped }, offset) => {
          const draft = incomingDigest.homework[idx];
          if (!draft) return;
          const key = `${draft.dueDate}|${normKey(draft.subject)}|${normKey(draft.title).slice(0, 50)}`;
          if (existingHwKeys.has(key)) return;
          existingHwKeys.add(key);
          if (!skipped) addedHomework += 1;
          nextHomework.unshift({
            id: `ai-digest-hw-${nowStamp}-${offset}`,
            subject: draft.subject,
            dueDate: draft.dueDate,
            title: draft.title,
            notes: draft.notes,
            neededSupplies: draft.neededSupplies ?? [],
            completed: false,
            source: 'ai-command',
            isOptional: Boolean(draft.isOptional),
            optionalDecision: draft.isOptional ? (skipped ? 'skipped' : 'accepted') : undefined,
          });
        });

        const nextTasks = [...prev.oneOffTasks];
        const existingTaskKeys = new Set(
          nextTasks.map((t) => `${t.deadlineDate}|${normKey(t.title).slice(0, 50)}`),
        );
        const taskEntries = [
          ...selectedTaskIndices.map((idx) => ({ idx, skipped: false })),
          ...skippedTaskIndices.map((idx) => ({ idx, skipped: true })),
        ];
        taskEntries.forEach(({ idx, skipped }, offset) => {
          const draft = incomingDigest.tasks[idx];
          if (!draft) return;
          const key = `${draft.deadlineDate}|${normKey(draft.title).slice(0, 50)}`;
          if (existingTaskKeys.has(key)) return;
          existingTaskKeys.add(key);
          if (!skipped) addedTasks += 1;
          nextTasks.unshift({
            id: `ai-digest-task-${nowStamp}-${offset}`,
            title: draft.title,
            notes: draft.notes,
            priority: draft.priority,
            location: draft.location,
            beforeSubject: draft.beforeSubject,
            deadlineDate: draft.deadlineDate,
            targetDate: draft.targetDate,
            completed: false,
            naturalSource: 'Own-AI Catch-Up',
            isOptional: Boolean(draft.isOptional),
            optionalDecision: draft.isOptional ? (skipped ? 'skipped' : 'accepted') : undefined,
          });
        });

        const nextExemptions = [...prev.exemptions];
        const existingExKeys = new Set(
          nextExemptions.map(
            (e) => `${e.date}|${e.kind}|${normKey(e.subject || e.itemLabel || e.reason).slice(0, 40)}`,
          ),
        );
        selectedExemptionIndices.forEach((idx, offset) => {
          const draft = incomingDigest.exemptions[idx];
          if (!draft) return;
          const key = `${draft.date}|${draft.kind}|${normKey(draft.subject || draft.itemLabel || draft.reason).slice(0, 40)}`;
          if (existingExKeys.has(key)) return;
          existingExKeys.add(key);
          addedExemptions += 1;
          nextExemptions.unshift({
            id: `ai-digest-ex-${nowStamp}-${offset}`,
            date: draft.date,
            kind: draft.kind,
            subject: draft.subject,
            itemLabel: draft.itemLabel,
            customDismissalTime: draft.customDismissalTime,
            reason: draft.reason,
          });
        });

        const readIdSet = markProcessedRead ? new Set(incomingDigest.processedMessageIds) : null;
        const nextMessages = readIdSet
          ? prev.messages.map((m) => (readIdSet.has(m.id) ? { ...m, unread: false } : m))
          : prev.messages;

        return {
          ...prev,
          tests: nextTests.sort((a, b) => a.date.localeCompare(b.date)),
          homework: nextHomework,
          oneOffTasks: nextTasks,
          exemptions: nextExemptions,
          messages: nextMessages,
        };
      });

      const totalAdded = addedTests + addedHomework + addedTasks + addedExemptions;
      showToast(
        tr(lang, 'Skrót AI zapisany', 'AI Catch-Up Applied'),
        totalAdded > 0
          ? tr(
              lang,
              `Dodano ${totalAdded} wpisów do kalendarza i zapisano podsumowanie.`,
              `Added ${totalAdded} item${totalAdded === 1 ? '' : 's'} to your calendar and saved the summary.`,
            )
          : tr(
              lang,
              'Podsumowanie zapisane. Możesz do niego wrócić w dowolnym momencie.',
              'Summary saved. You can reopen it anytime from Messages.',
            ),
      );
    },
    [lang, showToast],
  );

  const personalStats = useMemo(
    () => ({
      lessons: workspace?.timetable.length ?? 0,
      rules: workspace?.smartRules.length ?? 0,
      kits: subjectKits.length,
      homework: workspace?.homework.length ?? 0,
      tests: mergedTests.length,
      examNotes: mergedTests.reduce((sum, t) => sum + (t.sharedNotes?.length ?? 0), 0),
    }),
    [workspace, subjectKits.length, mergedTests],
  );

  const ensureSubjectKitsForLessons = useCallback(
    (lessons: LessonSlot[]) => {
      if (lessons.length === 0) return;
      setSubjectKits((prev) => {
        const existingLower = new Set(prev.map((k) => k.subject.trim().toLowerCase()));
        const additions: SubjectKit[] = [];
        for (const lesson of lessons) {
          const clean = lesson.subject.trim();
          const key = clean.toLowerCase();
          if (!clean || existingLower.has(key)) continue;
          existingLower.add(key);
          additions.push({
            subject: clean,
            items: [
              tr(lang, `Podręcznik: ${clean}`, `${clean} textbook`),
              tr(lang, `Zeszyt: ${clean}`, `${clean} notebook`),
            ],
          });
        }
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
    },
    [lang],
  );

  const librusSyncSettings: LibrusSyncSettings = useMemo(
    () => ({
      ...DEFAULT_LIBRUS_SYNC_SETTINGS,
      ...(settings.librusSync ?? {}),
      scope: {
        ...DEFAULT_LIBRUS_SYNC_SETTINGS.scope,
        ...(settings.librusSync?.scope ?? {}),
      },
    }),
    [settings.librusSync],
  );

  const handleUpdateLibrusSyncSettings = useCallback(
    (patch: Partial<LibrusSyncSettings>) => {
      setSettings((prev) => {
        const current: LibrusSyncSettings = {
          ...DEFAULT_LIBRUS_SYNC_SETTINGS,
          ...(prev.librusSync ?? {}),
          scope: {
            ...DEFAULT_LIBRUS_SYNC_SETTINGS.scope,
            ...(prev.librusSync?.scope ?? {}),
          },
        };
        return {
          ...prev,
          librusSync: {
            ...current,
            ...patch,
            scope: {
              ...current.scope,
              ...(patch.scope ?? {}),
            },
          },
        };
      });
    },
    [],
  );

  const discordSyncSettings: DiscordSyncSettings = useMemo(
    () => ({
      ...DEFAULT_DISCORD_SYNC_SETTINGS,
      ...(settings.discordSync ?? {}),
      channels: Array.isArray(settings.discordSync?.channels) ? settings.discordSync.channels : [],
    }),
    [settings.discordSync],
  );

  const handleUpdateDiscordSyncSettings = useCallback((patch: Partial<DiscordSyncSettings>) => {
    setSettings((prev) => {
      const current: DiscordSyncSettings = {
        ...DEFAULT_DISCORD_SYNC_SETTINGS,
        ...(prev.discordSync ?? {}),
        channels: Array.isArray(prev.discordSync?.channels) ? prev.discordSync.channels : [],
      };
      return {
        ...prev,
        discordSync: {
          ...current,
          ...patch,
          channels: Array.isArray(patch.channels) ? patch.channels : current.channels,
        },
      };
    });
  }, []);

  const handleSyncDiscordNow = useCallback(async () => {
    const channelsToSync = discordSyncSettings.channels.filter((ch) => ch.id.trim().length > 0);
    if (channelsToSync.length === 0) {
      setDiscordSyncError(
        tr(
          lang,
          'Dodaj co najmniej jeden kanał Discord, aby pobrać wiadomości.',
          'Add at least one Discord channel before syncing.',
        ),
      );
      return;
    }

    setDiscordSyncing(true);
    setDiscordSyncError(null);
    try {
      const response = await syncDiscordChannels({
        channels: channelsToSync,
        limit: discordSyncSettings.maxMessagesPerChannel,
      });

      setDiscordLastResults(response.channelResults);

      let addedCount = 0;
      setWorkspace((prev) => {
        const base = prev ?? createEmptyWorkspace(defaultWeekStart, lang);
        const merged = mergeExternalMessages(base.messages, response.messages);
        addedCount = merged.addedCount;
        return {
          ...base,
          messages: merged.messages,
        };
      });

      handleUpdateDiscordSyncSettings({
        lastSyncedAt: response.syncedAt,
        lastAddedCount: addedCount,
      });

      const failedCount = response.channelResults.filter((r) => Boolean(r.error)).length;
      showToast(
        tr(lang, 'Discord zsynchronizowany', 'Discord Synced'),
        addedCount > 0
          ? tr(
              lang,
              `Dodano ${addedCount} nowych wiadomości z Discorda do Skrzynki.${failedCount > 0 ? ` (${failedCount} kanałów z błędem)` : ''}`,
              `Added ${addedCount} new Discord message${addedCount === 1 ? '' : 's'} to Inbox.${failedCount > 0 ? ` (${failedCount} channel error)` : ''}`,
            )
          : tr(
              lang,
              `Skrzynka jest aktualna — brak nowych wiadomości z Discorda.${failedCount > 0 ? ` (${failedCount} kanałów z błędem)` : ''}`,
              `Inbox is up to date — no new Discord messages found.${failedCount > 0 ? ` (${failedCount} channel error)` : ''}`,
            ),
      );
    } catch (err) {
      setDiscordSyncError(
        err instanceof Error
          ? err.message
          : tr(
              lang,
              'Nie udało się pobrać wiadomości z Discorda.',
              'Could not sync Discord messages.',
            ),
      );
    } finally {
      setDiscordSyncing(false);
    }
  }, [
    discordSyncSettings.channels,
    discordSyncSettings.maxMessagesPerChannel,
    defaultWeekStart,
    handleUpdateDiscordSyncSettings,
    lang,
    showToast,
  ]);

  const commitLibrusSyncPayload = useCallback(
    (payload: LibrusSyncPayload, payloadHash: string, silent: boolean) => {
      const merged = smartMergeLibrusSync({
        currentWorkspace: workspaceRef.current,
        payload,
        scope: librusSyncSettings.scope,
        defaultWeekStart,
        lang,
      });

      setWorkspace(merged.workspace);
      setDigest(null);
      if (merged.syncedLessonsForKits.length > 0) {
        ensureSubjectKitsForLessons(merged.syncedLessonsForKits);
        setSettings((prev) =>
          prev.showLessonsInFeed ? prev : { ...prev, showLessonsInFeed: true },
        );
      }

      setLibrusLastDiff(merged.diff);
      if (merged.diff.totalChanges > 0) {
        setRecentSyncDiff(merged.diff);
      }
      handleUpdateLibrusSyncSettings({
        lastSyncedAt: payload.syncedAt || new Date().toISOString(),
        lastPayloadHash: payloadHash,
        lastSource: payload.source,
      });

      if (merged.newlyCancelledLessons.length > 0) {
        const subjects = Array.from(
          new Set(merged.newlyCancelledLessons.map((l) => l.subject)),
        ).join(', ');
        fireBrowserOrInAppAlert(
          tr(lang, 'Odwołana lekcja (Librus)', 'Cancelled class detected (Librus)'),
          tr(
            lang,
            `${subjects} — zaktualizowano plan i listę do plecaka.`,
            `${subjects} — updated your timeline and Bag checklist automatically.`,
          ),
        );
      } else if (!silent || merged.diff.totalChanges > 0) {
        showToast(
          tr(lang, 'Zsynchronizowano z Librus', 'Synced from Librus'),
          formatSyncDiffSummary(merged.diff, lang),
        );
      }
    },
    [
      librusSyncSettings.scope,
      defaultWeekStart,
      lang,
      ensureSubjectKitsForLessons,
      handleUpdateLibrusSyncSettings,
      fireBrowserOrInAppAlert,
      showToast,
    ],
  );

  const applyLibrusSyncPayload = useCallback(
    async (payload: LibrusSyncPayload, options: { silent?: boolean } = {}) => {
      const payloadHash = await computePayloadHash(payload);
      if (
        options.silent &&
        librusSyncSettings.lastPayloadHash &&
        payloadHash === librusSyncSettings.lastPayloadHash
      ) {
        handleUpdateLibrusSyncSettings({
          lastSyncedAt: payload.syncedAt || new Date().toISOString(),
        });
        return;
      }

      const reviewItemCount =
        payload.tests.length +
        payload.homework.length +
        (payload.oneOffTasks?.length ?? 0) +
        payload.exemptions.length +
        payload.messages.length;

      // On manual sync (Live Server, Bookmarklet, manual Encrypted Feed pull), open Interactive Review
      // so the student can reclassify items and decide Mandatory vs Optional before saving.
      if (!options.silent && reviewItemCount > 0) {
        const sourceLabel =
          payload.source === 'server-live'
            ? tr(lang, 'Librus Sync (na żywo)', 'Librus Live Sync')
            : payload.source === 'bookmarklet'
              ? tr(lang, 'Librus Zakładka SSO', 'Librus Bookmarklet')
              : tr(lang, 'Librus Auto-Sync', 'Librus Auto-Sync');
        setPendingLibrusReview({
          payload,
          payloadHash,
          sourceLabel,
          batch: {
            lessons: payload.lessons,
            tests: payload.tests,
            homework: payload.homework,
            oneOffTasks: payload.oneOffTasks ?? [],
            exemptions: payload.exemptions,
            messages: payload.messages,
            grades: payload.grades ?? [],
            summary: '',
          },
        });
        return;
      }

      commitLibrusSyncPayload(payload, payloadHash, Boolean(options.silent));
    },
    [
      librusSyncSettings.lastPayloadHash,
      handleUpdateLibrusSyncSettings,
      lang,
      commitLibrusSyncPayload,
    ],
  );

  const handleSyncEncryptedFeed = useCallback(
    async (passphraseOverride?: string, silent = false) => {
      const pass = (passphraseOverride ?? getSavedSyncPassphrase()).trim();
      if (!pass) {
        if (!silent) {
          setLibrusSyncError(
            tr(
              lang,
              'Wpisz hasło szyfrowania (DAYBELL_SYNC_PASSPHRASE), aby odszyfrować plik synchronizacji.',
              'Enter your sync passphrase (DAYBELL_SYNC_PASSPHRASE) to decrypt the feed.',
            ),
          );
        }
        return;
      }

      setLibrusSyncing(true);
      if (!silent) setLibrusSyncError(null);
      try {
        const encryptedFeed = await fetchEncryptedLibrusFeed(librusSyncSettings.feedUrl);
        const payload = await decryptLibrusFeed(encryptedFeed, pass);
        await applyLibrusSyncPayload(payload, { silent });
        setLibrusSyncError(null);
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '';
        if (!silent) {
          if (rawMsg === 'FEED_NOT_FOUND') {
            setLibrusSyncError(
              tr(
                lang,
                'Nie znaleziono jeszcze zaszyfrowanego pliku synchronizacji (librus-sync.enc.json). Dodaj 3 sekrety na GitHubie i uruchom raz workflow Actions.',
                'Encrypted sync feed (librus-sync.enc.json) is not published yet. Add the 3 GitHub Secrets and run the Actions workflow once.',
              ),
            );
          } else {
            setLibrusSyncError(
              rawMsg ||
                tr(lang, 'Nie udało się odszyfrować pliku Librus.', 'Could not decrypt Librus feed.'),
            );
          }
        }
      } finally {
        setLibrusSyncing(false);
      }
    },
    [librusSyncSettings.feedUrl, applyLibrusSyncPayload, lang],
  );

  const handleSyncLiveServer = useCallback(
    async (opts: { useServerCredentials?: boolean; login?: string; password?: string }) => {
      setLibrusSyncing(true);
      setLibrusSyncError(null);
      try {
        const payload = await triggerLiveServerLibrusSync({
          useServerCredentials: opts.useServerCredentials,
          ownerToken: ownerPin.token,
          login: opts.login,
          password: opts.password,
          todayYmd,
        });
        await applyLibrusSyncPayload(payload, { silent: false });
      } catch (err) {
        setLibrusSyncError(
          err instanceof Error
            ? err.message
            : tr(lang, 'Nie udało się połączyć z Librus Synergia.', 'Could not sync with Librus Synergia.'),
        );
      } finally {
        setLibrusSyncing(false);
      }
    },
    [ownerPin.token, todayYmd, applyLibrusSyncPayload, lang],
  );

  const handleImportBookmarkletRaw = useCallback(
    async (raw: string) => {
      setLibrusSyncing(true);
      setLibrusSyncError(null);
      try {
        const payload = parseBookmarkletInput(raw);
        await applyLibrusSyncPayload(payload, { silent: false });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : tr(lang, 'Niepoprawny format danych z zakładki.', 'Invalid bookmarklet payload.');
        setLibrusSyncError(message);
        throw new Error(message);
      } finally {
        setLibrusSyncing(false);
      }
    },
    [applyLibrusSyncPayload, lang],
  );

  // Detect 1-Tap SSO Bookmarklet `#librus-sync=<base64url>` payload on page load or hash change
  useEffect(() => {
    const consumeHashPayload = () => {
      try {
        const hash = window.location.hash || '';
        if (!hash.startsWith('#librus-sync=')) return;
        const encoded = hash.slice('#librus-sync='.length);
        window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
        if (!encoded) return;
        void handleImportBookmarkletRaw(encoded).catch(() => {});
      } catch {
        // ignore invalid hash
      }
    };
    consumeHashPayload();
    window.addEventListener('hashchange', consumeHashPayload);
    return () => window.removeEventListener('hashchange', consumeHashPayload);
  }, [handleImportBookmarkletRaw]);

  // Silent background auto-pull on app open (and when returning after 15+ minutes)
  useEffect(() => {
    if (!librusSyncSettings.enabled || !librusSyncSettings.autoSyncOnOpen) return;
    if (librusSyncSettings.mode !== 'github-feed') return;
    if (!getSavedSyncPassphrase()) return;

    const triggerSilentCheck = () => {
      const now = Date.now();
      if (now - lastAutoSyncCheckRef.current < 15 * 60 * 1000) return;
      lastAutoSyncCheckRef.current = now;
      void handleSyncEncryptedFeed(undefined, true);
    };

    triggerSilentCheck();
    const onVis = () => {
      if (document.visibilityState === 'visible') triggerSilentCheck();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [
    librusSyncSettings.enabled,
    librusSyncSettings.autoSyncOnOpen,
    librusSyncSettings.mode,
    handleSyncEncryptedFeed,
  ]);

  const applySharedClassPayload = useCallback(
    (
      payload: SharedClassPayload,
      link: SharedClassLink,
      extraCompletedHomeworkIds?: Record<string, boolean>,
    ) => {
      const makeHwKey = (h: Pick<HomeworkItem, 'subject' | 'dueDate' | 'title'>) =>
        `${h.subject.trim().toLowerCase()}|${h.dueDate.trim()}|${h.title.trim().toLowerCase()}`;

      setWorkspace((prev) => {
        const base = prev ?? createEmptyWorkspace(payload.weekStart || defaultWeekStart, lang);
        const completedById = new Set<string>(
          Object.entries(extraCompletedHomeworkIds ?? {})
            .filter(([, done]) => done)
            .map(([id]) => id),
        );
        const completedByKey = new Set<string>();
        for (const existing of base.homework) {
          if (existing.completed) {
            completedById.add(existing.id);
            completedByKey.add(makeHwKey(existing));
          }
        }

        const mergedHomework: HomeworkItem[] = (payload.homework ?? []).map((item) => ({
          ...item,
          completed: completedById.has(item.id) || completedByKey.has(makeHwKey(item)),
        }));

        // Strictly update ONLY shared class data; preserve 100% of personal rules, commute places, one-off tasks, exemptions & messages
        return {
          ...base,
          accountMode: 'local',
          schoolClass: payload.className || base.schoolClass,
          weekStart: payload.weekStart || base.weekStart,
          timetable: Array.isArray(payload.timetable) ? payload.timetable : base.timetable,
          homework: mergedHomework,
          tests: Array.isArray(payload.tests) ? payload.tests : base.tests,
          lastUpdatedAt: new Date().toISOString(),
        };
      });

      ensureSubjectKitsForLessons(payload.timetable ?? []);
      setClassLink({
        ...link,
        className: payload.className || link.className,
        lastSyncedAt: payload.updatedAt || new Date().toISOString(),
        lastUpdatedBy: payload.updatedBy,
      });
    },
    [defaultWeekStart, ensureSubjectKitsForLessons, lang],
  );

  const requireDriveToken = useCallback((): string => {
    const token = googleAccessToken || getGoogleAccessToken();
    if (!token) {
      throw new Error(
        tr(
          lang,
          'Zaloguj się przez Google, aby połączyć się z Dyskiem Google.',
          'Please sign in with Google to access Google Drive.',
        ),
      );
    }
    return token;
  }, [googleAccessToken, lang]);

  const handleDriveFailure = useCallback(
    (err: unknown): never => {
      if (err instanceof DriveScopeError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        needsDriveReconsentRef.current = true;
        throw new Error(
          tr(
            lang,
            'Brak uprawnień do Dysku Google. Kliknij „Zaloguj się przez Google” i zaznacz dostęp do Dysku Google.',
            'Google Drive permissions were not granted. Click Sign in with Google and check the Google Drive permission boxes.',
          ),
        );
      }
      if (err instanceof DriveAuthError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        throw new Error(
          tr(
            lang,
            'Sesja Google Drive wygasła. Kliknij „Zaloguj się przez Google”, aby odnowić dostęp.',
            'Your Google Drive session expired. Click Sign in with Google to reconnect.',
          ),
        );
      }
      throw err;
    },
    [lang],
  );

  const handleGoogleSignIn = useCallback(async () => {
    setGoogleSigningIn(true);
    try {
      const { user, accessToken } = await googleSignIn({
        forceConsent: needsDriveReconsentRef.current,
      });
      const check = await verifyDriveAccess(accessToken);
      needsDriveReconsentRef.current = false;
      setGoogleUser({ displayName: user.displayName, email: user.email });
      setGoogleAccessToken(accessToken);
      if (check.hasBackup && check.backupModifiedTime && !personalLastSyncedAt) {
        setPersonalLastSyncedAt(check.backupModifiedTime);
      }
      showToast(
        tr(lang, 'Połączono z Google Drive', 'Connected to Google Drive'),
        check.hasBackup
          ? tr(
              lang,
              `Zalogowano jako ${user.email || user.displayName || 'konto Google'}. Znaleziono kopię na Dysku — możesz ją wczytać.`,
              `Signed in as ${user.email || user.displayName || 'Google account'}. Existing Drive backup detected — tap Load from Drive to restore it.`,
            )
          : tr(
              lang,
              `Zalogowano jako ${user.email || user.displayName || 'konto Google'}. Dostęp do Dysku Google zweryfikowany.`,
              `Signed in as ${user.email || user.displayName || 'Google account'}. Google Drive access verified.`,
            ),
      );
    } catch (err) {
      if (err instanceof DriveScopeError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        needsDriveReconsentRef.current = true;
        throw new Error(
          tr(
            lang,
            'Zaznacz uprawnienia Dysku Google na ekranie logowania i spróbuj ponownie.',
            'Please check the Google Drive permission boxes on the sign-in screen and try again.',
          ),
        );
      }
      if (err instanceof DriveAuthError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
      }
      throw err;
    } finally {
      setGoogleSigningIn(false);
    }
  }, [lang, personalLastSyncedAt, showToast]);

  const handleGoogleSignOut = useCallback(async () => {
    await googleLogout();
    needsDriveReconsentRef.current = false;
    setGoogleUser(null);
    setGoogleAccessToken(null);
    setClassroomCourses([]);
    setGoogleSchoolError(null);
    setGoogleSchoolLastSummary(null);
    showToast(
      tr(lang, 'Wylogowano z Google', 'Signed out of Google'),
      tr(
        lang,
        'Twoje lokalne dane pozostały bezpiecznie w tej przeglądarce.',
        'Your local data remains safely stored in this browser.',
      ),
    );
  }, [lang, showToast]);

  const googleSchoolSyncSettings: GoogleSchoolSyncSettings = useMemo(
    () => ({
      ...DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS,
      ...(settings.googleSchoolSync ?? {}),
      selectedCourseIds: Array.isArray(settings.googleSchoolSync?.selectedCourseIds)
        ? settings.googleSchoolSync.selectedCourseIds
        : [],
    }),
    [settings.googleSchoolSync],
  );

  const handleUpdateGoogleSchoolSettings = useCallback(
    (patch: Partial<GoogleSchoolSyncSettings>) => {
      setSettings((prev) => {
        const current: GoogleSchoolSyncSettings = {
          ...DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS,
          ...(prev.googleSchoolSync ?? {}),
          selectedCourseIds: Array.isArray(prev.googleSchoolSync?.selectedCourseIds)
            ? prev.googleSchoolSync.selectedCourseIds
            : [],
        };
        return {
          ...prev,
          googleSchoolSync: {
            ...current,
            ...patch,
            selectedCourseIds: Array.isArray(patch.selectedCourseIds)
              ? patch.selectedCourseIds
              : current.selectedCourseIds,
          },
        };
      });
    },
    [],
  );

  const handleForceReconsentGoogle = useCallback(async () => {
    needsDriveReconsentRef.current = true;
    setGoogleSchoolError(null);
    await handleGoogleSignIn();
  }, [handleGoogleSignIn]);

  const handleSyncGoogleSchool = useCallback(async () => {
    const token = googleAccessToken;
    if (!token) {
      setGoogleSchoolError(
        tr(
          lang,
          'Zaloguj się najpierw przez Google, aby zsynchronizować Classroom i Gmaila.',
          'Sign in with Google first to sync Classroom and Gmail.',
        ),
      );
      return;
    }

    setGoogleSchoolSyncing(true);
    setGoogleSchoolError(null);
    try {
      const result = await syncGoogleSchoolData(token, googleSchoolSyncSettings, todayYmd);
      if (result.courses.length > 0) {
        setClassroomCourses(result.courses);
      }

      const classroomMsgs = result.messages.filter((m) => m.channel === 'classroom');
      const gmailMsgs = result.messages.filter((m) => m.channel === 'gmail');

      let addedHomework = 0;
      let addedTests = 0;
      let addedClassroomMessages = 0;
      let addedGmailMessages = 0;

      setWorkspace((prev) => {
        const base = prev ?? createEmptyWorkspace(defaultWeekStart, lang);
        const testsMerged = mergeExternalTests(base.tests, result.tests);
        addedTests = testsMerged.addedCount;

        const hwMerged = mergeExternalHomework(base.homework, result.homework);
        addedHomework = hwMerged.addedCount;

        const reconciled = reconcileMisclassifiedExams(testsMerged.tests, hwMerged.homework);
        addedTests += reconciled.promotedCount;

        const clsMerged = mergeExternalMessages(base.messages, classroomMsgs);
        addedClassroomMessages = clsMerged.addedCount;

        const allMsgsMerged = mergeExternalMessages(clsMerged.messages, gmailMsgs);
        addedGmailMessages = allMsgsMerged.addedCount;

        return {
          ...base,
          tests: reconciled.tests,
          homework: reconciled.homework,
          messages: allMsgsMerged.messages,
        };
      });

      const summary: GoogleSchoolSyncSummary = {
        coursesFound: result.courses.length,
        addedHomework,
        addedTests,
        addedClassroomMessages,
        addedGmailMessages,
        syncedAt: result.syncedAt,
        warnings: result.warnings,
      };
      setGoogleSchoolLastSummary(summary);
      handleUpdateGoogleSchoolSettings({ lastSyncedAt: result.syncedAt });

      const totalAdded = addedTests + addedHomework + addedClassroomMessages + addedGmailMessages;
      showToast(
        tr(lang, 'Classroom i Gmail zsynchronizowane', 'Classroom & Gmail Synced'),
        totalAdded > 0
          ? tr(
              lang,
              `Dodano: ${addedTests} sprawdzianów, ${addedHomework} zadań, ${addedClassroomMessages} ogłoszeń Classroom i ${addedGmailMessages} maili Gmail.`,
              `Added ${addedTests} exams, ${addedHomework} homework, ${addedClassroomMessages} Classroom notices, and ${addedGmailMessages} Gmail emails.`,
            )
          : tr(
              lang,
              'Wszystko jest aktualne — brak nowych wpisów w Classroom i Gmailu.',
              'All caught up — no new Classroom or Gmail items found.',
            ),
      );
    } catch (err) {
      if (err instanceof GoogleSchoolScopeError) {
        needsDriveReconsentRef.current = true;
        setGoogleSchoolError(
          tr(
            lang,
            'Twoja obecna sesja Google nie ma jeszcze uprawnień do Classroom lub Gmaila. Kliknij poniżej, aby przyznać dostęp tylko do odczytu.',
            'Your current Google sign-in does not yet include Classroom or Gmail read-only permissions. Tap below to grant access.',
          ),
        );
      } else if (err instanceof GoogleSchoolAuthError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        setGoogleSchoolError(
          tr(
            lang,
            'Sesja Google wygasła. Zaloguj się ponownie, aby zsynchronizować Classroom i Gmaila.',
            'Your Google session expired. Sign in again to sync Classroom and Gmail.',
          ),
        );
      } else {
        setGoogleSchoolError(
          err instanceof Error
            ? err.message
            : tr(
                lang,
                'Nie udało się zsynchronizować Google Classroom i Gmaila.',
                'Could not sync Google Classroom and Gmail.',
              ),
        );
      }
    } finally {
      setGoogleSchoolSyncing(false);
    }
  }, [
    googleAccessToken,
    googleSchoolSyncSettings,
    todayYmd,
    defaultWeekStart,
    handleUpdateGoogleSchoolSettings,
    lang,
    showToast,
  ]);

  const handleSavePersonalSync = useCallback(async () => {
    const token = requireDriveToken();
    const completedHomeworkIds: Record<string, boolean> = {};
    for (const hw of workspace?.homework ?? []) {
      if (hw.completed) completedHomeworkIds[hw.id] = true;
    }
    const nowIso = new Date().toISOString();
    const payload: PersonalSyncPayload = {
      schemaVersion: 1,
      kind: 'daybell-personal-sync',
      updatedAt: nowIso,
      settings,
      subjectKits,
      checkedIds,
      completedSmartIds,
      completedStudyIds,
      completedHomeworkIds,
      studyPlans,
      workspace,
      classLink,
    };
    try {
      const result = await savePersonalSyncToDrive(token, payload);
      setPersonalLastSyncedAt(result.updatedAt);
      showToast(
        tr(lang, 'Zapisano na Dysku Google', 'Saved to Google Drive'),
        tr(
          lang,
          'Twój plan, osobiste reguły i zestawy pakowania są zsynchronizowane.',
          'Your timetable, personal rules, and packing kits are synced.',
        ),
      );
    } catch (err) {
      handleDriveFailure(err);
    }
  }, [
    requireDriveToken,
    workspace,
    settings,
    subjectKits,
    checkedIds,
    completedSmartIds,
    completedStudyIds,
    studyPlans,
    classLink,
    showToast,
    lang,
    handleDriveFailure,
  ]);

  const handleLoadPersonalSync = useCallback(async () => {
    const token = requireDriveToken();
    try {
      const result = await loadPersonalSyncFromDrive(token);
      if (!result) {
        throw new Error(
          tr(
            lang,
            'Nie znaleziono jeszcze zapisanej kopii DayBell na Twoim Dysku Google.',
            'No DayBell personal backup was found in your Google Drive yet.',
          ),
        );
      }
      const { payload } = result;
      if (payload.settings) {
        setSettings({
          ...DEFAULT_SETTINGS,
          ...payload.settings,
          theme: payload.settings.theme === 'light' ? 'light' : 'dark',
          feedViewMode: payload.settings.feedViewMode === 'focus' ? 'focus' : 'plan',
          packingSteps:
            Array.isArray(payload.settings.packingSteps) && payload.settings.packingSteps.length > 0
              ? payload.settings.packingSteps
              : DEFAULT_PACKING_STEPS,
          personalTimeBlocks: Array.isArray(payload.settings.personalTimeBlocks)
            ? payload.settings.personalTimeBlocks
            : [],
          freeTimeMinutes:
            typeof payload.settings.freeTimeMinutes === 'number'
              ? payload.settings.freeTimeMinutes
              : DEFAULT_SETTINGS.freeTimeMinutes,
        });
      }
      if (Array.isArray(payload.subjectKits)) setSubjectKits(payload.subjectKits);
      if (payload.checkedIds) setCheckedIds(payload.checkedIds);
      if (payload.completedSmartIds) setCompletedSmartIds(payload.completedSmartIds);
      if (payload.completedStudyIds) setCompletedStudyIds(payload.completedStudyIds);
      if (payload.studyPlans) setStudyPlans(payload.studyPlans);
      if (payload.workspace) setWorkspace(payload.workspace);
      setPersonalLastSyncedAt(payload.updatedAt);

      if (payload.classLink?.fileId) {
        setClassLink(payload.classLink);
        try {
          const latestClass = await pullSharedClassFromDrive(token, payload.classLink.fileId);
          applySharedClassPayload(
            latestClass.payload,
            {
              ...payload.classLink,
              fileId: latestClass.fileId,
              shareRole: latestClass.canEdit ? 'writer' : 'reader',
              webViewLink: latestClass.webViewLink,
            },
            payload.completedHomeworkIds,
          );
        } catch {
          // Keep restored personal workspace even if shared class file is temporarily inaccessible
        }
      } else {
        setClassLink(null);
      }

      showToast(
        tr(lang, 'Wczytano z Dysku Google', 'Loaded from Google Drive'),
        tr(
          lang,
          'Zsynchronizowano Twoje ustawienia, reguły, pakowanie i plan.',
          'Restored your settings, personal rules, packing kits, and schedule.',
        ),
      );
    } catch (err) {
      handleDriveFailure(err);
    }
  }, [requireDriveToken, lang, applySharedClassPayload, showToast, handleDriveFailure]);

  const buildCurrentSharedClassPayload = useCallback(
    (className: string): SharedClassPayload => {
      const ws = workspace ?? createEmptyWorkspace(defaultWeekStart, lang);
      return {
        schemaVersion: 1,
        kind: 'daybell-shared-class',
        className: className.trim() || ws.schoolClass || 'Klasa',
        weekStart: ws.weekStart || defaultWeekStart,
        timetable: ws.timetable,
        homework: ws.homework.map(({ completed: _ignored, ...rest }) => rest),
        tests: mergedTests,
        updatedAt: new Date().toISOString(),
        updatedBy:
          googleUser?.displayName ||
          googleUser?.email ||
          tr(lang, 'Uczeń klasy', 'Classmate'),
      };
    },
    [workspace, mergedTests, defaultWeekStart, lang, googleUser],
  );

  const handleCreateSharedClass = useCallback(
    async (className: string, shareRole: 'writer' | 'reader') => {
      const token = requireDriveToken();
      const payload = buildCurrentSharedClassPayload(className);
      try {
        const created = await createSharedClassFileInDrive(token, className, shareRole, payload);
        const link: SharedClassLink = {
          fileId: created.fileId,
          className: payload.className,
          shareRole,
          webViewLink: created.webViewLink,
          lastSyncedAt: payload.updatedAt,
          lastUpdatedBy: payload.updatedBy,
        };
        setClassLink(link);
        updateWorkspace((prev) => ({ ...prev, schoolClass: payload.className }));
        showToast(
          tr(lang, `Utworzono klasę ${payload.className}`, `Created Class ${payload.className}`),
          tr(
            lang,
            'Skopiuj Kod klasy i wyślij go znajomym — dołączą jednym kliknięciem.',
            'Copy the Class Code and share it with classmates so they can join.',
          ),
        );
      } catch (err) {
        handleDriveFailure(err);
      }
    },
    [requireDriveToken, buildCurrentSharedClassPayload, showToast, lang, handleDriveFailure],
  );

  const handleJoinSharedClass = useCallback(
    async (codeOrUrl: string) => {
      const token = requireDriveToken();
      try {
        const res = await pullSharedClassFromDrive(token, codeOrUrl);
        const link: SharedClassLink = {
          fileId: res.fileId,
          className: res.payload.className,
          shareRole: res.canEdit ? 'writer' : 'reader',
          webViewLink: res.webViewLink,
          lastSyncedAt: res.payload.updatedAt,
          lastUpdatedBy: res.payload.updatedBy,
        };
        applySharedClassPayload(res.payload, link);
        showToast(
          tr(lang, `Dołączono do klasy ${res.payload.className}`, `Joined Class ${res.payload.className}`),
          tr(
            lang,
            'Pobrano wspólny plan lekcji, zadania, sprawdziany i notatki klasy. Twoje reguły pozostały prywatne.',
            'Synced shared timetable, homework, exams, and class notes. Your personal rules stayed private.',
          ),
        );
      } catch (err) {
        handleDriveFailure(err);
      }
    },
    [requireDriveToken, applySharedClassPayload, showToast, lang, handleDriveFailure],
  );

  const handlePullSharedClass = useCallback(async () => {
    if (!classLink) return;
    const token = requireDriveToken();
    try {
      const res = await pullSharedClassFromDrive(token, classLink.fileId);
      applySharedClassPayload(res.payload, {
        ...classLink,
        fileId: res.fileId,
        shareRole: res.canEdit ? 'writer' : 'reader',
        webViewLink: res.webViewLink,
      });
      showToast(
        tr(lang, `Odświeżono klasę ${res.payload.className}`, `Updated Class ${res.payload.className}`),
        tr(
          lang,
          'Pobrano najnowszy plan, zadania, sprawdziany i notatki klasy (bez zmiany Twoich reguł i odhaczeń).',
          'Pulled latest class timetable, homework, exams, and notes without touching your rules or checkmarks.',
        ),
      );
    } catch (err) {
      handleDriveFailure(err);
    }
  }, [classLink, requireDriveToken, applySharedClassPayload, showToast, lang, handleDriveFailure]);

  const handlePushSharedClass = useCallback(async () => {
    if (!classLink) return;
    const token = requireDriveToken();
    const payload = buildCurrentSharedClassPayload(classLink.className);
    try {
      await pushSharedClassToDrive(token, classLink.fileId, payload);
      setClassLink((prev) =>
        prev
          ? {
              ...prev,
              lastSyncedAt: payload.updatedAt,
              lastUpdatedBy: payload.updatedBy,
            }
          : prev,
      );
      showToast(
        tr(lang, `Wysłano zmiany do klasy ${classLink.className}`, `Pushed to Class ${classLink.className}`),
        tr(
          lang,
          'Koledzy z klasy zobaczą nowy plan, zadania, sprawdziany i notatki po kliknięciu „Pobierz plan klasy”.',
          'Classmates will get the updated timetable, homework, exams & notes next time they pull.',
        ),
      );
    } catch (err) {
      handleDriveFailure(err);
    }
  }, [classLink, requireDriveToken, buildCurrentSharedClassPayload, showToast, lang, handleDriveFailure]);

  const handleLeaveSharedClass = useCallback(() => {
    setClassLink(null);
    showToast(
      tr(lang, 'Odłączono od wspólnej klasy', 'Disconnected from Shared Class'),
      tr(
        lang,
        'Obecny plan pozostał lokalnie u Ciebie. Możesz dołączyć ponownie w dowolnym momencie.',
        'Your current local timetable stays intact. You can rejoin anytime with the Class Code.',
      ),
    );
  }, [lang, showToast]);

  const handleAcceptClassInvite = useCallback(async () => {
    if (!pendingClassInvite) return;
    setInviteError(null);
    setJoiningInvite(true);
    try {
      let token = googleAccessToken || getGoogleAccessToken();
      if (!token) {
        const signedIn = await googleSignIn({
          forceConsent: needsDriveReconsentRef.current,
        });
        needsDriveReconsentRef.current = false;
        setGoogleUser({
          displayName: signedIn.user.displayName,
          email: signedIn.user.email,
        });
        setGoogleAccessToken(signedIn.accessToken);
        token = signedIn.accessToken;
      }
      const res = await pullSharedClassFromDrive(token, pendingClassInvite.fileId);
      const link: SharedClassLink = {
        fileId: res.fileId,
        className: res.payload.className,
        shareRole: res.canEdit ? 'writer' : 'reader',
        webViewLink: res.webViewLink,
        lastSyncedAt: res.payload.updatedAt,
        lastUpdatedBy: res.payload.updatedBy,
      };
      applySharedClassPayload(res.payload, link);
      setPendingClassInvite(null);
      setActivePage(0);
      showToast(
        tr(lang, `Witaj w klasie ${res.payload.className}!`, `Joined Class ${res.payload.className}!`),
        tr(
          lang,
          'Pobrano wspólny plan lekcji, zadania i sprawdziany. Twoje reguły i pakowanie są prywatne.',
          'Loaded the shared timetable, homework, and tests. Your own rules and packing stay private.',
        ),
      );
    } catch (err) {
      if (err instanceof DriveScopeError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        needsDriveReconsentRef.current = true;
      } else if (err instanceof DriveAuthError) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
      }
      setInviteError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Nie udało się dołączyć do klasy.', 'Could not join shared class.'),
      );
    } finally {
      setJoiningInvite(false);
    }
  }, [pendingClassInvite, googleAccessToken, applySharedClassPayload, lang, showToast]);

  const handleLoadExampleWeek = () => {
    const sample = createExampleSchoolWeek(todayYmd);
    setWorkspace(sample);
    setDigest(null);
    showToast(
      tr(lang, 'Wczytano przykładowy tydzień', 'Example school week loaded'),
      tr(
        lang,
        'Otwórz Kanał, aby przejść przez karty dnia, zakup przyborów na Plastykę i zadania.',
        'Open Feed to walk through your moment-by-moment cards, Plastyka supply errand, and lost PE bag task.',
      ),
    );
    if (ownerPin.token) {
      void runAnalysisForWorkspace(sample);
    }
  };

  const isExampleWorkspace = workspace?.accountMode === 'sample';

  const handleClearExampleSchedule = () => {
    setWorkspace(null);
    setDigest(null);
    setCheckedIds({});
    setCompletedSmartIds({});
    setCompletedStudyIds({});
    setStudyPlans({});
    showToast(
      tr(lang, 'Wyczyszczono przykładowy plan', 'Example schedule cleared'),
      tr(
        lang,
        'Możesz teraz dodać własny plan lekcji, zadania i sprawdziany.',
        'You can now add your own timetable, homework, and tests.',
      ),
    );
  };

  const handleUpdateOptionalDecision = useCallback(
    (kind: 'test' | 'homework' | 'task', id: string, decision: OptionalDecision) => {
      updateWorkspace((prev) => {
        if (kind === 'test') {
          return {
            ...prev,
            tests: prev.tests.map((t) =>
              t.id === id ? { ...t, isOptional: true, optionalDecision: decision } : t,
            ),
          };
        }
        if (kind === 'homework') {
          return {
            ...prev,
            homework: prev.homework.map((h) =>
              h.id === id ? { ...h, isOptional: true, optionalDecision: decision } : h,
            ),
          };
        }
        return {
          ...prev,
          oneOffTasks: prev.oneOffTasks.map((t) =>
            t.id === id ? { ...t, isOptional: true, optionalDecision: decision } : t,
          ),
        };
      });
    },
    [updateWorkspace],
  );

  const handleToggleItemOptional = useCallback(
    (kind: 'test' | 'homework' | 'task', id: string, nextOptional: boolean) => {
      updateWorkspace((prev) => {
        if (kind === 'test') {
          return {
            ...prev,
            tests: prev.tests.map((t) =>
              t.id === id
                ? { ...t, isOptional: nextOptional, optionalDecision: nextOptional ? 'accepted' : undefined }
                : t,
            ),
          };
        }
        if (kind === 'homework') {
          return {
            ...prev,
            homework: prev.homework.map((h) =>
              h.id === id
                ? { ...h, isOptional: nextOptional, optionalDecision: nextOptional ? 'accepted' : undefined }
                : h,
            ),
          };
        }
        return {
          ...prev,
          oneOffTasks: prev.oneOffTasks.map((t) =>
            t.id === id
              ? { ...t, isOptional: nextOptional, optionalDecision: nextOptional ? 'accepted' : undefined }
              : t,
          ),
        };
      });
    },
    [updateWorkspace],
  );

  const handleConfirmImport = (batch: ImportBatchResult) => {
    const importedDays = new Set(batch.lessons.map((l) => l.dayOfWeek));
    const mergedTimetable =
      batch.lessons.length > 0
        ? [
            ...(workspace?.timetable ?? []).filter((l) => !importedDays.has(l.dayOfWeek)),
            ...batch.lessons,
          ]
        : (workspace?.timetable ?? []);

    const incomingTasks = batch.oneOffTasks ?? [];
    const incomingExemptions = batch.exemptions ?? [];

    const nextWs: LibrusWorkspaceData = workspace
      ? {
          ...workspace,
          timetable: mergedTimetable,
          homework: [...batch.homework, ...workspace.homework],
          tests: [...batch.tests, ...workspace.tests],
          oneOffTasks: [...incomingTasks, ...workspace.oneOffTasks],
          exemptions: [...incomingExemptions, ...workspace.exemptions],
          messages: [...batch.messages, ...workspace.messages],
          lastUpdatedAt: new Date().toISOString(),
        }
      : {
          ...createEmptyWorkspace(defaultWeekStart, lang),
          timetable: batch.lessons,
          homework: batch.homework,
          tests: batch.tests,
          oneOffTasks: incomingTasks,
          exemptions: incomingExemptions,
          messages: batch.messages,
        };
    setWorkspace(nextWs);
    setDigest(null);

    if (batch.lessons.length > 0) {
      setSettings((prev) => (prev.showLessonsInFeed ? prev : { ...prev, showLessonsInFeed: true }));

      setSubjectKits((prev) => {
        const existingLower = new Set(prev.map((k) => k.subject.trim().toLowerCase()));
        const additions: SubjectKit[] = [];
        for (const lesson of batch.lessons) {
          const clean = lesson.subject.trim();
          const key = clean.toLowerCase();
          if (!clean || existingLower.has(key)) continue;
          existingLower.add(key);
          additions.push({
            subject: clean,
            items: [
              tr(lang, `Podręcznik: ${clean}`, `${clean} textbook`),
              tr(lang, `Zeszyt: ${clean}`, `${clean} notebook`),
            ],
          });
        }
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
    }

    showToast(tr(lang, 'Zaimportowano z Librusa', 'Imported from Librus'), batch.summary);
    if (batch.messages.length > 0 && ownerPin.token) {
      void runAnalysisForWorkspace(nextWs);
    }
  };

  const handleCommitIntent = (intent: ParsedCommandIntent) => {
    const stamp = Date.now();
    if (intent.intent === 'smart-rule') {
      updateWorkspace((prev) => ({
        ...prev,
        smartRules: [{ ...intent.rule, id: `rule-${stamp}` }, ...prev.smartRules],
      }));
      showToast(tr(lang, 'Reguła aktywowana', 'Smart rule activated'), intent.explanation);
    } else if (intent.intent === 'one-off-task') {
      updateWorkspace((prev) => {
        let deadlineDate = intent.task.deadlineDate;
        if (intent.task.beforeSubject && prev.timetable.length > 0) {
          const nextClassDay = findNextSubjectDate(
            intent.task.beforeSubject,
            prev.timetable,
            prev.exemptions,
            todayYmd,
          );
          if (nextClassDay) {
            deadlineDate = nextClassDay;
          }
        }
        return {
          ...prev,
          oneOffTasks: [
            {
              ...intent.task,
              deadlineDate,
              id: `oneoff-${stamp}`,
              completed: false,
            },
            ...prev.oneOffTasks,
          ],
        };
      });
      showToast(tr(lang, 'Zadanie dodane do planu', 'Urgent one-off scheduled'), intent.explanation);
    } else if (intent.intent === 'homework') {
      updateWorkspace((prev) => ({
        ...prev,
        homework: [
          {
            ...intent.homework,
            id: `hw-${stamp}`,
            completed: false,
            source: 'ai-command',
          },
          ...prev.homework,
        ],
      }));
      showToast(
        tr(lang, 'Praca domowa dodana', 'Homework added to Calendar'),
        intent.homework.neededSupplies.length > 0
          ? tr(
              lang,
              `Wykryto potrzebne materiały (${intent.homework.neededSupplies.join(', ')}) — sprawdzam reguły trasy po szkole.`,
              `Supplies detected (${intent.homework.neededSupplies.join(', ')}) — checking commute & dismissal rules.`,
            )
          : intent.explanation,
      );
    } else if (intent.intent === 'exemption') {
      updateWorkspace((prev) => ({
        ...prev,
        exemptions: [{ ...intent.exemption, id: `ex-${stamp}` }, ...prev.exemptions],
      }));
      showToast(tr(lang, 'Zwolnienie zapisane', 'Exemption applied'), intent.explanation);
    } else if (intent.intent === 'commute-place') {
      updateWorkspace((prev) => ({
        ...prev,
        commutePlaces: [...prev.commutePlaces, { ...intent.place, id: `place-${stamp}` }],
      }));
      showToast(tr(lang, 'Zapisano miejsce po drodze', 'Commute route saved'), intent.explanation);
    } else if (intent.intent === 'test') {
      const trimmedTitle = intent.test.title.trim();
      const trimmedDesc = intent.test.description?.trim() ?? '';
      const hasInitialNote =
        Boolean(trimmedDesc) && trimmedDesc.toLowerCase() !== trimmedTitle.toLowerCase();
      const initialNotes: ExamSharedNote[] | undefined = hasInitialNote
        ? [
            {
              id: `note-${stamp}`,
              text: trimmedDesc,
              author:
                googleUser?.displayName ||
                googleUser?.email ||
                tr(lang, 'Uczeń klasy', 'Classmate'),
              updatedAt: new Date().toISOString(),
            },
          ]
        : undefined;
      const created: SchoolTest = {
        ...intent.test,
        id: `man-test-${stamp}`,
        description: trimmedTitle,
        sharedNotes: initialNotes,
        source: 'manual',
      };
      updateWorkspace((prev) => ({
        ...prev,
        tests: [...prev.tests, created],
      }));
      showToast(tr(lang, 'Sprawdzian dodany do Kanału', 'Test scheduled in feed'), intent.explanation);
    }
    closeQuickAdd();
  };

  const handleToggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      if (prev[id]) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: true };
    });
  };

  const handleToggleSmartTask = (id: string) => {
    setCompletedSmartIds((prev) => {
      if (prev[id]) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: true };
    });
  };

  const handleToggleStudyDay = (studyKey: string) => {
    setCompletedStudyIds((prev) => {
      if (prev[studyKey]) {
        const next = { ...prev };
        delete next[studyKey];
        return next;
      }
      return { ...prev, [studyKey]: true };
    });
  };

  const handleToggleOneOffTask = (id: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      oneOffTasks: prev.oneOffTasks.map((t) =>
        t.id === id ? { ...t, completed: !t.completed } : t,
      ),
    }));
  };

  const handleToggleHomework = (id: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      homework: prev.homework.map((h) => (h.id === id ? { ...h, completed: !h.completed } : h)),
    }));
  };

  const handleDeleteHomework = (hwId: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      homework: prev.homework.filter((h) => h.id !== hwId),
    }));
    showToast(
      tr(lang, 'Usunięto pracę domową', 'Homework deleted'),
      tr(
        lang,
        'Jeśli korzystasz ze wspólnej klasy, kliknij „Wyślij zmiany klasie” w Sync i Klasa.',
        'If using a shared class, tap Push My Updates in Sync & Class to sync the removal.',
      ),
    );
  };

  const handleDeleteTest = (testId: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      tests: prev.tests.filter((t) => t.id !== testId),
    }));
    setDigest((prev) =>
      prev
        ? { ...prev, extractedTests: prev.extractedTests.filter((t) => t.id !== testId) }
        : prev,
    );
    setStudyPlans((prev) => {
      if (!(testId in prev)) return prev;
      const next = { ...prev };
      delete next[testId];
      return next;
    });
    if (activeNotesTestId === testId) {
      setActiveNotesTestId(null);
    }
    showToast(
      tr(lang, 'Usunięto sprawdzian', 'Exam deleted'),
      tr(
        lang,
        'Usunięto sprawdzian oraz powiązane dni nauki z kalendarza i kanału.',
        'Removed the exam and its scheduled study days from Calendar and Feed.',
      ),
    );
  };

  const handleAddExamNote = (testId: string, text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const newNote: ExamSharedNote = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleaned,
      author:
        googleUser?.displayName ||
        googleUser?.email ||
        tr(lang, 'Uczeń klasy', 'Classmate'),
      updatedAt: new Date().toISOString(),
    };
    const fallbackCandidate = mergedTests.find((t) => t.id === testId);
    updateWorkspace((prev) => {
      const existsInWorkspace = prev.tests.some((t) => t.id === testId);
      if (existsInWorkspace) {
        return {
          ...prev,
          tests: prev.tests.map((t) =>
            t.id === testId ? { ...t, sharedNotes: [...(t.sharedNotes ?? []), newNote] } : t,
          ),
        };
      }
      if (fallbackCandidate) {
        return {
          ...prev,
          tests: [
            ...prev.tests,
            {
              ...fallbackCandidate,
              sharedNotes: [...(fallbackCandidate.sharedNotes ?? []), newNote],
            },
          ],
        };
      }
      return prev;
    });
    showToast(
      tr(lang, 'Dodano notatkę do sprawdzianu', 'Exam note added'),
      classLink
        ? tr(
            lang,
            `Kliknij „Wyślij zmiany klasie” w Sync i Klasa, aby udostępnić ją klasie ${classLink.className}.`,
            `Tap Push My Updates in Sync & Class to share it with Class ${classLink.className}.`,
          )
        : tr(
            lang,
            'Notatka została zapisana przy sprawdzianie.',
            'The note has been saved on this exam.',
          ),
    );
  };

  const handleDeleteExamNote = (testId: string, noteId: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      tests: prev.tests.map((t) =>
        t.id === testId
          ? { ...t, sharedNotes: (t.sharedNotes ?? []).filter((n) => n.id !== noteId) }
          : t,
      ),
    }));
    setDigest((prev) =>
      prev
        ? {
            ...prev,
            extractedTests: prev.extractedTests.map((t) =>
              t.id === testId
                ? { ...t, sharedNotes: (t.sharedNotes ?? []).filter((n) => n.id !== noteId) }
                : t,
            ),
          }
        : prev,
    );
  };

  const handleGenerateInlineStudyPlan = async (test: SchoolTest) => {
    if (!ownerPin.token) {
      showToast(
        tr(lang, 'AI właściciela zablokowane', 'Owner AI locked'),
        tr(
          lang,
          'Odblokuj AI właściciela na Starcie lub w Ustawieniach, aby podzielić materiał.',
          'Unlock Owner AI on Home or Settings to break down topics.',
        ),
      );
      return;
    }
    setGeneratingStudyTestId(test.id);
    try {
      const leadDays = getTestLeadDays(test, settings.majorTestLeadDays, settings.quizLeadDays);
      const res = await fetch('/api/ai/study-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerPin.token}`,
        },
        body: JSON.stringify({
          test,
          today: todayYmd,
          leadDays,
          dailyStudyMinutes: settings.dailyStudyMinutes,
        }),
      });
      const payload = (await res.json()) as { studyPlan?: StudyPlan; error?: string };
      if (res.status === 403) {
        setOwnerPin((prev) => ({ ...prev, token: null }));
      }
      if (!res.ok || !payload.studyPlan) {
        throw new Error(
          payload.error ||
            tr(lang, 'Nie udało się podzielić materiału.', 'Could not generate study breakdown.'),
        );
      }
      setStudyPlans((prev) => ({ ...prev, [test.id]: payload.studyPlan! }));
    } catch (err) {
      showToast(
        tr(lang, 'Błąd podziału nauki', 'Study breakdown failed'),
        err instanceof Error
          ? err.message
          : tr(
              lang,
              'Nie udało się teraz podzielić tego sprawdzianu.',
              'Could not break down this test right now.',
            ),
      );
    } finally {
      setGeneratingStudyTestId(null);
    }
  };

  const handleSendPreviewNotification = (notif?: AppNotification) => {
    if (notif) {
      fireBrowserOrInAppAlert(notif.title, notif.body);
    } else {
      fireBrowserOrInAppAlert(
        tr(lang, 'Przypomnienie po lekcjach', 'School Dismissal Reminder'),
        tr(
          lang,
          'Właśnie skończyłeś lekcje i mijasz dziś sklep — sprawdź listę potrzebnych rzeczy.',
          'You just finished classes and walk past Shopping Centre today — check your supply errands.',
        ),
      );
    }
  };

  const handlePreviewTaskAlert = (task: DerivedSmartTask) => {
    fireBrowserOrInAppAlert(
      task.placeName
        ? tr(
            lang,
            `Przypomnienie (${task.triggerTime}) — ${task.placeName}`,
            `Reminder (${task.triggerTime}) — ${task.placeName}`,
          )
        : tr(
            lang,
            `Reguła (${task.triggerTime}) — ${task.ruleName}`,
            `Rule (${task.triggerTime}) — ${task.ruleName}`,
          ),
      `${task.title}. ${task.reason}`,
    );
  };


  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) return;
    if (
      activePage === 5 ||
      activeLessonNoteSlot ||
      arcadeOpen ||
      studyDecoyOpen ||
      alertsOpen ||
      messagesSheetOpen ||
      quickActionSheetOpen ||
      quickAddSheetOpen ||
      importModalOpen ||
      pendingLibrusReview ||
      sharePackPayload ||
      incomingSharePack ||
      pasteDropOpen ||
      activeNotesTestId ||
      aiCatchUpModal.open ||
      questCaptureModal.open
    ) {
      touchStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    const ignore = Boolean(
      target?.closest('input, textarea, select, [data-no-swipe="true"]'),
    );
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      ignore,
    };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore || activePage === 5 || e.changedTouches.length !== 1) return;

    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;

    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.45) {
      if (dx < 0 && activePage < 4) {
        setActivePage((p) => (p + 1) as PageIndex);
      } else if (dx > 0 && activePage > 0) {
        setActivePage((p) => (p - 1) as PageIndex);
      }
    }
  };

  // Study Suite persistence handlers (stored inside workspace -> auto-included in Drive Personal Sync)
  const handleSaveFlashcardDecks = (decks: FlashcardDeck[]) => {
    updateWorkspace((prev) => ({ ...prev, flashcardDecks: decks }));
  };

  const handleSaveGrades = (grades: GradeEntry[]) => {
    updateWorkspace((prev) => ({ ...prev, grades }));
  };

  const handleSaveGradeTargets = (subjectGradeTargets: Record<string, number>) => {
    updateWorkspace((prev) => ({ ...prev, subjectGradeTargets }));
  };

  const handleSaveAttendance = (attendance: AttendanceSubjectRecord[]) => {
    updateWorkspace((prev) => ({ ...prev, attendance }));
  };

  const handleLogFocusSession = (entry: Omit<FocusSessionLog, 'id' | 'completedAt'>) => {
    const created: FocusSessionLog = {
      ...entry,
      id: `focus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      completedAt: new Date().toISOString(),
    };
    updateWorkspace((prev) => ({
      ...prev,
      focusLogs: [created, ...(prev.focusLogs ?? [])].slice(0, 300),
    }));
  };

  const handleSaveWeeklyReview = (entry: WeeklyReviewEntry) => {
    updateWorkspace((prev) => {
      const existing = prev.weeklyReviews ?? [];
      const filtered = existing.filter((r) => r.weekStart !== entry.weekStart);
      return { ...prev, weeklyReviews: [entry, ...filtered].slice(0, 52) };
    });
  };

  const handleSaveSubjectNotes = (subjectNotes: SubjectNote[]) => {
    updateWorkspace((prev) => ({ ...prev, subjectNotes }));
  };

  const handleSaveExamSyllabi = (examSyllabi: ExamSyllabusTopic[]) => {
    updateWorkspace((prev) => ({ ...prev, examSyllabi }));
  };

  const handleSaveMistakeLogs = (mistakeLogs: MistakeLogEntry[]) => {
    updateWorkspace((prev) => ({ ...prev, mistakeLogs }));
  };

  const handleSaveProjects = (projects: SchoolProject[]) => {
    updateWorkspace((prev) => ({ ...prev, projects }));
  };

  const handleToggleProjectMilestone = (projectId: string, milestoneId: string) => {
    updateWorkspace((prev) => ({
      ...prev,
      projects: (prev.projects ?? []).map((p) =>
        p.id === projectId
          ? {
              ...p,
              milestones: p.milestones.map((m) =>
                m.id === milestoneId ? { ...m, completed: !m.completed } : m,
              ),
            }
          : p,
      ),
    }));
  };

  const handleSaveMajorExamProfile = (majorExamProfile: MajorExamProfile) => {
    updateWorkspace((prev) => ({ ...prev, majorExamProfile }));
  };

  const handleSaveHabits = (habits: DailyHabit[]) => {
    updateWorkspace((prev) => ({ ...prev, habits }));
  };

  const handleSaveCustomFormulas = (customFormulas: CustomFormula[]) => {
    updateWorkspace((prev) => ({ ...prev, customFormulas }));
  };

  const handleSaveBookmarkedFormulas = (bookmarkedFormulaIds: string[]) => {
    updateWorkspace((prev) => ({ ...prev, bookmarkedFormulaIds }));
  };

  const handleLaunchFocusFromToday = (ctx: FocusLaunchContext) => {
    setFocusLaunchContext(ctx);
    setStudySubTab('focus');
    setActivePage(2);
  };

  const handleCompleteFocusLinkedTask = (
    toggleType: 'homework' | 'study' | 'oneoff' | 'project-milestone',
    entityId: string,
  ) => {
    if (toggleType === 'homework') handleToggleHomework(entityId);
    else if (toggleType === 'study') handleToggleStudyDay(entityId);
    else if (toggleType === 'oneoff') handleToggleOneOffTask(entityId);
    else if (toggleType === 'project-milestone') {
      const [projectId, milestoneId] = entityId.split('::');
      if (projectId && milestoneId) {
        handleToggleProjectMilestone(projectId, milestoneId);
      }
    }
  };

  const clearShareHash = () => {
    if (window.location.hash.includes('#share=')) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
  };

  const handleImportSharedPack = (payload: SharedPackPayload) => {
    if (payload.kind === 'flashcards') {
      const newDeck: FlashcardDeck = {
        id: `deck-${Date.now()}`,
        title: payload.title,
        subject: payload.subject,
        updatedAt: new Date().toISOString(),
        cards: payload.cards.map((c, idx) => ({
          id: `fc-${Date.now()}-${idx}`,
          front: c.f,
          back: c.b,
          easeFactor: 2.5,
          intervalDays: 0,
          repetitions: 0,
          nextReviewDate: todayYmd,
        })),
      };
      updateWorkspace((prev) => ({
        ...prev,
        flashcardDecks: [newDeck, ...(prev.flashcardDecks ?? [])],
      }));
      setStudySubTab('flashcards');
      setActivePage(2);
      showToast(
        tr(lang, 'Zestaw fiszek zaimportowany', 'Flashcard Deck Imported'),
        `${payload.title} (${payload.cards.length})`,
      );
    } else if (payload.kind === 'exam-notes') {
      const nowIso = new Date().toISOString();
      const importedNotes: ExamSharedNote[] = payload.notes.map((text, idx) => ({
        id: `note-${Date.now()}-${idx}`,
        text,
        author: tr(lang, 'Udostępnione (QR)', 'Shared (QR)'),
        updatedAt: nowIso,
      }));
      const existingMatch = (workspace?.tests ?? []).find(
        (t) =>
          t.date === payload.date &&
          t.subject.toLowerCase() === payload.subject.toLowerCase(),
      );
      const targetTestId = existingMatch ? existingMatch.id : `test-qr-${Date.now()}`;
      updateWorkspace((prev) => {
        const match = prev.tests.find(
          (t) =>
            t.id === targetTestId ||
            (t.date === payload.date &&
              t.subject.toLowerCase() === payload.subject.toLowerCase()),
        );
        if (match) {
          return {
            ...prev,
            tests: prev.tests.map((t) =>
              t.id === match.id
                ? { ...t, sharedNotes: [...(t.sharedNotes ?? []), ...importedNotes] }
                : t,
            ),
          };
        }
        const created: SchoolTest = {
          id: targetTestId,
          date: payload.date,
          subject: payload.subject,
          category: payload.category || tr(lang, 'Sprawdzian', 'Exam'),
          title: payload.title,
          description: payload.notes.join('\n'),
          teacher: '',
          source: 'manual',
          sharedNotes: importedNotes,
        };
        return { ...prev, tests: [...prev.tests, created] };
      });
      setActiveNotesTestId(targetTestId);
    } else if (payload.kind === 'lesson-note') {
      const nowIso = new Date().toISOString();
      const importedNote: SubjectNote = {
        id: `note-qr-${Date.now()}`,
        noteKind: 'lesson',
        subject: payload.subject,
        title: payload.title,
        content: payload.content,
        lessonDate: payload.lessonDate,
        lessonNumber: payload.lessonNumber,
        teacher: payload.teacher,
        room: payload.room,
        updatedAt: nowIso,
      };
      updateWorkspace((prev) => {
        const existing = prev.subjectNotes ?? [];
        const dup = existing.some(
          (n) =>
            n.noteKind === 'lesson' &&
            n.lessonDate === importedNote.lessonDate &&
            n.subject.toLowerCase() === importedNote.subject.toLowerCase() &&
            n.title.toLowerCase() === importedNote.title.toLowerCase(),
        );
        return {
          ...prev,
          subjectNotes: dup
            ? existing.map((n) =>
                n.noteKind === 'lesson' &&
                n.lessonDate === importedNote.lessonDate &&
                n.subject.toLowerCase() === importedNote.subject.toLowerCase() &&
                n.title.toLowerCase() === importedNote.title.toLowerCase()
                  ? { ...n, content: importedNote.content, updatedAt: nowIso }
                  : n,
              )
            : [importedNote, ...existing],
        };
      });
      setStudySubTab('notebooks');
      setActivePage(2);
      showToast(
        tr(lang, 'Notatka z lekcji zapisana', 'Lesson Note Imported'),
        `${payload.subject} · ${payload.title}`,
      );
    } else if (payload.kind === 'exam-bundle') {
      const nowIso = new Date().toISOString();
      const importedNotes: ExamSharedNote[] = payload.notes.map((text, idx) => ({
        id: `note-${Date.now()}-${idx}`,
        text,
        author: tr(lang, 'Pakiet klasy (QR)', 'Class Bundle (QR)'),
        updatedAt: nowIso,
      }));
      const existingMatch = (workspace?.tests ?? []).find(
        (t) =>
          t.date === payload.date &&
          t.subject.toLowerCase() === payload.subject.toLowerCase(),
      );
      const targetTestId = existingMatch ? existingMatch.id : `test-bundle-${Date.now()}`;
      updateWorkspace((prev) => {
        const match = prev.tests.find(
          (t) =>
            t.id === targetTestId ||
            (t.date === payload.date &&
              t.subject.toLowerCase() === payload.subject.toLowerCase()),
        );
        const nextTests = match
          ? prev.tests.map((t) => {
              if (t.id !== match.id) return t;
              const existingTexts = new Set(
                (t.sharedNotes ?? []).map((n) => n.text.trim().toLowerCase()),
              );
              const fresh = importedNotes.filter(
                (n) => !existingTexts.has(n.text.trim().toLowerCase()),
              );
              return { ...t, sharedNotes: [...(t.sharedNotes ?? []), ...fresh] };
            })
          : [
              ...prev.tests,
              {
                id: targetTestId,
                date: payload.date,
                subject: payload.subject,
                category: payload.category || tr(lang, 'Sprawdzian', 'Exam'),
                title: payload.title,
                description: payload.notes.join('\n'),
                teacher: '',
                source: 'manual' as const,
                sharedNotes: importedNotes,
              },
            ];

        const prevSyllabi = prev.examSyllabi ?? [];
        const existingTopics = new Set(
          prevSyllabi
            .filter((s) => s.linkedTestId === targetTestId)
            .map((s) => s.title.trim().toLowerCase()),
        );
        const freshTopics: ExamSyllabusTopic[] = (payload.syllabus ?? [])
          .filter((title) => !existingTopics.has(title.trim().toLowerCase()))
          .map((title, idx) => ({
            id: `syl-qr-${Date.now()}-${idx}`,
            subject: payload.subject,
            linkedTestId: targetTestId,
            title,
            done: false,
            confidence: 'low',
          }));

        let nextDecks = prev.flashcardDecks ?? [];
        if (payload.cards && payload.cards.length > 0) {
          const bundleDeck: FlashcardDeck = {
            id: `deck-bundle-${Date.now()}`,
            title: `${payload.title} (${tr(lang, 'Pakiet QR', 'QR Bundle')})`,
            subject: payload.subject,
            linkedTestId: targetTestId,
            updatedAt: nowIso,
            cards: payload.cards.map((c, idx) => ({
              id: `fc-b-${Date.now()}-${idx}`,
              front: c.f,
              back: c.b,
              easeFactor: 2.5,
              intervalDays: 0,
              repetitions: 0,
              nextReviewDate: todayYmd,
            })),
          };
          nextDecks = [bundleDeck, ...nextDecks];
        }

        return {
          ...prev,
          tests: nextTests,
          examSyllabi: [...prevSyllabi, ...freshTopics],
          flashcardDecks: nextDecks,
        };
      });
      setActiveNotesTestId(targetTestId);
      showToast(
        tr(lang, 'Pakiet sprawdzianu zaimportowany', 'Exam Bundle Imported'),
        `${payload.subject}: ${payload.title}`,
      );
    } else if (payload.kind === 'timetable-week') {
      const monday = getMondayYmd(payload.weekStart || todayYmd);
      const importedSlots: LessonSlot[] = payload.lessons.map((l, idx) => ({
        id: `qr-lesson-${l.dow}-${l.n}-${Date.now()}-${idx}`,
        dayOfWeek: l.dow,
        date: l.d || addDaysYmd(monday, l.dow - 1),
        lessonNumber: l.n,
        startTime: l.s,
        endTime: l.e,
        subject: l.sub,
        room: l.r ?? '',
        teacher: l.t ?? '',
        isCancelled: l.c === 1 ? true : undefined,
        isSubstitution: l.u === 1 ? true : undefined,
        note: l.note,
      }));
      const touchedDays = new Set(importedSlots.map((s) => s.dayOfWeek));
      updateWorkspace((prev) => ({
        ...prev,
        weekStart: monday,
        timetable: [
          ...prev.timetable.filter((s) => !touchedDays.has(s.dayOfWeek)),
          ...importedSlots,
        ].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.lessonNumber - b.lessonNumber),
      }));
      setScheduleSubView('week');
      setActivePage(1);
      showToast(
        tr(lang, 'Plan tygodnia zaimportowany', 'Weekly Timetable Imported'),
        tr(
          lang,
          `Wczytano ${importedSlots.length} lekcji na tydzień od ${monday}.`,
          `Loaded ${importedSlots.length} lessons for week of ${monday}.`,
        ),
      );
    }
    setIncomingSharePack(null);
    setPasteDropOpen(false);
    clearShareHash();
  };

  const handleSaveOralTrackers = (oralTrackers: Record<string, OralTrackerRecord>) => {
    updateWorkspace((prev) => ({ ...prev, oralTrackers }));
  };

  const handleCreateFlashcardsFromNote = (
    subject: string,
    title: string,
    pairs: Array<{ front: string; back: string }>,
    linkedTestId?: string,
  ) => {
    if (pairs.length === 0) return;
    const nowIso = new Date().toISOString();
    const newDeck: FlashcardDeck = {
      id: `deck-note-${Date.now()}`,
      title: `${title} (${tr(lang, 'z notatki', 'from note')})`,
      subject,
      linkedTestId,
      updatedAt: nowIso,
      cards: pairs.map((p, idx) => ({
        id: `fc-n-${Date.now()}-${idx}`,
        front: p.front,
        back: p.back,
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        nextReviewDate: todayYmd,
      })),
    };
    updateWorkspace((prev) => ({
      ...prev,
      flashcardDecks: [newDeck, ...(prev.flashcardDecks ?? [])],
    }));
    showToast(
      tr(lang, 'Fiszki utworzone z notatki', 'Flashcards Created from Note'),
      tr(
        lang,
        `Dodano zestaw „${title}” (${pairs.length} fiszek) do Nauki → Fiszki.`,
        `Added "${title}" (${pairs.length} cards) to Study → Flashcards.`,
      ),
    );
  };

  const handleApplyRevisionTasks = (tasks: OneOffTask[]) => {
    updateWorkspace((prev) => {
      const kept = prev.oneOffTasks.filter(
        (t) => t.sourceTag !== 'revision-plan' || t.completed,
      );
      return {
        ...prev,
        oneOffTasks: [...tasks, ...kept],
      };
    });
    if (tasks.length > 0) {
      showToast(
        tr(lang, 'Plan powtórek dodany do Dziś', 'Revision Plan Added to Today'),
        tr(
          lang,
          `Zaplanowano ${tasks.length} sesji powtórek w Twoim dziennym planie.`,
          `Scheduled ${tasks.length} revision sessions across your upcoming afternoons.`,
        ),
      );
    }
  };

  const handleClearRevisionTasks = () => {
    updateWorkspace((prev) => ({
      ...prev,
      oneOffTasks: prev.oneOffTasks.filter((t) => t.sourceTag !== 'revision-plan'),
    }));
  };

  const handleUpdateTestPhotoIds = (testId: string, photoIds: string[]) => {
    updateWorkspace((prev) => ({
      ...prev,
      tests: prev.tests.map((t) => (t.id === testId ? { ...t, photoIds } : t)),
    }));
  };

  const handleSaveTeacherNotes = (teacherNotes: Record<string, string>) => {
    updateWorkspace((prev) => ({ ...prev, teacherNotes }));
  };

  const stealthSettings: StealthArcadeSettings = useMemo(
    () => ({
      disguiseMode: settings.stealthArcade?.disguiseMode ?? false,
      soundEnabled: settings.stealthArcade?.soundEnabled ?? false,
      hideTargetPage: settings.stealthArcade?.hideTargetPage ?? 0,
      bossKeyCode: settings.stealthArcade?.bossKeyCode ?? 'Escape',
    }),
    [settings.stealthArcade],
  );

  const handleInstantHideArcade = useCallback(() => {
    setArcadeOpen(false);
    if (stealthSettings.hideTargetPage === 'decoy') {
      setStudyDecoyOpen(true);
    } else {
      setStudyDecoyOpen(false);
      setActivePage(stealthSettings.hideTargetPage);
    }
  }, [stealthSettings.hideTargetPage]);

  const handleBrandTap = () => {
    const now = Date.now();
    const prev = logoTapRef.current;
    if (now - prev.lastAt <= 2200) {
      const nextCount = prev.count + 1;
      if (nextCount >= 5) {
        logoTapRef.current = { count: 0, lastAt: 0 };
        setArcadeOpen((open) => !open);
        return;
      }
      logoTapRef.current = { count: nextCount, lastAt: now };
    } else {
      logoTapRef.current = { count: 1, lastAt: now };
    }
    setActivePage(0);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const keyLower = e.key.toLowerCase();
      const isGKey = e.code === 'KeyG' || keyLower === 'g';
      const isHKey = e.code === 'KeyH' || keyLower === 'h';
      const isF9 = e.key === 'F9' || e.code === 'F9';
      const isCtrlShiftG = (e.ctrlKey || e.metaKey) && e.shiftKey && isGKey;
      const isAltShiftG = e.altKey && e.shiftKey && isGKey;
      const isAltG = e.altKey && !e.metaKey && !e.ctrlKey && isGKey;

      if (arcadeOpen) {
        const isEsc = e.key === 'Escape' || e.code === 'Escape';
        const isShiftH =
          stealthSettings.bossKeyCode === 'Shift+H' && e.shiftKey && isHKey;
        const isBackquote =
          stealthSettings.bossKeyCode === 'Backquote' &&
          (e.code === 'Backquote' || e.key === '`' || e.key === '~');
        if (isEsc || isF9 || isShiftH || isBackquote || isCtrlShiftG || isAltShiftG || isAltG) {
          e.preventDefault();
          e.stopPropagation();
          setArcadeOpen(false);
          if (stealthSettings.hideTargetPage === 'decoy') {
            setStudyDecoyOpen(true);
          } else {
            setStudyDecoyOpen(false);
            setActivePage(stealthSettings.hideTargetPage);
          }
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTypingField = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );

      if (isF9 || isAltShiftG || isCtrlShiftG || (!isTypingField && isAltG)) {
        e.preventDefault();
        e.stopPropagation();
        setStudyDecoyOpen(false);
        setArcadeOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [arcadeOpen, stealthSettings.bossKeyCode, stealthSettings.hideTargetPage]);

  const navItems: Array<{
    index: PageIndex;
    label: string;
    icon: typeof CalendarCheck2;
    count?: number;
  }> = [
    { index: 0, label: tr(lang, 'Dziś', 'Today'), icon: CalendarCheck2, count: pendingTodayCount },
    { index: 1, label: tr(lang, 'Plan', 'Schedule'), icon: CalendarDays },
    { index: 2, label: tr(lang, 'Nauka', 'Study'), icon: BookOpenCheck },
    { index: 3, label: tr(lang, 'Plecak', 'Bag'), icon: Backpack },
    { index: 4, label: tr(lang, 'Książki', 'Books'), icon: BookMarked },
  ];

  const uniqueBookSubjects = useMemo(() => {
    const set = new Set<string>();
    (workspace?.timetable ?? []).forEach((l) => (l.subject || '').trim() && set.add((l.subject || '').trim()));
    mergedTests.forEach((t) => (t.subject || '').trim() && set.add((t.subject || '').trim()));
    (workspace?.homework ?? []).forEach((h) => (h.subject || '').trim() && set.add((h.subject || '').trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [workspace?.timetable, mergedTests, workspace?.homework]);

  const handleToggleTheme = () => {
    handleUpdateSettings({ theme: theme === 'dark' ? 'light' : 'dark' });
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-50">
      <OfflineIndicator lang={lang} />

      {/* Desktop 3-Zone Top Header (56px) */}
      <header className="hidden lg:flex h-14 shrink-0 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-b border-slate-200 dark:border-zinc-800 px-6 items-center justify-between gap-6 z-30">
        <button
          type="button"
          onClick={handleBrandTap}
          className="select-none touch-manipulation text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap shrink-0 transition-colors"
        >
          DayBell
        </button>

        <nav aria-label={tr(lang, 'Główne strony', 'Main pages')} className="flex items-center gap-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.index;
            return (
              <button
                key={item.index}
                type="button"
                onClick={() => setActivePage(item.index)}
                className={`inline-flex items-center gap-2 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'text-blue-600 dark:text-blue-400 border-blue-600 dark:border-blue-400'
                    : 'text-slate-500 dark:text-zinc-400 border-transparent hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-500">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={
              theme === 'dark'
                ? tr(lang, 'Przełącz na jasny motyw', 'Switch to light theme')
                : tr(lang, 'Przełącz na ciemny motyw', 'Switch to dark theme')
            }
            className="h-10 w-10 inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setMessagesSheetOpen(true)}
            aria-label={tr(lang, 'Otwórz wiadomości i ogłoszenia', 'Open messages and notices')}
            className="relative h-10 px-3 inline-flex items-center gap-1.5 rounded-xl text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <Mail className="h-4 w-4" />
            {unreadMessagesCount > 0 && (
              <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {unreadMessagesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAlertsOpen(true)}
            aria-label={tr(lang, 'Otwórz centrum alertów', 'Open alert center')}
            className="relative h-10 px-3 inline-flex items-center gap-1.5 rounded-xl text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <Bell className="h-4 w-4" />
            {unreadAlertsCount > 0 && (
              <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleSettingsPage}
            aria-label={tr(lang, 'Ustawienia', 'Settings')}
            aria-pressed={activePage === 5}
            title={tr(lang, 'Ustawienia', 'Settings')}
            className={`h-10 w-10 inline-flex items-center justify-center rounded-xl transition-colors ${
              activePage === 5
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-900'
            }`}
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setQuickActionSheetOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{tr(lang, 'Dodaj', 'Add')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Slim Top Header (48px) */}
      <header className="flex lg:hidden h-12 shrink-0 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-b border-slate-200 dark:border-zinc-800 px-3 items-center justify-between gap-2 z-30">
        <button
          type="button"
          onClick={handleBrandTap}
          className="select-none touch-manipulation text-base font-bold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0"
        >
          DayBell
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={
              theme === 'dark'
                ? tr(lang, 'Przełącz na jasny motyw', 'Switch to light theme')
                : tr(lang, 'Przełącz na ciemny motyw', 'Switch to dark theme')
            }
            className="h-10 w-10 inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setMessagesSheetOpen(true)}
            aria-label={tr(lang, 'Otwórz wiadomości i ogłoszenia', 'Open messages and notices')}
            className="h-10 min-w-[40px] px-1.5 inline-flex items-center justify-center gap-1 rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <Mail className="h-4 w-4" />
            {unreadMessagesCount > 0 && (
              <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {unreadMessagesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAlertsOpen(true)}
            aria-label={tr(lang, 'Otwórz centrum alertów', 'Open alert center')}
            className="h-10 min-w-[40px] px-1.5 inline-flex items-center justify-center gap-1 rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <Bell className="h-4 w-4" />
            {unreadAlertsCount > 0 && (
              <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleSettingsPage}
            aria-label={tr(lang, 'Ustawienia', 'Settings')}
            aria-pressed={activePage === 5}
            className={`h-10 w-10 inline-flex items-center justify-center rounded-xl transition-colors ${
              activePage === 5
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900'
            }`}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Active Page Viewport */}
      <main
        className="flex-1 min-h-0 w-full overflow-hidden relative bg-slate-50 dark:bg-zinc-950"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div key={activePage} className="h-full w-full overflow-hidden page-enter">
          {activePage === 0 && (
            <MomentShortsPage
              isActivePage={activePage === 0}
              todayYmd={todayYmd}
              selectedDate={feedDate}
              onSelectDate={setFeedDate}
              timetable={workspace?.timetable ?? []}
              tests={mergedTests}
              classifiedTests={classifiedTests}
              homework={workspace?.homework ?? []}
              commutePlaces={workspace?.commutePlaces ?? []}
              oneOffTasks={workspace?.oneOffTasks ?? []}
              exemptions={workspace?.exemptions ?? []}
              smartRules={workspace?.smartRules ?? []}
              derivedTasks={derivedTasks}
              subjectKits={subjectKits}
              extractedPackingItems={digest?.extractedPackingItems ?? []}
              customPackingItems={customItems}
              checkedPackIds={checkedIds}
              completedStudyIds={completedStudyIds}
              studyPlans={studyPlans}
              generatingStudyTestId={generatingStudyTestId}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onTogglePackItem={handleToggleChecked}
              onToggleSmartTask={handleToggleSmartTask}
              onToggleOneOffTask={handleToggleOneOffTask}
              onToggleHomework={handleToggleHomework}
              onToggleStudyDay={handleToggleStudyDay}
              onDeleteHomework={handleDeleteHomework}
              onDeleteTest={handleDeleteTest}
              onOpenExamNotes={(test) => setActiveNotesTestId(test.id)}
              onGenerateInlineStudyPlan={(test) => void handleGenerateInlineStudyPlan(test)}
              onPreviewTaskAlert={handlePreviewTaskAlert}
              onOpenQuickAddSheet={() => setQuickActionSheetOpen(true)}
              onOpenImportModal={() => setImportModalOpen(true)}
              onGoToBag={() => setActivePage(3)}
              onLoadExampleWeek={handleLoadExampleWeek}
              onClearExampleSchedule={handleClearExampleSchedule}
              isExampleWorkspace={isExampleWorkspace}
              hasWorkspace={Boolean(workspace)}
              ownerAiUnlocked={Boolean(ownerPin.token)}
              recentSyncDiff={recentSyncDiff}
              onDismissSyncDiff={() => setRecentSyncDiff(null)}
              onOpenLibrusSyncSettings={openLibrusAutoSyncSettings}
              messages={workspace?.messages ?? []}
              onToggleMessageRead={handleToggleMessageRead}
              onToggleMessageDismissed={handleToggleMessageDismissed}
              onConvertMessage={handleConvertMessageToDraft}
              onOpenInbox={() => setMessagesSheetOpen(true)}
              onOpenQuestCapture={openQuestCapture}
              onUpdateOptionalDecision={handleUpdateOptionalDecision}
              projects={workspace?.projects ?? []}
              onToggleProjectMilestone={handleToggleProjectMilestone}
              onLaunchFocus={handleLaunchFocusFromToday}
              luckyNumber={workspace?.luckyNumber ?? null}
              subjectNotes={workspace?.subjectNotes ?? []}
              grades={workspace?.grades ?? []}
              oralTrackers={workspace?.oralTrackers ?? {}}
              onOpenLessonNote={(lesson) => setActiveLessonNoteSlot(lesson)}
              onOpenOralRadar={() => {
                setStudySubTab('radar');
                setActivePage(2);
              }}
            />
          )}

          {activePage === 1 && (
            <CalendarPage
              key={scheduleNavSeq}
              todayYmd={todayYmd}
              weekStartYmd={workspace?.weekStart ?? defaultWeekStart}
              timetable={workspace?.timetable ?? []}
              tests={mergedTests}
              homework={workspace?.homework ?? []}
              messages={workspace?.messages ?? []}
              commutePlaces={workspace?.commutePlaces ?? []}
              oneOffTasks={workspace?.oneOffTasks ?? []}
              exemptions={workspace?.exemptions ?? []}
              derivedTasks={derivedTasks}
              digest={digest}
              lastAiCatchUpDigest={lastAiCatchUpDigest}
              analyzingMessages={analyzing}
              aiMessagesError={aiError}
              ownerAiUnlocked={Boolean(ownerPin.token)}
              settings={settings}
              initialSubView={scheduleSubView}
              initialOpenLessonComposer={scheduleOpenLessonComposer}
              onChangeSubView={setScheduleSubView}
              onUpdateSettings={handleUpdateSettings}
              onUpdateTimetable={(lessons: LessonSlot[]) =>
                updateWorkspace((prev) => ({ ...prev, timetable: lessons }))
              }
              onOpenDayInShorts={(date) => {
                setFeedDate(date);
                setActivePage(0);
              }}
              onOpenQuickAddSheet={() => setQuickActionSheetOpen(true)}
              onOpenExamNotes={(test) => setActiveNotesTestId(test.id)}
              onToggleHomework={handleToggleHomework}
              onDeleteTest={handleDeleteTest}
              onDeleteHomework={handleDeleteHomework}
              onDeleteOneOff={(taskId) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  oneOffTasks: prev.oneOffTasks.filter((t) => t.id !== taskId),
                }))
              }
              onDeleteExemption={(exId) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  exemptions: prev.exemptions.filter((e) => e.id !== exId),
                }))
              }
              onRunMessagesAnalysis={() => {
                if (workspace) void runAnalysisForWorkspace(workspace);
              }}
              onAddManualMessage={handleAddManualMessage}
              onToggleMessageRead={handleToggleMessageRead}
              onToggleMessageDismissed={handleToggleMessageDismissed}
              onMarkAllMessagesRead={handleMarkAllMessagesRead}
              onConvertMessage={handleConvertMessageToDraft}
              onOpenAiCatchUpPaste={handleOpenAiCatchUpPaste}
              onOpenLastAiSummary={handleOpenLastAiSummary}
              onOpenQuestCapture={openQuestCapture}
              onUpdateOptionalDecision={handleUpdateOptionalDecision}
              onToggleItemOptional={handleToggleItemOptional}
              projects={workspace?.projects ?? []}
              onSaveProjects={handleSaveProjects}
              onLaunchFocus={handleLaunchFocusFromToday}
              teacherNotes={workspace?.teacherNotes ?? {}}
              onSaveTeacherNotes={handleSaveTeacherNotes}
              subjectNotes={workspace?.subjectNotes ?? []}
              examSyllabi={workspace?.examSyllabi ?? []}
              flashcardDecks={workspace?.flashcardDecks ?? []}
              onOpenLessonNote={(lesson) => setActiveLessonNoteSlot(lesson)}
              onSharePack={setSharePackPayload}
              onOpenPasteDrop={() => setPasteDropOpen(true)}
            />
          )}

          {activePage === 2 && (
            <div className="h-full w-full overflow-y-auto overscroll-contain">
              <StudyHubPage
                lang={lang}
                todayYmd={todayYmd}
                weekStartYmd={workspace?.weekStart ?? defaultWeekStart}
                activeSubTab={studySubTab}
                onChangeSubTab={setStudySubTab}
                timetable={workspace?.timetable ?? []}
                tests={mergedTests}
                homework={workspace?.homework ?? []}
                oneOffTasks={workspace?.oneOffTasks ?? []}
                flashcardDecks={workspace?.flashcardDecks ?? []}
                mistakeLogs={workspace?.mistakeLogs ?? []}
                subjectNotes={workspace?.subjectNotes ?? []}
                examSyllabi={workspace?.examSyllabi ?? []}
                customFormulas={workspace?.customFormulas ?? []}
                bookmarkedFormulaIds={workspace?.bookmarkedFormulaIds ?? []}
                majorExamProfile={workspace?.majorExamProfile}
                habits={workspace?.habits ?? []}
                grades={workspace?.grades ?? []}
                subjectGradeTargets={workspace?.subjectGradeTargets ?? {}}
                attendance={workspace?.attendance ?? []}
                focusLogs={workspace?.focusLogs ?? []}
                weeklyReviews={workspace?.weeklyReviews ?? []}
                focusLaunchContext={focusLaunchContext}
                onClearFocusLaunchContext={() => setFocusLaunchContext(null)}
                onLaunchFocus={handleLaunchFocusFromToday}
                onLogFocusSession={handleLogFocusSession}
                onCompleteLinkedTask={handleCompleteFocusLinkedTask}
                onSaveDecks={handleSaveFlashcardDecks}
                onSaveMistakeLogs={handleSaveMistakeLogs}
                onSaveSubjectNotes={handleSaveSubjectNotes}
                onSaveExamSyllabi={handleSaveExamSyllabi}
                onSaveCustomFormulas={handleSaveCustomFormulas}
                onSaveBookmarkedFormulas={handleSaveBookmarkedFormulas}
                onSaveMajorExamProfile={handleSaveMajorExamProfile}
                onSaveHabits={handleSaveHabits}
                onSaveGrades={handleSaveGrades}
                onSaveGradeTargets={handleSaveGradeTargets}
                onSaveAttendance={handleSaveAttendance}
                onSaveWeeklyReview={handleSaveWeeklyReview}
                onSharePack={setSharePackPayload}
                onOpenLibrusSyncSettings={openLibrusAutoSyncSettings}
                voivodeship={settings.voivodeship ?? 'mazowieckie'}
                onChangeVoivodeship={(v) => handleUpdateSettings({ voivodeship: v })}
                personalBlocks={settings.personalTimeBlocks ?? []}
                onApplyRevisionTasks={handleApplyRevisionTasks}
                onClearRevisionTasks={handleClearRevisionTasks}
                oralTrackers={workspace?.oralTrackers ?? {}}
                luckyNumber={workspace?.luckyNumber ?? null}
                diaryNumber={settings.diaryNumber}
                onSaveOralTrackers={handleSaveOralTrackers}
                onCreateFlashcardsFromNote={handleCreateFlashcardsFromNote}
                onOpenPasteDrop={() => setPasteDropOpen(true)}
                ownerAiToken={ownerPin.token}
                speedrunLaunchRequest={speedrunLaunchRequest}
                onConsumeSpeedrunLaunch={() => setSpeedrunLaunchRequest(null)}
                onLaunchSpeedrun={handleLaunchSpeedrun}
                liveClassTimer={liveClassTimer}
                onStartManualClassTimer={handleStartManualClassTimer}
                onShowClassTimerOverlay={handleShowClassTimerOverlay}
                onOpenDayInToday={(date) => {
                  setFeedDate(date);
                  setActivePage(0);
                }}
              />
            </div>
          )}

          {activePage === 3 && (
            <BagPage
              todayYmd={todayYmd}
              timetable={workspace?.timetable ?? []}
              tests={mergedTests}
              homework={workspace?.homework ?? []}
              exemptions={workspace?.exemptions ?? []}
              smartRules={workspace?.smartRules ?? []}
              subjectKits={subjectKits}
              extractedPackingItems={digest?.extractedPackingItems ?? []}
              customPackingItems={customItems}
              checkedPackIds={checkedIds}
              settings={settings}
              onTogglePackItem={handleToggleChecked}
              onUpdateKits={setSubjectKits}
              onUpdateDailyEssentials={(items) => handleUpdateSettings({ dailyEssentials: items })}
              onOpenQuickAdd={() => setQuickActionSheetOpen(true)}
            />
          )}

          {activePage === 4 && (
            <div className="h-full w-full overflow-y-auto overscroll-contain">
              <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-28 sm:pb-12">
                <StudyBooksTab
                  lang={lang}
                  todayYmd={todayYmd}
                  subjects={uniqueBookSubjects}
                  timetable={workspace?.timetable ?? []}
                  exemptions={workspace?.exemptions ?? []}
                  notes={workspace?.subjectNotes ?? []}
                  liveClassTimer={liveClassTimer}
                  initialSubjectFilter={booksInitialSubject}
                  onConsumeInitialSubject={() => setBooksInitialSubject(null)}
                  onSaveNotes={handleSaveSubjectNotes}
                />
              </div>
            </div>
          )}

          {activePage === 5 && (
            <SettingsPage
              key={settingsNavSeq}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              browserPermission={browserPermission}
              onRequestBrowserPermission={() => void handleRequestBrowserPermission()}
              onSendPreviewNotification={() => handleSendPreviewNotification()}
              commutePlaces={workspace?.commutePlaces ?? []}
              smartRules={workspace?.smartRules ?? []}
              exemptions={workspace?.exemptions ?? []}
              onToggleRule={(ruleId) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  smartRules: prev.smartRules.map((r) =>
                    r.id === ruleId ? { ...r, enabled: !r.enabled } : r,
                  ),
                }))
              }
              onUpdateRule={(ruleId: string, patch: Partial<SmartRule>) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  smartRules: prev.smartRules.map((r) =>
                    r.id === ruleId ? { ...r, ...patch } : r,
                  ),
                }))
              }
              onDeleteRule={(ruleId) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  smartRules: prev.smartRules.filter((r) => r.id !== ruleId),
                }))
              }
              onDeleteExemption={(exId) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  exemptions: prev.exemptions.filter((e) => e.id !== exId),
                }))
              }
              onUpdatePlaceDays={(placeId: string, days: DayOfWeek[]) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  commutePlaces: prev.commutePlaces.map((p) =>
                    p.id === placeId ? { ...p, daysOfWeek: days } : p,
                  ),
                }))
              }
              onAddCommutePlace={(name: string, days: DayOfWeek[]) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  commutePlaces: [
                    ...prev.commutePlaces,
                    { id: `place-${Date.now()}`, name, daysOfWeek: days, when: 'after-school' },
                  ],
                }))
              }
              onDeleteCommutePlace={(placeId: string) =>
                updateWorkspace((prev) => ({
                  ...prev,
                  commutePlaces: prev.commutePlaces.filter((p) => p.id !== placeId),
                }))
              }
              timetable={workspace?.timetable ?? []}
              todayYmd={todayYmd}
              unreadMessagesCount={unreadMessagesCount}
              unreadAlertsCount={unreadAlertsCount}
              onOpenImportModal={() => setImportModalOpen(true)}
              onOpenMessagesSheet={() => setMessagesSheetOpen(true)}
              onOpenAlertsDrawer={() => setAlertsOpen(true)}
              isExampleWorkspace={isExampleWorkspace}
              onLoadExampleWeek={handleLoadExampleWeek}
              onClearExampleSchedule={handleClearExampleSchedule}
              onResetWorkspace={() => {
                setWorkspace(null);
                setDigest(null);
                setCheckedIds({});
                setCompletedSmartIds({});
                setCompletedStudyIds({});
                setStudyPlans({});
                setActivePage(0);
              }}
              ownerPin={ownerPin}
              onUnlockOwnerPin={handleUnlockOwnerPin}
              onSetupOwnerPin={handleSetupOwnerPin}
              onLockOwnerPin={handleLockOwnerPin}
              googleUser={googleUser}
              hasGoogleToken={Boolean(googleAccessToken)}
              googleSigningIn={googleSigningIn}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              personalLastSyncedAt={personalLastSyncedAt}
              personalStats={personalStats}
              onSavePersonalSync={handleSavePersonalSync}
              onLoadPersonalSync={handleLoadPersonalSync}
              classLink={classLink}
              onCreateSharedClass={handleCreateSharedClass}
              onJoinSharedClass={handleJoinSharedClass}
              onPullSharedClass={handlePullSharedClass}
              onPushSharedClass={handlePushSharedClass}
              onLeaveSharedClass={handleLeaveSharedClass}
              librusSyncSettings={librusSyncSettings}
              onUpdateLibrusSyncSettings={handleUpdateLibrusSyncSettings}
              librusServerStatus={librusServerStatus}
              librusSyncing={librusSyncing}
              librusLastDiff={librusLastDiff}
              librusSyncError={librusSyncError}
              onSyncEncryptedFeed={handleSyncEncryptedFeed}
              onSyncLiveServer={handleSyncLiveServer}
              onImportBookmarkletRaw={handleImportBookmarkletRaw}
              initialOpenLibrusSync={settingsOpenLibrusSync}
              discordSyncSettings={discordSyncSettings}
              onUpdateDiscordSyncSettings={handleUpdateDiscordSyncSettings}
              discordServerStatus={discordServerStatus}
              discordSyncing={discordSyncing}
              discordLastResults={discordLastResults}
              discordSyncError={discordSyncError}
              onSyncDiscordNow={handleSyncDiscordNow}
              onOpenQuestCapture={openQuestCapture}
              googleSchoolSettings={googleSchoolSyncSettings}
              onUpdateGoogleSchoolSettings={handleUpdateGoogleSchoolSettings}
              classroomCourses={classroomCourses}
              googleSchoolSyncing={googleSchoolSyncing}
              googleSchoolLastSummary={googleSchoolLastSummary}
              googleSchoolError={googleSchoolError}
              onSyncGoogleSchool={handleSyncGoogleSchool}
              onForceReconsentGoogle={handleForceReconsentGoogle}
              onOpenStealthArcade={() => setArcadeOpen(true)}
            />
          )}
        </div>
      </main>

      {/* Mobile Floating Thumb-Zone + Action Button */}
      <button
        type="button"
        onClick={() => setQuickActionSheetOpen(true)}
        aria-label={tr(lang, 'Dodaj nowy element', 'Quick add')}
        className="lg:hidden fixed right-4 bottom-20 z-30 h-14 w-14 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center transition-all"
      >
        <Plus className="h-6 w-6" />
      </button>

      {/* Mobile Bottom 5-Tab Bar (64px + safe area) */}
      <nav
        aria-label={tr(lang, 'Mobilna nawigacja', 'Mobile page switcher')}
        className="lg:hidden min-h-[64px] pb-safe shrink-0 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-t border-slate-200 dark:border-zinc-800 grid grid-cols-5 z-30"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.index;
          return (
            <button
              key={item.index}
              type="button"
              onClick={() => setActivePage(item.index)}
              className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {typeof item.count === 'number' && item.count > 0 && item.index === 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white font-mono text-[10px] leading-4 text-center tabular-nums">
                    {item.count}
                  </span>
                )}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Live in-app notification toast */}
      {toastAlert && (
        <div className="fixed bottom-24 lg:bottom-6 right-4 z-50 max-w-sm bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 shadow-xl flex items-start gap-3">
          <Bell className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
              {toastAlert.title}
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
              {toastAlert.body}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToastAlert(null)}
            aria-label={tr(lang, 'Zamknij powiadomienie', 'Close notification')}
            className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Slide-Up Quick Action Sheet (+ Button) */}
      <QuickActionSheet
        open={quickActionSheetOpen}
        onClose={() => setQuickActionSheetOpen(false)}
        lang={lang}
        onPickWizard={(kind) => openQuickAdd(kind)}
        onAddLesson={openLessonComposerInSchedule}
        onAddRoutineBlock={openRoutineInSchedule}
        onOpenImport={() => setImportModalOpen(true)}
        onOpenQuestCapture={openQuestCapture}
      />

      {/* Dedicated Import Modal (Librus JSON, Local Text, Owner AI Screenshot) */}
      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        lang={lang}
        todayYmd={todayYmd}
        weekStartYmd={workspace?.weekStart ?? defaultWeekStart}
        ownerPin={ownerPin}
        onUnlockOwnerPin={handleUnlockOwnerPin}
        onSetupOwnerPin={handleSetupOwnerPin}
        onLockOwnerPin={handleLockOwnerPin}
        onConfirmImport={(batch) => {
          handleConfirmImport(batch);
          setImportModalOpen(false);
        }}
        onOpenAutoSync={openLibrusAutoSyncSettings}
      />

      {/* Interactive Review Modal for Librus Auto-Sync / Live Pull / Bookmarklet */}
      <ImportReviewModal
        open={Boolean(pendingLibrusReview)}
        sourceLabel={pendingLibrusReview?.sourceLabel ?? 'Librus Sync'}
        batch={pendingLibrusReview?.batch ?? null}
        lang={lang}
        onClose={() => setPendingLibrusReview(null)}
        onConfirm={(reviewedBatch) => {
          if (!pendingLibrusReview) return;
          const reviewedPayload: LibrusSyncPayload = {
            ...pendingLibrusReview.payload,
            lessons: reviewedBatch.lessons,
            tests: reviewedBatch.tests,
            homework: reviewedBatch.homework,
            oneOffTasks: reviewedBatch.oneOffTasks ?? [],
            exemptions: reviewedBatch.exemptions ?? [],
            messages: reviewedBatch.messages,
            grades: reviewedBatch.grades ?? [],
          };
          const hash = pendingLibrusReview.payloadHash;
          setPendingLibrusReview(null);
          commitLibrusSyncPayload(reviewedPayload, hash, false);
        }}
      />

      {/* Dedicated Full-Space Overlay: Step-by-Step Smart Add */}
      {quickAddSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Dodaj krok po kroku', 'Step-by-Step Add')}
        >
          <div className="w-full h-dvh sm:h-[min(88dvh,760px)] sm:max-w-2xl bg-white dark:bg-zinc-900 sm:border sm:border-slate-200 dark:sm:border-zinc-800 sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-zinc-900">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-50 truncate">
                  {tr(lang, 'Dodaj krok po kroku', 'Step-by-Step Add')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {tr(
                    lang,
                    '100% lokalnie — automatyczne dopasowanie do planu',
                    '100% local — fits automatically into your timetable',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={closeQuickAdd}
                aria-label={tr(lang, 'Zamknij okno dodawania', 'Close quick add')}
                className="h-11 w-11 inline-flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 p-4 sm:p-6 flex flex-col overflow-hidden">
              <QuickCaptureBar
                key={`${quickAddInitialKind ?? 'all'}-${quickAddDraft?.sourceMessageId ?? 'none'}-${quickAddDraft?.kind ?? ''}`}
                todayYmd={todayYmd}
                timetable={workspace?.timetable ?? []}
                commutePlaces={workspace?.commutePlaces ?? []}
                exemptions={workspace?.exemptions ?? []}
                settings={settings}
                ownerAiToken={ownerPin.token}
                initialKind={quickAddInitialKind}
                initialDraft={quickAddDraft}
                onCommitIntent={handleCommitIntent}
              />
            </div>
          </div>
        </div>
      )}

      {/* Sheet: Messages & School Announcements Inbox */}
      {messagesSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Wiadomości i ogłoszenia', 'Messages and Announcements')}
        >
          <div className="w-full max-w-4xl h-full bg-slate-50 dark:bg-zinc-950 border-l border-slate-200 dark:border-zinc-800 flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 sm:px-6 py-4 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate">
                  {tr(lang, 'Wiadomości i ogłoszenia', 'Messages & Announcements')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                  {tr(
                    lang,
                    'Zsynchronizowane z Librusa — kopiuj nowe dla AI lub dodawaj do planu jednym kliknięciem',
                    'Synced from Librus — copy new items for AI catch-up or convert to calendar items in 1 tap',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMessagesSheetOpen(false)}
                aria-label={tr(lang, 'Zamknij wiadomości', 'Close messages')}
                className="h-11 w-11 inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
              <MessagesView
                messages={workspace?.messages ?? []}
                timetable={workspace?.timetable ?? []}
                digest={digest}
                lastAiCatchUpDigest={lastAiCatchUpDigest}
                analyzing={analyzing}
                aiError={aiError}
                onRunAnalysis={() => {
                  if (workspace) void runAnalysisForWorkspace(workspace);
                }}
                onAddManualMessage={handleAddManualMessage}
                onToggleRead={handleToggleMessageRead}
                onToggleDismissed={handleToggleMessageDismissed}
                onMarkAllRead={handleMarkAllMessagesRead}
                onConvertMessage={handleConvertMessageToDraft}
                onOpenAiCatchUpPaste={handleOpenAiCatchUpPaste}
                onOpenLastAiSummary={handleOpenLastAiSummary}
                onOpenQuestCapture={openQuestCapture}
                todayYmd={todayYmd}
                ownerAiUnlocked={Boolean(ownerPin.token)}
                lang={lang}
              />
            </div>
          </div>
        </div>
      )}

      {/* Own-AI Catch-Up Paste & TL;DR Summary Popup Modal */}
      <AiCatchUpModal
        open={aiCatchUpModal.open}
        mode={aiCatchUpModal.mode}
        initialDigest={lastAiCatchUpDigest}
        pendingMessageIds={aiCatchUpModal.targetMessageIds}
        pendingMessageCount={aiCatchUpModal.targetMessageIds.length}
        todayYmd={todayYmd}
        lang={lang}
        onCopyPromptAgain={handleCopyAiCatchUpPromptAgain}
        onClose={() => setAiCatchUpModal((prev) => ({ ...prev, open: false }))}
        onCommitDigest={handleCommitAiCatchUpDigest}
      />

      {/* Multi-Source Quest Capture Hub (Messenger/Discord Chat Drop + In-Class Voice & Whiteboard) */}
      <QuestCaptureModal
        open={questCaptureModal.open}
        initialTab={questCaptureModal.tab}
        timetable={workspace?.timetable ?? []}
        todayYmd={todayYmd}
        lang={lang}
        onClose={() => setQuestCaptureModal((prev) => ({ ...prev, open: false }))}
        onSaveToInbox={handleAddManualMessage}
        onConvertToQuest={handleConvertMessageToDraft}
        onOpenAiPastePopup={(ids) => {
          setQuestCaptureModal((prev) => ({ ...prev, open: false }));
          handleOpenAiCatchUpPaste(ids ?? []);
        }}
      />

      {/* Alert Center Drawer */}
      <AlertCenterDrawer
        open={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        notifications={notifications}
        browserPermission={browserPermission}
        onRequestBrowserPermission={() => void handleRequestBrowserPermission()}
        onSendPreviewNotification={handleSendPreviewNotification}
        onMarkRead={(id) => setReadNotifIds((prev) => ({ ...prev, [id]: true }))}
        onDismiss={(id) => setDismissedNotifIds((prev) => ({ ...prev, [id]: true }))}
        lang={lang}
      />

      {/* Shared Exam Notes Modal */}
      {activeNotesTest && (
        <ExamNotesModal
          test={activeNotesTest}
          lang={lang}
          classLink={classLink}
          onAddNote={handleAddExamNote}
          onDeleteNote={handleDeleteExamNote}
          onUpdatePhotoIds={handleUpdateTestPhotoIds}
          onOpenSyncPanel={openSyncPanel}
          onSharePack={setSharePackPayload}
          onClose={() => setActiveNotesTestId(null)}
        />
      )}

      {/* Serverless QR & URL Share / Import Pack Modal */}
      <SharePackModal
        lang={lang}
        sharePayload={sharePackPayload}
        incomingPayload={incomingSharePack}
        pasteModeOpen={pasteDropOpen}
        onClose={() => {
          setSharePackPayload(null);
          setPasteDropOpen(false);
          if (incomingSharePack) {
            setIncomingSharePack(null);
            clearShareHash();
          }
        }}
        onImportPack={handleImportSharedPack}
      />

      {/* Floating In-Class Timer Overlay (visible across tabs while in class or manual timer) */}
      <ClassTimerOverlay
        lang={lang}
        timer={liveClassTimer}
        prefs={classTimerPrefs}
        hidden={Boolean(activeLessonNoteSlot) || arcadeOpen || studyDecoyOpen}
        onUpdatePrefs={handleUpdateClassTimerPrefs}
        onOpenLessonNote={(lesson) => setActiveLessonNoteSlot(lesson)}
        onOpenBooks={handleOpenBooksForSubject}
        onExtendManualTimer={handleExtendManualClassTimer}
        onStopManualTimer={handleStopManualClassTimer}
      />

      {/* Quick In-Class Lesson Note Drawer */}
      <LessonNoteDrawer
        lang={lang}
        lesson={activeLessonNoteSlot}
        todayYmd={todayYmd}
        notes={workspace?.subjectNotes ?? []}
        tests={mergedTests}
        liveClassTimer={liveClassTimer}
        onStartManualClassTimer={handleStartManualClassTimer}
        onStopManualClassTimer={handleStopManualClassTimer}
        onSaveNotes={handleSaveSubjectNotes}
        onCreateFlashcardsFromNote={handleCreateFlashcardsFromNote}
        onLaunchSpeedrun={handleLaunchSpeedrun}
        onSharePack={setSharePackPayload}
        onClose={() => setActiveLessonNoteSlot(null)}
      />

      {/* 1-Click Shared Class Invite Onboarding Modal */}
      {pendingClassInvite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, 'Zaproszenie do klasy', 'Class Invitation')}
        >
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Users className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                    {pendingClassInvite.className
                      ? tr(
                          lang,
                          `Zaproszenie do klasy ${pendingClassInvite.className}`,
                          `Invited to Class ${pendingClassInvite.className}`,
                        )
                      : tr(lang, 'Zaproszenie do wspólnej klasy', 'Invited to Shared Class')}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    {tr(
                      lang,
                      'Dołącz, aby od razu wczytać wspólny plan lekcji, prace domowe i sprawdziany. Twoje osobiste reguły, zestawy Co pakować i odhaczenia są w 100% prywatne.',
                      'Join to load your class’s shared timetable, homework, and tests right away. Your personal rules, packing kits, and checkmarks stay 100% private.',
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={joiningInvite}
                onClick={() => setPendingClassInvite(null)}
                aria-label={tr(lang, 'Zamknij zaproszenie', 'Close invitation')}
                className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inviteError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl px-3.5 py-2.5">
                {inviteError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={joiningInvite}
                onClick={() => setPendingClassInvite(null)}
                className="min-h-[44px] px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
              >
                {tr(lang, 'Później', 'Not Now')}
              </button>
              {googleAccessToken ? (
                <button
                  type="button"
                  disabled={joiningInvite}
                  onClick={() => void handleAcceptClassInvite()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl whitespace-nowrap"
                >
                  {joiningInvite && <Loader2 className="h-4 w-4 animate-spin" />}
                  {tr(lang, 'Dołącz i pobierz plan', 'Join & Load Class Plan')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={joiningInvite}
                  onClick={() => void handleAcceptClassInvite()}
                  className="inline-flex items-center justify-center gap-2.5 min-h-[44px] px-5 py-2.5 text-xs font-semibold text-[#1F1F1F] bg-white hover:bg-slate-100 disabled:opacity-60 border border-[#747775] rounded-xl shadow-xs whitespace-nowrap"
                >
                  {joiningInvite ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#4285F4]" />
                  ) : (
                    <GoogleGIcon />
                  )}
                  <span>
                    {tr(lang, 'Zaloguj przez Google i dołącz', 'Sign in with Google & Join')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hidden Stealth Classroom Arcade (stays mounted with hidden class for 0ms Boss Key hide) */}
      <StealthArcadeOverlay
        lang={lang}
        isOpen={arcadeOpen}
        settings={stealthSettings}
        onUpdateSettings={(patch) =>
          handleUpdateSettings({
            stealthArcade: { ...stealthSettings, ...patch },
          })
        }
        onInstantHide={handleInstantHideArcade}
      />

      {/* 0ms Boss-Key Study Notes & Formula Sheet Decoy Screen */}
      <StudyNotesDecoyOverlay
        lang={lang}
        isOpen={studyDecoyOpen}
        todayYmd={todayYmd}
        notes={workspace?.subjectNotes ?? []}
        tests={mergedTests}
        onClose={() => setStudyDecoyOpen(false)}
      />
    </div>
  );
}
