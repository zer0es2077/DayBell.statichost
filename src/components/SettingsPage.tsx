import { useState, type FormEvent } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Gamepad2,
  Globe,
  Hash,
  Lock,
  LockOpen,
  Mail,
  MapPin,
  Moon,
  Plus,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppLanguage,
  AppTheme,
  CommutePlace,
  DayOfWeek,
  DiscordSyncSettings,
  GoogleSchoolSyncSettings,
  LessonSlot,
  LibrusSyncDiffSummary,
  LibrusSyncSettings,
  PackingScheduleMode,
  PolishVoivodeship,
  ScheduleExemption,
  SmartRule,
  StealthArcadeSettings,
  UserSettings,
  SharedClassLink,
} from '../types';
import { tr } from '../utils/i18n';
import { POLISH_VOIVODESHIPS } from '../utils/polishHolidays';
import { formatShortDate } from '../utils/packingEngine';
import { useSavedScroll } from '../hooks/useSavedScroll';
import {
  GoogleDriveSyncPanel,
  type GoogleAccountSummary,
  type PersonalSyncStats,
} from './GoogleDriveSyncPanel';
import type { OwnerPinState } from './HomeImportPage';
import { LibrusAutoSyncPanel } from './LibrusAutoSyncPanel';
import { DiscordSyncPanel } from './DiscordSyncPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { StudyStartAnchorControl } from './StudyStartAnchorControl';
import type { LibrusServerStatus } from '../services/librusAutoSync';
import type {
  DiscordChannelSyncResult,
  DiscordServerStatus,
} from '../services/discordSync';
import type {
  GoogleClassroomCourse,
  GoogleSchoolSyncSummary,
} from '../services/googleSchoolSync';

export type SettingsTab = 'general' | 'sync' | 'rules' | 'kits' | 'routine';

interface SettingsPageProps {
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  browserPermission: NotificationPermission | 'unsupported';
  onRequestBrowserPermission: () => void;
  onSendPreviewNotification: () => void;
  commutePlaces: CommutePlace[];
  smartRules: SmartRule[];
  exemptions: ScheduleExemption[];
  onToggleRule: (ruleId: string) => void;
  onUpdateRule: (ruleId: string, patch: Partial<SmartRule>) => void;
  onDeleteRule: (ruleId: string) => void;
  onDeleteExemption: (id: string) => void;
  onUpdatePlaceDays: (placeId: string, days: DayOfWeek[]) => void;
  onAddCommutePlace: (name: string, days: DayOfWeek[]) => void;
  onDeleteCommutePlace: (placeId: string) => void;
  timetable: LessonSlot[];
  todayYmd: string;
  unreadMessagesCount: number;
  unreadAlertsCount: number;
  onOpenImportModal: () => void;
  onOpenMessagesSheet: () => void;
  onOpenAlertsDrawer: () => void;
  isExampleWorkspace: boolean;
  onLoadExampleWeek: () => void;
  onClearExampleSchedule: () => void;
  onResetWorkspace: () => void;
  ownerPin: OwnerPinState;
  onUnlockOwnerPin: (pin: string) => Promise<string | null>;
  onSetupOwnerPin: (pin: string) => Promise<string | null>;
  onLockOwnerPin: () => void;
  googleUser: GoogleAccountSummary | null;
  hasGoogleToken: boolean;
  googleSigningIn: boolean;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  personalLastSyncedAt: string | null;
  personalStats: PersonalSyncStats;
  onSavePersonalSync: () => Promise<void>;
  onLoadPersonalSync: () => Promise<void>;
  classLink: SharedClassLink | null;
  onCreateSharedClass: (className: string, shareRole: 'writer' | 'reader') => Promise<void>;
  onJoinSharedClass: (codeOrUrl: string) => Promise<void>;
  onPullSharedClass: () => Promise<void>;
  onPushSharedClass: () => Promise<void>;
  onLeaveSharedClass: () => void;
  librusSyncSettings: LibrusSyncSettings;
  onUpdateLibrusSyncSettings: (patch: Partial<LibrusSyncSettings>) => void;
  librusServerStatus: LibrusServerStatus;
  librusSyncing: boolean;
  librusLastDiff: LibrusSyncDiffSummary | null;
  librusSyncError: string | null;
  onSyncEncryptedFeed: (passphraseOverride?: string) => Promise<void>;
  onSyncLiveServer: (opts: {
    useServerCredentials?: boolean;
    login?: string;
    password?: string;
  }) => Promise<void>;
  onImportBookmarkletRaw: (raw: string) => Promise<void>;
  initialOpenLibrusSync?: boolean;
  discordSyncSettings: DiscordSyncSettings;
  onUpdateDiscordSyncSettings: (patch: Partial<DiscordSyncSettings>) => void;
  discordServerStatus: DiscordServerStatus;
  discordSyncing: boolean;
  discordLastResults: DiscordChannelSyncResult[] | null;
  discordSyncError: string | null;
  onSyncDiscordNow: () => Promise<void>;
  onOpenQuestCapture: (tab?: 'chat-drop' | 'class-capture') => void;
  googleSchoolSettings: GoogleSchoolSyncSettings;
  onUpdateGoogleSchoolSettings: (patch: Partial<GoogleSchoolSyncSettings>) => void;
  classroomCourses: GoogleClassroomCourse[];
  googleSchoolSyncing: boolean;
  googleSchoolLastSummary: GoogleSchoolSyncSummary | null;
  googleSchoolError: string | null;
  onSyncGoogleSchool: () => Promise<void>;
  onForceReconsentGoogle: () => Promise<void>;
  onOpenStealthArcade?: () => void;
}

const WEEKDAYS: DayOfWeek[] = [1, 2, 3, 4, 5];

export function SettingsPage({
  settings,
  onUpdateSettings,
  browserPermission,
  onRequestBrowserPermission,
  onSendPreviewNotification,
  commutePlaces,
  smartRules,
  exemptions,
  onToggleRule,
  onDeleteRule,
  onDeleteExemption,
  onUpdatePlaceDays,
  onAddCommutePlace,
  onDeleteCommutePlace,
  timetable,
  todayYmd,
  unreadMessagesCount,
  unreadAlertsCount,
  onOpenImportModal,
  onOpenMessagesSheet,
  onOpenAlertsDrawer,
  isExampleWorkspace,
  onLoadExampleWeek,
  onClearExampleSchedule,
  onResetWorkspace,
  ownerPin,
  onUnlockOwnerPin,
  onSetupOwnerPin,
  onLockOwnerPin,
  googleUser,
  hasGoogleToken,
  googleSigningIn,
  onGoogleSignIn,
  onGoogleSignOut,
  personalLastSyncedAt,
  personalStats,
  onSavePersonalSync,
  onLoadPersonalSync,
  classLink,
  onCreateSharedClass,
  onJoinSharedClass,
  onPullSharedClass,
  onPushSharedClass,
  onLeaveSharedClass,
  librusSyncSettings,
  onUpdateLibrusSyncSettings,
  librusServerStatus,
  librusSyncing,
  librusLastDiff,
  librusSyncError,
  onSyncEncryptedFeed,
  onSyncLiveServer,
  onImportBookmarkletRaw,
  initialOpenLibrusSync,
  discordSyncSettings,
  onUpdateDiscordSyncSettings,
  discordServerStatus,
  discordSyncing,
  discordLastResults,
  discordSyncError,
  onSyncDiscordNow,
  onOpenQuestCapture,
  googleSchoolSettings,
  onUpdateGoogleSchoolSettings,
  classroomCourses,
  googleSchoolSyncing,
  googleSchoolLastSummary,
  googleSchoolError,
  onSyncGoogleSchool,
  onForceReconsentGoogle,
  onOpenStealthArcade,
}: SettingsPageProps) {
  const lang: AppLanguage = settings.language || 'pl';
  const theme: AppTheme = settings.theme === 'light' ? 'light' : 'dark';
  const stealth: StealthArcadeSettings = {
    disguiseMode: settings.stealthArcade?.disguiseMode ?? false,
    soundEnabled: settings.stealthArcade?.soundEnabled ?? false,
    hideTargetPage: settings.stealthArcade?.hideTargetPage ?? 0,
    bossKeyCode: settings.stealthArcade?.bossKeyCode ?? 'Escape',
  };
  const updateStealth = (patch: Partial<StealthArcadeSettings>) => {
    onUpdateSettings({ stealthArcade: { ...stealth, ...patch } });
  };

  const [newPlaceName, setNewPlaceName] = useState('');
  const [newPlaceDays, setNewPlaceDays] = useState<DayOfWeek[]>([1, 3, 5]);
  const [showLibrusAutoSync, setShowLibrusAutoSync] = useState(Boolean(initialOpenLibrusSync));
  const [showDiscordSync, setShowDiscordSync] = useState(false);
  const [showSyncSection, setShowSyncSection] = useState(false);
  const [showStudySection, setShowStudySection] = useState(false);
  const [showRulesSection, setShowRulesSection] = useState(false);
  const scroll = useSavedScroll('settings');

  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const dayShort = (d: DayOfWeek) => {
    const pl: Record<DayOfWeek, string> = { 1: 'Pn', 2: 'Wt', 3: 'Śr', 4: 'Cz', 5: 'Pt' };
    const en: Record<DayOfWeek, string> = { 1: 'Mo', 2: 'Tu', 3: 'We', 4: 'Th', 5: 'Fr' };
    return lang === 'pl' ? pl[d] : en[d];
  };

  const handleAddPlace = (e: FormEvent) => {
    e.preventDefault();
    if (!newPlaceName.trim() || newPlaceDays.length === 0) return;
    onAddCommutePlace(newPlaceName.trim(), newPlaceDays);
    setNewPlaceName('');
  };

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (pinInput.trim().length < 4) {
      setPinError(tr(lang, 'PIN musi mieć co najmniej 4 znaki.', 'PIN must be at least 4 characters.'));
      return;
    }
    setPinBusy(true);
    const err = ownerPin.configured
      ? await onUnlockOwnerPin(pinInput.trim())
      : await onSetupOwnerPin(pinInput.trim());
    setPinBusy(false);
    if (err) setPinError(err);
    else setPinInput('');
  };

  return (
    <div
      ref={scroll.containerRef}
      onScroll={scroll.handleScroll}
      className="h-full w-full overflow-y-auto overscroll-contain"
    >
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-28 lg:pb-10 space-y-4">
        {/* Header */}
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            {tr(lang, 'Ustawienia', 'Settings')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 mt-0.5">
            {tr(
              lang,
              'Wygląd, synchronizacja Google Drive, nauka, reguły i import danych',
              'Appearance, Google Drive sync, study timing, rules, and data tools',
            )}
          </p>
        </div>

        {/* PWA Offline Install Card (auto-hides when already installed in standalone mode) */}
        <PWAInstallButton lang={lang} variant="card" />

        {/* Section 1: Appearance & Language + Quick Tools */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Theme & Language */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Wygląd i język', 'Appearance & Language')}
            </h2>

            {/* Theme Switch */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                  {tr(lang, 'Motyw', 'Theme')}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {tr(lang, 'Przełącz między ciemnym i jasnym', 'Switch between dark and light')}
                </div>
              </div>
              <div
                role="group"
                aria-label={tr(lang, 'Wybór motywu', 'Theme selector')}
                className="flex items-center p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl shrink-0"
              >
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'dark' })}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  {tr(lang, 'Ciemny', 'Dark')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'light' })}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  {tr(lang, 'Jasny', 'Light')}
                </button>
              </div>
            </div>

            {/* Language Switch */}
            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-slate-400 dark:text-zinc-500" />
                <div>
                  <div className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                    {tr(lang, 'Język', 'Language')}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">Polski / English</div>
                </div>
              </div>
              <div
                role="group"
                aria-label={tr(lang, 'Język aplikacji', 'App language')}
                className="flex items-center p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl shrink-0"
              >
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ language: 'pl' })}
                  className={`px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    lang === 'pl'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Polski
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ language: 'en' })}
                  className={`px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                    lang === 'en'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
          </section>

          {/* Import, Inbox & Data Tools */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Import, wiadomości i dane', 'Import, Messages & Data')}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onOpenImportModal}
                className="min-h-[44px] px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                {tr(lang, 'Import Librus', 'Import Librus')}
              </button>
              <button
                type="button"
                onClick={onOpenMessagesSheet}
                className="min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>
                  {tr(lang, 'Wiadomości', 'Messages')}
                  {unreadMessagesCount > 0 ? ` (${unreadMessagesCount})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenAlertsDrawer}
                className="min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Bell className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {tr(lang, 'Alerty', 'Alerts')}
                  {unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ''}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              {isExampleWorkspace ? (
                <button
                  type="button"
                  onClick={onClearExampleSchedule}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-900/60 rounded-xl whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {tr(lang, 'Wyczyść przykład', 'Clear Example')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onLoadExampleWeek}
                  className="px-3.5 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
                >
                  {tr(lang, 'Wczytaj przykład', 'Load Example Week')}
                </button>
              )}

              <button
                type="button"
                onClick={onResetWorkspace}
                className="px-3.5 min-h-[40px] text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl whitespace-nowrap"
              >
                {tr(lang, 'Wyczyść dane lokalne', 'Clear Local Data')}
              </button>
            </div>
          </section>
        </div>

        {/* Section 1B: School Profile & Stealth Break Mode */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* School Profile: Diary Number & Voivodeship */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Profil szkolny', 'School Profile')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {tr(
                  lang,
                  'Używane do powiadomień o szczęśliwym numerku i odliczania ferii zimowych.',
                  'Used for Lucky Number alerts and regional winter break countdowns.',
                )}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Hash className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                <div className="min-w-0">
                  <label
                    htmlFor="settings-diary-number"
                    className="block text-sm font-medium text-slate-800 dark:text-zinc-200"
                  >
                    {tr(lang, 'Twój numer w dzienniku', 'Your Class Diary Number')}
                  </label>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(lang, '1–45 (dla Szczęśliwego Numerka)', '1–45 (highlights your Lucky Number)')}
                  </div>
                </div>
              </div>
              <input
                id="settings-diary-number"
                type="number"
                min={1}
                max={45}
                value={settings.diaryNumber ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  if (!val) {
                    onUpdateSettings({ diaryNumber: undefined });
                    return;
                  }
                  const n = Math.max(1, Math.min(45, Math.round(Number(val))));
                  if (Number.isFinite(n)) onUpdateSettings({ diaryNumber: n });
                }}
                placeholder="—"
                className="w-20 min-h-[40px] px-3 text-center font-mono text-sm font-semibold tabular-nums bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500 shrink-0"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0" />
                <div className="min-w-0">
                  <label
                    htmlFor="settings-voivodeship"
                    className="block text-sm font-medium text-slate-800 dark:text-zinc-200"
                  >
                    {tr(lang, 'Województwo', 'Voivodeship')}
                  </label>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Terminy ferii zimowych', 'Winter break schedule')}
                  </div>
                </div>
              </div>
              <select
                id="settings-voivodeship"
                value={settings.voivodeship ?? 'mazowieckie'}
                onChange={(e) =>
                  onUpdateSettings({ voivodeship: e.target.value as PolishVoivodeship })
                }
                className="min-h-[40px] max-w-[190px] px-3 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
              >
                {POLISH_VOIVODESHIPS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {lang === 'pl' ? v.labelPl : v.labelEn}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* Hidden Stealth Break Mode & Boss Key */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                  <EyeOff className="h-4 w-4 text-slate-500 dark:text-zinc-400 shrink-0" />
                  <span>{tr(lang, 'Ukryta strefa przerw', 'Stealth Break Mode')}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {tr(
                    lang,
                    'Otwórz klawiszem F9, Alt+Shift+G, Ctrl+Shift+G lub 5 szybkimi kliknięciami w logo DayBell. Natychmiastowe ukrycie klawiszem Esc / Boss Key.',
                    'Open with F9, Alt+Shift+G, Ctrl+Shift+G, or 5 quick taps on the DayBell logo. Instant 0ms hide with Esc / Boss Key.',
                  )}
                </p>
              </div>
              {onOpenStealthArcade && (
                <button
                  type="button"
                  onClick={onOpenStealthArcade}
                  className="min-h-[38px] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  {tr(lang, 'Otwórz', 'Launch')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div className="space-y-1">
                <label
                  htmlFor="settings-boss-key"
                  className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400"
                >
                  {tr(lang, 'Klawisz ukrywania (Boss Key)', 'Instant Boss Key')}
                </label>
                <select
                  id="settings-boss-key"
                  value={stealth.bossKeyCode}
                  onChange={(e) =>
                    updateStealth({
                      bossKeyCode: e.target.value as StealthArcadeSettings['bossKeyCode'],
                    })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                >
                  <option value="Escape">Esc ({tr(lang, 'domyślnie', 'default')})</option>
                  <option value="Shift+H">Shift + H</option>
                  <option value="Backquote">` (Tylda / Backtick)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="settings-decoy-page"
                  className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400"
                >
                  {tr(lang, 'Ekran po ukryciu', 'Hide Target Screen')}
                </label>
                <select
                  id="settings-decoy-page"
                  value={String(stealth.hideTargetPage)}
                  onChange={(e) =>
                    updateStealth({
                      hideTargetPage:
                        e.target.value === 'decoy'
                          ? 'decoy'
                          : e.target.value === '2'
                            ? 2
                            : 0,
                    })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                >
                  <option value="decoy">
                    {tr(lang, 'Notatki i wzory (Ekran Decoy)', 'Study Notes & Formulas (Decoy Sheet)')}
                  </option>
                  <option value="0">{tr(lang, 'Dziś (Plan dnia)', 'Today (Daily Plan)')}</option>
                  <option value="2">{tr(lang, 'Nauka (Notatnik i Fokus)', 'Study Hub (Notes & Focus)')}</option>
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800 cursor-pointer">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                {tr(
                  lang,
                  'Domyślny kamuflaż notatnika (monochromatyczny)',
                  'Default monochrome notebook disguise mode',
                )}
              </span>
              <input
                type="checkbox"
                checked={stealth.disguiseMode}
                onChange={(e) => updateStealth({ disguiseMode: e.target.checked })}
                className="h-4 w-4 accent-blue-600 shrink-0"
              />
            </label>
          </section>
        </div>

        {/* Section 2A: Collapsible Automated Librus Synergia Sync */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLibrusAutoSync((v) => !v)}
            className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Auto-Sync z Librus Synergia', 'Librus Synergia Auto-Sync')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                {librusSyncSettings.enabled && librusSyncSettings.lastSyncedAt
                  ? tr(
                      lang,
                      'Aktywny · automatyczne pobieranie planu, odwołań, sprawdzianów i zadań',
                      'Active · automatic timetable, cancellations, tests & homework sync',
                    )
                  : tr(
                      lang,
                      'Harmonogram GitHub (szyfrowany), serwer na żywo lub zakładka 1-Tap SSO',
                      'Encrypted GitHub schedule, live server pull, or 1-Tap SSO bookmarklet',
                    )}
              </p>
            </div>
            {showLibrusAutoSync ? (
              <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showLibrusAutoSync && (
            <div className="p-4 sm:p-5 pt-3 border-t border-slate-100 dark:border-zinc-800">
              <LibrusAutoSyncPanel
                lang={lang}
                syncSettings={librusSyncSettings}
                onUpdateSyncSettings={onUpdateLibrusSyncSettings}
                serverStatus={librusServerStatus}
                ownerAiUnlocked={Boolean(ownerPin.token)}
                syncing={librusSyncing}
                lastDiff={librusLastDiff}
                syncError={librusSyncError}
                onSyncEncryptedFeed={onSyncEncryptedFeed}
                onSyncLiveServer={onSyncLiveServer}
                onImportBookmarkletRaw={onImportBookmarkletRaw}
              />
            </div>
          )}
        </section>

        {/* Section 2A-2: Collapsible Discord Read-Only Class Channels Sync */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDiscordSync((v) => !v)}
            className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Kanały Discord klasy (Bot tylko do odczytu)', 'Discord Class Channels (Read-Only Bot)')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                {discordSyncSettings.channels.length > 0
                  ? tr(
                      lang,
                      `${discordSyncSettings.channels.length} kanał(y): ${discordSyncSettings.channels.map((c) => c.label).join(', ')}`,
                      `${discordSyncSettings.channels.length} channel(s): ${discordSyncSettings.channels.map((c) => c.label).join(', ')}`,
                    )
                  : tr(
                      lang,
                      'Pobieraj #ogłoszenia i #sprawdziany z serwera klasy prosto do Skrzynki ($0)',
                      'Pull #announcements and #exams from your class server straight into Inbox ($0)',
                    )}
              </p>
            </div>
            {showDiscordSync ? (
              <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showDiscordSync && (
            <div className="p-4 sm:p-5 pt-3 border-t border-slate-100 dark:border-zinc-800">
              <DiscordSyncPanel
                lang={lang}
                settings={discordSyncSettings}
                onUpdateSettings={onUpdateDiscordSyncSettings}
                serverStatus={discordServerStatus}
                syncing={discordSyncing}
                lastResults={discordLastResults}
                syncError={discordSyncError}
                onSyncNow={onSyncDiscordNow}
                onOpenChatDrop={() => onOpenQuestCapture('chat-drop')}
              />
            </div>
          )}
        </section>

        {/* Section 2B: Collapsible Google Drive Personal & Shared Class Sync */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSyncSection((v) => !v)}
            className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(
                  lang,
                  'Google: Drive, Classroom, Gmail i klasa',
                  'Google: Drive, Classroom, Gmail & Class',
                )}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                {hasGoogleToken && googleUser
                  ? `${googleUser.email || googleUser.displayName || tr(lang, 'Połączono', 'Connected')}${classLink ? ` · ${classLink.className}` : ''}`
                  : tr(
                      lang,
                      'Kopia osobista, wspólny plan klasy, Classroom i szkolny Gmail',
                      'Personal backup, shared class, Classroom assignments & school Gmail',
                    )}
              </p>
            </div>
            {showSyncSection ? (
              <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showSyncSection && (
            <div className="p-4 sm:p-5 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <GoogleDriveSyncPanel
                lang={lang}
                googleUser={googleUser}
                hasToken={hasGoogleToken}
                signingIn={googleSigningIn}
                onSignIn={onGoogleSignIn}
                onSignOut={onGoogleSignOut}
                personalLastSyncedAt={personalLastSyncedAt}
                personalStats={personalStats}
                onSavePersonalSync={onSavePersonalSync}
                onLoadPersonalSync={onLoadPersonalSync}
                classLink={classLink}
                onCreateSharedClass={onCreateSharedClass}
                onJoinSharedClass={onJoinSharedClass}
                onPullSharedClass={onPullSharedClass}
                onPushSharedClass={onPushSharedClass}
                onLeaveSharedClass={onLeaveSharedClass}
                googleSchoolSettings={googleSchoolSettings}
                onUpdateGoogleSchoolSettings={onUpdateGoogleSchoolSettings}
                classroomCourses={classroomCourses}
                googleSchoolSyncing={googleSchoolSyncing}
                googleSchoolLastSummary={googleSchoolLastSummary}
                googleSchoolError={googleSchoolError}
                onSyncGoogleSchool={onSyncGoogleSchool}
                onForceReconsentGoogle={onForceReconsentGoogle}
              />
            </div>
          )}
        </section>

        {/* Section 3: Collapsible Study Timing, Packing & Alerts */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowStudySection((v) => !v)}
            className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Nauka, pakowanie i powiadomienia', 'Study Timing, Packing & Alerts')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                {tr(lang, 'Start nauki', 'Study')} {settings.studyStartTime} · {settings.dailyStudyMinutes} min/
                {tr(lang, 'dzień', 'day')} · {tr(lang, 'Sprawdzian', 'Exam')} {settings.majorTestLeadDays}d
              </p>
            </div>
            {showStudySection ? (
              <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showStudySection && (
            <div className="p-4 sm:p-5 pt-3 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <StudyStartAnchorControl
                settings={settings}
                timetable={timetable}
                exemptions={exemptions}
                referenceDateYmd={todayYmd}
                onUpdateSettings={onUpdateSettings}
              />

              <div className="bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                  {tr(lang, 'Ustawienia nauki i pakowania', 'Study & Packing Preferences')}
                </h3>

            {/* Packing schedule mode */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                {tr(lang, 'Kiedy pokazywać pakowanie w Dziś', 'When packing appears in Today')}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['evening', tr(lang, 'Wieczorem', 'Evening')],
                    ['morning', tr(lang, 'Rano', 'Morning')],
                    ['both', tr(lang, 'Oba', 'Both')],
                  ] as Array<[PackingScheduleMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateSettings({ packingSchedule: mode })}
                    className={`min-h-[40px] px-3 text-xs font-semibold rounded-xl border transition-colors ${
                      settings.packingSchedule === mode
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Study parameters */}
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <label className="space-y-1">
                <span className="block text-xs text-slate-600 dark:text-zinc-400">
                  {tr(lang, 'Nauka dziennie (min)', 'Study / day (min)')}
                </span>
                <input
                  type="number"
                  min={15}
                  max={180}
                  step={5}
                  value={settings.dailyStudyMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ dailyStudyMinutes: Math.max(15, Number(e.target.value) || 35) })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-xs text-slate-600 dark:text-zinc-400">
                  {tr(lang, 'Czas wolny (min)', 'Free time (min)')}
                </span>
                <input
                  type="number"
                  min={0}
                  max={240}
                  step={10}
                  value={settings.freeTimeMinutes ?? 30}
                  onChange={(e) =>
                    onUpdateSettings({
                      freeTimeMinutes: Math.max(0, Math.min(240, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-xs text-slate-600 dark:text-zinc-400">
                  {tr(lang, 'Dni nauki (sprawdzian)', 'Exam lead days')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={settings.majorTestLeadDays}
                  onChange={(e) =>
                    onUpdateSettings({ majorTestLeadDays: Math.max(1, Number(e.target.value) || 5) })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-xs text-slate-600 dark:text-zinc-400">
                  {tr(lang, 'Dni nauki (kartkówka)', 'Quiz lead days')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={settings.quizLeadDays}
                  onChange={(e) =>
                    onUpdateSettings({ quizLeadDays: Math.max(1, Number(e.target.value) || 3) })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                />
              </label>
            </div>

            {/* Toggles */}
            <div className="divide-y divide-slate-100 dark:divide-zinc-800 pt-1">
              <label className="py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Pokazuj bloki nauki do sprawdzianów', 'Show daily exam study blocks')}
                </span>
                <input
                  type="checkbox"
                  checked={settings.showStudyBlocks !== false}
                  onChange={(e) => onUpdateSettings({ showStudyBlocks: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Pokazuj przypomnienia o wypakowaniu plecaka', 'Show daily bag unpacking steps')}
                </span>
                <input
                  type="checkbox"
                  checked={settings.showUnpacking !== false}
                  onChange={(e) => onUpdateSettings({ showUnpacking: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>

              <label className="py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Przewijaj automatycznie w trybie Skupienia', 'Auto-advance in Focus Mode')}
                </span>
                <input
                  type="checkbox"
                  checked={settings.autoAdvanceOnCheck}
                  onChange={(e) => onUpdateSettings({ autoAdvanceOnCheck: e.target.checked })}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>

            {/* Browser Notifications */}
            <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {browserPermission === 'granted'
                  ? tr(lang, 'Powiadomienia przeglądarki: Włączone', 'Browser notifications: On')
                  : tr(lang, 'Powiadomienia przeglądarki', 'Browser notifications')}
              </span>
              <div className="flex items-center gap-2">
                {browserPermission === 'default' && (
                  <button
                    type="button"
                    onClick={onRequestBrowserPermission}
                    className="px-3 min-h-[36px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
                  >
                    {tr(lang, 'Włącz', 'Enable')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSendPreviewNotification}
                  className="px-3 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg"
                >
                  {tr(lang, 'Testuj alert', 'Test Alert')}
                </button>
              </div>
            </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 4: Collapsible Smart Rules, Commute Places & Exemptions */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRulesSection((v) => !v)}
            className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
          >
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                {tr(lang, 'Reguły automatyczne, miejsca i zwolnienia', 'Auto Rules, Commute Places & Exemptions')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {smartRules.length} {tr(lang, 'reguł', 'rules')} · {commutePlaces.length}{' '}
                {tr(lang, 'miejsc', 'places')} · {exemptions.length} {tr(lang, 'zwolnień', 'exemptions')}
              </p>
            </div>
            {showRulesSection ? (
              <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showRulesSection && (
            <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Commute Places */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  {tr(lang, 'Miejsca po drodze ze szkoły', 'Commute Stops (Shops / Library)')}
                </h3>
                {commutePlaces.map((place) => (
                  <div
                    key={place.id}
                    className="p-3 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {place.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteCommutePlace(place.id)}
                        className="p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      {WEEKDAYS.map((d) => {
                        const active = place.daysOfWeek.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? place.daysOfWeek.filter((x) => x !== d)
                                : [...place.daysOfWeek, d].sort((a, b) => a - b);
                              if (next.length > 0) onUpdatePlaceDays(place.id, next);
                            }}
                            className={`min-h-[34px] px-2.5 text-xs font-semibold rounded-lg border ${
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            {dayShort(d)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <form onSubmit={handleAddPlace} className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newPlaceName}
                      onChange={(e) => setNewPlaceName(e.target.value)}
                      placeholder={tr(lang, 'Nowe miejsce (np. Papierniczy)', 'New stop (e.g. Stationery shop)')}
                      className="flex-1 min-h-[40px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                    <button
                      type="submit"
                      className="px-3.5 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl inline-flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {tr(lang, 'Dodaj', 'Add')}
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    {WEEKDAYS.map((d) => {
                      const active = newPlaceDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setNewPlaceDays((prev) =>
                              prev.includes(d)
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== d)
                                  : prev
                                : [...prev, d].sort((a, b) => a - b),
                            )
                          }
                          className={`min-h-[32px] px-2.5 text-[11px] font-semibold rounded-lg border ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                              : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {dayShort(d)}
                        </button>
                      );
                    })}
                  </div>
                </form>
              </div>

              {/* Smart Rules & Exemptions */}
              <div className="space-y-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Aktywne reguły', 'Active Smart Rules')}
                  </h3>
                  {smartRules.length === 0 ? (
                    <p className="text-xs text-slate-400 dark:text-zinc-500">
                      {tr(lang, 'Brak reguł. Dodaj regułę przez przycisk +.', 'No smart rules yet. Add one via +.')}
                    </p>
                  ) : (
                    smartRules.map((rule) => (
                      <div
                        key={rule.id}
                        className="p-3 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-2"
                      >
                        <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={() => onToggleRule(rule.id)}
                            className="h-4 w-4 accent-blue-600 shrink-0"
                          />
                          <span className="text-xs font-medium text-slate-800 dark:text-zinc-200 truncate">
                            {rule.name}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => onDeleteRule(rule.id)}
                          className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {exemptions.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                      {tr(lang, 'Zwolnienia jednodniowe', 'One-Day Exemptions')}
                    </h3>
                    {exemptions.map((ex) => (
                      <div
                        key={ex.id}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-zinc-800"
                      >
                        <span className="text-slate-700 dark:text-zinc-300">
                          <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {formatShortDate(ex.date, lang)}
                          </span>{' '}
                          · {ex.reason}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteExemption(ex.id)}
                          className="p-1 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Optional Owner PIN Lock (only when server AI backend is running) */}
        {ownerPin.available && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {ownerPin.token ? (
                  <LockOpen className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Lock className="h-4 w-4 text-slate-400" />
                )}
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                    {tr(lang, 'PIN właściciela (AI serwera)', 'Owner AI PIN Lock')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {ownerPin.token
                      ? tr(lang, 'Odblokowane na tę sesję', 'Unlocked for this session')
                      : tr(lang, 'Chroni wbudowane AI na serwerze', 'Protects built-in server AI quota')}
                  </p>
                </div>
              </div>
              {ownerPin.token ? (
                <button
                  type="button"
                  onClick={onLockOwnerPin}
                  className="px-3.5 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 rounded-xl"
                >
                  {tr(lang, 'Zablokuj', 'Lock')}
                </button>
              ) : (
                <form onSubmit={handlePinSubmit} className="flex items-center gap-2">
                  <input
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="PIN"
                    className="w-32 min-h-[38px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                  />
                  <button
                    type="submit"
                    disabled={pinBusy}
                    className="px-3.5 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
                  >
                    {ownerPin.configured ? tr(lang, 'Odblokuj', 'Unlock') : tr(lang, 'Ustaw', 'Set')}
                  </button>
                </form>
              )}
            </div>
            {pinError && <div className="text-xs text-rose-600 dark:text-rose-400">{pinError}</div>}
          </section>
        )}
      </div>
    </div>
  );
}
