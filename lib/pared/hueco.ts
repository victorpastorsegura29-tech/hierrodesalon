// Dónde poner la pieza al empezar: en el trozo de pared más despejado, no
// encima de la tele ni de un mueble.

import type { Gray } from "@/lib/planos/calco/imagen";
import { rectOnWall, type Lens, type Spot, type WallPose, type WallRect } from "./plano";

/** Sitios que se prueban a lo ancho y a lo alto, y margen que se deja con los bordes de la foto, en tantos por uno. */
const TRIES = { across: 23, down: 31 };
const EDGE = 0.04;
/** Pared libre que se busca alrededor de la pieza, en tantos por uno de su tamaño. */
const AIR = 0.3;
/** Cambio de luz a partir del que un punto está ocupado del todo, y cuánto pesa alejarse del sitio de costumbre. */
const BUSY = 14;
const FAR = 1.1;
/** Lo que pesa ponerla encima de otra, y en lo oscuro: una pared suele ser más clara que el suelo y que los muebles. */
const OVER = 3;
const DARK = 0.8;

const spanOf = (corners: readonly Spot[], share: number): readonly [left: number, right: number, top: number, bottom: number] => {
  const [xs, ys] = [corners.map(({ x }) => x * share), corners.map(({ y }) => y * share)];
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
};

/**
 * El sitio más despejado, en píxeles de la foto. `gray`: la foto en pequeño.
 * `usual`: por dónde suele ir la pieza, en tantos por uno de la foto. `taken`:
 * las esquinas de las que ya están puestas.
 */
export function freeSpot(gray: Gray, lens: Lens, pose: WallPose, box: WallRect, usual: Spot, taken: readonly (readonly Spot[])[] = []): Spot {
  const { width, height, data } = gray;
  const busy = sumTable(width, height, (at, x, y) => (x + 1 < width && y + 1 < height ? Math.min(1, (Math.abs(data[at + 1] - data[at]) + Math.abs(data[at + width] - data[at])) / BUSY) : 0));
  const light = sumTable(width, height, (at) => data[at]);
  const bright = Math.max(1, brightOf(data));
  const share = width / lens.width;
  const [padX, padY] = [(box.right - box.left) * AIR, (box.top - box.bottom) * AIR];
  const roomy = { left: box.left - padX, right: box.right + padX, bottom: box.bottom - padY, top: box.top + padY };
  const others = taken.map((corners) => spanOf(corners, share));
  let best = { x: usual.x * lens.width, y: usual.y * lens.height };
  let least = Infinity;
  for (let row = 0; row < TRIES.down; row++)
    for (let column = 0; column < TRIES.across; column++) {
      const [u, v] = [(column + 0.5) / TRIES.across, (row + 0.5) / TRIES.down];
      const spot = { x: u * lens.width, y: v * lens.height };
      const corners = rectOnWall(lens, pose, spot, roomy);
      if (!corners) continue;
      const [x0, x1, y0, y1] = spanOf(corners, share);
      // Que quepa en la foto, salvo que sea más grande que ella.
      const outside = Math.max(0, EDGE * width - x0, x1 - width * (1 - EDGE)) / width + Math.max(0, EDGE * height - y0, y1 - height * (1 - EDGE)) / height;
      const [left, right] = [Math.max(0, Math.floor(x0)), Math.min(width, Math.ceil(x1))];
      const [top, bottom] = [Math.max(0, Math.floor(y0)), Math.min(height, Math.ceil(y1))];
      if (right <= left || bottom <= top) continue;
      const over = others.reduce((sum, [a, b, c, d]) => sum + (Math.max(0, Math.min(b, x1) - Math.max(a, x0)) * Math.max(0, Math.min(d, y1) - Math.max(c, y0))) / ((x1 - x0) * (y1 - y0)), 0);
      const cost =
        busy(left, top, right, bottom) +
        DARK * Math.max(0, 1 - light(left, top, right, bottom) / bright) +
        outside * 4 +
        over * OVER +
        FAR * ((u - usual.x) ** 2 + (v - usual.y) ** 2);
      if (cost < least) [least, best] = [cost, spot];
    }
  return best;
}

/** Lo claro que es lo claro de la foto: solo lo supera el 15 % de los puntos. */
function brightOf(data: Gray["data"]): number {
  const counts = new Uint32Array(256);
  for (const value of data) counts[value]++;
  let [value, above] = [255, 0];
  while (value > 0 && above + counts[value] < data.length * 0.15) above += counts[value--];
  return value;
}

/** Media de `value` en cualquier rectángulo de la foto, con cuatro cuentas: guarda la suma de todo lo que queda arriba y a la izquierda de cada punto. */
function sumTable(width: number, height: number, value: (at: number, x: number, y: number) => number): (left: number, top: number, right: number, bottom: number) => number {
  const row = width + 1;
  const sums = new Float64Array(row * (height + 1));
  for (let y = 0; y < height; y++) {
    let line = 0;
    for (let x = 0; x < width; x++) {
      line += value(y * width + x, x, y);
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + line;
    }
  }
  return (left, top, right, bottom) => (sums[bottom * row + right] - sums[top * row + right] - sums[bottom * row + left] + sums[top * row + left]) / ((right - left) * (bottom - top));
}
