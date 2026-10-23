import { CSS_WEIGHT, EMBEDDED_FAMILY, FONT_STACK, fontSubset, type FontWeight } from "@dg/fonts";
import { LINE_HEIGHT_RATIO, type LineItem, type Point, type Scene, type SceneItem, type ShapeItem, type TextItem } from "@dg/layout";
import { DARK, LIGHT, applyPalette, themeRules, type PaletteOverride, type Usage } from "./theme.ts";
import { GLYPH_PATHS } from "./icons.ts";
import type { BandItem } from "@dg/layout";

export type Theme = "auto" | "light" | "dark";

export type SvgOptions = {
  theme?: Theme;
  background?: boolean;
  metadata?: string;
  embedFonts?: boolean;
  palette?: PaletteOverride | undefined;
  /** Override the output width. The viewBox is adjusted to match. */
  width?: number;
  /** Override the output height. The viewBox is adjusted to match. */
  height?: number;
  /** Wrap the diagram items in a `<g transform="...">`. Useful for PDF page placement. */
  transform?: string;
};

const MARKER_FOR_STYLE: Record<string, string | undefined> = {
  sync: "head-sync",
  async: "head-open",
  reply: "head-open",
  fail: "head-fail",
};

const DASHED_STYLES = new Set(["reply", "lifeline", "divider", "grid"]);

const TEXT_CLASS: Record<string, string> = {
  "fragment-guard": "t t-muted",
  "group-label": "t t-muted",
  "record-type": "t t-muted",
  "record-stereotype": "t t-muted",
  "record-key": "t-accent",
  "axis-label": "t t-muted",
  "task-meta": "t-on-solid",
  "member-role": "t t-muted",
  "node-caption": "t t-muted",
  "quadrant-label": "t t-muted",
};

const END_MARKERS: Record<string, { body: string; hollow?: boolean }> = {
  one: { body: "M10 2V14M13 2V14" },
  "zero-or-one": { body: "M13 2V14M9 8A3 3 0 1 1 3 8A3 3 0 1 1 9 8Z", hollow: true },
  "zero-or-many": { body: "M8 8L16 1M8 8L16 15M8 8H16M8 8A3 3 0 1 1 2 8A3 3 0 1 1 8 8Z", hollow: true },
  "one-or-many": { body: "M8 8L16 1M8 8L16 15M8 8H16M6 2V14" },
  triangle: { body: "M2 1.5L16 8L2 14.5Z", hollow: true },
  diamond: { body: "M0 8L8 3L16 8L8 13Z", hollow: true },
  "diamond-filled": { body: "M0 8L8 3L16 8L8 13Z" },
  arrow: { body: "M6 2L16 8L6 14" },
};

export function renderSvg(scene: Scene, options: SvgOptions = {}): string {
  const theme = options.theme ?? "auto";
  const width = num(options.width ?? scene.width);
  const height = num(options.height ?? scene.height);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" font-family="${options.embedFonts ? `${EMBEDDED_FAMILY}, ${FONT_STACK}` : FONT_STACK}">`,
  ];
  if (scene.title !== undefined) parts.push(`<title>${escape(scene.title)}</title>`);
  if (options.metadata !== undefined) parts.push(`<metadata id="dg-source">${escape(options.metadata)}</metadata>`);
  const tones = new Set<number>();
  const ends = new Set<string>();
  const variants = new Set<string>();
  let lanes = false;
  for (const item of scene.items) {
    if (item.kind !== "text" && item.tone !== undefined && !(item.kind === "shape" && item.shape === "lane")) tones.add(item.tone);
    if ((item.kind === "shape" || item.kind === "text") && item.variant !== undefined) variants.add(item.variant);
    if (item.kind === "shape" && item.shape === "lane") lanes = true;
    if (item.kind === "line" && item.ends?.start) ends.add(`${item.ends.start}-start`);
    if (item.kind === "line" && item.ends?.end) ends.add(item.ends.end);
  }
  parts.push(`<style>${options.embedFonts ? fontFaces(scene.items) : ""}${styles(theme, { tones, variants, lanes }, options.palette)}</style>`);
  parts.push(markers(ends));
  if (options.background ?? true) parts.push(`<rect class="bg" x="0" y="0" width="${width}" height="${height}"/>`);
  if (options.transform !== undefined) parts.push(`<g transform="${escape(options.transform)}">`);
  for (const item of scene.items) parts.push(renderItem(item));
  if (options.transform !== undefined) parts.push("</g>");
  parts.push("</svg>");
  return parts.join("\n") + "\n";
}

function fontFaces(items: readonly SceneItem[]): string {
  const text: Record<FontWeight, string> = { regular: "", semibold: "" };
  for (const item of items) if (item.kind === "text") text[item.weight] += item.lines.join("");
  return (Object.keys(text) as FontWeight[])
    .filter((weight) => text[weight] !== "")
    .map((weight) => `@font-face{font-family:${EMBEDDED_FAMILY};font-weight:${CSS_WEIGHT[weight]};src:url(data:font/otf;base64,${fontSubset(weight, text[weight]).toString("base64")}) format("opentype")}`)
    .join("");
}

function styles(theme: Theme, usage: Usage, palette: PaletteOverride | undefined): string {
  if (theme === "light") return themeRules(applyPalette(LIGHT, palette), usage);
  if (theme === "dark") return themeRules(applyPalette(DARK, palette), usage);
  return `${themeRules(applyPalette(LIGHT, palette), usage)}@media (prefers-color-scheme: dark){${themeRules(applyPalette(DARK, palette), usage)}}`;
}

function markers(used: ReadonlySet<string>): string {
  return [
    "<defs>",
    `<marker id="head-sync" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path class="head" d="M0 0L10 5L0 10z" stroke-width="1"/></marker>`,
    `<marker id="head-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse"><path class="head-open" d="M1 1L9 5L1 9" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker>`,
    `<marker id="head-fail" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="12" markerHeight="12" orient="auto" markerUnits="userSpaceOnUse"><path class="head-open" d="M1 1L9 9M9 1L1 9" stroke-width="1.6" stroke-linecap="round"/></marker>`,
    ...Object.entries(END_MARKERS).flatMap(([name, marker]) => [
      used.has(name) ? endMarker(name, marker, false) : "",
      used.has(`${name}-start`) ? endMarker(name, marker, true) : "",
    ]),
    "</defs>",
  ].join("");
}

function endMarker(name: string, marker: { body: string; hollow?: boolean }, atStart: boolean): string {
  const filled = name === "diamond-filled" || name === "triangle-filled";
  const className = marker.hollow ? "head-hollow" : filled ? "head" : "head-open";
  const flip = atStart ? ' transform="translate(16 0) scale(-1 1)"' : "";
  const id = `end-${name}${atStart ? "-start" : ""}`;
  return `<marker id="${id}" viewBox="0 0 16 16" refX="${atStart ? 0 : 16}" refY="8" markerWidth="16" markerHeight="16" orient="auto" markerUnits="userSpaceOnUse"><path class="${className}" d="${marker.body}"${flip} stroke-width="1.4" stroke-linejoin="round"/></marker>`;
}

function renderItem(item: SceneItem): string {
  if (item.kind === "path") return `<path class="tone-${item.tone}-solid" transform="translate(${num(item.x)} ${num(item.y)})" d="${escape(item.path)}" fill-opacity="${num(item.opacity ?? 1)}"/>`;
  if (item.kind === "shape") return renderShape(item);
  if (item.kind === "line") return renderLine(item);
  if (item.kind === "band") return renderBand(item);
  return renderText(item);
}

function renderShape(item: ShapeItem): string {
  const { x, y, width, height } = item;
  const box = `x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}"`;
  const cx = x + width / 2;
  const cy = y + height / 2;
  switch (item.shape) {
    case "icon":
      return iconTile(item);
    case "point":
      return `<circle class="head" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2)}" stroke-width="2"/><circle class="bg" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2 - 3)}"/>`;
    case "circle":
      return `<ellipse class="${toneClass(item.tone, "-solid")}" cx="${num(cx)}" cy="${num(cy)}" rx="${num(width / 2)}" ry="${num(height / 2)}" fill-opacity="0.16"/><ellipse class="${toneClass(item.tone, "-line")}" cx="${num(cx)}" cy="${num(cy)}" rx="${num(width / 2)}" ry="${num(height / 2)}" fill="none" stroke-width="2"/>`;
    case "connector":
      return `<circle class="node" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2)}" stroke-width="1.5"/>`;
    case "region":
      return `<rect class="${toneClass(item.tone, "")}" ${box} rx="6" stroke-width="0"/>`;
    case "c4":
      return `<rect class="c4-${item.variant ?? "system"}" ${box} rx="10" stroke-width="1.5"/>`;
    case "lane":
      return `<rect class="lane-${item.tone ?? 0}" ${box} stroke-width="1"/><rect class="lane-head" x="${num(x)}" y="${num(y)}" width="${num(item.header ?? 0)}" height="${num(height)}" stroke-width="1"/>`;
    case "initial":
      return `<circle class="head" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2 - 2)}"/>`;
    case "final":
      return `<circle class="head-hollow" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2 - 1)}" stroke-width="1.5"/><circle class="head" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2 - 5)}"/>`;
    case "choice":
      return `<path class="node" d="M${num(cx)} ${num(y)}L${num(x + width)} ${num(cy)}L${num(cx)} ${num(y + height)}L${num(x)} ${num(cy)}Z" stroke-width="1.5" stroke-linejoin="round"/>`;
    case "event":
      return `<circle class="${toneClass(item.tone, "-solid")}" cx="${num(cx)}" cy="${num(cy)}" r="${num(width / 2)}"/>`;
    case "member":
      return `<rect class="${toneClass(item.tone, "")}" ${box} rx="6" stroke-width="1.2"/><path class="${toneClass(item.tone, "-solid")}" d="M${num(x)} ${num(y + (item.header ?? 4))}V${num(y + 6)}Q${num(x)} ${num(y)} ${num(x + 6)} ${num(y)}H${num(x + width - 6)}Q${num(x + width)} ${num(y)} ${num(x + width)} ${num(y + 6)}V${num(y + (item.header ?? 4))}Z"/>`;
    case "ellipse":
      return `<ellipse class="node" cx="${num(cx)}" cy="${num(cy)}" rx="${num(width / 2)}" ry="${num(height / 2)}" stroke-width="1.5"/>`;
    case "box":
      return `<rect class="node" ${box} rx="6" stroke-width="1.5"/>`;
    case "dashed":
      return `<rect class="node" ${box} rx="6" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    case "person":
      if (item.variant) return `<rect class="c4-${item.variant}" ${box} rx="10" stroke-width="1.5"/>${personGlyph(x + width / 2, y + 8, `c4-glyph-${item.variant}`)}`;
      return `<rect class="node" ${box} rx="6" stroke-width="1.5"/>${personGlyph(x + width / 2, y + 6, "glyph")}`;
    case "cylinder":
      return cylinder(x, y, width, height);
    case "note":
      return note(x, y, width, height);
    case "frame":
      return `<rect class="fragment" ${box} rx="4" stroke-width="1.2"/>`;
    case "tab":
      return tab(x, y, width, height);
    case "queue":
      return queue(x, y, width, height);
    case "terminal":
      return `<rect class="terminal" ${box} rx="${num(height / 2)}" stroke-width="1.5"/>`;
    case "decision":
      return decision(x, y, width, height);
    case "state":
      return `<rect class="node" ${box} rx="14" stroke-width="1.5"/>`;
    case "group":
      return `<rect class="group" ${box} rx="10" stroke-width="1.2" stroke-dasharray="5 4"/>`;
    case "record":
      return record(x, y, width, height, item.header ?? 0);
    case "topic":
      return `<rect class="${toneClass(item.tone, "")}" ${box} rx="${num(Math.min(10, height / 2))}" stroke-width="1.5"/>`;
    case "bar":
      return `<rect class="${toneClass(item.tone, "-solid")}" ${box} rx="4"/>`;
    case "milestone": {
      const cx = x + width / 2;
      const cy = y + height / 2;
      return `<path class="${toneClass(item.tone, "-solid")}" d="M${num(cx)} ${num(y)}L${num(x + width)} ${num(cy)}L${num(cx)} ${num(y + height)}L${num(x)} ${num(cy)}Z"/>`;
    }
  }
}

function iconTile(item: ShapeItem): string {
  const scale = item.width / 24;
  const inset = item.width * 0.18;
  const glyphScale = (item.width - inset * 2) / 24;
  const path = GLYPH_PATHS[item.glyph as keyof typeof GLYPH_PATHS] ?? GLYPH_PATHS.compute;
  return [
    `<rect class="${item.variant ?? "icon-generic"}" x="${num(item.x)}" y="${num(item.y)}" width="${num(item.width)}" height="${num(item.height)}" rx="${num(7 * scale)}"/>`,
    `<path class="icon-glyph" transform="translate(${num(item.x + inset)} ${num(item.y + inset)}) scale(${num(glyphScale)})" d="${path}" stroke-width="${num(1.9)}" stroke-linecap="round" stroke-linejoin="round"/>`,
  ].join("");
}

function renderBand(item: BandItem): string {
  const middle = (item.x0 + item.x1) / 2;
  const top = `M${num(item.x0)} ${num(item.y0)}C${num(middle)} ${num(item.y0)} ${num(middle)} ${num(item.y1)} ${num(item.x1)} ${num(item.y1)}`;
  const bottom = `L${num(item.x1)} ${num(item.y1 + item.thickness)}C${num(middle)} ${num(item.y1 + item.thickness)} ${num(middle)} ${num(item.y0 + item.thickness)} ${num(item.x0)} ${num(item.y0 + item.thickness)}Z`;
  return `<path class="tone-${item.tone}-solid" d="${top}${bottom}" fill-opacity="0.35"/>`;
}

function toneClass(tone: number | undefined, suffix: string): string {
  return tone === undefined ? "node" : `tone-${tone}${suffix}`;
}

function record(x: number, y: number, width: number, height: number, header: number): string {
  const r = 6;
  const right = x + width;
  const head = `M${num(x)} ${num(y + header)}V${num(y + r)}Q${num(x)} ${num(y)} ${num(x + r)} ${num(y)}H${num(right - r)}Q${num(right)} ${num(y)} ${num(right)} ${num(y + r)}V${num(y + header)}Z`;
  return [
    `<rect class="node" x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" rx="${r}" stroke-width="1.5"/>`,
    `<path class="record-head" d="${head}" stroke-width="1.5"/>`,
  ].join("");
}

function queue(x: number, y: number, width: number, height: number): string {
  const rx = Math.min(10, width / 8);
  const right = x + width;
  const bottom = y + height;
  const body = `M${num(x + rx)} ${num(y)}H${num(right - rx)}A${num(rx)} ${num(height / 2)} 0 0 1 ${num(right - rx)} ${num(bottom)}H${num(x + rx)}A${num(rx)} ${num(height / 2)} 0 0 1 ${num(x + rx)} ${num(y)}Z`;
  const rim = `M${num(right - rx)} ${num(y)}A${num(rx)} ${num(height / 2)} 0 0 0 ${num(right - rx)} ${num(bottom)}`;
  return `<path class="node" d="${body}" stroke-width="1.5"/><path class="node" d="${rim}" fill="none" stroke-width="1.5"/>`;
}

function decision(x: number, y: number, width: number, height: number): string {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const d = `M${num(cx)} ${num(y)}L${num(x + width)} ${num(cy)}L${num(cx)} ${num(y + height)}L${num(x)} ${num(cy)}Z`;
  return `<path class="node" d="${d}" stroke-width="1.5" stroke-linejoin="round"/>`;
}

function personGlyph(cx: number, top: number, className: string): string {
  const head = `<circle class="${className}" cx="${num(cx)}" cy="${num(top + 5)}" r="5" stroke-width="1.5"/>`;
  const body = `<path class="${className}" d="M${num(cx - 9)} ${num(top + 20)}Q${num(cx)} ${num(top + 6)} ${num(cx + 9)} ${num(top + 20)}" stroke-width="1.5" stroke-linecap="round"/>`;
  return head + body;
}

function cylinder(x: number, y: number, width: number, height: number): string {
  const ry = Math.min(7, height / 6);
  const right = x + width;
  const bottom = y + height;
  const body = `M${num(x)} ${num(y + ry)}A${num(width / 2)} ${num(ry)} 0 0 1 ${num(right)} ${num(y + ry)}V${num(bottom - ry)}A${num(width / 2)} ${num(ry)} 0 0 1 ${num(x)} ${num(bottom - ry)}Z`;
  const rim = `M${num(x)} ${num(y + ry)}A${num(width / 2)} ${num(ry)} 0 0 0 ${num(right)} ${num(y + ry)}`;
  return `<path class="node" d="${body}" stroke-width="1.5"/><path class="node" d="${rim}" fill="none" stroke-width="1.5"/>`;
}

function note(x: number, y: number, width: number, height: number): string {
  const fold = 10;
  const right = x + width;
  const outline = `M${num(x)} ${num(y)}H${num(right - fold)}L${num(right)} ${num(y + fold)}V${num(y + height)}H${num(x)}Z`;
  const corner = `M${num(right - fold)} ${num(y)}V${num(y + fold)}H${num(right)}`;
  return `<path class="note" d="${outline}" stroke-width="1.2"/><path class="note" d="${corner}" fill="none" stroke-width="1.2"/>`;
}

function tab(x: number, y: number, width: number, height: number): string {
  const cut = 8;
  const d = `M${num(x)} ${num(y)}H${num(x + width)}V${num(y + height - cut)}L${num(x + width - cut)} ${num(y + height)}H${num(x)}Z`;
  return `<path class="fragment-tab" d="${d}" stroke-width="1.2"/>`;
}

function lineClass(item: LineItem): string {
  if (item.tone !== undefined) return `tone-${item.tone}-line`;
  if (item.role === "dependency") return "dependency";
  if (item.role === "grid") return "grid";
  if (item.style === "lifeline" || item.style === "divider" || item.style === "rule" || item.style === "grid") return item.style;
  return "message";
}

function renderLine(item: LineItem): string {
  const width = item.style === "lifeline" || item.style === "grid" || item.style === "rule" ? 1 : item.tone !== undefined ? 2 : 1.5;
  const attributes = [`class="${lineClass(item)}"`, `fill="none"`, `stroke-width="${width}"`];
  if (DASHED_STYLES.has(item.style)) attributes.push(`stroke-dasharray="${item.style === "reply" ? "6 4" : "4 4"}"`);
  if (item.ends) {
    if (item.ends.start) attributes.push(`marker-start="url(#end-${item.ends.start}-start)"`);
    if (item.ends.end) attributes.push(`marker-end="url(#end-${item.ends.end})"`);
  } else {
    const marker = MARKER_FOR_STYLE[item.style];
    if (marker) attributes.push(`marker-end="url(#${marker})"`);
  }
  if (item.curve && item.points.length === 2) {
    const [a, b] = item.points as [Point, Point];
    const bend = (b.x - a.x) / 2;
    const d = `M${num(a.x)} ${num(a.y)}C${num(a.x + bend)} ${num(a.y)} ${num(b.x - bend)} ${num(b.y)} ${num(b.x)} ${num(b.y)}`;
    return `<path d="${d}" ${attributes.join(" ")}/>`;
  }
  const points = item.points.map((point) => `${num(point.x)},${num(point.y)}`).join(" ");
  return `<polyline points="${points}" ${attributes.join(" ")}/>`;
}

export function textClass(item: TextItem): string {
  return item.variant ? `c4-text-${item.variant}` : (TEXT_CLASS[item.role] ?? "t");
}

export function classColours(svg: string): Map<string, { fill?: string; stroke?: string }> {
  const css = /<style>([\s\S]*?)<\/style>/.exec(svg)?.[1] ?? "";
  const colours = new Map<string, { fill?: string; stroke?: string }>();
  for (const rule of css.matchAll(/\.([\w-]+)\{([^}]*)\}/g)) {
    const entry = colours.get(rule[1]!) ?? {};
    for (const declaration of rule[2]!.split(";")) {
      const [property, value] = declaration.split(":");
      if ((property === "fill" || property === "stroke") && value) entry[property] = value.trim();
    }
    colours.set(rule[1]!, entry);
  }
  return colours;
}

function renderText(item: TextItem): string {
  const className = textClass(item);
  const lineHeight = item.size * LINE_HEIGHT_RATIO;
  const spans = item.lines
    .map((line, index) => `<tspan x="${num(item.x)}"${index === 0 ? "" : ` dy="${num(lineHeight)}"`}>${escape(line)}</tspan>`)
    .join("");
  const attributes = [
    `x="${num(item.x)}"`,
    `y="${num(item.y)}"`,
    `font-size="${num(item.size)}"`,
    `font-weight="${CSS_WEIGHT[item.weight]}"`,
    `text-anchor="${item.anchor}"`,
  ];
  if (item.italic) attributes.push(`font-style="italic"`);
  if (!item.halo) return `<text class="${className}" ${attributes.join(" ")}>${spans}</text>`;
  const halo = `<text class="halo" ${attributes.join(" ")} fill="none" stroke-width="5" stroke-linejoin="round">${spans}</text>`;
  return `${halo}<text class="${className}" ${attributes.join(" ")}>${spans}</text>`;
}

export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
