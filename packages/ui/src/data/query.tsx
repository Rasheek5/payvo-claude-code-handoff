'use client';
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { api } from '../auth/api';
import { unwrap, type ApiRequestError } from './http';

/**
 * Client-side server state: TanStack Query over the typed client (data/http.ts).
 *
 * Pages still render their first data on the server. Client components use these hooks for data
 * they load in the browser (details opened in a modal, "load more", polling), and every saved
 * change (useApiAction) invalidates the `['api']` cache and refreshes the server components, so
 * neither side ever shows stale data.
 */

/** Every API-backed query lives under ['api', …], so one invalidation reaches them all. */
export const apiKey = (...parts: unknown[]) => ['api', ...parts] as const;

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // data/http.ts already retries safe failures (network, 5xx, 429); a 4xx won't change on retry.
      queries: { staleTime: 30_000, gcTime: 5 * 60_000, retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}

const Devtools = lazy(() => import('@tanstack/react-query-devtools').then((m) => ({ default: m.ReactQueryDevtools })));

/** One QueryClient per browser tab (useState keeps it across re-renders). Devtools in development only. */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      {children}
      {process.env.NODE_ENV === 'development' && (
        <Suspense>
          <Devtools buttonPosition="bottom-left" />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}

/** Through api(): a GET that needs a step-up (e.g. a reveal) prompts for the code, then loads. */
const get = <T,>(path: string, signal: AbortSignal) => api<T>('GET', path, undefined, { signal }).then(unwrap);

type QueryOptions<T> = Omit<UseQueryOptions<T, ApiRequestError>, 'queryKey' | 'queryFn'>;

/** GET `path` (an API path, e.g. /admin/payments/pay_1). `null` waits: nothing is fetched. */
export function useApiQuery<T>(path: string | null, options: QueryOptions<T> = {}) {
  return useQuery<T, ApiRequestError>({
    ...options,
    queryKey: apiKey(path),
    queryFn: ({ signal }) => get<T>(path!, signal),
    enabled: path !== null && options.enabled !== false,
  });
}

/**
 * Cursor-paged lists ("Load more"). `key` names the list and its filters; `pageUrl` builds the
 * API path for a cursor (null = first page); `initialPage` is the page the server rendered.
 */
export function useApiInfiniteQuery<T>({
  key,
  pageUrl,
  nextCursor,
  initialPage,
}: {
  key: readonly unknown[];
  pageUrl: (cursor: string | null) => string;
  nextCursor: (page: T) => string | null;
  initialPage?: T;
}) {
  return useInfiniteQuery<T, ApiRequestError, InfiniteData<T, string | null>, readonly unknown[], string | null>({
    queryKey: apiKey('pages', ...key),
    queryFn: ({ pageParam, signal }) => get<T>(pageUrl(pageParam), signal),
    initialPageParam: null,
    getNextPageParam: (last) => nextCursor(last) ?? undefined,
    ...(initialPage ? { initialData: { pages: [initialPage], pageParams: [null] } } : {}),
  });
}
