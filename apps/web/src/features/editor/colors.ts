import { LIGHT } from "@dg/render/theme";
import { readColors, setColors } from "@dg/dsl";

export type ColorSlot = {
  slot: string;
  label: string;
  group: string;
  /** The theme's own colour, shown until the diagram overrides it. */
  fallback: string;
};

const TONE_SLOTS = ["tone1", "tone2", "tone3", "tone4", "tone5", "tone6"];

export const COLOR_SLOTS: readonly ColorSlot[] = [
  { slot: "background", label: "Background", group: "Canvas", fallback: LIGHT.background },
  { slot: "text", label: "Text", group: "Canvas", fallback: LIGHT.text },
  { slot: "muted", label: "Muted text", group: "Canvas", fallback: LIGHT.muted },
  { slot: "line", label: "Lines and arrows", group: "Canvas", fallback: LIGHT.line },
  { slot: "nodeFill", label: "Node fill", group: "Nodes", fallback: LIGHT.nodeFill },
  { slot: "nodeStroke", label: "Node outline", group: "Nodes", fallback: LIGHT.nodeStroke },
  { slot: "noteFill", label: "Note fill", group: "Nodes", fallback: LIGHT.noteFill },
  { slot: "noteStroke", label: "Note outline", group: "Nodes", fallback: LIGHT.noteStroke },
  { slot: "groupFill", label: "Group fill", group: "Nodes", fallback: LIGHT.groupFill },
  { slot: "groupStroke", label: "Group outline", group: "Nodes", fallback: LIGHT.groupStroke },
  { slot: "terminalFill", label: "Terminal fill", group: "Nodes", fallback: LIGHT.terminalFill },
  { slot: "terminalStroke", label: "Terminal outline", group: "Nodes", fallback: LIGHT.terminalStroke },
  ...TONE_SLOTS.map((slot, index) => ({
    slot,
    label: `Accent ${index + 1}`,
    group: "Accents",
    fallback: LIGHT.tones[index]!.strong,
  })),
];

const HEX = /"(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}))"/g;

function hexes(value: string): string[] {
  return [...value.matchAll(HEX)].map((match) => match[1]!);
}

/** The colours a file sets, by slot. A tone reports its strong colour. */
export function colorsOf(source: string): Map<string, string> {
  const colors = new Map<string, string>();
  for (const entry of readColors(source)) {
    const found = hexes(entry.value);
    if (found.length > 0) colors.set(entry.slot, found[found.length - 1]!);
  }
  return colors;
}

/**
 * Writes the chosen colours into the source. A tone that had an explicit soft
 * colour keeps it; only the strong colour is replaced.
 */
export function applyColors(source: string, values: ReadonlyMap<string, string | undefined>): string {
  const existing = readColors(source);
  const changes = new Map<string, string | undefined>();
  for (const [slot, value] of values) {
    if (value === undefined) {
      changes.set(slot, undefined);
      continue;
    }
    const before = existing.find((entry) => entry.slot === slot);
    const found = before === undefined ? [] : hexes(before.value);
    changes.set(slot, found.length === 2 ? `"${found[0]}" "${value}"` : `"${value}"`);
  }
  return setColors(source, changes);
}
