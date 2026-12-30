// Encuentra en una foto las líneas rectas (marcos, muebles, esquinas) y con
// ellas cómo está puesta la pared: las verticales dicen lo inclinado que estaba
// el móvil, y las horizontales, lo girada que está cada pared.
//
// Las líneas salen de juntar los puntos vecinos en los que la luz cambia en la
// misma dirección (la idea del detector LSD, de Grompone von Gioi y otros, 2010).

import type { Gray } from "@/lib/planos/calco/imagen";
import { cross, dot, level, rayOf, unit, type Lens, type Vec3 } from "./plano";

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Cambio de luz a partir del que un punto es de un borde. */
const MIN_CHANGE = 4;
/** Lo que se puede desviar un punto de la dirección de su línea. */
const TOLERANCE = (22.5 * Math.PI) / 180;
/** Largo mínimo de una línea, en tantos por uno del lado largo. */
const MIN_LENGTH = 0.035;
/** Parte de la línea que tiene que tener borde, y lo ancha que puede ser, en puntos. */
const MIN_FILLED = 0.55;
const MAX_WIDTH = 7;

const angleGap = (a: number, b: number): number => {
  const gap = Math.abs(a - b) % (2 * Math.PI);
  return gap > Math.PI ? 2 * Math.PI - gap : gap;
};

/** Líneas rectas de una imagen en gris, de la más larga a la más corta. */
export function findLines({ width, height, data }: Gray): Line[] {
  const change = new Float32Array(width * height);
  const heading = new Float32Array(width * height);
  const counts = new Uint32Array(256);
  for (let y = 0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      const at = y * width + x;
      const [a, b, c, d] = [data[at], data[at + 1], data[at + width], data[at + width + 1]];
      const [gx, gy] = [(b + d - a - c) / 2, (c + d - a - b) / 2];
      const size = Math.hypot(gx, gy);
      if (size < MIN_CHANGE) continue;
      change[at] = size;
      heading[at] = Math.atan2(gx, -gy);
      counts[Math.min(255, Math.floor(size))]++;
    }
  // Se empieza por los bordes más marcados.
  const starts = new Uint32Array(257);
  for (let level = 255; level >= 0; level--) starts[level] = starts[level + 1] + counts[level];
  const order = new Uint32Array(starts[0]);
  const next = Uint32Array.from({ length: 256 }, (_, level) => starts[level + 1]);
  for (let at = 0; at < change.length; at++) if (change[at] > 0) order[next[Math.min(255, Math.floor(change[at]))]++] = at;

  const taken = new Uint8Array(width * height);
  const minLength = MIN_LENGTH * Math.max(width, height);
  const region = new Uint32Array(width * height);
  const lines: Line[] = [];
  for (const seed of order) {
    if (taken[seed]) continue;
    let count = 1;
    region[0] = seed;
    taken[seed] = 1;
    let angle = heading[seed];
    let [sumX, sumY] = [Math.cos(angle), Math.sin(angle)];
    for (let head = 0; head < count; head++) {
      const at = region[head];
      const [x, y] = [at % width, Math.floor(at / width)];
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const near = ny * width + nx;
          if (taken[near] || change[near] === 0 || angleGap(heading[near], angle) > TOLERANCE) continue;
          taken[near] = 1;
          region[count++] = near;
          sumX += Math.cos(heading[near]);
          sumY += Math.sin(heading[near]);
          angle = Math.atan2(sumY, sumX);
        }
    }
    if (count < minLength) continue;
    const line = straightLine(region.subarray(0, count), change, width);
    if (line && Math.hypot(line.x2 - line.x1, line.y2 - line.y1) >= minLength) lines.push(line);
  }
  return lines.sort((a, b) => lengthOf(b) - lengthOf(a));
}

export const lengthOf = ({ x1, y1, x2, y2 }: Line): number => Math.hypot(x2 - x1, y2 - y1);

/** La recta que mejor pasa por esos puntos, o `null` si hacen una mancha y no una línea. */
function straightLine(region: Uint32Array, change: Float32Array, width: number): Line | null {
  let [weight, cx, cy] = [0, 0, 0];
  for (const at of region) {
    const w = change[at];
    weight += w;
    cx += w * (at % width);
    cy += w * Math.floor(at / width);
  }
  [cx, cy] = [cx / weight, cy / weight];
  let [xx, yy, xy] = [0, 0, 0];
  for (const at of region) {
    const [w, dx, dy] = [change[at], (at % width) - cx, Math.floor(at / width) - cy];
    xx += w * dx * dx;
    yy += w * dy * dy;
    xy += w * dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  let [low, high, side0, side1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const at of region) {
    const [dx, dy] = [(at % width) - cx, Math.floor(at / width) - cy];
    const [along, aside] = [dx * ux + dy * uy, dy * ux - dx * uy];
    low = Math.min(low, along);
    high = Math.max(high, along);
    side0 = Math.min(side0, aside);
    side1 = Math.max(side1, aside);
  }
  const wide = side1 - side0 + 1;
  if (wide > MAX_WIDTH || region.length < MIN_FILLED * (high - low)) return null;
  // El borde queda entre un punto y el siguiente.
  return { x1: cx + low * ux + 0.5, y1: cy + low * uy + 0.5, x2: cx + high * ux + 0.5, y2: cy + high * uy + 0.5 };
}

export interface RoomLook {
  up: Vec3;
  /** Lo girada que está cada pared que se ve, la que más de frente está primero. En radianes. */
  turns: readonly number[];
}

const RAD = Math.PI / 180;
/** Lo que se puede torcer una línea y contar como vertical, y como de la misma pared. */
const FIT = { up: 1.2 * RAD, turn: 2.2 * RAD };
/** Cómo se suele coger el móvil: se inclina hacia arriba o hacia abajo, y casi nada de lado. */
const USUAL = { pitch: 24 * RAD, roll: 4 * RAD };
const MAX_PITCH = 50 * RAD;
const MAX_ROLL = 14 * RAD;

interface Sight {
  /** Perpendicular al plano en el que se ve la línea desde la cámara. */
  normal: Vec3;
  weight: number;
}

const pitchOf = (up: Vec3): number => Math.asin(Math.max(-1, Math.min(1, up[2])));
const rollOf = (up: Vec3): number => Math.atan2(up[0], up[1]);

/** Lo bien que casa «arriba» con las líneas verticales y con cómo se coge un móvil. */
function upScore(up: Vec3, sights: readonly Sight[], total: number): number {
  let sum = 0;
  for (const { normal, weight } of sights) {
    const off = Math.asin(Math.min(1, Math.abs(dot(normal, up)))) / FIT.up;
    if (off < 1) sum += weight * (1 - off * off);
  }
  return sum - total * 0.12 * ((pitchOf(up) / USUAL.pitch) ** 2 * 0.25 + (rollOf(up) / USUAL.roll) ** 2);
}

/** Dirección más perpendicular a todas: la de menor valor propio de una matriz de 3 × 3, por iteración inversa. */
function mostPerpendicular(sights: readonly Sight[], start: Vec3, anchor: number): Vec3 {
  const m = [0, 0, 0, 0, 0, 0];
  let total = 0;
  for (const { normal: [a, b, c], weight } of sights) {
    m[0] += weight * a * a;
    m[1] += weight * a * b;
    m[2] += weight * a * c;
    m[3] += weight * b * b;
    m[4] += weight * b * c;
    m[5] += weight * c * c;
    total += weight;
  }
  // Un poco de lo habitual, por si todas las líneas dicen lo mismo.
  const pull = total * anchor;
  m[0] += pull / Math.sin(USUAL.roll) ** 2;
  m[5] += pull / Math.sin(USUAL.pitch) ** 2;
  const shift = (m[0] + m[3] + m[5]) * 1e-6;
  const [a, b, c, d, e, f] = [m[0] + shift, m[1], m[2], m[3] + shift, m[4], m[5] + shift];
  const inverse = [d * f - e * e, c * e - b * f, b * e - c * d, a * f - c * c, b * c - a * e, a * d - b * b];
  let v = start;
  for (let step = 0; step < 24; step++) v = unit([inverse[0] * v[0] + inverse[1] * v[1] + inverse[2] * v[2], inverse[1] * v[0] + inverse[3] * v[1] + inverse[4] * v[2], inverse[2] * v[0] + inverse[4] * v[1] + inverse[5] * v[2]]);
  return v[1] < 0 ? [-v[0], -v[1], -v[2]] : v;
}

/** Cómo está puesta la cámara y cuánto están giradas las paredes que se ven. */
export function readRoom(lines: readonly Line[], lens: Lens): RoomLook {
  const sights = lines.map((line) => {
    const [a, b] = [rayOf(lens, { x: line.x1, y: line.y1 }), rayOf(lens, { x: line.x2, y: line.y2 })];
    return { line, normal: unit(cross(a, b)), weight: lengthOf(line) / Math.max(lens.width, lens.height) };
  });

  // «Arriba»: por dónde se juntarían las líneas verticales.
  const upright = sights.filter(({ line }) => Math.abs(line.x2 - line.x1) < Math.abs(line.y2 - line.y1) * Math.tan(38 * RAD));
  const total = upright.reduce((sum, { weight }) => sum + weight, 0);
  let up: Vec3 = [0, 1, 0];
  let best = upScore(up, upright, total);
  const strong = upright.slice(0, 48);
  for (let i = 0; i < strong.length; i++)
    for (let j = i + 1; j < strong.length; j++) {
      const raw = cross(strong[i].normal, strong[j].normal);
      if (Math.hypot(...raw) < 0.02) continue;
      const guess = unit(raw[1] < 0 ? [-raw[0], -raw[1], -raw[2]] : raw);
      if (Math.abs(pitchOf(guess)) > MAX_PITCH || Math.abs(rollOf(guess)) > MAX_ROLL) continue;
      const score = upScore(guess, upright, total);
      if (score > best) [best, up] = [score, guess];
    }
  const isUpright = ({ normal }: Sight, limit = FIT.up) => Math.abs(dot(normal, up)) < Math.sin(limit);
  const vertical = upright.filter((sight) => isUpright(sight));
  if (vertical.length > 0) up = mostPerpendicular(vertical, up, 1e-5);

  // Cada línea que no es vertical, si es horizontal, dice cuánto está girada su pared.
  const { across, away } = level(up);
  const votes: { turn: number; weight: number }[] = [];
  for (const sight of sights) {
    if (isUpright(sight, 3 * RAD)) continue;
    const along = cross(up, sight.normal);
    // Las que pasan a la altura de los ojos se ven igual en cualquier pared.
    const clear = Math.hypot(...along);
    if (clear < 0.04) continue;
    let turn = Math.atan2(dot(along, away), dot(along, across));
    if (turn > Math.PI / 2) turn -= Math.PI;
    if (turn <= -Math.PI / 2) turn += Math.PI;
    votes.push({ turn, weight: sight.weight * Math.min(1, clear / 0.25) });
  }
  // Las paredes de una casa van a escuadra: una apoya a la otra.
  const quarter = Math.PI / 2;
  const support = (turn: number): number => {
    let sum = 0;
    for (const vote of votes) {
      let gap = (vote.turn - turn) % quarter;
      if (gap > quarter / 2) gap -= quarter;
      if (gap < -quarter / 2) gap += quarter;
      const off = gap / FIT.turn;
      if (Math.abs(off) < 1) sum += vote.weight * (1 - off * off);
    }
    return sum;
  };
  let [turn, most] = [0, support(0) * 1.15 + 0.02];
  for (const vote of votes) {
    let guess = vote.turn;
    if (guess > quarter / 2) guess -= quarter;
    if (guess < -quarter / 2) guess += quarter;
    const sum = support(guess);
    if (sum > most) [most, turn] = [sum, guess];
  }
  let [sum, share] = [0, 0];
  for (const vote of votes) {
    let gap = (vote.turn - turn) % quarter;
    if (gap > quarter / 2) gap -= quarter;
    if (gap < -quarter / 2) gap += quarter;
    if (Math.abs(gap) > FIT.turn) continue;
    sum += vote.weight * gap;
    share += vote.weight;
  }
  if (share > 0) turn += sum / share;
  const other = turn > 0 ? turn - quarter : turn + quarter;
  return { up, turns: Math.abs(turn) > 15 * RAD ? [turn, other] : [turn] };
}
