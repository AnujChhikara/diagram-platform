import { HttpError } from "./http.ts";
import type {
  BandItem,
  Handle,
  LineItem,
  PathItem,
  Point,
  Scene,
  SceneItem,
  ShapeItem,
  TextItem,
} from "@dg/layout";

const MAX_BYTES = 1024 * 1024;
const MAX_ITEMS = 5000;
const MAX_POINTS = 10000;
const MAX_HANDLES = 1000;
const MAX_GEOMETRY = 1_000_000;
const MAX_SCENE_DIMENSION = 50_000;

const SHAPE_KINDS = new Set([
  "ellipse", "box", "dashed", "cylinder", "queue", "person", "note", "frame",
  "tab", "terminal", "decision", "state", "group", "record", "topic", "bar",
  "milestone", "lane", "initial", "final", "choice", "event", "member", "c4",
  "icon", "point", "circle", "region", "connector",
]);

const ROLES = new Set([
  "series", "title", "participant", "participant-label", "lifeline", "message",
  "message-label", "note", "note-label", "fragment", "fragment-tab",
  "fragment-label", "fragment-guard", "fragment-divider", "node", "node-label",
  "group", "group-label", "edge", "edge-label", "record", "record-title",
  "record-stereotype", "record-field", "record-type", "record-key", "record-rule",
  "topic", "topic-label", "axis-label", "grid", "section-label", "task-label",
  "task-meta", "bar", "dependency", "c4", "c4-text", "lane", "lane-label",
  "event", "event-label", "period-label", "member", "member-name", "member-role",
  "state-label", "icon", "node-caption", "quadrant", "quadrant-label", "point",
  "point-label", "stage", "stage-label", "band", "set", "set-label",
  "region-label", "connector", "connector-label",
]);

const LINE_STYLES = new Set([
  "sync", "async", "reply", "fail", "lifeline", "divider", "rule", "grid",
]);

const FONT_WEIGHTS = new Set(["regular", "semibold"]);
const ANCHORS = new Set(["start", "middle", "end"]);
const EDGE_ENDS = new Set([
  "none", "one", "zero-or-one", "zero-or-many", "one-or-many", "triangle",
  "diamond", "diamond-filled", "arrow",
]);

function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

function checkCycles(value: unknown, path: Set<unknown> = new Set(), depth = 0): void {
  if (typeof value !== "object" || value === null) return;
  if (depth > 128) fail(400, "scene is too deeply nested");
  if (path.has(value)) fail(400, "scene contains a cycle");
  path.add(value);
  if (Array.isArray(value)) {
    for (const item of value) checkCycles(item, path, depth + 1);
  } else {
    for (const key of Object.keys(value)) checkCycles((value as Record<string, unknown>)[key], path, depth + 1);
  }
  path.delete(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strictKeys(obj: Record<string, unknown>, allowed: Set<string>, context: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) fail(400, `unknown key "${key}" in ${context}`);
  }
}

function asFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(400, `${label} must be a finite number`);
  }
  if (Math.abs(value) > MAX_GEOMETRY) {
    fail(413, `${label} is too large`);
  }
  return value;
}

function asDimension(value: unknown, label: string): number {
  const n = asFiniteNumber(value, label);
  if (n < 0) fail(400, `${label} must be non-negative`);
  return n;
}

function asTone(value: unknown, label: string): number {
  const n = asFiniteNumber(value, label);
  if (!Number.isInteger(n)) fail(400, `${label} must be an integer`);
  return n;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string") fail(400, `${label} must be a string`);
  return value;
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") fail(400, `${label} must be a boolean`);
  return value;
}

function asEnum(value: unknown, allowed: Set<string>, label: string): string {
  if (typeof value !== "string" || !allowed.has(value)) {
    fail(400, `${label} is not supported`);
  }
  return value;
}

function safeClass(value: unknown, label: string): string {
  const s = asString(value, label);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,255}$/.test(s)) {
    fail(400, `${label} is not a safe class name`);
  }
  return s;
}

function safePath(value: unknown, label: string): string {
  const s = asString(value, label);
  if (!/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+\-eE]*$/.test(s)) {
    fail(400, `${label} is not a safe path`);
  }
  return s;
}

function parsePoint(value: unknown, label: string): Point {
  if (!isPlainObject(value)) fail(400, `${label} must be an object`);
  strictKeys(value, new Set(["x", "y"]), label);
  return {
    x: asFiniteNumber(value.x, `${label}.x`),
    y: asFiniteNumber(value.y, `${label}.y`),
  };
}

function parseHandle(value: unknown, index: number): Handle {
  const label = `handles[${index}]`;
  if (!isPlainObject(value)) fail(400, `${label} must be an object`);
  strictKeys(value, new Set(["id", "label", "x", "y", "width", "height", "group", "pinned", "descendants", "frameHeight"]), label);
  const handle: Handle = {
    id: asString(value.id, `${label}.id`),
    label: asString(value.label, `${label}.label`),
    x: asFiniteNumber(value.x, `${label}.x`),
    y: asFiniteNumber(value.y, `${label}.y`),
    width: asDimension(value.width, `${label}.width`),
    height: asDimension(value.height, `${label}.height`),
    group: asBoolean(value.group, `${label}.group`),
    pinned: asBoolean(value.pinned, `${label}.pinned`),
  };
  if (value.descendants !== undefined) {
    if (!Array.isArray(value.descendants)) fail(400, `${label}.descendants must be an array`);
    if (value.descendants.length > MAX_HANDLES) fail(413, "too many descendants");
    handle.descendants = value.descendants.map((entry, i) => asString(entry, `${label}.descendants[${i}]`));
  }
  if (value.frameHeight !== undefined) {
    handle.frameHeight = asDimension(value.frameHeight, `${label}.frameHeight`);
  }
  return handle;
}

function parseSceneItem(value: unknown, ctx: { points: number }): SceneItem {
  if (!isPlainObject(value)) fail(400, "scene item must be an object");
  const kind = value.kind;
  if (typeof kind !== "string") fail(400, "scene item kind must be a string");

  if (kind === "shape") {
    strictKeys(value, new Set(["kind", "shape", "x", "y", "width", "height", "role", "header", "tone", "variant", "glyph"]), "shape item");
    const item: ShapeItem = {
      kind: "shape",
      shape: asEnum(value.shape, SHAPE_KINDS, "shape") as ShapeItem["shape"],
      x: asFiniteNumber(value.x, "shape.x"),
      y: asFiniteNumber(value.y, "shape.y"),
      width: asDimension(value.width, "shape.width"),
      height: asDimension(value.height, "shape.height"),
      role: asEnum(value.role, ROLES, "role") as ShapeItem["role"],
    };
    if (value.header !== undefined) item.header = asDimension(value.header, "shape.header");
    if (value.tone !== undefined) item.tone = asTone(value.tone, "shape.tone");
    if (value.variant !== undefined) item.variant = safeClass(value.variant, "shape.variant");
    if (value.glyph !== undefined) item.glyph = safeClass(value.glyph, "shape.glyph");
    return item;
  }

  if (kind === "band") {
    strictKeys(value, new Set(["kind", "role", "x0", "y0", "x1", "y1", "thickness", "tone"]), "band item");
    const item: BandItem = {
      kind: "band",
      role: asEnum(value.role, ROLES, "role") as BandItem["role"],
      x0: asFiniteNumber(value.x0, "band.x0"),
      y0: asFiniteNumber(value.y0, "band.y0"),
      x1: asFiniteNumber(value.x1, "band.x1"),
      y1: asFiniteNumber(value.y1, "band.y1"),
      thickness: asDimension(value.thickness, "band.thickness"),
      tone: asTone(value.tone, "band.tone"),
    };
    return item;
  }

  if (kind === "text") {
    strictKeys(value, new Set(["kind", "x", "y", "lines", "size", "weight", "anchor", "role", "halo", "italic", "variant", "owner"]), "text item");
    if (!Array.isArray(value.lines)) fail(400, "text.lines must be an array");
    if (value.lines.length > MAX_ITEMS) fail(413, "too many text lines");
    const lines = value.lines.map((line, i) => asString(line, `text.lines[${i}]`));
    const item: TextItem = {
      kind: "text",
      x: asFiniteNumber(value.x, "text.x"),
      y: asFiniteNumber(value.y, "text.y"),
      lines,
      size: asDimension(value.size, "text.size"),
      weight: asEnum(value.weight, FONT_WEIGHTS, "text.weight") as TextItem["weight"],
      anchor: asEnum(value.anchor, ANCHORS, "text.anchor") as TextItem["anchor"],
      role: asEnum(value.role, ROLES, "role") as TextItem["role"],
    };
    if (value.halo !== undefined) item.halo = asBoolean(value.halo, "text.halo");
    if (value.italic !== undefined) item.italic = asBoolean(value.italic, "text.italic");
    if (value.variant !== undefined) item.variant = safeClass(value.variant, "text.variant");
    if (value.owner !== undefined) item.owner = asString(value.owner, "text.owner");
    return item;
  }

  if (kind === "line") {
    strictKeys(value, new Set(["kind", "points", "style", "role", "ends", "curve", "tone", "owner"]), "line item");
    if (!Array.isArray(value.points)) fail(400, "line.points must be an array");
    const points = value.points.map((point, i) => parsePoint(point, `line.points[${i}]`));
    ctx.points += points.length;
    if (ctx.points > MAX_POINTS) fail(413, "too many points");
    const item: LineItem = {
      kind: "line",
      points,
      style: asEnum(value.style, LINE_STYLES, "line.style") as LineItem["style"],
      role: asEnum(value.role, ROLES, "role") as LineItem["role"],
    };
    if (value.ends !== undefined) {
      if (!isPlainObject(value.ends)) fail(400, "line.ends must be an object");
      strictKeys(value.ends, new Set(["start", "end"]), "line.ends");
      const ends: { start?: (typeof EDGE_ENDS extends Set<infer T> ? T : never); end?: (typeof EDGE_ENDS extends Set<infer T> ? T : never) } = {};
      if (value.ends.start !== undefined) {
        ends.start = asEnum(value.ends.start, EDGE_ENDS, "line.ends.start") as never;
      }
      if (value.ends.end !== undefined) {
        ends.end = asEnum(value.ends.end, EDGE_ENDS, "line.ends.end") as never;
      }
      item.ends = ends as LineItem["ends"];
    }
    if (value.curve !== undefined) item.curve = asBoolean(value.curve, "line.curve");
    if (value.tone !== undefined) item.tone = asTone(value.tone, "line.tone");
    if (value.owner !== undefined) item.owner = asString(value.owner, "line.owner");
    return item;
  }

  if (kind === "path") {
    strictKeys(value, new Set(["kind", "role", "x", "y", "width", "height", "path", "tone", "opacity"]), "path item");
    const item: PathItem = {
      kind: "path",
      role: asEnum(value.role, ROLES, "role") as PathItem["role"],
      x: asFiniteNumber(value.x, "path.x"),
      y: asFiniteNumber(value.y, "path.y"),
      width: asDimension(value.width, "path.width"),
      height: asDimension(value.height, "path.height"),
      path: safePath(value.path, "path.path"),
      tone: asTone(value.tone, "path.tone"),
    };
    if (value.opacity !== undefined) {
      const opacity = asFiniteNumber(value.opacity, "path.opacity");
      if (opacity < 0 || opacity > 1) fail(400, "path.opacity must be between 0 and 1");
      item.opacity = opacity;
    }
    return item;
  }

  fail(400, `unsupported scene item kind "${kind}"`);
}

export function parseClientScene(value: unknown): Scene {
  if (!isPlainObject(value)) fail(400, "scene must be an object");
  if (value.items !== undefined) {
    if (!Array.isArray(value.items)) fail(400, "scene.items must be an array");
    if (value.items.length > MAX_ITEMS) fail(413, "too many scene items");
  }
  if (value.handles !== undefined) {
    if (!Array.isArray(value.handles)) fail(400, "scene.handles must be an array");
    if (value.handles.length > MAX_HANDLES) fail(413, "too many handles");
  }

  checkCycles(value);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    fail(400, "scene must be JSON-serializable");
  }
  if (serialized === undefined) {
    fail(400, "scene must be JSON-serializable");
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_BYTES) {
    fail(413, "scene exceeds 1 MiB");
  }

  strictKeys(value, new Set(["width", "height", "title", "items", "offset", "handles"]), "scene");

  const ctx = { points: 0 };
  const width = asDimension(value.width, "scene.width");
  if (width <= 0 || width > MAX_SCENE_DIMENSION) fail(400, "scene.width must be positive and <= 50000");
  const height = asDimension(value.height, "scene.height");
  if (height <= 0 || height > MAX_SCENE_DIMENSION) fail(400, "scene.height must be positive and <= 50000");

    let title: string | undefined;
    if (value.title !== undefined) title = asString(value.title, "scene.title");

    if (!Array.isArray(value.items)) fail(400, "scene.items must be an array");
    if (value.items.length > MAX_ITEMS) fail(413, "too many scene items");
    const items = value.items.map((item, index) => {
      const parsed = parseSceneItem(item, ctx);
      if (ctx.points > MAX_POINTS) fail(413, "too many points");
      return parsed;
    });

    let offset: Point | undefined;
    if (value.offset !== undefined) {
      offset = parsePoint(value.offset, "scene.offset");
    }

    let handles: Handle[] | undefined;
    if (value.handles !== undefined) {
      if (!Array.isArray(value.handles)) fail(400, "scene.handles must be an array");
      if (value.handles.length > MAX_HANDLES) fail(413, "too many handles");
      handles = value.handles.map((handle, index) => parseHandle(handle, index));
    }

    const scene: Scene = { width, height, items };
    if (title !== undefined) scene.title = title;
    if (offset !== undefined) scene.offset = offset;
    if (handles !== undefined) scene.handles = handles;
    return scene;
}