'use client';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { api, type ApiResult, type HttpMethod } from '@payvo/ui/auth';

/**
 * Runs a mutation against the API and, on success, re-renders the server components of the
 * current route (`router.refresh()`), so lists always reflect the server's state.
 */
export function useApiAction() {
  const router = useRouter();
  return useCallback(
    async <T,>(method: HttpMethod, path: string, body?: unknown): Promise<ApiResult<T>> => {
      const res = await api<T>(method, path, body);
      if (res.ok) router.refresh();
      return res;
    },
    [router],
  );
}
