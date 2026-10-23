/**
 * Reading and writing the `colors` block in a source file, without a full
 * parse: the editor uses it to show and change a diagram's palette.
 */

const COLORS_LINE = /^\s*colors\s*\{\s*$/;
const CLOSE_LINE = /^\s*\}\s*$/;
const SLOT_LINE = /^\s*([A-Za-z]\w*)\s+(.*?)\s*$/;

export type ColorSlot = { slot: string; value: string };

function blockRange(lines: readonly string[]): { start: number; end: number } | undefined {
  const start = lines.findIndex((line) => COLORS_LINE.test(line));
  if (start < 0) return undefined;
  for (let index = start + 1; index < lines.length; index++) {
    if (CLOSE_LINE.test(lines[index]!)) return { start, end: index };
  }
  return undefined;
}

/** The slots in the file, in the order they appear, with their raw value text. */
export function readColors(source: string): ColorSlot[] {
  const lines = source.split("\n");
  const range = blockRange(lines);
  if (range === undefined) return [];
  const slots: ColorSlot[] = [];
  for (const line of lines.slice(range.start + 1, range.end)) {
    const match = SLOT_LINE.exec(line);
    if (match && match[2] !== "") slots.push({ slot: match[1]!, value: match[2]! });
  }
  return slots;
}

/** The colour of one slot, or undefined when the file does not set it. */
export function readColor(source: string, slot: string): string | undefined {
  return readColors(source).find((entry) => entry.slot === slot)?.value;
}

/**
 * Applies slot changes to the file. A change of `undefined` removes the slot;
 * the whole block goes when the last slot is removed.
 */
export function setColors(source: string, changes: ReadonlyMap<string, string | undefined>): string {
  const lines = source.split("\n");
  const pending = new Map(changes);
  let range = blockRange(lines);
  if (range !== undefined) {
    for (let index = range.end - 1; index > range.start; index--) {
      const match = SLOT_LINE.exec(lines[index]!);
      if (!match || !pending.has(match[1]!)) continue;
      const change = pending.get(match[1]!);
      pending.delete(match[1]!);
      if (change === undefined) lines.splice(index, 1);
      else lines[index] = `  ${match[1]} ${change}`;
    }
    range = blockRange(lines);
  }
  const added = [...pending].filter((entry): entry is [string, string] => entry[1] !== undefined);
  if (added.length > 0) {
    if (range === undefined) {
      const header = lines.length > 0 ? 1 : 0;
      const before = lines[header - 1]?.trim() === "" ? [] : [""];
      const after = lines[header]?.trim() === "" ? [] : [""];
      lines.splice(header, 0, ...before, "colors {", ...added.map(([slot, value]) => `  ${slot} ${value}`), "}", ...after);
      return lines.join("\n");
    }
    lines.splice(range.end, 0, ...added.map(([slot, value]) => `  ${slot} ${value}`));
  }
  if (range !== undefined && readColors(lines.join("\n")).length === 0) {
    lines.splice(range.start, range.end - range.start + 1);
    if (lines[range.start]?.trim() === "") lines.splice(range.start, 1);
  }
  return lines.join("\n");
}

/** Removes the whole block. */
export function clearColors(source: string): string {
  const slots = readColors(source);
  if (slots.length === 0) return source;
  return setColors(source, new Map(slots.map((entry) => [entry.slot, undefined])));
}
