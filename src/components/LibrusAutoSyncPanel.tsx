import { useMemo, useState, type FormEvent } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppLanguage,
  LibrusSyncDiffSummary,
  LibrusSyncMode,
  LibrusSyncScope,
  LibrusSyncSettings,
} from '../types';
import { tr } from '../utils/i18n';
import { formatSyncDiffSummary } from '../utils/librusSmartMerge';
import {
  buildLibrusBookmarkletCode,
  clearSyncPassphrase,
  getSavedSyncPassphrase,
  saveSyncPassphrase,
  type LibrusServerStatus,
} from '../services/librusAutoSync';

interface LibrusAutoSyncPanelProps {
  lang: AppLanguage;
  syncSettings: LibrusSyncSettings;
  onUpdateSyncSettings: (patch: Partial<LibrusSyncSettings>) => void;
  serverStatus: LibrusServerStatus;
  ownerAiUnlocked: boolean;
  syncing: boolean;
  lastDiff: LibrusSyncDiffSummary | null;
  syncError: string | null;
  onSyncEncryptedFeed: (passphraseOverride?: string) => Promise<void>;
  onSyncLiveServer: (opts: {
    useServerCredentials?: boolean;
    login?: string;
    password?: string;
  }) => Promise<void>;
  onImportBookmarkletRaw: (raw: string) => Promise<void>;
}

const GITHUB_SECRET_NAMES = [
  'LIBRUS_LOGIN',
  'LIBRUS_PASSWORD',
  'DAYBELL_SYNC_PASSPHRASE',
] as const;

export function LibrusAutoSyncPanel({
  lang,
  syncSettings,
  onUpdateSyncSettings,
  serverStatus,
  ownerAiUnlocked,
  syncing,
  lastDiff,
  syncError,
  onSyncEncryptedFeed,
  onSyncLiveServer,
  onImportBookmarkletRaw,
}: LibrusAutoSyncPanelProps) {
  const [passphrase, setPassphrase] = useState<string>(() => getSavedSyncPassphrase());
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [showGithubGuide, setShowGithubGuide] = useState(!syncSettings.lastSyncedAt);
  const [showAdvancedFeed, setShowAdvancedFeed] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live server one-time credential form (strictly in-memory, cleared right after request)
  const [liveLogin, setLiveLogin] = useState('');
  const [livePassword, setLivePassword] = useState('');

  // Bookmarklet paste fallback
  const [bookmarkletPaste, setBookmarkletPaste] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const activeMode: LibrusSyncMode =
    syncSettings.mode === 'server-live' && !serverStatus.available
      ? 'github-feed'
      : syncSettings.mode;

  const bookmarkletCode = useMemo(() => {
    const originUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://daybell.app/';
    return buildLibrusBookmarkletCode(originUrl);
  }, []);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      setLocalError(
        tr(
          lang,
          'Brak dostępu do schowka — zaznacz i skopiuj ręcznie.',
          'Clipboard unavailable — please select and copy manually.',
        ),
      );
    }
  };

  const handleSaveAndSyncFeed = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleaned = passphrase.trim();
    if (cleaned.length < 8) {
      setLocalError(
        tr(
          lang,
          'Hasło szyfrowania musi mieć co najmniej 8 znaków (takie samo jak w GitHub Secrets).',
          'Passphrase must be at least 8 characters (matching DAYBELL_SYNC_PASSPHRASE in GitHub Secrets).',
        ),
      );
      return;
    }
    saveSyncPassphrase(cleaned);
    onUpdateSyncSettings({ enabled: true, mode: 'github-feed' });
    await onSyncEncryptedFeed(cleaned);
  };

  const handleClearPassphrase = () => {
    clearSyncPassphrase();
    setPassphrase('');
    onUpdateSyncSettings({ enabled: false });
  };

  const handleLiveFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!liveLogin.trim() || !livePassword) {
      setLocalError(
        tr(lang, 'Wpisz login i hasło Librus Synergia.', 'Enter your Librus Synergia login and password.'),
      );
      return;
    }
    const loginToUse = liveLogin.trim();
    const passToUse = livePassword;
    setLivePassword('');
    await onSyncLiveServer({ login: loginToUse, password: passToUse });
  };

  const handleBookmarkletSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!bookmarkletPaste.trim()) return;
    try {
      await onImportBookmarkletRaw(bookmarkletPaste);
      setBookmarkletPaste('');
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Niepoprawny format danych z zakładki.', 'Invalid bookmarklet sync data.'),
      );
    }
  };

  const toggleScope = (key: keyof LibrusSyncScope) => {
    const currentlyEnabled = syncSettings.scope[key] !== false;
    onUpdateSyncSettings({
      scope: {
        ...syncSettings.scope,
        [key]: !currentlyEnabled,
      },
    });
  };

  const formatSyncedTime = (iso: string | null | undefined) => {
    if (!iso) return null;
    try {
      const dt = new Date(iso);
      return dt.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const displayedError = localError || syncError;
  const formattedLastSync = formatSyncedTime(syncSettings.lastSyncedAt);

  return (
    <div className="space-y-4">
      {/* Mode Segmented Switcher */}
      <div
        role="group"
        aria-label={tr(lang, 'Tryb automatycznej synchronizacji Librus', 'Librus Auto-Sync mode')}
        className={`grid gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl ${
          serverStatus.available ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setLocalError(null);
            onUpdateSyncSettings({ mode: 'github-feed' });
          }}
          className={`min-h-[42px] px-2.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activeMode === 'github-feed'
              ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{tr(lang, 'Auto (GitHub)', 'Auto (GitHub)')}</span>
        </button>

        {serverStatus.available && (
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onUpdateSyncSettings({ mode: 'server-live' });
            }}
            className={`min-h-[42px] px-2.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              activeMode === 'server-live'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <Server className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{tr(lang, 'Na żywo', 'Live Server')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setLocalError(null);
            onUpdateSyncSettings({ mode: 'bookmarklet' });
          }}
          className={`min-h-[42px] px-2.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activeMode === 'bookmarklet'
              ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{tr(lang, 'Zakładka SSO', '1-Tap SSO')}</span>
        </button>
      </div>

      {/* Quiet Last Sync Line (no pill badges, no pulsing dots) */}
      {formattedLastSync && (
        <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-300">
            {tr(lang, 'Ostatnia synchronizacja:', 'Last synced:')} {formattedLastSync}
          </span>
          {lastDiff && (
            <>
              <span aria-hidden="true">·</span>
              <span>{formatSyncDiffSummary(lastDiff, lang)}</span>
            </>
          )}
        </div>
      )}

      {displayedError && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl leading-relaxed">
          {displayedError}
        </div>
      )}

      {/* MODE 1: Scheduled Encrypted GitHub Actions Feed */}
      {activeMode === 'github-feed' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveAndSyncFeed} className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                {tr(
                  lang,
                  'Hasło odszyfrowywania (DAYBELL_SYNC_PASSPHRASE)',
                  'Sync Decryption Passphrase (DAYBELL_SYNC_PASSPHRASE)',
                )}
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="h-4 w-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassphrase ? 'text' : 'password'}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={tr(lang, 'Min. 8 znaków (zapisane tylko na tym urządzeniu)', 'Min. 8 chars (stored locally on this device only)')}
                    autoComplete="off"
                    className="w-full min-h-[44px] pl-9 pr-10 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassphrase((v) => !v)}
                    aria-label={
                      showPassphrase
                        ? tr(lang, 'Ukryj hasło', 'Hide passphrase')
                        : tr(lang, 'Pokaż hasło', 'Show passphrase')
                    }
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 rounded-lg"
                  >
                    {showPassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                {tr(
                  lang,
                  'GitHub Actions pobiera Librusa 3× dziennie (Pn–Pt) i szyfruje plik AES-256-GCM. Hasło zostaje tylko w tej przeglądarce.',
                  'GitHub Actions fetches Librus 3× on school days and encrypts it with AES-256-GCM. Your passphrase stays strictly on this device.',
                )}
              </p>
            </div>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                {tr(lang, 'Synchronizuj automatycznie przy otwarciu DayBell', 'Auto-sync silently when opening DayBell')}
              </span>
              <input
                type="checkbox"
                checked={syncSettings.autoSyncOnOpen}
                onChange={(e) => onUpdateSyncSettings({ autoSyncOnOpen: e.target.checked })}
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={syncing}
                className="flex-1 min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {syncing
                  ? tr(lang, 'Sprawdzam Librusa...', 'Checking feed...')
                  : tr(lang, 'Sprawdź i zsynchronizuj teraz', 'Check & Sync Now')}
              </button>

              {passphrase && (
                <button
                  type="button"
                  onClick={handleClearPassphrase}
                  className="min-h-[44px] px-3.5 text-xs font-semibold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
                >
                  {tr(lang, 'Zapomnij hasło', 'Forget')}
                </button>
              )}
            </div>
          </form>

          {/* Collapsible 3-Step GitHub Secrets Checklist */}
          <div className="bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGithubGuide((v) => !v)}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
            >
              <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                {tr(
                  lang,
                  'Konfiguracja w 3 krokach (GitHub Secrets)',
                  '3-Step Setup Checklist (GitHub Secrets)',
                )}
              </span>
              {showGithubGuide ? (
                <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
              )}
            </button>

            {showGithubGuide && (
              <div className="px-3.5 pb-3.5 pt-1 border-t border-slate-200/70 dark:border-zinc-800 space-y-3 text-xs text-slate-600 dark:text-zinc-400">
                <ol className="space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>
                    {tr(
                      lang,
                      'W repozytorium na GitHubie otwórz Settings → Secrets and variables → Actions.',
                      'In your GitHub repo, open Settings → Secrets and variables → Actions.',
                    )}
                  </li>
                  <li>
                    {tr(
                      lang,
                      'Dodaj 3 sekrety repozytorium (login i hasło z Librus Synergia + wybrane hasło szyfrowania):',
                      'Add these 3 repository secrets (your Librus Synergia login/password + your chosen encryption passphrase):',
                    )}
                  </li>
                </ol>

                <div className="space-y-1.5">
                  {GITHUB_SECRET_NAMES.map((secretName) => (
                    <div
                      key={secretName}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg"
                    >
                      <code className="font-mono text-[11px] font-semibold text-slate-800 dark:text-zinc-200 truncate">
                        {secretName}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyText(secretName, secretName)}
                        className="min-h-[32px] px-2.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === secretName ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedKey === secretName
                          ? tr(lang, 'Skopiowano', 'Copied')
                          : tr(lang, 'Kopiuj', 'Copy')}
                      </button>
                    </div>
                  ))}
                </div>

                <p className="leading-relaxed">
                  <span className="font-semibold text-slate-800 dark:text-zinc-200">3.</span>{' '}
                  {tr(
                    lang,
                    'Uruchom raz workflow „Deploy DayBell to GitHub Pages” w zakładce Actions (potem działa sam 3× dziennie Pn–Pt). Wpisz to samo hasło szyfrowania wyżej.',
                    'Run the “Deploy DayBell to GitHub Pages” workflow once in the Actions tab (after that it runs 3× daily Mon–Fri automatically), then enter your passphrase above.',
                  )}
                </p>

                {/* Optional Advanced Feed URL */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedFeed((v) => !v)}
                    className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 underline"
                  >
                    {showAdvancedFeed
                      ? tr(lang, 'Ukryj adres pliku feed', 'Hide feed URL')
                      : tr(lang, 'Zaawansowane: adres pliku feed', 'Advanced: Custom feed URL')}
                  </button>
                  {showAdvancedFeed && (
                    <input
                      type="text"
                      value={syncSettings.feedUrl}
                      onChange={(e) => onUpdateSyncSettings({ feedUrl: e.target.value })}
                      placeholder="./librus-sync.enc.json"
                      className="mt-2 w-full min-h-[40px] px-3 text-xs font-mono bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-lg"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODE 2: On-Demand Live Server Sync */}
      {activeMode === 'server-live' && serverStatus.available && (
        <div className="space-y-3.5">
          {serverStatus.envConfigured && (
            <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl space-y-2.5">
              <div className="text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'Dane logowania Librus są zapisane w sekretach serwera. Kliknij poniżej, aby pobrać najnowszy plan od razu.',
                  'Librus credentials are configured in server secrets. Tap below to pull live updates right now.',
                )}
              </div>
              <button
                type="button"
                disabled={syncing || !ownerAiUnlocked}
                onClick={() => void onSyncLiveServer({ useServerCredentials: true })}
                className="w-full min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl inline-flex items-center justify-center gap-2"
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                {ownerAiUnlocked
                  ? tr(lang, 'Synchronizuj z Librus teraz', 'Sync Librus Now')
                  : tr(lang, 'Najpierw odblokuj PIN właściciela poniżej', 'Unlock Owner PIN below first')}
              </button>
            </div>
          )}

          <form onSubmit={handleLiveFormSubmit} className="space-y-3">
            <div className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
              {tr(
                lang,
                'Jednorazowe pobranie na żywo przez serwer — login i hasło Synergii nie są nigdzie zapisywane.',
                'One-time live pull via server — your Synergia login and password are never stored anywhere.',
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={liveLogin}
                onChange={(e) => setLiveLogin(e.target.value)}
                placeholder={tr(lang, 'Login Librus Synergia', 'Librus Synergia login')}
                autoComplete="username"
                className="min-h-[44px] px-3.5 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
              />
              <input
                type="password"
                value={livePassword}
                onChange={(e) => setLivePassword(e.target.value)}
                placeholder={tr(lang, 'Hasło Synergia', 'Synergia password')}
                autoComplete="current-password"
                className="min-h-[44px] px-3.5 text-xs sm:text-sm bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={syncing || !liveLogin.trim() || !livePassword}
              className="w-full min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl inline-flex items-center justify-center gap-2"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {syncing
                ? tr(lang, 'Łączenie z Librus Synergia...', 'Connecting to Librus Synergia...')
                : tr(lang, 'Pobierz teraz z Librusa', 'Pull Live from Librus')}
            </button>
          </form>
        </div>
      )}

      {/* MODE 3: Zero-Password 1-Tap SSO Bookmarklet */}
      {activeMode === 'bookmarklet' && (
        <div className="space-y-3.5">
          <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl space-y-3">
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              {tr(
                lang,
                'Idealne, gdy Twoja szkoła używa logowania Google/Microsoft SSO albo CAPTCHA — zero zapisanych haseł.',
                'Best when your school uses Google/Microsoft SSO or CAPTCHA — zero passwords stored anywhere.',
              )}
            </p>
            <ol className="text-xs text-slate-600 dark:text-zinc-400 space-y-1 list-decimal list-inside leading-relaxed">
              <li>
                {tr(
                  lang,
                  'Skopiuj kod zakładki poniżej i zapisz go jako adres URL dowolnej zakładki w przeglądarce.',
                  'Copy the bookmarklet code below and save it as the URL of a new browser bookmark.',
                )}
              </li>
              <li>
                {tr(
                  lang,
                  'Będąc zalogowanym na synergia.librus.pl, kliknij tę zakładkę — dane trafią automatycznie do DayBell.',
                  'While signed into synergia.librus.pl, tap that bookmark — DayBell opens and merges everything automatically.',
                )}
              </li>
            </ol>

            <button
              type="button"
              onClick={() => void copyText('bookmarklet', bookmarkletCode)}
              className="w-full min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl inline-flex items-center justify-center gap-2"
            >
              {copiedKey === 'bookmarklet' ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copiedKey === 'bookmarklet'
                ? tr(lang, 'Skopiowano zakładkę DayBell!', 'DayBell Bookmarklet Copied!')
                : tr(lang, 'Kopiuj zakładkę 1-Tap (SSO)', 'Copy 1-Tap SSO Bookmarklet')}
            </button>
          </div>

          {/* Direct Paste Receiver for Large Bookmarklet Payloads */}
          <form onSubmit={handleBookmarkletSubmit} className="space-y-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
              {tr(
                lang,
                'Lub wklej dane skopiowane przez zakładkę:',
                'Or paste sync payload copied by the bookmarklet:',
              )}
            </label>
            <textarea
              rows={3}
              value={bookmarkletPaste}
              onChange={(e) => setBookmarkletPaste(e.target.value)}
              placeholder='{"kind":"daybell-librus-sync",...}'
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
            />
            {bookmarkletPaste.trim() && (
              <button
                type="submit"
                disabled={syncing}
                className="w-full min-h-[44px] px-4 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
              >
                {tr(lang, 'Zastosuj synchronizację', 'Apply Sync Data')}
              </button>
            )}
          </form>
        </div>
      )}

      {/* Sync Scope Filter (preserved across all modes) */}
      <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2">
        <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
          {tr(lang, 'Co synchronizować z Librusa', 'What to pull from Librus')}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['timetable', tr(lang, 'Plan i odwołania', 'Timetable & Cancellations')],
              ['tests', tr(lang, 'Sprawdziany i kartkówki', 'Exams & Quizzes')],
              ['homework', tr(lang, 'Zadania domowe', 'Homework')],
              ['messages', tr(lang, 'Ogłoszenia i wiadomości', 'Notices & Messages')],
              ['grades', tr(lang, 'Oceny i średnia', 'Grades & GPA')],
              ['attendance', tr(lang, 'Frekwencja', 'Attendance')],
              ['luckyNumber', tr(lang, 'Szczęśliwy numerek', 'Lucky Number')],
            ] as Array<[keyof LibrusSyncScope, string]>
          ).map(([key, label]) => (
            <label
              key={key}
              className="min-h-[40px] px-3 py-2 flex items-center gap-2.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl cursor-pointer"
            >
              <input
                type="checkbox"
                checked={syncSettings.scope[key] !== false}
                onChange={() => toggleScope(key)}
                className="h-4 w-4 accent-blue-600 shrink-0"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300 truncate">
                {label}
              </span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
