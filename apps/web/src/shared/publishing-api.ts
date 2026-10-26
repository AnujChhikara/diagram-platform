import { CloudError, type Role } from "./cloud.ts";

export type PublicationDestination = "website" | "github" | "google-docs" | "confluence" | "notion";
export type RevisionPolicy = "latest" | "pinned";
export type PublicationDraft = {
  id: string;
  diagramId: string;
  space: string;
  destinationType: PublicationDestination;
  label: string;
  revisionPolicy: RevisionPolicy;
  snapshotId: string | null;
  status: "draft" | "unavailable";
  published: false;
  actor: string;
  createdAt: number;
  updatedAt: number;
};
export type PublicationDiagram = { id: string; name: string; title: string | null; role: Role };
export type PublicationList = { drafts: PublicationDraft[]; diagram: PublicationDiagram };
export type DiagramSnapshot = { id: string; revision: string; theme: "light" | "dark" | "auto"; createdAt: number };
export type PublicationInput = {
  destinationType: PublicationDestination;
  label: string;
  revisionPolicy: RevisionPolicy;
  snapshotId?: string;
  idempotencyKey: string;
};

export type ManagedDeliveryAudience = "private" | "public";
export type ManagedDeliveryLifecycle = "active" | "revoked" | "expired";
export type ManagedDeliveryState = "current" | "stale" | "unknown" | "permission-denied";
export type ManagedDelivery = {
  id: string;
  diagramId: string;
  space: string;
  label: string;
  destinationType: "website";
  revisionPolicy: "pinned";
  snapshotId: string | null;
  audience: ManagedDeliveryAudience;
  lifecycle: ManagedDeliveryLifecycle;
  deliveryState: ManagedDeliveryState;
  generation: number;
  revision: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  refreshedAt: number;
  expiresAt: number | null;
};
export type ManagedDeliveryList = {
  items: ManagedDelivery[];
  deliveries: ManagedDelivery[];
  diagram: PublicationDiagram;
  nextCursor?: string;
};
export type ManagedDeliveryUrls = {
  viewerUrl: string;
  imageUrl: string;
  expiresAt: number;
  generation: number;
  urls?: { viewerUrl: string; imageUrl: string; expiresAt: number; generation: number };
};
export type ManagedDeliveryInput = {
  snapshotId: string;
  label: string;
  audience?: ManagedDeliveryAudience;
  acknowledgePublic?: boolean;
  expectedRevision: string;
  expiresInDays?: number;
  idempotencyKey?: string;
};
export type ManagedDeliveryRefreshInput = {
  snapshotId: string;
  label?: string;
  expectedRevision: string;
  expectedGeneration: number;
  expiresInDays?: number;
  idempotencyKey?: string;
};
export type ManagedDeliveryReissueInput = {
  expectedGeneration: number;
  expiresInDays?: number;
  idempotencyKey?: string;
};
export type ManagedDeliveryRevokeInput = {
  expectedGeneration: number;
  idempotencyKey?: string;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
    credentials: "same-origin",
  });
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new CloudError(response.status, body.error ?? `request failed (${response.status})`);
  return body as T;
}

export function listPublicationDrafts(id: string, signal?: AbortSignal): Promise<PublicationList> {
  return call(`/api/v1/diagrams/${encodeURIComponent(id)}/publications`, { signal });
}

export function createPublicationDraft(id: string, input: PublicationInput): Promise<{ draft: PublicationDraft }> {
  return call(`/api/v1/diagrams/${encodeURIComponent(id)}/publications`, { method: "POST", body: JSON.stringify(input) });
}

export function deletePublicationDraft(publicationId: string): Promise<void> {
  return call(`/api/v1/publications/${encodeURIComponent(publicationId)}`, { method: "DELETE" });
}

export async function listDiagramSnapshots(id: string, signal?: AbortSignal): Promise<{ snapshots: DiagramSnapshot[] }> {
  return call(`/api/diagrams/${encodeURIComponent(id)}/snapshots`, { signal });
}

export type PrivateSnapshotResult = { id: string; viewer: string; svg: string };
export function createPrivateSnapshot(id: string, theme: "light" | "dark"): Promise<PrivateSnapshotResult> {
  return call(`/api/diagrams/${encodeURIComponent(id)}/snapshots`, {
    method: "POST",
    body: JSON.stringify({ theme, public: false }),
  });
}

function normalizeDelivery(value: unknown): ManagedDelivery {
  const item = value as Record<string, unknown>;
  return {
    id: String(item.id),
    diagramId: String(item.diagramId ?? item.diagram_id ?? ""),
    space: String(item.space ?? ""),
    label: String(item.label ?? ""),
    destinationType: "website",
    revisionPolicy: "pinned",
    snapshotId: (item.snapshotId ?? item.snapshot_id ?? null) as string | null,
    audience: (item.audience === "public" ? "public" : "private"),
    lifecycle: (["active", "revoked", "expired"].includes(String(item.lifecycle)) ? String(item.lifecycle) : "active") as ManagedDelivery["lifecycle"],
    deliveryState: (["current", "stale", "unknown", "permission-denied"].includes(String(item.deliveryState ?? item.delivery_state)) ? String(item.deliveryState ?? item.delivery_state) : "unknown") as ManagedDelivery["deliveryState"],
    generation: Number(item.generation ?? 1),
    revision: String(item.revision ?? ""),
    createdBy: String(item.createdBy ?? item.created_by ?? ""),
    createdAt: Number(item.createdAt ?? item.created_at ?? Date.now()),
    updatedAt: Number(item.updatedAt ?? item.updated_at ?? Date.now()),
    refreshedAt: Number(item.refreshedAt ?? item.refreshed_at ?? Date.now()),
    expiresAt: (item.expiresAt ?? item.expires_at ?? null) as number | null,
  };
}

export async function listManagedDeliveries(
  id: string,
  optionsOrSignal?: { cursor?: string | null; limit?: number; signal?: AbortSignal } | AbortSignal,
  signal?: AbortSignal,
): Promise<ManagedDeliveryList> {
  const options = optionsOrSignal instanceof AbortSignal ? {} : (optionsOrSignal ?? {});
  const requestSignal = optionsOrSignal instanceof AbortSignal ? optionsOrSignal : (options.signal ?? signal);
  const params = new URLSearchParams();
  if (options.cursor) params.set("cursor", String(options.cursor));
  if (typeof options.limit === "number") params.set("limit", String(options.limit));
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const result = await call<Record<string, unknown>>(`/api/v1/diagrams/${encodeURIComponent(id)}/deliveries${suffix}`, { signal: requestSignal });
  const rawItems = Array.isArray(result.items) ? result.items : Array.isArray(result.deliveries) ? result.deliveries : [];
  const items = rawItems.map(normalizeDelivery);
  const diagram = (result.diagram ?? { id, name: "", title: null, role: "viewer" }) as PublicationDiagram;
  return { items, deliveries: items, diagram, nextCursor: typeof result.nextCursor === "string" ? result.nextCursor : undefined };
}

export async function getManagedDelivery(id: string, signal?: AbortSignal): Promise<ManagedDelivery> {
  const result = await call<{ delivery?: unknown }>(`/api/v1/deliveries/${encodeURIComponent(id)}`, { signal });
  return normalizeDelivery(result.delivery ?? result);
}

export async function getManagedDeliveryUrls(id: string, signal?: AbortSignal): Promise<ManagedDeliveryUrls> {
  const result = await call<Record<string, unknown>>(`/api/v1/deliveries/${encodeURIComponent(id)}/urls`, { signal });
  const urls = (result.urls ?? result) as Record<string, unknown>;
  return {
    viewerUrl: String(urls.viewerUrl ?? urls.viewer_url ?? ""),
    imageUrl: String(urls.imageUrl ?? urls.image_url ?? ""),
    expiresAt: Number(urls.expiresAt ?? urls.expires_at ?? 0),
    generation: Number(urls.generation ?? 0),
    urls: {
      viewerUrl: String(urls.viewerUrl ?? urls.viewer_url ?? ""),
      imageUrl: String(urls.imageUrl ?? urls.image_url ?? ""),
      expiresAt: Number(urls.expiresAt ?? urls.expires_at ?? 0),
      generation: Number(urls.generation ?? 0),
    },
  };
}

export async function createManagedDelivery(id: string, input: ManagedDeliveryInput, signal?: AbortSignal): Promise<ManagedDelivery> {
  const result = await call<{ delivery?: unknown }>(`/api/v1/diagrams/${encodeURIComponent(id)}/deliveries`, {
    method: "POST",
    body: JSON.stringify(input),
    signal,
  });
  return normalizeDelivery(result.delivery ?? result);
}

export async function refreshManagedDelivery(id: string, input: ManagedDeliveryRefreshInput, signal?: AbortSignal): Promise<ManagedDelivery> {
  const result = await call<{ delivery?: unknown }>(`/api/v1/deliveries/${encodeURIComponent(id)}/refresh`, {
    method: "POST",
    body: JSON.stringify(input),
    signal,
  });
  return normalizeDelivery(result.delivery ?? result);
}

export async function reissueManagedDelivery(id: string, input: ManagedDeliveryReissueInput, signal?: AbortSignal): Promise<ManagedDelivery> {
  const result = await call<{ delivery?: unknown }>(`/api/v1/deliveries/${encodeURIComponent(id)}/reissue`, {
    method: "POST",
    body: JSON.stringify(input),
    signal,
  });
  return normalizeDelivery(result.delivery ?? result);
}

export async function revokeManagedDelivery(id: string, input: ManagedDeliveryRevokeInput, signal?: AbortSignal): Promise<ManagedDelivery> {
  const result = await call<{ delivery?: unknown }>(`/api/v1/deliveries/${encodeURIComponent(id)}/revoke`, {
    method: "POST",
    body: JSON.stringify(input),
    signal,
  });
  return normalizeDelivery(result.delivery ?? result);
}

// Compatibility aliases for alternate naming used by callers/tests.
export const listDeliveries = listManagedDeliveries;
export const getDelivery = getManagedDelivery;
export const createDelivery = createManagedDelivery;
export const refreshDelivery = refreshManagedDelivery;
export const reissueDelivery = reissueManagedDelivery;
export const revokeDelivery = revokeManagedDelivery;
export const getDeliveryUrls = getManagedDeliveryUrls;