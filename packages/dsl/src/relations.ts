import type { EdgeEnd, EdgeStyle } from "@dg/model";

export type Relation = {
  from: string;
  to: string;
  ends: { from: EdgeEnd; to: EdgeEnd };
  style: EdgeStyle;
  label?: string;
  fromColumn: number;
  toColumn: number;
};

const ER_LEFT: Record<string, EdgeEnd> = { "||": "one", "|o": "zero-or-one", "}o": "zero-or-many", "}|": "one-or-many" };
const ER_RIGHT: Record<string, EdgeEnd> = { "||": "one", "o|": "zero-or-one", "o{": "zero-or-many", "|{": "one-or-many" };
const CLASS_LEFT: Record<string, EdgeEnd> = { "": "none", "<|": "triangle", "<": "arrow", "*": "diamond-filled", o: "diamond" };
const CLASS_RIGHT: Record<string, EdgeEnd> = { "": "none", "|>": "triangle", ">": "arrow", "*": "diamond-filled", o: "diamond" };

const ID = "([A-Za-z_]\\w*)";
const LABEL = `(?:\\s*:\\s*(.*?)|\\s+"((?:[^"\\\\]|\\\\.)*)")?\\s*$`;
const ER_RELATION = new RegExp(`^(\\s*)${ID}(\\s+)(\\|\\||\\|o|\\}o|\\}\\|)(--|\\.\\.)(\\|\\||o\\||o\\{|\\|\\{)\\s+${ID}${LABEL}`);
const CLASS_RELATION = new RegExp(`^(\\s*)${ID}(\\s+)(<\\||<|\\*|o)?(--|\\.\\.)(\\|>|>|\\*|o)?\\s+${ID}${LABEL}`);

function unescape(text: string): string {
  return text.replace(/\\(.)/g, "$1");
}

function build(match: RegExpExecArray, left: EdgeEnd, right: EdgeEnd, line: string, to: string): Relation {
  const [, indent = "", from = "", gap = "", leftText = "", lineText = "", rightText = ""] = match;
  const arrowEnd = indent.length + from.length + gap.length + leftText.length + lineText.length + rightText.length;
  const relation: Relation = {
    from,
    to,
    ends: { from: left, to: right },
    style: lineText === ".." ? "reply" : "sync",
    fromColumn: indent.length + 1,
    toColumn: line.indexOf(to, arrowEnd) + 1,
  };
  const label = match[8] !== undefined && match[8] !== "" ? match[8] : match[9] !== undefined ? unescape(match[9]) : undefined;
  if (label !== undefined) relation.label = label;
  return relation;
}

export function matchErRelation(line: string): Relation | undefined {
  const match = ER_RELATION.exec(line);
  if (!match) return undefined;
  return build(match, ER_LEFT[match[4]!]!, ER_RIGHT[match[6]!]!, line, match[7]!);
}

export function matchClassRelation(line: string): Relation | undefined {
  const match = CLASS_RELATION.exec(line);
  if (!match) return undefined;
  return build(match, CLASS_LEFT[match[4] ?? ""]!, CLASS_RIGHT[match[6] ?? ""]!, line, match[7]!);
}

const ER_LEFT_TEXT = Object.fromEntries(Object.entries(ER_LEFT).map(([text, end]) => [end, text])) as Record<string, string>;
const ER_RIGHT_TEXT = Object.fromEntries(Object.entries(ER_RIGHT).map(([text, end]) => [end, text])) as Record<string, string>;
const CLASS_LEFT_TEXT = Object.fromEntries(Object.entries(CLASS_LEFT).map(([text, end]) => [end, text])) as Record<string, string>;
const CLASS_RIGHT_TEXT = Object.fromEntries(Object.entries(CLASS_RIGHT).map(([text, end]) => [end, text])) as Record<string, string>;

export function relationArrow(kind: "er" | "class", ends: { from: EdgeEnd; to: EdgeEnd }, style: EdgeStyle): string {
  const line = style === "reply" ? ".." : "--";
  if (kind === "er") return `${ER_LEFT_TEXT[ends.from] ?? "||"}${line}${ER_RIGHT_TEXT[ends.to] ?? "||"}`;
  return `${CLASS_LEFT_TEXT[ends.from] ?? ""}${line}${CLASS_RIGHT_TEXT[ends.to] ?? ""}`;
}

export type GanttTiming = { duration?: string; after: string[]; on?: string; afterColumn: number };

const GANTT_TIMING = /^(?:(\d+(?:\.\d+)?)\s*([dw])\b)?\s*(?:after\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*))?\s*(?:on\s+(\S+))?\s*$/;

export function parseGanttTiming(text: string): GanttTiming | undefined {
  const match = GANTT_TIMING.exec(text);
  if (!match) return undefined;
  const timing: GanttTiming = {
    after: match[3] ? match[3].split(",").map((id) => id.trim()) : [],
    afterColumn: match[3] ? text.indexOf(match[3]) : 0,
  };
  if (match[1]) timing.duration = `${Number(match[1])}${match[2]}`;
  if (match[4]) timing.on = match[4];
  return timing;
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

export function durationDays(duration: string): number {
  const amount = Number(duration.slice(0, -1));
  return duration.endsWith("w") ? amount * 7 : amount;
}
