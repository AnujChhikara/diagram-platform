import { widestLine, wrapText } from "@dg/fonts";
import type { Node } from "@dg/model";
import { LINE_HEIGHT_RATIO, textBlock, type SceneItem } from "./scene.ts";

const NAME_FONT = 14;
const META_FONT = 11;
const DESC_FONT = 12;
const PAD_X = 16;
const PAD_Y = 12;
const GAP = 4;
const MIN_WIDTH = 170;
const MAX_TEXT = 200;
const PERSON_GLYPH = 22;

const TYPE_NAMES: Record<string, string> = {
  person: "Person",
  system: "Software System",
  container: "Container",
  component: "Component",
  store: "Database",
  external: "External System",
};

const VARIANTS: Record<string, string> = {
  person: "person",
  system: "system",
  container: "container",
  component: "component",
  store: "container",
  external: "external",
};

type C4Text = { name: string[]; meta: string; description: string[]; glyph: boolean };

function texts(node: Node): C4Text {
  const kind = TYPE_NAMES[node.type] ?? node.type;
  const tech = node.attrs.tech;
  return {
    name: wrapText(node.label ?? node.id, NAME_FONT, MAX_TEXT, "semibold"),
    meta: tech ? `[${kind}: ${tech}]` : `[${kind}]`,
    description: node.attrs.desc ? wrapText(node.attrs.desc, DESC_FONT, MAX_TEXT) : [],
    glyph: node.type === "person",
  };
}

export function c4Variant(node: Node): string {
  return VARIANTS[node.type] ?? "system";
}

export function c4Size(node: Node): { width: number; height: number } {
  const text = texts(node);
  const width = Math.max(
    MIN_WIDTH,
    widestLine(text.name, NAME_FONT, "semibold") + PAD_X * 2,
    widestLine([text.meta], META_FONT) + PAD_X * 2,
    widestLine(text.description, DESC_FONT) + PAD_X * 2,
  );
  const height =
    PAD_Y * 2 +
    (text.glyph ? PERSON_GLYPH : 0) +
    text.name.length * NAME_FONT * LINE_HEIGHT_RATIO +
    META_FONT * LINE_HEIGHT_RATIO +
    (text.description.length > 0 ? GAP + text.description.length * DESC_FONT * LINE_HEIGHT_RATIO : 0);
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

export function c4Items(node: Node, x: number, y: number, width: number, height: number): SceneItem[] {
  const text = texts(node);
  const variant = c4Variant(node);
  const center = x + width / 2;
  const items: SceneItem[] = [{ kind: "shape", role: "c4", shape: node.type === "person" ? "person" : "c4", x, y, width, height, variant }];
  let top = y + PAD_Y + (text.glyph ? PERSON_GLYPH : 0);
  items.push({ ...textBlock("c4-text", center, top, text.name, "middle", NAME_FONT, "semibold"), variant });
  top += text.name.length * NAME_FONT * LINE_HEIGHT_RATIO;
  items.push({ ...textBlock("c4-text", center, top, [text.meta], "middle", META_FONT), variant });
  top += META_FONT * LINE_HEIGHT_RATIO + GAP;
  if (text.description.length > 0) items.push({ ...textBlock("c4-text", center, top, text.description, "middle", DESC_FONT), variant });
  return items;
}
