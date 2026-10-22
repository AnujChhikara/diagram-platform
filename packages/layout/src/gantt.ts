import { measureText, widestLine } from "@dg/fonts";
import type { Document } from "@dg/model";
import { finishScene, textBlock, type SceneItem, type Scene } from "./scene.ts";

const FONT = 13;
const SECTION_FONT = 13;
const AXIS_FONT = 11;
const ROW = 32;
const BAR_HEIGHT = 18;
const MILESTONE_SIZE = 16;
const AXIS_HEIGHT = 30;
const LABEL_PAD = 16;
const LABEL_MIN = 160;
const CHART_TARGET_WIDTH = 760;
const DAY_MIN = 12;
const DAY_MAX = 40;
const TICK_MIN_SPACING = 64;
const DEPENDENCY_STUB = 6;
const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type ScheduledItem = {
  id: string;
  label: string;
  type: "task" | "milestone";
  section: number;
  start: number;
  end: number;
  after: string[];
};

export type Schedule = { startDate: string | undefined; items: ScheduledItem[]; sections: string[]; totalDays: number };

function utcDay(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function days(duration: string | undefined): number {
  if (duration === undefined) return 0;
  const amount = Number(duration.slice(0, -1));
  return duration.endsWith("w") ? amount * 7 : amount;
}

export function schedule(doc: Document): Schedule {
  const tasks = doc.nodes.filter((node) => node.type === "task" || node.type === "milestone");
  const sectionIds = doc.nodes.filter((node) => node.type === "section").map((node) => node.id);
  const explicit = tasks.map((node) => node.attrs.on).filter((on): on is string => on !== undefined);
  const startDate = doc.meta?.start ?? [...explicit].sort()[0];
  const origin = startDate === undefined ? 0 : utcDay(startDate);
  const byId = new Map(tasks.map((node, index) => [node.id, { node, index }]));
  const ends = new Map<string, number>();
  const starts = new Map<string, number>();
  const resolving = new Set<string>();
  const endOf = (id: string): number => {
    const cached = ends.get(id);
    if (cached !== undefined) return cached;
    const entry = byId.get(id);
    if (!entry || resolving.has(id)) return 0;
    resolving.add(id);
    const { node, index } = entry;
    const after = node.attrs.after ? node.attrs.after.split(",") : [];
    let start: number;
    if (node.attrs.on !== undefined) start = utcDay(node.attrs.on) - origin;
    else if (after.length > 0) start = Math.max(...after.map(endOf));
    else start = index === 0 ? 0 : endOf(tasks[index - 1]!.id);
    const end = start + days(node.attrs.duration);
    resolving.delete(id);
    starts.set(id, start);
    ends.set(id, end);
    return end;
  };
  const items = tasks.map((node) => {
    const end = endOf(node.id);
    return {
      id: node.id,
      label: node.label ?? node.id,
      type: node.type as "task" | "milestone",
      section: node.parent === undefined ? -1 : sectionIds.indexOf(node.parent),
      start: starts.get(node.id) ?? 0,
      end,
      after: node.attrs.after ? node.attrs.after.split(",") : [],
    };
  });
  const sections = doc.nodes.filter((node) => node.type === "section").map((node) => node.label ?? node.id);
  const totalDays = Math.max(7, ...items.map((item) => item.end), ...items.map((item) => item.start + 1));
  return { startDate, items, sections, totalDays: Math.ceil(totalDays) };
}

function tickLabel(startDate: string | undefined, day: number): string {
  if (startDate === undefined) return `Day ${day + 1}`;
  const date = new Date((utcDay(startDate) + day) * DAY_MS);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function layoutGantt(doc: Document): Scene {
  const plan = schedule(doc);
  const labelWidth = Math.max(
    LABEL_MIN,
    widestLine(plan.items.map((item) => item.label), FONT) + LABEL_PAD * 2,
    widestLine(plan.sections, SECTION_FONT, "semibold") + LABEL_PAD,
  );
  const dayWidth = Math.min(DAY_MAX, Math.max(DAY_MIN, CHART_TARGET_WIDTH / plan.totalDays));
  const chartLeft = labelWidth;
  const chartRight = chartLeft + plan.totalDays * dayWidth;
  const xOf = (day: number): number => chartLeft + day * dayWidth;
  const rawStep = Math.ceil(TICK_MIN_SPACING / dayWidth);
  const step = rawStep > 4 ? Math.ceil(rawStep / 7) * 7 : rawStep;

  const rows: SceneItem[] = [];
  const bars: SceneItem[] = [];
  const links: SceneItem[] = [];
  const centers = new Map<string, { y: number; start: number; end: number }>();
  let y = AXIS_HEIGHT;
  let currentSection = -2;
  for (const item of plan.items) {
    if (item.section !== currentSection) {
      currentSection = item.section;
      if (item.section >= 0) {
        rows.push({ kind: "line", role: "grid", style: "rule", points: [{ x: 0, y }, { x: chartRight, y }] });
        rows.push(textBlock("section-label", 0, y + 8, [plan.sections[item.section]!], "start", SECTION_FONT, "semibold"));
        y += ROW - 4;
      }
    }
    const centerY = y + ROW / 2;
    rows.push(textBlock("task-label", LABEL_PAD, centerY - (FONT * 1.4) / 2, [item.label], "start", FONT));
    const tone = Math.max(0, item.section) % 6;
    if (item.type === "milestone") {
      const half = MILESTONE_SIZE / 2;
      bars.push({ kind: "shape", role: "bar", shape: "milestone", x: xOf(item.start) - half, y: centerY - half, width: MILESTONE_SIZE, height: MILESTONE_SIZE, tone });
    } else {
      const left = xOf(item.start);
      const width = Math.max(4, (item.end - item.start) * dayWidth);
      bars.push({ kind: "shape", role: "bar", shape: "bar", x: left, y: centerY - BAR_HEIGHT / 2, width, height: BAR_HEIGHT, tone });
      const meta = `${item.end - item.start}d`;
      if (measureText(meta, AXIS_FONT) + 8 < width) {
        bars.push(textBlock("task-meta", left + 6, centerY - (AXIS_FONT * 1.4) / 2, [meta], "start", AXIS_FONT, "semibold"));
      }
    }
    const inset = item.type === "milestone" ? MILESTONE_SIZE / 2 : 0;
    centers.set(item.id, { y: centerY, start: xOf(item.start) - inset, end: xOf(item.end) + inset });
    y += ROW;
  }
  for (const item of plan.items) {
    const target = centers.get(item.id)!;
    for (const dependency of item.after) {
      const source = centers.get(dependency);
      if (!source) continue;
      const drop = Math.max(source.start + 2, Math.min(source.end - DEPENDENCY_STUB, target.start - DEPENDENCY_STUB - 4));
      const points = [
        { x: drop, y: source.y + BAR_HEIGHT / 2 },
        { x: drop, y: target.y },
        { x: target.start, y: target.y },
      ];
      links.push({ kind: "line", role: "dependency", style: "sync", points });
    }
  }
  const axis: SceneItem[] = [];
  for (let day = 0; day <= plan.totalDays; day += step) {
    axis.push({ kind: "line", role: "grid", style: "grid", points: [{ x: xOf(day), y: AXIS_HEIGHT - 6 }, { x: xOf(day), y }] });
    if (day < plan.totalDays) axis.push(textBlock("axis-label", xOf(day) + 4, 4, [tickLabel(plan.startDate, day)], "start", AXIS_FONT));
  }
  axis.push({ kind: "line", role: "grid", style: "rule", points: [{ x: 0, y }, { x: chartRight, y }] });
  return finishScene([...axis, ...rows, ...links, ...bars], doc.title);
}
