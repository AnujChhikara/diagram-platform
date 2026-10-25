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
 * The account slot. It is sized by its content — the wide "Sign in" button
 * when signed out, the compact avatar when signed in — so the theme toggle
 * sits at the same short distance from it in every session state.
 */
export function AccountSlot() {
  const session = useSessionState();
  const signOutMutation = useSignOut();
  const retrySession = useRetrySession();
  const navigate = useNavigate();

  if (session.status === "pending") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[34px] min-h-[34px] h-[34px]" data-state="pending" aria-busy="true">
        <span className="skeleton account-placeholder w-[34px] h-[34px] rounded-full grid place-items-center bg-[var(--surface-2)] text-[var(--text-faint)] text-[13px] font-[650] shadow-[0_0_0_1px_var(--border-strong)]" aria-hidden="true" />
        <span className="visually-hidden">Checking the sign-in…</span>
      </div>
    );
  }

  if (session.status === "error") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[34px] min-h-[34px] h-[34px]" data-state="error">
        <button className="avatar avatar-alert w-[34px] h-[34px] rounded-full grid place-items-center bg-[var(--surface-2)] text-[var(--pencil)] text-[13px] font-[650] shadow-[0_0_0_1px_var(--border-strong)] border-0 cursor-pointer" type="button" title="The sign-in check failed. Click to try again." onClick={retrySession}>
          <span aria-hidden="true">!</span>
          <span className="visually-hidden">The sign-in check failed. Try again.</span>
        </button>
      </div>
    );
  }

  if (session.status === "local") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[34px] min-h-[34px] h-[34px]" data-state="local">
        <span className="visually-hidden">This copy of dg runs without accounts.</span>
      </div>
    );
  }

  if (session.status === "signed-out") {
    return (
      <div className="account-slot flex items-center justify-end flex-none min-w-[34px] min-h-[34px] h-[34px]" data-state="signed-out">
        <a className="btn btn-primary account-signin w-[84px] h-[32px] px-3 text-[13.5px]" href={signInUrl()}>
          Sign in
        </a>
      </div>
    );
  }

  const { user } = session;
  return (
    <div className="account-slot flex items-center justify-end flex-none min-w-[34px] min-h-[34px] h-[34px]" data-state="signed-in">
      <div className="account relative">
        <button className="account-trigger grid place-items-center w-[34px] h-[34px] p-0 border-0 rounded-full bg-transparent cursor-pointer" type="button" aria-label={`Account: ${user.email}`} popoverTarget="account-menu">
          <span className="avatar grid place-items-center w-7 h-7 overflow-hidden rounded-full bg-[var(--surface-3)] text-[var(--text)] text-[11.5px] font-[650] shadow-[0_0_0_1px_var(--border-strong)]">
            {user.avatarUrl ? <img className="w-full h-full object-cover" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials(user.name ?? "", user.email)}
          </span>
        </button>
        <div className="account-menu fixed inset-[calc(var(--header-height)-4px)_16px_auto_auto] m-0 min-w-[220px] p-1.5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow)] max-[720px]:inset-[calc(var(--header-height)+8px)_16px_auto_auto]" id="account-menu" {...{ popover: "auto" }}>
          <div className="account-who grid gap-0.5 px-2.5 py-2 pb-2.5 border-b border-[var(--border)] mb-1 text-[13.5px]">
            <strong>{user.name ?? user.email}</strong>
            <span className="text-[var(--text-faint)] text-[12.5px] [overflow-wrap:anywhere]">{user.email}</span>
          </div>
          <AppLink className="account-item block box-border w-full px-2.5 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]" href="/account">
            Account & allowance
          </AppLink>
          <AppLink className="account-item block box-border w-full px-2.5 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]" href="/diagrams">
            My diagrams
          </AppLink>
          <AppLink className="account-item block box-border w-full px-2.5 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start no-underline cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]" href="/teams">
            Teams
          </AppLink>
          <button
            className="account-item block box-border w-full px-2.5 py-2 border-0 rounded-[var(--radius-sm)] bg-transparent text-[var(--text)] text-[13.5px] text-start cursor-pointer hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)]"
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
