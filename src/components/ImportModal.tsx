import { useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { AppLanguage, ImportBatchResult } from '../types';
import { tr } from '../utils/i18n';
import {
  buildOwnAiImportPrompt,
  parseLibrusTextLocally,
  parseOwnAiJsonResponse,
} from '../utils/localLibrusParser';
import { parseVulcanTextLocally } from '../utils/studyEngines';
import type { OwnerPinState } from './HomeImportPage';
import { ImportReviewModal } from './ImportReviewModal';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  lang: AppLanguage;
  todayYmd: string;
  weekStartYmd: string;
  ownerPin: OwnerPinState;
  onUnlockOwnerPin: (pin: string) => Promise<string | null>;
  onSetupOwnerPin: (pin: string) => Promise<string | null>;
  onLockOwnerPin: () => void;
  onConfirmImport: (batch: ImportBatchResult) => void;
  onOpenAutoSync?: () => void;
}

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function ImportModal({
  open,
  onClose,
  lang,
  todayYmd,
  weekStartYmd,
  ownerPin,
  onUnlockOwnerPin,
  onSetupOwnerPin,
  onLockOwnerPin,
  onConfirmImport,
  onOpenAutoSync,
}: ImportModalProps) {
  const [mode, setMode] = useState<'own-ai' | 'local-paste' | 'owner-ai'>('own-ai');
  const [pasteSource, setPasteSource] = useState<'librus' | 'vulcan'>('librus');
  const [ownAiJson, setOwnAiJson] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [localPasteText, setLocalPasteText] = useState('');

  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<'image/png' | 'image/jpeg' | 'image/webp' | null>(null);

  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [previewBatch, setPreviewBatch] = useState<ImportBatchResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const isOwnerUnlocked = Boolean(ownerPin.token);

  const readImageFile = (file: File) => {
    setImportError(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setImportError(
        tr(lang, 'Obsługiwane są tylko zrzuty PNG, JPEG lub WebP.', 'Only PNG, JPEG, or WebP screenshots are supported.'),
      );
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImportError(tr(lang, 'Zrzut ekranu musi mieć mniej niż 5 MB.', 'Screenshot must be under 5 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      setImagePreviewUrl(dataUrl);
      setImageBase64(dataUrl.split(',')[1] || '');
      setImageMime(file.type as 'image/png' | 'image/jpeg' | 'image/webp');
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && isOwnerUnlocked) {
      setMode('owner-ai');
      readImageFile(file);
    }
  };

  const handlePasteAny = (e: ClipboardEvent<HTMLDivElement>) => {
    if (!isOwnerUnlocked) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          setMode('owner-ai');
          readImageFile(file);
          return;
        }
      }
    }
  };

  const handleCopyOwnAiPrompt = async () => {
    const prompt = buildOwnAiImportPrompt(todayYmd, weekStartYmd);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2600);
    } catch {
      setImportError(
        tr(lang, 'Brak dostępu do schowka — zezwól przeglądarce na kopiowanie.', 'Could not access clipboard.'),
      );
    }
  };

  const handleRunOwnAiImport = (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    const res = parseOwnAiJsonResponse(ownAiJson, todayYmd, weekStartYmd);
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    setPreviewBatch(res.batch);
  };

  const handleRunLocalPaste = (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    if (localPasteText.trim().length < 5) {
      setImportError(
        tr(lang, 'Wklej co najmniej jedną lekcję, sprawdzian lub zadanie.', 'Paste at least one lesson, test, or homework line.'),
      );
      return;
    }
    const batch =
      pasteSource === 'vulcan'
        ? parseVulcanTextLocally(localPasteText, todayYmd, weekStartYmd)
        : parseLibrusTextLocally(localPasteText, todayYmd, weekStartYmd);
    if (
      batch.lessons.length +
        batch.homework.length +
        batch.tests.length +
        (batch.oneOffTasks?.length ?? 0) +
        (batch.exemptions?.length ?? 0) +
        batch.messages.length ===
      0
    ) {
      setImportError(
        tr(
          lang,
          'Nie rozpoznano żadnych pozycji. Dopisz godziny (08:00-08:45) albo słowa Sprawdzian / Zadanie.',
          'No recognizable lines found. Add times (08:00-08:45) or keywords like Sprawdzian / Zadanie.',
        ),
      );
      return;
    }
    setPreviewBatch(batch);
  };

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (pinInput.trim().length < 4) {
      setPinError(tr(lang, 'PIN musi mieć co najmniej 4 znaki.', 'Enter a PIN with at least 4 characters.'));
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

  const handleOwnerScreenshotImport = async (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    if (!ownerPin.token) {
      setImportError(tr(lang, 'Najpierw odblokuj PIN właściciela.', 'Unlock with your Owner PIN first.'));
      return;
    }
    if (!imageBase64 || !imageMime) {
      setImportError(tr(lang, 'Wybierz lub wklej zrzut z Librusa.', 'Attach or paste a Librus screenshot first.'));
      return;
    }
    setImportLoading(true);
    try {
      const res = await fetch('/api/ai/import-screenshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerPin.token}`,
        },
        body: JSON.stringify({
          imageBase64,
          mimeType: imageMime,
          today: todayYmd,
          weekStart: weekStartYmd,
        }),
      });
      const payload = (await res.json()) as { imported?: ImportBatchResult; error?: string };
      if (!res.ok || !payload.imported) {
        throw new Error(
          payload.error || tr(lang, 'Nie udało się odczytać danych ze zrzutu.', 'Could not extract data from screenshot.'),
        );
      }
      setPreviewBatch(payload.imported);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : tr(lang, 'Błąd importu.', 'Import failed.'));
    } finally {
      setImportLoading(false);
    }
  };

  const confirmReviewedAndClose = (reviewedBatch: ImportBatchResult) => {
    onConfirmImport(reviewedBatch);
    setPreviewBatch(null);
    setOwnAiJson('');
    setLocalPasteText('');
    setImagePreviewUrl(null);
    setImageBase64(null);
    setImageMime(null);
    onClose();
  };

  const reviewSourceLabel =
    mode === 'own-ai'
      ? tr(lang, 'Import Own-AI JSON', 'Own-AI JSON Import')
      : mode === 'owner-ai'
        ? tr(lang, 'Zrzut ekranu Librus', 'Librus Screenshot')
        : pasteSource === 'vulcan'
          ? 'Vulcan UONET+'
          : tr(lang, 'Wklejony tekst z Librusa', 'Librus Pasted Text');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/75 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onPaste={handlePasteAny}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full sm:max-w-2xl bg-white dark:bg-zinc-900 border-t sm:border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[92dvh] flex flex-col overflow-hidden sheet-enter shadow-xl">
        <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="import-modal-title" className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Importuj z Librusa / Vulcana', 'Import from Librus / Vulcan')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(
                lang,
                'Wczytaj plan lekcji, sprawdziany, zadania i ogłoszenia w kilka sekund',
                'Bring in your timetable, exams, homework, and notices in seconds',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {onOpenAutoSync && (
            <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  {tr(lang, 'Chcesz automatyczny sync z Librusa?', 'Want hands-free Librus Auto-Sync?')}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                  {tr(
                    lang,
                    'Szyfrowany harmonogram GitHub, serwer na żywo lub zakładka 1-Tap SSO.',
                    'Encrypted GitHub schedule, live server pull, or 1-Tap SSO bookmarklet.',
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAutoSync();
                }}
                className="min-h-[38px] px-3 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {tr(lang, 'Skonfiguruj', 'Set Up')}
              </button>
            </div>
          )}

          {/* Segmented Mode Switcher */}
          <div
            className={`grid gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 rounded-xl ${
              ownerPin.available ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setMode('own-ai');
                setImportError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'own-ai'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tr(lang, 'Własne AI', 'Own AI')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('local-paste');
                setImportError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'local-paste'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tr(lang, 'Wklej tekst', 'Paste Text')}</span>
            </button>
            {ownerPin.available && (
              <button
                type="button"
                onClick={() => {
                  setMode('owner-ai');
                  setImportError(null);
                  setPinError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'owner-ai'
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                {isOwnerUnlocked ? (
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{tr(lang, 'Zrzut (PIN)', 'Screenshot')}</span>
              </button>
            )}
          </div>

          {importError && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl">
              {importError}
            </div>
          )}

          {/* Mode 1: Own AI Prompt + JSON */}
          {mode === 'own-ai' && (
            <form onSubmit={handleRunOwnAiImport} className="space-y-3.5">
              <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-zinc-300 min-w-0 leading-relaxed flex-1">
                  <span className="font-semibold text-slate-900 dark:text-zinc-100">1.</span>{' '}
                  {tr(
                    lang,
                    'Skopiuj prompt i wyślij ze zrzutem planu Librusa do Gemini lub ChatGPT.',
                    'Copy the prompt and send it with a Librus screenshot to your own Gemini or ChatGPT.',
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyOwnAiPrompt()}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap shrink-0"
                >
                  {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPrompt
                    ? tr(lang, 'Skopiowano!', 'Copied!')
                    : tr(lang, 'Kopiuj prompt', 'Copy Prompt')}
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300">
                  2. {tr(lang, 'Wklej odpowiedź JSON tutaj:', 'Paste the JSON response here:')}
                </label>
                <textarea
                  rows={6}
                  value={ownAiJson}
                  onChange={(e) => setOwnAiJson(e.target.value)}
                  placeholder='{"lessons": [...], "homework": [...], "tests": [...]}'
                  className="w-full px-3.5 py-2.5 text-xs font-mono bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={!ownAiJson.trim()}
                className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl transition-colors"
              >
                {tr(lang, 'Sprawdź i podglądaj import', 'Preview Import')}
              </button>
            </form>
          )}

          {/* Mode 2: Local Paste Parser (Librus & Vulcan UONET+) */}
          {mode === 'local-paste' && (
            <form onSubmit={handleRunLocalPaste} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setPasteSource('librus');
                    setImportError(null);
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                    pasteSource === 'librus'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Librus Synergia
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasteSource('vulcan');
                    setImportError(null);
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                    pasteSource === 'vulcan'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Vulcan UONET+
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                {pasteSource === 'vulcan'
                  ? tr(
                      lang,
                      'Skopiuj plan lekcji, sprawdziany lub zadania domowe z dziennika Vulcan UONET+ i wklej poniżej — działa w 100% lokalnie i trafia do ekranu Przeglądu Importu.',
                      'Copy your timetable, exams, or homework from Vulcan UONET+ and paste below — parsed 100% locally and sent to Import Review.',
                    )
                  : tr(
                      lang,
                      'Skopiuj tekst z Librusa (plan lekcji, zadania, sprawdziany) i wklej poniżej — działa w 100% lokalnie bez AI.',
                      'Copy text from Librus (timetable, homework, tests) and paste below — parsed 100% locally.',
                    )}
              </p>
              <textarea
                rows={7}
                value={localPasteText}
                onChange={(e) => setLocalPasteText(e.target.value)}
                placeholder={
                  pasteSource === 'vulcan'
                    ? tr(
                        lang,
                        'Poniedziałek 12.05.2025\n1 08:00 - 08:45 Matematyka s. 204\n15.05.2025\tMatematyka\tSprawdzian\tFunkcja kwadratowa\n16.05.2025\tFizyka\tZadanie domowe\tZad. 4 str. 52',
                        'Monday 12.05.2025\n1 08:00 - 08:45 Math s. 204\n15.05.2025\tMath\tExam\tQuadratic functions',
                      )
                    : tr(
                        lang,
                        'Poniedziałek\n08:00-08:45 Matematyka s. 204\n08:55-09:40 Język polski s. 112\nSprawdzian Matematyka 15.05 Funkcja kwadratowa',
                        'Monday\n08:00-08:45 Math room 204\n08:55-09:40 English room 112\nTest Math 15.05 Quadratic functions',
                      )
                }
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!localPasteText.trim()}
                className="w-full min-h-[46px] px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl transition-colors"
              >
                {tr(lang, 'Rozpoznaj i podglądaj', 'Parse & Preview')}
              </button>
            </form>
          )}

          {/* Mode 3: Owner AI Screenshot */}
          {mode === 'owner-ai' && ownerPin.available && (
            <div className="space-y-3.5">
              {!isOwnerUnlocked ? (
                <form onSubmit={handlePinSubmit} className="space-y-3 p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    <Lock className="h-4 w-4 text-blue-500" />
                    {ownerPin.configured
                      ? tr(lang, 'Odblokuj PIN właściciela', 'Unlock Owner PIN')
                      : tr(lang, 'Ustaw PIN właściciela', 'Set Owner PIN')}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(
                      lang,
                      'Chroni wbudowane AI do odczytu zrzutów ekranu.',
                      'Protects built-in AI screenshot extraction.',
                    )}
                  </p>
                  {pinError && <div className="text-xs text-rose-600 dark:text-rose-400">{pinError}</div>}
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder={tr(lang, 'Wpisz PIN (min. 4 znaki)', 'Enter PIN (4+ chars)')}
                      className="flex-1 min-h-[44px] px-3.5 text-sm bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                    <button
                      type="submit"
                      disabled={pinBusy}
                      className="px-4 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                    >
                      {pinBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : tr(lang, 'Odblokuj', 'Unlock')}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleOwnerScreenshotImport} className="space-y-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                      <LockOpen className="h-3.5 w-3.5" />
                      {tr(lang, 'PIN odblokowany', 'Owner PIN unlocked')}
                    </span>
                    <button
                      type="button"
                      onClick={onLockOwnerPin}
                      className="text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 underline"
                    >
                      {tr(lang, 'Zablokuj', 'Lock')}
                    </button>
                  </div>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer border border-dashed border-slate-300 dark:border-zinc-700 hover:border-blue-500 rounded-xl p-6 text-center bg-slate-50 dark:bg-zinc-950 transition-colors"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) readImageFile(file);
                      }}
                    />
                    {imagePreviewUrl ? (
                      <img
                        src={imagePreviewUrl}
                        alt={tr(lang, 'Podgląd zrzutu', 'Screenshot preview')}
                        className="max-h-52 mx-auto rounded-lg object-contain"
                      />
                    ) : (
                      <div className="space-y-1.5">
                        <Upload className="h-6 w-6 mx-auto text-blue-500" />
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          {tr(lang, 'Wybierz lub upuść zrzut z Librusa', 'Tap or drop a Librus screenshot')}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400">PNG, JPEG, WebP · Ctrl+V</div>
                      </div>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={importLoading || !imageBase64}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 rounded-xl"
                  >
                    {importLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                    {importLoading
                      ? tr(lang, 'Odczytywanie zrzutu...', 'Extracting schedule...')
                      : tr(lang, 'Odczytaj ze zrzutu', 'Extract from Screenshot')}
                  </button>
                </form>
              )}
            </div>
          )}

        </div>
        <div className="pb-safe shrink-0" />
      </div>

      {/* Interactive Import Review (re-classify types + decide Mandatory vs Optional before saving) */}
      <ImportReviewModal
        open={Boolean(previewBatch)}
        sourceLabel={reviewSourceLabel}
        batch={previewBatch}
        lang={lang}
        onClose={() => setPreviewBatch(null)}
        onConfirm={confirmReviewedAndClose}
      />
    </div>
  );
}
