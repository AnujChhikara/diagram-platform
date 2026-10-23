/* The mock cloud database. It mimics the shape of the real Cloudflare-backed
   data (apps/cloud) well enough that every page of the app behaves the same,
   and it persists in localStorage so a reload keeps the same workspace. */
import type { Account, Role } from "../shared/cloud.ts";

/** The one signed-in user the mock cloud can create. */
export const MOCK_USER: Account = {
  id: "mock-user",
  email: "anuj@dg.local",
  name: "Anuj Chhikara",
  avatarUrl: null,
};

export const PERSONAL_SPACE = `u:${MOCK_USER.id}`;
export const teamSpace = (teamId: string): string => `t:${teamId}`;

export type MockVersion = { version: number; size: number; createdAt: number; source: string };

export type MockDiagram = {
  id: string;
  space: string;
  name: string;
  kind: string;
  title: string | null;
  version: number;
  revision: string;
  size: number;
  shared: boolean;
  updatedAt: number;
  createdAt: number;
  source: string;
  shareToken: string | null;
  versions: MockVersion[];
};

export type MockMember = { userId: string; name: string | null; email: string; avatarUrl: string | null; role: Role; joinedAt: number };

export type MockInvite = { id: string; token: string; role: Role; createdAt: number; expiresAt: number };

export type MockTeam = { id: string; name: string; members: MockMember[]; invites: MockInvite[] };

export type MockToken = { id: string; name: string; prefix: string; createdAt: number; lastUsedAt: number | null; token: string };

export type MockStore = {
  signedIn: boolean;
  diagrams: MockDiagram[];
  teams: MockTeam[];
  tokens: MockToken[];
  usage: { day: string; newDiagrams: number; savedEdits: number };
};

export const NEW_DIAGRAM_LIMIT = 20;
export const SAVED_EDIT_LIMIT = 1_000;
export const COALESCE_MS = 120_000;
const STORAGE_KEY = "dg:mock-cloud";

const WELCOME_FLOW = `flow "Assign or queue"
direction down

start incoming "New support ticket"
decision ready "An agent free with the right skills?"
step admit "Assign to the least busy agent"
end reject "Queue for the next shift"

incoming -> ready
ready -> admit "yes"
ready -> reject "no"
`;

const RELEASE_KANBAN = `kanban "Release"
column todo "To do" {
  card api "Build API" owner=Anuj priority=high
}
column done "Done" {
  card docs "Write docs" owner=Team priority=low
}
`;

const emptyStore = (): MockStore => ({
  signedIn: false,
  diagrams: [],
  teams: [],
  tokens: [],
  usage: { day: new Date().toISOString().slice(0, 10), newDiagrams: 0, savedEdits: 0 },
});

/** Two valid shipped diagrams, so a fresh mock workspace isn't empty. */
function seededDiagrams(): MockDiagram[] {
  const now = Date.now();
  return [["welcome-flow.dg", WELCOME_FLOW, "flow", "Assign or queue"], ["release-kanban.dg", RELEASE_KANBAN, "kanban", "Release"]].map(
    ([name, source, kind, title]) => ({
      id: crypto.randomUUID(),
      space: PERSONAL_SPACE,
      name,
      kind,
      title,
      version: 1,
      revision: crypto.randomUUID(),
      size: new TextEncoder().encode(source).length,
      shared: false,
      updatedAt: now,
      createdAt: now,
      source,
      shareToken: null,
      versions: [{ version: 1, size: new TextEncoder().encode(source).length, createdAt: now, source }],
    }),
  ) as MockDiagram[];
}

let cache: MockStore | undefined;

export function loadStore(): MockStore {
  if (cache) return cache;
  const raw = localStorage.getItem(STORAGE_KEY);
  let store: MockStore | undefined;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as MockStore;
      if (typeof parsed === "object" && parsed !== null && Array.isArray(parsed.diagrams) && Array.isArray(parsed.teams) && Array.isArray(parsed.tokens)) store = parsed;
    } catch {
      // A corrupt store is treated as absent below.
    }
  }
  if (!store) {
    store = emptyStore();
    store.diagrams = seededDiagrams();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }
  cache = store;
  return store;
}

export function saveStore(store: MockStore): void {
  cache = store;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

/** Clears the workspace; used by the dev console helper `resetMockCloud()`. */
export function resetMockCloud(): void {
  cache = undefined;
  localStorage.removeItem(STORAGE_KEY);
  console.info("Mock cloud reset. Reload the page for a fresh workspace.");
}

/** The UTC day the real cloud bills usage against. Rolls the counters over. */
export function usageDay(store: MockStore): { day: string; newDiagrams: number; savedEdits: number } {
  const day = new Date().toISOString().slice(0, 10);
  if (store.usage.day !== day) {
    store.usage = { day, newDiagrams: 0, savedEdits: 0 };
    saveStore(store);
  }
  return store.usage;
}

/** First non-comment line: its first word is the kind, the quote the title. */
export function diagramHeader(source: string): { kind: string; title: string | null } {
  const line = source.split("\n").find((text) => text.trim() !== "" && !text.trim().startsWith("#")) ?? "";
  const match = /^[ \t]*([a-z][a-z0-9]*)(?:\s+"([^"]*)")?/.exec(line);
  return { kind: match?.[1] ?? "unknown", title: match?.[2] ?? null };
}

declare global {
  interface Window {
    resetMockCloud?: typeof resetMockCloud;
  }
}
