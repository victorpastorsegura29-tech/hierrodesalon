// Imágenes pequeñas de prueba, hechas a mano (sin dependencias): un PNG y un
// JPEG válidos de las medidas pedidas, como «data:».

import { deflateSync } from "node:zlib";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** PNG de un solo color (rojo oscuro), con canal alfa. */
export function pngDataUrl(width: number, height: number): string {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const row = new Uint8Array(1 + width * 4);
  for (let x = 0; x < width; x += 1) row.set([180, 30, 30, 255], 1 + x * 4);
  const raw = new Uint8Array(row.length * height);
  for (let y = 0; y < height; y += 1) raw.set(row, y * row.length);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))];
  const bytes = Buffer.concat(parts);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

/** Logo de prueba: 300 × 100 px. */
export const TEST_LOGO = { src: pngDataUrl(300, 100), width: 300, height: 100 } as const;
