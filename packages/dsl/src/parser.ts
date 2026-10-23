import { plotLine, PlotError } from "./plot.ts";
import {
  familyIssues,
  DIAGRAM_KINDS,
  DIRECTIONS,
  FRAGMENT_TYPES,
  HEX_COLOUR,
  IMPLICIT_NODE_TYPE,
  NODE_TYPES,
  NODE_TYPES_BY_KIND,
  FIELD_KEYS,
  ICONS,
  ICON_NAMES,
  KINDS,
  COLOUR_SLOTS,
  TONE_SLOTS,
  emptyDocument,
  isContainer,
  isRecordType,
  nextEdgeId,
  nodeTypeAllowed,
  type ChartSeries,
  type DiagramKind,
  type Direction,
  type Document,
  type EdgeStyle,
  type Field,
  type FieldKey,
  type FragmentType,
  type Node,
  type NodeType,
  type PaletteSlotName,
  type Step,
} from "@dg/model";
import { ErrorCode, diagnostic, type Diagnostic, type Span } from "./diagnostics.ts";
import { LineCursor, type Token } from "./lexer.ts";
import { isIsoDate, matchClassRelation, matchErRelation, parseGanttTiming, type Relation } from "./relations.ts";
import { closest } from "./suggest.ts";
import { AXIS_LINE, CHART_WORDS, POINT_LINE, QUADRANT_LINE, QUADRANT_SLOTS, SANKEY_LINE, SET_LINE, parseAmount, stageId, splitAxis, unquote } from "./charts.ts";

export type Resolver = (path: string) => Document | undefined;

export type ParseOptions = { resolve?: Resolver };

export type ParseResult = { doc: Document; diagnostics: Diagnostic[] };

type ReferenceRole = "connection" | "view" | "layout" | "dependency";

type Reference = { id: string; span: Span; role: ReferenceRole; container?: string | undefined };

type FragmentStep = Extract<Step, { kind: "fragment" }>;

type OpenFragment = { fragment: FragmentStep; span: Span };

type OpenGroup = { id: string; span: Span };

type OpenRecord = { node: Node; span: Span };

type Topic = { id: string; indent: number };

const KEYWORDS = ["use", "colors", "direction", "show", "hide", "note", "else", "and", "end", ...FRAGMENT_TYPES];
const GANTT_START = "start";
const PSEUDO_STATE = "[*]";
const EVENT_LINE = /^\s*(.+?)\s*:\s+(.+?)\s*$/;
const QUOTED_EVENT_LINE = /^\s*(.+?)\s+"((?:[^"\\]|\\.)*)"\s*$/;
const STATEMENT_WORDS = [...KEYWORDS, ...NODE_TYPES];
const LAYOUT_SECTION = "@layout";
const TYPO_WARNING_MIN_LENGTH = 4;
const WRONG_ARROW = /^\s*[A-Za-z_]\w*\s*(=>|==>|<->|<-|→|—>|–>)\s*/;
const NOT_NULL = /^not_?null$/i;
const CARRY_FORWARD = /^(?:\}|end|else\b|and\b)/;

class LineAbort extends Error {}

type Mark = { headerSeen: boolean; nodes: number; edges: number; fields: number; record: Node | undefined; inLayout: boolean };

export function parse(source: string, options: ParseOptions = {}): ParseResult {
  return new Parser(options).run(source);
}

class Parser {
  private readonly options: ParseOptions;
  private readonly diagnostics: Diagnostic[] = [];
  private readonly declared = new Map<string, Span>();
  private readonly external = new Set<string>();
  private readonly references: Reference[] = [];
  private readonly groups: OpenGroup[] = [];
  private readonly fragments: OpenFragment[] = [];
  private doc: Document = emptyDocument("flow");
  private headerSeen = false;
  private inLayout = false;
  private inColors = false;
  private unresolvedUses = false;
  private record: OpenRecord | undefined;
  private readonly topics: Topic[] = [];
  private topicCount = 0;
  private section: string | undefined;
  private sectionCount = 0;
  private pending: string[] = [];
  private createdStep: Step | undefined;
  private createdSeries: ChartSeries | undefined;
  private plotSeen = false;

  constructor(options: ParseOptions) {
    this.options = options;
  }

  run(source: string): ParseResult {
    const lines = source.split(/\r?\n/);
    lines.forEach((text, index) => {
      const trimmed = text.trim();
      if (trimmed === "") return;
      if (trimmed.startsWith("#")) {
        this.pending.push(trimmed);
        return;
      }
      const cursor = new LineCursor(text, index + 1);
      const mark = this.mark();
      try {
        if (this.headerSeen) this.statement(cursor);
        else this.header(cursor);
      } catch (error) {
        if (!(error instanceof LineAbort)) throw error;
      }
      if (CARRY_FORWARD.test(trimmed)) return;
      this.attachComments(mark);
    });
    if (this.pending.length > 0) this.documentComments().end = this.pending;
    if (!this.headerSeen) {
      this.report(ErrorCode.MissingHeader, missingHeaderMessage(), { line: 1, column: 1, length: 0 });
    }
    if(this.doc.chart?.type === "scatter")for(const series of this.doc.chart.series)if(series.values?.length===0){series.points=[];delete series.values;}
    this.closeAll();
    this.resolveReferences();
    if (this.spec().syntax === "schedule") this.checkSchedule();
    if (this.spec().syntax === "flows") this.checkFlows();
    if (this.spec().syntax === "sets") this.checkSets();
    for (const issue of familyIssues(this.doc,this.external,this.unresolvedUses)) this.report(ErrorCode.BadValue,issue.message,this.declared.get(issue.id ?? "") ?? {line:1,column:1,length:1});
    return { doc: this.doc, diagnostics: this.diagnostics };
  }

  private mark(): Mark {
    this.createdStep = undefined;
    this.createdSeries = undefined;
    return {
      headerSeen: this.headerSeen,
      nodes: this.doc.nodes.length,
      edges: this.doc.edges.length,
      fields: this.record?.node.fields?.length ?? 0,
      record: this.record?.node,
      inLayout: this.inLayout,
    };
  }

  private documentComments(): NonNullable<Document["comments"]> {
    return (this.doc.comments ??= {});
  }

  private attachComments(mark: Mark): void {
    if (this.pending.length === 0) return;
    const comments = this.pending;
    this.pending = [];
    if (!mark.headerSeen) {
      this.documentComments().top = comments;
      return;
    }
    const field = mark.record?.fields?.[mark.fields];
    const node = this.doc.nodes.slice(mark.nodes).find((item) => !item.implicit);
    const edge = this.doc.edges[mark.edges];
    const prefersEdge = this.spec().syntax === "flows";
    const target = field ?? this.createdSeries ?? this.createdStep ?? (prefersEdge ? (edge ?? node) : (node ?? edge));
    if (target) {
      target.comments = [...(target.comments ?? []), ...comments];
      return;
    }
    const bucket = mark.inLayout || this.inLayout ? "layout" : "head";
    const existing = this.documentComments()[bucket];
    this.documentComments()[bucket] = [...(existing ?? []), ...comments];
  }

  private header(cursor: LineCursor): void {
    const first = cursor.peek();
    const word = first?.kind === "ident" ? first.text : undefined;
    const kind = word && (DIAGRAM_KINDS as readonly string[]).includes(word) ? (word as DiagramKind) : undefined;
    this.headerSeen = true;
    if (!kind) {
      const suggestion = word ? closest(word, DIAGRAM_KINDS) : undefined;
      this.report(ErrorCode.MissingHeader, missingHeaderMessage(), first!.span, suggestion);
      if (!suggestion) {
        this.statement(cursor);
        return;
      }
      this.start(suggestion as DiagramKind);
    } else {
      this.start(kind);
    }
    this.take(cursor);
    const title = cursor.peek();
    if (title?.kind === "string" || title?.kind === "ident") {
      this.take(cursor);
      this.doc.title = title.text;
    }
    this.expectEnd(cursor);
  }

  private start(kind: DiagramKind): void {
    this.doc = emptyDocument(kind);
    if (KINDS[kind].syntax === "sequence") this.doc.steps = [];
  }

  private spec() {
    return KINDS[this.doc.kind];
  }

  private statement(cursor: LineCursor): void {
    if (this.inColors) {
      this.colourLine(cursor);
      return;
    }
    if (this.record) {
      this.recordLine(cursor);
      return;
    }
    const leadsColors = cursor.peek();
    if (!this.inLayout && leadsColors?.kind === "ident" && leadsColors.text === "colors") {
      this.openColors(leadsColors, cursor);
      return;
    }
    const spec = this.spec();
    if(spec.syntax === "plot") {
      try {
        if(/^\s*plot\b/.test(cursor.text)){if(this.plotSeen)throw new PlotError('duplicate plot');this.plotSeen=true;}
        this.createdSeries=plotLine(this.doc,cursor);
      } catch(error){ if(!(error instanceof PlotError))throw error; this.fail(ErrorCode.BadValue,error.message,{line:cursor.line,column:1,length:cursor.text.length}); }
      return;
    }
    if (spec.syntax === "outline" && !this.inLayout) {
      this.topic(cursor);
      return;
    }
    if (spec.syntax === "events" && !this.inLayout) {
      this.eventLine(cursor);
      return;
    }
    const opensLayout = cursor.text.trim().startsWith("@");
    if (spec.syntax === "chart" && !this.inLayout && !opensLayout) {
      this.chartLine(cursor);
      return;
    }
    if (spec.syntax === "flows" && !this.inLayout && !opensLayout) {
      this.flowLine(cursor);
      return;
    }
    if (spec.syntax === "sets" && !this.inLayout && SET_LINE.test(cursor.text)) {
      this.setLine(cursor);
      return;
    }
    if (spec.relations === "er" || spec.relations === "uml") {
      const relation = spec.relations === "er" ? matchErRelation(cursor.text) : matchClassRelation(cursor.text);
      if (relation) {
        this.relation(relation, cursor.line);
        return;
      }
    }
    if (this.doc.kind === "state" && cursor.text.includes(PSEUDO_STATE)) {
      cursor = this.pseudoStates(cursor);
    }
    const first = this.take(cursor);
    if (first.kind === "punct" && first.text === "}") {
      this.closeGroup(first.span);
      this.expectEnd(cursor);
      return;
    }
    if (first.kind === "at") {
      if (first.text !== LAYOUT_SECTION) {
        this.fail(ErrorCode.UnknownStatement, `unknown section "${first.text}"`, first.span, LAYOUT_SECTION);
      }
      this.inLayout = true;
      this.expectEnd(cursor);
      return;
    }
    if (first.kind !== "ident") {
      this.fail(ErrorCode.UnknownStatement, "expected a statement", first.span);
    }
    if (this.inLayout) {
      this.layoutStatement(first, cursor);
      return;
    }
    const second = cursor.peek();
    if (second?.kind === "arrow" && spec.relations === "arrows") {
      this.connection(first, cursor);
      return;
    }
    if (spec.syntax === "schedule") {
      if (first.text === GANTT_START) return this.ganttStart(first, cursor);
      if (first.text === "section") return this.ganttSection(cursor);
      if (first.text === "task" || first.text === "milestone") return this.ganttItem(first, cursor);
    }
    switch (first.text) {
      case "use":
        return this.use(first, cursor);
      case "direction":
        return this.direction(first, cursor);
      case "show":
      case "hide":
        return this.visibility(first, cursor);
      case "note":
        return this.note(first, cursor);
      case "else":
      case "and":
        return this.branch(first, cursor);
      case "alt":
      case "opt":
      case "loop":
      case "par":
        return this.openFragment(first, cursor);
    }
    if (first.text === "end" && cursor.atEnd() && spec.syntax === "sequence") {
      this.closeFragment(first.span);
      return;
    }
    if ((NODE_TYPES as readonly string[]).includes(first.text)) {
      if (second?.kind !== "ident") {
        this.fail(ErrorCode.MissingArgument, `expected an id after "${first.text}"`, first.span);
      }
      this.nodeDeclaration(first, cursor);
      return;
    }
    const arrow = WRONG_ARROW.exec(cursor.text);
    if (arrow && spec.relations === "arrows") {
      const column = cursor.text.indexOf(arrow[1]!, first.span.column - 1 + first.text.length) + 1;
      this.fail(ErrorCode.UnexpectedToken, `"${arrow[1]}" is not an arrow; use ->, ->>, --> or -x`, { line: cursor.line, column, length: arrow[1]!.length }, "->");
    }
    const suggestion = closest(first.text, STATEMENT_WORDS);
    const hint = suggestion ? `; did you mean "${suggestion}"?` : "";
    this.fail(ErrorCode.UnknownStatement, `unknown statement "${first.text}"${hint}`, first.span, suggestion);
  }

  /** Opens the block form: `colors { ... }` on its own line, closed by a bare `}`. */
  private openColors(_keyword: Token & { kind: "ident" }, cursor: LineCursor): void {
    this.take(cursor); // the leading "colors" keyword is still on the cursor
    const open = cursor.peek();
    if (open === undefined) {
      this.fail(ErrorCode.UnexpectedToken, 'expected "{" after colors', { line: cursor.line, column: cursor.text.length + 1, length: 0 }, "{");
    }
    if (open.kind !== "punct" || open.text !== "{") {
      this.fail(ErrorCode.UnexpectedToken, 'expected "{" after colors', open.span, "{");
    }
    this.take(cursor);
    this.expectEnd(cursor);
    this.inColors = true;
  }

  /** One line inside `colors`: a slot name followed by one or two hex colours. */
  private colourLine(cursor: LineCursor): void {
    const first = this.take(cursor);
    if (first.kind === "punct" && first.text === "}") {
      this.inColors = false;
      this.expectEnd(cursor);
      return;
    }
    if (first.kind !== "ident") {
      this.fail(ErrorCode.UnexpectedToken, "expected a colour slot name", first.span);
    }
    const slot = first.text as PaletteSlotName;
    const slots: readonly string[] = [...COLOUR_SLOTS, ...TONE_SLOTS];
    if (!slots.includes(slot)) {
      const suggestion = closest(slot, slots);
      this.fail(
        ErrorCode.UnknownStatement,
        `unknown colour slot "${slot}"${suggestion === undefined ? "" : `; did you mean "${suggestion}"?`}`,
        first.span,
        suggestion,
      );
    }
    const values = this.colourValues(cursor);
    const spec = this.doc.colors ??= {};
    const slotKey = slot as keyof typeof spec;
    if (spec[slotKey] !== undefined) {
      this.fail(ErrorCode.BadAttribute, `duplicate colour slot "${slot}"`, first.span);
    }
    const isTone = (TONE_SLOTS as readonly string[]).includes(slot);
    if (isTone) {
      const [soft, strong] = values;
      (spec as Record<string, { soft?: string; strong: string }>)[slot] =
        strong === undefined ? { strong: soft!.text } : { soft: soft!.text, strong: strong.text };
    } else {
      if (values.length > 1) {
        this.fail(ErrorCode.UnexpectedToken, `"${slot}" takes one colour`, values[1]!.span);
      }
      (spec as Record<string, string>)[slot] = values[0]!.text;
    }
    this.expectEnd(cursor);
  }

  private colourValues(cursor: LineCursor): { text: string; span: Span }[] {
    const values: { text: string; span: Span }[] = [];
    for (let value = this.take(cursor); value.kind === "string"; value = this.take(cursor)) {
      if (!HEX_COLOUR.test(value.text)) {
        this.fail(ErrorCode.BadValue, `"${value.text}" is not a hex colour like "#4c5bd4"`, value.span);
      }
      values.push({ text: value.text, span: value.span });
      if (cursor.peek()?.kind !== "string") break;
    }
    if (values.length === 0) {
      this.fail(
        ErrorCode.MissingArgument,
        'expected a hex colour like "#4c5bd4"',
        { line: cursor.line, column: cursor.text.length + 1, length: 0 },
      );
    }
    if (values.length > 2) {
      this.fail(ErrorCode.UnexpectedToken, "at most two colours (soft, then strong)", values[2]!.span);
    }
    return values;
  }

  private use(keyword: Token, cursor: LineCursor): void {
    const path = cursor.rest();
    if (path.text === "") this.fail(ErrorCode.MissingArgument, "expected a path after use", keyword.span);
    this.doc.uses.push(path.text);
    if (!this.options.resolve) {
      this.unresolvedUses = true;
      return;
    }
    const used = this.options.resolve(path.text);
    if (!used) {
      this.report(ErrorCode.CannotLoad, `cannot load "${path.text}"`, path.span);
      this.unresolvedUses = true;
      return;
    }
    for (const node of used.nodes) this.external.add(node.id);
  }

  private direction(keyword: Token, cursor: LineCursor): void {
    if (this.spec().syntax !== "graph" && this.spec().syntax !== "records") {
      this.fail(ErrorCode.NotAllowedHere, `a ${this.spec().name.toLowerCase()} has no direction`, keyword.span);
    }
    const value = this.take(cursor);
    if (value.kind !== "ident" || !(DIRECTIONS as readonly string[]).includes(value.text)) {
      const word = value.kind === "ident" ? value.text : "";
      this.fail(ErrorCode.BadDirection, `direction must be one of ${DIRECTIONS.join(", ")}`, value.span, closest(word, DIRECTIONS));
    }
    this.expectEnd(cursor);
    this.view().direction = value.text as Direction;
  }

  private visibility(keyword: Token & { kind: "ident" }, cursor: LineCursor): void {
    if (this.doc.kind === "model") {
      this.fail(ErrorCode.NotAllowedHere, `"${keyword.text}" is for diagrams, not the model`, keyword.span);
    }
    const ids = this.idList(cursor, keyword.span, "view");
    const view = this.view();
    const key = keyword.text as "show" | "hide";
    view[key] = [...(view[key] ?? []), ...ids];
  }

  private note(keyword: Token, cursor: LineCursor): void {
    this.requireSequence(keyword, "note");
    const over = this.take(cursor);
    if (over.kind !== "ident" || over.text !== "over") {
      this.fail(ErrorCode.UnexpectedToken, 'expected "over" after note', over.span, "over");
    }
    const ids: string[] = [];
    for (;;) {
      const id = this.take(cursor);
      if (id.kind !== "ident") this.fail(ErrorCode.UnexpectedToken, "expected a participant id", id.span);
      ids.push(id.text);
      this.references.push({ id: id.text, span: id.span, role: "connection" });
      const separator = this.take(cursor);
      if (separator.kind === "punct" && separator.text === ":") break;
      if (separator.kind !== "punct" || separator.text !== ",") {
        this.fail(ErrorCode.UnexpectedToken, 'expected "," or ":" in note', separator.span);
      }
    }
    this.addStep({ kind: "note", over: ids, text: cursor.rest().text });
  }

  private openFragment(keyword: Token & { kind: "ident" }, cursor: LineCursor): void {
    this.requireSequence(keyword, keyword.text);
    const guard = cursor.rest().text;
    const fragment: FragmentStep = {
      kind: "fragment",
      type: keyword.text as FragmentType,
      branches: [guard === "" ? { steps: [] } : { guard, steps: [] }],
    };
    this.addStep(fragment);
    this.fragments.push({ fragment, span: keyword.span });
  }

  private branch(keyword: Token & { kind: "ident" }, cursor: LineCursor): void {
    this.requireSequence(keyword, keyword.text);
    const open = this.fragments.at(-1);
    if (!open) this.fail(ErrorCode.UnexpectedClose, `"${keyword.text}" outside alt or par`, keyword.span);
    if (open.fragment.type !== "alt" && open.fragment.type !== "par") {
      this.fail(ErrorCode.UnexpectedClose, `"${open.fragment.type}" has a single branch`, keyword.span);
    }
    const guard = cursor.rest().text;
    open.fragment.branches.push(guard === "" ? { steps: [] } : { guard, steps: [] });
  }

  private closeFragment(span: Span): void {
    if (!this.fragments.pop()) this.fail(ErrorCode.UnexpectedClose, '"end" without an open alt, opt, loop or par', span);
  }

  private nodeDeclaration(typeToken: Token & { kind: "ident" }, cursor: LineCursor): void {
    const type = typeToken.text as NodeType;
    if (!nodeTypeAllowed(this.doc.kind, type)) {
      const allowed = NODE_TYPES_BY_KIND[this.doc.kind].join(", ");
      this.fail(ErrorCode.NotAllowedHere, `"${type}" is not allowed in a ${this.doc.kind}; use one of ${allowed}`, typeToken.span);
    }
    const idToken = this.take(cursor) as Token & { kind: "ident" };
    const first = this.declared.get(idToken.text);
    if (first) {
      this.fail(ErrorCode.DuplicateId, `duplicate id "${idToken.text}" (first declared on line ${first.line})`, idToken.span);
    }
    const node: Node = { id: idToken.text, type, attrs: {} };
    const parent = this.groups.at(-1);
    if (parent) node.parent = parent.id;
    let opensGroup = false;
    while (!cursor.atEnd()) {
      const token = this.take(cursor);
      if (token.kind === "string" && node.label === undefined && Object.keys(node.attrs).length === 0 && !node.icon) {
        node.label = token.text;
      } else if (token.kind === "ident") {
        this.attribute(node, token, cursor);
      } else if (token.kind === "punct" && token.text === "{") {
        if (isRecordType(type)) {
          node.fields = [];
          this.expectEnd(cursor);
          this.declared.set(node.id, idToken.span);
          this.doc.nodes.push(node);
          this.record = { node, span: typeToken.span };
          return;
        }
        if (!isContainer(this.doc.kind, type)) {
          const containers = [...this.spec().containers, "table", "class"].join(", ");
          this.fail(ErrorCode.UnexpectedToken, `only ${containers} take "{" here`, token.span);
        }
        opensGroup = true;
        this.expectEnd(cursor);
      } else {
        this.fail(ErrorCode.UnexpectedToken, "expected a label, key=value or {", token.span);
      }
    }
    this.declared.set(node.id, idToken.span);
    this.doc.nodes.push(node);
    if (opensGroup) this.groups.push({ id: node.id, span: typeToken.span });
  }

  private attribute(node: Node, key: Token & { kind: "ident" }, cursor: LineCursor): void {
    const equals = this.take(cursor);
    if (equals.kind !== "punct" || equals.text !== "=") {
      this.fail(ErrorCode.BadAttribute, `expected "=" after "${key.text}"`, equals.span);
    }
    const next = cursor.peek();
    let value: string;
    let valueSpan: Span;
    if (next?.kind === "string" && next.span.column === equals.span.column + 1) {
      this.take(cursor);
      value = next.text;
      valueSpan = next.span;
    } else {
      const bare = cursor.bare();
      value = bare.text;
      valueSpan = bare.span;
    }
    if (value === "") this.fail(ErrorCode.BadAttribute, `missing value for "${key.text}"`, key.span);
    if (key.text === "icon") {
      if (node.icon !== undefined) this.fail(ErrorCode.BadAttribute, 'duplicate attribute "icon"', key.span);
      node.icon = value;
      if (!(value in ICONS)) {
        const suggestion = closest(value, ICON_NAMES);
        const hint = suggestion ? `; did you mean "${suggestion}"?` : "; dg icons lists them";
        this.report(ErrorCode.UnknownIcon, `unknown icon "${value}"${hint}`, valueSpan, suggestion);
      }
      return;
    }
    if (key.text in node.attrs) this.fail(ErrorCode.BadAttribute, `duplicate attribute "${key.text}"`, key.span);
    node.attrs[key.text] = value;
  }

  private connection(fromToken: Token & { kind: "ident" }, cursor: LineCursor): void {
    const arrow = this.take(cursor) as Token & { kind: "arrow" };
    const toToken = this.take(cursor);
    if (toToken.kind !== "ident") this.fail(ErrorCode.UnexpectedToken, `expected a target id after "${arrow.text}"`, toToken.span);
    const label = this.connectionLabel(cursor);
    const container = this.groups.at(-1)?.id;
    this.references.push({ id: fromToken.text, span: fromToken.span, role: "connection", container });
    this.references.push({ id: toToken.text, span: toToken.span, role: "connection", container });
    if (this.spec().syntax === "sequence") {
      this.addStep(withLabel({ kind: "message", from: fromToken.text, to: toToken.text, style: arrow.style }, label));
      return;
    }
    const id = nextEdgeId(this.doc.edges, fromToken.text, toToken.text);
    this.doc.edges.push(withLabel({ id, from: fromToken.text, to: toToken.text, style: arrow.style as EdgeStyle }, label));
  }

  private connectionLabel(cursor: LineCursor): string | undefined {
    const next = cursor.peek();
    if (!next) return undefined;
    if (next.kind === "punct" && next.text === ":") {
      this.take(cursor);
      const text = cursor.rest().text;
      return text === "" ? undefined : text;
    }
    if (next.kind === "string") {
      this.take(cursor);
      this.expectEnd(cursor);
      return next.text;
    }
    this.fail(ErrorCode.UnexpectedToken, 'expected a quoted label or ": label"', next.span);
  }

  private layoutStatement(first: Token & { kind: "ident" }, cursor: LineCursor): void {
    if (first.text === "pin") {
      const id = this.take(cursor);
      const x = this.take(cursor);
      const y = this.take(cursor);
      if (id.kind !== "ident" || x.kind !== "number" || y.kind !== "number") {
        this.fail(ErrorCode.BadLayout, "expected: pin <id> <x> <y>", first.span);
      }
      this.expectEnd(cursor);
      this.references.push({ id: id.text, span: id.span, role: "layout" });
      this.layout().pins[id.text] = { x: x.value, y: y.value };
      return;
    }
    if (first.text === "rank") {
      const same = this.take(cursor);
      if (same.kind !== "ident" || same.text !== "same") {
        this.fail(ErrorCode.BadLayout, "expected: rank same <id> <id> ...", first.span, "same");
      }
      const ids = this.idList(cursor, first.span, "layout", true);
      if (ids.length < 2) this.fail(ErrorCode.BadLayout, "rank same needs at least two ids", first.span);
      this.layout().ranks.push(ids);
      return;
    }
    this.fail(ErrorCode.BadLayout, "only pin and rank are allowed after @layout", first.span);
  }

  private idList(cursor: LineCursor, anchor: Span, role: ReferenceRole, spaceSeparated = false): string[] {
    const ids: string[] = [];
    while (!cursor.atEnd()) {
      const token = this.take(cursor);
      if (token.kind === "punct" && token.text === ",") continue;
      if (token.kind !== "ident") this.fail(ErrorCode.UnexpectedToken, "expected an id", token.span);
      ids.push(token.text);
      this.references.push({ id: token.text, span: token.span, role });
    }
    if (ids.length === 0) {
      this.fail(ErrorCode.MissingArgument, spaceSeparated ? "expected ids" : "expected a list of ids", anchor);
    }
    return ids;
  }

  private closeGroup(span: Span): void {
    if (!this.groups.pop()) this.fail(ErrorCode.UnexpectedClose, '"}" without an open group', span);
  }

  private recordLine(cursor: LineCursor): void {
    const open = this.record!;
    const text = cursor.text.trim();
    if (text === "}") {
      this.record = undefined;
      return;
    }
    if (open.node.type !== "table") {
      open.node.fields!.push({ name: text });
      return;
    }
    const name = this.take(cursor);
    if (name.kind !== "ident") this.fail(ErrorCode.UnexpectedToken, "expected a column name", name.span);
    const field: Field = { name: name.text };
    const keys: FieldKey[] = [];
    const isKey = (word: string): boolean => (FIELD_KEYS as readonly string[]).includes(word);
    if (!cursor.atEnd()) {
      const next = cursor.peek();
      if (!(next?.kind === "ident" && isKey(next.text)) && next?.kind !== "string") {
        const type = cursor.bare();
        field.type = type.text;
      }
    }
    while (!cursor.atEnd()) {
      const token = this.take(cursor);
      if (token.kind === "string" && field.note === undefined) {
        field.note = token.text;
      } else if (token.kind === "ident" && isKey(token.text)) {
        if (!keys.includes(token.text as FieldKey)) keys.push(token.text as FieldKey);
      } else {
        const word = token.kind === "ident" ? token.text : "";
        if (NOT_NULL.test(word)) {
          this.fail(ErrorCode.BadAttribute, `"${word}" is not needed: columns are NOT NULL unless marked null`, token.span, "");
        }
        const suggestion = closest(word, FIELD_KEYS);
        this.fail(ErrorCode.BadAttribute, `expected ${FIELD_KEYS.join(", ")} or a "note" after the column type`, token.span, suggestion);
      }
    }
    if (keys.length > 0) field.keys = keys;
    open.node.fields!.push(field);
  }

  private relation(relation: Relation, line: number): void {
    this.references.push({ id: relation.from, span: { line, column: relation.fromColumn, length: relation.from.length }, role: "connection" });
    this.references.push({ id: relation.to, span: { line, column: relation.toColumn, length: relation.to.length }, role: "connection" });
    const edge = {
      id: nextEdgeId(this.doc.edges, relation.from, relation.to),
      from: relation.from,
      to: relation.to,
      style: relation.style,
      ends: relation.ends,
    };
    this.doc.edges.push(relation.label === undefined ? edge : { ...edge, label: relation.label });
  }

  private topic(cursor: LineCursor): void {
    const indent = (cursor.text.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "  ").length;
    const label = cursor.text.trim().replace(/^[-*+]\s+/, "");
    while (this.topics.length > 0 && this.topics.at(-1)!.indent >= indent) this.topics.pop();
    const type = this.spec().implicitType;
    const id = `${type}${++this.topicCount}`;
    const node: Node = { id, type, label, attrs: {} };
    const parent = this.topics.at(-1);
    if (parent) node.parent = parent.id;
    this.doc.nodes.push(node);
    this.declared.set(id, { line: cursor.line, column: indent + 1, length: label.length });
    this.topics.push({ id, indent });
  }

  private pseudoStates(cursor: LineCursor): LineCursor {
    const scope = this.groups.at(-1)?.id;
    const startId = scope === undefined ? "__start" : `${scope}__start`;
    const endId = scope === undefined ? "__end" : `${scope}__end`;
    let text = cursor.text;
    if (text.trimStart().startsWith(PSEUDO_STATE)) {
      text = text.replace(PSEUDO_STATE, startId);
      this.pseudoNode(startId, "initial", scope, cursor.line);
    }
    if (text.includes(PSEUDO_STATE)) {
      text = text.replace(PSEUDO_STATE, endId);
      this.pseudoNode(endId, "final", scope, cursor.line);
    }
    return new LineCursor(text, cursor.line);
  }

  private pseudoNode(id: string, type: NodeType, parent: string | undefined, line: number): void {
    if (this.declared.has(id)) return;
    const node: Node = { id, type, implicit: true, attrs: {} };
    if (parent !== undefined) node.parent = parent;
    this.doc.nodes.push(node);
    this.declared.set(id, { line, column: 1, length: PSEUDO_STATE.length });
  }

  private eventLine(cursor: LineCursor): void {
    const text = cursor.text.trim();
    if (text.startsWith("section ") || text === "section") {
      this.take(cursor);
      this.ganttSection(cursor);
      return;
    }
    const match = QUOTED_EVENT_LINE.exec(cursor.text) ?? EVENT_LINE.exec(cursor.text);
    if (!match) {
      this.fail(ErrorCode.UnknownStatement, 'expected "when: what happened", e.g. 2024 Q3: Europe launch', {
        line: cursor.line,
        column: cursor.text.length - cursor.text.trimStart().length + 1,
        length: text.length,
      });
    }
    const id = `event${++this.topicCount}`;
    const node: Node = { id, type: "event", label: match[2]!.replace(/\\(.)/g, "$1"), attrs: { when: match[1]! } };
    if (this.section) node.parent = this.section;
    this.doc.nodes.push(node);
    this.declared.set(id, { line: cursor.line, column: 1, length: text.length });
  }

  private chartLine(cursor: LineCursor): void {
    const text = cursor.text;
    const indent = text.length - text.trimStart().length;
    const whole = { line: cursor.line, column: indent + 1, length: text.trim().length };
    const axis = AXIS_LINE.exec(text);
    if (axis) {
      const [low, high] = splitAxis(axis[2]!);
      const prefix = axis[1]!;
      this.doc.meta = { ...(this.doc.meta ?? {}), [`${prefix}Low`]: low };
      if (high !== undefined) this.doc.meta[`${prefix}High`] = high;
      return;
    }
    const quadrant = QUADRANT_LINE.exec(text);
    if (quadrant) {
      this.doc.meta = { ...(this.doc.meta ?? {}), [QUADRANT_SLOTS[quadrant[1]!]!]: unquote(quadrant[2]!) };
      return;
    }
    const point = POINT_LINE.exec(text);
    if (!point) {
      const word = text.trim().split(/\s+/)[0] ?? "";
      const suggestion = closest(word, CHART_WORDS);
      const span = suggestion ? { line: cursor.line, column: indent + 1, length: word.length } : whole;
      this.fail(ErrorCode.UnknownStatement, 'expected x-axis, y-axis, a quadrant such as top-left, or "Label: x, y"', span, suggestion);
    }
    const x = Number(point[2]);
    const y = Number(point[3]);
    for (const value of [x, y]) {
      if (!(value >= 0 && value <= 1)) this.fail(ErrorCode.BadValue, `${point[2]}, ${point[3]} is outside the chart; x and y go from 0 to 1`, whole);
    }
    const id = `point${++this.topicCount}`;
    this.doc.nodes.push({ id, type: "point", label: unquote(point[1]!), attrs: { x: String(x), y: String(y) } });
    this.declared.set(id, whole);
  }

  private flowLine(cursor: LineCursor): void {
    const text = cursor.text;
    const indent = text.length - text.trimStart().length;
    const whole = { line: cursor.line, column: indent + 1, length: text.trim().length };
    const match = SANKEY_LINE.exec(text);
    const unit = match ? null : /^\s*unit\s+(.+?)\s*$/.exec(text);
    if (unit) {
      this.doc.meta = { ...(this.doc.meta ?? {}), unit: unquote(unit[1]!) };
      return;
    }
    if (!match) {
      this.fail(ErrorCode.UnknownStatement, 'expected "Source -> Target: amount", e.g. Salary -> Budget: 5000', whole);
    }
    const amount = parseAmount(match[3]!);
    if (amount === undefined) this.fail(ErrorCode.BadValue, `"${match[3]}" is not a positive amount`, whole);
    const from = this.stage(unquote(match[1]!), whole);
    const to = this.stage(unquote(match[2]!), whole);
    if (from === to) this.fail(ErrorCode.BadValue, `"${unquote(match[1]!)}" cannot flow into itself`, whole);
    this.doc.edges.push({ id: nextEdgeId(this.doc.edges, from, to), from, to, style: "sync", value: amount });
  }

  private stage(label: string, span: Span): string {
    const existing = this.doc.nodes.find((node) => node.type === "stage" && (node.label ?? node.id) === label);
    if (existing) return existing.id;
    const id = stageId(label, new Set(this.doc.nodes.map((node) => node.id)));
    this.doc.nodes.push({ id, type: "stage", label, attrs: {} });
    this.declared.set(id, span);
    return id;
  }

  private checkFlows(): void {
    const outgoing = new Map<string, string[]>();
    for (const edge of this.doc.edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
    const state = new Map<string, "visiting" | "done">();
    const label = (id: string): string => this.doc.nodes.find((node) => node.id === id)?.label ?? id;
    const visit = (id: string, trail: string[]): boolean => {
      if (state.get(id) === "done") return false;
      if (state.get(id) === "visiting") {
        const span = this.declared.get(id) ?? { line: 1, column: 1, length: 0 };
        this.report(ErrorCode.Cycle, `flows loop back: ${[...trail, id].map(label).join(" -> ")}`, span);
        return true;
      }
      state.set(id, "visiting");
      for (const next of outgoing.get(id) ?? []) if (visit(next, [...trail, id])) return true;
      state.set(id, "done");
      return false;
    };
    for (const node of this.doc.nodes) if (visit(node.id, [])) return;
  }

  private setLine(cursor: LineCursor): void {
    const match = SET_LINE.exec(cursor.text)!;
    const indent = cursor.text.length - cursor.text.trimStart().length;
    const ids = match[1]!.split("&").map((id) => id.trim());
    let column = indent + 1;
    for (const id of ids) {
      const at = cursor.text.indexOf(id, column - 1);
      this.references.push({ id, span: { line: cursor.line, column: at + 1, length: id.length }, role: "connection" });
      column = at + id.length + 1;
    }
    if (new Set(ids).size !== ids.length) {
      this.fail(ErrorCode.BadValue, "each set may appear once in a region", { line: cursor.line, column: indent + 1, length: match[1]!.length });
    }
    const id = `overlap${++this.topicCount}`;
    this.doc.nodes.push({ id, type: "overlap", label: unquote(match[2]!), attrs: { sets: ids.join(",") } });
    this.declared.set(id, { line: cursor.line, column: indent + 1, length: cursor.text.trim().length });
  }

  private checkSets(): void {
    const sets = this.doc.nodes.filter((node) => node.type === "set");
    if (sets.length <= 3) return;
    const extra = sets[3]!;
    const span = this.declared.get(extra.id) ?? this.references.find((reference) => reference.id === extra.id)?.span ?? { line: 1, column: 1, length: 0 };
    this.report(ErrorCode.BadValue, `a Venn diagram holds at most 3 sets; "${extra.id}" is the ${sets.length === 4 ? "fourth" : `${sets.length}th`}`, span);
  }

  private ganttStart(keyword: Token, cursor: LineCursor): void {
    const date = cursor.rest();
    if (!isIsoDate(date.text)) {
      const message = /^\d{4}-\d{2}-\d{2}$/.test(date.text) ? `${date.text} is not a real date; check the month and day` : "start must be a date like 2026-11-02";
      this.fail(ErrorCode.BadValue, message, date.text === "" ? keyword.span : date.span);
    }
    this.doc.meta = { ...(this.doc.meta ?? {}), start: date.text };
  }

  private ganttSection(cursor: LineCursor): void {
    const rest = cursor.rest().text;
    const label = /^"(.*)"$/.test(rest) ? rest.slice(1, -1) : rest;
    const id = `section${++this.sectionCount}`;
    this.doc.nodes.push({ id, type: "section", label, attrs: {} });
    this.section = id;
  }

  private ganttItem(keyword: Token & { kind: "ident" }, cursor: LineCursor): void {
    const idToken = this.take(cursor);
    if (idToken.kind !== "ident") this.fail(ErrorCode.MissingArgument, `expected an id after "${keyword.text}"`, idToken.span);
    const first = this.declared.get(idToken.text);
    if (first) {
      this.fail(ErrorCode.DuplicateId, `duplicate id "${idToken.text}" (first declared on line ${first.line})`, idToken.span);
    }
    const node: Node = { id: idToken.text, type: keyword.text as NodeType, attrs: {} };
    if (this.section) node.parent = this.section;
    this.declared.set(node.id, idToken.span);
    const next = cursor.peek();
    if (next?.kind === "string") {
      this.take(cursor);
      node.label = next.text;
    }
    const rest = cursor.rest();
    const timing = parseGanttTiming(rest.text);
    if (!timing) {
      this.fail(ErrorCode.BadValue, "expected a duration like 3d or 2w, then optional after <ids> and on <date>", rest.span);
    }
    if (keyword.text === "task" && timing.duration === undefined) {
      this.report(ErrorCode.BadValue, `task "${node.id}" needs a duration like 3d or 2w`, rest.span.length > 0 ? rest.span : idToken.span);
    }
    if (keyword.text === "milestone" && timing.duration !== undefined) {
      this.report(ErrorCode.BadValue, "a milestone has no duration; remove it", rest.span);
      delete timing.duration;
    }
    if (timing.on !== undefined && !isIsoDate(timing.on)) {
      this.fail(ErrorCode.BadValue, `"${timing.on}" is not a date like 2026-11-02`, rest.span);
    }
    if (timing.duration !== undefined) node.attrs.duration = timing.duration;
    if (timing.after.length > 0) node.attrs.after = timing.after.join(",");
    if (timing.on !== undefined) node.attrs.on = timing.on;
    for (const id of timing.after) {
      this.references.push({ id, span: { line: rest.span.line, column: rest.span.column + rest.text.indexOf(id, timing.afterColumn), length: id.length }, role: "dependency" });
    }
    this.declared.set(node.id, idToken.span);
    this.doc.nodes.push(node);
  }

  private checkSchedule(): void {
    const byId = new Map(this.doc.nodes.map((node) => [node.id, node]));
    const state = new Map<string, "visiting" | "done">();
    const visit = (id: string, trail: string[]): void => {
      if (state.get(id) === "done") return;
      if (state.get(id) === "visiting") {
        const span = this.declared.get(id) ?? { line: 1, column: 1, length: 0 };
        this.report(ErrorCode.Cycle, `tasks depend on each other in a loop: ${[...trail, id].join(" -> ")}`, span);
        return;
      }
      state.set(id, "visiting");
      const after = byId.get(id)?.attrs.after;
      for (const dependency of after ? after.split(",") : []) {
        if (byId.has(dependency)) visit(dependency, [...trail, id]);
      }
      state.set(id, "done");
    };
    for (const node of this.doc.nodes) if (node.type === "task" || node.type === "milestone") visit(node.id, []);
  }

  private closeAll(): void {
    if (this.record) {
      this.report(ErrorCode.Unclosed, `${this.record.node.type} "${this.record.node.id}" is never closed with "}"`, this.record.span);
    }
    for (const group of this.groups) {
      this.report(ErrorCode.Unclosed, `group "${group.id}" is never closed with "}"`, group.span);
    }
    for (const open of this.fragments) {
      this.report(ErrorCode.Unclosed, `"${open.fragment.type}" is never closed with "end"`, open.span);
    }
  }

  private resolveReferences(): void {
    const implicit = new Set<string>();
    const canCheck = !this.unresolvedUses;
    const usesModel = this.doc.uses.length > 0;
    for (const reference of this.references) {
      const { id, span, role } = reference;
      if (this.declared.has(id) || this.external.has(id) || implicit.has(id)) continue;
      const suggestion = closest(id, [...this.declared.keys(), ...this.external]);
      if (role === "connection" && !usesModel && this.spec().implicitNodes !== false) {
        implicit.add(id);
        const node: Node = { id, type: IMPLICIT_NODE_TYPE[this.doc.kind], implicit: true, attrs: {} };
        if (reference.container !== undefined) node.parent = reference.container;
        this.doc.nodes.push(node);
        if (suggestion && id.length >= TYPO_WARNING_MIN_LENGTH) {
          this.report(ErrorCode.PossibleTypo, `"${id}" is not declared; did you mean "${suggestion}"?`, span, suggestion);
        }
        continue;
      }
      if (!canCheck) continue;
      const hint = suggestion ? `; did you mean "${suggestion}"?` : "";
      this.report(ErrorCode.UnknownNode, `unknown node "${id}"${hint}`, span, suggestion);
    }
  }

  private requireSequence(keyword: Token, word: string): void {
    if (this.spec().syntax !== "sequence") {
      this.fail(ErrorCode.NotAllowedHere, `"${word}" is only allowed in a sequence diagram`, keyword.span);
    }
  }

  private addStep(step: Step): void {
    this.steps().push(step);
    this.createdStep ??= step;
  }

  private steps(): Step[] {
    const open = this.fragments.at(-1);
    if (open) return open.fragment.branches.at(-1)!.steps;
    return (this.doc.steps ??= []);
  }

  private view(): NonNullable<Document["view"]> {
    return (this.doc.view ??= {});
  }

  private layout(): NonNullable<Document["layout"]> {
    return (this.doc.layout ??= { pins: {}, ranks: [] });
  }

  private take(cursor: LineCursor): Exclude<Token, { kind: "error" }> {
    const token = cursor.next();
    if (!token) {
      this.fail(ErrorCode.MissingArgument, "unexpected end of line", { line: cursor.line, column: cursor.text.length + 1, length: 0 });
    }
    if (token.kind === "error") this.fail(token.code, token.message, token.span);
    return token;
  }

  private expectEnd(cursor: LineCursor): void {
    const extra = cursor.next();
    if (!extra) return;
    this.fail(ErrorCode.UnexpectedToken, "unexpected text at end of line", extra.span);
  }

  private report(code: ErrorCode, message: string, span: Span, fix?: string): void {
    this.diagnostics.push(diagnostic(code, message, span, fix));
  }

  private fail(code: ErrorCode, message: string, span: Span, fix?: string): never {
    this.report(code, message, span, fix);
    throw new LineAbort();
  }
}

function withLabel<T extends object>(value: T, label: string | undefined): T & { label?: string } {
  return label === undefined ? value : { ...value, label };
}

function missingHeaderMessage(): string {
  return `the first line must name the diagram: ${DIAGRAM_KINDS.join(", ")}`;
}
