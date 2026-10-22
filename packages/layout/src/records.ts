import { measureText, widestLine } from "@dg/fonts";
import type { Field, Node } from "@dg/model";
import { textBlock, type SceneItem } from "./scene.ts";

const TITLE_FONT = 14;
const FIELD_FONT = 13;
const KEY_FONT = 10;
const STEREOTYPE_FONT = 11;
const HEADER_HEIGHT = 34;
const STEREOTYPE_HEIGHT = 15;
const ROW_HEIGHT = 22;
const PAD_X = 12;
const COLUMN_GAP = 24;
const KEY_GAP = 8;
const BODY_PAD = 6;
const RULE_GAP = 6;
const MIN_WIDTH = 150;

const STEREOTYPES: Record<string, string> = {
  interface: "«interface»",
  abstract: "«abstract»",
  enum: "«enumeration»",
};

const KEY_LABELS: Record<string, string> = { pk: "PK", fk: "FK", uk: "UK" };

type Row = { key: string; name: string; type: string };

type RecordShape = { rows: Row[]; ruleAfter: number | undefined; keyWidth: number; header: number };

function fieldRow(field: Field): Row {
  const key = (field.keys ?? [])
    .map((item) => KEY_LABELS[item])
    .filter((item): item is string => item !== undefined)
    .join(" ");
  const nullable = field.keys?.includes("null") ? "?" : "";
  return { key, name: field.name, type: field.type === undefined ? "" : `${field.type}${nullable}` };
}

function shapeOf(node: Node): RecordShape {
  const fields = node.fields ?? [];
  const isClass = node.type !== "table";
  const ordered = isClass ? [...fields.filter((field) => !field.name.includes("(")), ...fields.filter((field) => field.name.includes("("))] : fields;
  const attributes = isClass ? fields.filter((field) => !field.name.includes("(")).length : fields.length;
  const rows = ordered.map(fieldRow);
  const keyWidth = Math.max(0, ...rows.map((row) => (row.key ? measureText(row.key, KEY_FONT, "semibold") + KEY_GAP : 0)));
  const ruleAfter = isClass && attributes > 0 && attributes < rows.length ? attributes : undefined;
  const header = HEADER_HEIGHT + (STEREOTYPES[node.type] ? STEREOTYPE_HEIGHT : 0);
  return { rows, ruleAfter, keyWidth, header };
}

export function recordSize(node: Node): { width: number; height: number } {
  const { rows, ruleAfter, keyWidth, header } = shapeOf(node);
  const title = measureText(node.label ?? node.id, TITLE_FONT, "semibold") + PAD_X * 2;
  const nameWidth = widestLine(rows.map((row) => row.name), FIELD_FONT);
  const typeWidth = widestLine(rows.map((row) => row.type), FIELD_FONT);
  const body = PAD_X * 2 + keyWidth + nameWidth + (typeWidth > 0 ? COLUMN_GAP + typeWidth : 0);
  const rowsHeight = rows.length * ROW_HEIGHT + (ruleAfter === undefined ? 0 : RULE_GAP);
  return {
    width: Math.ceil(Math.max(MIN_WIDTH, title, body)),
    height: Math.ceil(header + (rows.length > 0 ? rowsHeight + BODY_PAD * 2 : BODY_PAD)),
  };
}

export function recordItems(node: Node, x: number, y: number, width: number, height: number): SceneItem[] {
  const { rows, ruleAfter, keyWidth, header } = shapeOf(node);
  const items: SceneItem[] = [{ kind: "shape", role: "record", shape: "record", x, y, width, height, header }];
  const stereotype = STEREOTYPES[node.type];
  let titleTop = y + (HEADER_HEIGHT - TITLE_FONT * 1.4) / 2;
  if (stereotype) {
    items.push(textBlock("record-stereotype", x + width / 2, y + 6, [stereotype], "middle", STEREOTYPE_FONT));
    titleTop += STEREOTYPE_HEIGHT - 4;
  }
  items.push({
    ...textBlock("record-title", x + width / 2, titleTop, [node.label ?? node.id], "middle", TITLE_FONT, "semibold"),
    italic: node.type === "abstract",
  });
  let top = y + header + BODY_PAD;
  rows.forEach((row, index) => {
    if (index === ruleAfter) {
      items.push({
        kind: "line",
        role: "record-rule",
        style: "rule",
        points: [
          { x, y: top + RULE_GAP / 2 },
          { x: x + width, y: top + RULE_GAP / 2 },
        ],
      });
      top += RULE_GAP;
    }
    const rowTop = top + (ROW_HEIGHT - FIELD_FONT * 1.4) / 2;
    if (row.key) items.push(textBlock("record-key", x + PAD_X, rowTop + 2, [row.key], "start", KEY_FONT, "semibold"));
    items.push(textBlock("record-field", x + PAD_X + keyWidth, rowTop, [row.name], "start", FIELD_FONT));
    if (row.type) items.push(textBlock("record-type", x + width - PAD_X, rowTop, [row.type], "end", FIELD_FONT));
    top += ROW_HEIGHT;
  });
  return items;
}
