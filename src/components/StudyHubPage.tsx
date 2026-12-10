import { useMemo } from 'react';
import {
  Award,
  BookMarked,
  BookOpen,
  ClipboardPaste,
  Flame,
  GraduationCap,
  Layers,
  Timer,
} from 'lucide-react';
import type {
  AppLanguage,
  AttendanceSubjectRecord,
  CustomFormula,
  DailyHabit,
  ExamSyllabusTopic,
  FlashcardDeck,
  FocusLaunchContext,
  FocusSessionLog,
  GradeEntry,
  HomeworkItem,
  LessonSlot,
  LuckyNumberInfo,
  MajorExamProfile,
  MistakeLogEntry,
  OneOffTask,
  OralTrackerRecord,
  PersonalTimeBlock,
  PolishVoivodeship,
  ScheduleExemption,
  SchoolTest,
  SharedPackPayload,
  SpeedrunLaunchRequest,
  SubjectNote,
  WeeklyReviewEntry,
} from '../types';
import type { LiveClassTimerState } from '../utils/classTimerEngine';
import { tr } from '../utils/i18n';
import { StudyBooksTab } from './StudyBooksTab';
import { StudyFlashcardsTab } from './StudyFlashcardsTab';
import { StudyFocusTab } from './StudyFocusTab';
import { StudyGradesTab } from './StudyGradesTab';
import { StudyMaturaTab } from './StudyMaturaTab';
import { StudyNotebooksTab } from './StudyNotebooksTab';
import { StudyRadarTab } from './StudyRadarTab';

export type StudySubTab =
  | 'focus'
  | 'flashcards'
  | 'notebooks'
  | 'books'
  | 'matura'
  | 'grades'
  | 'radar';

interface StudyHubPageProps {
  lang: AppLanguage;
  todayYmd: string;
  weekStartYmd: string;
  activeSubTab: StudySubTab;
  onChangeSubTab: (tab: StudySubTab) => void;
  timetable: LessonSlot[];
  exemptions?: ScheduleExemption[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  oneOffTasks: OneOffTask[];
  flashcardDecks: FlashcardDeck[];
  mistakeLogs: MistakeLogEntry[];
  subjectNotes: SubjectNote[];
  examSyllabi: ExamSyllabusTopic[];
  customFormulas: CustomFormula[];
  bookmarkedFormulaIds: string[];
  majorExamProfile?: MajorExamProfile;
  habits: DailyHabit[];
  grades: GradeEntry[];
  subjectGradeTargets: Record<string, number>;
  attendance: AttendanceSubjectRecord[];
  focusLogs: FocusSessionLog[];
  weeklyReviews: WeeklyReviewEntry[];
  focusLaunchContext: FocusLaunchContext | null;
  onClearFocusLaunchContext: () => void;
  onLaunchFocus: (ctx: FocusLaunchContext) => void;
  onLogFocusSession: (entry: Omit<FocusSessionLog, 'id' | 'completedAt'>) => void;
  onCompleteLinkedTask?: (
    toggleType: 'homework' | 'study' | 'oneoff' | 'project-milestone',
    entityId: string,
  ) => void;
  onSaveDecks: (decks: FlashcardDeck[]) => void;
  onSaveMistakeLogs: (logs: MistakeLogEntry[]) => void;
  onSaveSubjectNotes: (notes: SubjectNote[]) => void;
  onSaveExamSyllabi: (topics: ExamSyllabusTopic[]) => void;
  onSaveCustomFormulas: (formulas: CustomFormula[]) => void;
  onSaveBookmarkedFormulas: (ids: string[]) => void;
  onSaveMajorExamProfile: (profile: MajorExamProfile) => void;
  onSaveHabits: (habits: DailyHabit[]) => void;
  onSaveGrades: (grades: GradeEntry[]) => void;
  onSaveGradeTargets: (targets: Record<string, number>) => void;
  onSaveAttendance: (records: AttendanceSubjectRecord[]) => void;
  onSaveWeeklyReview: (entry: WeeklyReviewEntry) => void;
  onSharePack: (payload: SharedPackPayload) => void;
  onOpenLibrusSyncSettings?: () => void;
  onOpenDayInToday: (dateYmd: string) => void;
  voivodeship?: PolishVoivodeship;
  onChangeVoivodeship?: (v: PolishVoivodeship) => void;
  personalBlocks?: PersonalTimeBlock[];
  onApplyRevisionTasks?: (tasks: OneOffTask[]) => void;
  onClearRevisionTasks?: () => void;
  oralTrackers?: Record<string, OralTrackerRecord>;
  luckyNumber?: LuckyNumberInfo | null;
  diaryNumber?: number;
  onSaveOralTrackers?: (trackers: Record<string, OralTrackerRecord>) => void;
  onCreateFlashcardsFromNote?: (
    subject: string,
    title: string,
    pairs: Array<{ front: string; back: string }>,
    linkedTestId?: string,
  ) => void;
  onOpenPasteDrop?: () => void;
  ownerAiToken?: string | null;
  speedrunLaunchRequest?: SpeedrunLaunchRequest | null;
  onConsumeSpeedrunLaunch?: () => void;
  onLaunchSpeedrun?: (req: SpeedrunLaunchRequest) => void;
  liveClassTimer?: LiveClassTimerState;
  onStartManualClassTimer?: (minutes: number, label?: string) => void;
  onShowClassTimerOverlay?: () => void;
  booksInitialSubject?: string | null;
}

export function StudyHubPage({
  lang,
  todayYmd,
  weekStartYmd,
  activeSubTab,
  onChangeSubTab,
  timetable,
  exemptions = [],
  tests,
  homework,
  oneOffTasks,
  flashcardDecks,
  mistakeLogs,
  subjectNotes,
  examSyllabi,
  customFormulas,
  bookmarkedFormulaIds,
  majorExamProfile,
  habits,
  grades,
  subjectGradeTargets,
  attendance,
  focusLogs,
  weeklyReviews,
  focusLaunchContext,
  onClearFocusLaunchContext,
  onLaunchFocus,
  onLogFocusSession,
  onCompleteLinkedTask,
  onSaveDecks,
  onSaveMistakeLogs,
  onSaveSubjectNotes,
  onSaveExamSyllabi,
  onSaveCustomFormulas,
  onSaveBookmarkedFormulas,
  onSaveMajorExamProfile,
  onSaveHabits,
  onSaveGrades,
  onSaveGradeTargets,
  onSaveAttendance,
  onSaveWeeklyReview,
  onSharePack,
  onOpenLibrusSyncSettings,
  onOpenDayInToday,
  voivodeship,
  onChangeVoivodeship,
  personalBlocks,
  onApplyRevisionTasks,
  onClearRevisionTasks,
  oralTrackers,
  luckyNumber,
  diaryNumber,
  onSaveOralTrackers,
  onCreateFlashcardsFromNote,
  onOpenPasteDrop,
  ownerAiToken = null,
  speedrunLaunchRequest = null,
  onConsumeSpeedrunLaunch,
  onLaunchSpeedrun,
  liveClassTimer,
  onStartManualClassTimer,
  onShowClassTimerOverlay,
  booksInitialSubject = null,
}: StudyHubPageProps) {
  const uniqueSubjects = useMemo(() => {
    const set = new Set<string>();
    timetable.forEach((l) => (l.subject || '').trim() && set.add((l.subject || '').trim()));
    tests.forEach((t) => (t.subject || '').trim() && set.add((t.subject || '').trim()));
    homework.forEach((h) => (h.subject || '').trim() && set.add((h.subject || '').trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [timetable, tests, homework]);

  const tabs: Array<{ id: StudySubTab; label: string; icon: typeof Timer }> = [
    { id: 'focus', label: tr(lang, 'Skupienie', 'Focus'), icon: Timer },
    { id: 'flashcards', label: tr(lang, 'Fiszki i Quiz', 'Cards & Quiz'), icon: Layers },
    { id: 'notebooks', label: tr(lang, 'Notatnik i Wzory', 'Notes & Formulas'), icon: BookOpen },
    { id: 'books', label: tr(lang, 'Podręczniki', 'Books & Scans'), icon: BookMarked },
    { id: 'matura', label: tr(lang, 'Matura / E8', 'Matura / E8'), icon: Award },
    { id: 'grades', label: tr(lang, 'Oceny i 50%', 'Grades & 50%'), icon: GraduationCap },
    { id: 'radar', label: tr(lang, 'Radar i Nawyki', 'Radar & Habits'), icon: Flame },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-28 sm:pb-12 space-y-5">
      {/* Header + Scrollable Study Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Nauka i postępy', 'Study & Progress')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Skupienie, fiszki i quizy, notatki, cyfrowe podręczniki ze skanami, wzory CKE, oceny i radar NP',
                'Focus timer, flashcards & quizzes, notes, offline digital textbooks & scans, formulas, grades, and NP radar',
              )}
            </p>
          </div>
          {onOpenPasteDrop && (
            <button
              type="button"
              onClick={onOpenPasteDrop}
              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Wklej pakiet', 'Paste Drop')}</span>
            </button>
          )}
        </div>

        <div
          role="tablist"
          data-no-swipe="true"
          aria-label={tr(lang, 'Narzędzia nauki', 'Study tools')}
          className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-1 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeSubTab(tab.id)}
                className={`min-h-[40px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Study sub-view */}
      {activeSubTab === 'focus' && (
        <StudyFocusTab
          lang={lang}
          todayYmd={todayYmd}
          tests={tests}
          homework={homework}
          oneOffTasks={oneOffTasks}
          focusLogs={focusLogs}
          launchContext={focusLaunchContext}
          onClearLaunchContext={onClearFocusLaunchContext}
          onLogFocusSession={onLogFocusSession}
          onCompleteLinkedTask={onCompleteLinkedTask}
        />
      )}

      {activeSubTab === 'flashcards' && (
        <StudyFlashcardsTab
          lang={lang}
          todayYmd={todayYmd}
          decks={flashcardDecks}
          tests={tests}
          subjects={uniqueSubjects}
          mistakeLogs={mistakeLogs}
          notes={subjectNotes}
          syllabi={examSyllabi}
          ownerAiToken={ownerAiToken}
          launchRequest={speedrunLaunchRequest}
          onConsumeLaunchRequest={onConsumeSpeedrunLaunch}
          onSaveDecks={onSaveDecks}
          onSaveMistakeLogs={onSaveMistakeLogs}
          onSharePack={onSharePack}
        />
      )}

      {activeSubTab === 'notebooks' && (
        <StudyNotebooksTab
          lang={lang}
          todayYmd={todayYmd}
          subjects={uniqueSubjects}
          tests={tests}
          notes={subjectNotes}
          syllabi={examSyllabi}
          customFormulas={customFormulas}
          bookmarkedFormulaIds={bookmarkedFormulaIds}
          onSaveNotes={onSaveSubjectNotes}
          onSaveSyllabi={onSaveExamSyllabi}
          onSaveCustomFormulas={onSaveCustomFormulas}
          onSaveBookmarkedFormulas={onSaveBookmarkedFormulas}
          onLaunchFocus={onLaunchFocus}
          onLaunchSpeedrun={onLaunchSpeedrun}
          liveClassTimer={liveClassTimer}
          onStartManualClassTimer={onStartManualClassTimer}
          onShowClassTimerOverlay={onShowClassTimerOverlay}
          onSharePack={onSharePack}
          onCreateFlashcardsFromNote={onCreateFlashcardsFromNote}
        />
      )}

      {activeSubTab === 'books' && (
        <StudyBooksTab
          lang={lang}
          todayYmd={todayYmd}
          subjects={uniqueSubjects}
          timetable={timetable}
          exemptions={exemptions}
          notes={subjectNotes}
          liveClassTimer={liveClassTimer}
          initialSubjectFilter={booksInitialSubject}
          onSaveNotes={onSaveSubjectNotes}
        />
      )}

      {activeSubTab === 'matura' && (
        <StudyMaturaTab
          lang={lang}
          todayYmd={todayYmd}
          profile={majorExamProfile}
          onSaveProfile={onSaveMajorExamProfile}
          onLaunchFocus={onLaunchFocus}
        />
      )}

      {activeSubTab === 'grades' && (
        <StudyGradesTab
          lang={lang}
          todayYmd={todayYmd}
          subjects={uniqueSubjects}
          grades={grades}
          subjectGradeTargets={subjectGradeTargets}
          attendance={attendance}
          onSaveGrades={onSaveGrades}
          onSaveGradeTargets={onSaveGradeTargets}
          onSaveAttendance={onSaveAttendance}
          onOpenLibrusSyncSettings={onOpenLibrusSyncSettings}
          voivodeship={voivodeship}
          onChangeVoivodeship={onChangeVoivodeship}
        />
      )}

      {activeSubTab === 'radar' && (
        <StudyRadarTab
          lang={lang}
          todayYmd={todayYmd}
          weekStartYmd={weekStartYmd}
          timetable={timetable}
          personalBlocks={personalBlocks}
          tests={tests}
          homework={homework}
          oneOffTasks={oneOffTasks}
          focusLogs={focusLogs}
          weeklyReviews={weeklyReviews}
          habits={habits}
          subjects={uniqueSubjects}
          grades={grades}
          oralTrackers={oralTrackers}
          luckyNumber={luckyNumber}
          diaryNumber={diaryNumber}
          onSaveOralTrackers={onSaveOralTrackers}
          onSaveHabits={onSaveHabits}
          onSaveWeeklyReview={onSaveWeeklyReview}
          onApplyRevisionTasks={onApplyRevisionTasks}
          onClearRevisionTasks={onClearRevisionTasks}
          onOpenDayInToday={onOpenDayInToday}
        />
      )}
    </div>
  );
}
