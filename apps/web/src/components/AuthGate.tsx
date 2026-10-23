import { RouteSkeleton } from "./Loading.tsx";
import { Fragment, type ReactNode } from "react";
import { useRetrySession, useSessionState } from "../app/session.ts";
import { signInUrl } from "../shared/session.ts";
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
      <main id="main" className="page-state"><div className="gate-panel" data-state="error" role="alert">
        <h1 className="gate-title">We could not check the sign-in</h1>
        <p className="gate-lead">{session.message}</p>
        <p className="gate-note">Try again to open this page.</p>
        <button className="btn btn-primary" type="button" onClick={retry}>
          Try again
        </button>
      </div></main>
    );
  }

  if (session.status === "local") {
    if (allowLocal) return <Fragment key="local">{typeof children === "function" ? children({ id: "", email: "", name: null, avatarUrl: null }) : children}</Fragment>;
    return (
      <main id="main" className="page-state"><div className="gate-panel" data-state="local">
        {local ?? (
          <>
            <h1 className="gate-title">This copy of dg has no accounts</h1>
            <p className="gate-lead">Accounts, saved diagrams and teams live in the cloud version of dg.</p>
          </>
        )}
      </div></main>
    );
  }

  if (session.status === "signed-out") {
    return (
      <main id="main" className="page-state"><div className="gate-panel" data-state="signed-out">
        {signedOut ?? (
          <>
            <h1 className="gate-title">Sign in to use this page</h1>
            <p className="gate-lead">Your diagrams are saved to your account, with their history and share links.</p>
          </>
        )}
        <a className="btn btn-primary" href={signInUrl()}>
          Sign in with Google
        </a>
      </div></main>
    );
  }

  return <Fragment key={session.user.id}>{typeof children === "function" ? children(session.user) : children}</Fragment>;
}
