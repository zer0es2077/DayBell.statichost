import { useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { AppLanguage, DigestAnalysis, SchoolMessage } from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';

interface MessagesViewProps {
  messages: SchoolMessage[];
  digest: DigestAnalysis | null;
  analyzing: boolean;
  aiError: string | null;
  onRunAnalysis: () => void;
  onAddManualMessage: (msg: Omit<SchoolMessage, 'id' | 'source'>) => void;
  todayYmd: string;
  ownerAiUnlocked: boolean;
  lang: AppLanguage;
}

type MessageFilter = 'all' | 'message' | 'announcement' | 'action';

export function MessagesView({
  messages,
  digest,
  analyzing,
  aiError,
  onRunAnalysis,
  onAddManualMessage,
  todayYmd,
  ownerAiUnlocked,
  lang,
}: MessagesViewProps) {
  const [filter, setFilter] = useState<MessageFilter>('all');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showAddForm, setShowAddForm] = useState(false);

  const [kind, setKind] = useState<'message' | 'announcement'>('message');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [body, setBody] = useState('');

  const filteredMessages = messages.filter((m) => {
    const summary = digest?.messageSummaries[m.id];
    if (filter === 'message' && m.kind !== 'message') return false;
    if (filter === 'announcement' && m.kind !== 'announcement') return false;
    if (filter === 'action') {
      const isAction =
        summary?.urgency === 'urgent' || summary?.urgency === 'action' || m.unread;
      if (!isAction) return false;
    }
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      m.title.toLowerCase().includes(q) ||
      m.author.toLowerCase().includes(q) ||
      m.body.toLowerCase().includes(q) ||
      (summary?.summary.toLowerCase().includes(q) ?? false)
    );
  });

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

  return (
    <div className="space-y-5">
      <section className="bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Skrót wiadomości', 'Message Summary')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(lang, 'Wiadomości i ogłoszenia szkolne z Librusa', 'School notices and messages from Librus')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {tr(lang, 'Dodaj wiadomość', 'Add Notice')}
            </button>
            {ownerAiUnlocked && (
              <button
                type="button"
                onClick={onRunAnalysis}
                disabled={analyzing || messages.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl whitespace-nowrap"
              >
                {analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : digest ? (
                  <RefreshCw className="h-3.5 w-3.5" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {analyzing
                  ? tr(lang, 'Streszczanie...', 'Summarizing...')
                  : tr(lang, 'Streść AI', 'AI Summary')}
              </button>
            )}
          </div>
        </div>

        {aiError && (
          <div className="mt-3 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl">
            {aiError}
          </div>
        )}

        {digest && digest.executiveBrief.length > 0 ? (
          <ul className="mt-3.5 space-y-2">
            {digest.executiveBrief.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-zinc-200">
                <span className="font-mono text-xs text-slate-400 dark:text-zinc-500 mt-0.5 tabular-nums">
                  0{idx + 1}
                </span>
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-slate-500 dark:text-zinc-400">
            {messages.length === 0
              ? tr(lang, 'Brak wiadomości. Dodaj ogłoszenie powyżej lub zaimportuj z Librusa.', 'No messages yet. Add a notice above or import from Librus.')
              : tr(lang, `${messages.length} zapisanych wiadomości poniżej.`, `${messages.length} saved notices below.`)}
          </p>
        )}
      </section>

      {showAddForm && (
        <form
          onSubmit={handleAdd}
          className="bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'message' | 'announcement')}
              className="min-h-[40px] px-3 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            >
              <option value="message">{tr(lang, 'Wiadomość', 'Teacher Message')}</option>
              <option value="announcement">{tr(lang, 'Ogłoszenie', 'Announcement')}</option>
            </select>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr(lang, 'Temat / Tytuł', 'Subject / Title')}
              className="min-h-[40px] px-3 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            />
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={tr(lang, 'Nadawca', 'Sender')}
              className="min-h-[40px] px-3 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
            />
          </div>
          <textarea
            rows={4}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr(lang, 'Treść wiadomości...', 'Message body...')}
            className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 min-h-[38px] text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200"
            >
              {tr(lang, 'Anuluj', 'Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
            >
              {tr(lang, 'Dodaj', 'Add')}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto no-scrollbar">
          {(
            [
              ['all', tr(lang, 'Wszystkie', 'All')],
              ['message', tr(lang, 'Wiadomości', 'Messages')],
              ['announcement', tr(lang, 'Ogłoszenia', 'Announcements')],
              ['action', tr(lang, 'Pilne', 'Action')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3 min-h-[34px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                filter === id
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 sm:flex-initial">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr(lang, 'Szukaj...', 'Search...')}
            className="w-full sm:w-56 pl-8 pr-3 min-h-[38px] text-xs bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
          />
        </div>
      </div>

      <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl divide-y divide-slate-100 dark:divide-zinc-800">
        {filteredMessages.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
            {tr(lang, 'Brak pasujących wiadomości.', 'No messages match this filter.')}
          </div>
        ) : (
          filteredMessages.map((msg) => {
            const summary = digest?.messageSummaries[msg.id];
            const linkedPacking =
              digest?.extractedPackingItems.filter((p) => p.sourceMessageId === msg.id) ?? [];
            const isExpanded = Boolean(expandedIds[msg.id]);

            return (
              <article key={msg.id} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-zinc-100">{msg.title}</h4>
                  <div className="text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                    <span>{msg.author}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">{msg.date}</span>
                  </div>
                </div>

                {summary ? (
                  <div className="space-y-1.5">
                    <p className="text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">{summary.summary}</p>
                    {linkedPacking.length > 0 && (
                      <div className="text-xs text-blue-600 dark:text-blue-400">
                        {tr(lang, 'Do spakowania:', 'Packing:')}{' '}
                        {linkedPacking.map((p) => `${p.item} (${formatShortDate(p.targetDate, lang)})`).join(', ')}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-zinc-400 line-clamp-2">{msg.body}</p>
                )}

                <button
                  type="button"
                  onClick={() => setExpandedIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {isExpanded ? (
                    <>
                      {tr(lang, 'Ukryj pełną treść', 'Hide full text')}
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      {tr(lang, 'Pokaż pełną treść', 'Read full message')}
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>

                {isExpanded && (
                  <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 text-xs leading-relaxed text-slate-600 dark:text-zinc-300 whitespace-pre-wrap">
                    {msg.body}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
