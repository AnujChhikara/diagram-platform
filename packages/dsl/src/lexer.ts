import type { EdgeStyle } from "@dg/model";
import type { Span } from "./diagnostics.ts";

export type Token =
  | { kind: "ident"; text: string; span: Span }
  | { kind: "string"; text: string; span: Span }
  | { kind: "number"; value: number; span: Span }
  | { kind: "arrow"; style: EdgeStyle; text: string; span: Span }
  | { kind: "at"; text: string; span: Span }
  | { kind: "punct"; text: "{" | "}" | "," | ":" | "="; span: Span }
  | { kind: "error"; code: "E001" | "E002"; message: string; span: Span };

export const ARROWS: readonly { text: string; style: EdgeStyle }[] = [
  { text: "-->", style: "reply" },
  { text: "->>", style: "async" },
  { text: "->", style: "sync" },
  { text: "-x", style: "fail" },
];

export const ARROW_FOR_STYLE: Record<EdgeStyle, string> = {
  reply: "-->",
  async: "->>",
  sync: "->",
  fail: "-x",
};

const PUNCTUATION = new Set(["{", "}", ",", ":", "="]);
const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const DIGIT = /[0-9]/;
const SPACE = /\s/;

export class LineCursor {
  readonly text: string;
  readonly line: number;
  private position = 0;

  constructor(text: string, line: number) {
    this.text = text;
    this.line = line;
  }

  atEnd(): boolean {
    this.skipSpace();
    return this.position >= this.text.length;
  }

  peek(): Token | undefined {
    const saved = this.position;
    const token = this.next();
    this.position = saved;
    return token;
  }

  next(): Token | undefined {
    this.skipSpace();
    if (this.position >= this.text.length) return undefined;
    const start = this.position;
    const char = this.text[start]!;
    if (char === '"') return this.readString();
    if (char === "-") {
      const arrow = ARROWS.find((candidate) => this.text.startsWith(candidate.text, start));
      const afterArrow = arrow ? this.text[start + arrow.text.length] : undefined;
      const fenced = arrow?.style !== "fail" || afterArrow === undefined || SPACE.test(afterArrow);
      if (arrow && fenced) {
        this.position += arrow.text.length;
        return { kind: "arrow", style: arrow.style, text: arrow.text, span: this.span(start) };
      }
      if (DIGIT.test(this.text[start + 1] ?? "")) return this.readNumber();
    }
    if (DIGIT.test(char)) return this.readNumber();
    if (IDENT_START.test(char)) {
      this.position++;
      while (this.position < this.text.length && IDENT_PART.test(this.text[this.position]!)) this.position++;
      return { kind: "ident", text: this.text.slice(start, this.position), span: this.span(start) };
    }
    if (char === "@") {
      this.position++;
      while (this.position < this.text.length && IDENT_PART.test(this.text[this.position]!)) this.position++;
      return { kind: "at", text: this.text.slice(start, this.position), span: this.span(start) };
    }
    if (PUNCTUATION.has(char)) {
      this.position++;
      return { kind: "punct", text: char as "{", span: this.span(start) };
    }
    this.position++;
    return { kind: "error", code: "E001", message: `unexpected character "${char}"`, span: this.span(start) };
  }

  rest(): { text: string; span: Span } {
    this.skipSpace();
    const start = this.position;
    const text = this.text.slice(start).trimEnd();
    this.position = this.text.length;
    return { text, span: { line: this.line, column: start + 1, length: text.length } };
  }

  bare(): { text: string; span: Span } {
    const start = this.position;
    while (this.position < this.text.length && !SPACE.test(this.text[this.position]!)) this.position++;
    return { text: this.text.slice(start, this.position), span: this.span(start) };
  }

  private readString(): Token {
    const start = this.position;
    this.position++;
    let value = "";
    while (this.position < this.text.length) {
      const char = this.text[this.position]!;
      if (char === "\\" && this.position + 1 < this.text.length) {
        value += this.text[this.position + 1];
        this.position += 2;
        continue;
      }
      if (char === '"') {
        this.position++;
        return { kind: "string", text: value, span: this.span(start) };
      }
      value += char;
      this.position++;
    }
    return { kind: "error", code: "E002", message: "unterminated string", span: this.span(start) };
  }

  private readNumber(): Token {
    const start = this.position;
    if (this.text[this.position] === "-") this.position++;
    while (this.position < this.text.length && /[0-9.]/.test(this.text[this.position]!)) this.position++;
    return { kind: "number", value: Number(this.text.slice(start, this.position)), span: this.span(start) };
  }

  private skipSpace(): void {
    while (this.position < this.text.length && SPACE.test(this.text[this.position]!)) this.position++;
  }

  private span(start: number): Span {
    return { line: this.line, column: start + 1, length: this.position - start };
  }
}
