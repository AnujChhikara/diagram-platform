import type { Files } from "./api.ts";

export type Account = { id: string; email: string; name: string | null; avatarUrl: string | null };

export type CloudStatus = { available: boolean; user: Account | null; google: boolean };

export type RemoteDiagram = { id: string; name: string; kind: string; title: string | null; version: number; size: number; shared: boolean; updatedAt: number };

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

let status: Promise<CloudStatus> | undefined;

export function cloudStatus(): Promise<CloudStatus> {
  status ??= fetch("/api/me", { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) return { available: false, user: null, google: false };
      const body = (await response.json()) as { cloud?: boolean; user: Account | null; google: boolean };
      return { available: body.cloud === true, user: body.user, google: body.google };
    })
    .catch(() => ({ available: false, user: null, google: false }));
  return status;
}

export function signInUrl(): string {
  return `/auth/google?return=${encodeURIComponent(location.pathname + location.search)}`;
}

export async function signOut(): Promise<void> {
  await call("/auth/logout", { method: "POST" });
}

export type Role = "owner" | "editor" | "viewer";

export async function listRemote(space?: string): Promise<{ diagrams: RemoteDiagram[]; sources: Files; role: Role }> {
  return call(`/api/diagrams?sources=1${space ? `&space=${encodeURIComponent(space)}` : ""}`);
}

export async function shareRemote(id: string, on: boolean): Promise<{ url: string | null }> {
  return call(`/api/diagrams/${id}/share`, { method: "POST", body: JSON.stringify({ on }) });
}

export type Version = { version: number; size: number; createdAt: number };

export async function listVersions(id: string): Promise<Version[]> {
  return (await call<{ versions: Version[] }>(`/api/diagrams/${id}/versions`)).versions;
}

export async function readVersion(id: string, version: number): Promise<string> {
  return (await call<{ source: string }>(`/api/diagrams/${id}/versions/${version}`)).source;
}

export async function listSummaries(space?: string): Promise<{ diagrams: RemoteDiagram[]; role: Role }> {
  return call(`/api/diagrams${space ? `?space=${encodeURIComponent(space)}` : ""}`);
}

export type Team = { id: string; name: string; role: Role; members: number; space: string };
export type Member = { userId: string; name: string | null; email: string; avatarUrl: string | null; role: Role; joinedAt: number };
export type TeamInvite = { id: string; role: Role; createdAt: number; expiresAt: number };

export async function listTeams(): Promise<Team[]> {
  return (await call<{ teams: Team[] }>("/api/teams")).teams;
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

export async function listMembers(id: string): Promise<Member[]> {
  return (await call<{ members: Member[] }>(`/api/teams/${id}/members`)).members;
}

export async function setMemberRole(id: string, userId: string, role: Role): Promise<void> {
  await call(`/api/teams/${id}/members/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ role }) });
}

export async function removeMember(id: string, userId: string): Promise<void> {
  await call(`/api/teams/${id}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export async function listInvites(id: string): Promise<TeamInvite[]> {
  return (await call<{ invites: TeamInvite[] }>(`/api/teams/${id}/invites`)).invites;
}

export async function createInvite(id: string, role: Role): Promise<TeamInvite & { url: string }> {
  return call(`/api/teams/${id}/invites`, { method: "POST", body: JSON.stringify({ role }) });
}

export async function revokeInvite(id: string, inviteId: string): Promise<void> {
  await call(`/api/teams/${id}/invites/${inviteId}`, { method: "DELETE" });
}

export async function describeInvite(token: string): Promise<{ team: string; role: Role; expiresAt: number; member: boolean }> {
  return call(`/api/invites/${encodeURIComponent(token)}`);
}

export async function acceptInvite(token: string): Promise<Team> {
  return call(`/api/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
}

export async function deleteRemote(id: string): Promise<void> {
  await call(`/api/diagrams/${id}`, { method: "DELETE" });
}

export type SharedDiagram = { name: string; title: string | null; kind: string; updatedAt: number; source: string; owned: boolean; image: string; png: string };

export async function sharedDiagram(token: string): Promise<SharedDiagram> {
  return call(`/api/shared/${encodeURIComponent(token)}`);
}

export async function copyShared(token: string): Promise<{ name: string }> {
  return call(`/api/shared/${encodeURIComponent(token)}/copy`, { method: "POST" });
}

export type ApiToken = { id: string; name: string; prefix: string; createdAt: number; lastUsedAt: number | null };

export async function listTokens(): Promise<ApiToken[]> {
  return (await call<{ tokens: ApiToken[] }>("/api/tokens")).tokens;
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

export async function createRemote(name: string, source: string, space?: string): Promise<RemoteDiagram> {
  return call("/api/diagrams", { method: "POST", body: JSON.stringify({ name, source, ...(space ? { space } : {}) }) });
}

export function thumbUrl(diagram: RemoteDiagram): string {
  return `/api/diagrams/${diagram.id}/thumb?v=${diagram.version}-${diagram.updatedAt}`;
}

type Remote = { id: string; version: number; source: string; shared: boolean };

export class CloudSync {
  private remote = new Map<string, Remote>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private latest: Files = {};
  private checkpoints = new Set<string>();

  constructor(
    private readonly space: string | undefined,
    initial: { diagrams: RemoteDiagram[]; sources: Files },
    private readonly onState: (state: SyncState, detail?: string) => void,
    private readonly onConflict: () => void,
  ) {
    for (const diagram of initial.diagrams) {
      this.remote.set(diagram.name, { id: diagram.id, version: diagram.version, source: initial.sources[diagram.name] ?? "", shared: diagram.shared });
    }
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
    await this.flush();
    const known = this.remote.get(from);
    if (!known) throw new CloudError(404, "save the file before renaming it");
    const result = await call<RemoteDiagram & { updated: string[] }>(`/api/diagrams/${known.id}`, { method: "PATCH", body: JSON.stringify({ name: to }) });
    const fresh = await listRemote(this.space);
    this.remote.clear();
    for (const diagram of fresh.diagrams) {
      this.remote.set(diagram.name, { id: diagram.id, version: diagram.version, source: fresh.sources[diagram.name] ?? "", shared: diagram.shared });
    }
    this.latest = { ...fresh.sources };
    return { files: { ...fresh.sources }, updated: result.updated };
  }

  schedule(files: Files): void {
    this.latest = { ...files };
    clearTimeout(this.timer);
    this.onState("saving");
    this.timer = setTimeout(() => void this.flush(), SYNC_DELAY_MS);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) await this.running;
    this.running = this.push(this.latest).finally(() => (this.running = undefined));
    return this.running;
  }

  private async push(files: Files): Promise<void> {
    try {
      for (const [name, source] of Object.entries(files)) {
        const known = this.remote.get(name);
        if (!known) {
          const created = await createRemote(name, source, this.space);
          this.remote.set(name, { id: created.id, version: created.version, source, shared: false });
        } else if (known.source !== source) {
          const checkpoint = this.checkpoints.has(name);
          const saved = await call<RemoteDiagram>(`/api/diagrams/${known.id}`, { method: "PUT", body: JSON.stringify({ source, version: known.version, checkpoint }) });
          this.checkpoints.delete(name);
          this.remote.set(name, { ...known, version: saved.version, source });
        }
      }
      for (const [name, known] of [...this.remote]) {
        if (name in files) continue;
        await call(`/api/diagrams/${known.id}`, { method: "DELETE" });
        this.remote.delete(name);
      }
      this.onState("saved");
    } catch (error) {
      if (error instanceof CloudError && error.status === 409 && error.message.includes("changed somewhere else")) {
        this.onState("error", error.message);
        this.onConflict();
        return;
      }
      this.onState("error", error instanceof Error ? error.message : "could not save");
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush(), RETRY_DELAY_MS);
    }
  }
}
