declare module "opentype.js" {
  export type Path = object;
  export class Glyph {
    constructor(options: { name: string; unicode?: number; advanceWidth: number; path: Path });
    advanceWidth?: number;
    path: Path;
  }
  export class Font {
    constructor(options: { familyName: string; styleName: string; unitsPerEm: number; ascender: number; descender: number; glyphs: Glyph[] });
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: { get(index: number): Glyph };
    charToGlyph(char: string): Glyph;
    getKerningValue(left: Glyph, right: Glyph): number;
    toArrayBuffer(): ArrayBuffer;
  }
  const opentype: { parse(buffer: ArrayBuffer): Font; Glyph: typeof Glyph; Font: typeof Font };
  export default opentype;
}
