// Cálculo de referencia para los tests: la distancia más corta entre dos
// puntos yendo en horizontal y vertical sin salir de la planta, calculada
// sobre la planta EXACTA que conoce el generador (no sobre la cuadrícula que
// usa el programa). Sirve para comprobar el trazado con un método distinto.

import type { Point2 } from "@/lib/planos/dxf";
import type { PlanTruth } from "@/lib/planos/generador";

type Footprint = PlanTruth["footprint"];

/** Índice del tramo [values[i], values[i+1]] que contiene a `value`, con los vecinos si cae en una línea. */
function spans(values: number[], value: number): number[] {
  const found: number[] = [];
  for (let i = 0; i + 1 < values.length; i++) {
    if (value >= values[i] - 1e-9 && value <= values[i + 1] + 1e-9) found.push(i);
  }
  return found;
}

/** `true` si el punto está en la planta, contando su borde. */
export function insideFootprint(footprint: Footprint, point: Point2): boolean {
  for (const row of spans(footprint.ys, point.y)) {
    for (const column of spans(footprint.xs, point.x)) {
      if (footprint.solid[row][column]) return true;
    }
  }
  return false;
}

/** `true` si el punto está en la planta o a menos de `tolerance` metros de ella. */
export function nearFootprint(footprint: Footprint, point: Point2, tolerance: number): boolean {
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    if (insideFootprint(footprint, { x: point.x + dx * tolerance, y: point.y + dy * tolerance })) return true;
  }
  return false;
}

function unique(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of sorted) if (result.length === 0 || value - result[result.length - 1] > 1e-9) result.push(value);
  return result;
}

/**
 * Distancia más corta (en horizontal y vertical, sin salir de la planta)
 * desde `from` hasta cada uno de los `targets`. Infinity si no se puede llegar.
 */
export function referenceDistances(footprint: Footprint, from: Point2, targets: Point2[]): number[] {
  // Basta con las líneas que pasan por las esquinas de la planta y por los puntos.
  const xs = unique([...footprint.xs, from.x, ...targets.map((target) => target.x)]);
  const ys = unique([...footprint.ys, from.y, ...targets.map((target) => target.y)]);
  const columns = xs.length;
  const node = (ix: number, iy: number) => iy * columns + ix;
  const indexOf = (values: number[], value: number) => values.findIndex((candidate) => Math.abs(candidate - value) <= 1e-9);

  const distance = new Array<number>(columns * ys.length).fill(Infinity);
  const done = new Array<boolean>(columns * ys.length).fill(false);
  const start = node(indexOf(xs, from.x), indexOf(ys, from.y));
  distance[start] = 0;
  // Dijkstra sencillo (el grafo es pequeño).
  for (;;) {
    let current = -1;
    for (let i = 0; i < distance.length; i++) {
      if (!done[i] && distance[i] < Infinity && (current === -1 || distance[i] < distance[current])) current = i;
    }
    if (current === -1) break;
    done[current] = true;
    const ix = current % columns;
    const iy = (current - ix) / columns;
    const tryStep = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= columns || ny >= ys.length) return;
      const middle = { x: (xs[ix] + xs[nx]) / 2, y: (ys[iy] + ys[ny]) / 2 };
      if (!insideFootprint(footprint, middle)) return;
      const next = node(nx, ny);
      const candidate = distance[current] + Math.abs(xs[ix] - xs[nx]) + Math.abs(ys[iy] - ys[ny]);
      if (candidate < distance[next]) distance[next] = candidate;
    };
    tryStep(ix - 1, iy);
    tryStep(ix + 1, iy);
    tryStep(ix, iy - 1);
    tryStep(ix, iy + 1);
  }
  return targets.map((target) => distance[node(indexOf(xs, target.x), indexOf(ys, target.y))]);
}
