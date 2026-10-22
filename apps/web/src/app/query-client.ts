import { QueryClient } from "@tanstack/react-query";

/** A 401 or 403 is an answer, not a hiccup: never retry it. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const status = (error as { status?: number } | undefined)?.status;
  if (status === 401 || status === 403 || status === 404) return false;
  return failureCount < 2;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        refetchOnWindowFocus: false,
      },
      mutations: {
        // Saves and creates are not safe to replay, so they run once.
        retry: false,
      },
    },
  });
}
