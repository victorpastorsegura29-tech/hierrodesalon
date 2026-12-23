// Sitio para los muebles de una estancia: qué trozos de suelo están libres, qué
// paredes hay y por dónde se pasa. Lo usa `mobiliario.ts`, que decide qué mueble
// va en cada estancia; aquí solo se sabe si cabe.
//
// Cada estancia se mira en sus propios ejes (p, q), girados con sus paredes, así
// que una casa dibujada en diagonal se amuebla igual que una recta. El suelo se
// reparte en casillas de 5 cm; los muebles se apoyan en la cara exacta del muro.

import type { PlanAnalysis } from "./analizar";
import type { PointKind } from "./clasificar";
import type { Point2 } from "./dxf";
import type { FloorMap, Room } from "./estancias";
import type { PlanScene, PointScene } from "./escena";

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

const CELL_M = 0.05;
/** Ancho del paso que tiene que quedar entre los muebles, en casillas a cada lado. */
const WALK_CELLS = 5;
/** Lo que se deja libre delante de una puerta por la que se pasa. */
const DOOR_CLEAR_M = 0.65;
/** Delante de una ventana no va nada más alto que el antepecho. */
const WINDOW_CLEAR_M = 0.32;
/** Delante de un cuadro y de un interruptor, nada. */
const PANEL_CLEAR_M = { side: 0.4, front: 0.9 };
const SWITCH_CLEAR_M = { side: 0.16, front: 0.5 };
/** Delante de un enchufe o una toma, nada alto que la tape. */
const OUTLET_CLEAR_M = { side: 0.1, front: 0.3 };
/** Y debajo de una máquina de aire, tampoco. */
const AIR_CLEAR_M = { side: 0.55, front: 0.35 };
/** Lo más alto que puede ser un mueble «bajo»: cabe debajo de cualquier ventana. */
export const LOW_FURNITURE_M = 0.92;
/** Hasta cuánto pueden entrar un mueble en un muro o dos muebles entre sí: el redondeo. */
const TOUCH_M = 0.012;

/** Marcas de cada casilla. */
const FULL = 1;
const PASS = 2;
const USE = 4;
const LOW = 8;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Rectángulo en los ejes de la estancia. */
export interface Rect {
  p0: number;
  q0: number;
  p1: number;
  q1: number;
}

/** Hacia dónde mira una pared o un mueble, en cuartos de vuelta: 0 = +p, 1 = +q, 2 = −p, 3 = −q. */
export type Turn = 0 | 1 | 2 | 3;

export interface BackWall {
  turn: Turn;
  /** Sitio de la pared en la dirección en la que mira. */
  at: number;
  /** Tramo que ocupa a lo largo. */
  from: number;
  to: number;
  /** Trozos de la pared y hasta qué altura hay pared (en una ventana, la del antepecho). */
  parts: Array<{ from: number; to: number; topM: number }>;
}

/** Mecanismo o aparato de la estancia, visto en sus ejes. */
export interface RoomPoint {
  id: number;
  kind: PointKind;
  block: string | null;
  /** Pared en la que está y sitio a lo largo de ella, o `null` si no está en una pared recta. */
  wall: BackWall | null;
  along: number;
  p: number;
  q: number;
  h: number;
}

/** Suelo que hace falta delante de un mueble para usarlo. */
export interface UseZone extends Rect {
  /** Sitio al que hay que poder llegar andando: su centro, otro punto o ninguno (`null`). */
  reach?: Gate | null;
}

/** Punto por el que se pasa. */
interface Gate {
  p: number;
  q: number;
}

/** Estado del suelo, para probar un arreglo y volver atrás. */
export interface SpaceState {
  marks: Uint8Array;
  spots: number;
  solids: number;
}

const turned = (x: number, y: number): Turn => (Math.abs(x) > Math.abs(y) ? (x > 0 ? 0 : 2) : y > 0 ? 1 : 3);

/** Vector hacia el que mira cada giro, en los ejes de la estancia. */
export const TURN_VECTOR: Record<Turn, Point2> = { 0: { x: 1, y: 0 }, 1: { x: 0, y: 1 }, 2: { x: -1, y: 0 }, 3: { x: 0, y: -1 } };

export const opposite = (turn: Turn): Turn => ((turn + 2) % 4) as Turn;

/** Rectángulo pegado a una pared: de `s` a `s + width` a lo largo, y de `gap` a `gap + depth` hacia la estancia. */
export function against(wall: Pick<BackWall, "turn" | "at">, s: number, width: number, depth: number, gap = 0): Rect {
  const near = wall.turn < 2 ? wall.at + gap : wall.at - gap - depth;
  return wall.turn % 2 === 0 ? { p0: near, p1: near + depth, q0: s, q1: s + width } : { q0: near, q1: near + depth, p0: s, p1: s + width };
}

export const grow = (rect: Rect, by: number): Rect => ({ p0: rect.p0 - by, q0: rect.q0 - by, p1: rect.p1 + by, q1: rect.q1 + by });

export const overlaps = (a: Rect, b: Rect, slack = 0.005): boolean => a.p0 < b.p1 - slack && b.p0 < a.p1 - slack && a.q0 < b.q1 - slack && b.q0 < a.q1 - slack;

// ---------------------------------------------------------------------------
// Caras de cada estancia
// ---------------------------------------------------------------------------

interface RoomFace {
  a: Point2;
  b: Point2;
  /** Hacia la estancia. */
  n: Point2;
}

function roomAt(floor: FloorMap, x: number, y: number): number {
  const { grid } = floor;
  const ix = Math.floor((x - grid.originX) / grid.cell);
  const iy = Math.floor((y - grid.originY) / grid.cell);
  return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? floor.roomIds[iy * grid.nx + ix] : 0;
}

/** Trozos de muro que dan a cada estancia. */
export function facesByRoom(analysis: PlanAnalysis, scene: PlanScene): Map<number, RoomFace[]> {
  const byRoom = new Map<number, RoomFace[]>();
  const floor = analysis.floor;
  const reach = Math.max(0.06, 2 * floor.grid.cell);
  const step = 0.1;
  for (const face of scene.faces) {
    if (face.fromM > 0 || face.side === "none") continue;
    const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y);
    if (length < 0.05) continue;
    const u = { x: (face.b.x - face.a.x) / length, y: (face.b.y - face.a.y) / length };
    for (const sign of face.side === "both" ? [1, -1] : [face.side === "left" ? 1 : -1]) {
      const n = { x: -u.y * sign, y: u.x * sign };
      const count = Math.max(1, Math.round(length / step));
      const at = (s: number): Point2 => ({ x: face.a.x + u.x * s, y: face.a.y + u.y * s });
      let start = 0;
      let current = -1;
      const close = (end: number) => {
        if (current <= 0 || end - start < 0.02) return;
        const list = byRoom.get(current) ?? [];
        list.push({ a: at(start), b: at(end), n });
        byRoom.set(current, list);
      };
      for (let i = 0; i < count; i++) {
        const middle = at(((i + 0.5) / count) * length);
        const room = roomAt(floor, middle.x + n.x * reach, middle.y + n.y * reach);
        if (room === current) continue;
        close((i / count) * length);
        start = (i / count) * length;
        current = room;
      }
      close(length);
    }
  }
  return byRoom;
}

// ---------------------------------------------------------------------------
// Estancia
// ---------------------------------------------------------------------------

export class RoomSpace {
  readonly room: Room;
  readonly areaM2: number;
  readonly ceilingM: number;
  /** Paredes rectas en las que se puede apoyar un mueble. */
  readonly walls: BackWall[] = [];
  readonly points: RoomPoint[] = [];
  /** Puertas y pasos, un poco dentro de la estancia. */
  readonly gates: Gate[] = [];
  /** Ventanas: pared y tramo. */
  readonly windows: Array<{ wall: BackWall | null; from: number; to: number; p: number; q: number; sillM: number }> = [];
  /** Tamaño en sus ejes. */
  readonly size: { p: number; q: number };
  readonly min: { p: number; q: number };
  private readonly u: Point2;
  private readonly nx: number;
  private readonly ny: number;
  private readonly inside: Uint8Array;
  private readonly marks: Uint8Array;
  private sums: { low: Int32Array; tall: Int32Array; solid: Int32Array; out: Int32Array } | null = null;
  /** Muebles puestos, con su sitio exacto. */
  private readonly solids: Rect[] = [];
  /** Lo que se mete un mueble en las casillas del muro sin que cuente (lo que mide una casilla del plano). */
  private readonly margin: number;
  /** Puertas a las que se llega con la estancia vacía. */
  private reachable: Gate[] | null = null;
  /** Suelo delante de cada ventana, y de cada interruptor y cuadro, con su medida exacta: las casillas dejarían pasar el canto de un armario. */
  private readonly windowFronts: Rect[] = [];
  private readonly handFronts: Rect[] = [];
  /** Sitios a los que hay que seguir llegando. */
  private readonly spots: Gate[] = [];

  constructor(analysis: PlanAnalysis, scene: PlanScene, room: Room, faces: RoomFace[]) {
    this.room = room;
    this.areaM2 = room.areaM2;
    this.ceilingM = scene.ceilingM;
    this.margin = 0.012 + 1.2 * analysis.floor.grid.cell;

    // Ejes: los de la mayoría de sus paredes (módulo un cuarto de vuelta).
    let c4 = 0;
    let s4 = 0;
    for (const face of faces) {
      const dx = face.b.x - face.a.x;
      const dy = face.b.y - face.a.y;
      const angle = 4 * Math.atan2(dy, dx);
      const length = Math.hypot(dx, dy);
      c4 += Math.cos(angle) * length;
      s4 += Math.sin(angle) * length;
    }
    let angle = c4 === 0 && s4 === 0 ? 0 : Math.atan2(s4, c4) / 4;
    if (Math.abs(angle) < 0.002) angle = 0;
    this.u = { x: Math.cos(angle), y: Math.sin(angle) };

    // Casillas de dentro de la estancia.
    const { grid, roomIds } = analysis.floor;
    const first = { x: Math.max(0, Math.floor((room.min.x - grid.originX) / grid.cell) - 1), y: Math.max(0, Math.floor((room.min.y - grid.originY) / grid.cell) - 1) };
    const last = { x: Math.min(grid.nx - 1, Math.ceil((room.max.x - grid.originX) / grid.cell) + 1), y: Math.min(grid.ny - 1, Math.ceil((room.max.y - grid.originY) / grid.cell) + 1) };
    const box = { p0: Infinity, q0: Infinity, p1: -Infinity, q1: -Infinity };
    const stride = Math.max(1, Math.round(0.04 / grid.cell));
    for (let iy = first.y; iy <= last.y; iy += stride) {
      for (let ix = first.x; ix <= last.x; ix += stride) {
        if (roomIds[iy * grid.nx + ix] !== room.id) continue;
        const local = this.toLocal({ x: grid.originX + (ix + 0.5) * grid.cell, y: grid.originY + (iy + 0.5) * grid.cell });
        box.p0 = Math.min(box.p0, local.x);
        box.q0 = Math.min(box.q0, local.y);
        box.p1 = Math.max(box.p1, local.x);
        box.q1 = Math.max(box.q1, local.y);
      }
    }
    if (!Number.isFinite(box.p0)) Object.assign(box, { p0: 0, q0: 0, p1: 0, q1: 0 });
    this.min = { p: box.p0 - 2 * CELL_M, q: box.q0 - 2 * CELL_M };
    this.size = { p: box.p1 - box.p0, q: box.q1 - box.q0 };
    this.nx = Math.ceil(this.size.p / CELL_M) + 4;
    this.ny = Math.ceil(this.size.q / CELL_M) + 4;
    this.inside = new Uint8Array(this.nx * this.ny);
    this.marks = new Uint8Array(this.nx * this.ny);
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const at = this.toPlan(this.min.p + (i + 0.5) * CELL_M, this.min.q + (j + 0.5) * CELL_M);
        if (roomAt(analysis.floor, at.x, at.y) === room.id) this.inside[j * this.nx + i] = 1;
      }
    }

    this.buildWalls(scene, faces);
    this.buildPoints(analysis, scene);
    this.clearOpenings(scene);
    this.clearPoints();
  }

  // ----- Ejes -----

  /** Punto o vector del plano en los ejes de la estancia. */
  toLocal(point: Point2): Point2 {
    return { x: point.x * this.u.x + point.y * this.u.y, y: -point.x * this.u.y + point.y * this.u.x };
  }

  /** Punto de la estancia en el plano. */
  toPlan(p: number, q: number): Point2 {
    return { x: p * this.u.x - q * this.u.y, y: p * this.u.y + q * this.u.x };
  }

  /** Hacia dónde mira un giro, en el plano. */
  facing(turn: Turn): Point2 {
    const v = TURN_VECTOR[turn];
    return this.toPlan(v.x, v.y);
  }

  // ----- Paredes -----

  private buildWalls(scene: PlanScene, faces: RoomFace[]) {
    interface Part {
      turn: Turn;
      at: number;
      from: number;
      to: number;
      topM: number;
    }
    const parts: Part[] = [];
    const add = (a: Point2, b: Point2, n: Point2, topM: number) => {
      const [p, q, normal] = [this.toLocal(a), this.toLocal(b), this.toLocal(n)];
      // Solo las paredes paralelas a los ejes: en una pared torcida no se apoya nada.
      if (Math.max(Math.abs(normal.x), Math.abs(normal.y)) < 0.9994) return;
      const turn = turned(normal.x, normal.y);
      const along = turn % 2 === 0 ? [p.y, q.y] : [p.x, q.x];
      parts.push({ turn, at: turn % 2 === 0 ? (p.x + q.x) / 2 : (p.y + q.y) / 2, from: Math.min(...along), to: Math.max(...along), topM });
    };
    for (const face of faces) add(face.a, face.b, face.n, this.ceilingM);
    for (const opening of scene.openings) {
      if (opening.sillM <= 0 || !opening.rooms.includes(this.room.id)) continue;
      const sign = opening.rooms[0] === this.room.id ? 1 : -1;
      const n = { x: opening.normal.x * sign, y: opening.normal.y * sign };
      const half = opening.thicknessM / 2;
      const shift = (end: Point2): Point2 => ({ x: end.x + n.x * half, y: end.y + n.y * half });
      add(shift(opening.a), shift(opening.b), n, opening.sillM);
    }
    parts.sort((one, other) => one.turn - other.turn || one.at - other.at || one.from - other.from || one.to - other.to);
    // Junta los trozos seguidos de la misma pared.
    const lines: Part[][] = [];
    for (const part of parts) {
      const line = lines.find((list) => list[0].turn === part.turn && Math.abs(list[0].at - part.at) < 0.02);
      if (line) line.push(part);
      else lines.push([part]);
    }
    for (const line of lines) {
      line.sort((one, other) => one.from - other.from || one.to - other.to);
      let wall: BackWall | null = null;
      for (const part of line) {
        if (wall && part.from <= wall.to + 0.04) {
          wall.to = Math.max(wall.to, part.to);
          wall.parts.push({ from: part.from, to: part.to, topM: part.topM });
          // La cara más metida en la estancia es la que manda.
          wall.at = part.turn < 2 ? Math.max(wall.at, part.at) : Math.min(wall.at, part.at);
        } else {
          wall = { turn: part.turn, at: part.at, from: part.from, to: part.to, parts: [{ from: part.from, to: part.to, topM: part.topM }] };
          this.walls.push(wall);
        }
      }
    }
  }

  /** Altura de pared que hay en todo un tramo (en una ventana, la del antepecho). */
  heightOver(wall: BackWall, from: number, to: number): number {
    let height = this.ceilingM;
    for (const part of wall.parts) if (part.from < to - 0.02 && part.to > from + 0.02) height = Math.min(height, part.topM);
    return height;
  }

  /** Pared a la que mira un punto y sitio a lo largo de ella. */
  private wallNear(p: number, q: number, normal: Point2 | null): { wall: BackWall; along: number } | null {
    let best: { wall: BackWall; along: number; gap: number } | null = null;
    for (const wall of this.walls) {
      if (normal && turned(normal.x, normal.y) !== wall.turn) continue;
      const [across, along] = wall.turn % 2 === 0 ? [p, q] : [q, p];
      const gap = Math.abs(across - wall.at);
      if (gap > 0.12 || along < wall.from - 0.1 || along > wall.to + 0.1) continue;
      if (!best || gap < best.gap) best = { wall, along, gap };
    }
    return best;
  }

  // ----- Puntos y huecos -----

  private buildPoints(analysis: PlanAnalysis, scene: PlanScene) {
    const blocks = new Map(analysis.points.map((point) => [point.id, point.block]));
    const inRoom = (point: PointScene): boolean => {
      const out = point.facing ?? { x: 0, y: 0 };
      return roomAt(analysis.floor, point.position.x + out.x * 0.1, point.position.y + out.y * 0.1) === this.room.id;
    };
    for (const point of scene.points) {
      if (!inRoom(point)) continue;
      const at = this.toLocal(point.position);
      const found = point.facing ? this.wallNear(at.x, at.y, this.toLocal(point.facing)) : null;
      this.points.push({ id: point.id, kind: point.kind, block: blocks.get(point.id) ?? null, wall: found?.wall ?? null, along: found?.along ?? 0, p: at.x, q: at.y, h: point.position.h });
    }
  }

  /** Marca un rectángulo del plano: de `a` a `b` a lo largo, y de `near` a `far` en la dirección `n`. */
  private markZone(a: Point2, b: Point2, n: Point2, near: number, far: number, mark: number) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) return;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const at = this.toPlan(this.min.p + (i + 0.5) * CELL_M, this.min.q + (j + 0.5) * CELL_M);
        const along = (at.x - a.x) * u.x + (at.y - a.y) * u.y;
        const across = (at.x - a.x) * n.x + (at.y - a.y) * n.y;
        if (along >= 0 && along <= length && across >= near && across <= far) this.marks[j * this.nx + i] |= mark;
      }
    }
  }

  private clearOpenings(scene: PlanScene) {
    for (const opening of scene.openings) {
      for (const side of [0, 1] as const) {
        if (opening.rooms[side] !== this.room.id) continue;
        const n = side === 0 ? opening.normal : { x: -opening.normal.x, y: -opening.normal.y };
        const half = opening.thicknessM / 2;
        const middle = { x: (opening.a.x + opening.b.x) / 2, y: (opening.a.y + opening.b.y) / 2 };
        if (opening.kind === "window") {
          this.markZone(opening.a, opening.b, n, -half - CELL_M, half + WINDOW_CLEAR_M, LOW);
          const at = this.toLocal({ x: middle.x + n.x * half, y: middle.y + n.y * half });
          const found = this.wallNear(at.x, at.y, this.toLocal(n));
          const reach = opening.widthM / 2;
          if (found) this.windowFronts.push(against(found.wall, found.along - reach, opening.widthM, WINDOW_CLEAR_M));
          this.windows.push({ wall: found?.wall ?? null, from: (found?.along ?? 0) - reach, to: (found?.along ?? 0) + reach, p: at.x, q: at.y, sillM: opening.sillM });
          continue;
        }
        // La hoja barre hacia el lado de la normal; por el otro basta con poder pasar.
        const swing = opening.kind === "door" && side === 0 ? opening.widthM / Math.max(1, opening.leaves.length) + 0.06 : 0;
        const over = 0.04;
        const u = { x: ((opening.b.x - opening.a.x) / opening.widthM) * over, y: ((opening.b.y - opening.a.y) / opening.widthM) * over };
        this.markZone({ x: opening.a.x - u.x, y: opening.a.y - u.y }, { x: opening.b.x + u.x, y: opening.b.y + u.y }, n, -half - CELL_M, half + Math.max(DOOR_CLEAR_M, swing), PASS);
        const at = this.toLocal({ x: middle.x + n.x * (half + 0.4), y: middle.y + n.y * (half + 0.4) });
        this.gates.push({ p: at.x, q: at.y });
      }
    }
  }

  /** Marca lo que tiene que quedar libre delante de un mecanismo. */
  private clearFront(point: RoomPoint, side: number, front: number, mark: number) {
    if (!point.wall) return;
    const zone = against(point.wall, point.along - side, side * 2, front);
    this.mark(zone, mark, 0);
    if (mark === PASS) this.handFronts.push(zone);
  }

  private clearPoints() {
    for (const point of this.points) {
      if (point.kind === "panel") this.clearFront(point, PANEL_CLEAR_M.side, PANEL_CLEAR_M.front, PASS);
      else if (point.kind === "switch" || point.kind === "automation") this.clearFront(point, SWITCH_CLEAR_M.side, SWITCH_CLEAR_M.front, PASS);
      else if (point.kind === "airConditioning") this.clearFront(point, AIR_CLEAR_M.side, AIR_CLEAR_M.front, LOW);
      else if (point.kind === "socket" || point.kind === "wetSocket" || point.kind === "telecom") this.clearFront(point, OUTLET_CLEAR_M.side, OUTLET_CLEAR_M.front, LOW);
    }
  }

  // ----- Casillas -----

  /** Casillas cuyo centro cae dentro de un rectángulo, con un margen. Si es muy fino, la de en medio. */
  private cells(rect: Rect, margin: number): { i0: number; i1: number; j0: number; j1: number } {
    const range = (from: number, to: number, min: number): [number, number] => {
      const first = Math.ceil((from + margin - min) / CELL_M - 0.5);
      const last = Math.floor((to - margin - min) / CELL_M - 0.5);
      if (first <= last) return [first, last];
      const middle = Math.floor(((from + to) / 2 - min) / CELL_M);
      return [middle, middle];
    };
    const [i0, i1] = range(rect.p0, rect.p1, this.min.p);
    const [j0, j1] = range(rect.q0, rect.q1, this.min.q);
    return { i0, i1, j0, j1 };
  }

  private mark(rect: Rect, mark: number, margin = 0) {
    const { i0, i1, j0, j1 } = this.cells(rect, margin);
    for (let j = Math.max(0, j0); j <= Math.min(this.ny - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(this.nx - 1, i1); i++) this.marks[j * this.nx + i] |= mark;
    this.sums = null;
  }

  private tables() {
    if (this.sums) return this.sums;
    const { nx, ny } = this;
    const stride = nx + 1;
    const low = new Int32Array(stride * (ny + 1));
    const tall = new Int32Array(stride * (ny + 1));
    const solid = new Int32Array(stride * (ny + 1));
    const out = new Int32Array(stride * (ny + 1));
    for (let j = 0; j < ny; j++) {
      let [rowLow, rowTall, rowSolid, rowOut] = [0, 0, 0, 0];
      for (let i = 0; i < nx; i++) {
        const cell = j * nx + i;
        const mark = this.marks[cell];
        const outside = this.inside[cell] === 0;
        if (outside) rowOut++;
        if (outside || (mark & FULL) !== 0) rowSolid++;
        if (outside || (mark & (PASS | USE)) !== 0) rowLow++;
        if (outside || (mark & (PASS | USE | LOW)) !== 0) rowTall++;
        const at = (j + 1) * stride + i + 1;
        out[at] = out[at - stride] + rowOut;
        low[at] = low[at - stride] + rowLow;
        tall[at] = tall[at - stride] + rowTall;
        solid[at] = solid[at - stride] + rowSolid;
      }
    }
    this.sums = { low, tall, solid, out };
    return this.sums;
  }

  /** Cuántas casillas ocupadas hay en un rectángulo de casillas (todas, si se sale). */
  private taken(table: Int32Array, i0: number, j0: number, i1: number, j1: number): number {
    if (i1 < i0 || j1 < j0) return 0;
    if (i0 < 0 || j0 < 0 || i1 >= this.nx || j1 >= this.ny) return 1;
    const stride = this.nx + 1;
    return table[(j1 + 1) * stride + i1 + 1] - table[j0 * stride + i1 + 1] - table[(j1 + 1) * stride + i0] + table[j0 * stride + i0];
  }

  /** Si un rectángulo se mete en una pared: las casillas no llegan a esa precisión. */
  private crossesWall(rect: Rect): boolean {
    return this.walls.some((wall) => {
      const [near, far, from, to] = wall.turn % 2 === 0 ? [rect.p0, rect.p1, rect.q0, rect.q1] : [rect.q0, rect.q1, rect.p0, rect.p1];
      return wall.at > near + TOUCH_M && wall.at < far - TOUCH_M && Math.min(to, wall.to) - Math.max(from, wall.from) > 0.02;
    });
  }

  private clear(rect: Rect, table: Int32Array): boolean {
    const { i0, i1, j0, j1 } = this.cells(rect, this.margin);
    return this.taken(table, i0, j0, i1, j1) === 0 && !this.crossesWall(rect);
  }

  /** Si un mueble de esa altura cabe en ese sitio. */
  fits(rect: Rect, heightM: number): boolean {
    const tall = heightM > LOW_FURNITURE_M;
    const covers = (front: Rect) => overlaps(rect, front, TOUCH_M);
    if (this.solids.some((solid) => overlaps(rect, solid)) || this.handFronts.some(covers) || (tall && this.windowFronts.some(covers))) return false;
    return this.clear(rect, tall ? this.tables().tall : this.tables().low);
  }

  /** Si un trozo de suelo es de la estancia y no tiene muebles (aunque sea paso de una puerta). */
  open(rect: Rect): boolean {
    return !this.solids.some((solid) => overlaps(rect, solid)) && this.within(rect);
  }

  /** Si un trozo de suelo es todo de la estancia, haya o no muebles encima. */
  within(rect: Rect): boolean {
    return this.clear(rect, this.tables().out);
  }

  // ----- Paso -----

  /** Suelo al que se llega andando desde la primera puerta. */
  private flood(): Uint8Array {
    const { nx, ny } = this;
    const { solid } = this.tables();
    const seen = new Uint8Array(nx * ny);
    const walk = (i: number, j: number) => this.taken(solid, i - WALK_CELLS, j - WALK_CELLS, i + WALK_CELLS, j + WALK_CELLS) === 0;
    const stack: number[] = [];
    const push = (i: number, j: number) => {
      const cell = j * nx + i;
      if (i < 0 || j < 0 || i >= nx || j >= ny || seen[cell] === 1 || !walk(i, j)) return;
      seen[cell] = 1;
      stack.push(cell);
    };
    const start = this.gates.length > 0 ? this.gates[0] : { p: this.min.p + this.size.p / 2, q: this.min.q + this.size.q / 2 };
    const [si, sj] = [Math.floor((start.p - this.min.p) / CELL_M), Math.floor((start.q - this.min.q) / CELL_M)];
    // La casilla libre más cercana a la puerta.
    for (let ring = 0; ring <= 8 && stack.length === 0; ring++) {
      for (let j = sj - ring; j <= sj + ring; j++) for (let i = si - ring; i <= si + ring; i++) if (Math.max(Math.abs(i - si), Math.abs(j - sj)) === ring) push(i, j);
    }
    while (stack.length > 0) {
      const cell = stack.pop()!;
      const i = cell % nx;
      const j = (cell - i) / nx;
      push(i - 1, j);
      push(i + 1, j);
      push(i, j - 1);
      push(i, j + 1);
    }
    return seen;
  }

  private reaches(seen: Uint8Array, p: number, q: number): boolean {
    const [ci, cj] = [Math.floor((p - this.min.p) / CELL_M), Math.floor((q - this.min.q) / CELL_M)];
    for (let j = Math.max(0, cj - 6); j <= Math.min(this.ny - 1, cj + 6); j++) for (let i = Math.max(0, ci - 6); i <= Math.min(this.nx - 1, ci + 6); i++) if (seen[j * this.nx + i] === 1) return true;
    return false;
  }

  /**
   * Pone un grupo de muebles si se sigue pudiendo ir de una puerta a otra y
   * llegar a cada uno. `uses`: el suelo que hace falta delante de ellos.
   */
  place(rects: Rect[], uses: UseZone[] = []): boolean {
    this.reachable ??= (() => {
      const seen = this.flood();
      return this.gates.filter((gate) => this.reaches(seen, gate.p, gate.q));
    })();
    const before = this.marks.slice();
    for (const rect of rects) this.mark(rect, FULL);
    const seen = this.flood();
    const spots = uses.flatMap((use) => (use.reach === null ? [] : [use.reach ?? { p: (use.p0 + use.p1) / 2, q: (use.q0 + use.q1) / 2 }]));
    if (![...this.reachable, ...this.spots, ...spots].every((spot) => this.reaches(seen, spot.p, spot.q))) {
      this.marks.set(before);
      this.sums = null;
      return false;
    }
    for (const use of uses) this.mark(use, USE);
    this.spots.push(...spots);
    this.solids.push(...rects);
    return true;
  }

  /** Foto del suelo, para volver a ella si un arreglo no convence. */
  save(): SpaceState {
    return { marks: this.marks.slice(), spots: this.spots.length, solids: this.solids.length };
  }

  restore(state: SpaceState) {
    this.marks.set(state.marks);
    this.spots.length = state.spots;
    this.solids.length = state.solids;
    this.sums = null;
  }

  // ----- Medidas para elegir sitio -----

  /** Metros de un punto a la puerta más cercana. */
  toGate(p: number, q: number): number {
    return this.gates.reduce((best, gate) => Math.min(best, Math.hypot(gate.p - p, gate.q - q)), 99);
  }

  /** Metros a la ventana más cercana. */
  toWindow(p: number, q: number): number {
    return this.windows.reduce((best, window) => Math.min(best, Math.hypot(window.p - p, window.q - q)), 99);
  }
}
