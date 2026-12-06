import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  lang: AppLanguage;
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({ lang, variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          {tr(
            lang,
            'DayBell działa jako zainstalowana aplikacja offline.',
            'DayBell is installed and ready for offline school use.',
          )}
        </div>
      );
    }
    return null;
  }

  const handleAction = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  if (variant === 'compact' && !isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleAction}
          className="inline-flex items-center gap-1.5 h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-blue-500 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          <span>{tr(lang, 'Zainstaluj', 'Install App')}</span>
        </button>
      ) : (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{tr(lang, 'Aplikacja na telefon i offline (PWA)', 'Installable Offline App (PWA)')}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              {tr(
                lang,
                'Dodaj DayBell na ekran główny telefonu — plan lekcji, plecak, fiszki i stoper będą działać w szkole bez internetu.',
                'Add DayBell to your home screen so your timetable, bag, flashcards, and timer work offline in school hallways.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleAction}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>
              {isInstallable
                ? tr(lang, 'Zainstaluj DayBell', 'Install DayBell')
                : isIOS
                  ? tr(lang, 'Jak zainstalować na iPhone', 'Install on iPhone')
                  : tr(lang, 'Jak dodać na ekran główny', 'How to Install')}
            </span>
          </button>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 dark:bg-black/80 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                {isIOS
                  ? tr(lang, 'Instalacja na iPhone / iPad', 'Install on iPhone / iPad')
                  : tr(lang, 'Dodaj DayBell jako aplikację', 'Install DayBell App')}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={tr(lang, 'Zamknij', 'Close')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-zinc-100 rounded-xl"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="text-sm text-slate-600 dark:text-zinc-300 space-y-2 list-decimal pl-5">
                <li>
                  {tr(lang, 'Kliknij przycisk', 'Tap the')}{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-zinc-100">
                    <Share className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    {tr(lang, 'Udostępnij', 'Share')}
                  </span>{' '}
                  {tr(lang, 'na pasku Safari.', 'in Safari.')}
                </li>
                <li>
                  {tr(
                    lang,
                    'Przewiń w dół i wybierz „Do ekranu początkowego”.',
                    'Scroll down and tap "Add to Home Screen".',
                  )}
                </li>
                <li>
                  {tr(
                    lang,
                    'Stuknij „Dodaj” — aplikacja będzie działać jak natywna, także offline.',
                    'Tap "Add" to launch full-screen and offline.',
                  )}
                </li>
              </ol>
            ) : (
              <p className="text-sm text-slate-600 dark:text-zinc-300 leading-relaxed">
                {tr(
                  lang,
                  'Otwórz menu przeglądarki (⋮) i wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”. Na komputerze kliknij ikonę instalacji po prawej stronie paska adresu.',
                  'Open your browser menu (⋮) and choose "Install app" or "Add to Home Screen". On desktop, click the install icon in the right side of the address bar.',
                )}
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold"
            >
              {tr(lang, 'Rozumiem', 'Got it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
