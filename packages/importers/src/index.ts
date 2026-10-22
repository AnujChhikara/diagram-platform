import { MermaidError, importMermaid } from "@dg/mermaid";
import { ImportError, type ImportResult } from "./common.ts";
import { importD2, looksLikeD2 } from "./d2.ts";
import { importDrawio } from "./drawio.ts";
import { importPlantUml } from "./plantuml.ts";

export { ImportError, type ImportResult } from "./common.ts";
export { importD2 } from "./d2.ts";
export { importDrawio, plainLabel, type DrawioOptions } from "./drawio.ts";
export { importPlantUml } from "./plantuml.ts";

export const IMPORT_FORMATS = ["mermaid", "plantuml", "drawio", "d2"] as const;

export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const FORMAT_NAMES: Record<ImportFormat, string> = { mermaid: "Mermaid", plantuml: "PlantUML", drawio: "draw.io", d2: "D2" };

const EXTENSIONS: Record<string, ImportFormat> = {
  ".mmd": "mermaid",
  ".mermaid": "mermaid",
  ".md": "mermaid",
  ".puml": "plantuml",
  ".plantuml": "plantuml",
  ".pu": "plantuml",
  ".iuml": "plantuml",
  ".wsd": "plantuml",
  ".drawio": "drawio",
  ".dio": "drawio",
  ".xml": "drawio",
  ".d2": "d2",
};

export function formatForFile(name: string): ImportFormat | undefined {
  const match = /\.[^./\\]+$/.exec(name.toLowerCase());
  return match ? EXTENSIONS[match[0]] : undefined;
}

export function detectFormat(text: string): ImportFormat {
  const trimmed = text.trimStart();
  if (/^@start\w+/m.test(text)) return "plantuml";
  if (/^<(\?xml|mxfile|mxGraphModel)/.test(trimmed) || /<mxGraphModel[\s>]/.test(trimmed.slice(0, 2000))) return "drawio";
  if (looksLikeD2(text)) return "d2";
  return "mermaid";
}

export function importDiagram(text: string, format?: ImportFormat): ImportResult & { format: ImportFormat } {
  const chosen = format ?? detectFormat(text);
  try {
    if (chosen === "plantuml") return { ...importPlantUml(text), format: chosen };
    if (chosen === "drawio") return { ...importDrawio(text), format: chosen };
    if (chosen === "d2") return { ...importD2(text), format: chosen };
    return { ...importMermaid(text), format: chosen };
  } catch (error) {
    if (error instanceof MermaidError) throw new ImportError(error.message);
    throw error;
  }
}
