import { WifiOff } from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator({ lang }: { lang: AppLanguage }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        {tr(
          lang,
          'Tryb offline — korzystasz z zapisanych danych',
          'Offline mode — using cached school data',
        )}
      </span>
    </div>
  );
}
