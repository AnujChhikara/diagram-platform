import { compile } from "@dg/core/portable";
import { MAX_DIAGRAMS_PER_SPACE, createDiagram, readCurrent, sharedDiagram, spaceFiles } from "./diagrams.ts";
import { personalSpace, roleIn } from "./spaces.ts";
import type { Env, User } from "./env.ts";
import { HttpError } from "./http.ts";

const COPY_SUFFIX = "-copy";
const DESCRIPTION_LIMIT = 160;

export type SharedInfo = {
  name: string;
  title: string | null;
  kind: string;
  updatedAt: number;
  source: string;
  owned: boolean;
  /** Only members receive the workspace needed to open their original. */
  space?: string;
  image: string;
  png: string;
};

export async function sharedInfo(env: Env, token: string, viewer: User | undefined): Promise<SharedInfo> {
  const row = await sharedDiagram(env, token);
  const owned = viewer !== undefined && (await roleIn(env, viewer, row.space)) !== undefined;
  return {
    name: row.name,
    title: row.title,
    kind: row.kind,
    updatedAt: row.updated_at,
    source: await readCurrent(env, row),
    owned,
    ...(owned ? { space: row.space.startsWith("t:") ? row.space : "" } : {}),
    image: `/s/${token}.svg`,
    png: `/s/${token}.png`,
  };
}

function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const stem = name.replace(/\.dg$/, "");
  for (let index = 1; ; index++) {
    const candidate = `${stem}${COPY_SUFFIX}${index === 1 ? "" : `-${index}`}.dg`;
    if (!taken.has(candidate)) return candidate;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function renameUses(source: string, renames: Map<string, string>): string {
  let text = source;
  for (const [from, to] of renames) {
    text = text.replace(new RegExp(`^(\\s*use\\s+)(\\./)?${escapeRegExp(from)}(\\s*)$`, "gm"), `$1$2${to}$3`);
  }
  return text;
}

export function planCopy(sources: Record<string, string>, entry: string, existing: Record<string, string>): { files: [string, string][]; entry: string } {
  const taken = new Set(Object.keys(existing));
  const renames = new Map<string, string>();
  const reused = new Set<string>();
  for (const [name, text] of Object.entries(sources)) {
    if (name !== entry && existing[name] === text) {
      reused.add(name);
      continue;
    }
    const target = freeName(name, taken);
    taken.add(target);
    if (target !== name) renames.set(name, target);
  }
  const files = Object.entries(sources)
    .filter(([name]) => !reused.has(name))
    .map(([name, text]): [string, string] => [renames.get(name) ?? name, renameUses(text, renames)]);
  return { files, entry: renames.get(entry) ?? entry };
}

export async function copyShared(env: Env, token: string, user: User): Promise<{ name: string }> {
  const row = await sharedDiagram(env, token);
  const compiled = compile(await spaceFiles(env, row.space), row.name);
  const space = personalSpace(user);
  const plan = planCopy(compiled.sources, row.name, await spaceFiles(env, space));
  const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM diagrams WHERE space = ?").bind(space).first<{ total: number }>();
  if ((count?.total ?? 0) + plan.files.length > MAX_DIAGRAMS_PER_SPACE) throw new HttpError(409, `a workspace can hold up to ${MAX_DIAGRAMS_PER_SPACE} diagrams`);
  for (const [name, text] of plan.files) await createDiagram(env, user, space, name, text);
  return { name: plan.entry };
}

function attribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export async function sharePage(request: Request, env: Env, token: string): Promise<Response> {
  const row = await sharedDiagram(env, token).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) return undefined;
    throw error;
  });
  // The site is one page now, so the shared page is the app shell with its own metadata.
  const page = await env.ASSETS.fetch(new URL("/index.html", request.url));
  if (!page.ok) throw new HttpError(503, "the site is not built yet");
  const headers = new Headers(page.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.delete("content-length");
  headers.delete("etag");
  if (!row) {
    return new HTMLRewriter()
      .on("title", { element: (element) => void element.setInnerContent("Link not found · dg") })
      .transform(new Response(page.body, { status: 404, headers }));
  }
  const heading = row.title ?? row.name;
  const description = `${heading}: a ${row.kind} diagram made with dg, diagrams you write as text.`.slice(0, DESCRIPTION_LIMIT);
  const image = `${env.APP_URL}/s/${token}.png`;
  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${attribute(heading)}">`,
    `<meta property="og:description" content="${attribute(description)}">`,
    `<meta property="og:image" content="${attribute(image)}">`,
    `<meta property="og:url" content="${attribute(`${env.APP_URL}/s/${token}`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="robots" content="noindex">`,
  ].join("");
  return new HTMLRewriter()
    .on("title", { element: (element) => void element.setInnerContent(`${heading} · dg`) })
    .on('meta[name="description"]', { element: (element) => void element.setAttribute("content", description) })
    .on("head", { element: (element) => void element.append(tags, { html: true }) })
    .transform(new Response(page.body, { status: page.status, headers }));
}
