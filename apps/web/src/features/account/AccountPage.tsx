import { PageSkeleton } from "../../components/Loading.tsx";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "../../app/keys.ts";
import { usePageMeta } from "../../app/meta.ts";
import { useSignOut } from "../../app/session.ts";
import { useScheme } from "../../app/use-scheme.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { ThemeToggle } from "../../components/AccountSlot.tsx";
import { fetchAccount, type DailyAllowance } from "../../shared/account-api.ts";

function bytes(value: number): string {
  if (value < 1024) return `${value.toLocaleString()} B`;
  const unit = value < 1024 ** 2 ? "KiB" : value < 1024 ** 3 ? "MiB" : "GiB";
  const scale = unit === "KiB" ? 1024 : unit === "MiB" ? 1024 ** 2 : 1024 ** 3;
  return `${(value / scale).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}`;
}

function Allowance({ title, value, label, unlimited = false }: { title: string; value: DailyAllowance; label: string; unlimited?: boolean }) {
  const percent = value.limit > 0 ? Math.min(100, Math.round((value.used / value.limit) * 100)) : 0;
  return (
    <section
      className="account-allowance flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-5 md:p-6 transition-colors shadow-xs"
      aria-label={title}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold tracking-tight text-[color:var(--text)]">{title}</h3>
          <span className="text-xs font-medium text-[color:var(--text-muted)] tabular-nums">{unlimited ? "No daily cap" : `${percent}% used`}</span>
        </div>
        <p className="account-available mt-3 mb-4 text-3xl font-semibold tracking-tight text-[color:var(--text)] tabular-nums">
          {unlimited ? "Unlimited" : `${value.remaining.toLocaleString()} available`}
        </p>
      </div>

      <div>
        {!unlimited ? <progress
          className="block w-full h-2 rounded-full overflow-hidden appearance-none bg-[var(--surface-3)] [accent-color:var(--text)] [&::-webkit-progress-bar]:bg-[var(--surface-3)] [&::-webkit-progress-value]:bg-[var(--text)] [&::-moz-progress-bar]:bg-[var(--text)] transition-all"
          aria-label={label}
          value={Math.min(value.used, value.limit)}
          max={Math.max(1, value.limit)}
        /> : null}
        {!unlimited ? <div className="mt-2.5 flex items-center justify-between text-xs text-[color:var(--text-muted)]">
          <p className="account-muted">
            {value.used.toLocaleString()} of {value.limit.toLocaleString()} used today
          </p>
        </div> : null}
        {!unlimited && value.remaining === 0 ? (
          <p className="account-limit mt-3 text-xs font-medium text-[color:var(--danger)]" role="status">
            {title === "New diagrams" ? "New diagram allowance reached." : "Saved edit allowance reached."} Available again at the reset below.
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function AccountPage() {
  usePageMeta("Account · dg", "Your profile, daily allowance and saved diagram storage.");
  return (
    <AuthGate
      local={
        <div className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 md:py-16">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 md:p-12 text-center max-w-lg mx-auto shadow-sm">
            <h1 className="gate-title text-2xl font-bold tracking-tight text-[color:var(--text)]">Accounts need the cloud version of dg</h1>
            <p className="gate-lead mt-3 text-sm text-[color:var(--text-muted)]">Your local editor works without an account.</p>
            <div className="mt-6 flex justify-center">
              <AppLink className="btn btn-primary min-h-[44px] px-6 inline-flex items-center justify-center font-medium" href="/editor">
                Open the editor
              </AppLink>
            </div>
          </div>
        </div>
      }
      signedOut={
        <div className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-12 md:py-16">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 md:p-12 text-center max-w-lg mx-auto shadow-sm">
            <h1 className="gate-title text-2xl font-bold tracking-tight text-[color:var(--text)]">Sign in to see your account</h1>
            <p className="gate-lead mt-3 text-sm text-[color:var(--text-muted)]">Your profile, daily allowance and saved diagrams live here.</p>
          </div>
        </div>
      }
    >
      {(user) => <Account key={user.id} userId={user.id} />}
    </AuthGate>
  );
}

function Account({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const scheme = useScheme();
  const [now, setNow] = useState(Date.now);
  const query = useQuery({
    queryKey: keys.private.account(userId),
    queryFn: async ({ signal }) => {
      const result = await fetchAccount(signal);
      if (result.user.id !== userId) throw new Error("The account changed. Refresh the sign-in and try again.");
      return result;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const refresh = (): void => {
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      void queryClient.invalidateQueries({ queryKey: keys.private.account(userId) });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [queryClient, userId]);

  const resetAt = query.data?.usage.resetAt;
  useEffect(() => {
    if (resetAt === undefined) return;
    const timer = window.setTimeout(() => {
      setNow(Date.now());
      void queryClient.invalidateQueries({ queryKey: keys.private.account(userId) });
    }, Math.min(2_147_483_647, Math.max(1000, resetAt - Date.now() + 50)));
    return () => window.clearTimeout(timer);
  }, [resetAt, queryClient, userId]);

  if (query.isPending) return <PageSkeleton kind="account" label="Loading your account…" />;
  if (query.isError) {
    return (
      <main id="main" className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-8 md:py-12 pb-24 account-page">
        <h1 className="text-2xl font-bold tracking-tight text-[color:var(--text)] mb-6">Account</h1>
        <div className="account-panel p-6 sm:p-8 border border-[var(--border)] rounded-2xl bg-[var(--surface)] shadow-xs" role="alert">
          <h2 className="text-xl font-semibold tracking-tight text-[color:var(--text)]">Could not load your account</h2>
          <p className="mt-2 text-sm text-[color:var(--text-muted)]">
            {query.error instanceof Error ? query.error.message : "Try again in a moment."}
          </p>
          <div className="mt-5">
            <button
              className="btn btn-primary min-h-[44px] px-5 inline-flex items-center justify-center font-medium"
              type="button"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </div>
        </div>
      </main>
    );
  }

  const { user, plan, usage, storage } = query.data;
  const expired = usage.resetAt <= now;

  return (
    <main id="main" className="mx-auto w-[min(1120px,calc(100%-48px))] max-[640px]:w-[calc(100%-32px)] py-8 md:py-12 pb-24 account-page">
      {/* Page Header */}
      <header className="account-page-head flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <p className="eyebrow text-xs uppercase tracking-wider font-semibold text-[color:var(--text-muted)]">Your account</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[color:var(--text)] mt-1 break-words">
            Profile & allowance
          </h1>
        </div>
        <div className="flex items-center">
          <AppLink className="btn min-h-[44px] px-5 inline-flex items-center justify-center font-medium w-full sm:w-auto" href="/diagrams">
            My diagrams
          </AppLink>
        </div>
      </header>

      <div className="flex flex-col gap-6">
        {/* Profile Card */}
        <section
          className="account-panel account-profile flex flex-col sm:flex-row sm:items-center justify-between gap-6 p-6 sm:p-7 border border-[var(--border)] rounded-2xl bg-[var(--surface)] shadow-xs"
          aria-label="Profile"
        >
          <div className="flex items-center gap-4 min-w-0">
            <div
              className="account-profile-avatar grid place-items-center flex-none w-14 h-14 rounded-full overflow-hidden bg-[var(--surface-2)] border border-[var(--border)] text-xl font-semibold text-[color:var(--text)] select-none"
              aria-hidden="true"
            >
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                (user.name ?? user.email).slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold tracking-tight text-[color:var(--text)] truncate">{user.name ?? user.email}</h2>
              <p className="account-email text-sm text-[color:var(--text-muted)] break-all">{user.email}</p>
              <div className="mt-1 flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500/80"></span>
                <p className="account-muted text-xs text-[color:var(--text-muted)]">Signed in to dg</p>
              </div>
            </div>
          </div>

          <div className="account-plan flex flex-row sm:flex-col items-center sm:items-end justify-between pt-4 sm:pt-0 border-t sm:border-t-0 sm:border-l border-[var(--border)] sm:pl-6 flex-shrink-0">
            <span className="account-muted text-xs font-medium uppercase tracking-wider text-[color:var(--text-muted)]">Current plan</span>
            <div className="mt-1 inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-[var(--surface-2)] text-[color:var(--text)] border border-[var(--border)] break-words">
              {plan.name}
            </div>
          </div>
        </section>

        {/* Daily Allowance Section */}
        <section
          className="account-panel p-6 sm:p-7 border border-[var(--border)] rounded-2xl bg-[var(--surface)] shadow-xs"
          aria-labelledby="account-usage-title"
        >
          <div className="account-section-head flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 id="account-usage-title" className="text-lg font-bold tracking-tight text-[color:var(--text)]">
                Daily allowance
              </h2>
              <p className="account-muted mt-0.5 text-sm text-[color:var(--text-muted)]">
                {usage.unlimited ? "No daily save allowance applies to this administrator account." : "Separate allowances for newly saved diagrams and changed saved edits."}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost min-h-[44px] px-4 inline-flex items-center justify-center text-sm font-medium self-start sm:self-auto"
              disabled={query.isFetching}
              onClick={() => {
                setNow(Date.now());
                void query.refetch();
              }}
            >
              {query.isFetching ? "Refreshing…" : "Refresh"}
            </button>
          </div>

          {expired ? (
            <p className="text-sm text-[color:var(--text-muted)] py-4" role="status">
              Refreshing today's allowance…
            </p>
          ) : (
            <div className="account-allowances grid grid-cols-1 md:grid-cols-2 gap-4">
              <Allowance title="New diagrams" label="New diagrams used today" value={usage.newDiagrams} unlimited={usage.unlimited} />
              <Allowance title="Saved edits" label="Saved edits used today" value={usage.savedEdits} unlimited={usage.unlimited} />
            </div>
          )}

          {!usage.unlimited ? <div className="account-reset mt-6 pt-5 border-t border-[var(--border)] text-xs text-[color:var(--text-muted)] leading-relaxed">
            Resets daily at midnight UTC. Next reset in your time zone:{" "}
            <time className="font-medium text-[color:var(--text)]" dateTime={new Date(usage.resetAt).toISOString()}>
              {new Date(usage.resetAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "long" })}
            </time>
            .
          </div> : <p className="mt-6 pt-5 border-t border-[var(--border)] text-xs text-[color:var(--text-muted)]">Unlimited daily save allowance; workspace, file-size, and infrastructure safety limits still apply.</p>}

          <details className="account-counting mt-4 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border)] p-4 text-xs text-[color:var(--text-muted)] leading-relaxed group">
            <summary className="text-[color:var(--text)] font-medium cursor-pointer list-none flex items-center justify-between select-none">
              <span>What counts toward your allowance?</span>
              <span className="text-[color:var(--text-muted)] group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <div className="pt-3 space-y-2 border-t border-[var(--border)] mt-3">
              <p className="max-w-[72ch]">
                Each newly saved diagram or model/dependency file counts once, including imports, copies and agent writes. Copying a diagram with dependencies can use several new saves.
              </p>
              <p className="max-w-[72ch]">
                Only successful saves that change a file count as saved edits. Unchanged saves, reading diagrams, render previews and exports do not count. Team actions use your account's allowance across all workspaces. Deleting files does not restore daily allowance.
              </p>
            </div>
          </details>
        </section>

        {/* Personal Storage Section */}
        <section
          className="account-panel p-6 sm:p-7 border border-[var(--border)] rounded-2xl bg-[var(--surface)] shadow-xs"
          aria-labelledby="account-storage-title"
        >
          <div className="mb-4">
            <h2 id="account-storage-title" className="text-lg font-bold tracking-tight text-[color:var(--text)]">
              Personal storage
            </h2>
            <p className="account-muted mt-0.5 text-sm text-[color:var(--text-muted)]">
              These totals cover your personal workspace. Team files use their team's storage.
            </p>
          </div>

          <dl className="account-storage grid grid-cols-1 sm:grid-cols-3 gap-4 my-6">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <dt className="text-xs font-medium text-[color:var(--text-muted)]">Saved diagrams & model files</dt>
              <dd className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--text)] tabular-nums break-words">
                {storage.diagrams.toLocaleString()}{" "}
                <span className="text-sm font-normal text-[color:var(--text-muted)]">of {storage.diagramLimit.toLocaleString()}</span>
              </dd>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <dt className="text-xs font-medium text-[color:var(--text-muted)]">Current source text</dt>
              <dd className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--text)] tabular-nums break-words">
                {bytes(storage.sourceBytes)}
                {storage.sourceBytesLimit !== undefined ? (
                  <span className="text-sm font-normal text-[color:var(--text-muted)]"> of {bytes(storage.sourceBytesLimit)}</span>
                ) : null}
              </dd>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <dt className="text-xs font-medium text-[color:var(--text-muted)]">Source size limit per file</dt>
              <dd className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--text)] tabular-nums break-words">
                {bytes(storage.sourceBytesPerDiagramLimit)}
              </dd>
            </div>
          </dl>
        </section>

        {/* Settings Section */}
        <section
          className="account-panel p-6 sm:p-7 border border-[var(--border)] rounded-2xl bg-[var(--surface)] shadow-xs"
          aria-labelledby="account-settings-title"
        >
          <h2 id="account-settings-title" className="text-lg font-bold tracking-tight text-[color:var(--text)] mb-6">
            Settings
          </h2>

          <div className="flex flex-col gap-6">
            <div className="account-setting flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]">
              <div>
                <h3 className="text-sm font-semibold text-[color:var(--text)]">Appearance</h3>
                <p className="account-muted mt-0.5 text-xs text-[color:var(--text-muted)]">
                  {scheme === "dark" ? "Dark" : "Light"} theme on this device
                </p>
              </div>
              <div className="flex items-center min-h-[44px]">
                <ThemeToggle />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-5 border-t border-[var(--border)]">
              <div className="account-links flex flex-wrap gap-2.5">
                <AppLink className="btn min-h-[44px] px-4 inline-flex items-center justify-center text-sm font-medium" href="/teams">
                  Manage teams
                </AppLink>
                <AppLink className="btn min-h-[44px] px-4 inline-flex items-center justify-center text-sm font-medium" href="/agents">
                  Manage access tokens
                </AppLink>
              </div>

              <div>
                <button
                  className="btn btn-ghost min-h-[44px] px-4 inline-flex items-center justify-center text-sm font-medium text-[color:var(--danger)] hover:bg-[var(--surface-2)] w-full sm:w-auto"
                  type="button"
                  disabled={signOut.isPending}
                  onClick={() => signOut.mutate(undefined, { onSuccess: () => navigate("/", { replace: true }) })}
                >
                  {signOut.isPending ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </div>

            {signOut.isError ? (
              <p className="text-xs text-[color:var(--danger)] font-medium" role="alert">
                Could not sign out. Try again.
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
