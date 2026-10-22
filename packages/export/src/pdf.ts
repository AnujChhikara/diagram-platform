import PDFDocument from "pdfkit";
import SVGtoPDF from "svg-to-pdfkit";
import { FONT_FILES } from "@dg/fonts";

export type PdfText = {
  x: number;
  y: number;
  lines: readonly string[];
  size: number;
  semibold: boolean;
  anchor: "start" | "middle" | "end";
  fill: string;
  halo?: string;
};

export type PdfOptions = { width: number; height: number; title?: string; attachments?: Record<string, string>; texts?: readonly PdfText[] };

export const LINE_HEIGHT = 1.4;
const HALO_WIDTH = 5;

export const PX_TO_PT = 0.75;

const REGULAR = "Inter";
const SEMIBOLD = "Inter-SemiBold";

function drawText(doc: PDFKit.PDFDocument, text: PdfText): void {
  doc.font(text.semibold ? SEMIBOLD : REGULAR).fontSize(text.size);
  text.lines.forEach((line, index) => {
    const width = doc.widthOfString(line);
    const x = text.anchor === "middle" ? text.x - width / 2 : text.anchor === "end" ? text.x - width : text.x;
    const y = text.y + index * text.size * LINE_HEIGHT;
    const placement = { lineBreak: false, baseline: "alphabetic" as const };
    if (text.halo) {
      doc.save();
      doc.lineWidth(HALO_WIDTH).lineJoin("round").strokeColor(text.halo).text(line, x, y, { ...placement, stroke: true, fill: false });
      doc.restore();
    }
    doc.fillColor(text.fill).text(line, x, y, placement);
  });
}

export function svgToPdf(svg: string, options: PdfOptions): Promise<Buffer> {
  const width = options.width * PX_TO_PT;
  const height = options.height * PX_TO_PT;
  const doc = new PDFDocument({ size: [width, height], margin: 0, autoFirstPage: true, info: { Title: options.title ?? "Diagram", Creator: "dg" } });
  doc.registerFont(REGULAR, FONT_FILES.regular);
  doc.registerFont(SEMIBOLD, FONT_FILES.semibold);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  SVGtoPDF(doc, svg.replace(/font-weight="(6|7|8|9)00"/g, 'font-weight="bold"'), 0, 0, {
    width,
    height,
    assumePt: false,
    fontCallback: (_family: string, bold: boolean) => (bold ? SEMIBOLD : REGULAR),
    warningCallback: () => undefined,
  });
  if (options.texts?.length) {
    doc.save();
    doc.scale(PX_TO_PT);
    for (const text of options.texts) drawText(doc, text);
    doc.restore();
  }
  for (const [name, text] of Object.entries(options.attachments ?? {})) {
    doc.file(Buffer.from(text, "utf8"), { name: name.split("/").pop()!, type: "text/plain", description: `dg source: ${name}` });
  }
  doc.end();
  return done;
}
