export type DayOfWeek = 1 | 2 | 3 | 4 | 5; // 1 = Monday ... 5 = Friday
export type RuleDayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7; // 1 = Monday ... 7 = Sunday

export interface LessonSlot {
  id: string;
  date: string; // YYYY-MM-DD
  dayOfWeek: DayOfWeek;
  lessonNumber: number;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  subject: string;
  teacher: string;
  room: string;
  isCancelled?: boolean;
  isSubstitution?: boolean;
  note?: string;
  externalId?: string;
}

export interface ExamSharedNote {
  id: string;
  text: string;
  author: string;
  updatedAt: string;
}

export type OptionalDecision = 'pending' | 'accepted' | 'skipped';

export interface SchoolTest {
  id: string;
  date: string; // YYYY-MM-DD
  subject: string;
  category: string; // e.g., "Sprawdzian", "Kartkówka", "Praca klasowa", "Quiz"
  title: string;
  description: string;
  teacher: string;
  source: 'librus-import' | 'ai-message' | 'manual';
  sourceMessageId?: string;
  sharedNotes?: ExamSharedNote[];
  externalId?: string;
  isOptional?: boolean;
  optionalDecision?: OptionalDecision;
  photoIds?: string[];
}

export type MessageSourceChannel =
  | 'librus'
  | 'discord'
  | 'messenger'
  | 'classroom'
  | 'gmail'
  | 'voice'
  | 'whiteboard';

export interface SchoolMessage {
  id: string;
  kind: 'message' | 'announcement';
  title: string;
  author: string;
  date: string; // YYYY-MM-DD or YYYY-MM-DD HH:mm
  endDate?: string; // YYYY-MM-DD (optional end date for multi-day school notices)
  body: string;
  unread?: boolean;
  dismissed?: boolean;
  source: 'import' | 'manual';
  channel?: MessageSourceChannel; // Defaults to 'librus' for legacy messages
  channelDetail?: string; // e.g., "#sprawdziany", "Historia · 10:45", course name
  externalId?: string;
}

export interface HomeworkItem {
  id: string;
  subject: string;
  dueDate: string; // YYYY-MM-DD
  title: string;
  notes?: string;
  neededSupplies: string[];
  completed: boolean;
  source: 'import' | 'ai-command' | 'manual';
  externalId?: string;
  isOptional?: boolean;
  optionalDecision?: OptionalDecision;
}

export interface CommutePlace {
  id: string;
  name: string; // e.g. "Shopping Centre"
  daysOfWeek: DayOfWeek[]; // e.g. [1, 3, 4]
  when: 'after-school' | 'before-school';
  notes?: string;
}

export type RuleTriggerKind = 'always' | 'on-subject-day' | 'on-homework';
export type RuleEffectKind = 'add-task' | 'pack-item' | 'skip-pack-item' | 'notify-only';

export interface SmartRule {
  id: string;
  name: string;
  naturalText: string;
  enabled: boolean;
  triggerKind?: RuleTriggerKind; // 'always' | 'on-subject-day' | 'on-homework'
  effectKind?: RuleEffectKind; // 'add-task' | 'pack-item' | 'skip-pack-item' | 'notify-only'
  effectText?: string; // reminder / task text for add-task or notify-only
  effectItem?: string; // packing item label to add or skip for pack-item / skip-pack-item
  customTime?: string; // HH:MM when timing === 'custom'
  subjectMatch: string; // e.g. "Plastyka" or "*"
  requireHomework: boolean;
  requireSupplies: boolean;
  placeName: string; // e.g. "Shopping Centre" or empty
  activeDays?: RuleDayOfWeek[]; // 1 = Mon ... 7 = Sun (days this rule takes effect)
  timing: 'at-dismissal' | 'before-school' | 'evening' | 'custom';
  offsetMinutes: number; // 0 = right as school ends
  taskTemplate: string; // e.g. "Buy {supplies} for {subject} at {place}"
  notifyBrowser: boolean;
}

export type TaskLocationConstraint = 'at-school' | 'after-school' | 'at-home' | 'anywhere';

export interface OneOffTask {
  id: string;
  title: string;
  notes?: string;
  priority: 'urgent' | 'normal';
  location: TaskLocationConstraint;
  beforeSubject?: string; // e.g. "Wychowanie fizyczne"
  deadlineDate: string; // YYYY-MM-DD (must be completed before or on this day)
  targetDate: string; // YYYY-MM-DD (best valid day to do it)
  triggerTime?: string; // HH:MM
  completed: boolean;
  naturalSource?: string;
  externalId?: string;
  isOptional?: boolean;
  optionalDecision?: OptionalDecision;
  sourceTag?: 'revision-plan' | 'manual' | 'librus';
}

export type ExemptionKind =
  | 'skip-subject'
  | 'skip-item'
  | 'add-item'
  | 'early-dismissal';

export interface ScheduleExemption {
  id: string;
  date: string; // YYYY-MM-DD
  kind: ExemptionKind;
  subject?: string;
  itemLabel?: string;
  customDismissalTime?: string; // HH:MM
  reason: string;
  externalId?: string;
}

export interface DerivedSmartTask {
  id: string;
  ruleId: string;
  ruleName: string;
  homeworkId: string;
  subject: string;
  supplies: string[];
  placeName: string;
  targetDate: string; // YYYY-MM-DD (commute day before homework due date)
  dismissalTime: string; // HH:MM (last active class end time on targetDate)
  triggerTime: string; // HH:MM (dismissalTime + offsetMinutes or customTime)
  timing?: SmartRule['timing'];
  effectKind?: RuleEffectKind;
  title: string;
  reason: string;
  notifyBrowser: boolean;
  completed: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  targetDate: string; // YYYY-MM-DD
  triggerTime: string; // HH:MM
  kind: 'dismissal-errand' | 'urgent-task' | 'test-advance' | 'packing';
  relatedId: string;
  fired: boolean;
  read: boolean;
  dismissed: boolean;
}

export interface ExtractedPackingItem {
  id: string;
  item: string;
  targetDate: string; // YYYY-MM-DD
  subject?: string;
  reason: string;
  sourceMessageId: string;
  sourceTitle: string;
}

export interface MessageSummary {
  messageId: string;
  summary: string;
  keyPoints: string[];
  urgency: 'urgent' | 'action' | 'info';
  actionRequired?: string;
  deadlineDate?: string;
}

export interface DigestAnalysis {
  generatedAt: string;
  executiveBrief: string[];
  messageSummaries: Record<string, MessageSummary>;
  extractedPackingItems: ExtractedPackingItem[];
  extractedTests: SchoolTest[];
}

export interface StudyPlanStep {
  dayLabel: string;
  targetDate: string;
  focus: string;
  tasks: string[];
  estimatedMinutes: number;
}

export interface StudyPlan {
  testId: string;
  generatedAt: string;
  overview: string;
  steps: StudyPlanStep[];
}

export interface LibrusWorkspaceData {
  studentName: string;
  schoolClass: string;
  accountMode: 'local' | 'sample';
  lastUpdatedAt: string | null;
  weekStart: string; // YYYY-MM-DD (Monday)
  timetable: LessonSlot[];
  tests: SchoolTest[];
  messages: SchoolMessage[];
  homework: HomeworkItem[];
  commutePlaces: CommutePlace[];
  smartRules: SmartRule[];
  oneOffTasks: OneOffTask[];
  exemptions: ScheduleExemption[];
  flashcardDecks?: FlashcardDeck[];
  grades?: GradeEntry[];
  subjectGradeTargets?: Record<string, number>;
  attendance?: AttendanceSubjectRecord[];
  focusLogs?: FocusSessionLog[];
  weeklyReviews?: WeeklyReviewEntry[];
  subjectNotes?: SubjectNote[];
  examSyllabi?: ExamSyllabusTopic[];
  mistakeLogs?: MistakeLogEntry[];
  projects?: SchoolProject[];
  majorExamProfile?: MajorExamProfile;
  habits?: DailyHabit[];
  customFormulas?: CustomFormula[];
  bookmarkedFormulaIds?: string[];
  luckyNumber?: LuckyNumberInfo | null;
  teacherNotes?: Record<string, string>;
  oralTrackers?: Record<string, OralTrackerRecord>;
}

export interface OralTrackerRecord {
  subject: string;
  npAllowance: number; // semester NP ("nieprzygotowanie") quota (0..6, default 2)
  npUsedDates: string[]; // YYYY-MM-DD dates when NP was used
  lastCalledDate?: string; // YYYY-MM-DD manually logged oral questioning date
}

export interface SubjectKit {
  subject: string;
  items: string[];
}

export interface CustomPackingItem {
  id: string;
  date: string; // YYYY-MM-DD
  label: string;
  note?: string;
}

export type ParsedCommandIntent =
  | {
      intent: 'smart-rule';
      explanation: string;
      rule: Omit<SmartRule, 'id'>;
    }
  | {
      intent: 'one-off-task';
      explanation: string;
      task: Omit<OneOffTask, 'id' | 'completed'>;
    }
  | {
      intent: 'homework';
      explanation: string;
      homework: Omit<HomeworkItem, 'id' | 'completed' | 'source'>;
    }
  | {
      intent: 'exemption';
      explanation: string;
      exemption: Omit<ScheduleExemption, 'id'>;
    }
  | {
      intent: 'commute-place';
      explanation: string;
      place: Omit<CommutePlace, 'id'>;
    }
  | {
      intent: 'test';
      explanation: string;
      test: Omit<SchoolTest, 'id' | 'source'>;
    };

export interface ImportBatchResult {
  summary: string;
  lessons: LessonSlot[];
  homework: HomeworkItem[];
  tests: SchoolTest[];
  messages: SchoolMessage[];
  oneOffTasks?: OneOffTask[];
  exemptions?: ScheduleExemption[];
  grades?: GradeEntry[];
}

export type PackingStepKind =
  | 'subjects'
  | 'homework-supplies'
  | 'message-extras'
  | 'test-prep'
  | 'essentials'
  | 'custom';

export interface PackingStepConfig {
  id: string;
  kind: PackingStepKind;
  label: string;
  enabled: boolean;
  note?: string;
}

export type PackingScheduleMode = 'morning' | 'evening' | 'both';
export type FeedViewMode = 'focus' | 'plan';
export type AppLanguage = 'pl' | 'en';
export type AppTheme = 'dark' | 'light';

export type PersonalBlockCategory = 'meal' | 'transit' | 'sleep' | 'hobby' | 'custom';

export type PersonalBlockAnchor =
  | 'fixed'
  | 'before-school-start'
  | 'after-school-end'
  | 'before-study'
  | 'after-study'
  | 'before-block'
  | 'after-block';

export type StudyStartAnchor = 'fixed' | 'after-school-end' | 'after-block';

export interface PersonalTimeBlock {
  id: string;
  name: string; // Custom name (e.g., "Obiad / Dinner", "Dojazd / Transit", "Sen / Sleep")
  category: PersonalBlockCategory;
  anchor?: PersonalBlockAnchor; // Defaults to 'fixed' when omitted
  anchorBlockId?: string; // Target PersonalTimeBlock.id when anchor is 'before-block' | 'after-block'
  durationMinutes?: number; // Duration in minutes for relative blocks (e.g., 40 min)
  offsetMinutes?: number; // Optional gap in minutes between anchor and this block (default 0)
  startTime: string; // HH:MM (used for 'fixed' or fallback)
  endTime: string; // HH:MM (supports overnight like 22:30 -> 07:00)
  daysOfWeek: RuleDayOfWeek[]; // 1 = Mon ... 7 = Sun
  enabled: boolean;
  note?: string;
}

export interface UserSettings {
  language: AppLanguage; // UI language ('pl' default for Polish students, 'en' English)
  theme?: AppTheme; // 'dark' default, instant switch to 'light'
  showStudyBlocks?: boolean; // Enable/disable daily test-prep learning blocks in feed (default true)
  majorTestLeadDays: number; // Sprawdzian / Praca klasowa advance study days (default 5)
  quizLeadDays: number; // Kartkówka / Quiz advance study days (default 3)
  dailyStudyMinutes: number; // Preferred minutes per study session (default 35)
  studyStartTime: string; // HH:MM (default "17:00" — also fallback when anchored block/school isn't active)
  studyStartAnchor?: StudyStartAnchor; // 'fixed' | 'after-school-end' | 'after-block'
  studyStartBlockId?: string; // PersonalTimeBlock.id when studyStartAnchor === 'after-block'
  studyStartOffsetMinutes?: number; // Optional rest/buffer minutes after the anchor block/event
  packReminderTime: string; // HH:MM (default "20:00")
  autoAdvanceOnCheck: boolean; // Auto-scroll to next Shorts card after checking
  showLessonsInFeed: boolean; // Include routine class periods in Shorts feed
  feedViewMode?: FeedViewMode; // 'focus' (1-at-a-time) or 'plan' (laid-out full day plan)
  todayGroupingMode?: 'type' | 'time'; // Group Today plan by item type (default) or chronological time
  packingSchedule: PackingScheduleMode; // When packing steps appear in the feed
  showUnpacking?: boolean; // Show daily unpacking steps to remove unnecessary items from bag
  packingSteps: PackingStepConfig[]; // Student's ordered step-by-step packing routine
  dailyEssentials?: string[]; // Student's editable list of items packed every school day
  personalTimeBlocks?: PersonalTimeBlock[]; // Strictly private carved-out daily time blocks (never shared with class)
  freeTimeMinutes?: number; // Desired free time placed automatically between homework and test prep (default 30)
  librusSync?: LibrusSyncSettings; // Automated Librus Synergia sync preferences (never stores passwords/passphrases)
  discordSync?: DiscordSyncSettings; // Read-only Discord class channel sync config (never stores bot tokens)
  googleSchoolSync?: GoogleSchoolSyncSettings; // Google Classroom & Gmail school sync preferences
  diaryNumber?: number; // Student's class register number (numer w dzienniku) for Lucky Number alerts
  voivodeship?: PolishVoivodeship; // Polish województwo for accurate Ferie zimowe countdown
  stealthArcade?: StealthArcadeSettings; // Hidden classroom arcade preferences & boss-key settings
}

export interface DiscordChannelConfig {
  id: string; // Discord channel snowflake ID (digits only)
  label: string; // Friendly name e.g. "#ogłoszenia" or "#sprawdziany"
}

export interface DiscordSyncSettings {
  enabled: boolean;
  channels: DiscordChannelConfig[];
  maxMessagesPerChannel: number; // Default 20 (clamped 5..50)
  lastSyncedAt?: string | null;
  lastAddedCount?: number;
}

export interface GoogleSchoolSyncSettings {
  syncClassroomAssignments: boolean;
  syncClassroomAnnouncements: boolean;
  syncGmail: boolean;
  gmailQuery: string;
  selectedCourseIds: string[];
  lastSyncedAt?: string | null;
}

export type LibrusSyncMode = 'github-feed' | 'server-live' | 'bookmarklet';

export interface LibrusSyncScope {
  timetable: boolean;
  tests: boolean;
  homework: boolean;
  messages: boolean;
  grades: boolean;
  attendance?: boolean;
  luckyNumber?: boolean;
}

export interface LibrusSyncSettings {
  enabled: boolean;
  mode: LibrusSyncMode;
  feedUrl: string; // Relative or same-origin URL (default "./librus-sync.enc.json")
  autoSyncOnOpen: boolean;
  lastSyncedAt?: string | null;
  lastPayloadHash?: string | null;
  lastSource?: string | null;
  scope: LibrusSyncScope;
}

export interface LuckyNumberInfo {
  number: number;
  date: string; // YYYY-MM-DD
}

export interface LibrusSyncPayload {
  schemaVersion: 1;
  kind: 'daybell-librus-sync';
  syncedAt: string;
  source: 'github-actions' | 'server-live' | 'bookmarklet';
  weekStart: string;
  studentName?: string;
  schoolClass?: string;
  lessons: LessonSlot[];
  exemptions: ScheduleExemption[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  oneOffTasks?: OneOffTask[];
  messages: SchoolMessage[];
  grades?: GradeEntry[];
  attendance?: AttendanceSubjectRecord[];
  luckyNumber?: LuckyNumberInfo | null;
}

export interface EncryptedLibrusFeed {
  schemaVersion: 1;
  kind: 'daybell-librus-encrypted-feed';
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  syncedAt: string;
  salt: string; // base64 (16 bytes)
  iv: string; // base64 (12 bytes)
  ciphertext: string; // base64 (ciphertext + 16-byte GCM authTag)
}

export interface LibrusSyncDiffSummary {
  syncedAt: string;
  source: 'github-actions' | 'server-live' | 'bookmarklet';
  addedLessons: number;
  updatedLessons: number;
  cancelledLessons: number;
  addedTests: number;
  addedHomework: number;
  addedMessages: number;
  addedGrades?: number;
  updatedGrades?: number;
  updatedAttendance?: number;
  luckyNumber?: number | null;
  totalChanges: number;
}

export interface SharedClassLink {
  fileId: string;
  className: string;
  shareRole: 'writer' | 'reader';
  webViewLink?: string;
  lastSyncedAt?: string;
  lastUpdatedBy?: string;
}

export interface SharedClassPayload {
  schemaVersion: 1;
  kind: 'daybell-shared-class';
  className: string;
  weekStart: string;
  timetable: LessonSlot[];
  homework: Array<Omit<HomeworkItem, 'completed'>>;
  tests: SchoolTest[];
  updatedAt: string;
  updatedBy: string;
}

export interface PersonalSyncPayload {
  schemaVersion: 1;
  kind: 'daybell-personal-sync';
  updatedAt: string;
  settings: UserSettings;
  subjectKits: SubjectKit[];
  checkedIds: Record<string, boolean>;
  completedSmartIds: Record<string, boolean>;
  completedStudyIds: Record<string, boolean>;
  completedHomeworkIds: Record<string, boolean>;
  studyPlans: Record<string, StudyPlan>;
  workspace: LibrusWorkspaceData | null;
  classLink: SharedClassLink | null;
}

export interface AiCatchUpTestDraft {
  date: string; // YYYY-MM-DD
  subject: string;
  category: string;
  title: string;
  description: string;
  isOptional?: boolean;
}

export interface AiCatchUpHomeworkDraft {
  dueDate: string; // YYYY-MM-DD
  subject: string;
  title: string;
  notes?: string;
  neededSupplies: string[];
  isOptional?: boolean;
}

export interface AiCatchUpTaskDraft {
  title: string;
  notes?: string;
  priority: 'urgent' | 'normal';
  deadlineDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  location: TaskLocationConstraint;
  beforeSubject?: string;
  isOptional?: boolean;
}

export interface AiCatchUpExemptionDraft {
  date: string; // YYYY-MM-DD
  kind: ExemptionKind;
  subject?: string;
  itemLabel?: string;
  customDismissalTime?: string;
  reason: string;
}

export interface AiCatchUpDigest {
  kind: 'daybell-ai-messages-digest';
  generatedAt: string;
  processedMessageIds: string[];
  summaryHeadline: string;
  keyTakeaways: string[];
  tests: AiCatchUpTestDraft[];
  homework: AiCatchUpHomeworkDraft[];
  tasks: AiCatchUpTaskDraft[];
  exemptions: AiCatchUpExemptionDraft[];
}

export interface MessageConvertDraft {
  kind: 'homework' | 'exam' | 'task';
  title: string;
  subject?: string;
  date?: string; // YYYY-MM-DD
  notes?: string;
  sourceMessageId?: string;
}

export type Sm2Rating = 'again' | 'hard' | 'good' | 'easy';

export type CardDifficulty = 'easy' | 'medium' | 'hard';
export type CardMasteryState = 'new' | 'learning' | 'mastered';

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  easeFactor: number; // default 2.5
  intervalDays: number; // 0 for new
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  // Optional enriched speedrun quiz metadata (populated by Self-AI Mega-Pool or Gemini)
  distractors?: string[];
  cloze?: string; // Sentence containing {{answer}} blank
  tfStatement?: string;
  tfIsTrue?: boolean;
  hint?: string;
  explanation?: string;
  difficulty?: CardDifficulty;
  topic?: string;
  masteryLevel?: CardMasteryState;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  subject: string;
  linkedTestId?: string;
  cards: FlashcardItem[];
  updatedAt: string;
}

export type GradeKind =
  | 'constituent'
  | 'semester-prop'
  | 'semester'
  | 'final-prop'
  | 'final';

export interface GradeEntry {
  id: string;
  externalId?: string;
  subject: string;
  label: string; // e.g., "5", "4+", "3-", "np", "+"
  numericValue: number; // e.g., 5, 4.5, 2.75 (0 when non-numeric)
  weight: number; // 0..6 (0 when not counted in average)
  category: string; // e.g., "Sprawdzian", "Kartkówka", "Odpowiedź"
  date: string; // YYYY-MM-DD
  note?: string;
  semester?: 1 | 2;
  teacher?: string;
  source?: 'librus' | 'manual' | 'paste';
  countsToAverage?: boolean; // default true; false for np/bz/+/- or weight 0
  gradeKind?: GradeKind;
}

export interface AttendanceSubjectRecord {
  subject: string;
  attended: number;
  absent: number;
  late: number;
}

export interface FocusSessionLog {
  id: string;
  date: string; // YYYY-MM-DD
  minutes: number;
  subject?: string;
  taskLabel?: string;
  completedAt: string;
}

export interface WeeklyReviewEntry {
  id: string;
  weekStart: string; // YYYY-MM-DD
  completedAt: string;
  wins: string;
  focusNextWeek: string;
  energyRating: 1 | 2 | 3 | 4 | 5;
}

export interface FocusLaunchContext {
  label: string;
  subject?: string;
  toggleType?: 'homework' | 'study' | 'oneoff' | 'project-milestone';
  toggleEntityId?: string;
}

export type SharedPackPayload =
  | {
      v: 1;
      kind: 'flashcards';
      title: string;
      subject: string;
      cards: Array<{ f: string; b: string }>;
    }
  | {
      v: 1;
      kind: 'exam-notes';
      subject: string;
      title: string;
      date: string;
      category: string;
      notes: string[];
    }
  | {
      v: 1;
      kind: 'lesson-note';
      subject: string;
      title: string;
      lessonDate: string;
      lessonNumber?: number;
      teacher?: string;
      room?: string;
      content: string;
    }
  | {
      v: 1;
      kind: 'exam-bundle';
      subject: string;
      title: string;
      date: string;
      category: string;
      description?: string;
      notes: string[];
      syllabus?: string[];
      cards?: Array<{ f: string; b: string }>;
    }
  | {
      v: 1;
      kind: 'timetable-week';
      weekStart: string;
      schoolClass?: string;
      lessons: Array<{
        d: string;
        dow: DayOfWeek;
        n: number;
        s: string;
        e: string;
        sub: string;
        t?: string;
        r?: string;
        c?: 1;
        u?: 1;
        note?: string;
      }>;
    };

export interface SubjectNote {
  id: string;
  subject: string;
  title: string;
  content: string;
  pinned?: boolean;
  linkedTestId?: string;
  photoIds?: string[];
  updatedAt: string;
  noteKind?: 'subject' | 'lesson';
  lessonDate?: string; // YYYY-MM-DD
  lessonNumber?: number;
  lessonSlotId?: string;
  teacher?: string;
  room?: string;
}

export type SyllabusConfidence = 'low' | 'medium' | 'high';

export interface ExamSyllabusTopic {
  id: string;
  subject: string;
  linkedTestId?: string;
  title: string;
  done: boolean;
  confidence: SyllabusConfidence;
}

export interface MistakeLogEntry {
  id: string;
  subject: string;
  linkedTestId?: string;
  prompt: string;
  mistakeNote: string;
  correction: string;
  status: 'review' | 'mastered';
  createdAt: string;
  lastReviewedAt?: string;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  completed: boolean;
  estimatedMinutes?: number;
}

export interface SchoolProject {
  id: string;
  title: string;
  subject: string;
  deadlineDate: string; // YYYY-MM-DD
  description?: string;
  milestones: ProjectMilestone[];
  createdAt: string;
}

export type MajorExamTrack = 'matura' | 'e8' | 'custom';
export type MajorExamLevel = 'podstawowy' | 'rozszerzony';

export interface MajorExamTopic {
  id: string;
  title: string;
  done: boolean;
}

export interface MajorExamMockScore {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  percent: number; // 0..100
}

export interface MajorExamSubject {
  id: string;
  name: string;
  level: MajorExamLevel;
  examDate: string; // YYYY-MM-DD
  targetPercent: number;
  topics: MajorExamTopic[];
  mockScores: MajorExamMockScore[];
}

export interface MajorExamProfile {
  track: MajorExamTrack;
  examYear: number;
  subjects: MajorExamSubject[];
}

export type HabitCategory = 'study' | 'health' | 'routine';

export interface DailyHabit {
  id: string;
  title: string;
  category: HabitCategory;
  targetDaysPerWeek: number; // 1..7
  completedDates: string[]; // YYYY-MM-DD[]
  archived?: boolean;
}

export interface CustomFormula {
  id: string;
  subject: string;
  title: string;
  formula: string;
  explanation: string;
  bookmarked?: boolean;
}

export type PolishVoivodeship =
  | 'dolnoslaskie'
  | 'kujawsko-pomorskie'
  | 'lubelskie'
  | 'lubuskie'
  | 'lodzkie'
  | 'malopolskie'
  | 'mazowieckie'
  | 'opolskie'
  | 'podkarpackie'
  | 'podlaskie'
  | 'pomorskie'
  | 'slaskie'
  | 'swietokrzyskie'
  | 'warminsko-mazurskie'
  | 'wielkopolskie'
  | 'zachodniopomorskie';

export interface StealthArcadeSettings {
  disguiseMode: boolean; // Monochrome notebook skin
  soundEnabled: boolean; // Muted by default for class safety
  hideTargetPage: 0 | 2 | 'decoy'; // 0 = Today, 2 = Study Hub, 'decoy' = Full-screen Study Notes Decoy
  bossKeyCode: 'Escape' | 'Shift+H' | 'Backquote';
}

export type RevisionIntensity = 'light' | 'balanced' | 'intensive';

export interface ScheduledRevisionBlock {
  id: string;
  testId: string;
  subject: string;
  examTitle: string;
  examDate: string;
  targetDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  minutes: number;
  focusLabel: string;
}

export interface SpeedrunLaunchRequest {
  noteId?: string;
  testId?: string;
  deckId?: string;
  tab?: 'self-ai' | 'gemini' | 'bulk';
  strictNotes?: boolean;
  appendStrategy?: 'add-new' | 'enrich-existing';
}





