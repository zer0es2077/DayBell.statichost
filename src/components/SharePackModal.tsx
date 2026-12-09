import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  CalendarDays,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Layers,
  Package,
  QrCode,
  Share2,
  X,
} from 'lucide-react';
import type { AppLanguage, SharedPackPayload } from '../types';
import { tr } from '../utils/i18n';
import { decodeSharedPackFromText, encodeSharedPackToUrl } from '../utils/studyEngines';

interface SharePackModalProps {
  lang: AppLanguage;
  sharePayload: SharedPackPayload | null;
  incomingPayload: SharedPackPayload | null;
  pasteModeOpen?: boolean;
  onClose: () => void;
  onImportPack: (payload: SharedPackPayload) => void;
}

function getPackMeta(
  payload: SharedPackPayload,
  lang: AppLanguage,
): { title: string; subtitle: string; kindLabel: string; Icon: typeof Layers } {
  switch (payload.kind) {
    case 'flashcards':
      return {
        title: payload.title,
        subtitle: `${payload.subject} · ${tr(lang, `${payload.cards.length} fiszek`, `${payload.cards.length} flashcards`)}`,
        kindLabel: tr(lang, 'Zestaw fiszek', 'Flashcard Deck'),
        Icon: Layers,
      };
    case 'exam-notes':
      return {
        title: payload.title,
        subtitle: `${payload.subject} · ${payload.date} · ${tr(lang, `${payload.notes.length} notatek`, `${payload.notes.length} notes`)}`,
        kindLabel: tr(lang, 'Notatki ze sprawdzianu', 'Exam Notes'),
        Icon: FileText,
      };
    case 'lesson-note':
      return {
        title: payload.title,
        subtitle: `${payload.subject} · ${payload.lessonDate}${payload.lessonNumber ? ` · ${tr(lang, `lekcja ${payload.lessonNumber}`, `period ${payload.lessonNumber}`)}` : ''}`,
        kindLabel: tr(lang, 'Notatka z lekcji', 'Lesson Note'),
        Icon: BookOpen,
      };
    case 'exam-bundle': {
      const parts: string[] = [payload.subject, payload.date];
      if (payload.notes.length > 0) parts.push(tr(lang, `${payload.notes.length} notatek`, `${payload.notes.length} notes`));
      if (payload.syllabus?.length) parts.push(tr(lang, `${payload.syllabus.length} zagadnień`, `${payload.syllabus.length} topics`));
      if (payload.cards?.length) parts.push(tr(lang, `${payload.cards.length} fiszek`, `${payload.cards.length} cards`));
      return {
        title: payload.title,
        subtitle: parts.join(' · '),
        kindLabel: tr(lang, 'Pakiet sprawdzianu', 'Exam Study Bundle'),
        Icon: Package,
      };
    }
    case 'timetable-week':
      return {
        title: payload.schoolClass
          ? tr(lang, `Plan lekcji — ${payload.schoolClass}`, `Timetable — ${payload.schoolClass}`)
          : tr(lang, 'Plan lekcji na tydzień', 'Weekly Timetable'),
        subtitle: `${payload.weekStart} · ${tr(lang, `${payload.lessons.length} lekcji`, `${payload.lessons.length} lessons`)}`,
        kindLabel: tr(lang, 'Plan i zastępstwa', 'Weekly Schedule Drop'),
        Icon: CalendarDays,
      };
  }
}

export function SharePackModal({
  lang,
  sharePayload,
  incomingPayload,
  pasteModeOpen = false,
  onClose,
  onImportPack,
}: SharePackModalProps) {
  const [shareUrl, setShareUrl] = useState<string>('');
  const [qrDataUri, setQrDataUri] = useState<string>('');
  const [qrTooLarge, setQrTooLarge] = useState(false);
  const [copied, setCopied] = useState(false);

  // Paste-a-link drop receiver state
  const [pasteText, setPasteText] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [decodedFromPaste, setDecodedFromPaste] = useState<SharedPackPayload | null>(null);

  const effectiveIncoming = incomingPayload ?? decodedFromPaste;
  const isOpen = Boolean(sharePayload || effectiveIncoming || pasteModeOpen);

  useEffect(() => {
    if (!isOpen) {
      setPasteText('');
      setPasteError(null);
      setDecodedFromPaste(null);
    }
  }, [isOpen]);

  useEffect(() => {
    let cancelled = false;
    if (!sharePayload) {
      setShareUrl('');
      setQrDataUri('');
      setQrTooLarge(false);
      return;
    }

    void (async () => {
      try {
        const url = await encodeSharedPackToUrl(sharePayload);
        if (cancelled) return;
        setShareUrl(url);

        if (url.length > 2350) {
          setQrTooLarge(true);
          setQrDataUri('');
          return;
        }
        setQrTooLarge(false);
        const svg = await QRCode.toString(url, {
          type: 'svg',
          margin: 2,
          width: 224,
          errorCorrectionLevel: 'M',
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
        if (!cancelled) {
          setQrDataUri(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
        }
      } catch {
        if (!cancelled) {
          setQrTooLarge(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sharePayload]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !sharePayload || typeof navigator.share !== 'function') return;
    const meta = getPackMeta(sharePayload, lang);
    try {
      await navigator.share({
        title: `DayBell — ${meta.title}`,
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const handleDecodePastedLink = async () => {
    setPasteError(null);
    const decoded = await decodeSharedPackFromText(pasteText);
    if (!decoded) {
      setPasteError(
        tr(
          lang,
          'Nie rozpoznano linku pakietu DayBell (powinien zawierać #share=...).',
          'Could not read a valid DayBell share link (must contain #share=...).',
        ),
      );
      return;
    }
    setDecodedFromPaste(decoded);
  };

  const exportMeta = sharePayload ? getPackMeta(sharePayload, lang) : null;
  const incomingMeta = effectiveIncoming ? getPackMeta(effectiveIncoming, lang) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            {sharePayload ? (
              <QrCode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            ) : effectiveIncoming ? (
              <Download className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            ) : (
              <ClipboardPaste className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            )}
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {sharePayload
                ? tr(lang, 'Udostępnij pakiet (QR / Link)', 'Share Pack (QR / Link)')
                : effectiveIncoming
                  ? tr(lang, 'Otrzymano pakiet od klasy', 'Classmate Drop Received')
                  : tr(lang, 'Wklej link pakietu od klasy', 'Import Classmate Drop')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* EXPORT / SHARE MODE */}
        {sharePayload && exportMeta && (
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900 flex items-center justify-center shrink-0">
                <exportMeta.Icon className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                  {exportMeta.kindLabel}
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {exportMeta.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {exportMeta.subtitle}
                </div>
              </div>
            </div>

            {qrDataUri ? (
              <div className="flex flex-col items-center justify-center py-2">
                <div className="p-3 rounded-xl bg-white border border-slate-200 shadow-xs">
                  <img
                    src={qrDataUri}
                    alt={tr(lang, 'Kod QR pakietu DayBell', 'DayBell pack QR code')}
                    width={224}
                    height={224}
                    className="w-52 h-52 block"
                  />
                </div>
                <p className="mt-2 text-[11px] text-center text-slate-500 dark:text-zinc-400">
                  {tr(
                    lang,
                    'Zeskanuj aparatem znajomego z klasy — 100% bez serwerów i konta.',
                    'Scan with a classmate’s phone camera — 100% serverless & offline.',
                  )}
                </p>
              </div>
            ) : qrTooLarge ? (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
                {tr(
                  lang,
                  'Pakiet jest zbyt duży na pojedynczy kod QR — skopiuj i wyślij link poniżej (np. przez Messenger lub Discord).',
                  'This pack is too large for a single QR code — copy and send the share link below instead.',
                )}
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!shareUrl}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied
                  ? tr(lang, 'Skopiowano link!', 'Link copied!')
                  : tr(lang, 'Kopiuj link', 'Copy Share Link')}
              </button>

              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  disabled={!shareUrl}
                  className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 text-sm font-semibold transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  {tr(lang, 'Wyślij', 'Share')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* PASTE DROP LINK RECEIVER MODE */}
        {!sharePayload && !effectiveIncoming && pasteModeOpen && (
          <div className="p-5 space-y-4">
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              {tr(
                lang,
                'Wklej link udostępniony przez osobę z klasy (notatka z lekcji, pakiet sprawdzianu, fiszki lub plan lekcji):',
                'Paste a share link from a classmate (lesson note, exam study bundle, flashcard deck, or weekly schedule):',
              )}
            </p>
            <textarea
              rows={3}
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setPasteError(null);
              }}
              placeholder="https://...#share=z_..."
              className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-3 text-xs font-mono text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
            />
            {pasteError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{pasteError}</p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-300"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={!pasteText.trim()}
                onClick={() => void handleDecodePastedLink()}
                className="min-h-[40px] px-4 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {tr(lang, 'Sprawdź pakiet', 'Preview Pack')}
              </button>
            </div>
          </div>
        )}

        {/* INCOMING IMPORT PREVIEW MODE */}
        {!sharePayload && effectiveIncoming && incomingMeta && (
          <div className="p-5 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                {incomingMeta.kindLabel}
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                {incomingMeta.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {incomingMeta.subtitle}
              </p>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800 bg-slate-50 dark:bg-zinc-950">
              {effectiveIncoming.kind === 'flashcards' &&
                effectiveIncoming.cards.slice(0, 6).map((c, i) => (
                  <div key={i} className="px-3 py-2 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">{c.f}</div>
                    <div className="text-slate-600 dark:text-zinc-400 mt-0.5">{c.b}</div>
                  </div>
                ))}

              {effectiveIncoming.kind === 'exam-notes' &&
                effectiveIncoming.notes.slice(0, 6).map((note, i) => (
                  <div key={i} className="px-3 py-2 text-xs text-slate-800 dark:text-zinc-200">
                    {note}
                  </div>
                ))}

              {effectiveIncoming.kind === 'lesson-note' && (
                <div className="px-3 py-2.5 text-xs text-slate-800 dark:text-zinc-200 whitespace-pre-wrap">
                  {effectiveIncoming.content.slice(0, 600)}
                  {effectiveIncoming.content.length > 600 ? '…' : ''}
                </div>
              )}

              {effectiveIncoming.kind === 'exam-bundle' && (
                <>
                  {effectiveIncoming.description && (
                    <div className="px-3 py-2 text-xs text-slate-700 dark:text-zinc-300">
                      {effectiveIncoming.description}
                    </div>
                  )}
                  {effectiveIncoming.syllabus?.slice(0, 4).map((topic, i) => (
                    <div key={`syl-${i}`} className="px-3 py-2 text-xs text-slate-800 dark:text-zinc-200">
                      • {topic}
                    </div>
                  ))}
                  {effectiveIncoming.notes.slice(0, 3).map((note, i) => (
                    <div key={`n-${i}`} className="px-3 py-2 text-xs text-slate-700 dark:text-zinc-300">
                      {note}
                    </div>
                  ))}
                  {effectiveIncoming.cards && effectiveIncoming.cards.length > 0 && (
                    <div className="px-3 py-2 text-xs font-medium text-sky-700 dark:text-sky-400">
                      + {tr(lang, `${effectiveIncoming.cards.length} fiszek do powtórki`, `${effectiveIncoming.cards.length} flashcards included`)}
                    </div>
                  )}
                </>
              )}

              {effectiveIncoming.kind === 'timetable-week' &&
                effectiveIncoming.lessons.slice(0, 6).map((l, i) => (
                  <div key={i} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {l.sub}
                      {l.c ? ` (${tr(lang, 'odwołana', 'cancelled')})` : l.u ? ` (${tr(lang, 'zast.', 'sub')})` : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                      {l.d.slice(5)} {l.s}
                    </span>
                  </div>
                ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-lg border border-slate-300 dark:border-zinc-700 text-sm font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800"
              >
                {tr(lang, 'Anuluj', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => onImportPack(effectiveIncoming)}
                className="min-h-[42px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold transition-colors"
              >
                <Download className="w-4 h-4" />
                {tr(lang, 'Zapisz w DayBell', 'Import into DayBell')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
