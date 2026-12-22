import { kindCapabilities } from "@dg/model";
import { ICONS, KINDS, NODE_INFO, PROVIDERS, PROVIDER_NAMES, type KindSpec } from "@dg/model";

const GENERAL = `# dg language reference

dg turns short text files (.dg) into diagrams. One statement per line. The first line names the kind and an optional "Title". A line starting with # is a comment. Ids are [A-Za-z_][A-Za-z0-9_]*. Labels are "quoted". Attributes are key=value (quote values with spaces). Statements may come in any order; the formatter prints canonical order.

Node declaration: <type> <id> ["Label"] [key=value ...] [{ children }]
Undeclared ids used in a connection become nodes of the kind's default type (unless the file has \`use\`).

## Shared statements
use ./system.dg            reuse nodes from a model file (relative to this file)
direction right|down       model, architecture, flow, state, er, class and c4 (swimlanes always run right)
show a, b / hide c         pick what an architecture view draws

## Colours (top level, closes with })
colors {
  nodeFill "#e0f2fe"      quoted hex colours, #rgb or #rrggbb
  nodeStroke "#0284c7"
  tone1 "#7c3aed"         an accent on its own; the soft wash is derived from it
  tone2 "#f9e6ec" "#c2416b"   soft then strong
}
Slots: background, text, muted, line, lifeline, nodeFill, nodeStroke, noteFill, noteStroke, fragmentStroke, tabFill, groupFill, groupStroke, terminalFill, terminalStroke, recordHead, grid, onSolid, laneHead, tone1 to tone6.
Colours sit on top of the light or dark palette, so one block works for both.

## Arrows (graph and sequence kinds)
->  sync    ->>  async    -->  reply (dashed)    -x  fail
a -> b "label"   (also accepted: a -> b: label; sequence messages use a -> b: label)
There is no two-way arrow: for reads and writes, draw two arrows, a -> b "reads" and b -> a "writes", or one arrow labelled "reads and writes".

## Layout hints (end of file)
@layout
pin api 120 80             top-left corner of a node or group, in layout units (graph kinds only)
Unpinned nodes are still laid out automatically. The render tool lists every node's position; use the pin and unpin edits to move things.
Pins are absolute: they do not change with direction, so remove or redo pins after switching direction. A group grows to hold its pinned children, and nodes that are not in the group are moved clear of it.`;

const ERRORS = `## Errors
Each error has a code, line, column and often a fix {line, column, endColumn, text}. Apply the fix and validate again.
E001 bad character, E002 unterminated string, E101 header, E102 unknown statement, E103 duplicate id, E104 unknown node, E105 not closed, E106 stray close, E107 bad attribute or column key, E108 bad direction, E109 not allowed in this kind, E110 bad layout, E111 missing argument, E112 unexpected token, E113 used file missing, E115 bad value (date, duration, amount, coordinate or set count), E116 loop (task dependencies or Sankey flows), W201 likely typo (warning), W202 unknown icon (warning).

## Making it read well on a page
A Google Docs page is about 624 pt wide, so a diagram wider than about 1,000 px is shrunk until its smallest text is hard to read.
- More than five boxes in a chain: use direction down rather than right.
- Many nodes: split them into a model and several architecture views (use, show).
- Keep labels short; put detail in desc= (C4) or a note.
- render (MCP), dg render and the editor report layout notes: overlapping nodes or labels, edges through nodes, crossings and small text. Fix them before exporting.

## Working with local MCP tools
After pnpm install, configure your MCP client to launch node /path/to/diagram-platform/apps/mcp/src/main.ts over stdio. The tools operate separately from browser storage. Check how your AI client handles diagram content before sharing it.
1. list_kinds to pick a kind, or language_reference once for everything. 2. Write the diagram as text, or send it as a JSON model. 3. validate and apply every fix. 4. render as png to look at it, and act on its layout notes. 5. Use edit for small changes. 6. export to a file.`;

export function kindReference(spec: KindSpec): string {
  const types = spec.nodeTypes.map((type) => `${type} (${NODE_INFO[type].summary})`).join(", ");
  return [
    `## ${spec.name}: ${spec.kind}`,
    spec.summary,
    `Node types: ${types}.`,
    ...spec.notes,
    `Mermaid export: ${kindCapabilities(spec).mermaidExport}; PDF requires the Node runtime.`,
    "Example:",
    ...spec.example.split("\n").map((line) => `    ${line}`),
  ].join("\n");
}

export function iconReference(): string {
  const groups = PROVIDERS.map((provider) => {
    const names = Object.entries(ICONS)
      .filter(([, icon]) => icon.provider === provider)
      .map(([name]) => name);
    return `${PROVIDER_NAMES[provider]}: ${names.join(", ")}`;
  });
  return ["## Icons", "Put icon=<name> on a node in a model, architecture, flow or swimlane to draw a service icon; the service name appears under the label.", ...groups].join("\n");
}

export function buildReference(): string {
  return [GENERAL, ...Object.values(KINDS).map(kindReference), iconReference(), ERRORS].join("\n\n") + "\n";
}

export type IconEntry = { name: string; title: string; provider: string; glyph: string };

export function listIcons(query?: string): IconEntry[] {
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const entries = Object.entries(ICONS).map(([name, icon]) => ({ name, title: icon.title, provider: icon.provider, glyph: icon.glyph }));
  const haystack = (entry: IconEntry): string => `${entry.name} ${entry.title} ${entry.provider} ${PROVIDER_NAMES[entry.provider as keyof typeof PROVIDER_NAMES]} ${entry.glyph}`.toLowerCase();
  const all = entries.filter((entry) => words.every((word) => haystack(entry).includes(word)));
  if (all.length > 0 || words.length < 2) return all;
  return entries.filter((entry) => words.some((word) => haystack(entry).includes(word)));
}

export function listKinds() {
  return Object.values(KINDS).map((spec) => ({ kind: spec.kind, name: spec.name, summary: spec.summary, nodeTypes: spec.nodeTypes, example: spec.example, ...kindCapabilities(spec) }));
}
