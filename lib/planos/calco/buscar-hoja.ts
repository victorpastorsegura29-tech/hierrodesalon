// Busca la hoja de papel en la foto, para proponer sus cuatro esquinas: es la
// mancha clara más grande, y tiene que tener forma de hoja. Si no está clara, no
// se inventa nada y las esquinas se ponen a mano.

import type { Vec } from "../dibujo/geometria";
import { blur, otsu, shrinkToGray, type Gray, type Picture, type Quad } from "./imagen";
import { isUsableQuad } from "./perspectiva";

/** Lado de la imagen reducida en la que se busca: de sobra para una hoja, y va rápido en un móvil. */
const SEARCH_SIDE = 260;
/** Parte de la foto que tiene que ocupar la hoja. */
const MIN_SHARE = 0.18;
/** Diferencia de claridad entre el papel y lo que hay justo fuera. */
const MIN_CONTRAST = 10;
/** Parte de cada lado en la que se tiene que notar esa diferencia. */
const MIN_SUPPORT = 0.6;
/** Umbrales que se prueban alrededor del que sale solo: con una mesa clara o una sombra, el primero no acierta. */
const THRESHOLDS = [0, 12, 24, 36, 48, 62, -12, -24] as const;
/** Con los cuatro lados así de marcados no se busca más. */
const CLEAR = 0.97;

/** Lo que puede quedar una esquina fuera de la foto, en tantos por uno de su lado. */
export const OUTSIDE_SHARE = 0.08;

export const wholePicture = (width: number, height: number): Quad => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
];

/** La mancha clara más grande: los extremos de cada fila y de cada columna, por fuera del punto, que hasta ahí llega la hoja. */
function widestBlob(gray: Gray, threshold: number): { border: Vec[]; count: number } {
  const { width, height, data } = gray;
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let best: number[] = [];
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start] <= threshold) continue;
    const members: number[] = [];
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const at = stack[--top];
      members.push(at);
      const x = at % width;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next < 0 || next >= data.length || seen[next] || data[next] <= threshold) continue;
        seen[next] = 1;
        stack[top++] = next;
      }
    }
    if (members.length > best.length) best = members;
  }
  const [rows, columns] = [new Map<number, [number, number]>(), new Map<number, [number, number]>()];
  const widen = (map: Map<number, [number, number]>, key: number, value: number): void => {
    const ends = map.get(key);
    if (!ends) map.set(key, [value, value]);
    else if (value < ends[0]) ends[0] = value;
    else if (value > ends[1]) ends[1] = value;
  };
  for (const at of best) {
    widen(rows, Math.floor(at / width), at % width);
    widen(columns, at % width, Math.floor(at / width));
  }
  const border = [
    ...[...rows].flatMap(([y, [from, to]]) => [{ x: from, y: y + 0.5 }, { x: to + 1, y: y + 0.5 }]),
    ...[...columns].flatMap(([x, [from, to]]) => [{ x: x + 0.5, y: from }, { x: x + 0.5, y: to + 1 }]),
  ];
  return { border, count: best.length };
}

const turn = (a: Vec, b: Vec, c: Vec): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Envolvente convexa (cadena monótona), en el sentido de las agujas del reloj con la Y hacia abajo. */
export function convexHull(points: ReadonlyArray<Vec>): Vec[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const half = (list: Vec[]): Vec[] => {
    const chain: Vec[] = [];
    for (const point of list) {
      while (chain.length >= 2 && turn(chain[chain.length - 2], chain[chain.length - 1], point) <= 0) chain.pop();
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const areaOf = (loop: ReadonlyArray<Vec>): number => loop.reduce((sum, a, index) => sum + a.x * loop[(index + 1) % loop.length].y - loop[(index + 1) % loop.length].x * a.y, 0) / 2;

/** Los cuatro puntos de la envolvente que abarcan más. */
function widestQuad(hull: ReadonlyArray<Vec>): Vec[] | null {
  const count = hull.length;
  if (count < 4) return null;
  let best = 0;
  let quad: Vec[] | null = null;
  for (let i = 0; i < count; i++) {
    for (let j = i + 2; j < count; j++) {
      // Con una diagonal fija, el punto más lejano a cada lado.
      let [left, right, leftAt, rightAt] = [0, 0, -1, -1];
      for (let k = i + 1; k < j; k++) {
        const area = Math.abs(turn(hull[i], hull[j], hull[k]));
        if (area > left) [left, leftAt] = [area, k];
      }
      for (let k = j + 1; k < count + i; k++) {
        const area = Math.abs(turn(hull[i], hull[j], hull[k % count]));
        if (area > right) [right, rightAt] = [area, k % count];
      }
      if (leftAt >= 0 && rightAt >= 0 && left + right > best) [best, quad] = [left + right, [hull[i], hull[leftAt], hull[j], hull[rightAt]]];
    }
  }
  return quad;
}

interface Straight {
  p: Vec;
  u: Vec;
}

/** Recta que mejor pasa por unos puntos, sin contar los que se salen. */
function lineThrough(points: ReadonlyArray<Vec>): Straight | null {
  let list = [...points];
  let line: Straight | null = null;
  for (let round = 0; round < 3; round++) {
    if (list.length < 4) return line;
    const p = { x: list.reduce((sum, point) => sum + point.x, 0) / list.length, y: list.reduce((sum, point) => sum + point.y, 0) / list.length };
    let [xx, xy, yy] = [0, 0, 0];
    for (const point of list) {
      const [dx, dy] = [point.x - p.x, point.y - p.y];
      xx += dx * dx;
      xy += dx * dy;
      yy += dy * dy;
    }
    const angle = Math.atan2(2 * xy, xx - yy) / 2;
    const found: Straight = { p, u: { x: Math.cos(angle), y: Math.sin(angle) } };
    line = found;
    const gap = (point: Vec): number => Math.abs((point.x - p.x) * found.u.y - (point.y - p.y) * found.u.x);
    const spread = Math.sqrt(list.reduce((sum, point) => sum + gap(point) ** 2, 0) / list.length);
    list = list.filter((point) => gap(point) <= Math.max(0.6, spread * 1.6));
  }
  return line;
}

function meet(a: Straight, b: Straight): Vec | null {
  const determinant = a.u.x * b.u.y - a.u.y * b.u.x;
  if (Math.abs(determinant) < 0.2) return null;
  const along = ((b.p.x - a.p.x) * b.u.y - (b.p.y - a.p.y) * b.u.x) / determinant;
  return { x: a.p.x + a.u.x * along, y: a.p.y + a.u.y * along };
}

/** Empieza por la esquina de arriba a la izquierda y sigue en el sentido de las agujas del reloj. */
export function ordered(corners: ReadonlyArray<Vec>): Quad {
  const centre = { x: corners.reduce((sum, p) => sum + p.x, 0) / 4, y: corners.reduce((sum, p) => sum + p.y, 0) / 4 };
  const around = [...corners].sort((a, b) => Math.atan2(a.y - centre.y, a.x - centre.x) - Math.atan2(b.y - centre.y, b.x - centre.x));
  let first = 0;
  for (let index = 1; index < 4; index++) if (around[index].x + around[index].y < around[first].x + around[first].y) first = index;
  return [around[first], around[(first + 1) % 4], around[(first + 2) % 4], around[(first + 3) % 4]];
}

/** Las esquinas de la hoja, en puntos de la foto, o `null` si no se ve con claridad. */
export function findSheet(photo: Picture): Quad | null {
  const gray = blur(shrinkToGray(photo, SEARCH_SIDE, "min"), 1);
  const usual = otsu(gray.data);
  let best: { quad: Quad; support: number } | null = null;
  for (const by of THRESHOLDS) {
    const threshold = usual + by;
    if (threshold < 20 || threshold > 250) continue;
    const quad = sheetAbove(gray, threshold);
    if (!quad) continue;
    // Un escaneo o una captura: todo es hoja.
    if (fillsPicture(quad, gray.width, gray.height)) return wholePicture(photo.width, photo.height);
    const support = Math.min(...quad.map((corner, index) => supportOf(gray, corner, quad[(index + 1) % 4])));
    if (!best || support > best.support + 0.02) best = { quad, support };
    if (support >= CLEAR) break;
  }
  if (!best || best.support < MIN_SUPPORT) return null;
  // Una esquina que se ha quedado justo fuera de la foto se deja donde caería: si se metiera dentro, la hoja saldría torcida.
  const quad = best.quad.map((corner) => ({ x: (corner.x * photo.width) / gray.width, y: (corner.y * photo.height) / gray.height })) as unknown as Quad;
  return isUsableQuad(quad, photo.width, photo.height) ? quad : null;
}

const fillsPicture = (quad: Quad, width: number, height: number): boolean => wholePicture(width, height).every((corner, index) => Math.abs(quad[index].x - corner.x) <= width * 0.02 && Math.abs(quad[index].y - corner.y) <= height * 0.02);

/** La hoja que sale de quedarse con lo más claro que `threshold`, si tiene forma de hoja. */
function sheetAbove(gray: Gray, threshold: number): Quad | null {
  const { width, height } = gray;
  const { border, count } = widestBlob(gray, threshold);
  if (count < width * height * MIN_SHARE * 0.4) return null;
  const hull = convexHull(border);
  const rough = widestQuad(hull);
  if (!rough) return null;
  const [hullArea, roughArea] = [Math.abs(areaOf(hull)), Math.abs(areaOf(rough))];
  if (roughArea < width * height * MIN_SHARE || hullArea / roughArea > 1.12) return null;

  // Cada lado, con la recta que pasa por sus puntos; las esquinas, donde se cruzan.
  const start = ordered(rough);
  const sides = start.map((a, index) => {
    const b = start[(index + 1) % 4];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const near = border.filter((point) => {
      const along = (point.x - a.x) * u.x + (point.y - a.y) * u.y;
      const off = Math.abs((point.x - a.x) * u.y - (point.y - a.y) * u.x);
      return along > length * 0.08 && along < length * 0.92 && off <= Math.max(2.5, length * 0.025);
    });
    return lineThrough(near) ?? { p: a, u };
  });
  const corners = sides.map((side, index) => meet(sides[(index + 3) % 4], side));
  // Una esquina muy fuera de la foto es que ese lado no era un lado.
  const near = (value: number, max: number): boolean => value >= -max * OUTSIDE_SHARE && value <= max * (1 + OUTSIDE_SHARE);
  if (!corners.every((corner) => corner !== null && near(corner.x, width) && near(corner.y, height))) return null;
  return ordered(corners as Vec[]);
}

/** En qué parte de un lado se nota que ahí acaba el papel. Si la hoja se sale de la foto, ahí no se nota. */
function supportOf(gray: Gray, a: Vec, b: Vec): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  const inside = (value: number, max: number): number => Math.min(max - 1, Math.max(0, Math.floor(value)));
  const read = (x: number, y: number): number => gray.data[inside(y, gray.height) * gray.width + inside(x, gray.width)];
  let [good, count] = [0, 0];
  for (let step = 0.06; step <= 0.94; step += 0.02) {
    const [x, y] = [a.x + (b.x - a.x) * step, a.y + (b.y - a.y) * step];
    count++;
    if (read(x + n.x * 3, y + n.y * 3) - read(x - n.x * 3, y - n.y * 3) >= MIN_CONTRAST) good++;
  }
  return good / count;
}
