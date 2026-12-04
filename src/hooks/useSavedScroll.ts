import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const SCROLL_STORAGE_KEY = 'daybell_scroll_positions_v1';

function readAllScrollPositions(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

export function readSavedScrollPosition(key: string): number {
  const all = readAllScrollPositions();
  const value = all[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function writeSavedScrollPosition(key: string, scrollTop: number): void {
  try {
    const safeTop = Math.max(0, Math.round(scrollTop));
    const all = readAllScrollPositions();
    if (all[key] === safeTop) return;
    all[key] = safeTop;
    window.localStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or private-mode write errors
  }
}

/**
 * Saves and restores a scrollable container's vertical scroll position across
 * tab switches, view changes, and full app close/reopen cycles (including mobile
 * PWA/Safari background kills via visibilitychange & pagehide).
 */
export function useSavedScroll(scrollKey: string, enabled = true) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestKeyRef = useRef(scrollKey);
  const restoringRef = useRef(false);

  latestKeyRef.current = scrollKey;

  const flushSave = useCallback((keyOverride?: string) => {
    const el = containerRef.current;
    if (!el) return;
    const key = keyOverride ?? latestKeyRef.current;
    if (!key) return;
    writeSavedScrollPosition(key, el.scrollTop);
  }, []);

  const handleScroll = useCallback(() => {
    if (!enabled || restoringRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      flushSave();
    }, 100);
  }, [enabled, flushSave]);

  // Restore saved scroll position immediately on mount / key switch
  useLayoutEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    const target = readSavedScrollPosition(scrollKey);
    restoringRef.current = true;
    el.scrollTop = target;

    // Re-apply once after layout/paint in case dynamic lists finish sizing a frame later
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      const node = containerRef.current;
      if (node && target > 0) {
        node.scrollTop = target;
      }
      raf2 = window.requestAnimationFrame(() => {
        const node2 = containerRef.current;
        if (node2 && target > 0 && Math.abs(node2.scrollTop - target) > 4) {
          node2.scrollTop = target;
        }
        restoringRef.current = false;
      });
    });

    const cancelRestore = () => {
      restoringRef.current = false;
    };
    el.addEventListener('touchstart', cancelRestore, { passive: true });
    el.addEventListener('wheel', cancelRestore, { passive: true });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      el.removeEventListener('touchstart', cancelRestore);
      el.removeEventListener('wheel', cancelRestore);
      restoringRef.current = false;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      // Save final scroll offset before switching key or unmounting
      writeSavedScrollPosition(scrollKey, el.scrollTop);
    };
  }, [scrollKey, enabled]);

  // Persist immediately when the user backgrounds, closes, or refreshes the app
  useEffect(() => {
    if (!enabled) return;
    const onHide = () => flushSave();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushSave();
      }
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, flushSave]);

  return { containerRef, handleScroll, flushSave };
}
