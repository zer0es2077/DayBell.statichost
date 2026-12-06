import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  FileText,
  Layers,
  QrCode,
  Share2,
  X,
} from 'lucide-react';
import type { AppLanguage, SharedPackPayload } from '../types';
import { tr } from '../utils/i18n';
import { encodeSharedPackToUrl } from '../utils/studyEngines';

interface SharePackModalProps {
  lang: AppLanguage;
  sharePayload: SharedPackPayload | null;
  incomingPayload: SharedPackPayload | null;
  onClose: () => void;
  onImportPack: (payload: SharedPackPayload) => void;
}

export function SharePackModal({
  lang,
  sharePayload,
  incomingPayload,
  onClose,
  onImportPack,
}: SharePackModalProps) {
  const [shareUrl, setShareUrl] = useState<string>('');
  const [qrDataUri, setQrDataUri] = useState<string>('');
  const [qrTooLarge, setQrTooLarge] = useState(false);
  const [copied, setCopied] = useState(false);

  const isOpen = Boolean(sharePayload || incomingPayload);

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

        // QR codes stay comfortably scannable up to ~2200 chars
        if (url.length > 2300) {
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
    try {
      await navigator.share({
        title: `DayBell — ${sharePayload.title}`,
        url: shareUrl,
      });
    } catch {
      // User cancelled share sheet
    }
  };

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
            ) : (
              <Download className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            )}
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
              {sharePayload
                ? tr(lang, 'Udostępnij pakiet (QR / Link)', 'Share Pack (QR / Link)')
                : tr(lang, 'Otrzymano udostępniony pakiet', 'Shared Pack Received')}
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
        {sharePayload && (
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900 flex items-center justify-center shrink-0">
                {sharePayload.kind === 'flashcards' ? (
                  <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                ) : (
                  <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {sharePayload.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {sharePayload.subject} ·{' '}
                  {sharePayload.kind === 'flashcards'
                    ? tr(
                        lang,
                        `${sharePayload.cards.length} fiszek`,
                        `${sharePayload.cards.length} flashcards`,
                      )
                    : tr(
                        lang,
                        `${sharePayload.notes.length} notatek`,
                        `${sharePayload.notes.length} notes`,
                      )}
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
                    'Zeskanuj aparatem znajomego z klasy — bez serwerów i konta.',
                    'Scan with a classmate’s phone camera — 100% serverless.',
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

        {/* INCOMING IMPORT MODE */}
        {!sharePayload && incomingPayload && (
          <div className="p-5 space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400">
                {incomingPayload.kind === 'flashcards'
                  ? tr(lang, 'Zestaw fiszek', 'Flashcard Deck')
                  : tr(lang, 'Wspólne notatki ze sprawdzianu', 'Exam Shared Notes')}
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                {incomingPayload.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {incomingPayload.subject}
                {incomingPayload.kind === 'exam-notes' ? ` · ${incomingPayload.date}` : ''}
              </p>
            </div>

            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800 bg-slate-50 dark:bg-zinc-950">
              {incomingPayload.kind === 'flashcards' ? (
                incomingPayload.cards.slice(0, 6).map((c, i) => (
                  <div key={i} className="px-3 py-2 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">{c.f}</div>
                    <div className="text-slate-600 dark:text-zinc-400 mt-0.5">{c.b}</div>
                  </div>
                ))
              ) : (
                incomingPayload.notes.slice(0, 6).map((note, i) => (
                  <div key={i} className="px-3 py-2 text-xs text-slate-800 dark:text-zinc-200">
                    {note}
                  </div>
                ))
              )}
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
                onClick={() => onImportPack(incomingPayload)}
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
