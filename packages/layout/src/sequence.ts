import { measureText, widestLine, wrapText } from "@dg/fonts";
import type { Document, Node, Step } from "@dg/model";
import {
  ASCENT_RATIO,
  EMPTY_BOUNDS,
  LINE_HEIGHT_RATIO,
  finishScene,
  isEmpty,
  itemBounds,
  union,
  type Bounds,
  type Scene,
  type SceneItem,
  type ShapeKind,
} from "./scene.ts";

const FONT = 14;
const LINE = FONT * LINE_HEIGHT_RATIO;

const BOX_PAD_X = 16;
const BOX_PAD_Y = 10;
const BOX_MIN_WIDTH = 110;
const BOX_MAX_TEXT = 180;
const PERSON_GLYPH = 24;
const COLUMN_GAP = 48;

const LABEL_PAD = 18;
const LABEL_MAX_TEXT = 300;
const LABEL_TO_LINE = 6;
const ROW_GAP = 18;
const FIRST_ROW_GAP = 28;

const SELF_WIDTH = 40;
const SELF_HEIGHT = 26;
const SELF_LABEL_GAP = 8;

const NOTE_PAD = 10;
const NOTE_MIN_WIDTH = 90;
const NOTE_MAX_TEXT = 220;
const NOTE_OVERHANG = 24;
const NOTE_CLEARANCE = 12;

const FRAGMENT_PAD = 14;
const FRAGMENT_TAB_PAD = 8;
const FRAGMENT_HEADER = LINE + 12;
const FRAGMENT_BOTTOM_PAD = 10;
const FRAGMENT_GUARD_GAP = 10;

const SHAPE_FOR_TYPE: Record<string, ShapeKind> = {
  person: "person",
  store: "cylinder",
  external: "dashed",
};

export type SequenceContext = { nodes?: readonly Node[] };

type Participant = { id: string; node: Node | undefined; lines: string[]; width: number };

type Requirement = { from: number; to: number; need: number };

export function layoutSequence(doc: Document, context: SequenceContext = {}): Scene {
  const steps = doc.steps ?? [];
  const participants = collectParticipants(doc, steps, context.nodes ?? []);
  const index = new Map(participants.map((participant, position) => [participant.id, position]));
  const centers = placeColumns(participants, requirements(steps, participants, index));
  const boxHeight = Math.max(...participants.map(participantHeight), LINE + BOX_PAD_Y * 2);
  const items: SceneItem[] = [];
  participants.forEach((participant, position) => {
    items.push(...participantItems(participant, centers[position]!, 0, boxHeight));
  });
  const walker = new StepWalker(items, centers, index);
  const end = walker.walk(steps, boxHeight + FIRST_ROW_GAP).cursor;
  const bottomTop = end + FIRST_ROW_GAP - ROW_GAP;
  const lifelines: SceneItem[] = participants.map((_, position) => ({
    kind: "line",
    role: "lifeline",
    style: "lifeline",
    points: [
      { x: centers[position]!, y: boxHeight },
      { x: centers[position]!, y: bottomTop },
    ],
  }));
  participants.forEach((participant, position) => {
    items.push(...participantItems(participant, centers[position]!, bottomTop, boxHeight));
  });
  return finishScene([...lifelines, ...items], doc.title);
}

function collectParticipants(doc: Document, steps: readonly Step[], external: readonly Node[]): Participant[] {
  const byId = new Map<string, Node>();
  for (const node of external) byId.set(node.id, node);
  for (const node of doc.nodes) byId.set(node.id, node);
  const order: string[] = doc.nodes.filter((node) => !node.implicit).map((node) => node.id);
  const visit = (list: readonly Step[]): void => {
    for (const step of list) {
      if (step.kind === "message") order.push(step.from, step.to);
      else if (step.kind === "note") order.push(...step.over);
      else for (const branch of step.branches) visit(branch.steps);
    }
  };
  visit(steps);
  return [...new Set(order)].map((id) => {
    const node = byId.get(id);
    const lines = wrapText(node?.label ?? id, FONT, BOX_MAX_TEXT, "semibold");
    const width = Math.max(BOX_MIN_WIDTH, widestLine(lines, FONT, "semibold") + BOX_PAD_X * 2);
    return { id, node, lines, width };
  });
}

function participantHeight(participant: Participant): number {
  const glyph = participant.node?.type === "person" ? PERSON_GLYPH : 0;
  return glyph + participant.lines.length * LINE + BOX_PAD_Y * 2;
}

function participantItems(participant: Participant, center: number, top: number, height: number): SceneItem[] {
  const shape = SHAPE_FOR_TYPE[participant.node?.type ?? ""] ?? "box";
  const glyph = shape === "person" ? PERSON_GLYPH : 0;
  const textHeight = participant.lines.length * LINE;
  const textTop = top + glyph + (height - glyph - textHeight) / 2;
  return [
    { kind: "shape", role: "participant", shape, x: center - participant.width / 2, y: top, width: participant.width, height },
    {
      kind: "text",
      role: "participant-label",
      x: center,
      y: textTop + (LINE - FONT) / 2 + FONT * ASCENT_RATIO,
      lines: participant.lines,
      size: FONT,
      weight: "semibold",
      anchor: "middle",
    },
  ];
}

function labelLines(label: string | undefined): string[] {
  return label === undefined ? [] : wrapText(label, FONT, LABEL_MAX_TEXT);
}

function noteLines(text: string, maxWidth: number): string[] {
  return wrapText(text, FONT, Math.max(NOTE_MAX_TEXT, maxWidth));
}

function noteWidth(lines: readonly string[]): number {
  return Math.max(NOTE_MIN_WIDTH, widestLine(lines, FONT) + NOTE_PAD * 2);
}

function guardText(guard: string | undefined): string {
  return guard === undefined ? "" : `[${guard}]`;
}

function fragmentHeaderWidth(type: string, guard: string | undefined): number {
  const tab = measureText(type, FONT, "semibold") + FRAGMENT_TAB_PAD * 2;
  return tab + FRAGMENT_GUARD_GAP + measureText(guardText(guard), FONT) + FRAGMENT_TAB_PAD;
}

function requirements(steps: readonly Step[], participants: readonly Participant[], index: Map<string, number>): Requirement[] {
  const result: Requirement[] = [];
  const last = participants.length - 1;
  const span = (ids: readonly string[]): [number, number] => {
    const positions = ids.map((id) => index.get(id)!);
    return [Math.min(...positions), Math.max(...positions)];
  };
  const visit = (list: readonly Step[]): [number, number] | undefined => {
    let range: [number, number] | undefined;
    const extend = (from: number, to: number): void => {
      range = range ? [Math.min(range[0], from), Math.max(range[1], to)] : [from, to];
    };
    for (const step of list) {
      if (step.kind === "message") {
        const [from, to] = span([step.from, step.to]);
        const width = widestLine(labelLines(step.label), FONT);
        if (from === to) {
          if (from < last) result.push({ from, to: from + 1, need: SELF_WIDTH + SELF_LABEL_GAP + width + LABEL_PAD });
        } else {
          result.push({ from, to, need: width + LABEL_PAD * 2 });
        }
        extend(from, to);
      } else if (step.kind === "note") {
        const [from, to] = span(step.over);
        const width = noteWidth(noteLines(step.text, 0));
        if (from === to) {
          if (from > 0) result.push({ from: from - 1, to: from, need: width / 2 + NOTE_CLEARANCE });
          if (from < last) result.push({ from, to: from + 1, need: width / 2 + NOTE_CLEARANCE });
        } else {
          result.push({ from, to, need: width - NOTE_OVERHANG * 2 });
        }
        extend(from, to);
      } else {
        for (const branch of step.branches) {
          const inner = visit(branch.steps);
          if (!inner) continue;
          extend(inner[0], inner[1]);
          const header = fragmentHeaderWidth(step.type, branch.guard);
          if (inner[0] !== inner[1]) result.push({ from: inner[0], to: inner[1], need: header - FRAGMENT_PAD * 2 });
        }
      }
    }
    return range;
  };
  visit(steps);
  return result;
}

function placeColumns(participants: readonly Participant[], needs: readonly Requirement[]): number[] {
  const gaps = participants.slice(1).map((participant, position) => (participants[position]!.width + participant.width) / 2 + COLUMN_GAP);
  const ordered = [...needs].sort((a, b) => a.to - a.from - (b.to - b.from) || a.from - b.from);
  for (const { from, to, need } of ordered) {
    let current = 0;
    for (let gap = from; gap < to; gap++) current += gaps[gap]!;
    if (current >= need) continue;
    const extra = (need - current) / (to - from);
    for (let gap = from; gap < to; gap++) gaps[gap]! += extra;
  }
  const centers = [participants[0] ? participants[0].width / 2 : 0];
  gaps.forEach((gap, position) => centers.push(centers[position]! + gap));
  return centers;
}

class StepWalker {
  private readonly items: SceneItem[];
  private readonly centers: readonly number[];
  private readonly index: Map<string, number>;

  constructor(items: SceneItem[], centers: readonly number[], index: Map<string, number>) {
    this.items = items;
    this.centers = centers;
    this.index = index;
  }

  walk(steps: readonly Step[], start: number): { cursor: number; bounds: Bounds } {
    let cursor = start;
    let bounds = EMPTY_BOUNDS;
    for (const step of steps) {
      const before = this.items.length;
      if (step.kind === "message") cursor = this.message(step, cursor);
      else if (step.kind === "note") cursor = this.note(step, cursor);
      else cursor = this.fragment(step, cursor);
      for (const item of this.items.slice(before)) bounds = union(bounds, itemBounds(item));
    }
    return { cursor, bounds };
  }

  private x(id: string): number {
    return this.centers[this.index.get(id)!]!;
  }

  private message(step: Extract<Step, { kind: "message" }>, cursor: number): number {
    const lines = labelLines(step.label);
    const from = this.x(step.from);
    const to = this.x(step.to);
    if (step.from === step.to) {
      const top = cursor + 4;
      this.items.push({
        kind: "line",
        role: "message",
        style: step.style,
        points: [
          { x: from, y: top },
          { x: from + SELF_WIDTH, y: top },
          { x: from + SELF_WIDTH, y: top + SELF_HEIGHT },
          { x: from + 2, y: top + SELF_HEIGHT },
        ],
      });
      if (lines.length > 0) {
        this.items.push(this.text("message-label", from + SELF_WIDTH + SELF_LABEL_GAP, top - LINE / 2 + 2, lines, "start"));
      }
      return top + Math.max(SELF_HEIGHT, lines.length * LINE) + ROW_GAP;
    }
    if (lines.length > 0) {
      this.items.push({ ...this.text("message-label", (from + to) / 2, cursor, lines, "middle"), halo: true });
    }
    const lineY = cursor + lines.length * LINE + LABEL_TO_LINE;
    this.items.push({ kind: "line", role: "message", style: step.style, points: [{ x: from, y: lineY }, { x: to, y: lineY }] });
    return lineY + ROW_GAP;
  }

  private note(step: Extract<Step, { kind: "note" }>, cursor: number): number {
    const xs = step.over.map((id) => this.x(id));
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const spanWidth = left === right ? 0 : right - left + NOTE_OVERHANG * 2 - NOTE_PAD * 2;
    const lines = noteLines(step.text, spanWidth);
    const width = Math.max(noteWidth(lines), left === right ? 0 : right - left + NOTE_OVERHANG * 2);
    const height = lines.length * LINE + NOTE_PAD * 2;
    const boxLeft = (left + right) / 2 - width / 2;
    this.items.push({ kind: "shape", role: "note", shape: "note", x: boxLeft, y: cursor, width, height });
    this.items.push(this.text("note-label", boxLeft + NOTE_PAD, cursor + NOTE_PAD, lines, "start"));
    return cursor + height + ROW_GAP;
  }

  private fragment(step: Extract<Step, { kind: "fragment" }>, cursor: number): number {
    const top = cursor;
    const insertAt = this.items.length;
    let inner = cursor + FRAGMENT_HEADER;
    let bounds = EMPTY_BOUNDS;
    const dividers: { y: number; guard: string | undefined }[] = [];
    step.branches.forEach((branch, position) => {
      if (position > 0) {
        dividers.push({ y: inner, guard: branch.guard });
        inner += FRAGMENT_HEADER - 4;
      }
      const result = this.walk(branch.steps, inner);
      inner = result.cursor;
      bounds = union(bounds, result.bounds);
    });
    if (isEmpty(bounds)) bounds = { minX: this.centers[0]! - NOTE_MIN_WIDTH / 2, maxX: this.centers[0]! + NOTE_MIN_WIDTH / 2, minY: top, maxY: inner };
    const bottom = inner - ROW_GAP + FRAGMENT_BOTTOM_PAD;
    const left = bounds.minX - FRAGMENT_PAD;
    const headerWidths = step.branches.map((branch) => fragmentHeaderWidth(step.type, branch.guard));
    const right = Math.max(bounds.maxX + FRAGMENT_PAD, left + Math.max(...headerWidths));
    const tabWidth = measureText(step.type, FONT, "semibold") + FRAGMENT_TAB_PAD * 2;
    const tabHeight = LINE + 6;
    const frame: SceneItem[] = [
      { kind: "shape", role: "fragment", shape: "frame", x: left, y: top, width: right - left, height: bottom - top },
      { kind: "shape", role: "fragment-tab", shape: "tab", x: left, y: top, width: tabWidth, height: tabHeight },
      this.text("fragment-label", left + FRAGMENT_TAB_PAD, top + 3, [step.type], "start", "semibold"),
    ];
    const firstGuard = step.branches[0]?.guard;
    if (firstGuard !== undefined) {
      frame.push({ ...this.text("fragment-guard", left + tabWidth + FRAGMENT_GUARD_GAP, top + 3, [guardText(firstGuard)], "start"), halo: true });
    }
    for (const divider of dividers) {
      frame.push({
        kind: "line",
        role: "fragment-divider",
        style: "divider",
        points: [
          { x: left, y: divider.y },
          { x: right, y: divider.y },
        ],
      });
      if (divider.guard !== undefined) {
        frame.push({ ...this.text("fragment-guard", left + FRAGMENT_TAB_PAD, divider.y + 4, [guardText(divider.guard)], "start"), halo: true });
      }
    }
    this.items.splice(insertAt, 0, ...frame);
    return bottom + ROW_GAP;
  }

  private text(
    role: SceneItem["role"],
    x: number,
    top: number,
    lines: string[],
    anchor: "start" | "middle",
    weight: "regular" | "semibold" = "regular",
  ): Extract<SceneItem, { kind: "text" }> {
    return { kind: "text", role, x, y: top + (LINE - FONT) / 2 + FONT * ASCENT_RATIO, lines, size: FONT, weight, anchor };
  }
}
