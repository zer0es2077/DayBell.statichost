import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Hash,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { AppLanguage, DiscordChannelConfig, DiscordSyncSettings } from '../types';
import { tr } from '../utils/i18n';
import {
  isValidDiscordChannelId,
  type DiscordChannelSyncResult,
  type DiscordServerStatus,
} from '../services/discordSync';

interface DiscordSyncPanelProps {
  lang: AppLanguage;
  settings: DiscordSyncSettings;
  onUpdateSettings: (patch: Partial<DiscordSyncSettings>) => void;
  serverStatus: DiscordServerStatus;
  syncing: boolean;
  lastResults: DiscordChannelSyncResult[] | null;
  syncError: string | null;
  onSyncNow: () => Promise<void>;
  onOpenChatDrop: () => void;
}

export function DiscordSyncPanel({
  lang,
  settings,
  onUpdateSettings,
  serverStatus,
  syncing,
  lastResults,
  syncError,
  onSyncNow,
  onOpenChatDrop,
}: DiscordSyncPanelProps) {
  const [channelIdInput, setChannelIdInput] = useState('');
  const [channelLabelInput, setChannelLabelInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(!serverStatus.configured);

  const handleAddChannel = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanedId = channelIdInput.trim();
    if (!isValidDiscordChannelId(cleanedId)) {
      setFormError(
        tr(
          lang,
          'ID kanału Discord musi mieć 17–21 cyfr (włącz Tryb Dewelopera w Discordzie → kliknij prawym kanał → Kopiuj ID).',
          'Discord Channel ID must be 17–21 digits (enable Developer Mode in Discord → right-click channel → Copy Channel ID).',
        ),
      );
      return;
    }
    if (settings.channels.some((c) => c.id === cleanedId)) {
      setFormError(tr(lang, 'Ten kanał jest już dodany.', 'This channel is already added.'));
      return;
    }
    if (settings.channels.length >= 8) {
      setFormError(tr(lang, 'Maksymalnie 8 kanałów na raz.', 'Up to 8 channels max.'));
      return;
    }

    const rawLabel = channelLabelInput.trim();
    const label = rawLabel
      ? rawLabel.startsWith('#')
        ? rawLabel
        : `#${rawLabel}`
      : `#${cleanedId.slice(-6)}`;

    const nextChannels: DiscordChannelConfig[] = [...settings.channels, { id: cleanedId, label }];
    onUpdateSettings({ channels: nextChannels, enabled: true });
    setChannelIdInput('');
    setChannelLabelInput('');
  };

  const handleRemoveChannel = (id: string) => {
    const nextChannels = settings.channels.filter((c) => c.id !== id);
    onUpdateSettings({ channels: nextChannels, enabled: nextChannels.length > 0 });
  };

  return (
    <div className="space-y-4">
      {/* Status Summary Row */}
      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {!serverStatus.available
              ? tr(lang, 'Hosting statyczny — użyj szybkiego wklejania czatu', 'Static hosting — use Chat Drop')
              : serverStatus.configured
                ? tr(lang, 'Bot Discord gotowy na serwerze ($0)', 'Discord Bot Ready on Server ($0)')
                : tr(lang, 'Brak DISCORD_BOT_TOKEN w Sekretach serwera', 'DISCORD_BOT_TOKEN not set in Secrets')}
          </div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">
            {!serverStatus.available
              ? tr(
                  lang,
                  'Tryb bota wymaga aktywnego serwera aplikacji. Zawsze możesz wkleić rozmowę w Szybkim Przechwytywaniu.',
                  'Live bot sync requires the app server. You can always paste chats via Quest Capture.',
                )
              : serverStatus.configured
                ? serverStatus.hasAllowlist
                  ? tr(
                      lang,
                      `Ograniczono do ${serverStatus.allowedChannelCount} dozwolonych kanałów klasy.`,
                      `Restricted to ${serverStatus.allowedChannelCount} allowlisted class channels.`,
                    )
                  : tr(
                      lang,
                      'Dodaj ID kanałów klasowych poniżej i kliknij Synchronizuj.',
                      'Add your class channel IDs below and tap Sync Now.',
                    )
                : tr(
                    lang,
                    'Dodaj darmowy token bota tylko do odczytu w Ustawienia → Sekrety (DISCORD_BOT_TOKEN).',
                    'Add a free read-only bot token in Settings → Secrets (DISCORD_BOT_TOKEN).',
                  )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenChatDrop}
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            {tr(lang, 'Wklej czat ręcznie', 'Paste Chat')}
          </button>

          {serverStatus.available && (
            <button
              type="button"
              disabled={syncing || !serverStatus.configured || settings.channels.length === 0}
              onClick={() => void onSyncNow()}
              className="inline-flex items-center gap-1.5 px-4 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl transition-colors whitespace-nowrap"
            >
              {syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {tr(lang, 'Synchronizuj Discord', 'Sync Discord')}
            </button>
          )}
        </div>
      </div>

      {/* Add Channel Form */}
      <form onSubmit={handleAddChannel} className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={channelIdInput}
            onChange={(e) => {
              setChannelIdInput(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={tr(lang, 'ID kanału (np. 123456789012345678)', 'Channel ID (e.g. 123456789012345678)')}
            className="min-h-[44px] px-3.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            value={channelLabelInput}
            onChange={(e) => setChannelLabelInput(e.target.value)}
            placeholder={tr(lang, 'Nazwa (np. #ogłoszenia, #zadania)', 'Label (e.g. #announcements, #homework)')}
            className="min-h-[44px] px-3.5 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] text-xs font-semibold text-white bg-slate-900 dark:bg-zinc-100 dark:text-zinc-950 hover:opacity-90 rounded-xl whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            {tr(lang, 'Dodaj kanał', 'Add Channel')}
          </button>
        </div>

        {formError && (
          <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </form>

      {/* Configured Channels List */}
      {settings.channels.length > 0 && (
        <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
          {settings.channels.map((ch) => (
            <div
              key={ch.id}
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-zinc-900"
            >
              <div className="min-w-0 flex items-center gap-2">
                <Hash className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    {ch.label}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                    {ch.id}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveChannel(ch.id)}
                aria-label={tr(lang, 'Usuń kanał', 'Remove channel')}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-lg"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Limit Selector & Last Sync Info */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-zinc-400">
        <div className="flex items-center gap-2">
          <span>{tr(lang, 'Wiadomości na kanał:', 'Messages per channel:')}</span>
          <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-lg">
            {[10, 20, 35].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onUpdateSettings({ maxMessagesPerChannel: n })}
                className={`px-2.5 min-h-[30px] font-mono tabular-nums rounded-md text-xs font-semibold transition-colors ${
                  settings.maxMessagesPerChannel === n
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {settings.lastSyncedAt && (
          <span className="font-mono tabular-nums">
            {tr(lang, 'Ostatnia sync:', 'Last sync:')}{' '}
            {new Date(settings.lastSyncedAt).toLocaleTimeString(lang === 'pl' ? 'pl-PL' : 'en-US', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        )}
      </div>

      {/* Sync Result / Error Feedback */}
      {syncError && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{syncError}</span>
        </div>
      )}

      {lastResults && lastResults.length > 0 && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1">
          {lastResults.map((r) => (
            <div key={r.id} className="text-xs flex items-center justify-between gap-2">
              <span className="font-medium text-slate-700 dark:text-zinc-200">{r.label}</span>
              {r.error ? (
                <span className="text-rose-600 dark:text-rose-400 text-right">{r.error}</span>
              ) : (
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                  <Check className="h-3.5 w-3.5" />
                  {r.count} {tr(lang, 'wiad.', 'msgs')}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Collapsible 4-Step Free Setup Guide */}
      <div className="border-t border-slate-100 dark:border-zinc-800 pt-2">
        <button
          type="button"
          onClick={() => setShowSetupGuide((v) => !v)}
          className="w-full min-h-[38px] flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
        >
          <span>{tr(lang, 'Jak założyć darmowego bota tylko do odczytu (2 min)', 'How to set up a free read-only bot (2 min)')}</span>
          {showSetupGuide ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showSetupGuide && (
          <ol className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-zinc-300 leading-relaxed list-decimal list-inside">
            <li>
              {tr(
                lang,
                'Wejdź na discord.com/developers/applications → New Application → zakładka Bot → włącz „Message Content Intent” i skopiuj token.',
                'Open discord.com/developers/applications → New Application → Bot tab → enable "Message Content Intent" and copy the Bot Token.',
              )}
            </li>
            <li>
              {tr(
                lang,
                'W OAuth2 → URL Generator zaznacz „bot”, uprawnienia tylko do odczytu („View Channels” + „Read Message History”) i zaproś bota na serwer klasy.',
                'In OAuth2 → URL Generator select "bot" with read-only permissions ("View Channels" + "Read Message History") and invite it to your class server.',
              )}
            </li>
            <li>
              {tr(
                lang,
                'Wklej token jako DISCORD_BOT_TOKEN w Sekretach aplikacji (opcjonalnie podaj DISCORD_ALLOWED_CHANNELS z listą ID kanałów po przecinku).',
                'Add the token as DISCORD_BOT_TOKEN in app Secrets (optionally add DISCORD_ALLOWED_CHANNELS with comma-separated channel IDs when sharing).',
              )}
            </li>
            <li>
              {tr(
                lang,
                'Włącz Tryb Dewelopera w ustawieniach Discorda, kliknij prawym na kanał (np. #sprawdziany) → Kopiuj ID kanału i dodaj powyżej.',
                'Enable Developer Mode in Discord settings, right-click a channel (e.g. #exams) → Copy Channel ID and add it above.',
              )}
            </li>
          </ol>
        )}
      </div>
    </div>
  );
}
