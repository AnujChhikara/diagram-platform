import type { Files } from "./api.ts";
import { diagramKind, saveFailureReason, trackDiagramCreated, trackDiagramSaved, trackSaveFailure } from "./journey.ts";

export type Account = { id: string; email: string; name: string | null; avatarUrl: string | null };

export type CloudStatus = { available: boolean; user: Account | null; google: boolean };

export type RemoteDiagram = { id: string; name: string; kind: string; title: string | null; version: number; revision?: string; size: number; shared: boolean; updatedAt: number };

export type SyncState = "saved" | "saving" | "error";

const SYNC_DELAY_MS = 1200;
const RETRY_DELAY_MS = 8000;

export class CloudError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init.headers }, credentials: "same-origin" });
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new CloudError(response.status, body.error ?? `request failed (${response.status})`);
  return body as T;
}

export async function signOut(): Promise<void> {
  await call("/auth/logout", { method: "POST" });
}

export type Role = "owner" | "editor" | "viewer";

export async function listRemote(space?: string, signal?: AbortSignal): Promise<{ diagrams: RemoteDiagram[]; sources: Files; role: Role }> {
  return call(`/api/diagrams?sources=1${space ? `&space=${encodeURIComponent(space)}` : ""}`, { signal });
}

export async function shareRemote(id: string, on: boolean): Promise<{ url: string | null }> {
  return call(`/api/diagrams/${id}/share`, { method: "POST", body: JSON.stringify({ on }) });
}

export type Version = { version: number; size: number; createdAt: number };

export async function listVersions(id: string, signal?: AbortSignal): Promise<Version[]> {
  return (await call<{ versions: Version[] }>(`/api/diagrams/${id}/versions`, { signal })).versions;
}

export async function readVersion(id: string, version: number, signal?: AbortSignal): Promise<string> {
  return (await call<{ source: string }>(`/api/diagrams/${id}/versions/${version}`, { signal })).source;
}

export async function listSummaries(space?: string, signal?: AbortSignal): Promise<{ diagrams: RemoteDiagram[]; role: Role }> {
  return call(`/api/diagrams${space ? `?space=${encodeURIComponent(space)}` : ""}`, { signal });
}

export type Team = { id: string; name: string; role: Role; members: number; space: string };
export type Member = { userId: string; name: string | null; email: string; avatarUrl: string | null; role: Role; joinedAt: number };
export type TeamInvite = { id: string; role: Role; createdAt: number; expiresAt: number };

export async function listTeams(signal?: AbortSignal): Promise<Team[]> {
  return (await call<{ teams: Team[] }>("/api/teams", { signal })).teams;
}

export async function createTeam(name: string): Promise<Team> {
  return call("/api/teams", { method: "POST", body: JSON.stringify({ name }) });
}

export async function renameTeam(id: string, name: string): Promise<void> {
  await call(`/api/teams/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export async function deleteTeam(id: string): Promise<void> {
  await call(`/api/teams/${id}`, { method: "DELETE" });
}

export async function listMembers(id: string, signal?: AbortSignal): Promise<Member[]> {
  return (await call<{ members: Member[] }>(`/api/teams/${id}/members`, { signal })).members;
}

export async function setMemberRole(id: string, userId: string, role: Role): Promise<void> {
  await call(`/api/teams/${id}/members/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ role }) });
}

export async function removeMember(id: string, userId: string): Promise<void> {
  await call(`/api/teams/${id}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export async function listInvites(id: string, signal?: AbortSignal): Promise<TeamInvite[]> {
  return (await call<{ invites: TeamInvite[] }>(`/api/teams/${id}/invites`, { signal })).invites;
}

export async function createInvite(id: string, role: Role): Promise<TeamInvite & { url: string }> {
  return call(`/api/teams/${id}/invites`, { method: "POST", body: JSON.stringify({ role }) });
}

export async function revokeInvite(id: string, inviteId: string): Promise<void> {
  await call(`/api/teams/${id}/invites/${inviteId}`, { method: "DELETE" });
}

export async function describeInvite(token: string, signal?: AbortSignal): Promise<{ team: string; role: Role; expiresAt: number; member: boolean }> {
  return call(`/api/invites/${encodeURIComponent(token)}`, { signal });
}

export async function acceptInvite(token: string): Promise<Team> {
  return call(`/api/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
}

export async function deleteRemote(id: string): Promise<void> {
  await call(`/api/diagrams/${id}`, { method: "DELETE" });
}

export type SharedDiagram = { name: string; title: string | null; kind: string; updatedAt: number; source: string; snapshot?: string; theme?: "auto" | "light" | "dark"; owned: boolean; space?: string; currentName?: string; image: string; png: string };

export async function sharedDiagram(token: string, signal?: AbortSignal, snapshot?: string): Promise<SharedDiagram> {
  return call(`/api/shared/${encodeURIComponent(token)}${snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : ""}`, { signal });
}

export async function copyShared(token: string, snapshot?: string): Promise<{ name: string }> {
  return call(`/api/shared/${encodeURIComponent(token)}/copy${snapshot ? `?snapshot=${encodeURIComponent(snapshot)}` : ""}`, { method: "POST" });
}

export type ApiToken = { id: string; name: string; prefix: string; createdAt: number; lastUsedAt: number | null };

export async function listTokens(signal?: AbortSignal): Promise<ApiToken[]> {
  return (await call<{ tokens: ApiToken[] }>("/api/tokens", { signal })).tokens;
}

export async function createToken(name: string): Promise<ApiToken & { token: string }> {
  return call("/api/tokens", { method: "POST", body: JSON.stringify({ name }) });
}

export async function revokeToken(id: string): Promise<void> {
  await call(`/api/tokens/${id}`, { method: "DELETE" });
}

export async function renameRemote(id: string, name: string): Promise<RemoteDiagram & { updated: string[] }> {
  return call(`/api/diagrams/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export async function readRemote(id: string): Promise<RemoteDiagram & { source: string }> {
  return call(`/api/diagrams/${id}`);
}

export async function createRemote(name: string, source: string, space?: string, signal?: AbortSignal): Promise<RemoteDiagram> {
  return call("/api/diagrams", { method: "POST", signal, body: JSON.stringify({ name, source, ...(space ? { space } : {}) }) });
}

export function thumbUrl(diagram: RemoteDiagram): string {
  return `/api/diagrams/${diagram.id}/thumb?v=${diagram.version}-${diagram.updatedAt}`;
}

type Remote = { id: string; version: number; revision?: string; source: string; shared: boolean };

export class CloudSync {
  private remote = new Map<string, Remote>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private latest: Files = {};
  private checkpoints = new Set<string>();
  private disposed = false;
  private paused = false;
  private readonly controller = new AbortController();

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.controller.abort();
  }

  private assertActive(): void {
    if (this.disposed) throw new DOMException("Editor closed", "AbortError");
  }

  constructor(
    private readonly space: string | undefined,
    initial: { diagrams: RemoteDiagram[]; sources: Files },
    private readonly onState: (state: SyncState, detail?: string) => void,
    private readonly onConflict: () => void,
  ) {
    for (const diagram of initial.diagrams) {
      this.remote.set(diagram.name, { id: diagram.id, version: diagram.version, revision: diagram.revision, source: initial.sources[diagram.name] ?? "", shared: diagram.shared });
    }
  }

  isSaved(files: Files): boolean {
    return !this.disposed && Object.keys(files).length === this.remote.size &&
      Object.entries(files).every(([name, source]) => this.remote.get(name)?.source === source);
  }

  idOf(name: string): string | undefined {
    return this.remote.get(name)?.id;
  }

  isShared(name: string): boolean {
    return this.remote.get(name)?.shared ?? false;
  }

  checkpoint(name: string): void {
    this.checkpoints.add(name);
  }

  markShared(name: string, shared: boolean): void {
    const entry = this.remote.get(name);
    if (entry) entry.shared = shared;
  }

  async rename(from: string, to: string): Promise<{ files: Files; updated: string[] }> {
    this.assertActive();
    await this.flush();
    this.assertActive();
    if (!this.isSaved(this.latest)) throw new CloudError(409, "Your latest changes are not saved. Keep this draft and resolve the save error before renaming.");
    const known = this.remote.get(from);
    if (!known) throw new CloudError(404, "save the file before renaming it");
    const result = await call<RemoteDiagram & { updated: string[] }>(`/api/diagrams/${known.id}`, { method: "PATCH", signal: this.controller.signal, body: JSON.stringify({ name: to }) });
    this.assertActive();
    const fresh = await listRemote(this.space, this.controller.signal);
    this.assertActive();
    this.remote.clear();
    for (const diagram of fresh.diagrams) {
      this.remote.set(diagram.name, { id: diagram.id, version: diagram.version, revision: diagram.revision, source: fresh.sources[diagram.name] ?? "", shared: diagram.shared });
    }
    this.latest = { ...fresh.sources };
    return { files: { ...fresh.sources }, updated: result.updated };
  }

  schedule(files: Files): void {
    if (this.disposed) return;
    this.latest = { ...files };
    this.paused = false;
    clearTimeout(this.timer);
    this.onState("saving");
    this.timer = setTimeout(() => void this.flush(), SYNC_DELAY_MS);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.disposed || this.paused) return;
    if (this.running) {
      await this.running;
      return this.flush();
    }
    this.running = this.push(this.latest).finally(() => (this.running = undefined));
    return this.running;
  }

  private async push(files: Files): Promise<void> {
    let mayRetry = true;
    const writtenSources: string[] = [];
    try {
      for (const [name, source] of Object.entries(files)) {
        this.assertActive();
        const known = this.remote.get(name);
        if (!known) {
          // A lost POST response may already have created the file. Never replay it automatically.
          mayRetry = false;
          const created = await createRemote(name, source, this.space, this.controller.signal);
          this.assertActive();
          mayRetry = true;
          writtenSources.push(source);
          this.remote.set(name, { id: created.id, version: created.version, revision: created.revision, source, shared: false });
          // A diagram counts as created only when the server confirmed the create, once per new file,
          // and only for a known kind — an unknown header produces no event.
          const kind = diagramKind(source);
          if (kind !== null) trackDiagramCreated(kind);
        } else if (known.source !== source) {
          const checkpoint = this.checkpoints.has(name);
          const saved = await call<RemoteDiagram>(`/api/diagrams/${known.id}`, { method: "PUT", signal: this.controller.signal, body: JSON.stringify({ source, version: known.version, revision: known.revision, checkpoint }) });
          this.assertActive();
          this.checkpoints.delete(name);
          writtenSources.push(source);
          this.remote.set(name, { ...known, version: saved.version, revision: saved.revision, source });
        }
      }
      for (const [name, known] of [...this.remote]) {
        this.assertActive();
        if (name in files) continue;
        await call(`/api/diagrams/${known.id}`, { method: "DELETE", signal: this.controller.signal });
        this.assertActive();
        this.remote.delete(name);
      }
      const { compile, layout } = await import("@dg/core/portable");
      for (const [name, known] of [...this.remote]) {
        this.assertActive();
        const compiled = compile(files, name);
        if (!compiled?.ok) continue;
        if (!(compiled.doc?.nodes?.length > 40)) continue;
        if (typeof known.revision !== "string") {
          throw new CloudError(409, "Reload before rendering this diagram");
        }
        const scene = await layout(compiled);
        this.assertActive();
        await call(`/api/diagrams/${known.id}/client-scene`, { method: "POST", signal: this.controller.signal, body: JSON.stringify({ revision: known.revision, scene }) });
        this.assertActive();
      }
      if (!this.disposed) {
        for (const kind of new Set(writtenSources.map((source) => diagramKind(source)).filter((kind): kind is string => kind !== null))) {
          trackDiagramSaved(kind);
        }
        this.onState("saved");
      }
    } catch (error) {
      if (this.disposed) return;
      trackSaveFailure(saveFailureReason(error));
      if (error instanceof CloudError && error.status === 409 && error.message.includes("changed somewhere else")) {
        this.onState("error", error.message);
        this.onConflict();
        return;
      }
      this.onState("error", error instanceof Error ? error.message : "could not save");
      clearTimeout(this.timer);
      if (!mayRetry || (error instanceof CloudError && error.status >= 400 && error.status < 500)) {
        this.paused = true;
        return;
      }
      this.timer = setTimeout(() => void this.flush(), RETRY_DELAY_MS);
    }
  }
}

export type FrozenCapture = { id: string; diagramId: string; revision: string; viewer: string; svg: string; public: boolean; shareViewer?: string };
export async function captureRemote(id: string, theme: "light" | "dark", publish = false): Promise<FrozenCapture> {
  return call(`/api/diagrams/${id}/snapshots`, { method: "POST", body: JSON.stringify({ theme, public: publish }) });
}
