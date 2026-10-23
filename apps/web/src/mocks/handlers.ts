/* MSW handlers that stand in for the cloud API (apps/cloud) without the
   Cloudflare backend. Render, format, import and export endpoints are NOT
   mocked: unhandled requests bypass MSW in browser.ts and reach the local
   render server (apps/server on :5180) through the Vite proxy. */
import { bypass, http, HttpResponse, type DefaultBodyType, type RequestHandler } from "msw";
import type { Account, Role } from "../shared/cloud.ts";
import type { MockDiagram } from "./store.ts";
import {
  COALESCE_MS,
  MOCK_USER,
  NEW_DIAGRAM_LIMIT,
  PERSONAL_SPACE,
  SAVED_EDIT_LIMIT,
  diagramHeader,
  loadStore,
  saveStore,
  teamSpace,
  usageDay,
} from "./store.ts";

const RENDER_SERVER = "http://127.0.0.1:5180";
const NAME_PATTERN = /^(?:[A-Za-z0-9][\w.-]{0,40}\/){0,4}[A-Za-z0-9][\w.-]{0,78}\.dg$/;
const TEAM_NAME_PATTERN = /^[\w][\w -]{0,60}$/;
type FetchInit = RequestInit;

const json = (body: DefaultBodyType, status = 200) => HttpResponse.json(body, { status });
const UNAUTHENTICATED = () => HttpResponse.json({ error: "sign in to do this" }, { status: 401 });
const notFound = (message = "diagram not found") => HttpResponse.json({ error: message }, { status: 404 });

function readBody(request: Request): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(String(request.body ?? "{}"));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A share/invite token: lowercase base-36, matching ^[\w-]{16,40}. */
const token = (length = 20): string =>
  Array.from({ length }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

/** Asks the local render server without MSW intercepting that call. */
async function renderViaServer(path: string, body: unknown): Promise<Response | undefined> {
  try {
    return await fetch(bypass(`${RENDER_SERVER}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }));
  } catch {
    return undefined;
  }
}

const byteSize = (text: string): number => new TextEncoder().encode(text).length;

/** Minimal neutral PNG, used when the render server is down. */
const PLACEHOLDER_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAABgAAAAWCAYAAAAfMb/0AAAAEklEQVR4nGP8z8AExDAwMDAAAAAJAgEIlG0TAAAAAElFTkSuQmCC"),
  (char) => char.charCodeAt(0),
);

/* ---------------------------------------------------------------------- */
/* Store access                                                            */
/* ---------------------------------------------------------------------- */

const store = () => loadStore();

interface Access {
  row: MockDiagram;
  role: Role;
}

function requireUser(): Account | Response {
  return store().signedIn ? MOCK_USER : UNAUTHENTICATED();
}

function roleIn(space: string): Role | undefined {
  if (space === PERSONAL_SPACE) return "owner";
  return store().teams.find((team) => teamSpace(team.id) === space)?.members.find((member) => member.userId === MOCK_USER.id)?.role;
}

function requireAccess(id: unknown, need: "read" | "write"): Access | Response {
  const row = store().diagrams.find((diagram) => diagram.id === id);
  const role = row ? roleIn(row.space) : undefined;
  if (!row || !role) return notFound();
  if (need === "write" && role === "viewer") return HttpResponse.json({ error: "you have read-only access here" }, { status: 403 });
  return { row, role };
}

function requireTeam(id: unknown, need: "member" | "manager"): { team: (ReturnType<typeof store>)["teams"][number]; role: Role } | Response {
  const team = store().teams.find((candidate) => candidate.id === id);
  const role = team?.members.find((member) => member.userId === MOCK_USER.id)?.role;
  if (!team || !role) return notFound("team not found");
  if (need === "manager" && role === "viewer") return HttpResponse.json({ error: "you have read-only access here" }, { status: 403 });
  return { team, role };
}

const summary = (row: MockDiagram) => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  title: row.title,
  version: row.version,
  revision: row.revision,
  size: row.size,
  shared: row.shared,
  updatedAt: row.updatedAt,
  space: row.space,
});

function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const stem = name.replace(/\.dg$/, "");
  for (let index = 1; ; index++) {
    const candidate = `${stem}-copy${index === 1 ? "" : `-${index}`}.dg`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Updates `use` references after a rename (flat names only). */
function renameUses(source: string, from: string, to: string): string {
  return source.replace(/^([ \t]*use[ \t]+)(\S+)([ \t]*)$/gm, (line, prefix: string, path: string, suffix: string) => {
    return path.replace(/^\.\//, "") === from ? prefix + to + suffix : line;
  });
}

const createRow = (space: string, name: string, source: string): MockDiagram => {
  const now = Date.now();
  const { kind, title } = diagramHeader(source);
  return {
    id: crypto.randomUUID(),
    space,
    name,
    kind,
    title,
    version: 1,
    revision: crypto.randomUUID(),
    size: byteSize(source),
    shared: false,
    updatedAt: now,
    createdAt: now,
    source,
    shareToken: null,
    versions: [{ version: 1, size: byteSize(source), createdAt: now, source }],
  };
};

const teamSummary = (team: { id: string; name: string; members: { userId: string; role: Role }[] }) => ({
  id: team.id,
  name: team.name,
  role: team.members.find((member) => member.userId === MOCK_USER.id)?.role ?? ("viewer" as Role),
  members: team.members.length,
  space: teamSpace(team.id),
});

function accountSummary() {
  const data = store();
  const day = usageDay(data);
  const mine = data.diagrams.filter((diagram) => diagram.space === PERSONAL_SPACE);
  const allowance = (used: number, capped: number) => ({ used, limit: capped, remaining: Math.max(0, capped - used) });
  return {
    user: MOCK_USER,
    plan: { id: "free", name: "Free" },
    usage: {
      day: day.day,
      resetAt: Date.parse(`${day.day}T00:00:00Z`) + 86_400_000,
      newDiagrams: allowance(day.newDiagrams, NEW_DIAGRAM_LIMIT),
      savedEdits: allowance(day.savedEdits, SAVED_EDIT_LIMIT),
    },
    storage: {
      diagrams: mine.length,
      sourceBytes: mine.reduce((total, row) => total + row.size, 0),
      sourceBytesLimit: 16 * 1024 * 1024,
      diagramLimit: 500,
      sourceBytesPerDiagramLimit: 256 * 1024,
    },
  };
}

/** MSW v3 dropped HttpResponse.redirect; a plain 302 Location response works. */
const redirect = (url: URL): HttpResponse<null> =>
  new HttpResponse(null, { status: 302, headers: { location: url.toString() } });

/* ---------------------------------------------------------------------- */
/* Session and health                                                      */
/* ---------------------------------------------------------------------- */

const authHandlers: RequestHandler[] = [
  // The mock sign-in: grant the session and bounce back where you came from.
  http.get("/auth/google", ({ request }) => {
    const url = new URL(request.url);
    const data = store();
    data.signedIn = true;
    saveStore(data);
    let returnTo = url.searchParams.get("return") ?? "/";
    if (!returnTo.startsWith("/") || returnTo.startsWith("//")) returnTo = "/";
    return redirect(new URL(returnTo, url.origin));
  }),

  // The no-Google dev sign-in form target that apps/cloud also serves.
  http.post("/auth/dev", async ({ request }) => {
    const url = new URL(request.url);
    const data = store();
    data.signedIn = true;
    saveStore(data);
    let returnTo = new URLSearchParams(await request.text()).get("return") ?? url.searchParams.get("return") ?? "/";
    if (!returnTo.startsWith("/") || returnTo.startsWith("//")) returnTo = "/";
    return redirect(new URL(returnTo, url.origin));
  }),

  http.post("/auth/logout", () => {
    const data = store();
    data.signedIn = false;
    saveStore(data);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/me", () => json({ cloud: true, user: store().signedIn ? MOCK_USER : null, google: true })),

  http.get("/api/health", () => json({ ok: true, cloud: true, google: true })),
];

/* ---------------------------------------------------------------------- */
/* Diagrams                                                                */
/* ---------------------------------------------------------------------- */

const diagramHandlers: RequestHandler[] = [
  http.get("/api/diagrams", ({ request }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const url = new URL(request.url);
    const space = url.searchParams.get("space") ?? PERSONAL_SPACE;
    const role = roleIn(space);
    if (!role) return notFound("workspace not found");
    const rows = store().diagrams.filter((diagram) => diagram.space === space);
    const diagrams = [...rows].sort((a, b) => a.name.localeCompare(b.name)).map(summary);
    if (url.searchParams.get("sources") !== "1") return json({ diagrams, role });
    return json({ diagrams, sources: Object.fromEntries(rows.map((row) => [row.name, row.source])), role });
  }),

  http.post("/api/diagrams", ({ request }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const body = readBody(request);
    const name = body.name;
    const source = body.source;
    if (typeof name !== "string" || !NAME_PATTERN.test(name)) {
      return json({ error: "name must look like my-diagram.dg or folder/my-diagram.dg" }, 400);
    }
    if (typeof source !== "string") return json({ error: "source must be text" }, 400);
    const space = typeof body.space === "string" && body.space !== "" ? body.space : PERSONAL_SPACE;
    const role = roleIn(space);
    if (!role) return notFound("workspace not found");
    if (role === "viewer") return HttpResponse.json({ error: "you have read-only access here" }, { status: 403 });
    const data = store();
    if (data.diagrams.some((diagram) => diagram.space === space && diagram.name === name)) {
      return HttpResponse.json({ error: `${name} already exists` }, { status: 409 });
    }
    if (usageDay(data).newDiagrams >= NEW_DIAGRAM_LIMIT) {
      return HttpResponse.json({ error: `you've saved ${NEW_DIAGRAM_LIMIT} diagrams today; the limit resets tomorrow` }, { status: 429 });
    }
    const row = createRow(space, name, source);
    data.diagrams.push(row);
    usageDay(data).newDiagrams += 1;
    saveStore(data);
    return json(summary(row), 201);
  }),

  http.get("/api/diagrams/:id", ({ params }) => {
    const access = requireAccess(params.id, "read");
    if (access instanceof Response) return access;
    return json({ ...summary(access.row), role: access.role, source: access.row.source });
  }),

  http.patch("/api/diagrams/:id", ({ request, params }) => {
    const access = requireAccess(params.id, "write");
    if (access instanceof Response) return access;
    const name = readBody(request).name;
    if (typeof name !== "string" || !NAME_PATTERN.test(name)) return json({ error: "name must look like my-diagram.dg" }, 400);
    const data = store();
    const siblings = data.diagrams.filter((diagram) => diagram.space === access.row.space);
    if (access.row.name === name) return json({ ...summary(access.row), updated: [] });
    if (siblings.some((diagram) => diagram.name === name)) return HttpResponse.json({ error: `${name} already exists` }, { status: 409 });
    const now = Date.now();
    const updated: string[] = [];
    for (const sibling of siblings) {
      const rewritten = renameUses(sibling.source, access.row.name, name);
      if (rewritten !== sibling.source) {
        const size = byteSize(rewritten);
        sibling.source = rewritten;
        sibling.size = size;
        sibling.updatedAt = now;
        const last = sibling.versions.at(-1);
        if (last) {
          last.source = rewritten;
          last.size = size;
          last.createdAt = now;
        }
        updated.push(sibling.name);
      }
    }
    access.row.name = name;
    access.row.updatedAt = now;
    saveStore(data);
    return json({ ...summary(access.row), updated });
  }),

  http.put("/api/diagrams/:id", ({ request, params }) => {
    const access = requireAccess(params.id, "write");
    if (access instanceof Response) return access;
    const body = readBody(request);
    const source = body.source;
    const checkpoint = body.checkpoint === true;
    if (typeof source !== "string") return json({ error: "source must be text" }, 400);
    if (body.version !== access.row.version) {
      return HttpResponse.json({ error: "this diagram changed somewhere else; reload it before saving" }, { status: 409 });
    }
    if (body.revision !== undefined && body.revision !== access.row.revision) {
      return HttpResponse.json({ error: "this diagram changed somewhere else; reload it before saving" }, { status: 409 });
    }
    const data = store();
    if (access.row.source === source) return json(summary(access.row));
    const now = Date.now();
    const size = byteSize(source);
    const coalesce = body.revision !== undefined && !checkpoint && now - access.row.updatedAt < COALESCE_MS && access.row.version > 1;
    const { kind, title } = diagramHeader(source);
    const version = coalesce ? access.row.version : access.row.version + 1;
    if (coalesce) {
      const existing = access.row.versions.find((entry) => entry.version === version);
      if (existing) {
        existing.size = size;
        existing.createdAt = now;
        existing.source = source;
      }
    } else {
      access.row.versions.push({ version, size, createdAt: now, source });
      // A simple prune: keep the newest 50 versions only.
      access.row.versions.sort((a, b) => a.version - b.version);
      if (access.row.versions.length > 50) access.row.versions.splice(0, access.row.versions.length - 50);
    }
    access.row.kind = kind;
    access.row.title = title;
    access.row.version = version;
    access.row.size = size;
    access.row.updatedAt = now;
    access.row.source = source;
    access.row.revision = crypto.randomUUID();
    usageDay(data).savedEdits += 1;
    saveStore(data);
    return json(summary(access.row));
  }),

  http.delete("/api/diagrams/:id", ({ params }) => {
    const access = requireAccess(params.id, "write");
    if (access instanceof Response) return access;
    const data = store();
    data.diagrams = data.diagrams.filter((diagram) => diagram.id !== access.row.id);
    saveStore(data);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/diagrams/:id/versions", ({ params }) => {
    const access = requireAccess(params.id, "read");
    if (access instanceof Response) return access;
    // Newest first: the history list marks index 0 as the current version.
    return json({ versions: [...access.row.versions].sort((a, b) => b.version - a.version).map(({ version, size, createdAt }) => ({ version, size, createdAt })) });
  }),

  http.get("/api/diagrams/:id/versions/:version", ({ params }) => {
    const access = requireAccess(params.id, "read");
    if (access instanceof Response) return access;
    const entry = access.row.versions.find((candidate) => candidate.version === Number(params.version));
    if (!entry) return notFound("that version was pruned");
    return json({ source: entry.source });
  }),

  http.post("/api/diagrams/:id/share", ({ request, params }) => {
    const access = requireAccess(params.id, "write");
    if (access instanceof Response) return access;
    const on = readBody(request).on === true;
    const data = store();
    access.row.shared = on;
    access.row.shareToken = on ? access.row.shareToken ?? token(18) : null;
    saveStore(data);
    return json({ token: access.row.shareToken, url: access.row.shareToken ? `${new URL(request.url).origin}/s/${access.row.shareToken}` : null });
  }),

  // Thumbnails come straight from the dev render server, like real renders.
  http.get("/api/diagrams/:id/thumb", async ({ params }) => {
    const access = requireAccess(params.id, "read");
    if (access instanceof Response) return access;
    const render = await renderViaServer("/api/png", { files: { [access.row.name]: access.row.source }, entry: access.row.name, theme: "dark", scale: 1 });
    if (!render || !render.ok) {
      return new HttpResponse(PLACEHOLDER_PNG.slice().buffer, { headers: { "content-type": "image/png" } });
    }
    return new HttpResponse(await render.blob(), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
  }),
];

/* ---------------------------------------------------------------------- */
/* Account                                                                 */
/* ---------------------------------------------------------------------- */

const accountHandlers: RequestHandler[] = [
  http.get("/api/account", () => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    return json(accountSummary());
  }),
];

/* ---------------------------------------------------------------------- */
/* Teams, members, invites                                                 */
/* ---------------------------------------------------------------------- */

const teamHandlers: RequestHandler[] = [
  http.get("/api/teams", () => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const data = store();
    return json({ teams: data.teams.filter((team) => team.members.some((member) => member.userId === MOCK_USER.id)).map(teamSummary) });
  }),

  http.post("/api/teams", ({ request }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const name = readBody(request).name;
    if (typeof name !== "string" || !TEAM_NAME_PATTERN.test(name)) return json({ error: "team names are 1-60 letters, digits, spaces or dashes" }, 400);
    const data = store();
    const team = {
      id: crypto.randomUUID(),
      name,
      members: [{ userId: MOCK_USER.id, name: MOCK_USER.name, email: MOCK_USER.email, avatarUrl: MOCK_USER.avatarUrl, role: "owner" as Role, joinedAt: Date.now() }],
      invites: [],
    };
    data.teams.push(team);
    saveStore(data);
    return json(teamSummary(team), 201);
  }),

  http.patch("/api/teams/:id", ({ request, params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    const name = readBody(request).name;
    if (typeof name !== "string" || !TEAM_NAME_PATTERN.test(name)) return json({ error: "team names are 1-60 letters, digits, spaces or dashes" }, 400);
    access.team.name = name;
    saveStore(store());
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete("/api/teams/:id", ({ params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    if (access.role !== "owner") return HttpResponse.json({ error: "only an owner can delete the team" }, { status: 403 });
    const data = store();
    data.teams = data.teams.filter((team) => team.id !== access.team.id);
    data.diagrams = data.diagrams.filter((diagram) => diagram.space !== teamSpace(access.team.id));
    saveStore(data);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/teams/:id/members", ({ params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    return json({ members: access.team.members });
  }),

  http.patch("/api/teams/:id/members/:userId", ({ request, params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    const target = access.team.members.find((member) => member.userId === params.userId);
    if (!target) return notFound("that person isn't in this team");
    const role = readBody(request).role as Role;
    if (role !== "owner" && role !== "editor" && role !== "viewer") return json({ error: "roles are owner, editor or viewer" }, 400);
    if (target.role === "owner" && role !== "owner" && access.team.members.filter((member) => member.role === "owner").length <= 1) {
      return HttpResponse.json({ error: "a team needs at least one owner; make someone else an owner first" }, { status: 409 });
    }
    target.role = role;
    saveStore(store());
    return new HttpResponse(null, { status: 204 });
  }),

  http.delete("/api/teams/:id/members/:userId", ({ params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    const leaving = params.userId === MOCK_USER.id;
    if (!leaving && access.role !== "owner" && access.role !== "editor") return notFound("team not found");
    const target = access.team.members.find((member) => member.userId === params.userId);
    if (!target) return notFound("that person isn't in this team");
    if (target.role === "owner" && access.team.members.filter((member) => member.role === "owner").length <= 1) {
      return HttpResponse.json({ error: leaving ? "you're the only owner; make someone else an owner or delete the team" : "a team needs at least one owner" }, { status: 409 });
    }
    const data = store();
    access.team.members = access.team.members.filter((member) => member.userId !== params.userId);
    if (leaving) saveStore({ ...data, diagrams: data.diagrams.filter((diagram) => diagram.space !== teamSpace(access.team.id)) });
    else saveStore(data);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/teams/:id/invites", ({ params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    return json({ invites: access.team.invites.map(({ id, role, createdAt, expiresAt }) => ({ id, role, createdAt, expiresAt })) });
  }),

  http.post("/api/teams/:id/invites", ({ request, params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    if (access.role !== "owner" && access.role !== "editor") return notFound("team not found");
    const role = readBody(request).role as Role;
    if (role !== "owner" && role !== "editor" && role !== "viewer") return json({ error: "roles are owner, editor or viewer" }, 400);
    const invite = { id: crypto.randomUUID(), token: token(24), role, createdAt: Date.now(), expiresAt: Date.now() + 14 * 86_400_000 };
    access.team.invites.push(invite);
    saveStore(store());
    return json({ id: invite.id, role: invite.role, createdAt: invite.createdAt, expiresAt: invite.expiresAt, url: `${new URL(request.url).origin}/teams?invite=${invite.token}` }, 201);
  }),

  http.delete("/api/teams/:id/invites/:inviteId", ({ params }) => {
    const access = requireTeam(params.id, "member");
    if (access instanceof Response) return access;
    if (access.role !== "owner" && access.role !== "editor") return notFound("team not found");
    access.team.invites = access.team.invites.filter((invite) => invite.id !== params.inviteId);
    saveStore(store());
    return new HttpResponse(null, { status: 204 });
  }),

  // Invite links must describe themselves even to signed-out visitors.
  http.get("/api/invites/:invite", ({ params }) => {
    const data = store();
    for (const team of data.teams) {
      const invite = team.invites.find((candidate) => candidate.token === params.invite);
      if (invite && invite.expiresAt > Date.now()) {
        return json({
          team: team.name,
          role: invite.role,
          expiresAt: invite.expiresAt,
          member: data.signedIn && team.members.some((member) => member.userId === MOCK_USER.id),
        });
      }
    }
    return notFound("this invite link doesn't work any more; ask for a new one");
  }),

  http.post("/api/invites/:invite/accept", ({ params }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const data = store();
    for (const team of data.teams) {
      const invite = team.invites.find((candidate) => candidate.token === params.invite);
      if (invite && invite.expiresAt > Date.now()) {
        if (!team.members.some((member) => member.userId === MOCK_USER.id)) {
          team.members.push({ userId: MOCK_USER.id, name: MOCK_USER.name, email: MOCK_USER.email, avatarUrl: MOCK_USER.avatarUrl, role: invite.role, joinedAt: Date.now() });
          saveStore(data);
        }
        return json(teamSummary(team), 201);
      }
    }
    return notFound("this invite link doesn't work any more; ask for a new one");
  }),
];

/* ---------------------------------------------------------------------- */
/* API tokens                                                              */
/* ---------------------------------------------------------------------- */

const tokenHandlers: RequestHandler[] = [
  http.get("/api/tokens", () => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    return json({
      tokens: store().tokens.map(({ id, name, prefix, createdAt, lastUsedAt }) => ({ id, name, prefix, createdAt, lastUsedAt })),
    });
  }),

  http.post("/api/tokens", ({ request }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const name = readBody(request).name;
    if (typeof name !== "string" || name.length === 0 || name.length > 60) return json({ error: "name this token" }, 400);
    const data = store();
    const value = `dg_${token(32)}`;
    const row = { id: crypto.randomUUID(), name, prefix: value.slice(0, 11), createdAt: Date.now(), lastUsedAt: null, token: value };
    data.tokens.push(row);
    saveStore(data);
    return json({ id: row.id, name: row.name, prefix: row.prefix, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt, token: value }, 201);
  }),

  http.delete("/api/tokens/:id", ({ params }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const data = store();
    data.tokens = data.tokens.filter((entry) => entry.id !== params.id);
    saveStore(data);
    return new HttpResponse(null, { status: 204 });
  }),
];

/* ---------------------------------------------------------------------- */
/* Shared diagrams (public)                                                */
/* ---------------------------------------------------------------------- */

const sharedHandlers: RequestHandler[] = [
  http.get("/api/shared/:share", ({ params }) => {
    const data = store();
    const row = data.diagrams.find((diagram) => diagram.shareToken === params.share);
    if (!row) return notFound("this share link doesn't work");
    const owned = data.signedIn && roleIn(row.space) !== undefined;
    return json({
      name: row.name,
      title: row.title,
      kind: row.kind,
      updatedAt: row.updatedAt,
      source: row.source,
      owned,
      image: `/s/${String(params.share)}.svg`,
      png: `/s/${String(params.share)}.png`,
    });
  }),

  http.post("/api/shared/:share/copy", ({ params }) => {
    const guard = requireUser();
    if (guard instanceof Response) return guard;
    const data = store();
    const row = data.diagrams.find((diagram) => diagram.shareToken === params.share);
    if (!row) return notFound("this share link doesn't work");
    // A mock copies the entry file only; the real service copies dependencies too.
    const taken = new Set(data.diagrams.filter((diagram) => diagram.space === PERSONAL_SPACE).map((diagram) => diagram.name));
    const name = freeName(row.name, taken);
    const copy = createRow(PERSONAL_SPACE, name, row.source);
    data.diagrams.push(copy);
    usageDay(data).newDiagrams += 1;
    saveStore(data);
    return json({ name }, 201);
  }),

  http.get("/s/:share.svg", async ({ params }) => {
    const row = store().diagrams.find((diagram) => diagram.shareToken === params.share);
    if (!row) return new HttpResponse(null, { status: 404 });
    const render = await renderViaServer("/api/render", { files: { [row.name]: row.source }, entry: row.name, theme: "dark" });
    if (!render || !render.ok) {
      return new HttpResponse(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"120\" height=\"30\"><text x=\"6\" y=\"20\" fill=\"gray\" font-size=\"12\">image offline</text></svg>",
        { headers: { "content-type": "image/svg+xml" } },
      );
    }
    const body = (await render.json()) as { svg?: string };
    if (!body.svg) return new HttpResponse(null, { status: 503 });
    return new HttpResponse(body.svg, { headers: { "content-type": "image/svg+xml" } });
  }),

  http.get("/s/:share.png", async ({ params }) => {
    const row = store().diagrams.find((diagram) => diagram.shareToken === params.share);
    if (!row) return new HttpResponse(null, { status: 404 });
    const render = await renderViaServer("/api/png", { files: { [row.name]: row.source }, entry: row.name, theme: "dark", scale: 2 });
    if (!render || !render.ok) return new HttpResponse(null, { status: 503 });
    return new HttpResponse(await render.blob(), { headers: { "content-type": "image/png" } });
  }),
];

export const handlers: RequestHandler[] = [
  ...authHandlers,
  ...diagramHandlers,
  ...accountHandlers,
  ...teamHandlers,
  ...tokenHandlers,
  ...sharedHandlers,
];
