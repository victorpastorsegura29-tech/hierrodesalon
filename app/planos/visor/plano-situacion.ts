// Plano de situación del recorrido interior: el dibujo pequeño de la planta en
// el que se ve dónde se está y se toca a dónde se quiere ir.
//
// Sale de la misma cuadrícula con la que se han medido las estancias: se sigue
// el contorno de cada una y se quitan los escalones de las casillas. Aquí no
// hay página ni three.js: devuelve los trazos en metros del plano, con la Y
// hacia abajo como en un SVG.

import type { FloorMap } from "@/lib/planos/estancias";

export interface MapRoom {
  id: number;
  name: string;
  areaM2: number;
  /** Trazo de la estancia. */
  path: string;
  /** Dónde va su nombre, y el ancho libre a esa altura. */
  x: number;
  y: number;
  widthM: number;
  heightM: number;
}

export interface FloorPlanMap {
  /** Caja del dibujo, en metros: esquina y tamaño (para `viewBox`). */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Toda la planta, con sus muros. */
  outline: string;
  /** Por donde se puede caminar: estancias y pasos de puerta. */
  free: string;
  rooms: MapRoom[];
}

type Corner = [number, number];

/** Trozo de la cuadrícula, en casillas (la última, sin incluir). */
interface CellBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Hasta dónde llega el abanico de lo que se ve desde «estás aquí», en metros. */
export const SIGHT_CONE_M = 2.8;
/** Casillas de lado como mucho en un dibujo: de sobra para un plano de unos centímetros. */
const MAX_CELLS = 520;
/** Lo que se aparta como mucho el trazo del canto de las casillas, en casillas. */
const SMOOTH_CELLS = 1.05;

/** Contornos de las casillas marcadas, en casillas (con los huecos de dentro). */
export function traceOutlines(width: number, height: number, filled: (x: number, y: number) => boolean): Corner[][] {
  // Cada lado entre una casilla marcada y otra que no, con lo marcado a la derecha del sentido de la marcha.
  const next = new Map<number, number[]>();
  const stride = width + 1;
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const from = y0 * stride + x0;
    const list = next.get(from);
    if (list) list.push(y1 * stride + x1);
    else next.set(from, [y1 * stride + x1]);
  };
  // Con una casilla vacía alrededor: así no hay que mirar si se sale del borde.
  const row = width + 2;
  const mask = new Uint8Array(row * (height + 2));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (filled(x, y)) mask[(y + 1) * row + x + 1] = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0, i = (y + 1) * row + 1; x < width; x++, i++) {
      if (mask[i] === 0) continue;
      if (mask[i - row] === 0) edge(x, y, x + 1, y);
      if (mask[i + 1] === 0) edge(x + 1, y, x + 1, y + 1);
      if (mask[i + row] === 0) edge(x + 1, y + 1, x, y + 1);
      if (mask[i - 1] === 0) edge(x, y + 1, x, y);
    }
  }
  const loops: Corner[][] = [];
  const point = (id: number): Corner => [id % stride, Math.floor(id / stride)];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop: Corner[] = [];
      let id = start;
      let [px, py] = point(start);
      let heading: Corner = [0, 0];
      do {
        const options = next.get(id)!;
        // Donde se tocan dos casillas en diagonal, se gira a la derecha para no juntarlas.
        let pick = 0;
        if (options.length > 1) {
          pick = Math.max(
            0,
            options.findIndex((option) => {
              const [ox, oy] = point(option);
              return heading[0] * (oy - py) - heading[1] * (ox - px) > 0;
            }),
          );
        }
        const [following] = options.splice(pick, 1);
        const [nx, ny] = point(following);
        const turn: Corner = [nx - px, ny - py];
        if (turn[0] !== heading[0] || turn[1] !== heading[1]) loop.push([px, py]);
        heading = turn;
        id = following;
        [px, py] = [nx, ny];
      } while (id !== start);
      loops.push(loop);
    }
  }
  return loops;
}

/** Puntos que se quedan (por su número) al quitar los que se apartan menos de `tolerance` del trazo: Douglas-Peucker en un contorno cerrado. */
function keptCorners(loop: readonly Corner[], tolerance: number): number[] {
  // Se parte por dos puntos bien separados: el primero y el más lejano a él.
  let far = 0;
  let best = -1;
  loop.forEach((corner, i) => {
    const gap = Math.hypot(corner[0] - loop[0][0], corner[1] - loop[0][1]);
    if (gap > best) [best, far] = [gap, i];
  });
  const at = (i: number) => loop[i % loop.length];
  const open = (from: number, to: number): number[] => {
    const [a, b] = [at(from), at(to)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    let worst = tolerance;
    let split = -1;
    for (let i = from + 1; i < to; i++) {
      const gap = Math.abs((b[0] - a[0]) * (at(i)[1] - a[1]) - (b[1] - a[1]) * (at(i)[0] - a[0])) / length;
      if (gap > worst) [worst, split] = [gap, i];
    }
    return split < 0 ? [from] : [...open(from, split), ...open(split, to)];
  };
  return [...open(0, far), ...open(far, loop.length)];
}

/**
 * Contorno sin los escalones de las casillas: un muro girado queda en una sola
 * línea y uno a escuadra, exactamente recto, aunque la cuadrícula le deje un
 * escalón suelto junto a una puerta.
 */
export function simplifyLoop(loop: readonly Corner[], tolerance: number): Corner[] {
  if (loop.length < 5) return [...loop];
  const kept = keptCorners(loop, tolerance);
  const count = kept.length;
  // Lado a escuadra: la coordenada que no cambia (0: X, 1: Y) y dónde está su tramo más largo.
  const sides = kept.map((from, i) => {
    const to = i + 1 < count ? kept[i + 1] : loop.length;
    const [a, b] = [loop[from], loop[to % loop.length]];
    const gaps = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
    const axis: 0 | 1 | null = gaps[1] <= 1 && gaps[0] > gaps[1] ? 1 : gaps[0] <= 1 && gaps[1] > gaps[0] ? 0 : null;
    if (axis === null) return null;
    const along = axis === 0 ? 1 : 0;
    let longest = 0;
    let value = a[axis];
    for (let j = from; j < to; j++) {
      const [p, q] = [loop[j], loop[(j + 1) % loop.length]];
      const run = p[axis] === q[axis] ? Math.abs(q[along] - p[along]) : 0;
      if (run > longest) [longest, value] = [run, p[axis]];
    }
    return { axis, value };
  });
  const result: Corner[] = [];
  const push = (corner: Corner) => {
    const last = result[result.length - 1];
    if (!last || last[0] !== corner[0] || last[1] !== corner[1]) result.push(corner);
  };
  kept.forEach((index, i) => {
    const [x, y] = loop[index];
    const before = sides[(i + count - 1) % count];
    const after = sides[i];
    const on = (side: NonNullable<typeof before>): Corner => (side.axis === 1 ? [x, side.value] : [side.value, y]);
    if (before && after && before.axis !== after.axis) push(before.axis === 1 ? [after.value, before.value] : [before.value, after.value]);
    else {
      if (before) push(on(before));
      if (after) push(on(after));
      if (!before && !after) push([x, y]);
    }
  });
  return result;
}

/** Ancho de una letra y alto de un renglón de los nombres, con letra de 1 px. */
const NAME_LETTER = 0.56;
const NAME_LINE = 1.1;

/**
 * El nombre de una estancia en renglones para que quepa en su hueco, con las
 * palabras largas abreviadas («Dormit. 2»). Si ni así cabe, `null`.
 */
export function fitName(name: string, width: number, height: number, fontSize: number): string[] | null {
  const letters = Math.floor(width / (fontSize * NAME_LETTER));
  const lines: string[] = [];
  for (const full of name.trim().split(/\s+/)) {
    let word = full;
    if (word.length > letters) {
      let end = letters - 1;
      // Una abreviatura acaba en consonante.
      while (end > 2 && /[aeiouáéíóúü]/i.test(word[end - 1])) end--;
      if (end < 3) return null;
      word = `${word.slice(0, end)}.`;
    }
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= letters) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length * fontSize * NAME_LINE <= height ? lines : null;
}

/** Plano de situación de una planta. `walkable` dice por qué casillas se puede caminar. */
export function floorPlanMap(map: FloorMap, walkable: Uint8Array): FloorPlanMap {
  const { grid, inside, roomIds } = map;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / MAX_CELLS));
  const width = Math.ceil(grid.nx / step);
  const height = Math.ceil(grid.ny / step);
  // La fila 0 del dibujo es la de arriba: la Y más alta del plano.
  const cell = (x: number, y: number) => Math.min(grid.ny - 1, Math.max(0, grid.ny - 1 - y * step - (step >> 1))) * grid.nx + Math.min(grid.nx - 1, x * step + (step >> 1));
  const size = grid.cell * step;
  const topY = grid.originY + grid.ny * grid.cell;
  const text = (value: number) => String(Math.round(value * 1000) / 1000);
  // Casillas que ocupa la planta y cada estancia, para seguir solo su trozo.
  const none = (): CellBox => ({ minX: width, minY: height, maxX: 0, maxY: 0 });
  const whole = none();
  const boxes = new Map<number, CellBox>();
  const grow = (box: CellBox, x: number, y: number) => {
    if (x < box.minX) box.minX = x;
    if (y < box.minY) box.minY = y;
    if (x >= box.maxX) box.maxX = x + 1;
    if (y >= box.maxY) box.maxY = y + 1;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = cell(x, y);
      if (inside[at] !== 1) continue;
      grow(whole, x, y);
      const room = roomIds[at];
      if (room <= 0) continue;
      let box = boxes.get(room);
      if (!box) boxes.set(room, (box = none()));
      grow(box, x, y);
    }
  }
  if (whole.maxX <= whole.minX) Object.assign(whole, { minX: 0, minY: 0, maxX: width, maxY: height });
  const path = (box: CellBox, filled: (at: number) => boolean) =>
    traceOutlines(box.maxX - box.minX, box.maxY - box.minY, (x, y) => filled(cell(x + box.minX, y + box.minY)))
      .map((loop) => simplifyLoop(loop, SMOOTH_CELLS))
      .filter((loop) => loop.length > 2)
      .map((loop) => `M${loop.map(([x, y]) => `${text(grid.originX + (x + box.minX) * size)} ${text(-topY + (y + box.minY) * size)}`).join("L")}Z`)
      .join("");
  /** Lo que se puede ir desde una casilla hacia un lado sin salir de la estancia, en metros. */
  const run = (room: number, x: number, y: number, dx: number, dy: number): number => {
    let count = 0;
    let index = y * grid.nx + x;
    while (x >= 0 && y >= 0 && x < grid.nx && y < grid.ny && roomIds[index] === room) {
      count++;
      x += dx;
      y += dy;
      index = y * grid.nx + x;
    }
    return count * grid.cell;
  };
  return {
    left: grid.originX + whole.minX * size,
    top: -topY + whole.minY * size,
    width: (whole.maxX - whole.minX) * size,
    height: (whole.maxY - whole.minY) * size,
    outline: path(whole, (at) => inside[at] === 1),
    free: path(whole, (at) => walkable[at] === 1),
    rooms: map.rooms.map((room) => {
      const cx = Math.floor((room.center.x - grid.originX) / grid.cell);
      const cy = Math.floor((room.center.y - grid.originY) / grid.cell);
      return {
        id: room.id,
        name: room.name,
        areaM2: room.areaM2,
        path: path(boxes.get(room.id) ?? whole, (at) => roomIds[at] === room.id),
        x: room.center.x,
        y: -room.center.y,
        widthM: 2 * Math.min(run(room.id, cx, cy, 1, 0), run(room.id, cx, cy, -1, 0)),
        heightM: 2 * Math.min(run(room.id, cx, cy, 0, 1), run(room.id, cx, cy, 0, -1)),
      };
    }),
  };
}
