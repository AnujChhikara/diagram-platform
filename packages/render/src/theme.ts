import { PROVIDER_COLOURS } from "./icons.ts";

export type Palette = {
  background: string;
  text: string;
  muted: string;
  line: string;
  lifeline: string;
  nodeFill: string;
  nodeStroke: string;
  noteFill: string;
  noteStroke: string;
  fragmentStroke: string;
  tabFill: string;
  groupFill: string;
  groupStroke: string;
  terminalFill: string;
  terminalStroke: string;
  recordHead: string;
  grid: string;
  onSolid: string;
  lanes: readonly [string, string];
  laneHead: string;
  tones: readonly { soft: string; strong: string }[];
};

export const LIGHT: Palette = {
  background: "#ffffff",
  text: "#1f2933",
  muted: "#52606d",
  line: "#3e4c59",
  lifeline: "#9aa5b1",
  nodeFill: "#eef2ff",
  nodeStroke: "#4c5bd4",
  noteFill: "#fff8db",
  noteStroke: "#d4a600",
  fragmentStroke: "#7b8794",
  tabFill: "#e4e7eb",
  groupFill: "#f5f7fa",
  groupStroke: "#9aa5b1",
  terminalFill: "#e0f5f2",
  terminalStroke: "#23917f",
  recordHead: "#dfe4fb",
  grid: "#e3e7ef",
  onSolid: "#ffffff",
  lanes: ["#f7f9fc", "#eef2f7"],
  laneHead: "#e6eaf1",
  tones: [
    { soft: "#eceefb", strong: "#4c5bd4" },
    { soft: "#e2f3f0", strong: "#1f8f7e" },
    { soft: "#f8efe0", strong: "#b7791f" },
    { soft: "#f9e6ec", strong: "#c2416b" },
    { soft: "#efe9fa", strong: "#7a4fd0" },
    { soft: "#e3eff8", strong: "#2b7bb9" },
  ],
};

export const DARK: Palette = {
  background: "#0d1117",
  text: "#e6edf3",
  muted: "#9da7b3",
  line: "#c9d1d9",
  lifeline: "#6e7681",
  nodeFill: "#1c2541",
  nodeStroke: "#7c8cff",
  noteFill: "#3a3214",
  noteStroke: "#c9a227",
  fragmentStroke: "#8b949e",
  tabFill: "#21262d",
  groupFill: "#161b22",
  groupStroke: "#484f58",
  terminalFill: "#0f2e2b",
  terminalStroke: "#3fb5a7",
  recordHead: "#263166",
  grid: "#262c38",
  onSolid: "#0d1117",
  lanes: ["#11161e", "#161c26"],
  laneHead: "#1c2330",
  tones: [
    { soft: "#1f2547", strong: "#8b97ff" },
    { soft: "#133a35", strong: "#44c2b0" },
    { soft: "#3a2e17", strong: "#e0a84a" },
    { soft: "#3c1d29", strong: "#f27a9b" },
    { soft: "#2b2147", strong: "#b59bff" },
    { soft: "#16304a", strong: "#6cb5ef" },
  ],
};

const C4_COLOURS: Record<string, { fill: string; stroke: string; text: string }> = {
  person: { fill: "#08427b", stroke: "#052e56", text: "#ffffff" },
  system: { fill: "#1168bd", stroke: "#0b4884", text: "#ffffff" },
  container: { fill: "#438dd5", stroke: "#2e6295", text: "#ffffff" },
  component: { fill: "#85bbf0", stroke: "#5d82a8", text: "#0b2440" },
  external: { fill: "#8a8f98", stroke: "#60646b", text: "#ffffff" },
};

function c4Rules(variants: ReadonlySet<string>): string {
  return Object.entries(C4_COLOURS)
    .filter(([variant]) => variants.has(variant))
    .map(([variant, colour]) => `.c4-${variant}{fill:${colour.fill};stroke:${colour.stroke}}.c4-text-${variant}{fill:${colour.text}}.c4-glyph-${variant}{fill:none;stroke:${colour.text}}`)
    .join("");
}

function iconRules(variants: ReadonlySet<string>): string {
  const providers = Object.entries(PROVIDER_COLOURS).filter(([provider]) => variants.has(`icon-${provider}`));
  if (providers.length === 0) return "";
  return `${providers.map(([provider, colour]) => `.icon-${provider}{fill:${colour}}`).join("")}.icon-glyph{fill:none;stroke:#ffffff}`;
}

export type Usage = { tones: ReadonlySet<number>; variants: ReadonlySet<string>; lanes: boolean };

/** Diagram-supplied slots that replace a theme palette's own values. Missing slots keep the theme. */
export type PaletteOverride = {
  [K in Exclude<keyof Palette, "lanes" | "tones">]?: string | undefined;
} & {
  tones?: ({ soft?: string | undefined; strong?: string | undefined } | undefined)[];
};

function hexToRgb(hex: string): [number, number, number] {
  const digits = hex.length === 3 ? hex.replace(/./g, "$&$&").slice(1) : hex.slice(1);
  return [0, 1, 2].map((i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16)) as [number, number, number];
}

function normaliseHex(hex: string): string {
  if (hex.length === 4) return `#${hex[1]!.repeat(2)}${hex[2]!.repeat(2)}${hex[3]!.repeat(2)}`;
  return hex.toLowerCase();
}

function rgbToHex([red, green, blue]: [number, number, number]): string {
  const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}

/** When a diagram supplies only the accent, the soft wash is a blend of it over the background. */
function deriveSoft(strong: string, background: string): string {
  const [sr, sg, sb] = hexToRgb(strong);
  const [br, bg, bb] = hexToRgb(background);
  return rgbToHex([br * 0.86 + sr * 0.14, bg * 0.86 + sg * 0.14, bb * 0.86 + sb * 0.14]);
}

export function applyPalette(base: Palette, overrides: PaletteOverride | undefined): Palette {
  if (overrides === undefined) return base;
  const palette: Palette = { ...base };
  for (const key of Object.keys(base).filter((key) => key !== "lanes" && key !== "tones")) {
    const value = (overrides as Record<string, string | undefined>)[key];
    if (value !== undefined) (palette as unknown as Record<string, string>)[key] = normaliseHex(value);
  }
  const tones: { soft: string; strong: string }[] = base.tones.map((tone) => ({ soft: tone.soft, strong: tone.strong }));
  overrides.tones?.forEach((tone, index) => {
    if (tone === undefined) return;
    const fallback = base.tones[index % base.tones.length]!;
    const strong = tone.strong !== undefined ? normaliseHex(tone.strong) : fallback.strong;
    const soft = tone.soft !== undefined
      ? normaliseHex(tone.soft)
      : tone.strong !== undefined
        ? deriveSoft(strong, palette.background)
        : fallback.soft;
    tones[index] = { soft, strong };
  });
  palette.tones = tones;
  return palette;
}

const NO_USAGE: Usage = { tones: new Set(), variants: new Set(), lanes: false };

export function themeRules(palette: Palette, usage: Usage = NO_USAGE): string {
  const tones = usage.tones;
  return [
    `.bg{fill:${palette.background}}`,
    `.t{fill:${palette.text}}`,
    `.t-muted{fill:${palette.muted}}`,
    `.halo{stroke:${palette.background}}`,
    `.node{fill:${palette.nodeFill};stroke:${palette.nodeStroke}}`,
    `.terminal{fill:${palette.terminalFill};stroke:${palette.terminalStroke}}`,
    `.group{fill:${palette.groupFill};stroke:${palette.groupStroke}}`,
    `.glyph{fill:none;stroke:${palette.nodeStroke}}`,
    `.lifeline{stroke:${palette.lifeline}}`,
    `.message{stroke:${palette.line}}`,
    `.head{fill:${palette.line};stroke:${palette.line}}`,
    `.head-open{fill:none;stroke:${palette.line}}`,
    `.note{fill:${palette.noteFill};stroke:${palette.noteStroke}}`,
    `.fragment{fill:none;stroke:${palette.fragmentStroke}}`,
    `.fragment-tab{fill:${palette.tabFill};stroke:${palette.fragmentStroke}}`,
    `.divider{stroke:${palette.fragmentStroke}}`,
    `.head-hollow{fill:${palette.background};stroke:${palette.line}}`,
    `.record-head{fill:${palette.recordHead};stroke:${palette.nodeStroke}}`,
    `.rule{stroke:${palette.nodeStroke}}`,
    `.grid{stroke:${palette.grid}}`,
    `.dependency{stroke:${palette.muted}}`,
    `.t-accent{fill:${palette.nodeStroke}}`,
    `.t-on-solid{fill:${palette.onSolid}}`,
    usage.lanes
      ? `.lane-0{fill:${palette.lanes[0]};stroke:${palette.grid}}.lane-1{fill:${palette.lanes[1]};stroke:${palette.grid}}.lane-head{fill:${palette.laneHead};stroke:${palette.grid}}`
      : "",
    c4Rules(usage.variants),
    iconRules(usage.variants),
    ...[...tones]
      .sort((a, b) => a - b)
      .map((index) => {
        const tone = palette.tones[index % palette.tones.length]!;
        return `.tone-${index}{fill:${tone.soft};stroke:${tone.strong}}.tone-${index}-solid{fill:${tone.strong}}.tone-${index}-line{stroke:${tone.strong}}`;
      }),
  ].join("");
}
