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

function Allowance({ title, value, label }: { title: string; value: DailyAllowance; label: string }) {
  return <section className="account-allowance" aria-label={title}>
    <h3>{title}</h3>
    <p className="account-available my-2 mb-[14px] text-[clamp(24px,3vw,32px)] font-semibold tracking-[-0.04em] tabular-nums">{value.remaining.toLocaleString()} available</p>
    <progress className="block w-full h-1.5 border-0 rounded overflow-hidden appearance-none bg-[var(--surface-3)] [accent-color:var(--text)] [&::-webkit-progress-bar]:bg-[var(--surface-3)] [&::-webkit-progress-value]:bg-[var(--text)] [&::-moz-progress-bar]:bg-[var(--text)]" aria-label={label} value={Math.min(value.used, value.limit)} max={Math.max(1, value.limit)} />
    <p className="account-muted mt-2.5 text-[color:var(--text-muted)] text-sm">{value.used.toLocaleString()} of {value.limit.toLocaleString()} used today</p>
    {value.remaining === 0 ? <p className="account-limit mt-2.5 text-[color:var(--danger)] text-sm" role="status">{title === "New diagrams" ? "New diagram allowance reached." : "Saved edit allowance reached."} Available again at the reset below.</p> : null}
  </section>;
}

export function AccountPage() {
  usePageMeta("Account · dg", "Your profile, daily allowance and saved diagram storage.");
  return <AuthGate local={<><h1 className="gate-title">Accounts need the cloud version of dg</h1><p className="gate-lead">Your local editor works without an account.</p><AppLink className="btn" href="/editor">Open the editor</AppLink></>} signedOut={<><h1 className="gate-title">Sign in to see your account</h1><p className="gate-lead">Your profile, daily allowance and saved diagrams live here.</p></>}>
    {(user) => <Account key={user.id} userId={user.id} />}
  </AuthGate>;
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
  if (query.isError) return <main id="main" className="mx-auto w-full max-w-[980px] px-6 py-12 pb-24 account-page"><h1>Account</h1><div className="account-panel p-7 my-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" role="alert"><h2 className="text-xl tracking-[-0.025em]">Could not load your account</h2><p>{query.error instanceof Error ? query.error.message : "Try again in a moment."}</p><button className="btn btn-primary" type="button" onClick={() => void query.refetch()}>Try again</button></div></main>;
  const { user, plan, usage, storage } = query.data;
  const expired = usage.resetAt <= now;
  return <main id="main" className="mx-auto w-full max-w-[980px] px-6 py-12 pb-24 account-page max-[600px]:py-7 max-[600px]:pb-16">
    <div className="account-page-head flex items-center justify-between gap-5 mb-6 max-[600px]:items-start">
      <div><p className="eyebrow">Your account</p><h1 className="text-[clamp(28px,3.4vw,36px)] tracking-[-0.035em] break-words">Profile & allowance</h1></div>
      <AppLink className="btn" href="/diagrams">My diagrams</AppLink>
    </div>
    <section className="account-panel account-profile flex items-center gap-[18px] max-[600px]:flex-wrap p-7 my-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-label="Profile">
      <div className="account-profile-avatar grid place-items-center flex-none w-14 h-14 rounded-full overflow-hidden bg-[var(--surface-2)] text-[22px]" aria-hidden="true">{user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : (user.name ?? user.email).slice(0, 1).toUpperCase()}</div>
      <div className="min-w-0"><h2 className="text-xl tracking-[-0.025em] break-words">{user.name ?? user.email}</h2><p className="account-email break-words text-[color:var(--text-muted)]">{user.email}</p><p className="account-muted text-[color:var(--text-muted)] text-sm">Signed in with Google</p></div>
      <div className="account-plan grid ml-auto pl-6 border-l border-[var(--border)] max-[600px]:ml-0 max-[600px]:pt-3 max-[600px]:w-full max-[600px]:border-l-0 max-[600px]:border-t max-[600px]:pl-0"><span className="account-muted text-[color:var(--text-muted)] text-sm">Current plan</span><strong className="text-xl font-semibold break-words">{plan.name}</strong></div>
    </section>
    <section className="account-panel p-7 my-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="account-usage-title">
      <div className="account-section-head flex items-center justify-between gap-5 mb-6 max-[600px]:items-start max-[600px]:gap-3">
        <div><h2 id="account-usage-title" className="text-xl tracking-[-0.025em]">Daily allowance</h2><p className="account-muted text-[color:var(--text-muted)] text-sm">Separate allowances for newly saved diagrams and changed saved edits.</p></div>
        <button type="button" className="btn btn-ghost" disabled={query.isFetching} onClick={() => { setNow(Date.now()); void query.refetch(); }}>{query.isFetching ? "Refreshing…" : "Refresh"}</button>
      </div>
      {expired ? <p role="status">Refreshing today's allowance…</p> : <div className="account-allowances grid grid-cols-2 gap-7 max-[600px]:grid-cols-1 max-[600px]:gap-6"><Allowance title="New diagrams" label="New diagrams used today" value={usage.newDiagrams} /><Allowance title="Saved edits" label="Saved edits used today" value={usage.savedEdits} /></div>}
      <p className="account-reset mt-[26px] pt-5 border-t border-[var(--border)] text-sm text-[color:var(--text-muted)]">Resets daily at midnight UTC. Next reset in your time zone: <time className="text-[color:var(--text)]" dateTime={new Date(usage.resetAt).toISOString()}>{new Date(usage.resetAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "long" })}</time>.</p>
      <details className="account-counting mt-4 text-sm text-[color:var(--text-muted)]"><summary className="text-[color:var(--text)] cursor-pointer">What counts toward your allowance?</summary><p className="mt-3 max-w-[72ch]">Each newly saved diagram or model/dependency file counts once, including imports, copies and agent writes. Copying a diagram with dependencies can use several new saves.</p><p className="mt-3 max-w-[72ch]">Only successful saves that change a file count as saved edits. Unchanged saves, reading diagrams, render previews and exports do not count. Team actions use your account's allowance across all workspaces. Deleting files does not restore daily allowance.</p></details>
    </section>
    <section className="account-panel p-7 my-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="account-storage-title"><h2 id="account-storage-title" className="text-xl tracking-[-0.025em]">Personal storage</h2><dl className="account-storage grid grid-cols-3 gap-5 my-[22px] max-[600px]:grid-cols-1 max-[600px]:gap-6"><div><dt className="text-[13px] text-[color:var(--text-muted)]">Saved diagrams & model files</dt><dd className="mt-1.5 text-[23px] font-medium tabular-nums break-words">{storage.diagrams.toLocaleString()} <span className="text-[color:var(--text-muted)]">of {storage.diagramLimit.toLocaleString()}</span></dd></div><div><dt className="text-[13px] text-[color:var(--text-muted)]">Current source text</dt><dd className="mt-1.5 text-[23px] font-medium tabular-nums break-words">{bytes(storage.sourceBytes)}{storage.sourceBytesLimit !== undefined ? <> <span className="text-[color:var(--text-muted)]">of {bytes(storage.sourceBytesLimit)}</span></> : null}</dd></div><div><dt className="text-[13px] text-[color:var(--text-muted)]">Source size limit per file</dt><dd className="mt-1.5 text-[23px] font-medium tabular-nums break-words">{bytes(storage.sourceBytesPerDiagramLimit)}</dd></div></dl><p className="account-muted text-[color:var(--text-muted)] text-sm">These totals cover your personal workspace. Team files use their team's storage.</p></section>
    <section className="account-panel p-7 my-5 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="account-settings-title"><h2 id="account-settings-title" className="text-xl tracking-[-0.025em]">Settings</h2><div className="account-setting flex items-center justify-between gap-4 my-5 max-[600px]:flex-wrap"><div><h3 className="text-[15px] font-semibold">Appearance</h3><p className="account-muted text-[color:var(--text-muted)] text-sm">{scheme === "dark" ? "Dark" : "Light"} theme on this device</p></div><ThemeToggle /></div><div className="account-links flex flex-wrap gap-2.5 pt-5 border-t border-[var(--border)]"><AppLink className="btn" href="/teams">Manage teams</AppLink><AppLink className="btn" href="/agents">Manage access tokens</AppLink><button className="btn btn-ghost" type="button" disabled={signOut.isPending} onClick={() => signOut.mutate(undefined, { onSuccess: () => navigate("/", { replace: true }) })}>{signOut.isPending ? "Signing out…" : "Sign out"}</button></div>{signOut.isError ? <p role="alert">Could not sign out. Try again.</p> : null}</section>
  </main>;
}