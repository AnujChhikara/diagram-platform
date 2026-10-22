const QUOTED = '"(?:[^"\\\\]|\\\\.)*"';
const NUMBER = "-?\\d+(?:\\.\\d+)?|-?\\.\\d+";

export const AXIS_LINE = /^\s*([xy])-axis\s+(.*?)\s*$/;

export const QUADRANT_SLOTS: Record<string, string> = {
  "top-right": "topRight",
  "top-left": "topLeft",
  "bottom-left": "bottomLeft",
  "bottom-right": "bottomRight",
  "quadrant-1": "topRight",
  "quadrant-2": "topLeft",
  "quadrant-3": "bottomLeft",
  "quadrant-4": "bottomRight",
};

export const QUADRANT_ORDER = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

export const QUADRANT_WORD: Record<(typeof QUADRANT_ORDER)[number], string> = {
  topLeft: "top-left",
  topRight: "top-right",
  bottomLeft: "bottom-left",
  bottomRight: "bottom-right",
};

export const CHART_WORDS = ["x-axis", "y-axis", ...Object.keys(QUADRANT_SLOTS)];

export const QUADRANT_LINE = new RegExp(`^\\s*(${Object.keys(QUADRANT_SLOTS).join("|")})\\s+(.*\\S)\\s*$`);

export const POINT_LINE = new RegExp(`^\\s*(${QUOTED}|.+?)\\s*:\\s*\\[?\\s*(${NUMBER})\\s*,\\s*(${NUMBER})\\s*\\]?\\s*$`);

export const SANKEY_LINE = new RegExp(`^\\s*(${QUOTED}|.+?)\\s*->\\s*(${QUOTED}|.+?)\\s*:\\s*(\\S+)\\s*$`);

export const SET_LINE = /^\s*([A-Za-z_]\w*(?:\s*&\s*[A-Za-z_]\w*)*)\s*:\s*(.*\S)\s*$/;

const AMOUNT = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

export function unquote(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1).replace(/\\(.)/g, "$1");
  return trimmed;
}

export function splitAxis(text: string): [string, string | undefined] {
  const parts = text.split(/\s*(?:-->|->)\s*/);
  const low = unquote(parts[0] ?? "");
  const high = parts.length > 1 ? unquote(parts.slice(1).join(" -> ")) : undefined;
  return [low, high === "" ? undefined : high];
}

export function parseAmount(text: string): number | undefined {
  if (!AMOUNT.test(text)) return undefined;
  const value = Number(text.replace(/,/g, ""));
  return value > 0 ? value : undefined;
}

export function stageId(label: string, taken: ReadonlySet<string>): string {
  let base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (base === "") base = "stage";
  if (/^\d/.test(base)) base = `n${base}`;
  let id = base;
  for (let suffix = 2; taken.has(id); suffix++) id = `${base}_${suffix}`;
  return id;
}

export function needsQuotes(name: string, reserved: RegExp): boolean {
  return name === "" || name.startsWith('"') || name !== name.trim() || reserved.test(name);
}
