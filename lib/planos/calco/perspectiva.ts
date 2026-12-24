// Enderezar la foto de un plano: de las cuatro esquinas que se ven en la foto a
// una hoja recta, vista de frente.

import type { Vec } from "../dibujo/geometria";
import { newPicture, type Picture, type Quad } from "./imagen";

/** Coeficientes para ir de la hoja recta (0 a 1 en cada sentido) a la foto. */
export type Projection = readonly [number, number, number, number, number, number, number, number];

/** Proyección que lleva el cuadrado de lado 1 a las cuatro esquinas (P. Heckbert, 1989). `null`: no se puede. */
export function projectionOf([p0, p1, p2, p3]: Quad): Projection | null {
  const [dx1, dx2, sx] = [p1.x - p2.x, p3.x - p2.x, p0.x - p1.x + p2.x - p3.x];
  const [dy1, dy2, sy] = [p1.y - p2.y, p3.y - p2.y, p0.y - p1.y + p2.y - p3.y];
  const determinant = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(determinant) < 1e-9) return null;
  const g = (sx * dy2 - dx2 * sy) / determinant;
  const h = (dx1 * sy - sx * dy1) / determinant;
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h];
}

export function project([a, b, c, d, e, f, g, h]: Projection, u: number, v: number): Vec {
  const w = g * u + h * v + 1;
  return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
}

const distance = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** `true` si las esquinas forman un cuadrilátero sin cruces ni entrantes, en el orden bueno y con cuerpo. */
export function isUsableQuad(quad: Quad, width: number, height: number): boolean {
  let area = 0;
  for (let index = 0; index < 4; index++) {
    const [a, b, c] = [quad[index], quad[(index + 1) % 4], quad[(index + 2) % 4]];
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    // El seno del ángulo: por debajo de unos 17° la esquina no es una esquina.
    if (turn <= 0.3 * distance(a, b) * distance(b, c)) return false;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2 > width * height * 0.02;
}

/** Distancia focal de la cámara principal de un móvil (26 mm equivalentes), en tantos por uno del lado largo de la foto. */
const PHONE_FOCAL = 0.75;
/** Focales que se creen: de un gran angular a un zoom de 3 aumentos. */
const FOCAL_RANGE = [0.35, 2.3] as const;
/** Fuga que tiene que haber en los dos sentidos para que la focal salga de las propias esquinas. */
const MIN_VANISHING = 0.16;
/** Proporción de las hojas A4, A3, A2...: con las esquinas en el papel, sale casi clavada. */
const SHEET_RATIO = Math.SQRT2;
const SHEET_MARGIN = 0.035;

/**
 * Cuántas veces es más ancha que alta la hoja que se ve en la foto. Una hoja
 * inclinada se ve encogida: para deshacerlo hay que saber desde dónde se hizo la
 * foto (Zhang y He, «Whiteboard scanning and image enhancement», 2007).
 * `focal`: la que apunta la cámara en la foto, si la apunta.
 */
export function ratioOf(quad: Quad, width: number, height: number, focal: number | null = null): number {
  const long = Math.max(width, height);
  const ray = (p: Vec): [number, number, number] => [(p.x - width / 2) / long, (p.y - height / 2) / long, 1];
  const [m1, m2, m4, m3] = [ray(quad[0]), ray(quad[1]), ray(quad[2]), ray(quad[3])];
  const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const diagonal = cross(m1, m4);
  const k2 = dot(diagonal, m3) / dot(cross(m2, m4), m3);
  const k3 = dot(diagonal, m2) / dot(cross(m3, m4), m2);
  // Los dos lados de la hoja en el espacio: lo que avanzan en la foto y lo que se alejan.
  const across = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1];
  const down = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];
  const credible = (value: number | null): value is number => value !== null && value >= FOCAL_RANGE[0] && value <= FOCAL_RANGE[1];
  const measured = Math.min(Math.abs(across[2]), Math.abs(down[2])) >= MIN_VANISHING ? Math.sqrt(-(across[0] * down[0] + across[1] * down[1]) / (across[2] * down[2])) : null;
  const used = credible(focal) ? focal : credible(measured) ? measured : PHONE_FOCAL;
  const size = (v: number[]): number => Math.sqrt((v[0] * v[0] + v[1] * v[1]) / (used * used) + v[2] * v[2]);
  const ratio = size(across) / size(down);
  if (!Number.isFinite(ratio) || ratio <= 0) return distance(quad[0], quad[1]) / distance(quad[0], quad[3]);
  for (const sheet of [SHEET_RATIO, 1 / SHEET_RATIO]) if (Math.abs(ratio / sheet - 1) <= SHEET_MARGIN) return sheet;
  return ratio;
}

/** Tamaño de la hoja recta: el de la foto en el lado que mejor se ve, sin pasar de `side`. */
export function straightSize(quad: Quad, width: number, height: number, side: number, focal: number | null = null): { width: number; height: number } {
  const ratio = ratioOf(quad, width, height, focal);
  const across = Math.max(distance(quad[0], quad[1]), distance(quad[3], quad[2]));
  const down = Math.max(distance(quad[0], quad[3]), distance(quad[1], quad[2]));
  const wide = Math.max(across, down * ratio);
  const scale = Math.min(1, side / Math.max(wide, wide / ratio));
  return { width: Math.max(1, Math.round(wide * scale)), height: Math.max(1, Math.round((wide / ratio) * scale)) };
}

/** La hoja recta. Cada punto sale de promediar los cuatro de la foto entre los que cae. */
export function straighten(photo: Picture, quad: Quad, size: { width: number; height: number }): Picture | null {
  const projection = projectionOf(quad);
  if (!projection) return null;
  const [a, b, c, d, e, f, g, h] = projection;
  const out = newPicture(size.width, size.height);
  const { data: source, width, height } = photo;
  const [lastX, lastY] = [width - 1, height - 1];
  let at = 0;
  for (let row = 0; row < size.height; row++) {
    const v = (row + 0.5) / size.height;
    for (let column = 0; column < size.width; column++, at += 4) {
      const u = (column + 0.5) / size.width;
      const w = g * u + h * v + 1;
      const x = Math.min(lastX, Math.max(0, (a * u + b * v + c) / w - 0.5));
      const y = Math.min(lastY, Math.max(0, (d * u + e * v + f) / w - 0.5));
      const [x0, y0] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - x0, y - y0];
      const top = (y0 * width + x0) * 4;
      const right = x0 < lastX ? 4 : 0;
      const bottom = y0 < lastY ? top + width * 4 : top;
      for (let channel = 0; channel < 3; channel++) {
        const upper = source[top + channel] * (1 - fx) + source[top + right + channel] * fx;
        const lower = source[bottom + channel] * (1 - fx) + source[bottom + right + channel] * fx;
        out.data[at + channel] = upper * (1 - fy) + lower * fy;
      }
      out.data[at + 3] = 255;
    }
  }
  return out;
}

/** Un cuarto de vuelta en el sentido de las agujas del reloj. */
export function quarterTurn(picture: Picture): Picture {
  const { width, height } = picture;
  const out = newPicture(height, width);
  const [from, to] = [new Uint32Array(picture.data.buffer, picture.data.byteOffset, width * height), new Uint32Array(out.data.buffer)];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[x * height + (height - 1 - y)] = from[y * width + x];
  return out;
}
