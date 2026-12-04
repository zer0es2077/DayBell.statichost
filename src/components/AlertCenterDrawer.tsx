import { Bell, BellRing, Check, Trash2, X } from 'lucide-react';
import type { AppLanguage, AppNotification } from '../types';
import { tr } from '../utils/i18n';
import { formatShortDate, formatWeekdayShort } from '../utils/packingEngine';

interface AlertCenterDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  browserPermission: NotificationPermission | 'unsupported';
  onRequestBrowserPermission: () => void;
  onSendPreviewNotification: (notif?: AppNotification) => void;
  onMarkRead: (id: string) => void;
  onDismiss: (id: string) => void;
  lang: AppLanguage;
}

export function AlertCenterDrawer({
  open,
  onClose,
  notifications,
  browserPermission,
  onRequestBrowserPermission,
  onSendPreviewNotification,
  onMarkRead,
  onDismiss,
  lang,
}: AlertCenterDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 dark:bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-center-title"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 w-full max-w-md bg-white dark:bg-zinc-900 border-l border-slate-200 dark:border-zinc-800 h-full flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-zinc-800 shrink-0">
          <div>
            <h2 id="alert-center-title" className="text-base font-bold text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Alerty', 'Alerts')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Przypomnienia po lekcjach i zapowiedzi sprawdzianów', 'After-school errands & exam reminders')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij alerty', 'Close alerts')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-xl"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-semibold text-slate-900 dark:text-zinc-100">
                {tr(lang, 'Powiadomienia przeglądarki', 'Browser Notifications')}
              </div>
              <div className="text-slate-500 dark:text-zinc-400 mt-0.5">
                {browserPermission === 'granted'
                  ? tr(lang, 'Włączone', 'Enabled')
                  : browserPermission === 'denied'
                    ? tr(lang, 'Zablokowane w przeglądarce', 'Blocked in browser')
                    : tr(lang, 'Włącz, aby dostawać przypomnienia po lekcjach', 'Enable for after-school reminders')}
              </div>
            </div>
            {browserPermission === 'default' && (
              <button
                type="button"
                onClick={onRequestBrowserPermission}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap shrink-0"
              >
                <Bell className="h-3.5 w-3.5" />
                {tr(lang, 'Włącz', 'Enable')}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSendPreviewNotification(notifications[0])}
            className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:border-blue-500 rounded-xl transition-colors"
          >
            <BellRing className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            {tr(lang, 'Wyślij testowy alert', 'Send Test Alert')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
              {tr(lang, 'Brak zaplanowanych alertów.', 'No scheduled alerts right now.')}
            </div>
          ) : (
            notifications.map((notif) => {
              const kindLabel =
                notif.kind === 'dismissal-errand'
                  ? tr(lang, 'Po lekcjach', 'After school')
                  : notif.kind === 'urgent-task'
                    ? tr(lang, 'Pilne zadanie', 'Urgent task')
                    : tr(lang, 'Sprawdzian', 'Exam alert');
              const tone =
                notif.kind === 'urgent-task'
                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                  : notif.kind === 'dismissal-errand'
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-blue-600 dark:text-blue-400 font-semibold';

              return (
                <div key={notif.id} className={`p-5 space-y-2 ${notif.read ? 'opacity-60' : ''}`}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className={tone}>{kindLabel}</span>
                    <span className="font-mono text-slate-400 dark:text-zinc-500 tabular-nums whitespace-nowrap">
                      {formatWeekdayShort(notif.targetDate, lang)} {formatShortDate(notif.targetDate, lang)} · {notif.triggerTime}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">{notif.title}</div>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">{notif.body}</p>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => onSendPreviewNotification(notif)}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {tr(lang, 'Testuj', 'Test')}
                    </button>
                    <div className="flex items-center gap-3">
                      {!notif.read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(notif.id)}
                          className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {tr(lang, 'Przeczytane', 'Mark read')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDismiss(notif.id)}
                        aria-label={tr(lang, 'Usuń', 'Dismiss')}
                        className="p-1.5 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
