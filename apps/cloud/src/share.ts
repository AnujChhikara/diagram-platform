import { compile, normalisePath } from "@dg/core/portable";
import { createDiagrams, diagramHeader, readCurrent, sharedDiagram, spaceFiles } from "./diagrams.ts";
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
  /** Current filename for members opening the latest editor from a frozen share. */
  currentName?: string;
  image: string;
  png: string;
  snapshot?: string;
  theme?: "auto" | "light" | "dark";
};

export async function sharedInfo(env: Env, token: string, viewer: User | undefined, snapshot?: string | null): Promise<SharedInfo> {
  const row = await sharedDiagram(env, token);
  if (snapshot) {
    const { publicSnapshot } = await import("./render-snapshots.ts");
    const frozen = await publicSnapshot(env, token, snapshot);
    const owned = viewer !== undefined && (await roleIn(env, viewer, row.space)) !== undefined;
    return { name: frozen.entry, ...diagramHeader(frozen.files[frozen.entry] ?? ""), updatedAt: frozen.createdAt, source: frozen.files[frozen.entry] ?? "", owned, ...(owned ? { space: row.space.startsWith("t:") ? row.space : "", currentName: row.name } : {}), snapshot, theme: frozen.theme, image: `/s/${token}.svg?snapshot=${snapshot}`, png: `/s/${token}.png?snapshot=${snapshot}` };
  }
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

export function renameUses(source: string, renames: Map<string, string>, from = ""): string {
  return source.replace(/^(\s*use\s+)(\S+)([ \t]*)$/gm, (line, prefix: string, path: string, suffix: string) => {
    const target = renames.get(normalisePath(path, from));
    if (!target) return line;
    const base = from.split("/").slice(0, -1);
    const parts = target.split("/");
    while (base.length && parts[0] === base[0]) { base.shift(); parts.shift(); }
    let relative = "../".repeat(base.length) + parts.join("/");
    if (path.startsWith("./") && !relative.startsWith(".")) relative = "./" + relative;
    return prefix + relative + suffix;
  });
}

export function planCopy(sources: Record<string, string>, entry: string, existing: Record<string, string>): { files: [string, string][]; entry: string } {
  const taken = new Set(Object.keys(existing));
  const renames = new Map<string, string>();
  const reused = new Set<string>();
  for (const [name, text] of Object.entries(sources)) {
    if (name !== entry && existing[name] === text) { reused.add(name); continue; }
    const target = freeName(name, taken);
    taken.add(target);
    if (target !== name) renames.set(name, target);
  }
  // A byte-identical model is reusable only while every dependency keeps its name.
  // Propagate changed dependencies through all intermediate models before writing.
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of reused) {
      if (renameUses(sources[name]!, renames, name) === sources[name]) continue;
      const target = freeName(name, taken);
      taken.add(target);
      reused.delete(name);
      renames.set(name, target);
      changed = true;
    }
  }
  const files = Object.entries(sources)
    .filter(([name]) => !reused.has(name))
    .map(([name, text]): [string, string] => [renames.get(name) ?? name, renameUses(text, renames, name)]);
  return { files, entry: renames.get(entry) ?? entry };
}

export async function copyShared(env: Env, token: string, user: User, snapshot?: string | null): Promise<{ name: string }> {
  const row = await sharedDiagram(env, token);
  const frozen = snapshot ? await (await import("./render-snapshots.ts")).publicSnapshot(env, token, snapshot) : undefined;
  const entry = frozen?.entry ?? row.name;
  const compiled = compile(frozen?.files ?? await spaceFiles(env, row.space), entry);
  if (!compiled.ok) throw new HttpError(422, "This shared diagram has errors and cannot be copied.");
  const space = personalSpace(user);
  const plan = planCopy(compiled.sources, entry, await spaceFiles(env, space));
  await createDiagrams(env, user, space, plan.files);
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
  const snapshot = new URL(request.url).searchParams.get("snapshot");
  const frozen = snapshot ? await (await import("./render-snapshots.ts")).publicSnapshot(env, token, snapshot) : undefined;
  const capturedHeader = frozen ? diagramHeader(frozen.files[frozen.entry] ?? "") : undefined;
  const heading = capturedHeader?.title ?? (frozen ? frozen.entry : row.title ?? row.name);
  const description = `${heading}: a ${row.kind} diagram made with dg, diagrams you write as text.`.slice(0, DESCRIPTION_LIMIT);
  const image = `${env.APP_URL}/s/${token}.png${snapshot ? `?snapshot=${snapshot}` : ""}`;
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
