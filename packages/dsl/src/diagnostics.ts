export const ErrorCode = {
  UnexpectedCharacter: "E001",
  UnterminatedString: "E002",
  MissingHeader: "E101",
  UnknownStatement: "E102",
  DuplicateId: "E103",
  UnknownNode: "E104",
  Unclosed: "E105",
  UnexpectedClose: "E106",
  BadAttribute: "E107",
  BadDirection: "E108",
  NotAllowedHere: "E109",
  BadLayout: "E110",
  MissingArgument: "E111",
  UnexpectedToken: "E112",
  CannotLoad: "E113",
  BadValue: "E115",
  Cycle: "E116",
  PossibleTypo: "W201",
  UnknownIcon: "W202",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export type Span = { line: number; column: number; length: number };

export type Fix = { line: number; column: number; endColumn: number; text: string };

export type Diagnostic = {
  code: ErrorCode;
  severity: "error" | "warning";
  message: string;
  line: number;
  column: number;
  fix?: Fix;
};

export function diagnostic(code: ErrorCode, message: string, span: Span, fixText?: string): Diagnostic {
  const result: Diagnostic = {
    code,
    severity: code.startsWith("W") ? "warning" : "error",
    message,
    line: span.line,
    column: span.column,
  };
  if (fixText !== undefined) {
    result.fix = { line: span.line, column: span.column, endColumn: span.column + span.length, text: fixText };
  }
  return result;
}

export function formatDiagnostic(file: string, item: Diagnostic): string {
  return `${file}:${item.line}:${item.column} ${item.code} ${item.message}`;
}

export function hasErrors(items: readonly Diagnostic[]): boolean {
  return items.some((item) => item.severity === "error");
}
