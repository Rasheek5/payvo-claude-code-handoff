'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { api, type ApiResult, type HttpMethod } from '../auth/api';

/**
 * Runs a mutation against the API and, on success, brings every view up to date: client queries
 * are invalidated (they refetch if on screen) and the route's server components re-render
 * (`router.refresh()`), so lists always reflect the server's state.
 */
export function useApiAction() {
  const router = useRouter();
  const queries = useQueryClient();
  return useCallback(
    async <T>(method: HttpMethod, path: string, body?: unknown): Promise<ApiResult<T>> => {
      const res = await api<T>(method, path, body);
      if (res.ok) {
        void queries.invalidateQueries({ queryKey: ['api'] });
        router.refresh();
      }
      return res;
    },
    [router, queries],
  );
}
