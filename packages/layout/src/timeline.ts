import { measureText, widestLine, wrapText } from "@dg/fonts";
import type { Document } from "@dg/model";
import { LINE_HEIGHT_RATIO, finishScene, textBlock, type SceneItem, type Scene } from "./scene.ts";
import { ROW_GAP, wrapRows } from "./wrap.ts";

const WHEN_FONT = 14;
const EVENT_FONT = 13;
const SECTION_FONT = 12;
const CARD_PAD_X = 12;
const CARD_PAD_Y = 8;
const CARD_GAP = 10;
const CARD_MAX_TEXT = 170;
const COLUMN_MIN = 150;
const COLUMN_GAP = 20;
const DOT = 12;
const SECTION_HEIGHT = 26;
const AXIS_GAP = 30;
const TONES = 6;

type Period = { when: string; events: string[]; section: number };

export function periods(doc: Document): { periods: Period[]; sections: string[] } {
  const sections: string[] = [];
  const result: Period[] = [];
  let section = -1;
  for (const node of doc.nodes) {
    if (node.type === "section") {
      sections.push(node.label ?? "");
      section = sections.length - 1;
      continue;
    }
    const when = node.attrs.when ?? "";
    const last = result.at(-1);
    if (last && last.when === when && last.section === section) last.events.push(node.label ?? "");
    else result.push({ when, events: [node.label ?? ""], section });
  }
  return { periods: result, sections };
}

export function layoutTimeline(doc: Document): Scene {
  const { periods: list, sections } = periods(doc);
  const hasSections = sections.length > 0;
  const columns = list.map((period) => {
    const cards = period.events.map((event) => wrapText(event, EVENT_FONT, CARD_MAX_TEXT));
    const width = Math.max(
      COLUMN_MIN,
      measureText(period.when, WHEN_FONT, "semibold") + 16,
      ...cards.map((lines) => widestLine(lines, EVENT_FONT) + CARD_PAD_X * 2),
    );
    return { period, cards, width: Math.ceil(width) };
  });
  const items: SceneItem[] = [];
  let rowTop = 0;
  for (const row of wrapRows(columns.map((column) => column.width), COLUMN_GAP)) {
    const bottom = layoutRow(row.map((index) => columns[index]!), sections, hasSections, rowTop, items);
    rowTop = bottom + ROW_GAP;
  }
  return finishScene(items, doc.title);
}

type Column = { period: Period; cards: string[][]; width: number };

function layoutRow(columns: readonly Column[], sections: readonly string[], hasSections: boolean, rowTop: number, out: SceneItem[]): number {
  const whenTop = rowTop + (hasSections ? SECTION_HEIGHT + 12 : 0);
  const axisY = whenTop + WHEN_FONT * LINE_HEIGHT_RATIO + 14;
  const items: SceneItem[] = [];
  const bands: SceneItem[] = [];
  let x = 0;
  let bottom = axisY;
  const lefts: number[] = [];
  for (const column of columns) {
    lefts.push(x);
    const center = x + column.width / 2;
    const tone = column.period.section >= 0 ? column.period.section % TONES : 0;
    items.push(textBlock("period-label", center, whenTop, [column.period.when], "middle", WHEN_FONT, "semibold"));
    items.push({ kind: "shape", role: "event", shape: "event", x: center - DOT / 2, y: axisY - DOT / 2, width: DOT, height: DOT, tone });
    let cardTop = axisY + AXIS_GAP;
    items.push({ kind: "line", role: "grid", style: "rule", points: [{ x: center, y: axisY + DOT / 2 }, { x: center, y: cardTop }], tone });
    for (const lines of column.cards) {
      const height = lines.length * EVENT_FONT * LINE_HEIGHT_RATIO + CARD_PAD_Y * 2;
      items.push({ kind: "shape", role: "event", shape: "topic", x, y: cardTop, width: column.width, height, tone });
      items.push(textBlock("event-label", center, cardTop + CARD_PAD_Y, lines, "middle", EVENT_FONT));
      bottom = Math.max(bottom, cardTop + height);
      cardTop += height + CARD_GAP;
    }
    x += column.width + COLUMN_GAP;
  }
  const right = Math.max(0, x - COLUMN_GAP);
  const axis: SceneItem = { kind: "line", role: "edge", style: "sync", points: [{ x: -12, y: axisY }, { x: right + 20, y: axisY }] };
  if (hasSections) {
    sections.forEach((label, index) => {
      const members = columns.map((column, position) => ({ column, position })).filter(({ column }) => column.period.section === index);
      if (members.length === 0) return;
      const left = lefts[members[0]!.position]!;
      const last = members.at(-1)!;
      const width = lefts[last.position]! + last.column.width - left;
      bands.push({ kind: "shape", role: "event", shape: "topic", x: left, y: rowTop, width, height: SECTION_HEIGHT, tone: index % TONES });
      bands.push(textBlock("section-label", left + width / 2, rowTop + (SECTION_HEIGHT - SECTION_FONT * LINE_HEIGHT_RATIO) / 2, [label], "middle", SECTION_FONT, "semibold"));
    });
  }
  out.push(axis, ...bands, ...items);
  return bottom;
}
