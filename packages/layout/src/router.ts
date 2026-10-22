import type { Point } from "./scene.ts";

export type Box = { x: number; y: number; width: number; height: number };

export type Side = "left" | "right" | "top" | "bottom";

const CLEARANCE = 12;
const STUB = 16;
const BEND_COST = 40;

const NORMAL: Record<Side, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

function inflate(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

function strictlyInside(point: Point, box: Box): boolean {
  return point.x > box.x && point.x < box.x + box.width && point.y > box.y && point.y < box.y + box.height;
}

export function segmentHits(a: Point, b: Point, box: Box): boolean {
  if (a.y === b.y) {
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    return a.y > box.y && a.y < box.y + box.height && right > box.x && left < box.x + box.width;
  }
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return a.x > box.x && a.x < box.x + box.width && bottom > box.y && top < box.y + box.height;
}

export function routeHits(points: readonly Point[], obstacles: readonly Box[]): boolean {
  const padded = obstacles.map((box) => inflate(box, CLEARANCE / 2));
  for (let index = 1; index < points.length; index++) {
    if (padded.some((box) => segmentHits(points[index - 1]!, points[index]!, box))) return true;
  }
  return false;
}

type State = { cost: number; estimate: number; x: number; y: number; direction: number; previous: State | undefined };

class Heap {
  private readonly items: State[] = [];

  push(state: State): void {
    const items = this.items;
    items.push(state);
    for (let index = items.length - 1; index > 0; ) {
      const parent = (index - 1) >> 1;
      if (items[parent]!.estimate <= items[index]!.estimate) break;
      [items[parent], items[index]] = [items[index]!, items[parent]!];
      index = parent;
    }
  }

  pop(): State | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      for (let index = 0; ; ) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < items.length && items[left]!.estimate < items[smallest]!.estimate) smallest = left;
        if (right < items.length && items[right]!.estimate < items[smallest]!.estimate) smallest = right;
        if (smallest === index) break;
        [items[smallest], items[index]] = [items[index]!, items[smallest]!];
        index = smallest;
      }
    }
    return top;
  }

  get size(): number {
    return this.items.length;
  }
}

const STEPS = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

function directionIndex(normal: Point): number {
  return STEPS.findIndex((step) => step.dx === Math.sign(normal.x) && step.dy === Math.sign(normal.y));
}

function simplify(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result.at(-1);
    if (last && last.x === point.x && last.y === point.y) continue;
    const before = result.at(-2);
    if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) result.pop();
    result.push(point);
  }
  return result;
}

export function routeAround(start: Point, startSide: Side, end: Point, endSide: Side, blocked: readonly Box[]): Point[] | undefined {
  const startStub = { x: start.x + NORMAL[startSide].x * STUB, y: start.y + NORMAL[startSide].y * STUB };
  const endStub = { x: end.x + NORMAL[endSide].x * STUB, y: end.y + NORMAL[endSide].y * STUB };
  const walls = blocked.map((box) => inflate(box, CLEARANCE));
  const xs = [...new Set([startStub.x, endStub.x, ...walls.flatMap((box) => [box.x, box.x + box.width])])].sort((a, b) => a - b);
  const ys = [...new Set([startStub.y, endStub.y, ...walls.flatMap((box) => [box.y, box.y + box.height])])].sort((a, b) => a - b);
  const free = (column: number, row: number): boolean => !walls.some((box) => strictlyInside({ x: xs[column]!, y: ys[row]! }, box));
  const startColumn = xs.indexOf(startStub.x);
  const startRow = ys.indexOf(startStub.y);
  const goalColumn = xs.indexOf(endStub.x);
  const goalRow = ys.indexOf(endStub.y);
  const heuristic = (column: number, row: number): number => Math.abs(xs[column]! - endStub.x) + Math.abs(ys[row]! - endStub.y);
  const best = new Map<string, number>();
  const heap = new Heap();
  heap.push({ cost: 0, estimate: heuristic(startColumn, startRow), x: startColumn, y: startRow, direction: directionIndex(NORMAL[startSide]), previous: undefined });
  const arrival = directionIndex({ x: -NORMAL[endSide].x, y: -NORMAL[endSide].y });
  while (heap.size > 0) {
    const state = heap.pop()!;
    if (state.x === goalColumn && state.y === goalRow) {
      const path: Point[] = [];
      for (let step: State | undefined = state; step; step = step.previous) path.push({ x: xs[step.x]!, y: ys[step.y]! });
      return simplify([start, ...path.reverse(), end]);
    }
    const key = `${state.x},${state.y},${state.direction}`;
    if ((best.get(key) ?? Infinity) < state.cost) continue;
    STEPS.forEach((step, direction) => {
      const column = state.x + step.dx;
      const row = state.y + step.dy;
      if (column < 0 || row < 0 || column >= xs.length || row >= ys.length || !free(column, row)) return;
      const from = { x: xs[state.x]!, y: ys[state.y]! };
      const to = { x: xs[column]!, y: ys[row]! };
      if (walls.some((box) => segmentHits(from, to, box))) return;
      const atGoal = column === goalColumn && row === goalRow;
      const bends = (direction === state.direction ? 0 : 1) + (atGoal && direction !== arrival ? 1 : 0);
      const cost = state.cost + Math.abs(to.x - from.x) + Math.abs(to.y - from.y) + bends * BEND_COST;
      const nextKey = `${column},${row},${direction}`;
      if (cost >= (best.get(nextKey) ?? Infinity)) return;
      best.set(nextKey, cost);
      heap.push({ cost, estimate: cost + heuristic(column, row), x: column, y: row, direction, previous: state });
    });
  }
  return undefined;
}
