import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarCheck2,
  Check,
  CheckSquare,
  ClipboardPaste,
  Copy,
  FileWarning,
  ListChecks,
  Sparkles,
  X,
} from 'lucide-react';
import type { AiCatchUpDigest, AppLanguage, ExemptionKind } from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';
import { parseOwnAiMessagesDigestResponse } from '../utils/messageLinker';
import { formatRequirementBadge, getSemanticItemVisual } from '../utils/librusClassifier';

interface AiCatchUpModalProps {
  open: boolean;
  mode: 'paste' | 'summary';
  initialDigest: AiCatchUpDigest | null;
  pendingMessageIds: string[];
  pendingMessageCount: number;
  todayYmd: string;
  lang: AppLanguage;
  onCopyPromptAgain: () => void;
  onClose: () => void;
  onCommitDigest: (payload: {
    digest: AiCatchUpDigest;
    selectedTestIndices: number[];
    selectedHomeworkIndices: number[];
    selectedTaskIndices: number[];
    selectedExemptionIndices: number[];
    skippedTestIndices?: number[];
    skippedHomeworkIndices?: number[];
    skippedTaskIndices?: number[];
    markProcessedRead: boolean;
  }) => void;
}

function exemptionKindLabel(kind: ExemptionKind, lang: AppLanguage): string {
  if (kind === 'skip-subject') return tr(lang, 'Odwołana lekcja', 'Skip Class');
  if (kind === 'skip-item') return tr(lang, 'Nie pakuj', 'Skip Item');
  if (kind === 'add-item') return tr(lang, 'Zabierz dodatkowo', 'Pack Extra');
  return tr(lang, 'Wcześniejsze wyjście', 'Early Dismissal');
}

export function AiCatchUpModal({
  open,
  mode,
  initialDigest,
  pendingMessageIds,
  pendingMessageCount,
  todayYmd,
  lang,
  onCopyPromptAgain,
  onClose,
  onCommitDigest,
}: AiCatchUpModalProps) {
  const [step, setStep] = useState<'paste' | 'summary'>(mode);
  const [isReadOnlyView, setIsReadOnlyView] = useState(mode === 'summary');
  const [rawInput, setRawInput] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [activeDigest, setActiveDigest] = useState<AiCatchUpDigest | null>(
    mode === 'summary' ? initialDigest : null,
  );
  const [copiedAgain, setCopiedAgain] = useState(false);

  const [checkedTests, setCheckedTests] = useState<Record<number, boolean>>({});
  const [checkedHomework, setCheckedHomework] = useState<Record<number, boolean>>({});
  const [checkedTasks, setCheckedTasks] = useState<Record<number, boolean>>({});
  const [checkedExemptions, setCheckedExemptions] = useState<Record<number, boolean>>({});
  const [markRead, setMarkRead] = useState(true);

  const initSelections = (digest: AiCatchUpDigest) => {
    const tMap: Record<number, boolean> = {};
    digest.tests.forEach((_, i) => {
      tMap[i] = true;
    });
    const hMap: Record<number, boolean> = {};
    digest.homework.forEach((_, i) => {
      hMap[i] = true;
    });
    const kMap: Record<number, boolean> = {};
    digest.tasks.forEach((_, i) => {
      kMap[i] = true;
    });
    const eMap: Record<number, boolean> = {};
    digest.exemptions.forEach((_, i) => {
      eMap[i] = true;
    });
    setCheckedTests(tMap);
    setCheckedHomework(hMap);
    setCheckedTasks(kMap);
    setCheckedExemptions(eMap);
  };

  useEffect(() => {
    if (!open) return;
    setParseError(null);
    setRawInput('');
    setCopiedAgain(false);
    setMarkRead(pendingMessageIds.length > 0);
    if (mode === 'summary' && initialDigest) {
      setStep('summary');
      setIsReadOnlyView(true);
      setActiveDigest(initialDigest);
      initSelections(initialDigest);
    } else {
      setStep('paste');
      setIsReadOnlyView(false);
      setActiveDigest(null);
    }
  }, [open, mode, initialDigest, pendingMessageIds.length]);

  if (!open) return null;

  const handleParse = (textOverride?: string) => {
    setParseError(null);
    const sourceText = textOverride ?? rawInput;
    const result = parseOwnAiMessagesDigestResponse({
      rawText: sourceText,
      processedMessageIds: pendingMessageIds,
      todayYmd,
      lang,
    });
    if (result.ok === false) {
      setParseError(result.error);
      return;
    }
    setActiveDigest(result.digest);
    initSelections(result.digest);
    setIsReadOnlyView(false);
    setStep('summary');
  };

  const handlePasteFromClipboard = async () => {
    setParseError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setParseError(
          tr(
            lang,
            'Schowek jest pusty. Skopiuj odpowiedź z AI i wklej ją poniżej.',
            'Clipboard is empty. Copy the AI response and paste it below.',
          ),
        );
        return;
      }
      setRawInput(clip);
      handleParse(clip);
    } catch {
      setParseError(
        tr(
          lang,
          'Przeglądarka zablokowała odczyt schowka — wklej ręcznie (Ctrl+V / przytrzymaj pole).',
          'Browser blocked clipboard read — paste manually into the box below.',
        ),
      );
    }
  };

  const handleCopyAgainClick = () => {
    onCopyPromptAgain();
    setCopiedAgain(true);
    setTimeout(() => setCopiedAgain(false), 2000);
  };

  const selectedTestIndices = activeDigest
    ? activeDigest.tests.map((_, i) => i).filter((i) => checkedTests[i])
    : [];
  const selectedHomeworkIndices = activeDigest
    ? activeDigest.homework.map((_, i) => i).filter((i) => checkedHomework[i])
    : [];
  const selectedTaskIndices = activeDigest
    ? activeDigest.tasks.map((_, i) => i).filter((i) => checkedTasks[i])
    : [];
  const selectedExemptionIndices = activeDigest
    ? activeDigest.exemptions.map((_, i) => i).filter((i) => checkedExemptions[i])
    : [];

  const totalExtractedCount = activeDigest
    ? activeDigest.tests.length +
      activeDigest.homework.length +
      activeDigest.tasks.length +
      activeDigest.exemptions.length
    : 0;

  const totalSelectedCount =
    selectedTestIndices.length +
    selectedHomeworkIndices.length +
    selectedTaskIndices.length +
    selectedExemptionIndices.length;

  const skippedTestIndices = activeDigest
    ? activeDigest.tests.map((t, i) => ({ t, i })).filter(({ t, i }) => t.isOptional && !checkedTests[i]).map(({ i }) => i)
    : [];
  const skippedHomeworkIndices = activeDigest
    ? activeDigest.homework.map((h, i) => ({ h, i })).filter(({ h, i }) => h.isOptional && !checkedHomework[i]).map(({ i }) => i)
    : [];
  const skippedTaskIndices = activeDigest
    ? activeDigest.tasks.map((t, i) => ({ t, i })).filter(({ t, i }) => t.isOptional && !checkedTasks[i]).map(({ i }) => i)
    : [];

  const handleCommit = () => {
    if (!activeDigest) return;
    onCommitDigest({
      digest: activeDigest,
      selectedTestIndices,
      selectedHomeworkIndices,
      selectedTaskIndices,
      selectedExemptionIndices,
      skippedTestIndices,
      skippedHomeworkIndices,
      skippedTaskIndices,
      markProcessedRead: markRead && pendingMessageIds.length > 0,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-950/65 dark:bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Podsumowanie wiadomości z AI', 'AI Messages Catch-Up')}
    >
      <div className="w-full max-h-[92dvh] sm:max-h-[88dvh] sm:max-w-2xl bg-white dark:bg-zinc-900 sm:border sm:border-slate-200 dark:sm:border-zinc-800 rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-900/70 flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 truncate">
                {step === 'paste'
                  ? tr(lang, 'Wklej odpowiedź AI', 'Paste AI Result')
                  : tr(lang, 'Najważniejsze w skrócie', 'Catch-Up Summary')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                {step === 'paste'
                  ? tr(
                      lang,
                      'Wklej JSON z ChatGPT, Gemini lub Claude — natychmiast dodasz terminy do kalendarza',
                      'Paste the JSON reply from ChatGPT, Gemini, or Claude to preview & sync to calendar',
                    )
                  : isReadOnlyView
                    ? tr(lang, 'Ostatnie zapisane podsumowanie wiadomości', 'Last saved message digest')
                    : tr(
                        lang,
                        'Sprawdź skrót najważniejszych spraw i wybierz co dodać do planu',
                        'Review the TL;DR highlights and pick what to add to your calendar',
                      )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5">
          {step === 'paste' && (
            <>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed flex-1 min-w-[200px]">
                  {tr(
                    lang,
                    '1. Skopiuj nowe wiadomości przyciskiem „Kopiuj dla AI”. 2. Wklej do wybranego AI. 3. Wklej tu całą odpowiedź.',
                    '1. Copy new messages with "Copy for AI". 2. Send to any AI. 3. Paste its reply below.',
                  )}
                </p>
                {pendingMessageCount > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyAgainClick}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-lg whitespace-nowrap"
                  >
                    {copiedAgain ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedAgain
                      ? tr(lang, 'Skopiowano', 'Copied')
                      : tr(lang, `Kopiuj prompt (${pendingMessageCount})`, `Copy Prompt (${pendingMessageCount})`)}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Odpowiedź JSON z AI', 'AI JSON Response')}
                  </label>
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[34px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    {tr(lang, 'Wklej ze schowka', 'Paste from Clipboard')}
                  </button>
                </div>

                <textarea
                  rows={9}
                  value={rawInput}
                  onChange={(e) => {
                    setRawInput(e.target.value);
                    if (parseError) setParseError(null);
                  }}
                  placeholder={tr(
                    lang,
                    '{\n  "kind": "daybell-ai-messages-digest",\n  "summaryHeadline": "...",\n  "keyTakeaways": [...]\n}',
                    '{\n  "kind": "daybell-ai-messages-digest",\n  "summaryHeadline": "...",\n  "keyTakeaways": [...]\n}',
                  )}
                  className="w-full p-3.5 font-mono text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                />
              </div>

              {parseError && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/70 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}
            </>
          )}

          {step === 'summary' && activeDigest && (
            <>
              {/* TL;DR Important Stuff Summary Card */}
              <section className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      {tr(lang, 'Najważniejsze sprawy (TL;DR)', 'Important Stuff (TL;DR)')}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50 leading-snug">
                      {activeDigest.summaryHeadline}
                    </h3>
                  </div>
                </div>

                {activeDigest.keyTakeaways.length > 0 && (
                  <ul className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-zinc-800">
                    {activeDigest.keyTakeaways.map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-zinc-200 leading-relaxed"
                      >
                        <span className="font-mono text-xs tabular-nums text-blue-600 dark:text-blue-400 font-semibold mt-0.5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Extracted Calendar Items */}
              {totalExtractedCount === 0 ? (
                <div className="p-4 rounded-xl bg-white dark:bg-zinc-950/60 border border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400 text-center">
                  {tr(
                    lang,
                    'Nie wykryto nowych sprawdzianów ani zadań do dodania do kalendarza — wszystkie ważne informacje są w skrócie powyżej.',
                    'No new exams or tasks to add to your calendar — everything important is in the summary above.',
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      {isReadOnlyView
                        ? tr(lang, `Elementy wykryte w tym podsumowaniu (${totalExtractedCount})`, `Items detected in this digest (${totalExtractedCount})`)
                        : tr(lang, `Gotowe do kalendarza (${totalSelectedCount}/${totalExtractedCount})`, `Ready for your calendar (${totalSelectedCount}/${totalExtractedCount})`)}
                    </h3>
                  </div>

                  {/* Exams / Tests */}
                  {activeDigest.tests.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                        <FileWarning className="h-3.5 w-3.5" />
                        <span>{tr(lang, 'Sprawdziany i kartkówki', 'Exams & Quizzes')}</span>
                      </div>
                      <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
                        {activeDigest.tests.map((test, idx) => {
                          const checked = Boolean(checkedTests[idx]);
                          const vis = getSemanticItemVisual('exam', lang);
                          const req = formatRequirementBadge(Boolean(test.isOptional), lang);
                          return (
                            <div
                              key={idx}
                              className={`w-full px-3.5 py-3 min-h-[52px] flex items-start gap-3 text-left bg-white dark:bg-zinc-900 ${vis.leftBorderClass}`}
                            >
                              {!isReadOnlyView && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCheckedTests((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                  }
                                  className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'border-slate-300 dark:border-zinc-600'
                                  }`}
                                  aria-label={tr(lang, 'Uwzględnij sprawdzian', 'Toggle exam')}
                                >
                                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                </button>
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${vis.tagClass}`}>
                                    {vis.label}
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${req.className}`}>
                                    {req.label}
                                  </span>
                                  <span className="font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400">
                                    {formatShortDate(test.date, lang)} · {test.category}
                                  </span>
                                </div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                  {test.subject}: {test.title}
                                </div>
                                {test.description && test.description !== test.title && (
                                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                                    {test.description}
                                  </div>
                                )}
                                {!isReadOnlyView && test.isOptional && (
                                  <div className="flex items-center gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => setCheckedTests((prev) => ({ ...prev, [idx]: true }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        checked
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Tak, robię', 'Yes, do it')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCheckedTests((prev) => ({ ...prev, [idx]: false }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        !checked
                                          ? 'bg-slate-700 dark:bg-zinc-200 text-white dark:text-zinc-900'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Pomiń', 'Skip')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Homework */}
                  {activeDigest.homework.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>{tr(lang, 'Prace domowe i materiały', 'Homework & Supplies')}</span>
                      </div>
                      <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
                        {activeDigest.homework.map((hw, idx) => {
                          const checked = Boolean(checkedHomework[idx]);
                          const vis = getSemanticItemVisual('homework', lang);
                          const req = formatRequirementBadge(Boolean(hw.isOptional), lang);
                          return (
                            <div
                              key={idx}
                              className={`w-full px-3.5 py-3 min-h-[52px] flex items-start gap-3 text-left bg-white dark:bg-zinc-900 ${vis.leftBorderClass}`}
                            >
                              {!isReadOnlyView && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCheckedHomework((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                  }
                                  className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'border-slate-300 dark:border-zinc-600'
                                  }`}
                                  aria-label={tr(lang, 'Uwzględnij pracę domową', 'Toggle homework')}
                                >
                                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                </button>
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${vis.tagClass}`}>
                                    {vis.label}
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${req.className}`}>
                                    {req.label}
                                  </span>
                                  <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
                                    {formatShortDate(hw.dueDate, lang)} · {hw.subject}
                                  </span>
                                </div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                  {hw.title}
                                </div>
                                {hw.neededSupplies.length > 0 && (
                                  <div className="text-xs text-emerald-700 dark:text-emerald-400">
                                    {tr(lang, 'Spakować:', 'Pack:')} {hw.neededSupplies.join(', ')}
                                  </div>
                                )}
                                {!isReadOnlyView && hw.isOptional && (
                                  <div className="flex items-center gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => setCheckedHomework((prev) => ({ ...prev, [idx]: true }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        checked
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Tak, robię', 'Yes, do it')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCheckedHomework((prev) => ({ ...prev, [idx]: false }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        !checked
                                          ? 'bg-slate-700 dark:bg-zinc-200 text-white dark:text-zinc-900'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Pomiń', 'Skip')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* One-Off Tasks */}
                  {activeDigest.tasks.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400">
                        <CheckSquare className="h-3.5 w-3.5" />
                        <span>{tr(lang, 'Sprawy i zadania do załatwienia', 'Tasks & Errands')}</span>
                      </div>
                      <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
                        {activeDigest.tasks.map((task, idx) => {
                          const checked = Boolean(checkedTasks[idx]);
                          const vis = getSemanticItemVisual('task', lang);
                          const req = formatRequirementBadge(Boolean(task.isOptional), lang);
                          return (
                            <div
                              key={idx}
                              className={`w-full px-3.5 py-3 min-h-[52px] flex items-start gap-3 text-left bg-white dark:bg-zinc-900 ${vis.leftBorderClass}`}
                            >
                              {!isReadOnlyView && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCheckedTasks((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                  }
                                  className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'border-slate-300 dark:border-zinc-600'
                                  }`}
                                  aria-label={tr(lang, 'Uwzględnij zadanie', 'Toggle task')}
                                >
                                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                </button>
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${vis.tagClass}`}>
                                    {vis.label}
                                  </span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${req.className}`}>
                                    {req.label}
                                  </span>
                                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                                    {formatShortDate(task.deadlineDate, lang)}
                                    {task.priority === 'urgent' && (
                                      <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                        {' '}· {tr(lang, 'Pilne', 'Urgent')}
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                  {task.title}
                                </div>
                                {task.notes && (
                                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                                    {task.notes}
                                  </div>
                                )}
                                {!isReadOnlyView && task.isOptional && (
                                  <div className="flex items-center gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => setCheckedTasks((prev) => ({ ...prev, [idx]: true }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        checked
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Tak, robię', 'Yes, do it')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCheckedTasks((prev) => ({ ...prev, [idx]: false }))}
                                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold ${
                                        !checked
                                          ? 'bg-slate-700 dark:bg-zinc-200 text-white dark:text-zinc-900'
                                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      {tr(lang, 'Pomiń', 'Skip')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Exemptions / Schedule Changes */}
                  {activeDigest.exemptions.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
                        <ListChecks className="h-3.5 w-3.5" />
                        <span>{tr(lang, 'Zmiany w planie i plecaku', 'Schedule & Packing Updates')}</span>
                      </div>
                      <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden">
                        {activeDigest.exemptions.map((ex, idx) => {
                          const checked = Boolean(checkedExemptions[idx]);
                          const vis = getSemanticItemVisual('exemption', lang);
                          return (
                            <button
                              key={idx}
                              type="button"
                              disabled={isReadOnlyView}
                              onClick={() =>
                                setCheckedExemptions((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className={`w-full px-3.5 py-3 min-h-[52px] flex items-start gap-3 text-left bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800/50 disabled:hover:bg-white dark:disabled:hover:bg-zinc-900 transition-colors ${vis.leftBorderClass}`}
                            >
                              {!isReadOnlyView && (
                                <span
                                  className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                    checked
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'border-slate-300 dark:border-zinc-600'
                                  }`}
                                >
                                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                                </span>
                              )}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="font-mono text-xs tabular-nums text-orange-600 dark:text-orange-400">
                                  {formatShortDate(ex.date, lang)} · {exemptionKindLabel(ex.kind, lang)}
                                  {ex.customDismissalTime ? ` (${ex.customDismissalTime})` : ''}
                                </div>
                                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                                  {ex.subject || ex.itemLabel || ex.reason}
                                </div>
                                {(ex.subject || ex.itemLabel) && ex.reason && (
                                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                                    {ex.reason}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-950/80 shrink-0 space-y-3">
          {step === 'paste' ? (
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 min-h-[44px] text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 rounded-xl"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={!rawInput.trim()}
                onClick={() => handleParse()}
                className="inline-flex items-center gap-2 px-5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-xl transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                {tr(lang, 'Pokaż podsumowanie', 'Preview Summary')}
              </button>
            </div>
          ) : isReadOnlyView ? (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setStep('paste');
                  setIsReadOnlyView(false);
                }}
                className="px-4 min-h-[44px] text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl"
              >
                {tr(lang, 'Wklej nową odpowiedź AI', 'Paste New AI Result')}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
              >
                {tr(lang, 'Gotowe', 'Done')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {pendingMessageIds.length > 0 && (
                <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markRead}
                    onChange={(e) => setMarkRead(e.target.checked)}
                    className="h-4 w-4 accent-blue-600 rounded"
                  />
                  <span>
                    {tr(
                      lang,
                      `Oznacz te ${pendingMessageIds.length} wiadomości jako przeczytane`,
                      `Mark these ${pendingMessageIds.length} messages as read`,
                    )}
                  </span>
                </label>
              )}

              <div className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('paste')}
                  className="px-4 min-h-[44px] text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-zinc-800 rounded-xl"
                >
                  {tr(lang, 'Wróć', 'Back')}
                </button>
                <button
                  type="button"
                  onClick={handleCommit}
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors"
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  {totalSelectedCount > 0
                    ? tr(
                        lang,
                        `Dodaj do kalendarza (${totalSelectedCount})`,
                        `Add to Calendar (${totalSelectedCount})`,
                      )
                    : tr(lang, 'Zapisz podsumowanie', 'Save Summary')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
