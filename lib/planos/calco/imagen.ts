// Imágenes en memoria con la forma de `ImageData`: así el motor del calco se
// prueba sin navegador.

import type { Vec } from "../dibujo/geometria";

export interface Picture {
  width: number;
  height: number;
  /** Rojo, verde, azul y opacidad de cada píxel, de 0 a 255. */
  data: Uint8ClampedArray;
}

/** Un solo canal, de 0 a 255. */
export interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Esquinas en este orden: arriba a la izquierda, arriba a la derecha, abajo a la derecha y abajo a la izquierda. */
export type Quad = readonly [Vec, Vec, Vec, Vec];

export const newPicture = (width: number, height: number): Picture => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** Tamaño que cabe en `side` puntos de lado sin agrandar la imagen. */
export function fitInside(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

type Channel = "luma" | "min";

/**
 * Reduce la imagen a un canal promediando bloques. `luma`: lo claro que es cada
 * punto. `min`: el menor de los tres colores, que en el papel blanco es alto y
 * en una mesa de madera, bajo.
 */
export function shrinkToGray(picture: Picture, side: number, channel: Channel = "luma"): Gray {
  const { width, height } = fitInside(picture.width, picture.height, side);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const [top, bottom] = [Math.floor((y * picture.height) / height), Math.max(Math.floor((y * picture.height) / height) + 1, Math.floor(((y + 1) * picture.height) / height))];
    for (let x = 0; x < width; x++) {
      const [left, right] = [Math.floor((x * picture.width) / width), Math.max(Math.floor((x * picture.width) / width) + 1, Math.floor(((x + 1) * picture.width) / width))];
      let sum = 0;
      for (let row = top; row < bottom; row++) {
        for (let at = (row * picture.width + left) * 4, end = (row * picture.width + right) * 4; at < end; at += 4) {
          const [r, g, b] = [picture.data[at], picture.data[at + 1], picture.data[at + 2]];
          sum += channel === "luma" ? 0.299 * r + 0.587 * g + 0.114 * b : Math.min(r, g, b);
        }
      }
      data[y * width + x] = Math.round(sum / ((bottom - top) * (right - left)));
    }
  }
  return { width, height, data };
}

/** Desenfoque de caja con radio `radius`, por filas y luego por columnas. */
export function blur(gray: Gray, radius: number): Gray {
  const { width, height } = gray;
  const pass = (source: Uint8Array, count: number, length: number, step: number, next: number): Uint8Array => {
    const out = new Uint8Array(source.length);
    for (let line = 0; line < count; line++) {
      const start = line * next;
      const value = (index: number): number => source[start + Math.min(length - 1, Math.max(0, index)) * step];
      let sum = 0;
      for (let index = -radius; index <= radius; index++) sum += value(index);
      for (let index = 0; index < length; index++) {
        out[start + index * step] = Math.round(sum / (radius * 2 + 1));
        sum += value(index + radius + 1) - value(index - radius);
      }
    }
    return out;
  };
  const rows = pass(gray.data, height, width, 1, width);
  return { width, height, data: pass(rows, width, height, width, 1) };
}

/** Por debajo de esta claridad es tinta. */
const INK = 165;
/** Borde de la hoja en el que no se mira: restos de la mesa y sombras. */
const EDGE_SHARE = 0.02;

/** Dónde está el dibujo dentro de la hoja, en tantos por uno, sin los márgenes en blanco. `null`: no hay o la llena. */
export function inkBox({ width, height, data }: Gray): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const [rows, columns] = [new Uint32Array(height), new Uint32Array(width)];
  const [left, top] = [Math.ceil(width * EDGE_SHARE), Math.ceil(height * EDGE_SHARE)];
  for (let y = top; y < height - top; y++) {
    for (let x = left; x < width - left; x++) {
      if (data[y * width + x] >= INK) continue;
      rows[y]++;
      columns[x]++;
    }
  }
  // Una mota no cuenta; una raya, sí.
  const span = (counts: Uint32Array, least: number): [number, number] | null => {
    const [first, last] = [counts.findIndex((count) => count >= least), counts.findLastIndex((count) => count >= least)];
    return last > first ? [first / counts.length, (last + 1) / counts.length] : null;
  };
  const [x, y] = [span(columns, height * 0.012), span(rows, width * 0.012)];
  if (!x || !y || (x[1] - x[0]) * (y[1] - y[0]) < 0.05) return null;
  return { minX: x[0], minY: y[0], maxX: x[1], maxY: y[1] };
}

/** Umbral que mejor separa lo claro de lo oscuro (método de Otsu). */
export function otsu(data: Uint8Array): number {
  const histogram = new Float64Array(256);
  for (const value of data) histogram[value]++;
  let total = 0;
  for (let value = 0; value < 256; value++) total += value * histogram[value];
  let [below, belowSum, best, threshold] = [0, 0, -1, 127];
  for (let value = 0; value < 255; value++) {
    below += histogram[value];
    belowSum += value * histogram[value];
    const above = data.length - below;
    if (below === 0 || above === 0) continue;
    const gap = belowSum / below - (total - belowSum) / above;
    const between = below * above * gap * gap;
    if (between > best) [best, threshold] = [between, value];
  }
  return threshold;
}
