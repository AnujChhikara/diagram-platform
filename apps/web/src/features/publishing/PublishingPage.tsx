import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePageMeta } from "../../app/meta.ts";
import { useSessionState } from "../../app/session.ts";
import { keys } from "../../app/keys.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { Skeleton } from "../../components/Loading.tsx";
import { confirmDialog } from "../../shared/confirm.ts";
import { CloudError } from "../../shared/cloud.ts";
import {
  createPrivateSnapshot,
  createPublicationDraft,
  deletePublicationDraft,
  listDiagramSnapshots,
  listPublicationDrafts,
  type DiagramSnapshot,
  type PublicationDestination,
  type PublicationDraft,
  type PublicationInput,
  type RevisionPolicy,
} from "../../shared/publishing-api.ts";
import { ManagedDeliveriesPanel } from "./ManagedDeliveriesPanel.tsx";

const destinations: Array<{ value: PublicationDestination; label: string }> = [
  { value: "website", label: "Website" },
  { value: "github", label: "GitHub" },
  { value: "google-docs", label: "Google Docs" },
  { value: "confluence", label: "Confluence" },
  { value: "notion", label: "Notion" },
];

function destinationLabel(value: PublicationDestination): string {
  return destinations.find((item) => item.value === value)?.label ?? "Destination";
}

function statusOf(error: unknown): number | undefined {
  return error instanceof CloudError ? error.status : typeof error === "object" && error !== null && "status" in error ? Number(error.status) : undefined;
}

function safeMessage(error: unknown, fallback: string): string {
  const status = statusOf(error);
  if (status === 401) return "Your sign-in may have expired. Sign in again, then reopen this diagram.";
  if (status === 403) return "Your access to this diagram has changed. Return to your diagrams and check with its owner.";
  if (status === 404) return "This diagram or capture is no longer available. Return to your diagrams and open it again.";
  if (error instanceof CloudError && [400, 409, 413, 429].includes(error.status) && error.message) return error.message;
  return fallback;
}

function PublishingUnavailable({ id }: { id: string }) {
  usePageMeta("Publishing drafts · dg");
  return <main id="main" className="mx-auto w-full max-w-[1200px] px-6 py-[36px] pb-[88px] publishing-page max-[680px]:py-[26px] max-[680px]:pb-[60px]"><section className="publishing-empty grid justify-items-center gap-2.5 py-12 px-5 text-center">
    <h1>Publishing is not available</h1>
    <p>Planned destinations are not available in this version of dg.</p>
    <div className="publishing-links flex flex-wrap items-center gap-[18px] mb-6"><AppLink className="btn btn-primary" href="/diagrams">Back to diagrams</AppLink><AppLink className="btn" href={`/view/${encodeURIComponent(id)}`}>View diagram</AppLink></div>
  </section></main>;
}

function PublishingSkeleton() {
  return <main id="main" className="mx-auto w-full max-w-[1200px] px-6 py-[36px] pb-[88px] publishing-page max-[680px]:py-[26px] max-[680px]:pb-[60px]" aria-busy="true">
    <span className="visually-hidden" role="status">Loading publishing drafts…</span>
    <div className="publishing-loading grid gap-[17px] max-w-[760px]"><Skeleton width="180px" /><Skeleton width="min(420px, 90%)" height={38} /><Skeleton width="min(620px, 100%)" /><div className="publishing-skeleton-card grid gap-4 mt-4 p-6 border border-[var(--border)] rounded-[var(--radius-lg)]"><Skeleton width="35%" height={22} /><Skeleton width="70%" /><Skeleton width="90%" height={42} /></div></div>
  </main>;
}

export function PublishingPage() {
  const { id = "" } = useParams();
  const session = useSessionState();
  return <AuthGate
    local={<><h1 className="gate-title">Publishing needs the cloud version</h1><p className="gate-lead">Planned destinations are available with a signed-in cloud account.</p><AppLink className="btn" href="/diagrams">Back to diagrams</AppLink></>}
    signedOut={<><h1 className="gate-title">Sign in to view planned destinations</h1><p className="gate-lead">Sign in to manage private publishing drafts for this diagram.</p><AppLink className="btn" href="/diagrams">Back to diagrams</AppLink></>}>{(user) => session.status === "signed-in" && session.v1 === true
    ? <Publishing key={`${id}:${user.id}`} id={id} userId={user.id} />
    : <PublishingUnavailable id={id} />}</AuthGate>;
}

function Publishing({ id, userId }: { id: string; userId: string }) {
  const queryClient = useQueryClient();
  const [destination, setDestination] = useState<PublicationDestination | "">("website");
  const [label, setLabel] = useState("");
  const [policy, setPolicy] = useState<RevisionPolicy>("latest");
  const [snapshotId, setSnapshotId] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [createdCapture, setCreatedCapture] = useState<DiagramSnapshot | null>(null);
  const [revoked, setRevoked] = useState(false);
  const submission = useRef<{ signature: string; key: string } | null>(null);
  const listKey = keys.private.publications(userId, id);
  const snapshotsKey = keys.private.snapshots(userId, id);
  const drafts = useQuery({ queryKey: listKey, queryFn: ({ signal }) => listPublicationDrafts(id, signal), retry: false });
  const canManage = !revoked && (drafts.data?.diagram.role === "owner" || drafts.data?.diagram.role === "editor");
  const snapshots = useQuery({
    queryKey: snapshotsKey,
    queryFn: ({ signal }) => listDiagramSnapshots(id, signal),
    enabled: canManage,
    retry: false,
  });
  const invalidate = (): void => { void queryClient.invalidateQueries({ queryKey: listKey }); };
  const notePermissionLoss = (error: unknown): void => {
    if (statusOf(error) === 401 || statusOf(error) === 403 || statusOf(error) === 404) {
      setRevoked(true);
      invalidate();
    }
  };
  useEffect(() => {
    if (snapshots.isError) notePermissionLoss(snapshots.error);
  }, [snapshots.isError, snapshots.error]);
  const create = useMutation({
    mutationFn: (input: PublicationInput) => createPublicationDraft(id, input),
    onSuccess: () => {
      submission.current = null;
      setDestination("website"); setLabel(""); setPolicy("latest"); setSnapshotId("");
      invalidate();
    },
    onError: notePermissionLoss,
  });
  const remove = useMutation({
    mutationFn: (draft: PublicationDraft) => deletePublicationDraft(draft.id),
    onSuccess: invalidate,
    onError: notePermissionLoss,
  });
  const capture = useMutation({
    mutationFn: (requested: { theme: "light" | "dark"; selection: string }) => createPrivateSnapshot(id, requested.theme),
    onSuccess: (result, requested) => {
      const freshCapture = { id: result.id, revision: "", theme: requested.theme, createdAt: Date.now() } satisfies DiagramSnapshot;
      setCreatedCapture(freshCapture);
      setSnapshotId((current) => (current === requested.selection ? result.id : current));
      queryClient.setQueryData<{ snapshots: DiagramSnapshot[] }>(snapshotsKey, (current) => ({
        snapshots: [
          freshCapture,
          ...(current?.snapshots ?? []).filter((item) => item.id !== result.id),
        ],
      }));
      void queryClient.invalidateQueries({ queryKey: snapshotsKey });
    },
    onError: notePermissionLoss,
  });
  const saving = create.isPending || capture.isPending;

  const diagram = drafts.data?.diagram;
  const heading = diagram?.title ?? diagram?.name ?? "Publishing drafts";
  usePageMeta(`${heading} · Publishing · dg`);

  const availableSnapshots = [
    ...(snapshots.isError ? [] : snapshots.data?.snapshots ?? []),
    ...(createdCapture && !snapshots.data?.snapshots.some((item) => item.id === createdCapture.id) ? [createdCapture] : []),
  ];
  const valid = destination !== "" && label.trim().length > 0 && label.trim().length <= 100 && (policy === "latest" || Boolean(snapshotId && availableSnapshots.some((item) => item.id === snapshotId)));
  const errorStatus = statusOf(drafts.error);
  const snapshotStatus = statusOf(snapshots.error);
  const denied = [errorStatus, snapshotStatus].some((status) => status === 401 || status === 403 || status === 404);
  const captureLabels = new Map(availableSnapshots.map((item) => [item.id, `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt))} · ${item.theme} theme`]));

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canManage || !valid || saving) return;
    const payload = {
          destinationType: destination as PublicationDestination,
      label: label.trim(),
      revisionPolicy: policy,
      ...(policy === "pinned" ? { snapshotId } : {}),
    };
    const signature = JSON.stringify(payload);
    if (!submission.current || submission.current.signature !== signature) submission.current = { signature, key: globalThis.crypto.randomUUID() };
    create.mutate({ ...payload, idempotencyKey: submission.current.key });
  };

  const createCapture = (): void => {
    if (!canManage || saving) return;
    capture.mutate({ theme, selection: snapshotId });
  };

  const onDelete = async (draft: PublicationDraft): Promise<void> => {
    if (!canManage) return;
    const sure = await confirmDialog({ title: `Delete “${draft.label}”?`, message: "This removes the planned destination from this diagram. Nothing has been sent to the destination.", action: "Delete", danger: true });
    if (sure) remove.mutate(draft);
  };

  if (drafts.isPending) return <PublishingSkeleton />;
  if (drafts.isError) return <main id="main" className="mx-auto w-full max-w-[1200px] px-6 py-[36px] pb-[88px] publishing-page max-[680px]:py-[26px] max-[680px]:pb-[60px]">
    <nav className="publishing-links flex flex-wrap items-center gap-[18px] mb-6" aria-label="Diagram navigation"><AppLink className="text-link text-[color:var(--text-muted)] text-[13.5px] no-underline hover:text-[color:var(--text)] hover:underline focus-visible:text-[color:var(--text)] focus-visible:underline underline-offset-[3px]" href="/diagrams">Back to diagrams</AppLink><AppLink className="text-link text-[color:var(--text-muted)] text-[13.5px] no-underline hover:text-[color:var(--text)] hover:underline focus-visible:text-[color:var(--text)] focus-visible:underline underline-offset-[3px]" href={`/view/${encodeURIComponent(id)}`}>View diagram</AppLink></nav>
    <section className="publishing-empty grid justify-items-center gap-2.5 py-12 px-5 text-center" role="alert"><h1 className="text-[17px]">{errorStatus === 404 ? "Diagram not found" : denied ? "Access changed" : "Could not load publishing drafts"}</h1><p className="max-w-[45ch] text-[color:var(--text-muted)] text-[13.5px] leading-[1.55]">{safeMessage(drafts.error, "Your planned destinations could not be loaded. Try again.")}</p>{!denied ? <button type="button" className="btn btn-primary" onClick={() => void drafts.refetch()}>Try again</button> : null}</section>
  </main>;

  if (revoked || (snapshotStatus === 401 || snapshotStatus === 403 || snapshotStatus === 404)) return <main id="main" className="mx-auto w-full max-w-[1200px] px-6 py-[36px] pb-[88px] publishing-page max-[680px]:py-[26px] max-[680px]:pb-[60px]"><section className="publishing-empty grid justify-items-center gap-2.5 py-12 px-5 text-center" role="alert"><h1 className="text-[17px]">{snapshotStatus === 404 ? "Capture unavailable" : "Access changed"}</h1><p className="max-w-[45ch] text-[color:var(--text-muted)] text-[13.5px] leading-[1.55]">{safeMessage(snapshots.error, "Your access to this diagram changed. Return to your diagrams and check with its owner.")}</p><div className="publishing-links flex flex-wrap items-center gap-[18px] mb-6"><AppLink className="btn btn-primary" href="/diagrams">Back to diagrams</AppLink><AppLink className="btn" href={`/view/${encodeURIComponent(id)}`}>View diagram</AppLink></div></section></main>;

  const draftItems = drafts.data.drafts;
  const captureError = snapshots.isError ? safeMessage(snapshots.error, "Could not load captures. Try again.") : null;
  return <main id="main" className="mx-auto w-full max-w-[1200px] px-6 py-[36px] pb-[88px] publishing-page max-[680px]:py-[26px] max-[680px]:pb-[60px]">
    <nav className="publishing-links flex flex-wrap items-center gap-[18px] mb-6" aria-label="Diagram navigation"><AppLink className="text-link text-[color:var(--text-muted)] text-[13.5px] no-underline hover:text-[color:var(--text)] hover:underline focus-visible:text-[color:var(--text)] focus-visible:underline underline-offset-[3px]" href="/diagrams">Back to diagrams</AppLink><AppLink className="text-link text-[color:var(--text-muted)] text-[13.5px] no-underline hover:text-[color:var(--text)] hover:underline focus-visible:text-[color:var(--text)] focus-visible:underline underline-offset-[3px]" href={`/view/${encodeURIComponent(id)}`}>View diagram</AppLink></nav>
    <header className="publishing-head flex items-end justify-between gap-5 mb-7 max-[680px]:items-start max-[680px]:flex-col max-[680px]:gap-1">
      <div><p className="eyebrow">Planned destinations</p><h1 className="my-1.25 mb-2 text-[clamp(28px,4vw,38px)] tracking-[-0.04em] break-words">{heading}</h1><p className="publishing-description max-w-[62ch] text-[color:var(--text-muted)] text-sm leading-[1.55]">These are plans for where this diagram could go. Nothing has been sent to these destinations.</p></div>
      {diagram?.name && diagram.title ? <p className="publishing-filename flex-none max-w-[38%] break-words text-end text-[color:var(--text-muted)] text-sm leading-[1.55] max-[680px]:max-w-full max-[680px]:text-start">{diagram.name}</p> : null}
    </header>

    {drafts.data.diagram.role === "viewer" || !canManage ? null : <section className="publishing-form-panel min-w-0 p-6 mb-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="new-draft-title">
      <h2 id="new-draft-title" className="text-[18px] tracking-[-0.02em]">Add a planned destination</h2>
      <form className="publishing-form grid gap-5 mt-5" onSubmit={submit}>
        <div className="publishing-fields grid grid-cols-2 gap-4 max-[680px]:grid-cols-1">
          <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]"><span>Destination</span><select className="select publishing-control w-full min-w-0 min-h-11 h-11" value={destination} disabled={saving} onChange={(event) => { if (!saving) setDestination(event.target.value as PublicationDestination); }}><option value="">Choose a destination</option>{destinations.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]"><span>Label</span><input className="input publishing-control w-full min-w-0 min-h-11 h-11" type="text" maxLength={100} required value={label} disabled={saving} onChange={(event) => { if (!saving) setLabel(event.target.value); }} placeholder="For example, Release notes" /><span className="field-hint text-[color:var(--text-faint)] text-xs font-normal">Up to 100 characters.</span></label>
        </div>
        <fieldset className="publishing-policy grid grid-cols-2 gap-2.5 m-0 p-0 border-0 min-w-0 max-[680px]:grid-cols-1">
          <legend className="mb-2.5 text-[13.5px] font-semibold col-span-full">Which version should this plan use?</legend>
          <label className="publishing-radio flex items-start gap-[11px] min-h-[72px] p-3.5 border border-[var(--border)] rounded-[var(--radius)] cursor-pointer has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--surface-2)]"><input type="radio" name="revision-policy" value="latest" checked={policy === "latest"} disabled={saving} onChange={() => { if (saving) return; setPolicy("latest"); setSnapshotId(""); }} className="flex-none w-[18px] h-[18px] mt-px accent-[var(--accent)]" /><span className="grid gap-1"><strong className="text-[13.5px]">Latest</strong><small className="text-[color:var(--text-muted)] text-[12.5px] leading-[1.45]">Use the current diagram when you revisit this plan.</small></span></label>
          <label className="publishing-radio flex items-start gap-[11px] min-h-[72px] p-3.5 border border-[var(--border)] rounded-[var(--radius)] cursor-pointer has-[:checked]:border-[var(--accent)] has-[:checked]:bg-[var(--surface-2)]"><input type="radio" name="revision-policy" value="pinned" checked={policy === "pinned"} disabled={saving} onChange={() => { if (!saving) setPolicy("pinned"); }} className="flex-none w-[18px] h-[18px] mt-px accent-[var(--accent)]" /><span className="grid gap-1"><strong className="text-[13.5px]">Frozen capture</strong><small className="text-[color:var(--text-muted)] text-[12.5px] leading-[1.45]">Keep this plan tied to a saved image and source.</small></span></label>
        </fieldset>
        {policy === "pinned" ? <div className="publishing-capture-panel grid gap-[14px] min-w-0 p-4 border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)]">
          <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]"><span>Capture</span><select className="select publishing-control w-full min-w-0 min-h-11 h-11" value={snapshotId} disabled={saving} onChange={(event) => { if (!saving) setSnapshotId(event.target.value); }} required><option value="">Choose a frozen capture</option>{availableSnapshots.map((item) => <option key={item.id} value={item.id}>{captureLabels.get(item.id)}</option>)}</select></label>
          {snapshots.isPending ? <p className="publishing-muted text-[color:var(--text-muted)] text-sm" role="status">Loading captures…</p> : null}
          {captureError ? <div className="publishing-inline-error flex items-center flex-wrap gap-3 text-[color:var(--danger,#b42318)] text-[13px]" role="alert"><span>{captureError}</span><button className="btn min-h-11" type="button" onClick={() => void snapshots.refetch()}>Try again</button></div> : null}
          <div className="publishing-capture-create flex items-end flex-wrap gap-3">
            <label className="field flex-1 basis-[180px] grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]"><span>New capture theme</span><select className="select publishing-control w-full min-w-0 min-h-11 h-11" value={theme} disabled={saving} onChange={(event) => { if (!saving) setTheme(event.target.value as "light" | "dark"); }}><option value="light">Light</option><option value="dark">Dark</option></select></label>
            <button className="btn min-h-11" type="button" disabled={saving || revoked} onClick={createCapture}>{capture.isPending ? "Creating capture…" : "Create private capture"}</button>
          </div>
          {capture.isError ? <p className="publishing-error p-3 px-3.5 border border-[color-mix(in_srgb,var(--danger,#b42318)_35%,var(--border))] rounded-[var(--radius)] text-[color:var(--danger,#b42318)] bg-[var(--surface)] text-[13.5px] leading-[1.5]" role="alert">{safeMessage(capture.error, "Could not create a private capture. Try again.")}</p> : null}
        </div> : null}
        {create.isError ? <p className="publishing-error p-3 px-3.5 border border-[color-mix(in_srgb,var(--danger,#b42318)_35%,var(--border))] rounded-[var(--radius)] text-[color:var(--danger,#b42318)] bg-[var(--surface)] text-[13.5px] leading-[1.5]" role="alert">{safeMessage(create.error, "Could not save this draft. Your details are still here; try again.")}</p> : null}
        <div className="publishing-submit flex justify-end"><button className="btn btn-primary min-h-11" type="submit" disabled={!valid || saving || revoked}>{create.isPending ? "Saving draft…" : "Save draft"}</button></div>
      </form>
    </section>}

    <section className="publishing-list min-w-0 p-0 overflow-hidden border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="draft-list-title"><div className="publishing-list-head py-5 px-[22px] pb-4 border-b border-[var(--border)]"><div><h2 id="draft-list-title" className="text-[18px] tracking-[-0.02em]">Planned destinations</h2><p className="mt-[5px] text-[color:var(--text-muted)] text-[13px]">{draftItems.length ? `${draftItems.length} saved plan${draftItems.length === 1 ? "" : "s"}` : "Private to this diagram and its team."}</p></div></div>
      {draftItems.length === 0 ? <div className="publishing-empty grid justify-items-center gap-2.5 py-12 px-5 text-center"><h3 className="text-[17px]">No planned destinations yet</h3><p className="max-w-[45ch] text-[color:var(--text-muted)] text-[13.5px] leading-[1.55]">{canManage ? "Add a plan above when you know where this diagram should go." : "Plans added by the diagram owner or editors will appear here."}</p></div> : <ul className="publication-list grid m-0 p-0 list-none">{draftItems.map((item) => <li className="publication-card flex items-center justify-between gap-5 min-w-0 py-[18px] px-[22px] border-b border-[var(--border)] last:border-b-0 max-[680px]:items-start max-[680px]:flex-col max-[680px]:gap-[14px] max-[680px]:py-4 max-[680px]:px-[17px]" key={item.id}>
        <div className="publication-copy min-w-0">
          <div className="publication-title-row flex items-center flex-wrap gap-[9px]"><h3 className="max-w-[min(62vw,520px)] break-words text-[15px] font-[620] max-[680px]:max-w-full">{item.label}</h3><span className={`pill text-[11px] ${item.status === "draft" ? "" : "pill-planned"}`}>{item.status === "unavailable" ? "Capture unavailable" : "Draft"}</span></div>
          <p className="publication-meta mt-1.75 text-[color:var(--text-muted)] text-[12.5px] flex items-center flex-wrap gap-[9px]"><span>{destinationLabel(item.destinationType)}</span><span aria-hidden="true">·</span><span>{item.revisionPolicy === "pinned" ? "Frozen capture" : "Latest"}</span></p>
        </div>
        <div className="publication-actions flex-none max-[680px]:w-full flex items-center flex-wrap gap-[9px]">
          {item.status === "draft" && (item.revisionPolicy === "latest" || Boolean(item.snapshotId)) ? <AppLink className="btn btn-ghost min-h-11 max-[680px]:flex-1" href={`/view/${encodeURIComponent(id)}${item.revisionPolicy === "pinned" && item.snapshotId ? `?snapshot=${encodeURIComponent(item.snapshotId)}` : ""}`}>View diagram</AppLink> : null}
          {canManage ? <button className="btn btn-ghost publication-delete text-[color:var(--text-muted)] min-h-11 max-[680px]:flex-1" type="button" disabled={remove.isPending} onClick={() => void onDelete(item)} aria-label={`Delete ${item.label}`}>{remove.isPending && remove.variables?.id === item.id ? "Deleting…" : "Delete"}</button> : null}
        </div>
      </li>)}</ul>}
      {remove.isError ? <p className="publishing-error p-3 px-3.5 border border-[color-mix(in_srgb,var(--danger,#b42318)_35%,var(--border))] rounded-[var(--radius)] text-[color:var(--danger,#b42318)] bg-[var(--surface)] text-[13.5px] leading-[1.5]" role="alert">{safeMessage(remove.error, "Could not delete this draft. Try again.")}</p> : null}
    </section>
    <ManagedDeliveriesPanel id={id} userId={userId} role={diagram?.role} />
  </main>;
}