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
    <p className="account-available">{value.remaining.toLocaleString()} available</p>
    <progress aria-label={label} value={Math.min(value.used, value.limit)} max={Math.max(1, value.limit)} />
    <p className="account-muted">{value.used.toLocaleString()} of {value.limit.toLocaleString()} used today</p>
    {value.remaining === 0 ? <p className="account-limit" role="status">{title === "New diagrams" ? "New diagram allowance reached." : "Saved edit allowance reached."} Available again at the reset below.</p> : null}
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
  if (query.isError) return <main id="main" className="container account-page"><h1>Account</h1><div className="account-panel" role="alert"><h2>Could not load your account</h2><p>{query.error instanceof Error ? query.error.message : "Try again in a moment."}</p><button className="btn btn-primary" type="button" onClick={() => void query.refetch()}>Try again</button></div></main>;
  const { user, plan, usage, storage } = query.data;
  const expired = usage.resetAt <= now;
  return <main id="main" className="container account-page">
    <div className="account-page-head"><div><p className="eyebrow">Your account</p><h1>Profile & allowance</h1></div><AppLink className="btn" href="/diagrams">My diagrams</AppLink></div>
    <section className="account-panel account-profile" aria-label="Profile">
      <div className="account-profile-avatar" aria-hidden="true">{user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : (user.name ?? user.email).slice(0, 1).toUpperCase()}</div>
      <div><h2>{user.name ?? user.email}</h2><p className="account-email">{user.email}</p><p className="account-muted">Signed in with Google</p></div>
      <div className="account-plan"><span className="account-muted">Current plan</span><strong>{plan.name}</strong></div>
    </section>
    <section className="account-panel" aria-labelledby="account-usage-title">
      <div className="account-section-head"><div><h2 id="account-usage-title">Daily allowance</h2><p className="account-muted">Separate allowances for newly saved diagrams and changed saved edits.</p></div><button type="button" className="btn btn-ghost" disabled={query.isFetching} onClick={() => { setNow(Date.now()); void query.refetch(); }}>{query.isFetching ? "Refreshing…" : "Refresh"}</button></div>
      {expired ? <p role="status">Refreshing today's allowance…</p> : <div className="account-allowances"><Allowance title="New diagrams" label="New diagrams used today" value={usage.newDiagrams} /><Allowance title="Saved edits" label="Saved edits used today" value={usage.savedEdits} /></div>}
      <p className="account-reset">Resets daily at midnight UTC. Next reset in your time zone: <time dateTime={new Date(usage.resetAt).toISOString()}>{new Date(usage.resetAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "long" })}</time>.</p>
      <details className="account-counting"><summary>What counts toward your allowance?</summary><p>Each newly saved diagram or model/dependency file counts once, including imports, copies and agent writes. Copying a diagram with dependencies can use several new saves.</p><p>Only successful saves that change a file count as saved edits. Unchanged saves, reading diagrams, render previews and exports do not count. Team actions use your account's allowance across all workspaces. Deleting files does not restore daily allowance.</p></details>
    </section>
    <section className="account-panel" aria-labelledby="account-storage-title"><h2 id="account-storage-title">Personal storage</h2><dl className="account-storage"><div><dt>Saved diagrams & model files</dt><dd>{storage.diagrams.toLocaleString()} <span className="account-muted">of {storage.diagramLimit.toLocaleString()}</span></dd></div><div><dt>Current source text</dt><dd>{bytes(storage.sourceBytes)}{storage.sourceBytesLimit !== undefined ? <> <span className="account-muted">of {bytes(storage.sourceBytesLimit)}</span></> : null}</dd></div><div><dt>Source size limit per file</dt><dd>{bytes(storage.sourceBytesPerDiagramLimit)}</dd></div></dl><p className="account-muted">These totals cover your personal workspace. Team files use their team's storage.</p></section>
    <section className="account-panel" aria-labelledby="account-settings-title"><h2 id="account-settings-title">Settings</h2><div className="account-setting"><div><h3>Appearance</h3><p className="account-muted">{scheme === "dark" ? "Dark" : "Light"} theme on this device</p></div><ThemeToggle /></div><div className="account-links"><AppLink className="btn" href="/teams">Manage teams</AppLink><AppLink className="btn" href="/agents">Manage access tokens</AppLink><button className="btn btn-ghost" type="button" disabled={signOut.isPending} onClick={() => signOut.mutate(undefined, { onSuccess: () => navigate("/", { replace: true }) })}>{signOut.isPending ? "Signing out…" : "Sign out"}</button></div>{signOut.isError ? <p role="alert">Could not sign out. Try again.</p> : null}</section>
  </main>;
}
