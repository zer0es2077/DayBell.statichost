import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAUpdateSnapshot {
  updateAvailable: boolean;
  checkingUpdate: boolean;
  upToDateNotice: boolean;
  refreshingApp: boolean;
}

let pwaManagerInitialized = false;
let swRegistrationRef: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let upToDateTimer: number | null = null;
let reloadingForUpdate = false;

let updateSnapshot: PWAUpdateSnapshot = {
  updateAvailable: false,
  checkingUpdate: false,
  upToDateNotice: false,
  refreshingApp: false,
};

const updateListeners = new Set<(snapshot: PWAUpdateSnapshot) => void>();

function emitUpdateSnapshot(patch: Partial<PWAUpdateSnapshot>) {
  updateSnapshot = { ...updateSnapshot, ...patch };
  updateListeners.forEach((listener) => listener(updateSnapshot));
}

function triggerSWUpdateCheck() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (swRegistrationRef) {
    void swRegistrationRef.update().catch(() => {});
    if (swRegistrationRef.waiting) {
      emitUpdateSnapshot({ updateAvailable: true });
    }
    return;
  }
  void navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      registrations.forEach((reg) => {
        if (reg.waiting) {
          emitUpdateSnapshot({ updateAvailable: true });
        }
        void reg.update().catch(() => {});
      });
    })
    .catch(() => {});
}

function initPWAUpdateManager() {
  if (pwaManagerInitialized || typeof window === 'undefined') return;
  pwaManagerInitialized = true;

  if (!('serviceWorker' in navigator)) return;

  if (import.meta.env.DEV) {
    // Clean up any stale dev-sw.js left over from earlier preview sessions so the browser never serves old cached modules
    void navigator.serviceWorker
      .getRegistrations()
      .then(async (registrations) => {
        if (registrations.length === 0) return;
        const hadController = Boolean(navigator.serviceWorker.controller);
        await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
        if ('caches' in window) {
          const names = await window.caches.keys().catch(() => []);
          await Promise.all(names.map((n) => window.caches.delete(n).catch(() => false)));
        }
        if (hadController) {
          try {
            const flag = 'daybell_dev_sw_cleaned_v1';
            if (!window.sessionStorage.getItem(flag)) {
              window.sessionStorage.setItem(flag, '1');
              window.location.reload();
            }
          } catch {
            // ignore storage errors
          }
        }
      })
      .catch(() => {});
    return;
  }

  const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);

  // When a new service worker takes control over an existing installed session,
  // reload once so the standalone PWA immediately runs the latest web bundle.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerAtBoot || reloadingForUpdate) return;
    reloadingForUpdate = true;
    window.location.reload();
  });

  try {
    updateSWFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        emitUpdateSnapshot({ updateAvailable: true, checkingUpdate: false, upToDateNotice: false });
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        swRegistrationRef = registration;

        if (registration.waiting) {
          emitUpdateSnapshot({ updateAvailable: true });
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              emitUpdateSnapshot({ updateAvailable: true, checkingUpdate: false, upToDateNotice: false });
            }
          });
        });

        // Check immediately on launch and whenever the installed app returns to foreground
        void registration.update().catch(() => {});
        window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void registration.update().catch(() => {});
          }
        }, 15 * 60 * 1000);
      },
    });
  } catch {
    // Ignore registration errors in restricted preview/private contexts
  }

  const handleResume = () => {
    if (document.visibilityState === 'visible') {
      triggerSWUpdateCheck();
    }
  };

  document.addEventListener('visibilitychange', handleResume);
  window.addEventListener('focus', triggerSWUpdateCheck);
  window.addEventListener('online', triggerSWUpdateCheck);
}

export function usePWAUpdate() {
  const [snapshot, setSnapshot] = useState<PWAUpdateSnapshot>(updateSnapshot);

  useEffect(() => {
    initPWAUpdateManager();
    const listener = (next: PWAUpdateSnapshot) => setSnapshot(next);
    updateListeners.add(listener);
    setSnapshot(updateSnapshot);
    return () => {
      updateListeners.delete(listener);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    emitUpdateSnapshot({ refreshingApp: true });
    try {
      if (updateSWFn) {
        await updateSWFn(true);
      }
      if (swRegistrationRef?.waiting) {
        swRegistrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch {
      // Fall through to clean reload
    }
    window.setTimeout(() => {
      window.location.reload();
    }, 250);
  }, []);

  const checkForUpdates = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (upToDateTimer !== null) {
      window.clearTimeout(upToDateTimer);
      upToDateTimer = null;
    }
    emitUpdateSnapshot({ checkingUpdate: true, upToDateNotice: false });
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      let foundWaiting = false;
      for (const reg of registrations) {
        await reg.update();
        if (reg.waiting || reg.installing) {
          foundWaiting = true;
        }
      }
      if (foundWaiting || swRegistrationRef?.waiting) {
        emitUpdateSnapshot({ updateAvailable: true, checkingUpdate: false, upToDateNotice: false });
      } else {
        emitUpdateSnapshot({ checkingUpdate: false, upToDateNotice: true });
        upToDateTimer = window.setTimeout(() => {
          emitUpdateSnapshot({ upToDateNotice: false });
          upToDateTimer = null;
        }, 4000);
      }
    } catch {
      emitUpdateSnapshot({ checkingUpdate: false });
    }
  }, []);

  // Clears stale Service Worker & CacheStorage bundles while preserving all localStorage school data
  const forceRefreshApp = useCallback(async () => {
    emitUpdateSnapshot({ refreshingApp: true });
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.unregister()));
      }
      if ('caches' in window) {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
      }
    } catch {
      // Proceed to cache-busted reload regardless
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_r', String(Date.now()));
    window.location.replace(nextUrl.toString());
  }, []);

  return {
    ...snapshot,
    checkForUpdates,
    applyUpdate,
    forceRefreshApp,
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
