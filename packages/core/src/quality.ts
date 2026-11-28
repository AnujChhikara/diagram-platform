import { itemBounds, type Bounds, type Handle, type LineItem, type Point, type Scene, type SceneItem, type ShapeItem, type TextItem } from "@dg/layout";
import { applyPalette, DARK, LIGHT, type Palette } from "@dg/render";
import type { PaletteSpec } from "@dg/model";
import { DOCS_PAGE_WIDTH_PX } from "./draw.ts";
import { readability, READABILITY_POINTS } from "./readability.ts";
import { smallestTextPoints } from "./text-metrics.ts";

export type QualitySeverity = "error" | "warning" | "info";

export type QualityCategory =
  | "collision"
  | "clipped-label"
  | "crossing"
  | "whitespace"
  | "font-size"
  | "density"
  | "contrast"
  | "aspect-ratio"
  | "page-fitting";

export type QualityTarget = "raw" | "docs" | "slides" | "a4" | "letter" | "confluence" | "notion" | "github";

export type QualityFinding = {
  severity: QualitySeverity;
  category: QualityCategory;
  message: string;
  suggestion: string;
  bbox?: { x: number; y: number; width: number; height: number };
  ids?: string[];
};

export type QualitySummary = {
  errors: number;
  warnings: number;
  info: number;
};

export type QualityReport = {
  ok: boolean;
  score: number;
  findings: QualityFinding[];
  summary: QualitySummary;
  target: { name: QualityTarget; width: number; height?: number };
  readability: {
    smallestTextAtPageWidth: number;
    aspect: number;
  };
};

export type QualityOptions = {
  target?: QualityTarget;
  targetWidth?: number;
  targetHeight?: number;
  minFont?: number;
  maxAspect?: number;
  theme?: "light" | "dark" | "both";
};

// Content area of the portrait print presets in presets.ts: page CSS px less 72px margins on each side.
const A4_CONTENT = { width: 794 - 144, height: 1123 - 144 };
const LETTER_CONTENT = { width: 816 - 144, height: 1056 - 144 };

const TARGETS: Record<Exclude<QualityTarget, "raw">, { width: number; height?: number }> = {
  docs: { width: DOCS_PAGE_WIDTH_PX },
  slides: { width: 960, height: 540 },
  a4: A4_CONTENT,
  letter: LETTER_CONTENT,
  confluence: { width: 760 },
  notion: { width: 708 },
  github: { width: 860 },
};

const MIN_FONT = 7;
const MAX_ASPECT = 5;
const OVERLAP_AREA = 4;
const TEXT_OVERLAP_AREA = 30;
const INSET = 4;
const DENSITY_NODES_PER_10K = 5;
const WHITESPACE_MIN = 0.3;
const WHITESPACE_MAX = 0.9;
const FONT_EVIDENCE_EXAMPLES = 3;
const FONT_EVIDENCE_SAMPLE_LENGTH = 80;
const FONT_EVIDENCE_ROLE_LENGTH = 40;
const FONT_EVIDENCE_IDS = 5;

function area(a: Bounds, b: Bounds): number {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 ? width * height : 0;
}

function inset(bounds: Bounds, by: number): Bounds {
  return { minX: bounds.minX + by, minY: bounds.minY + by, maxX: bounds.maxX - by, maxY: bounds.maxY - by };
}

function inside(point: Point, box: Bounds): boolean {
  return point.x > box.minX && point.x < box.maxX && point.y > box.minY && point.y < box.maxY;
}

function segmentCrossesBox(a: Point, b: Point, box: Bounds): boolean {
  let start = 0;
  let end = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips: [number, number][] = [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start >= end) return false;
  }
  return end - start > 1e-6;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function near(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  if (near(a, c) || near(a, d) || near(b, c) || near(b, d)) return false;
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segments(line: LineItem): [Point, Point][] {
  const result: [Point, Point][] = [];
  for (let index = 1; index < line.points.length; index++) result.push([line.points[index - 1]!, line.points[index]!]);
  return result;
}

function intersection(a: Point, b: Point, c: Point, d: Point): Point | undefined {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) || !((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return undefined;
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (denominator === 0) return undefined;
  const x = ((a.x * b.y - a.y * b.x) * (c.x - d.x) - (a.x - b.x) * (c.x * d.y - c.y * d.x)) / denominator;
  const y = ((a.x * b.y - a.y * b.x) * (c.y - d.y) - (a.y - b.y) * (c.x * d.y - c.y * d.x)) / denominator;
  return { x, y };
}

function boxFromBounds(bounds: Bounds): { x: number; y: number; width: number; height: number } {
  return { x: bounds.minX, y: bounds.minY, width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
}

function normaliseHex(hex: string): string {
  const digits = hex.replace(/^#/, "").toLowerCase();
  if (digits.length === 3) return `#${digits[0]!.repeat(2)}${digits[1]!.repeat(2)}${digits[2]!.repeat(2)}`;
  return `#${digits}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const normal = normaliseHex(hex).slice(1);
  return [parseInt(normal.slice(0, 2), 16), parseInt(normal.slice(2, 4), 16), parseInt(normal.slice(4, 6), 16)];
}

function luminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: string, b: string): number {
  const l1 = luminance(hexToRgb(a));
  const l2 = luminance(hexToRgb(b));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const BOX_ROLES = new Set(["node", "record", "c4", "member", "topic", "participant"]);
const EDGE_ROLES = new Set(["edge"]);

const INTERNAL_LABEL_ROLES = new Set([
  "node-label",
  "node-caption",
  "group-label",
  "state-label",
  "record-title",
  "record-stereotype",
  "record-field",
  "record-type",
  "record-key",
  "record-rule",
  "topic-label",
  "member-name",
  "member-role",
  "quadrant-label",
  "point-label",
  "stage-label",
  "set-label",
  "region-label",
  "connector-label",
  // Sequence diagram participant labels — rendered inside the participant box
  "participant-label",
  // C4 node texts: name, "[Type: Tech]" bracket line, and description — all rendered inside the c4 box
  "c4-text",
]);

function isInternalLabel(text: TextItem, box: Bounds): boolean {
  if (!INTERNAL_LABEL_ROLES.has(text.role)) return false;
  const centre = { x: text.x, y: text.y };
  return centre.x >= box.minX && centre.x <= box.maxX && centre.y >= box.minY && centre.y <= box.maxY;
}

function handleAt(point: Point, handles: readonly Handle[]): Handle | undefined {
  return handles.find((handle) => point.x >= handle.x && point.x <= handle.x + handle.width && point.y >= handle.y && point.y <= handle.y + handle.height);
}

function handleBounds(handle: Handle): Bounds {
  const height = handle.frameHeight ?? handle.height;
  return { minX: handle.x, minY: handle.y, maxX: handle.x + handle.width, maxY: handle.y + height };
}

function findHandles(bounds: Bounds, handles: readonly Handle[]): Handle[] {
  return handles.filter((handle) => area(bounds, handleBounds(handle)) > OVERLAP_AREA);
}

function idList(...items: (Handle | undefined)[]): string[] {
  const ids = items.filter((item): item is Handle => item !== undefined).map((item) => item.id);
  return [...new Set(ids)];
}

function collisionFindings(scene: Scene, handles: readonly Handle[]): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const boxes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && BOX_ROLES.has(item.role));
  const boxBounds = boxes.map((box) => ({ box, bounds: itemBounds(box) }));

  for (let i = 0; i < boxBounds.length; i++) {
    for (let j = i + 1; j < boxBounds.length; j++) {
      const a = boxBounds[i]!;
      const b = boxBounds[j]!;
      const overlap = area(a.bounds, b.bounds);
      if (overlap > OVERLAP_AREA) {
        const overlapBounds = {
          minX: Math.max(a.bounds.minX, b.bounds.minX),
          minY: Math.max(a.bounds.minY, b.bounds.minY),
          maxX: Math.min(a.bounds.maxX, b.bounds.maxX),
          maxY: Math.min(a.bounds.maxY, b.bounds.maxY),
        };
        const ids = findHandles(overlapBounds, handles).map((handle) => handle.id);
        findings.push({
          severity: "error",
          category: "collision",
          message: `nodes overlap (${Math.round(overlap)} px²)`,
          suggestion: "move or remove a pin, split the diagram, or choose direction down",
          bbox: boxFromBounds(overlapBounds),
          ...(ids.length > 0 ? { ids } : {}),
        });
      }
    }
  }

  const texts = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title");
  const textBounds = texts.map((text) => ({ text, bounds: itemBounds(text) }));

  for (const { box, bounds } of boxBounds) {
    for (const { text, bounds: tb } of textBounds) {
      if (isInternalLabel(text, bounds)) continue;
      if (area(bounds, tb) > TEXT_OVERLAP_AREA) {
        const nodeIds = findHandles(bounds, handles).map((handle) => handle.id);
        findings.push({
          severity: "warning",
          category: "collision",
          message: `label "${text.lines.join(" ")}" overlaps a node`,
          suggestion: "shorten the label or move the node",
          bbox: boxFromBounds({
            minX: Math.max(bounds.minX, tb.minX),
            minY: Math.max(bounds.minY, tb.minY),
            maxX: Math.min(bounds.maxX, tb.maxX),
            maxY: Math.min(bounds.maxY, tb.maxY),
          }),
          ids: [...new Set([...nodeIds, ...(text.owner ? [text.owner] : [])])],
        });
      }
    }
  }

  for (let i = 0; i < textBounds.length; i++) {
    for (let j = i + 1; j < textBounds.length; j++) {
      const a = textBounds[i]!;
      const b = textBounds[j]!;
      const overlap = area(a.bounds, b.bounds);
      if (overlap > TEXT_OVERLAP_AREA) {
        findings.push({
          severity: "warning",
          category: "collision",
          message: `labels "${a.text.lines.join(" ")}" and "${b.text.lines.join(" ")}" overlap`,
          suggestion: "shorten labels or move the connected nodes",
          bbox: boxFromBounds({
            minX: Math.max(a.bounds.minX, b.bounds.minX),
            minY: Math.max(a.bounds.minY, b.bounds.minY),
            maxX: Math.min(a.bounds.maxX, b.bounds.maxX),
            maxY: Math.min(a.bounds.maxY, b.bounds.maxY),
          }),
          ids: [...new Set([a.text.owner, b.text.owner].filter((id): id is string => id !== undefined))],
        });
      }
    }
  }

  return findings;
}

function clippedLabelFindings(scene: Scene): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const texts = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title");
  const sceneBox: Bounds = { minX: 0, minY: 0, maxX: scene.width, maxY: scene.height };
  for (const text of texts) {
    const bounds = itemBounds(text);
    const clippedLeft = bounds.minX < sceneBox.minX - 0.5;
    const clippedTop = bounds.minY < sceneBox.minY - 0.5;
    const clippedRight = bounds.maxX > sceneBox.maxX + 0.5;
    const clippedBottom = bounds.maxY > sceneBox.maxY + 0.5;
    if (clippedLeft || clippedTop || clippedRight || clippedBottom) {
      findings.push({
        severity: "error",
        category: "clipped-label",
        message: `label "${text.lines.join(" ")}" is clipped by the scene edge`,
        suggestion: "add margin, shorten the label, or adjust layout",
        bbox: boxFromBounds(bounds),
        ...(text.owner ? { ids: [text.owner] } : {}),
      });
    }
  }
  return findings;
}

function crossingFindings(scene: Scene): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const lines = scene.items.filter((item): item is LineItem => item.kind === "line" && EDGE_ROLES.has(item.role) && !item.curve);
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      for (const [a, b] of segments(lines[i]!)) {
        for (const [c, d] of segments(lines[j]!)) {
          const point = intersection(a, b, c, d);
          if (point !== undefined) {
            findings.push({
              severity: findings.length === 0 ? "info" : "warning",
              category: "crossing",
              message: `edge crossing`,
              suggestion: "reorder declarations or switch direction to untangle edges",
              bbox: { x: point.x - 4, y: point.y - 4, width: 8, height: 8 },
              ids: [...new Set([lines[i]!.owner, lines[j]!.owner].filter((id): id is string => id !== undefined))],
            });
          }
        }
      }
    }
  }
  return findings;
}

function edgeThroughNodeFindings(scene: Scene, handles: readonly Handle[]): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const boxes = scene.items.filter((item): item is ShapeItem => item.kind === "shape" && BOX_ROLES.has(item.role));
  const lines = scene.items.filter((item): item is LineItem => item.kind === "line" && EDGE_ROLES.has(item.role) && !item.curve);
  for (const line of lines) {
    const first = line.points[0]!;
    const last = line.points.at(-1)!;
    for (const box of boxes) {
      const boxBounds = itemBounds(box);
      const core = inset(boxBounds, INSET);
      if (inside(first, boxBounds) || inside(last, boxBounds)) continue;
      if (segments(line).some(([a, b]) => segmentCrossesBox(a, b, core))) {
        const nodeHandle = findHandles(boxBounds, handles)[0];
        findings.push({
          severity: "warning",
          category: "collision",
          message: `edge passes through a node`,
          suggestion: "try the other direction or pin the node out of the way",
          bbox: boxFromBounds(boxBounds),
          ids: idList(nodeHandle).concat(line.owner ?? []),
        });
      }
    }
  }
  return findings;
}

function whitespaceFindings(scene: Scene, contentBounds: Bounds): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const sceneArea = scene.width * scene.height;
  if (sceneArea === 0) return findings;
  const contentWidth = Math.max(0, contentBounds.maxX - contentBounds.minX);
  const contentHeight = Math.max(0, contentBounds.maxY - contentBounds.minY);
  const contentArea = contentWidth * contentHeight;
  const ratio = contentArea / sceneArea;
  if (ratio < WHITESPACE_MIN) {
    findings.push({
      severity: "info",
      category: "whitespace",
      message: `only ${Math.round(ratio * 100)}% of the scene is used; diagram is very sparse`,
      suggestion: "remove unused space or enlarge content",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  } else if (ratio > WHITESPACE_MAX) {
    findings.push({
      severity: "info",
      category: "whitespace",
      message: `${Math.round(ratio * 100)}% of the scene is filled; diagram is very dense`,
      suggestion: "increase spacing or split into views",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  }
  return findings;
}

function densityFindings(scene: Scene, handles: readonly Handle[]): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const nodeCount = handles.filter((handle) => !handle.group).length;
  const area10k = (scene.width * scene.height) / 10000;
  if (area10k > 0) {
    const density = nodeCount / area10k;
    if (density > DENSITY_NODES_PER_10K) {
      findings.push({
        severity: "info",
        category: "density",
        message: `density is ${density.toFixed(1)} nodes per 10,000 px²`,
        suggestion: "consider splitting into smaller diagrams",
        bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
      });
    }
  }
  return findings;
}

function truncateEvidence(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1)}…`;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function fontSizeFindings(scene: Scene, box: { width: number; height?: number | undefined }, minFont: number): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const atTarget = smallestTextPoints(scene, box);
  if (atTarget !== undefined && atTarget < minFont) {
    const texts = scene.items.filter((item): item is TextItem => item.kind === "text" && item.role !== "title");
    const smallestSize = Math.min(...texts.map((text) => text.size));
    const examplesByKey = new Map<string, [string, string]>();
    for (const text of texts) {
      if (text.size !== smallestSize) continue;
      const role = truncateEvidence(text.role, FONT_EVIDENCE_ROLE_LENGTH);
      const sample = truncateEvidence(text.lines.join(" ").replace(/\s+/g, " ").trim(), FONT_EVIDENCE_SAMPLE_LENGTH);
      examplesByKey.set(JSON.stringify([role, sample]), [role, sample]);
    }
    const examples = [...examplesByKey.values()]
      .sort(([roleA, sampleA], [roleB, sampleB]) => compareStrings(roleA, roleB) || compareStrings(sampleA, sampleB));
    const shownExamples = examples.slice(0, FONT_EVIDENCE_EXAMPLES);
    const exampleText = shownExamples
      .map(([role, sample]) => `role ${JSON.stringify(role)} sample ${JSON.stringify(sample)}`)
      .join("; ");
    const omittedExamples = examples.length - shownExamples.length;
    const ids = [...new Set(texts
      .filter((text) => text.size === smallestSize)
      .map((text) => text.owner)
      .filter((id): id is string => id !== undefined))]
      .sort(compareStrings)
      .slice(0, FONT_EVIDENCE_IDS);
    const placement = box.height === undefined ? `target width ${box.width}px` : `target ${box.width}×${box.height}px`;
    findings.push({
      severity: atTarget < 4 ? "error" : "warning",
      category: "font-size",
      message: `smallest text is ${atTarget} pt at ${placement} (aim for ${minFont} pt or more); smallest non-title examples: ${exampleText}${omittedExamples > 0 ? `; ${omittedExamples} more examples omitted` : ""}`,
      suggestion: "shorten labels, switch direction, or split the diagram",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
      ...(ids.length > 0 ? { ids } : {}),
    });
  }
  return findings;
}

function aspectRatioFindings(scene: Scene, maxAspect: number): QualityFinding[] {
  const findings: QualityFinding[] = [];
  const aspect = Math.max(scene.width, scene.height) / Math.max(1, Math.min(scene.width, scene.height));
  if (aspect > maxAspect) {
    findings.push({
      severity: "warning",
      category: "aspect-ratio",
      message: `diagram is ${aspect.toFixed(1)}:1, a thin strip on a page`,
      suggestion: "switch direction or split into views",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  }
  return findings;
}

function pageFittingFindings(scene: Scene, targetWidth: number, targetHeight: number | undefined): QualityFinding[] {
  const findings: QualityFinding[] = [];
  if (scene.width > targetWidth + 0.5) {
    findings.push({
      severity: "warning",
      category: "page-fitting",
      message: `diagram is ${scene.width}px wide, wider than target ${targetWidth}px`,
      suggestion: "the diagram will be scaled down; check that text remains readable",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  } else if (scene.width < targetWidth * 0.5) {
    findings.push({
      severity: "info",
      category: "page-fitting",
      message: `diagram is ${scene.width}px wide, much smaller than target ${targetWidth}px`,
      suggestion: "the diagram may look small at the destination",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  }
  if (targetHeight !== undefined && scene.height > targetHeight + 0.5) {
    findings.push({
      severity: "warning",
      category: "page-fitting",
      message: `diagram is ${scene.height}px tall, taller than target ${targetHeight}px`,
      suggestion: "the diagram will be scaled down or paginated",
      bbox: { x: 0, y: 0, width: scene.width, height: scene.height },
    });
  }
  return findings;
}

function contrastFindings(colors: PaletteSpec | undefined, theme: "light" | "dark" | "both"): QualityFinding[] {
  const findings: QualityFinding[] = [];
  if (colors === undefined) return findings;
  const themes: { name: string; palette: Palette }[] = [];
  if (theme === "light" || theme === "both") themes.push({ name: "light", palette: applyPalette(LIGHT, colors) });
  if (theme === "dark" || theme === "both") themes.push({ name: "dark", palette: applyPalette(DARK, colors) });
  for (const { name, palette } of themes) {
    const pairs: { label: string; foreground: string; background: string }[] = [
      { label: "text on background", foreground: palette.text, background: palette.background },
      { label: "node label on node fill", foreground: palette.text, background: palette.nodeFill },
      { label: "note text on note fill", foreground: palette.text, background: palette.noteFill },
    ];
    for (const { label, foreground, background } of pairs) {
      const ratio = contrastRatio(foreground, background);
      if (ratio < 4.5) {
        findings.push({
          severity: ratio < 3 ? "error" : "warning",
          category: "contrast",
          message: `${label} contrast is ${ratio.toFixed(1)}:1 under ${name} theme (WCAG AA target 4.5:1)`,
          suggestion: "choose darker text, lighter fills, or rely on the default theme colors",
        });
      }
    }
  }
  return findings;
}

function findingPenalty(findings: QualityFinding[]): number {
  let penalty = 0;
  for (const finding of findings) {
    if (finding.severity === "error") penalty += 12;
    else if (finding.severity === "warning") penalty += 4;
    else penalty += 1;
  }
  return penalty;
}

function contentBounds(scene: Scene): Bounds {
  const items = scene.items.filter((item) => !(item.kind === "text" && item.role === "title"));
  if (items.length === 0) return { minX: 0, minY: 0, maxX: scene.width, maxY: scene.height };
  return items.reduce((bounds, item) => {
    const b = itemBounds(item);
    return {
      minX: Math.min(bounds.minX, b.minX),
      minY: Math.min(bounds.minY, b.minY),
      maxX: Math.max(bounds.maxX, b.maxX),
      maxY: Math.max(bounds.maxY, b.maxY),
    };
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

export function qualityReport(scene: Scene, colors: PaletteSpec | undefined = undefined, options: QualityOptions = {}): QualityReport {
  const targetName = options.target ?? "docs";
  const target = targetName === "raw" ? { width: scene.width, height: scene.height } : TARGETS[targetName];
  const targetWidth = options.targetWidth ?? target.width;
  const targetHeight = options.targetHeight ?? target.height;
  const minFont = options.minFont ?? MIN_FONT;
  const maxAspect = options.maxAspect ?? MAX_ASPECT;
  const theme = options.theme ?? "both";
  const handles = scene.handles ?? [];

  const findings: QualityFinding[] = [
    ...collisionFindings(scene, handles),
    ...clippedLabelFindings(scene),
    ...crossingFindings(scene),
    ...edgeThroughNodeFindings(scene, handles),
    ...whitespaceFindings(scene, contentBounds(scene)),
    ...densityFindings(scene, handles),
    ...fontSizeFindings(scene, { width: targetWidth, height: targetHeight }, minFont),
    ...aspectRatioFindings(scene, maxAspect),
    ...pageFittingFindings(scene, targetWidth, targetHeight),
    ...contrastFindings(colors, theme),
  ];

  const summary: QualitySummary = {
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warning").length,
    info: findings.filter((f) => f.severity === "info").length,
  };

  const readable = readability(scene);
  const score = Math.max(0, Math.round(100 - readable.penalty - findingPenalty(findings)));

  return {
    ok: summary.errors === 0,
    score: Math.round(score),
    findings,
    summary,
    target: { name: targetName, width: targetWidth, ...(targetHeight === undefined ? {} : { height: targetHeight }) },
    readability: {
      smallestTextAtPageWidth: readable.smallestTextAtPageWidth,
      aspect: readable.aspect,
    },
  };
}
