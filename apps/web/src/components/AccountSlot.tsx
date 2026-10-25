import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { signInUrl } from "../shared/session.ts";
import { toggleScheme } from "../shared/theme.ts";
import { useScheme } from "../app/use-scheme.ts";
import { useRetrySession, useSessionState, useSignOut } from "../app/session.ts";
import { AppLink } from "./AppLink.tsx";
import { MoonIcon, SunIcon } from "./Icons.tsx";

export function ThemeToggle() {
  const scheme = useScheme();
  const label = scheme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button
      type="button"
      className="icon-btn theme-toggle"
      onClick={toggleScheme}
      aria-label={label}
    >
      <span className="to-dark inline-flex items-center" aria-hidden="true">
        <MoonIcon className="w-4 h-4" />
      </span>
      <span className="to-light inline-flex items-center" aria-hidden="true">
        <SunIcon className="w-4 h-4" />
      </span>
      <span className="visually-hidden">{label}</span>
    </button>
  );
}

export function ThemeToggleRow() {
  const scheme = useScheme();
  const schemeLabel = scheme === "dark" ? "Dark" : "Light";

  return (
    <button
      type="button"
      className="account-item theme-toggle flex items-center justify-between box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
      onClick={toggleScheme}
      aria-label={`Theme: ${schemeLabel}`}
    >
      <span className="font-medium">Theme: {schemeLabel}</span>
      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)] text-[12.5px]">
        <span className="to-dark inline-flex items-center gap-1">
          <MoonIcon className="w-3.5 h-3.5" /> Dark
        </span>
        <span className="to-light inline-flex items-center gap-1">
          <SunIcon className="w-3.5 h-3.5" /> Light
        </span>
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

function GenericAccountIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M20 21a8 8 0 1 0-16 0" />
    </svg>
  );
}

export function AccountSlot() {
  const session = useSessionState();
  const signOutMutation = useSignOut();
  const retrySession = useRetrySession();
  const navigate = useNavigate();
  const popoverRef = useRef<HTMLDivElement>(null);

  const closePopover = () => {
    const pop = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (pop && typeof pop.hidePopover === "function") {
      try {
        pop.hidePopover();
      } catch {
        // ignore
      }
    }
  };

  if (session.status === "pending") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[44px] min-h-[44px] h-[44px]" data-state="pending" aria-busy="true">
        <span className="skeleton account-placeholder w-[34px] h-[34px] rounded-full grid place-items-center bg-[var(--surface-2)] text-[var(--text-faint)] text-[13px] font-[650] shadow-[0_0_0_1px_var(--border-strong)]" aria-hidden="true" />
        <span className="visually-hidden">Checking the sign-in…</span>
      </div>
    );
  }

  if (session.status === "error") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[44px] min-h-[44px] h-[44px]" data-state="error">
        <button
          className="avatar avatar-alert min-w-[44px] min-h-[44px] w-11 h-11 rounded-full grid place-items-center bg-transparent text-[var(--pencil)] text-[13px] font-[650] border-0 cursor-pointer"
          type="button"
          title="The sign-in check failed. Click to try again."
          onClick={retrySession}
        >
          <span className="w-[34px] h-[34px] rounded-full grid place-items-center bg-[var(--surface-2)] shadow-[0_0_0_1px_var(--border-strong)]" aria-hidden="true">!</span>
          <span className="visually-hidden">The sign-in check failed. Try again.</span>
        </button>
      </div>
    );
  }

  if (session.status === "local") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[44px] min-h-[44px] h-[44px]" data-state="local">
        <span className="visually-hidden">This copy of dg runs without accounts.</span>
      </div>
    );
  }

  const isSignedOut = session.status === "signed-out";
  const user = session.status === "signed-in" ? session.user : null;

  return (
    <div className="account-slot flex items-center justify-end flex-none min-w-[44px] min-h-[44px] h-[44px]" data-state={session.status}>
      <div className="account relative">
        <button
          className="account-trigger grid place-items-center min-w-[44px] min-h-[44px] w-11 h-11 p-0 border border-[var(--border)] rounded-full bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer"
          type="button"
          aria-label={user ? `Account: ${user.email}` : "Account & settings menu"}
          popoverTarget="account-menu"
        >
          {user ? (
            <span className="avatar grid place-items-center w-7 h-7 overflow-hidden rounded-full bg-[var(--surface-3)] text-[var(--text)] text-[11.5px] font-[650]">
              {user.avatarUrl ? (
                <img className="w-full h-full object-cover" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
              ) : (
                initials(user.name ?? "", user.email)
              )}
            </span>
          ) : (
            <GenericAccountIcon />
          )}
        </button>

        <div
          ref={popoverRef}
          className="account-menu fixed inset-[calc(var(--header-height)-4px)_16px_auto_auto] m-0 w-[min(260px,calc(100vw-32px))] max-h-[calc(100dvh-var(--header-height)-24px)] overflow-y-auto p-1.5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow)] max-[720px]:inset-[calc(var(--header-height)+8px)_16px_auto_auto] z-50"
          id="account-menu"
          {...{ popover: "auto" }}
        >
          {user && (
            <div className="account-who grid gap-0.5 px-3 py-2 pb-2.5 border-b border-[var(--border)] mb-1 text-[13.5px]">
              <strong className="truncate">{user.name ?? user.email}</strong>
              <span className="text-[var(--text-faint)] text-[12px] truncate">{user.email}</span>
            </div>
          )}

          <div className="grid gap-0.5">
            {user && (
              <>
                <AppLink
                  className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
                  href="/diagrams"
                  onClick={closePopover}
                >
                  My diagrams
                </AppLink>
                <AppLink
                  className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
                  href="/teams"
                  onClick={closePopover}
                >
                  Workspace / Teams
                </AppLink>
                <AppLink
                  className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
                  href="/account"
                  onClick={closePopover}
                >
                  Account &amp; allowance
                </AppLink>
              </>
            )}

            <AppLink
              className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
              href="/templates"
              onClick={closePopover}
            >
              Templates
            </AppLink>
            <AppLink
              className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
              href="/integrations"
              onClick={closePopover}
            >
              Integrations
            </AppLink>
            <AppLink
              className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
              href="/docs"
              onClick={closePopover}
            >
              Docs
            </AppLink>

            <div className="border-t border-[var(--border)] my-1 pt-1">
              <ThemeToggleRow />
            </div>

            {user ? (
              <button
                className="account-item flex items-center box-border w-full min-h-[44px] px-3 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--pencil,currentColor)] text-[13.5px] text-start cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
                type="button"
                disabled={signOutMutation.isPending}
                onClick={() => {
                  closePopover();
                  signOutMutation.mutate(undefined, {
                    onSuccess: () => navigate("/", { replace: true }),
                    onError: () => window.alert("Could not sign out"),
                  });
                }}
              >
                {signOutMutation.isPending ? "Signing out…" : "Sign out"}
              </button>
            ) : isSignedOut ? (
              <div className="border-t border-[var(--border)] pt-1 mt-0.5">
                <a
                  className="btn btn-primary account-signin flex items-center justify-center w-full min-h-[44px] px-3 text-[13.5px] font-medium no-underline rounded-[var(--radius-sm)]"
                  href={signInUrl()}
                  onClick={closePopover}
                >
                  Sign in
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
