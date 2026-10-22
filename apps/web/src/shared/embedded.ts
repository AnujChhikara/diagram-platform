export type EmbeddedSource = { entry: string; files: Record<string, string> };

const SOURCE_KEY = "dg-source";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_METADATA = /<metadata id="dg-source">([\s\S]*?)<\/metadata>/;

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Response(stream).text();
}

async function pngText(bytes: Uint8Array): Promise<string | undefined> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("latin1");
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const length = view.getUint32(offset);
    const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type !== "iTXt") continue;
    const keywordEnd = data.indexOf(0);
    if (decoder.decode(data.subarray(0, keywordEnd)) !== SOURCE_KEY) continue;
    const compressed = data[keywordEnd + 1] === 1;
    const languageEnd = data.indexOf(0, keywordEnd + 3);
    const body = data.subarray(data.indexOf(0, languageEnd + 1) + 1);
    return compressed ? inflate(body) : new TextDecoder().decode(body);
  }
  return undefined;
}

function svgText(text: string): string | undefined {
  const match = SVG_METADATA.exec(text);
  return match ? match[1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : undefined;
}

export async function readEmbeddedSource(file: Blob): Promise<EmbeddedSource | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = isPng(bytes) ? await pngText(bytes) : svgText(new TextDecoder().decode(bytes));
  if (text === undefined) return undefined;
  try {
    const value = JSON.parse(text) as { dg?: unknown; entry?: unknown; files?: Record<string, unknown> };
    if (value.dg !== 1 || typeof value.entry !== "string" || typeof value.files !== "object" || value.files === null) return undefined;
    if (!(value.entry in value.files) || !Object.values(value.files).every((item) => typeof item === "string")) return undefined;
    return { entry: value.entry, files: value.files as Record<string, string> };
  } catch {
    return undefined;
  }
}
