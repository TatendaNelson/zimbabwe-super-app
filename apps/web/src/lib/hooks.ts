import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage } from './api';

/** Small async data hook with loading / error / refetch. Keeps previous data while refetching. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { enabled?: boolean } = {}) {
  const enabled = opts.enabled !== false;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<string | null>(null);
  const [errorObj, setErrorObj] = useState<ApiError | null>(null);
  const requestId = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const load = useCallback(async (silent = false) => {
    const id = ++requestId.current;
    if (!silent) setLoading(true);
    setError(null);
    setErrorObj(null);
    try {
      const result = await fnRef.current();
      if (id === requestId.current) setData(result);
      return result;
    } catch (err) {
      if (id === requestId.current) {
        setError(errorMessage(err));
        setErrorObj(err instanceof ApiError ? err : null);
      }
      return null;
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);

  return { data, setData, loading, error, errorObj, refetch: () => load(false), silentRefetch: () => load(true) };
}

/** Countdown in seconds until an ISO timestamp; returns 0 when elapsed. */
export function useCountdown(expiresAt: string | null | undefined, onExpire?: () => void): number {
  const compute = useCallback(() => {
    if (!expiresAt) return 0;
    return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
  }, [expiresAt]);
  const [remaining, setRemaining] = useState<number>(compute);
  const fired = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    fired.current = false;
    setRemaining(compute());
    const timer = setInterval(() => {
      const next = compute();
      setRemaining(next);
      if (next <= 0 && !fired.current) {
        fired.current = true;
        onExpireRef.current?.();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [compute]);

  return remaining;
}

/** Polls a callback every `ms` while the tab is visible. */
export function usePolling(fn: () => void | Promise<void>, ms: number, enabled = true): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void fnRef.current();
    };
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  }, [ms, enabled]);
}

/** Tracks whether the browser is online. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** Closes a modal/popover when Escape is pressed. */
export function useEscape(handler: () => void, active = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ref.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
}

/** Debounces a rapidly changing value. */
export function useDebounced<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
