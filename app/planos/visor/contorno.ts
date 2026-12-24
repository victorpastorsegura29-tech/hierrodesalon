// Contorno de los muros en planta, con precisión de milímetros.
//
// El plano se reparte en casillas de un par de centímetros, y una casilla de la
// que pasa un muro no dice por dónde pasa. Aquí se guarda, para cada píxel de la
// imagen del suelo, a qué distancia está del canto del muro más cercano (menos
// que cero = dentro del muro): con eso la tarjeta gráfica pinta el borde del
// muro y del suelo recto y limpio, por cerca que se mire.

import type { Segment } from "@/lib/planos/aplanar";

export interface OutlineGrid {
  width: number;
  height: number;
  /** Metros de cada píxel, y esquina del plano en la que empieza la imagen. */
  texel: number;
  originX: number;
  originY: number;
}

/** Paso con el que se recorre cada cara y distancia a la que se mira qué hay a cada lado. */
const STEP_M = 0.01;
const PROBE_M = 0.045;
/** Medio grueso con el que se dibuja un tabique que en el plano es una sola raya. */
const THIN_HALF_M = 0.02;
/** Dos caras a una distancia parecida: gana la que queda más de frente. */
const TIE_M = 0.012;
/** Marcas de un píxel mientras se busca su canto: raya suelta, o que decida la casilla. */
const THIN = 2;
const BY_CELL = 3;

/** Trozo de cara que separa muro de hueco: el muro queda a la izquierda (−1) o a la derecha (+1) de a → b, o es una raya suelta (0). */
interface Run {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  side: -1 | 0 | 1;
}

/** Parte una cara en los trozos en los que de verdad hay muro a un lado y hueco al otro. */
function runsOf(segment: Segment, solidAt: (x: number, y: number) => boolean, probe: number): Run[] {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return [];
  const [ux, uy] = [dx / length, dy / length];
  const steps = Math.max(1, Math.round(length / STEP_M));
  const runs: Run[] = [];
  let from = 0;
  let current: Run["side"] | null = null;
  const close = (to: number) => {
    if (current === null || to - from < 1e-6) return;
    runs.push({ ax: segment.a.x + ux * from, ay: segment.a.y + uy * from, bx: segment.a.x + ux * to, by: segment.a.y + uy * to, side: current });
  };
  for (let i = 0; i < steps; i++) {
    const s = ((i + 0.5) / steps) * length;
    const x = segment.a.x + ux * s;
    const y = segment.a.y + uy * s;
    const left = solidAt(x - uy * probe, y + ux * probe);
    const right = solidAt(x + uy * probe, y - ux * probe);
    const side: Run["side"] | null = left && right ? null : left ? -1 : right ? 1 : 0;
    if (side === current) continue;
    const at = (i / steps) * length;
    close(at);
    from = at;
    current = side;
  }
  close(length);
  return runs;
}

/**
 * Distancia con signo de cada píxel al canto del muro más cercano, entre
 * −`reach` (dentro del muro) y +`reach` metros. `solidAt` dice si un sitio del
 * plano cae en un muro (con la precisión de las casillas) y `cell` es el lado de
 * esas casillas.
 */
export function signedOutline(grid: OutlineGrid, segments: readonly Segment[], solidAt: (x: number, y: number) => boolean, cell: number, reach: number): Float32Array {
  const { width, height, texel, originX, originY } = grid;
  const best = new Float32Array(width * height).fill(Infinity);
  const front = new Float32Array(width * height);
  const value = new Float32Array(width * height);
  const probe = Math.max(PROBE_M, cell * 1.6);
  for (const segment of segments) {
    for (const run of runsOf(segment, solidAt, probe)) {
      const dx = run.bx - run.ax;
      const dy = run.by - run.ay;
      const length = Math.hypot(dx, dy);
      const x0 = Math.max(0, Math.floor((Math.min(run.ax, run.bx) - reach - originX) / texel - 0.5));
      const x1 = Math.min(width - 1, Math.ceil((Math.max(run.ax, run.bx) + reach - originX) / texel - 0.5));
      const y0 = Math.max(0, Math.floor((Math.min(run.ay, run.by) - reach - originY) / texel - 0.5));
      const y1 = Math.min(height - 1, Math.ceil((Math.max(run.ay, run.by) + reach - originY) / texel - 0.5));
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const x = originX + (px + 0.5) * texel - run.ax;
          const y = originY + (py + 0.5) * texel - run.ay;
          const along = Math.min(1, Math.max(0, (x * dx + y * dy) / (length * length)));
          const distance = Math.hypot(x - dx * along, y - dy * along);
          if (distance > reach) continue;
          // Positivo a la izquierda de a → b.
          const across = (dx * y - dy * x) / length;
          const index = py * width + px;
          const nearer = distance < best[index] - TIE_M || (distance < best[index] + TIE_M && Math.abs(across) > front[index]);
          if (nearer) {
            front[index] = Math.abs(across);
            value[index] = run.side === 0 ? THIN : Math.abs(across) < 1e-6 ? BY_CELL : Math.sign(across) * run.side;
          }
          if (distance < best[index]) best[index] = distance;
        }
      }
    }
  }
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const index = py * width + px;
      const solid = solidAt(originX + (px + 0.5) * texel, originY + (py + 0.5) * texel);
      if (!Number.isFinite(best[index])) value[index] = solid ? -reach : reach;
      else if (value[index] === THIN) value[index] = best[index] - THIN_HALF_M;
      else {
        // Lejos del canto manda la casilla: el lado de la cara solo vale junto a ella.
        const byCell = value[index] === BY_CELL || best[index] > cell * 2.2;
        value[index] = (byCell ? (solid ? -1 : 1) : value[index]) * best[index];
      }
    }
  }
  return value;
}

/** De metros a un byte: 128 es el canto justo. */
export const packOutline = (value: number, reach: number): number => Math.max(0, Math.min(255, Math.round(127.5 + (value / reach) * 127.5)));
