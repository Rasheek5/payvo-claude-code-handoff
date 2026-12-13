'use client';
import { useCallback, useEffect, useState } from 'react';

/** Seconds left until `deadline` (ms epoch), ticking every second. */
export function useSecondsUntil(deadline: number | null): number {
  const calc = useCallback(() => (deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0), [deadline]);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!deadline) return;
    const id = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(id);
  }, [deadline, calc]);
  return left;
}

/** A transient toast message. */
export function useToast(ms = 3000) {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), ms);
    return () => clearTimeout(id);
  }, [msg, ms]);
  return [msg, setMsg] as const;
}

/** m:ss, or "Xh Ym" when an hour or more. */
export function formatCountdown(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h ${m.toString().padStart(2, '0')}m`;
  }
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
