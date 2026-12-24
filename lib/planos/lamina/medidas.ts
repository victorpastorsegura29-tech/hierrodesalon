// Medidas sacadas de un boceto, para el croquis de una memoria: el ancho y el
// fondo de cada estancia rectangular, de pared a pared, y lo que ocupa la
// planta por fuera. De lo que no está claro no se dice nada.

import { spotsOf, type PlanSketch, type SketchRoom, type Spot } from "./boceto";
import type { Dimension } from "./cotas";

/** Lo que puede torcerse una esquina para seguir siendo recta (seno del ángulo que le falta). */
const SQUARE = 0.02;
/** Alturas de la estancia a las que se mide en un plano que ya venía dibujado: alguna dará en una puerta. */
const PROBES = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88] as const;
/** Diferencia con lo que ocupa la estancia en la cuadrícula del análisis: más que eso es otra pared. */
const SLACK_MM = 160;
/** Dos medidas de la misma pared. */
const SAME_MM = 12;

/** Quita los puntos que caen en la recta de sus vecinos. */
function corners(outline: ReadonlyArray<Spot>): Spot[] {
  return outline.filter((p, index) => {
    const [a, b] = [outline[(index + outline.length - 1) % outline.length], outline[(index + 1) % outline.length]];
    const [ux, uy, vx, vy] = [p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y];
    return Math.abs(ux * vy - uy * vx) > SQUARE * Math.hypot(ux, uy) * Math.hypot(vx, vy);
  });
}

function ownSize(outline: ReadonlyArray<Spot>): readonly [number, number] | null {
  const points = corners(outline);
  if (points.length !== 4) return null;
  const sides = points.map((p, index) => {
    const next = points[(index + 1) % 4];
    return { x: next.x - p.x, y: next.y - p.y, size: Math.hypot(next.x - p.x, next.y - p.y) };
  });
  if (sides.some((side, index) => Math.abs(side.x * sides[(index + 1) % 4].x + side.y * sides[(index + 1) % 4].y) > SQUARE * side.size * sides[(index + 1) % 4].size)) return null;
  const [a, b] = sides;
  return Math.abs(a.x) >= Math.abs(a.y) ? [a.size, b.size] : [b.size, a.size];
}

/** De pared a pared pasando por un punto, a lo ancho (`x`) o a lo alto (`y`). */
function across(walls: ReadonlyArray<[Spot, Spot]>, from: Spot, axis: "x" | "y"): number | null {
  const other = axis === "x" ? "y" : "x";
  let [before, after] = [-Infinity, Infinity];
  for (const [a, b] of walls) {
    if (a[other] > from[other] === b[other] > from[other]) continue;
    const at = a[axis] + ((from[other] - a[other]) / (b[other] - a[other])) * (b[axis] - a[axis]);
    if (at < from[axis]) before = Math.max(before, at);
    else after = Math.min(after, at);
  }
  return Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
}

/** La medida que se repite, si está cerca de la esperada. */
function agreed(found: ReadonlyArray<number | null>, wanted: number): number | null {
  const near = found.filter((value): value is number => value !== null && Math.abs(value - wanted) <= SLACK_MM);
  let best: { value: number; votes: number } | null = null;
  for (const value of near) {
    const votes = near.filter((other) => Math.abs(other - value) <= SAME_MM).length;
    if (!best || votes > best.votes) best = { value, votes };
  }
  return best && best.votes >= Math.ceil(PROBES.length / 2) ? best.value : null;
}

/** Ancho y fondo de una estancia rectangular, en milímetros, o `null` si no lo es o no está claro. */
export function roomSize(sketch: PlanSketch, room: SketchRoom): readonly [number, number] | null {
  const outline = spotsOf(room.outline);
  if (outline.length < 4) return null;
  if (sketch.solid) return ownSize(outline);
  // Plano ya dibujado: el contorno sale de una cuadrícula, así que se mide entre las líneas de sus muros.
  const [minX, maxX] = [Math.min(...outline.map((p) => p.x)), Math.max(...outline.map((p) => p.x))];
  const [minY, maxY] = [Math.min(...outline.map((p) => p.y)), Math.max(...outline.map((p) => p.y))];
  const [w, h] = [maxX - minX, maxY - minY];
  const area = Math.abs(outline.reduce((sum, a, index) => sum + a.x * outline[(index + 1) % outline.length].y - outline[(index + 1) % outline.length].x * a.y, 0)) / 2;
  if (w <= 0 || h <= 0 || area < w * h * 0.95) return null;
  const walls = sketch.walls.flatMap((wall) => {
    const spots = spotsOf(wall);
    return spots.slice(1).map((p, index): [Spot, Spot] => [spots[index], p]);
  });
  const width = agreed(PROBES.map((share) => across(walls, { x: minX + w / 2, y: minY + h * share }, "x")), w);
  const depth = agreed(PROBES.map((share) => across(walls, { x: minX + w * share, y: minY + h / 2 }, "y")), h);
  return width !== null && depth !== null ? [width, depth] : null;
}

/** Lo que ocupa la planta por fuera, a lo ancho y a lo alto: solo si los muros son macizos y se sabe dónde acaban. */
export function overallDimensions(sketch: PlanSketch): Dimension[] {
  const spots = sketch.solid?.outline.flatMap(spotsOf) ?? [];
  if (spots.length === 0) return [];
  const [xs, ys] = [spots.map((p) => p.x), spots.map((p) => p.y)];
  const corner = { x: Math.min(...xs), y: Math.min(...ys) };
  return [
    { a: corner, b: { x: Math.max(...xs), y: corner.y }, away: { x: 0, y: -1 } },
    { a: { x: corner.x, y: Math.max(...ys) }, b: corner, away: { x: -1, y: 0 } },
  ];
}
