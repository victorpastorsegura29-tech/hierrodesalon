// Envolvente de un edificio: la forma exacta de cada forjado, por dónde van las
// fachadas de cada planta con sus huecos, dónde queda una terraza al
// retranquearse la planta de arriba y dónde hace falta un peto.
//
// Sale de lo que ya se ha medido: la cuadrícula dice qué está dentro y qué fuera, y
// las caras de los muros, por dónde va justo el canto. Es solo dibujo: aquí no se
// calcula ningún metro de los que se enseñan ni ningún valor normativo.
//
// Coordenadas: las del edificio (las del plano de cada planta más su encaje), en
// metros y con la Y hacia arriba.

import { Earcut } from "three/src/extras/Earcut.js";
import type { Segment } from "./aplanar";
import { openAirRooms, type Opening } from "./carpinteria";
import { simplifyLoop, traceOutlines } from "./contornos";
import type { Point2 } from "./dxf";
import type { BuildingFloor } from "./edificio";
import type { PlanScene } from "./escena";
import type { FloorMap } from "./estancias";
import { normalizeName } from "./clasificar";

/** Contorno cerrado: lo macizo queda a la izquierda al recorrerlo (un hueco de dentro va al revés). */
export type Ring = Point2[];

/** Hueco de una fachada: entre qué metros del paño está y a qué profundidad queda el eje de su muro. */
export interface FacadeHole {
  opening: Opening;
  from: number;
  to: number;
  axisM: number;
}

/** Paño recto de fachada: desde fuera se ve `a` a la izquierda y `b` a la derecha. */
export interface FacadePanel {
  a: Point2;
  b: Point2;
  /** Hacia la calle. */
  outward: Point2;
  holes: FacadeHole[];
}

/** Lo que envuelve una planta. */
export interface StoreyShape {
  /** Forjado que pisa: su planta y la cubierta de lo que tenga debajo. */
  deck: Ring[];
  /** Lo que queda cerrado y con techo. */
  covered: Ring[];
  facade: FacadePanel[];
  /** Cantos del forjado sin fachada encima: ahí va un peto. Los cerrados acaban donde empiezan. */
  parapets: Point2[][];
}

/** Planta con su escena ya preparada. */
export interface Storey {
  floor: BuildingFloor;
  scene: PlanScene;
}

// ---------------------------------------------------------------------------
// Criterios
// ---------------------------------------------------------------------------

/** Lado de cada casilla con la que se sigue el contorno, y casillas como mucho. */
const TRACE_CELL_M = 0.04;
const MAX_CELLS = 700_000;
/** Lo que se aparta como mucho el trazo del canto de las casillas, en casillas. */
const SMOOTH_CELLS = 1.05;
/** Una cara de muro a menos de estas casillas del canto es la que lo dibuja. */
const SNAP_CELLS = 1.6;
/** Y tiene que acompañarlo al menos este trozo. */
const SNAP_OVERLAP_M = 0.25;
/** Un quiebro más corto que esto se quita. */
const MIN_EDGE_M = 0.03;
/** Murete de una terraza más grueso que esto ya es parte de la casa. */
const MAX_PARAPET_WALL_M = 0.45;
/** Hueco sin nombre más pequeño que esto (un conducto, un fallo de dibujo): se tapa. */
const MIN_VOID_M2 = 0.6;
/** Dónde se mira si encima de un canto hay fachada, hacia dentro. */
const EDGE_PROBE_M = 0.09;
const EDGE_STEP_M = 0.05;
/** Peto más corto que esto: no se pone. */
const MIN_PARAPET_M = 0.3;
/** Entre un hueco y el canto de su paño queda al menos esto. */
const HOLE_MARGIN_M = 0.04;
const MIN_HOLE_M = 0.3;
/** Lo que se busca un hueco por detrás y por delante de la cara de fuera. */
const HOLE_DEPTH_M = { behind: 0.45, ahead: 0.06 };

/** Patio de luces: en las plantas de arriba no tiene suelo, es un hueco. */
const VOID_NAME = /\bpatio\w*\b/;

// ---------------------------------------------------------------------------
// Polígonos
// ---------------------------------------------------------------------------

/** Superficie con signo: positiva si lo macizo está dentro y negativa en un hueco. */
export function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
    sum += p.x * q.y - q.x * p.y;
  }
  return sum / 2;
}

function insideRing(ring: Ring, at: Point2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [p, q] = [ring[i], ring[j]];
    if (p.y > at.y !== q.y > at.y && at.x < ((q.x - p.x) * (at.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  return inside;
}

/** Dirección de cada lado, de un vértice al siguiente. */
const direction = (p: Point2, q: Point2): Point2 => {
  const length = Math.hypot(q.x - p.x, q.y - p.y) || 1e-9;
  return { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
};

/** Contorno separado `by` metros hacia fuera de lo macizo (hacia dentro, si es negativo), con las esquinas en punta. */
export function offsetRing(ring: Ring, by: number): Ring {
  return ring.map((at, i) => {
    const before = direction(ring[(i + ring.length - 1) % ring.length], at);
    const after = direction(at, ring[(i + 1) % ring.length]);
    return corner(at, before, after, by);
  });
}

/** Esquina entre dos lados corrida `by` hacia fuera. En una punta muy aguda no se va lejos. */
function corner(at: Point2, before: Point2, after: Point2, by: number): Point2 {
  const n = { x: before.y + after.y, y: -(before.x + after.x) };
  const length = Math.hypot(n.x, n.y);
  if (length < 0.2) return { x: at.x + before.y * by, y: at.y - before.x * by };
  // La mitad del ángulo da cuánto hay que alargar la bisectriz.
  const reach = Math.min(3, 2 / length) / length;
  return { x: at.x + n.x * by * reach, y: at.y + n.y * by * reach };
}

/** Línea abierta separada `by` metros hacia la derecha de su marcha. */
export function offsetLine(line: Point2[], by: number): Point2[] {
  const closed = isClosed(line);
  if (closed) {
    const ring = offsetRing(line.slice(0, -1), by);
    return [...ring, ring[0]];
  }
  return line.map((at, i) => {
    const before = i > 0 ? direction(line[i - 1], at) : direction(at, line[i + 1]);
    const after = i + 1 < line.length ? direction(at, line[i + 1]) : before;
    return corner(at, before, after, by);
  });
}

export const isClosed = (line: Point2[]): boolean => line.length > 3 && line[0].x === line[line.length - 1].x && line[0].y === line[line.length - 1].y;

/** Triángulos de una superficie con sus huecos: puntos y, de tres en tres, sus números (en sentido contrario al reloj). */
export function triangulate(rings: Ring[]): { points: Point2[]; index: number[] } {
  const points: Point2[] = [];
  const index: number[] = [];
  const holes = rings.filter((ring) => ringArea(ring) < 0);
  for (const outer of rings) {
    if (ringArea(outer) <= 0) continue;
    const group = [outer, ...holes.filter((hole) => insideRing(outer, hole[0]))];
    const flat: number[] = [];
    const starts: number[] = [];
    const first = points.length;
    for (const ring of group) {
      if (ring !== outer) starts.push(flat.length / 2);
      for (const point of ring) {
        flat.push(point.x, point.y);
        points.push(point);
      }
    }
    const triangles = Earcut.triangulate(flat, starts, 2);
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]];
      const turn = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]);
      index.push(first + a, first + (turn > 0 ? b : c), first + (turn > 0 ? c : b));
    }
  }
  return { points, index };
}

// ---------------------------------------------------------------------------
// Qué hay en cada casilla
// ---------------------------------------------------------------------------

/** Cómo es cada casilla de una planta para el que la mira desde fuera. */
interface StoreyCells {
  map: FloorMap;
  offset: Point2;
  /** 1 = al aire libre: una terraza, un balcón o un patio, con el murete que lo separa de la calle. */
  open: Uint8Array | null;
  /** Estancias que son un patio. */
  voids: ReadonlySet<number>;
}

/**
 * Casillas al aire libre: las de esas estancias y las del muro que las separa de la
 * calle. El muro que las separa de la casa no: es fachada.
 */
function openCells(map: FloorMap, rooms: ReadonlySet<number>): Uint8Array | null {
  if (rooms.size === 0) return null;
  const { grid, inside, roomIds } = map;
  const { nx, ny } = grid;
  const open = new Uint8Array(nx * ny);
  for (let cell = 0; cell < open.length; cell++) if (roomIds[cell] > 0 && rooms.has(roomIds[cell])) open[cell] = 1;
  const reach = Math.max(1, Math.ceil(MAX_PARAPET_WALL_M / grid.cell));
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  // La segunda vuelta es para las esquinas del murete.
  for (let turn = 0; turn < 2; turn++) {
    const found: number[] = [];
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (open[y * nx + x] === 0) continue;
        for (const [dx, dy] of sides) {
          let k = 1;
          for (; k <= reach + 1; k++) {
            const [cx, cy] = [x + dx * k, y + dy * k];
            const cell = cx < 0 || cy < 0 || cx >= nx || cy >= ny ? -1 : cy * nx + cx;
            // Muro hasta la calle: es el murete. Otra estancia, o más terraza: no lo es.
            if (cell < 0 || inside[cell] === 0) {
              for (let i = 1; i < k; i++) found.push((y + dy * i) * nx + x + dx * i);
              break;
            }
            if (open[cell] === 1 || roomIds[cell] > 0) break;
          }
        }
      }
    }
    for (const cell of found) open[cell] = 1;
    if (found.length === 0) break;
  }
  return open;
}

function cellsOf({ floor }: Storey): StoreyCells {
  const { floor: map, rooms } = floor.analysis;
  const outdoors = openAirRooms(rooms);
  return {
    map,
    offset: floor.offset,
    open: openCells(map, outdoors),
    voids: new Set(rooms.filter((room) => outdoors.has(room.id) && VOID_NAME.test(normalizeName(room.name))).map((room) => room.id)),
  };
}

/** Casilla de una planta en un punto del edificio, o −1 si queda fuera. */
function cellAt({ map, offset }: StoreyCells, x: number, y: number): number {
  const { grid } = map;
  const ix = Math.floor((x - offset.x - grid.originX) / grid.cell);
  const iy = Math.floor((y - offset.y - grid.originY) / grid.cell);
  return ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny ? -1 : iy * grid.nx + ix;
}

/** Con paredes y techo. */
function isCovered(cells: StoreyCells, x: number, y: number): boolean {
  const cell = cellAt(cells, x, y);
  return cell >= 0 && cells.map.inside[cell] === 1 && cells.open?.[cell] !== 1;
}

/** Con suelo: dentro de la planta y, si es un patio, solo en la de más abajo. */
function hasDeck(cells: StoreyCells, below: StoreyCells | null, x: number, y: number): boolean {
  const cell = cellAt(cells, x, y);
  if (cell >= 0 && cells.map.inside[cell] === 1 && !(below && cells.voids.size > 0 && cells.voids.has(cells.map.roomIds[cell]))) return true;
  return below !== null && isCovered(below, x, y);
}

// ---------------------------------------------------------------------------
// Contornos exactos
// ---------------------------------------------------------------------------

/** Caras de muro de una planta que pueden ser canto, en el edificio. */
const facesOf = ({ floor, scene }: Storey): Segment[] =>
  scene.faces.filter((face) => face.fromM <= 0).map(({ a, b }) => ({ a: { x: a.x + floor.offset.x, y: a.y + floor.offset.y }, b: { x: b.x + floor.offset.x, y: b.y + floor.offset.y } }));

/** Recta de un lado: un punto y su dirección. */
interface Line {
  at: Point2;
  u: Point2;
}

const cross = (u: Point2, v: Point2): number => u.x * v.y - u.y * v.x;

/** Cara de muro que dibuja ese lado: paralela, pegada a él y acompañándolo el trozo más largo. */
function lineOf(p: Point2, q: Point2, faces: Segment[], tolerance: number): Line {
  const u = direction(p, q);
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  let best: Line = { at: p, u };
  let most = Math.min(SNAP_OVERLAP_M, length * 0.3);
  for (const face of faces) {
    const dx = face.b.x - face.a.x;
    const dy = face.b.y - face.a.y;
    const size = Math.hypot(dx, dy);
    if (size < 0.02 || Math.abs(u.x * dy - u.y * dx) > size * 0.05) continue;
    const from = (face.a.x - p.x) * u.x + (face.a.y - p.y) * u.y;
    const to = (face.b.x - p.x) * u.x + (face.b.y - p.y) * u.y;
    const overlap = Math.min(length, Math.max(from, to)) - Math.max(0, Math.min(from, to));
    if (overlap <= 0) continue;
    // Separación en mitad de lo que comparten.
    const middle = (Math.min(length, Math.max(from, to)) + Math.max(0, Math.min(from, to))) / 2;
    const share = to === from ? 0 : (middle - from) / (to - from);
    const gap = Math.abs((face.a.x + dx * share - p.x) * u.y - (face.a.y + dy * share - p.y) * u.x);
    if (gap > tolerance) continue;
    // A igualdad de trozo, la más pegada.
    const score = overlap - gap * 2;
    if (score <= most) continue;
    most = score;
    const sign = to > from ? 1 : -1;
    best = { at: face.a, u: { x: (dx / size) * sign, y: (dy / size) * sign } };
  }
  return best;
}

/** Contorno con cada lado llevado a la cara de muro que lo dibuja y las esquinas donde se cruzan. */
export function snapRing(ring: Ring, faces: Segment[], tolerance: number): Ring {
  if (ring.length < 3) return ring;
  const lines = ring.map((at, i) => lineOf(at, ring[(i + 1) % ring.length], faces, tolerance));
  const result: Ring = [];
  const push = (point: Point2) => {
    const last = result[result.length - 1];
    if (!last || Math.hypot(last.x - point.x, last.y - point.y) > 1e-4) result.push(point);
  };
  const onto = ({ at, u }: Line, point: Point2): Point2 => {
    const along = (point.x - at.x) * u.x + (point.y - at.y) * u.y;
    return { x: at.x + u.x * along, y: at.y + u.y * along };
  };
  ring.forEach((point, i) => {
    const before = lines[(i + lines.length - 1) % lines.length];
    const after = lines[i];
    const turn = cross(before.u, after.u);
    if (Math.abs(turn) > 0.08) {
      const t = cross({ x: after.at.x - before.at.x, y: after.at.y - before.at.y }, after.u) / turn;
      const meet = { x: before.at.x + before.u.x * t, y: before.at.y + before.u.y * t };
      if (Math.hypot(meet.x - point.x, meet.y - point.y) < tolerance * 4) {
        push(meet);
        return;
      }
    }
    push(onto(before, point));
    push(onto(after, point));
  });
  return tidy(result);
}

/** Quita los puntos repetidos, los quiebros de nada y los que están en medio de un lado recto. */
function tidy(ring: Ring): Ring {
  let points = [...ring];
  for (let again = true; again && points.length > 3; ) {
    again = false;
    for (let i = 0; i < points.length; i++) {
      const before = points[(i + points.length - 1) % points.length];
      const at = points[i];
      const after = points[(i + 1) % points.length];
      const tiny = Math.hypot(after.x - at.x, after.y - at.y) < 1e-3;
      const straight = Math.abs(cross(direction(before, at), direction(at, after))) < 2e-3 && (at.x - before.x) * (after.x - at.x) + (at.y - before.y) * (after.y - at.y) > 0;
      if (!tiny && !straight) continue;
      points = points.filter((_, j) => j !== i);
      again = true;
      break;
    }
  }
  return points;
}

/** Contorno de lo que cumple `filled`, siguiendo las caras de los muros de esas plantas. */
function outlineOf(storeys: Storey[], filled: (x: number, y: number) => boolean): Ring[] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  let finest = 0;
  for (const { floor } of storeys) {
    const { grid } = floor.analysis.floor;
    minX = Math.min(minX, grid.originX + floor.offset.x);
    minY = Math.min(minY, grid.originY + floor.offset.y);
    maxX = Math.max(maxX, grid.originX + grid.nx * grid.cell + floor.offset.x);
    maxY = Math.max(maxY, grid.originY + grid.ny * grid.cell + floor.offset.y);
    finest = Math.max(finest, grid.cell);
  }
  if (!Number.isFinite(minX)) return [];
  const cell = Math.max(TRACE_CELL_M, finest, Math.sqrt(((maxX - minX) * (maxY - minY)) / MAX_CELLS));
  const nx = Math.ceil((maxX - minX) / cell);
  const ny = Math.ceil((maxY - minY) / cell);
  const faces = storeys.flatMap(facesOf);
  const rings: Ring[] = [];
  // Las casillas van de abajo arriba, como el plano: lo marcado queda a la izquierda.
  for (const loop of traceOutlines(nx, ny, (ix, iy) => filled(minX + (ix + 0.5) * cell, minY + (iy + 0.5) * cell))) {
    const rough = simplifyLoop(loop, SMOOTH_CELLS).map(([x, y]) => ({ x: minX + x * cell, y: minY + y * cell }));
    if (rough.length < 3) continue;
    const area = ringArea(rough);
    if (Math.abs(area) < (area > 0 ? cell * cell * 4 : MIN_VOID_M2)) continue;
    const exact = snapRing(shortenSteps(rough), faces, cell * SNAP_CELLS);
    // Si al ajustarlo ha cambiado de forma, vale más el de las casillas.
    const good = exact.length >= 3 && Math.abs(ringArea(exact) - area) < Math.abs(area) * 0.06 + 0.1;
    rings.push(good ? exact : rough);
  }
  return rings;
}

/** Sin los lados de un par de centímetros que deja la cuadrícula. */
function shortenSteps(ring: Ring): Ring {
  const kept = ring.filter((at, i) => {
    const next = ring[(i + 1) % ring.length];
    return Math.hypot(next.x - at.x, next.y - at.y) >= MIN_EDGE_M;
  });
  return kept.length >= 3 ? kept : ring;
}

// ---------------------------------------------------------------------------
// Fachadas y petos
// ---------------------------------------------------------------------------

/** Paños de fachada de un contorno, cada uno con sus huecos. */
function panelsOf(rings: Ring[], { floor, scene }: Storey, outdoors: ReadonlySet<number>): FacadePanel[] {
  const panels: FacadePanel[] = [];
  for (const ring of rings) {
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-3) return;
      const u = direction(a, b);
      panels.push({ a, b, outward: { x: u.y, y: -u.x }, holes: [] });
    });
  }
  const street = (room: number) => room === 0 || outdoors.has(room);
  for (const opening of scene.openings) {
    const [ahead, behind] = opening.rooms;
    if (street(ahead) === street(behind) && !(opening.facade && ahead !== behind)) continue;
    const at = { x: (opening.a.x + opening.b.x) / 2 + floor.offset.x, y: (opening.a.y + opening.b.y) / 2 + floor.offset.y };
    const along = { x: (opening.b.x - opening.a.x) / opening.widthM, y: (opening.b.y - opening.a.y) / opening.widthM };
    let best: { panel: FacadePanel; hole: FacadeHole; miss: number } | null = null;
    for (const panel of panels) {
      const { a, b, outward } = panel;
      const u = { x: -outward.y, y: outward.x };
      if (Math.abs(u.x * along.x + u.y * along.y) < 0.97) continue;
      // La calle tiene que quedar de este lado del hueco.
      const facing = -(opening.normal.x * outward.x + opening.normal.y * outward.y);
      if (street(behind) !== street(ahead) && (street(behind) ? facing : -facing) < 0.9) continue;
      const depth = -((at.x - a.x) * outward.x + (at.y - a.y) * outward.y);
      if (depth > opening.thicknessM / 2 + HOLE_DEPTH_M.ahead + 0.02 && depth > HOLE_DEPTH_M.behind) continue;
      if (depth < -HOLE_DEPTH_M.ahead) continue;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const centre = (at.x - a.x) * u.x + (at.y - a.y) * u.y;
      const from = Math.max(HOLE_MARGIN_M, centre - opening.widthM / 2);
      const to = Math.min(length - HOLE_MARGIN_M, centre + opening.widthM / 2);
      if (to - from < Math.max(MIN_HOLE_M, opening.widthM * 0.6)) continue;
      const miss = Math.abs(depth - opening.thicknessM / 2);
      if (!best || miss < best.miss) best = { panel, hole: { opening, from, to, axisM: Math.max(0, depth) }, miss };
    }
    if (best) best.panel.holes.push(best.hole);
  }
  for (const panel of panels) {
    // Dos huecos que se pisan (la misma ventana leída dos veces): el más ancho.
    const kept: FacadeHole[] = [];
    for (const hole of panel.holes.sort((one, other) => other.to - other.from - (one.to - one.from))) {
      if (kept.every((item) => hole.to < item.from - 0.02 || hole.from > item.to + 0.02)) kept.push(hole);
    }
    panel.holes = kept.sort((one, other) => one.from - other.from);
  }
  return panels;
}

/** Trozos de un contorno que cumplen `wanted` mirando un poco hacia dentro. Uno entero sale cerrado. */
function runsAlong(ring: Ring, wanted: (at: Point2) => boolean): Point2[][] {
  const pieces: Array<{ a: Point2; b: Point2; on: boolean }> = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-4) return;
    const u = direction(a, b);
    const steps = Math.max(1, Math.round(length / EDGE_STEP_M));
    const at = (s: number): Point2 => (s <= 0 ? a : s >= length ? b : { x: a.x + u.x * s, y: a.y + u.y * s });
    const states = Array.from({ length: steps }, (_, k) => {
      const s = ((k + 0.5) / steps) * length;
      return wanted({ x: a.x + u.x * s - u.y * EDGE_PROBE_M, y: a.y + u.y * s + u.x * EDGE_PROBE_M });
    });
    // Junto a una esquina, la muestra puede caer en el muro de la otra cara: manda la de al lado.
    const near = Math.ceil(EDGE_PROBE_M / (length / steps)) + 1;
    if (steps > near * 3) {
      for (let k = 0; k < near; k++) {
        states[k] = states[near];
        states[steps - 1 - k] = states[steps - 1 - near];
      }
    }
    let start = 0;
    for (let k = 1; k <= steps; k++) {
      if (k < steps && states[k] === states[start]) continue;
      pieces.push({ a: at((start / steps) * length), b: at((k / steps) * length), on: states[start] });
      start = k;
    }
  });
  if (pieces.length === 0) return [];
  if (pieces.every((piece) => piece.on)) return [[...ring, ring[0]]];
  // Se empieza por uno que no, para no partir por la mitad el que pasa por el principio.
  const first = pieces.findIndex((piece) => !piece.on);
  const lines: Point2[][] = [];
  let line: Point2[] | null = null;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[(first + i) % pieces.length];
    if (!piece.on) {
      line = null;
      continue;
    }
    if (!line) {
      line = [piece.a];
      lines.push(line);
    }
    line.push(piece.b);
  }
  const lengthOf = (points: Point2[]) => points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - points[i].x, point.y - points[i].y), 0);
  return lines.filter((points) => lengthOf(points) >= MIN_PARAPET_M);
}

// ---------------------------------------------------------------------------
// La envolvente
// ---------------------------------------------------------------------------

/**
 * Envolvente de una planta. `below`: la que tiene justo debajo, si la hay. `ground`:
 * `true` si pisa la calle o está bajo ella (ahí lo que sobresale de la planta de
 * abajo es la calle, no una terraza).
 */
export function storeyShape(storey: Storey, below: Storey | null, ground: boolean): StoreyShape {
  const cells = cellsOf(storey);
  const under = below ? cellsOf(below) : null;
  const deck = outlineOf(below ? [storey, below] : [storey], (x, y) => hasDeck(cells, under, x, y));
  const covered = outlineOf([storey], (x, y) => isCovered(cells, x, y));
  const inFloor = (at: Point2): boolean => {
    const cell = cellAt(cells, at.x, at.y);
    return cell >= 0 && cells.map.inside[cell] === 1;
  };
  return {
    deck,
    covered,
    facade: panelsOf(covered, storey, openAirRooms(storey.floor.analysis.rooms)),
    parapets: deck.flatMap((ring) => runsAlong(ring, (at) => !isCovered(cells, at.x, at.y) && (!ground || inFloor(at)))),
  };
}
