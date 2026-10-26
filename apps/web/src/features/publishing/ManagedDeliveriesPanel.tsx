import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { scope } from "../../app/keys.ts";
import { Input } from "../../components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select.tsx";
import { Button } from "../../components/ui/button.tsx";
import { confirmDialog } from "../../shared/confirm.ts";
import { CloudError, readRemote, captureRemote } from "../../shared/cloud.ts";
import * as publishing from "../../shared/publishing-api.ts";
import { toast, copyText } from "../../shared/ui.ts";
import type { ManagedDelivery, ManagedDeliveryUrls } from "../../shared/publishing-api.ts";

type Props = {
  id?: string;
  diagramId?: string;
  userId?: string;
  viewerId?: string;
  accountId?: string;
  role?: "owner" | "editor" | "viewer";
};

function statusOf(error: unknown): number | undefined {
  return error instanceof CloudError ? error.status : typeof error === "object" && error !== null && "status" in error ? Number((error as { status: unknown }).status) : undefined;
}

function safeMessage(error: unknown, fallback: string): string {
  const status = statusOf(error);
  if (status === 401) return "Your sign-in may have expired. Sign in again, then reopen this diagram.";
  if (status === 403) return "Your access to this diagram has changed. Return to your diagrams and check with its owner.";
  if (status === 404) return "This diagram or link is no longer available. Return to your diagrams and open it again.";
  if (error instanceof CloudError && [400, 409, 413, 429].includes(error.status) && error.message) return error.message;
  return fallback;
}

function formatDate(value: number | null): string {
  if (!value) return "No expiry";
  try { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
  catch { return new Date(value).toLocaleString(); }
}

export function ManagedDeliveriesPanel({ id, diagramId, userId, viewerId, accountId, role }: Props) {
  const resolvedId = id ?? diagramId ?? "";
  const resolvedUser = userId ?? viewerId ?? accountId ?? "anonymous";
  const queryClient = useQueryClient();
  const queryKey = [scope.private, resolvedUser, "deliveries", resolvedId] as const;

  const [label, setLabel] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [expiresInDays, setExpiresInDays] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [transientUrls, setTransientUrls] = useState<Record<string, ManagedDeliveryUrls>>({});
  const [revoked, setRevoked] = useState(false);

  useEffect(() => {
    setTransientUrls({});
    setRevoked(false);
    setPendingAction(null);
  }, [resolvedId, resolvedUser]);

  const createSubmission = useRef<{ signature: string; key: string } | null>(null);
  const actionKeys = useRef(new Map<string, { signature: string; key: string }>());

  const stableKey = (scopeName: string, signature: string): string => {
    const current = actionKeys.current.get(scopeName);
    if (!current || current.signature !== signature) {
      const key = globalThis.crypto.randomUUID();
      actionKeys.current.set(scopeName, { signature, key });
      return key;
    }
    return current.key;
  };
  const clearKey = (scopeName: string): void => { actionKeys.current.delete(scopeName); };

  const query = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam, signal }) => {
      const result = await publishing.listManagedDeliveries(resolvedId, { cursor: pageParam, limit: 5 }, signal);
      const items = result.items ?? result.deliveries ?? [];
      return { items, deliveries: items, diagram: result.diagram ?? { id: resolvedId, name: "", title: null, role: (role ?? "viewer") as "owner" | "editor" | "viewer" }, nextCursor: result.nextCursor };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: Boolean(resolvedId) && !revoked,
    retry: false,
  });

  const deliveries = query.data?.pages.flatMap((page) => page.items ?? []) ?? [];
  const diagram = query.data?.pages?.[0]?.diagram;
  const resolvedRole = role ?? diagram?.role ?? "viewer";
  const canManage = !revoked && (resolvedRole === "owner" || resolvedRole === "editor");

  const notePermissionLoss = (error: unknown): void => {
    if (statusOf(error) === 401 || statusOf(error) === 403 || statusOf(error) === 404) {
      setRevoked(true);
      setTransientUrls({});
      void queryClient.cancelQueries({ queryKey });
      void queryClient.removeQueries({ queryKey });
    }
  };

  useEffect(() => {
    if (query.isError) notePermissionLoss(query.error);
  }, [query.isError, query.error]);

  const invalidate = (): void => { void queryClient.invalidateQueries({ queryKey }); };

  const createMutation = useMutation({
    mutationFn: async (input: { label: string; theme: "light" | "dark"; expiresInDays?: number; idempotencyKey: string }) => {
      const remote = await readRemote(resolvedId);
      if (!remote?.shared) throw new CloudError(409, "Enable sharing before creating a public managed delivery.");
      const capture = await captureRemote(resolvedId, input.theme, true);
      const expectedRevision = remote.revision ?? capture.revision;
      if (!expectedRevision) throw new CloudError(409, "A fresh server-captured manifest is required.");
      return await publishing.createManagedDelivery(resolvedId, {
        snapshotId: capture.id,
        label: input.label,
        audience: "public",
        acknowledgePublic: true,
        expectedRevision,
        expiresInDays: input.expiresInDays,
        idempotencyKey: input.idempotencyKey,
      });
    },
    onSuccess: () => {
      createSubmission.current = null;
      setLabel(""); setAcknowledged(false); setExpiresInDays("");
      toast("Managed website link created", "success");
      invalidate();
    },
    onError: (error) => {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not create a managed website link. Try again."), "error");
    },
  });

  const validCreate = label.trim().length > 0 && label.trim().length <= 100 && acknowledged && canManage && !createMutation.isPending && !revoked;

  const submitCreate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!validCreate) return;
    const payload = { label: label.trim(), theme, expiresInDays: expiresInDays === "" ? undefined : Number(expiresInDays), acknowledged };
    const signature = JSON.stringify(payload);
    if (!createSubmission.current || createSubmission.current.signature !== signature) createSubmission.current = { signature, key: globalThis.crypto.randomUUID() };
    createMutation.mutate({ ...payload, idempotencyKey: createSubmission.current.key });
  };

  const handleRefresh = async (delivery: ManagedDelivery): Promise<void> => {
    if (!canManage || pendingAction || delivery.lifecycle !== "active") return;
    const scopeName = `refresh:${delivery.id}`;
    const signature = JSON.stringify({ id: delivery.id, generation: delivery.generation });
    const key = stableKey(scopeName, signature);
    setPendingAction(scopeName);
    try {
      const remote = await readRemote(resolvedId);
      const capture = await captureRemote(resolvedId, theme, delivery.audience === "public");
      const expectedRevision = remote.revision ?? capture.revision;
      if (!expectedRevision) throw new CloudError(409, "A fresh server-captured manifest is required.");
      await publishing.refreshManagedDelivery(delivery.id, {
        snapshotId: capture.id,
        label: delivery.label,
        expectedRevision,
        expectedGeneration: delivery.generation,
        idempotencyKey: key,
      });
      clearKey(scopeName);
      setTransientUrls((current) => {
        const next = { ...current };
        delete next[delivery.id];
        return next;
      });
      toast("Managed website link refreshed", "success");
      invalidate();
    } catch (error) {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not refresh this link. Try again."), "error");
    } finally {
      setPendingAction(null);
    }
  };

  const handleReissue = async (delivery: ManagedDelivery): Promise<void> => {
    if (!canManage || pendingAction || delivery.audience !== "public" || delivery.lifecycle !== "active") return;
    const sure = await confirmDialog({
      title: `Reissue “${delivery.label}”?`,
      message: "A new public link will be issued and the old link will stop working.",
      action: "Reissue",
      danger: false,
    });
    if (!sure) return;
    const scopeName = `reissue:${delivery.id}`;
    const signature = JSON.stringify({ id: delivery.id, generation: delivery.generation });
    const key = stableKey(scopeName, signature);
    setPendingAction(scopeName);
    try {
      await publishing.reissueManagedDelivery(delivery.id, {
        expectedGeneration: delivery.generation,
        idempotencyKey: key,
      });
      clearKey(scopeName);
      setTransientUrls((current) => {
        const next = { ...current };
        delete next[delivery.id];
        return next;
      });
      toast("New public link issued; old links no longer work", "success");
      invalidate();
    } catch (error) {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not reissue this link. Try again."), "error");
    } finally {
      setPendingAction(null);
    }
  };

  const handleRevoke = async (delivery: ManagedDelivery): Promise<void> => {
    if (!canManage || pendingAction || delivery.lifecycle !== "active") return;
    const sure = await confirmDialog({
      title: `Revoke “${delivery.label}”?`,
      message: "This link will stop working. This cannot be undone.",
      action: "Revoke",
      danger: true,
    });
    if (!sure) return;
    const scopeName = `revoke:${delivery.id}`;
    const signature = JSON.stringify({ id: delivery.id, generation: delivery.generation });
    const key = stableKey(scopeName, signature);
    setPendingAction(scopeName);
    try {
      await publishing.revokeManagedDelivery(delivery.id, {
        expectedGeneration: delivery.generation,
        idempotencyKey: key,
      });
      clearKey(scopeName);
      setTransientUrls((current) => {
        const next = { ...current };
        delete next[delivery.id];
        return next;
      });
      toast("Managed website link revoked", "success");
      invalidate();
    } catch (error) {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not revoke this link. Try again."), "error");
    } finally {
      setPendingAction(null);
    }
  };

  const handleCopy = async (delivery: ManagedDelivery): Promise<void> => {
    if (!canManage || delivery.audience !== "public" || delivery.lifecycle !== "active") return;
    try {
      const result = await publishing.getManagedDeliveryUrls(delivery.id);
      setTransientUrls((current) => ({ ...current, [delivery.id]: result }));
      const ok = await copyText(result.viewerUrl);
      toast(ok ? "Public link copied" : "Could not copy the public link", ok ? "success" : "error");
    } catch (error) {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not load this public link. Try again."), "error");
    }
  };

  const handleOpen = async (delivery: ManagedDelivery): Promise<void> => {
    if (!canManage || delivery.audience !== "public" || delivery.lifecycle !== "active") return;
    try {
      const result = await publishing.getManagedDeliveryUrls(delivery.id);
      setTransientUrls((current) => ({ ...current, [delivery.id]: result }));
      window.open(result.viewerUrl, "_blank", "noopener,noreferrer");
    } catch (error) {
      notePermissionLoss(error);
      toast(safeMessage(error, "Could not open this public link. Try again."), "error");
    }
  };

  return (
    <section className="managed-links-panel min-w-0 p-6 mb-6 border border-[var(--border)] rounded-[var(--radius-lg)] bg-[var(--surface)]" aria-labelledby="managed-links-title">
      <div className="flex items-end justify-between gap-4 mb-5">
        <div>
          <p className="eyebrow">Managed website links</p>
          <h2 id="managed-links-title" className="text-[18px] tracking-[-0.02em]">Managed website links</h2>
          <p className="mt-1 text-[color:var(--text-muted)] text-[13px]">Pinned public links with their own lifecycle. Drafts above remain separate plans.</p>
        </div>
      </div>

      {query.isPending ? <p className="text-[color:var(--text-muted)] text-sm" role="status">Loading managed website links…</p> : null}
      {query.isError ? (
        <div className="mb-4 flex items-center flex-wrap gap-3 text-[color:var(--danger,#b42318)] text-[13px]" role="alert">
          <span>{safeMessage(query.error, "Could not load managed website links. Try again.")}</span>
          <button className="btn min-h-11" type="button" onClick={() => void query.refetch()}>Try again</button>
        </div>
      ) : null}

      {revoked ? (
        <div className="mb-4 p-3 px-3.5 border border-[color-mix(in_srgb,var(--danger,#b42318)_35%,var(--border))] rounded-[var(--radius)] text-[color:var(--danger,#b42318)] bg-[var(--surface)] text-[13.5px]" role="alert">
          Your access to this diagram has changed. Managed website links are read-only until access is restored.
        </div>
      ) : null}

      {canManage ? (
        <form className="managed-links-form grid gap-4 mb-6" onSubmit={submitCreate}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]">
              <span>Link label</span>
              <Input value={label} disabled={createMutation.isPending || revoked} onChange={(event) => { if (!createMutation.isPending) setLabel(event.target.value); }} placeholder="For example, Public docs" maxLength={100} />
            </label>
            <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]">
              <span>Capture theme</span>
              <Select value={theme} onValueChange={(value) => { if (!createMutation.isPending) setTheme(value as "light" | "dark"); }} disabled={createMutation.isPending || revoked}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="field grid gap-[7px] text-[color:var(--text)] text-[13.5px] font-[560]">
              <span>Expires in days</span>
              <Select value={expiresInDays || "7"} onValueChange={(value) => { if (!createMutation.isPending) setExpiresInDays(value === "none" ? "" : value); }} disabled={createMutation.isPending || revoked}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 day</SelectItem>
                  <SelectItem value="7">7 days</SelectItem>
                  <SelectItem value="14">14 days</SelectItem>
                  <SelectItem value="30">30 days</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>
          <label className="flex items-start gap-2 text-[13.5px] text-[color:var(--text)]">
            <input type="checkbox" checked={acknowledged} disabled={createMutation.isPending || revoked} onChange={(event) => { if (!createMutation.isPending) setAcknowledged(event.target.checked); }} className="mt-1" />
            <span>I understand this creates a public link that anyone with the URL can open.</span>
          </label>
          {createMutation.isError ? (
            <p className="text-[color:var(--danger,#b42318)] text-[13px]" role="alert">{safeMessage(createMutation.error, "Could not create this managed website link. Try again.")}</p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={!validCreate} className="min-h-11">
              {createMutation.isPending ? "Creating link…" : "Create public link"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mb-4 text-[color:var(--text-muted)] text-[13px]">You have read-only access to managed website links.</p>
      )}

      {deliveries.length === 0 && !query.isPending ? (
        <p className="text-[color:var(--text-muted)] text-[13.5px]">No managed website links yet.</p>
      ) : (
        <ul className="grid gap-3 m-0 p-0 list-none">
          {deliveries.map((delivery) => {
            const isPending = pendingAction?.endsWith(delivery.id) ?? false;
            const urls = transientUrls[delivery.id];
            return (
              <li key={delivery.id} className="border border-[var(--border)] rounded-[var(--radius)] p-4 grid gap-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-[620] break-words">{delivery.label}</h3>
                    <p className="text-[color:var(--text-muted)] text-[12.5px] flex items-center flex-wrap gap-2 mt-1">
                      <span>{delivery.audience === "public" ? "Public" : "Private"}</span>
                      <span aria-hidden="true">·</span>
                      <span>{delivery.lifecycle}</span>
                      <span aria-hidden="true">·</span>
                      <span>{delivery.deliveryState}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(delivery.expiresAt)}</span>
                      {delivery.snapshotId ? <><span aria-hidden="true">·</span><span>Capture {delivery.snapshotId}</span></> : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {delivery.audience === "private" && delivery.lifecycle === "active" ? (
                      <a className="btn btn-outline btn-sm" href={`/deliveries/${encodeURIComponent(delivery.id)}/view`} target="_blank" rel="noopener noreferrer">Open private viewer</a>
                    ) : null}
                    {canManage && delivery.audience === "public" && delivery.lifecycle === "active" ? (
                      <>
                        <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => void handleCopy(delivery)}>Copy link</Button>
                        <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => void handleOpen(delivery)}>Open</Button>
                      </>
                    ) : null}
                    {canManage && delivery.lifecycle === "active" ? (
                      <>
                        <Button type="button" variant="outline" size="sm" disabled={isPending || createMutation.isPending} onClick={() => void handleRefresh(delivery)}>{isPending && pendingAction?.startsWith("refresh") ? "Refreshing…" : "Refresh"}</Button>
                        {delivery.audience === "public" ? (
                          <Button type="button" variant="outline" size="sm" disabled={isPending || createMutation.isPending} onClick={() => void handleReissue(delivery)}>{isPending && pendingAction?.startsWith("reissue") ? "Reissuing…" : "Reissue"}</Button>
                        ) : null}
                        <Button type="button" variant="ghost" size="sm" disabled={isPending || createMutation.isPending} onClick={() => void handleRevoke(delivery)}>{isPending && pendingAction?.startsWith("revoke") ? "Revoking…" : "Revoke"}</Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {urls ? (
                  <div className="text-[12px] text-[color:var(--text-muted)] break-all">
                    <span className="font-medium text-[color:var(--text)]">Transient link:</span> {urls.viewerUrl}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {query.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button type="button" variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export default ManagedDeliveriesPanel;