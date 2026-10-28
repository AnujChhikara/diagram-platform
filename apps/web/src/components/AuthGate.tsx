import { RouteSkeleton } from "./Loading.tsx";
import { Fragment, type ReactNode } from "react";
import { useRetrySession, useSessionState } from "../app/session.ts";
import { signInUrl } from "../shared/session.ts";
import { markSignInStarted } from "../shared/journey.ts";
import type { Account } from "../shared/cloud.ts";

export type GateProps = {
  children: ReactNode | ((user: Account) => ReactNode);
  /** What to show while the sign-in check is running. */
  pending?: ReactNode;
  /** What to show when this copy of dg has no accounts. */
  local?: ReactNode;
  /** What to show when nobody is signed in. */
  signedOut?: ReactNode;
  /** Whether the page still works without an account (the local editor does). */
  allowLocal?: boolean;
};

/**
 * The sign-in gate.
 *
 * It fails closed: a broken or unanswered `/api/me` is an error with a retry,
 * never a quiet fall back to a browser-only session. Only an explicit
 * `{ cloud: false }` server means "this copy has no accounts".
 */
export function AuthGate({ children, pending, local, signedOut, allowLocal = false }: GateProps) {
  const session = useSessionState();
  const retry = useRetrySession();

  if (session.status === "pending") {
    return pending ?? <RouteSkeleton />;
  }

  if (session.status === "error") {
    return (
      <main id="main" className="page-state min-h-[calc(100svh-var(--header-height))] block"><div className="gate-panel w-[min(560px,calc(100%-32px))] mx-auto my-16 p-7 grid gap-3 justify-items-start border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" data-state="error" role="alert">
        <h1 className="gate-title m-0 text-[21px] tracking-[-0.02em]">We could not check the sign-in</h1>
        <p className="gate-lead m-0 text-[var(--text-muted)] leading-[1.55]">{session.message}</p>
        <p className="gate-note m-0 text-[var(--text-faint)] text-[13px] leading-[1.5]">Try again to open this page.</p>
        <button className="btn btn-primary" type="button" onClick={retry}>
          Try again
        </button>
      </div></main>
    );
  }

  if (session.status === "local") {
    if (allowLocal) return <Fragment key="local">{typeof children === "function" ? children({ id: "", email: "", name: null, avatarUrl: null }) : children}</Fragment>;
    return (
      <main id="main" className="page-state min-h-[calc(100svh-var(--header-height))] block"><div className="gate-panel w-[min(560px,calc(100%-32px))] mx-auto my-16 p-7 grid gap-3 justify-items-start border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" data-state="local">
        {local ?? (
          <>
            <h1 className="gate-title m-0 text-[21px] tracking-[-0.02em]">This copy of dg has no accounts</h1>
            <p className="gate-lead m-0 text-[var(--text-muted)] leading-[1.55]">Accounts, saved diagrams and teams live in the cloud version of dg.</p>
          </>
        )}
      </div></main>
    );
  }

  if (session.status === "signed-out") {
    return (
      <main id="main" className="page-state min-h-[calc(100svh-var(--header-height))] block"><div className="gate-panel w-[min(560px,calc(100%-32px))] mx-auto my-16 p-7 grid gap-3 justify-items-start border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" data-state="signed-out">
        {signedOut ?? (
          <>
            <h1 className="gate-title m-0 text-[21px] tracking-[-0.02em]">Sign in to use this page</h1>
            <p className="gate-lead m-0 text-[var(--text-muted)] leading-[1.55]">Your diagrams are saved to your account, with their history and share links.</p>
          </>
        )}
        <a className="btn btn-primary" href={signInUrl()} onClick={markSignInStarted}>
          Sign in with Google
        </a>
      </div></main>
    );
  }

  return <Fragment key={session.user.id}>{typeof children === "function" ? children(session.user) : children}</Fragment>;
}
