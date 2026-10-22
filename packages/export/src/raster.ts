import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";
import { FONT_FAMILY, FONT_FILES } from "@dg/fonts";
import { embedInPng } from "./source.ts";

export type PngOptions = { scale?: number; source?: string };

export type JpegOptions = { scale?: number; quality?: number };

export const JPEG_QUALITY = 90;

function rasterise(svg: string, scale: number) {
  const renderer = new Resvg(svg, {
    fitTo: { mode: "zoom", value: scale },
    font: { fontFiles: Object.values(FONT_FILES), loadSystemFonts: false, defaultFontFamily: FONT_FAMILY },
  });
  return renderer.render();
}

export function svgToPng(svg: string, options: PngOptions = {}): Buffer {
  const png = rasterise(svg, options.scale ?? 2).asPng();
  return options.source === undefined ? png : embedInPng(png, options.source);
}

export function svgToJpeg(svg: string, options: JpegOptions = {}): Buffer {
  const image = rasterise(svg, options.scale ?? 2);
  const encoded = jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, options.quality ?? JPEG_QUALITY);
  return encoded.data;
}
