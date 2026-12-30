// La sombra que una pieza deja en la pared. El visor del iPhone no la pone en
// las paredes, y sin ella la pieza parece pegada encima de la foto.
//
// Se saca de la propia pieza, con la luz de una habitación (de arriba y algo de
// un lado): una sombra suave, más corrida cuanto más sale cada parte, y otra
// estrecha y oscura donde la pieza toca la pared. Va en un rectángulo pegado a
// la pared, con un dibujo que solo dice lo oscuro que está cada punto.

import { encodePng } from "@/lib/planos/camara/png";
import type { CameraMesh } from "@/lib/planos/camara/usdz";

/** Lo que se corre la sombra por cada metro que sale la pieza. */
const LEAN = { x: 0.08, y: -0.42 };
/** Lo oscura que es cada una. */
const DARK = { soft: 0.3, contact: 0.36 };
/** Lo difuminada que está la suave, según lo que sale la pieza; y la del contacto, en metros. */
const SOFT = { share: 0.24, min: 0.004, max: 0.032 };
const CONTACT_M = 0.0028;
/** Hasta dónde se cuenta que una parte toca la pared. */
const TOUCH_M = 0.012;
/** Puntos del dibujo por su lado largo, y su tamaño más pequeño. */
const LONG_SIDE = 224;
const FINEST_M = 0.0006;
/** Separación de la pared. */
const LIFT_M = 0.0004;

/** Difumina una rejilla: tres pasadas de media dan casi una campana de Gauss. */
function blur(grid: Float32Array, width: number, height: number, radius: number): Float32Array {
  let from = grid;
  const reach = Math.max(1, Math.round(radius));
  const size = reach * 2 + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (const [count, length, step, next] of [
      [height, width, 1, width],
      [width, height, width, 1],
    ]) {
      const to = new Float32Array(from.length);
      for (let line = 0; line < count; line++) {
        const start = line * next;
        let sum = 0;
        for (let at = 0; at <= reach && at < length; at++) sum += from[start + at * step];
        for (let at = 0; at < length; at++) {
          to[start + at * step] = sum / size;
          if (at + reach + 1 < length) sum += from[start + (at + reach + 1) * step];
          if (at - reach >= 0) sum -= from[start + (at - reach) * step];
        }
      }
      from = to;
    }
  }
  return from;
}

/** Marca en la rejilla los puntos que tapa un triángulo. */
function fill(grid: Float32Array, width: number, height: number, [ax, ay, bx, by, cx, cy]: readonly number[]) {
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-9) return;
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)), Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx) - 0.5))];
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)), Math.min(height - 1, Math.ceil(Math.max(ay, by, cy) - 0.5))];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const [u, v, w] = [(bx - ax) * (py - ay) - (by - ay) * (px - ax), (cx - bx) * (py - by) - (cy - by) * (px - bx), (ax - cx) * (py - cy) - (ay - cy) * (px - cx)];
      if (area > 0 ? u >= 0 && v >= 0 && w >= 0 : u <= 0 && v <= 0 && w <= 0) grid[y * width + x] = 1;
    }
}

/** Sombra de unas mallas colgadas de una pared (en z = 0). `null` si no hay nada. */
export async function wallShadow(meshes: readonly CameraMesh[]): Promise<CameraMesh | null> {
  let [minX, minY, maxX, maxY, depth] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (const { positions } of meshes)
    for (let at = 0; at < positions.length; at += 3) {
      const [x, y, z] = [positions[at], positions[at + 1], Math.max(0, positions[at + 2])];
      depth = Math.max(depth, z);
      minX = Math.min(minX, x, x + z * LEAN.x);
      maxX = Math.max(maxX, x, x + z * LEAN.x);
      minY = Math.min(minY, y, y + z * LEAN.y);
      maxY = Math.max(maxY, y, y + z * LEAN.y);
    }
  if (minX > maxX) return null;
  const softM = Math.min(SOFT.max, Math.max(SOFT.min, depth * SOFT.share));
  // Tres pasadas de media llegan a tres veces su radio: en el borde ya no queda nada.
  const margin = Math.max(softM, CONTACT_M) * 3.4;
  const cell = Math.max(FINEST_M, Math.max(maxX - minX, maxY - minY) / LONG_SIDE);
  const [width, height] = [maxX - minX, maxY - minY].map((side) => Math.ceil((side + margin * 2) / cell / 4) * 4);
  const left = (minX + maxX) / 2 - (width * cell) / 2;
  const top = (minY + maxY) / 2 + (height * cell) / 2;

  const soft = new Float32Array(width * height);
  const contact = new Float32Array(width * height);
  for (const { positions, index } of meshes)
    for (let at = 0; at < index.length; at += 3) {
      const corners = [index[at] * 3, index[at + 1] * 3, index[at + 2] * 3];
      const spots = (lean: number) =>
        corners.flatMap((corner) => {
          const z = Math.max(0, positions[corner + 2]);
          return [(positions[corner] + z * LEAN.x * lean - left) / cell, (top - positions[corner + 1] - z * LEAN.y * lean) / cell];
        });
      fill(soft, width, height, spots(1));
      if (corners.some((corner) => positions[corner + 2] < TOUCH_M)) fill(contact, width, height, spots(0));
    }
  const [wide, narrow] = [blur(soft, width, height, softM / cell), blur(contact, width, height, CONTACT_M / cell)];
  const pixels = new Uint8Array(width * height * 4);
  for (let at = 0; at < width * height; at++) pixels[at * 4 + 3] = Math.round(255 * (1 - (1 - wide[at] * DARK.soft) * (1 - narrow[at] * DARK.contact)));

  const [right, bottom] = [left + width * cell, top - height * cell];
  return {
    color: [0, 0, 0],
    glow: 0,
    roughness: 1,
    metallic: 0,
    picture: { name: "sombra", png: await encodePng(width, height, pixels), shadow: true },
    positions: Float32Array.of(left, bottom, LIFT_M, right, bottom, LIFT_M, right, top, LIFT_M, left, top, LIFT_M),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1),
    uvs: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1),
    index: Uint32Array.of(0, 1, 2, 0, 2, 3),
  };
}
