import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { signOut } from "../shared/cloud.ts";
import { fetchSession, type Session } from "../shared/session.ts";
import type { Account } from "../shared/cloud.ts";
import { keys } from "./keys.ts";

export type SessionState =
  | { status: "pending" }
  | { status: "error"; message: string }
  | { status: "local" }
  | { status: "signed-out"; google: boolean; v1?: boolean; layoutOptimizer?: boolean }
  | { status: "signed-in"; user: Account; google: boolean; v1?: boolean; layoutOptimizer?: boolean };

const AUTH_CHANGE_KEY = "dg:auth-change";
const SESSION_FRESH_MS = 5 * 60_000;

// The QueryClient is our in-memory session store, including signed-out answers.
// Only a change notification is persisted; never account data or credentials.
function notifyAuthChange(): void {
  try { localStorage.setItem(AUTH_CHANGE_KEY, `${Date.now()}:${Math.random()}`); } catch { /* storage can be disabled */ }
}

const sessionOptions = {
  queryKey: keys.session,
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchSession(signal),
  staleTime: SESSION_FRESH_MS,
  gcTime: Infinity,
  retry: 1,
};

export function useSessionQuery() {
  return useQuery(sessionOptions);
}
/**
 * One shared answer about the account, so the header, the route gates and the
 * pages never disagree and never ask the server twice.
 */
export function useSessionState(): SessionState {
  const query = useSessionQuery();
  return useMemo<SessionState>(() => {
    if (query.data === undefined) {
      if (query.status === "error") {
        const error = query.error;
        return { status: "error", message: error instanceof Error ? error.message : "could not check the sign-in" };
      }
      return { status: "pending" };
    }
    // A failed background refresh must not unmount a known account or editor.
    // The server continues to authorize every private read and write.
    const session: Session = query.data;
    if (session.kind === "local") return { status: "local" };
    if (session.kind === "error") return { status: "error", message: session.message };
    if (session.user) return { status: "signed-in", user: session.user, google: session.google, ...(session.v1 === undefined ? {} : { v1: session.v1 }), ...(session.layoutOptimizer === undefined ? {} : { layoutOptimizer: session.layoutOptimizer }) };
    return { status: "signed-out", google: session.google, ...(session.v1 === undefined ? {} : { v1: session.v1 }), ...(session.layoutOptimizer === undefined ? {} : { layoutOptimizer: session.layoutOptimizer }) };
  }, [query.status, query.data, query.error]);
}

/** Sign out in place. Account-scoped unsaved journals stay on this device. */
export function useSignOut() {
  const queryClient = useQueryClient();
  const session = useSessionState();
  return useMutation({
    mutationFn: async () => {
      const userId = session.status === "signed-in" ? session.user.id : undefined;
      if (userId) await queryClient.cancelQueries({ queryKey: keys.private.forUser(userId) });
      await signOut();
      await queryClient.cancelQueries({ queryKey: keys.session });
      if (userId) queryClient.removeQueries({ queryKey: keys.private.forUser(userId) });
      queryClient.setQueryData(keys.session, (): Session => ({ kind: "cloud", user: null, google: session.status === "signed-in" && session.google, ...("v1" in session && session.v1 !== undefined ? { v1: session.v1 } : {}) }));
      notifyAuthChange();
    },
  });
}

export function useRetrySession(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: keys.session });
  }, [queryClient]);
}

/**
 * Keep the cache honest about who is signed in.
 *
 * When the resolved identity changes (a sign-in in another tab, a sign-out in
 * another tab, a focus that finds a new cookie) the private data of the old
 * identity is dropped, so nothing from one account is ever read under
 * another. The header is not rebuilt: this lives above it.
 */
export function useSessionReconciler(): void {
  const queryClient = useQueryClient();
  const query = useSessionQuery();
  const identity = useRef<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    const check = (): void => {
      if (document.visibilityState === "hidden") return;
      // fetchQuery returns fresh cached answers and deduplicates focus + visibility.
      void queryClient.fetchQuery(sessionOptions).catch(() => {});
    };
    const changed = (event: StorageEvent): void => {
      if (event.key === AUTH_CHANGE_KEY && event.newValue) {
        void queryClient.invalidateQueries({ queryKey: keys.session });
      }
    };
    window.addEventListener("storage", changed);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [queryClient]);

  useEffect(() => {
    if (query.status !== "success") return;
    const session = query.data;
    const current = session.kind === "cloud" ? (session.user?.id ?? null) : null;
    if (!started.current) {
      started.current = true;
      identity.current = current;
      if (current) notifyAuthChange();
      return;
    }
    if (identity.current === current) return;
    const previous = identity.current;
    identity.current = current;
    if (previous) {
      void queryClient.cancelQueries({ queryKey: keys.private.forUser(previous) });
      queryClient.removeQueries({ queryKey: keys.private.forUser(previous) });
    }
  }, [query.status, query.data, queryClient]);
}
