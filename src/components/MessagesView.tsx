import { useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  FileWarning,
  Loader2,
  Mail,
  Megaphone,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AiCatchUpDigest,
  AppLanguage,
  DigestAnalysis,
  LessonSlot,
  MessageConvertDraft,
  SchoolMessage,
} from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';
import {
  analyzeMessageLinks,
  buildOwnAiMessagesDigestPrompt,
  compareMessagesNewestFirst,
  formatMessageChannelLabel,
  getMessagesAfterLastRead,
} from '../utils/messageLinker';

interface MessagesViewProps {
  messages: SchoolMessage[];
  timetable: LessonSlot[];
  digest: DigestAnalysis | null;
  lastAiCatchUpDigest?: AiCatchUpDigest | null;
  analyzing: boolean;
  aiError: string | null;
  onRunAnalysis: () => void;
  onAddManualMessage: (msg: Omit<SchoolMessage, 'id' | 'source'>) => void;
  onToggleRead: (messageId: string, unread: boolean) => void;
  onToggleDismissed: (messageId: string, dismissed: boolean) => void;
  onMarkAllRead: () => void;
  onConvertMessage: (draft: MessageConvertDraft) => void;
  onOpenAiCatchUpPaste: (targetMessageIds: string[]) => void;
  onOpenLastAiSummary?: () => void;
  onOpenQuestCapture?: (tab?: 'chat-drop' | 'class-capture') => void;
  todayYmd: string;
  ownerAiUnlocked: boolean;
  lang: AppLanguage;
}

type MessageFilter =
  | 'all'
  | 'unread'
  | 'announcement'
  | 'message'
  | 'librus'
  | 'discord'
  | 'messenger'
  | 'classroom'
  | 'gmail'
  | 'captures'
  | 'hidden';

export function MessagesView({
  messages,
  timetable,
  digest,
  lastAiCatchUpDigest,
  analyzing,
  aiError,
  onRunAnalysis,
  onAddManualMessage,
  onToggleRead,
  onToggleDismissed,
  onMarkAllRead,
  onConvertMessage,
  onOpenAiCatchUpPaste,
  onOpenLastAiSummary,
  onOpenQuestCapture,
  todayYmd,
  ownerAiUnlocked,
  lang,
}: MessagesViewProps) {
  const [filter, setFilter] = useState<MessageFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [copiedAiState, setCopiedAiState] = useState<'idle' | 'copied' | 'error'>('idle');

  const [kind, setKind] = useState<'message' | 'announcement'>('announcement');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');

  const timetableSubjects = useMemo(
    () => Array.from(new Set(timetable.map((l) => l.subject.trim()).filter(Boolean))),
    [timetable],
  );

  const sortedMessages = useMemo(
    () => [...messages].sort(compareMessagesNewestFirst),
    [messages],
  );

  const activeMessages = useMemo(
    () => sortedMessages.filter((m) => !m.dismissed),
    [sortedMessages],
  );
  const hiddenMessages = useMemo(
    () => sortedMessages.filter((m) => Boolean(m.dismissed)),
    [sortedMessages],
  );
  const unreadActiveCount = useMemo(
    () => activeMessages.filter((m) => m.unread !== false).length,
    [activeMessages],
  );

  // Messages & ogłoszenia newer than the last read message (falls back to newest 5 active if all read)
  const messagesAfterLastRead = useMemo(
    () => getMessagesAfterLastRead(messages),
    [messages],
  );
  const aiTargetMessages = useMemo(
    () =>
      messagesAfterLastRead.length > 0 ? messagesAfterLastRead : activeMessages.slice(0, 5),
    [messagesAfterLastRead, activeMessages],
  );

  const filteredMessages = useMemo(() => {
    const baseList = filter === 'hidden' ? hiddenMessages : activeMessages;
    return baseList.filter((m) => {
      const ch = m.channel || 'librus';
      if (filter === 'unread' && m.unread === false) return false;
      if (filter === 'announcement' && m.kind !== 'announcement') return false;
      if (filter === 'message' && m.kind !== 'message') return false;
      if (filter === 'librus' && ch !== 'librus') return false;
      if (filter === 'discord' && ch !== 'discord') return false;
      if (filter === 'messenger' && ch !== 'messenger') return false;
      if (filter === 'classroom' && ch !== 'classroom') return false;
      if (filter === 'gmail' && ch !== 'gmail') return false;
      if (filter === 'captures' && ch !== 'voice' && ch !== 'whiteboard') return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const summary = digest?.messageSummaries[m.id];
      return (
        m.title.toLowerCase().includes(q) ||
        m.author.toLowerCase().includes(q) ||
        m.body.toLowerCase().includes(q) ||
        (m.channelDetail?.toLowerCase().includes(q) ?? false) ||
        (summary?.summary.toLowerCase().includes(q) ?? false)
      );
    });
  }, [activeMessages, hiddenMessages, filter, search, digest]);

  const dynamicSourceFilters = useMemo(() => {
    const counts = {
      discord: 0,
      messenger: 0,
      classroom: 0,
      gmail: 0,
      captures: 0,
    };
    for (const m of activeMessages) {
      const ch = m.channel || 'librus';
      if (ch === 'discord') counts.discord += 1;
      else if (ch === 'messenger') counts.messenger += 1;
      else if (ch === 'classroom') counts.classroom += 1;
      else if (ch === 'gmail') counts.gmail += 1;
      else if (ch === 'voice' || ch === 'whiteboard') counts.captures += 1;
    }
    const tabs: Array<[MessageFilter, string, number]> = [];
    if (counts.discord > 0) tabs.push(['discord', 'Discord', counts.discord]);
    if (counts.messenger > 0) tabs.push(['messenger', 'Messenger', counts.messenger]);
    if (counts.classroom > 0) tabs.push(['classroom', 'Classroom', counts.classroom]);
    if (counts.gmail > 0) tabs.push(['gmail', 'Gmail', counts.gmail]);
    if (counts.captures > 0) tabs.push(['captures', tr(lang, 'Z lekcji', 'In-Class'), counts.captures]);
    return tabs;
  }, [activeMessages, lang]);

  const handleCopyForAi = async () => {
    if (aiTargetMessages.length === 0) return;
    const promptText = buildOwnAiMessagesDigestPrompt({
      messages: aiTargetMessages,
      timetableSubjects,
      todayYmd,
      lang,
    });
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedAiState('copied');
      setTimeout(() => setCopiedAiState('idle'), 2600);
    } catch {
      setCopiedAiState('error');
      setTimeout(() => setCopiedAiState('idle'), 2600);
    }
  };

  const handleToggleExpand = (msg: SchoolMessage) => {
    const nextExpanded = !expandedIds[msg.id];
    setExpandedIds((prev) => ({ ...prev, [msg.id]: nextExpanded }));
    if (nextExpanded && msg.unread !== false) {
      onToggleRead(msg.id, false);
    }
  };

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    onAddManualMessage({
      kind,
      title: title.trim(),
      author: author.trim() || tr(lang, 'Nauczyciel', 'Teacher'),
      date: todayYmd,
      body: body.trim(),
      unread: true,
    });
    setTitle('');
    setAuthor('');
    setBody('');
    setShowAddForm(false);
  };

  const triggerConvert = (msg: SchoolMessage, convertKind: 'homework' | 'exam' | 'task') => {
    const links = analyzeMessageLinks(msg, timetableSubjects, todayYmd);
    const snippet = msg.body.trim() && msg.body.trim() !== msg.title.trim()
      ? msg.body.trim().slice(0, 260)
      : `${msg.author} (${msg.date})`;
    onConvertMessage({
      kind: convertKind,
      title: msg.title.slice(0, 110),
      subject: links.primarySubject,
      date: links.primaryDate,
      notes: snippet,
      sourceMessageId: msg.id,
    });
  };

  return (
    <div className="space-y-4">
      {/* Own-AI Catch-Up Bridge Card */}
      <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{tr(lang, 'Szybki skrót przez własne AI', 'Own-AI Catch-Up')}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
              {messagesAfterLastRead.length > 0
                ? tr(
                    lang,
                    `${messagesAfterLastRead.length} now${messagesAfterLastRead.length === 1 ? 'a wiadomość / ogłoszenie' : 'ych wiadomości i ogłoszeń'} od ostatniej przeczytanej. Skopiuj do ChatGPT / Gemini / Claude i wklej wynik, by dostać skrót i gotowe wpisy do kalendarza.`,
                    `${messagesAfterLastRead.length} new message${messagesAfterLastRead.length === 1 ? '' : 's'} & notice${messagesAfterLastRead.length === 1 ? '' : 's'} since your last read item. Copy into ChatGPT, Gemini, or Claude, then paste the reply for a TL;DR popup & 1-tap calendar sync.`,
                  )
                : tr(
                    lang,
                    'Wszystko przeczytane. Możesz nadal skopiować ostatnie wiadomości dla AI lub otworzyć ostatnie podsumowanie.',
                    'All caught up. You can still copy your latest messages for AI or reopen your last summary.',
                  )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenQuestCapture && (
              <button
                type="button"
                onClick={() => onOpenQuestCapture('chat-drop')}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-900/70 hover:border-blue-500 rounded-xl whitespace-nowrap"
              >
                <Mic className="h-3.5 w-3.5" />
                {tr(lang, 'Czat / Głos', 'Capture')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {tr(lang, 'Dodaj', 'Add')}
            </button>
            {ownerAiUnlocked && (
              <button
                type="button"
                onClick={onRunAnalysis}
                disabled={analyzing || activeMessages.length === 0}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 disabled:opacity-50 rounded-xl whitespace-nowrap"
              >
                {analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {tr(lang, 'Streść (Właściciel)', 'Owner AI')}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={aiTargetMessages.length === 0}
            onClick={() => void handleCopyForAi()}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl transition-colors whitespace-nowrap"
          >
            {copiedAiState === 'copied' ? (
              <Check className="h-4 w-4" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copiedAiState === 'copied'
              ? tr(lang, 'Skopiowano! Wklej do AI', 'Copied! Paste into AI')
              : copiedAiState === 'error'
                ? tr(lang, 'Nie udało się skopiować', 'Copy failed')
                : messagesAfterLastRead.length > 0
                  ? tr(
                      lang,
                      `Kopiuj nowe dla AI (${messagesAfterLastRead.length})`,
                      `Copy New for AI (${messagesAfterLastRead.length})`,
                    )
                  : tr(
                      lang,
                      `Kopiuj ostatnie dla AI (${aiTargetMessages.length})`,
                      `Copy Latest for AI (${aiTargetMessages.length})`,
                    )}
          </button>

          <button
            type="button"
            onClick={() => onOpenAiCatchUpPaste(aiTargetMessages.map((m) => m.id))}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-800 dark:text-zinc-100 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl transition-colors whitespace-nowrap"
          >
            <ClipboardPaste className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            {tr(lang, 'Wklej wynik AI', 'Paste AI Result')}
          </button>

          {lastAiCatchUpDigest && onOpenLastAiSummary && (
            <button
              type="button"
              onClick={onOpenLastAiSummary}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-xl transition-colors whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {tr(lang, 'Ostatni skrót', 'Last Summary')}
            </button>
          )}
        </div>

        {aiError && (
          <div className="px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl">
            {aiError}
          </div>
        )}

        {digest && digest.executiveBrief.length > 0 && (
          <ul className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-1.5">
            {digest.executiveBrief.map((bullet, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-zinc-200"
              >
                <span className="font-mono text-xs text-slate-400 dark:text-zinc-500 mt-0.5 tabular-nums">
                  0{idx + 1}
                </span>
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Optional Manual Message / Notice Form */}
      {showAddForm && (
        <form
          onSubmit={handleAdd}
          className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'message' | 'announcement')}
              className="min-h-[42px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            >
              <option value="announcement">{tr(lang, 'Ogłoszenie', 'Announcement')}</option>
              <option value="message">{tr(lang, 'Wiadomość', 'Teacher Message')}</option>
            </select>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr(lang, 'Temat / Tytuł', 'Subject / Title')}
              className="min-h-[42px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            />
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={tr(lang, 'Nadawca', 'Sender')}
              className="min-h-[42px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            />
          </div>
          <textarea
            rows={4}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr(lang, 'Treść wiadomości lub ogłoszenia...', 'Message or announcement body...')}
            className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 min-h-[40px] text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200"
            >
              {tr(lang, 'Anuluj', 'Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
            >
              {tr(lang, 'Dodaj', 'Add')}
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs + Search + Mark All Read */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          data-no-swipe="true"
          className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto no-scrollbar"
        >
          {(
            [
              ['all', tr(lang, 'Wszystkie', 'All'), activeMessages.length],
              ['unread', tr(lang, 'Nowe', 'Unread'), unreadActiveCount],
              [
                'announcement',
                tr(lang, 'Ogłoszenia', 'Notices'),
                activeMessages.filter((m) => m.kind === 'announcement').length,
              ],
              [
                'message',
                tr(lang, 'Wiadomości', 'Messages'),
                activeMessages.filter((m) => m.kind === 'message').length,
              ],
              ...dynamicSourceFilters,
              ['hidden', tr(lang, 'Ukryte', 'Hidden'), hiddenMessages.length],
            ] as Array<[MessageFilter, string, number]>
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filter === id
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <span>{label}</span>
              {count > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-zinc-500">
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr(lang, 'Szukaj...', 'Search...')}
              className="w-full pl-8 pr-3 min-h-[40px] text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
            />
          </div>

          {unreadActiveCount > 0 && filter !== 'hidden' && (
            <button
              type="button"
              onClick={onMarkAllRead}
              title={tr(lang, 'Oznacz wszystkie jako przeczytane', 'Mark all read')}
              className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap shrink-0"
            >
              <CheckCheck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">{tr(lang, 'Przeczytane', 'Mark read')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Messages & Announcements List */}
      <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
        {filteredMessages.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <div className="text-sm font-semibold text-slate-700 dark:text-zinc-300">
              {filter === 'hidden'
                ? tr(lang, 'Brak ukrytych ogłoszeń.', 'No hidden notices.')
                : filter === 'unread'
                  ? tr(lang, 'Wszystkie wiadomości są przeczytane.', 'All caught up — no unread messages.')
                  : tr(lang, 'Brak pasujących wiadomości.', 'No messages match this filter.')}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Wiadomości i ogłoszenia pojawią się automatycznie po synchronizacji z Librusem.',
                'Messages and announcements sync automatically from Librus.',
              )}
            </p>
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const summary = digest?.messageSummaries[msg.id];
            const linkedPacking =
              digest?.extractedPackingItems.filter((p) => p.sourceMessageId === msg.id) ?? [];
            const links = analyzeMessageLinks(msg, timetableSubjects, todayYmd);
            const isExpanded = Boolean(expandedIds[msg.id]);
            const isUnread = msg.unread !== false;
            const dateRangeLabel = msg.endDate
              ? `${msg.date} → ${msg.endDate}`
              : msg.date;

            return (
              <article
                key={msg.id}
                className={`transition-colors ${
                  isUnread && !msg.dismissed ? 'bg-white dark:bg-zinc-900' : 'bg-slate-50/40 dark:bg-zinc-950/30'
                }`}
              >
                {/* Clickable Message Summary Row */}
                <div className="px-4 sm:px-5 py-3.5 space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleExpand(msg)}
                    className="w-full text-left space-y-1.5 group"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 shrink-0 ${
                            isUnread && !msg.dismissed
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400 dark:text-zinc-500'
                          }`}
                        >
                          {msg.kind === 'announcement' ? (
                            <Megaphone className="h-4 w-4" />
                          ) : (
                            <Mail className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <h4
                            className={`text-sm leading-snug ${
                              isUnread && !msg.dismissed
                                ? 'font-bold text-slate-900 dark:text-zinc-50'
                                : 'font-semibold text-slate-600 dark:text-zinc-300'
                            }`}
                          >
                            {msg.title}
                          </h4>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            {msg.channel && msg.channel !== 'librus' && (
                              <>
                                <span className="font-semibold text-slate-700 dark:text-zinc-300">
                                  {formatMessageChannelLabel(msg.channel, lang)}
                                  {msg.channelDetail ? ` ${msg.channelDetail}` : ''}
                                </span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span>{msg.author}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{dateRangeLabel}</span>
                            {links.linkedSubjects.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-blue-600 dark:text-blue-400 font-medium">
                                  {links.linkedSubjects.slice(0, 2).join(', ')}
                                </span>
                              </>
                            )}
                            {links.mentionedDates.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                  <CalendarDays className="h-3 w-3" />
                                  {links.mentionedDates
                                    .slice(0, 2)
                                    .map((d) => formatShortDate(d, lang))
                                    .join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <span className="mt-0.5 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-zinc-200 shrink-0">
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </span>
                    </div>

                    {!isExpanded && (
                      <p className="pl-6.5 text-xs sm:text-sm text-slate-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                        {summary ? summary.summary : msg.body}
                      </p>
                    )}
                  </button>

                  {linkedPacking.length > 0 && (
                    <div className="pl-6.5 text-xs text-blue-600 dark:text-blue-400">
                      {tr(lang, 'Do spakowania:', 'Packing:')}{' '}
                      {linkedPacking
                        .map((p) => `${p.item} (${formatShortDate(p.targetDate, lang)})`)
                        .join(', ')}
                    </div>
                  )}

                  {/* Expanded Full Message Body + 1-Tap Action Strip */}
                  {isExpanded && (
                    <div className="pl-6.5 pt-2 space-y-3">
                      <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-zinc-200 whitespace-pre-wrap break-words">
                        {msg.body}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => triggerConvert(msg, 'homework')}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
                        >
                          <BookOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          {tr(lang, '+ Praca domowa', '+ Homework')}
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerConvert(msg, 'exam')}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
                        >
                          <FileWarning className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                          {tr(lang, '+ Sprawdzian', '+ Exam')}
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerConvert(msg, 'task')}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl whitespace-nowrap"
                        >
                          <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          {tr(lang, '+ Zadanie', '+ Task')}
                        </button>

                        <div className="flex-1" />

                        <button
                          type="button"
                          onClick={() => onToggleRead(msg.id, !isUnread)}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl whitespace-nowrap"
                        >
                          {isUnread ? (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              {tr(lang, 'Przeczytane', 'Mark read')}
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              {tr(lang, 'Nieprzeczytane', 'Mark unread')}
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleDismissed(msg.id, !msg.dismissed)}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl whitespace-nowrap"
                        >
                          {msg.dismissed ? (
                            <>
                              <RotateCcw className="h-3.5 w-3.5" />
                              {tr(lang, 'Przywróć', 'Restore')}
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5" />
                              {tr(lang, 'Ukryj', 'Dismiss')}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
