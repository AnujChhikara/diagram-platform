export type PinPosition = { x: number; y: number };

const LAYOUT_LINE = /^\s*@layout\s*$/;
const PIN_LINE = /^(\s*)pin\s+([A-Za-z_]\w*)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$/;

function layoutStart(lines: readonly string[]): number {
  return lines.findIndex((line) => LAYOUT_LINE.test(line));
}

export function readPins(source: string): Map<string, PinPosition> {
  const lines = source.split("\n");
  const pins = new Map<string, PinPosition>();
  const start = layoutStart(lines);
  if (start < 0) return pins;
  for (const line of lines.slice(start + 1)) {
    const match = PIN_LINE.exec(line);
    if (match) pins.set(match[2]!, { x: Number(match[3]), y: Number(match[4]) });
  }
  return pins;
}

export function setPins(source: string, changes: ReadonlyMap<string, PinPosition | undefined>): string {
  const lines = source.split("\n");
  let start = layoutStart(lines);
  const pending = new Map(changes);
  if (start >= 0) {
    for (let index = lines.length - 1; index > start; index--) {
      const match = PIN_LINE.exec(lines[index]!);
      if (!match || !pending.has(match[2]!)) continue;
      const pin = pending.get(match[2]!);
      pending.delete(match[2]!);
      if (pin === undefined) lines.splice(index, 1);
      else lines[index] = `${match[1]}pin ${match[2]} ${Math.round(pin.x)} ${Math.round(pin.y)}`;
    }
  }
  const added = [...pending].filter((entry): entry is [string, PinPosition] => entry[1] !== undefined);
  if (added.length > 0) {
    while (lines.length > 0 && lines.at(-1)!.trim() === "") lines.pop();
    if (start < 0) {
      lines.push("", "@layout");
      start = lines.length - 1;
    }
    for (const [id, pin] of added) lines.push(`pin ${id} ${Math.round(pin.x)} ${Math.round(pin.y)}`);
    lines.push("");
  }
  return dropEmptyLayout(lines, start).join("\n");
}

export function clearPins(source: string): string {
  const pins = readPins(source);
  return setPins(source, new Map([...pins.keys()].map((id) => [id, undefined])));
}

function dropEmptyLayout(lines: string[], start: number): string[] {
  if (start < 0 || !LAYOUT_LINE.test(lines[start] ?? "")) return lines;
  if (lines.slice(start + 1).some((line) => line.trim() !== "" && !line.trim().startsWith("#"))) return lines;
  const kept = lines.slice(0, start);
  while (kept.length > 0 && kept.at(-1)!.trim() === "") kept.pop();
  kept.push("");
  return kept;
}
