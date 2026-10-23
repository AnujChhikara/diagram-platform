import type { Files } from "./workspace.ts";
import { compile } from "./workspace.ts";

const encoder = new TextEncoder();

/**
 * Bump this whenever the SVG/raster pipeline changes in a way that would alter
 * output for the same source, dependencies and options. It is part of every
 * render identity, so old cached renders are not reused across renderer
 * revisions.
 */
export const RENDERER_VERSION = "1";

export type RenderIdentity = {
  /** Diagram identifier; omitted for ad-hoc /api/render requests. */
  diagramId?: string;
  /** Source revision address (e.g. R2 source_key); omitted for ad-hoc requests. */
  revision?: string;
  /** Hash of the recursively-used source files for this revision. */
  dependencyDigest: string;
  /** Renderer implementation version. */
  rendererVersion: string;
  /** Destination preset or logical render profile. */
  presetId: string;
  /** Output theme. */
  theme: string;
  /** Output format. */
  format: string;
  /** Normalised options that affect the rendered bytes. */
  options: Record<string, unknown>;
};

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function sha256Base64(text: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${stableStringify(val)}`).join(",")}}`;
}

/**
 * Deterministic hash of a complete render identity. The same source, dependency
 * graph, renderer version, preset, theme, format and options always produce the
 * same hash, so renders can be cached and compared without exposing source
 * text in URLs or headers.
 */
export async function renderIdentityHash(identity: RenderIdentity): Promise<string> {
  return sha256Base64(stableStringify(identity));
}

/**
 * Compute a recursive hash of all source files used to compile an entry. The
 * digest changes when the entry or any directly/transitively `use`d model
 * changes, providing the dependency component of a render identity.
 */
export async function dependencyDigest(files: Files, entry: string): Promise<string | undefined> {
  const compiled = compile(files, entry);
  if (!compiled.ok) return undefined;
  const sorted = Object.entries(compiled.sources).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return sha256Base64(JSON.stringify(sorted));
}
