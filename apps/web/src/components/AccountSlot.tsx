import { useNavigate } from "react-router-dom";
import { signInUrl } from "../shared/session.ts";
import { toggleScheme } from "../shared/theme.ts";
import { useRetrySession, useSessionState, useSignOut } from "../app/session.ts";
import { AppLink } from "./AppLink.tsx";
import { MoonIcon, SunIcon } from "./Icons.tsx";

export function ThemeToggle() {
  return (
    <button className="icon-btn theme-toggle" type="button" onClick={toggleScheme}>
      <span className="to-dark">
        <MoonIcon />
        <span className="visually-hidden">Switch to dark theme</span>
      </span>
      <span className="to-light">
        <SunIcon />
        <span className="visually-hidden">Switch to light theme</span>
      </span>
    </button>
  );
}

function initials(name: string, email: string): string {
  const source = name || email;
  return source
    .split(/[\s@.]+/)
    .filter((part) => part !== "")
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/**
 * The account slot. It always occupies the same space, whatever the session
 * is doing, so the theme toggle and the navigation never move when the
 * sign-in check is still running, fails, or comes back signed out.
 */
export function AccountSlot() {
  const session = useSessionState();
  const signOutMutation = useSignOut();
  const retrySession = useRetrySession();
  const navigate = useNavigate();

  if (session.status === "pending") {
    return (
      <div className="account-slot" data-state="pending" aria-busy="true">
        <span className="skeleton account-placeholder" aria-hidden="true" />
        <span className="visually-hidden">Checking the sign-in…</span>
      </div>
    );
  }

  if (session.status === "error") {
    return (
      <div className="account-slot" data-state="error">
        <button className="avatar avatar-alert" type="button" title="The sign-in check failed. Click to try again." onClick={retrySession}>
          <span aria-hidden="true">!</span>
          <span className="visually-hidden">The sign-in check failed. Try again.</span>
        </button>
      </div>
    );
  }

  if (session.status === "local") {
    return (
      <div className="account-slot" data-state="local">
        <span className="visually-hidden">This copy of dg runs without accounts.</span>
      </div>
    );
  }

  if (session.status === "signed-out") {
    return (
      <div className="account-slot" data-state="signed-out">
        <a className="btn btn-primary account-signin" href={signInUrl()}>
          Sign in
        </a>
      </div>
    );
  }

  const { user } = session;
  return (
    <div className="account-slot" data-state="signed-in">
      <div className="account">
        <button className="account-trigger" type="button" aria-label={`Account: ${user.email}`} popoverTarget="account-menu">
          <span className="avatar">
            {user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials(user.name ?? "", user.email)}
          </span>
        </button>
        <div className="account-menu" id="account-menu" {...{ popover: "auto" }}>
          <div className="account-who">
            <strong>{user.name ?? user.email}</strong>
            <span>{user.email}</span>
          </div>
          <AppLink className="account-item" href="/account">
            Account & allowance
          </AppLink>
          <AppLink className="account-item" href="/diagrams">
            My diagrams
          </AppLink>
          <AppLink className="account-item" href="/teams">
            Teams
          </AppLink>
          <button
            className="account-item"
            type="button"
            disabled={signOutMutation.isPending}
            onClick={() => {
              signOutMutation.mutate(undefined, {
                onSuccess: () => navigate("/", { replace: true }),
                onError: () => window.alert("Could not sign out"),
              });
            }}
          >
            {signOutMutation.isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </div>
  );
}
