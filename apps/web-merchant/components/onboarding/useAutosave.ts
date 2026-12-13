'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiResult } from '@payvo/ui/auth';

export type SaveStatus = 'saved' | 'saving' | 'error';

/**
 * Debounced per-key autosave. `schedule` saves after a pause in typing; `saveNow` saves at once
 * (Continue). Only the newest response is applied, so a slow earlier save never wins. Leaving
 * the page with unsaved changes asks first.
 */
export function useAutosave<K extends string, T>(
  save: (key: K, data: object) => Promise<ApiResult<T>>,
  onSaved: (result: T) => void,
  delayMs = 800,
) {
  const timers = useRef(new Map<K, ReturnType<typeof setTimeout>>());
  const pending = useRef(new Map<K, object>());
  const inFlight = useRef(0);
  const latest = useRef(0);
  const [status, setStatus] = useState<SaveStatus>('saved');

  const saveNow = useCallback(
    async (key: K, data?: object): Promise<ApiResult<T> | null> => {
      clearTimeout(timers.current.get(key));
      timers.current.delete(key);
      const body = data ?? pending.current.get(key);
      pending.current.delete(key);
      if (!body) return null;

      const seq = ++latest.current;
      inFlight.current++;
      setStatus('saving');
      const res = await save(key, body);
      inFlight.current--;
      if (!res.ok) {
        // Keep it for the next attempt unless newer data arrived meanwhile.
        if (!pending.current.has(key)) pending.current.set(key, body);
        setStatus('error');
        return res;
      }
      if (seq === latest.current) onSaved(res.data);
      if (inFlight.current === 0 && pending.current.size === 0) setStatus('saved');
      return res;
    },
    [save, onSaved],
  );

  const schedule = useCallback(
    (key: K, data: object) => {
      pending.current.set(key, data);
      setStatus('saving');
      clearTimeout(timers.current.get(key));
      timers.current.set(
        key,
        setTimeout(() => void saveNow(key), delayMs),
      );
    },
    [saveNow, delayMs],
  );

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current.size || inFlight.current) e.preventDefault();
    };
    const all = timers.current;
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      for (const t of all.values()) clearTimeout(t);
    };
  }, []);

  return { status, schedule, saveNow };
}
