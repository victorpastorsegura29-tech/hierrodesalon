// Plano de situación del recorrido interior: el dibujo pequeño de la planta en
// el que se ve dónde se está y se toca a dónde se quiere ir.
//
// Sale de la misma cuadrícula con la que se han medido las estancias: se sigue
// el contorno de cada una y se quitan los escalones de las casillas. Aquí no
// hay página ni three.js: devuelve los trazos en metros del plano, con la Y
// hacia abajo como en un SVG.

import { simplifyLoop, traceOutlines } from "@/lib/planos/contornos";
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
