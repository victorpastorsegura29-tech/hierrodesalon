// Para mirar dentro de un PDF en las pruebas: el texto que dibuja y las
// imágenes que lleva incrustadas.

import { inflateSync } from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

/** pdf-lib escribe el texto en hexadecimal (WinAnsi): así se busca en el archivo. */
export const hex = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()).join("");

/** Lo que dibujan las hojas, descomprimido. */
export function pdfDrawing(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    const start = raw.indexOf("stream", at);
    if (start < 0) break;
    const dataStart = start + (raw[start + 6] === 0x0d ? 8 : 7);
    const end = raw.indexOf("endstream", dataStart);
    if (end < 0) break;
    try {
      parts.push(inflateSync(raw.subarray(dataStart, end)).toString("latin1"));
    } catch {
      // no es un stream comprimido
    }
    at = end + 9;
  }
  return parts.join("\n");
}

/** Cuántas imágenes lleva incrustadas el PDF (la máscara de transparencia de un PNG cuenta como otra). */
export async function pdfImageCount(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes);
  let count = 0;
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) count += 1;
  }
  return count;
}

/** Cada texto que dibujan las hojas, con su sitio y su tamaño. */
export function pdfStrings(bytes: Uint8Array): Array<{ text: string; x: number; size: number }> {
  const found = pdfDrawing(bytes).matchAll(/\/\S+ ([\d.]+) Tf[\s\S]*?1 0 0 1 ([\d.-]+) [\d.-]+ Tm\s*<([0-9A-F]*)> Tj/g);
  return [...found].map(([, size, x, code]) => ({ text: Buffer.from(code, "hex").toString("latin1"), x: Number(x), size: Number(size) }));
}
