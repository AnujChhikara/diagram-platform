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
