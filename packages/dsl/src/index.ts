import { hasErrors, type Diagnostic } from "./diagnostics.ts";
import { parse, type ParseOptions } from "./parser.ts";
import { print } from "./printer.ts";

export * from "./diagnostics.ts";
export { parse, type ParseOptions, type ParseResult, type Resolver } from "./parser.ts";
export { print, quote } from "./printer.ts";
export { ARROWS } from "./lexer.ts";
export { matchClassRelation, matchErRelation, type Relation } from "./relations.ts";

export function format(source: string, options: ParseOptions = {}): { text?: string; diagnostics: Diagnostic[] } {
  const { doc, diagnostics } = parse(source, options);
  if (hasErrors(diagnostics)) return { diagnostics };
  return { text: print(doc), diagnostics };
}
export { clearPins, readPins, setPins, type PinPosition } from "./pins.ts";
export { clearColors, readColor, readColors, setColors, type ColorSlot } from "./colors.ts";
