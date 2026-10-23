import { HighlightStyle, StreamLanguage, StringStream, type StreamParser } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { KINDS, NODE_INFO } from "@dg/model/kinds";

export const DIAGRAM_KINDS = Object.keys(KINDS);
export const NODE_TYPES = Object.keys(NODE_INFO);
export const KEYWORDS = ["use", "direction", "show", "hide", "note", "over", "alt", "opt", "loop", "par", "else", "and", "end", "pin", "rank", "same", "right", "down", "section", "after", "on", "start", "pk", "fk", "uk", "null", "tech", "desc", "unit", "plot", "categories", "series", "branch", "commit", "parent", "merge", "tag", "address", "protocol", "ref", "owner", "priority", "actor", "score"];
const REST_OF_LINE_KEYWORDS = new Set(["use", "alt", "opt", "loop", "par", "else", "and", "section", "unit"]);
const CHART_WORD = /^(?:[xy]-axis|top-left|top-right|bottom-left|bottom-right|quadrant-[1-4])(?=\s|$)/;
const RELATION = /^(\|\||\|o|\}o|\}\||<\||<|\*|o(?=--|\.\.))?(--|\.\.)(\|\||o\||o\{|\|\{|\|>|>|\*|o)?(?=\s)/;

type State = { seenHeader: boolean; firstWord: boolean; rest: boolean; expectId: boolean; value: boolean };

const ARROW = /^(-->|->>|->|-x(?=\s|$))/;

export const dgParser: StreamParser<State> = {
  name: "dg",
  startState: () => ({ seenHeader: false, firstWord: true, rest: false, expectId: false, value: false }),
  token(stream, state) {
    if (stream.sol()) {
      state.firstWord = true;
      state.rest = false;
      state.expectId = false;
      state.value = false;
    }
    if (stream.eatSpace()) return null;
    if (state.firstWord && stream.peek() === "#") {
      stream.skipToEnd();
      return "comment";
    }
    if (state.rest) {
      stream.skipToEnd();
      return "string-2";
    }
    if (stream.peek() === '"') {
      stream.next();
      let escaped = false;
      for (let char = stream.next(); char !== undefined && char !== null; char = stream.next()) {
        if (char === '"' && !escaped) break;
        escaped = char === "\\" && !escaped;
      }
      state.firstWord = false;
      state.value = false;
      return "string";
    }
    if (state.value) {
      stream.match(/^\S+/);
      state.value = false;
      return "string";
    }
    if (state.firstWord && stream.match(CHART_WORD)) {
      state.firstWord = false;
      state.rest = true;
      return "keyword";
    }
    if (stream.eat("&")) return "operator";
    if (stream.match("[*]")) {
      state.firstWord = false;
      return "meta";
    }
    if (stream.match(RELATION)) {
      state.firstWord = false;
      return "operator";
    }
    if (stream.match(ARROW)) {
      state.firstWord = false;
      return "operator";
    }
    if (stream.eat(":")) {
      state.rest = true;
      return "operator";
    }
    if (stream.eat("=")) {
      state.value = true;
      return "operator";
    }
    if (stream.match(/^@\w+/)) return "meta";
    if (stream.match(/^\d{4}-\d{2}-\d{2}\b/) || stream.match(/^\d+(\.\d+)?[dw]\b/) || stream.match(/^-?\d+(\.\d+)?/)) return "number";
    const word = stream.match(/^[A-Za-z_]\w*/) as RegExpMatchArray | null;
    if (!word) {
      stream.next();
      return null;
    }
    const text = word[0];
    const first = state.firstWord;
    state.firstWord = false;
    if (!state.seenHeader && first && DIAGRAM_KINDS.includes(text)) {
      state.seenHeader = true;
      return "header";
    }
    if (state.expectId) {
      state.expectId = false;
      return "def";
    }
    if (first && NODE_TYPES.includes(text) && stream.match(/^\s+[A-Za-z_]/, false)) {
      state.expectId = true;
      return "type";
    }
    if (stream.match(/^=/, false)) return "property";
    if (KEYWORDS.includes(text) && !stream.match(/^\s*(-->|->>|->|-x\s)/, false)) {
      if (first && REST_OF_LINE_KEYWORDS.has(text)) state.rest = true;
      return "keyword";
    }
    return "variable";
  },
  languageData: { commentTokens: { line: "#" } },
};

export const dgLanguage = StreamLanguage.define(dgParser);

export const dgHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: "var(--hl-comment)", fontStyle: "italic" },
  { tag: tags.heading, color: "var(--hl-keyword)", fontWeight: "700" },
  { tag: tags.keyword, color: "var(--hl-keyword)", fontWeight: "600" },
  { tag: tags.typeName, color: "var(--hl-type)", fontWeight: "600" },
  { tag: tags.definition(tags.variableName), color: "var(--hl-def)", fontWeight: "600" },
  { tag: tags.variableName, color: "var(--hl-variable)" },
  { tag: tags.operator, color: "var(--hl-operator)" },
  { tag: tags.string, color: "var(--hl-string)" },
  { tag: tags.special(tags.string), color: "var(--hl-text)" },
  { tag: tags.propertyName, color: "var(--hl-property)" },
  { tag: tags.number, color: "var(--hl-number)" },
  { tag: tags.meta, color: "var(--hl-meta)", fontWeight: "600" },
]);

const STATIC_CLASS: Record<string, string> = {
  comment: "hl-comment",
  header: "hl-keyword hl-strong",
  keyword: "hl-keyword",
  type: "hl-type",
  def: "hl-def",
  variable: "hl-variable",
  operator: "hl-operator",
  string: "hl-string",
  "string-2": "hl-text",
  property: "hl-property",
  number: "hl-number",
  meta: "hl-meta",
};

export function highlightToHtml(source: string): string {
  const state = dgParser.startState!(2);
  const out: string[] = [];
  for (const line of source.replace(/\n$/, "").split("\n")) {
    const stream = new StringStream(line, 2, 2);
    let html = "";
    while (!stream.eol()) {
      const style = dgParser.token(stream, state);
      const text = escapeHtml(stream.current());
      const className = style ? STATIC_CLASS[style] : undefined;
      html += className ? `<span class="${className}">${text}</span>` : text;
      stream.start = stream.pos;
    }
    if (line === "") dgParser.blankLine?.(state, 2);
    out.push(html);
  }
  return out.join("\n");
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
