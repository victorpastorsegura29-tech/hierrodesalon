// La obra del modelo 3D: paredes con su luz, antepechos, dinteles, ventanas,
// puertas y el suelo de cada planta, en listas de números para la tarjeta
// gráfica. Sale de la escena (`escena.ts`), de los huecos (`carpinteria.ts`) y
// de la luz (`luz.ts`); aquí no se mide nada.
//
// Las alturas y los gruesos de la carpintería son criterios de dibujo: una
// planta no dice a qué altura está una ventana ni cómo es una puerta.

import type { Opening } from "@/lib/planos/carpinteria";
import type { Segment } from "@/lib/planos/aplanar";
import type { Point2 } from "@/lib/planos/dxf";
import type { BuildingFloor } from "@/lib/planos/edificio";
import { roomIdAt, type PlanScene, type WallFace } from "@/lib/planos/escena";
import type { Light, LightBake } from "@/lib/planos/luz";
import { Assembly, Floats, Indices, roomSlot, type InstanceSet, type MeshChunk } from "./piezas";
import type { Placer } from "./datos";

/** Lo que hace falta de una planta para levantar su obra. */
export interface FloorWork {
  floor: BuildingFloor;
  floorIndex: number;
  scene: PlanScene;
  bake: LightBake;
  place: Placer;
  /** `true` en una vivienda suelta: con todo el detalle. En un edificio, más sencillo. */
  detailed: boolean;
  /** Puerta por la que se entra a cada unidad (en un edificio) o a la vivienda. */
  entrances: Segment[];
}

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Cada cuánto se mira la luz a lo largo de una pared. */
const COLUMN_M = { detailed: 0.35, simple: 0.9 };
const ROWS_M = { detailed: [0.3, 0.8, 1.3, 1.8, 2.2], simple: [0.7, 1.6] };
/** Paso con el que se mira de qué estancia es cada trozo de pared. */
const ROOM_STEP_M = 0.05;
/** Cuánto se separa de la pared el punto en el que se mira la luz. */
const LIGHT_GAP_M = 0.05;
/** Un rincón se nota a partir de esta parte (ver `LightBake.corner`). */
const CORNER_FROM = 0.45;
/** Distancia que se apunta cuando un canto de la pared no es un rincón. */
const NO_CORNER_M = 9;

export const WOOD = "#cfab7d";
const WOOD_DARK = "#8a5f3c";
const FRAME = "#dcc19b";
const METAL = "#c3c8d0";
const METAL_DARK = "#6b7280";
const WINDOW_FRAME = "#e7eaec";
const SILL_STONE = "#d8dcd9";
const GARAGE_PANEL = "#c6ccce";

const DOOR_LEAF_M = 0.04;
const HANDLE_HEIGHT_M = 1.05;
const PEEPHOLE_HEIGHT_M = 1.5;
/** Marco de una puerta: lo que entra en el hueco, lo que tapa de pared y lo que sobresale. */
const JAMB_IN_M = 0.022;
const JAMB_OVER_M = 0.05;
const JAMB_OUT_M = 0.014;
/** Ventanas: perfil del marco, perfil de la hoja y fondo. */
const WINDOW_PROFILE_M = 0.05;
const SASH_PROFILE_M = 0.042;
const WINDOW_DEPTH_M = 0.07;
const SASH_DEPTH_M = 0.045;

/** Tipos de cara: 0 da a una estancia, 1 se ve solo por delante, 2 no da a ninguna estancia. */
const ONE_ROOM = 0;
const FRONT_ONLY = 1;
const NO_ROOM = 2;
/** Acabado: 0 seca (con rodapié), 1 alicatada, 2 lisa, 3 muro cortado. */
const DRY = 0;
const TILED = 1;
const PLAIN = 2;
const SECTION = 3;
/** Hasta qué grueso de muro se tapa su corte. */
const SECTION_MAX_M = 0.6;

// ---------------------------------------------------------------------------
// Paredes
// ---------------------------------------------------------------------------

/** Malla de las paredes: cada vértice lleva su luz, su sitio en la pared y su acabado. */
class WallMesh {
  private positions = new Floats(8192);
  private normals = new Floats(8192);
  private walls = new Floats(8192);
  private lights = new Floats(8192);
  private floors = new Floats(4096);
  private index = new Indices();
  private count = 0;
  constructor(private floorIndex: number) {}

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, wall: [number, number, number, number], light: Light, room: number, look: number): number {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.walls.push(...wall);
    this.lights.push(light.day, light.lamp, roomSlot(room), look);
    this.floors.push(this.floorIndex);
    return this.count++;
  }

  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c);
  }

  done(): MeshChunk {
    return {
      count: this.count,
      attributes: { position: this.positions.done(), normal: this.normals.done(), aWall: this.walls.done(), aLight: this.lights.done(), aFloor: this.floors.done() },
      index: this.index.done(),
    };
  }
}

interface FaceLook {
  kind: number;
  /** Acabado fijo; si no se dice, el de la estancia a la que da. */
  style?: number;
  /** Luz fija, en caras que caen dentro del grueso del muro y no dan a ninguna estancia. */
  light?: { room: number; day: number; lamp: number };
}

/**
 * Alturas a las que se parten todas las paredes de la planta: las mismas en
 * todas, con las de los dinteles y los antepechos. Si cada una se partiera por
 * donde quisiera, en las esquinas quedarían rendijas de un píxel.
 */
function levelsOf(scene: PlanScene, detailed: boolean): number[] {
  const exact = [...new Set([0, scene.ceilingM, ...scene.faces.flatMap((face) => [face.fromM, face.toM]), ...scene.openings.flatMap((opening) => [opening.sillM, opening.topM])])];
  const free = (detailed ? ROWS_M.detailed : ROWS_M.simple).filter((h) => h < scene.ceilingM && exact.every((level) => Math.abs(level - h) > 0.16));
  return [...exact, ...free].filter((h) => h >= 0 && h <= scene.ceilingM).sort((a, b) => a - b);
}

/** Levanta la cara de una pared que mira a la izquierda (+1) o a la derecha (−1) de `a` → `b`. */
function raise(work: FloorWork, mesh: WallMesh, levels: readonly number[], a: Point2, b: Point2, sign: 1 | -1, fromM: number, toM: number, look: FaceLook) {
  const { scene, bake, place, floor } = work;
  const map = floor.analysis.floor;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6 || toM - fromM < 1e-6) return;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const nx = -uy * sign;
  const ny = ux * sign;
  const roomTypes = wetRoomsOf(floor);

  // De qué estancia es cada trozo: una pared puede pasar por delante de varias.
  const runs: Array<{ from: number; to: number; room: number }> = [];
  if (look.kind === NO_ROOM || look.light) runs.push({ from: 0, to: length, room: look.light?.room ?? 0 });
  else {
    const steps = Math.max(1, Math.round(length / ROOM_STEP_M));
    for (let i = 0; i < steps; i++) {
      const s = ((i + 0.5) / steps) * length;
      const x = a.x + ux * s;
      const y = a.y + uy * s;
      const room = roomIdAt(map, x + nx * 0.06, y + ny * 0.06) || roomIdAt(map, x + nx * 0.11, y + ny * 0.11);
      const last = runs[runs.length - 1];
      if (last && (last.room === room || room === 0)) last.to = ((i + 1) / steps) * length;
      else if (last && last.room === 0) {
        last.room = room;
        last.to = ((i + 1) / steps) * length;
      } else runs.push({ from: (i / steps) * length, to: ((i + 1) / steps) * length, room });
    }
  }

  const rows = [fromM, ...levels.filter((h) => h > fromM + 1e-4 && h < toM - 1e-4), toM];
  const lit = rows.map((h) => Math.min(Math.max(h, 0.05), scene.ceilingM - 0.05));
  const columnM = work.detailed ? COLUMN_M.detailed : COLUMN_M.simple;
  for (const run of runs) {
    const wide = run.to - run.from;
    const columns = look.kind === NO_ROOM || look.light ? 1 : Math.max(1, Math.ceil(wide / columnM));
    const style = look.style ?? (look.kind === NO_ROOM ? PLAIN : roomTypes.has(run.room) ? TILED : DRY);
    const at = (s: number): Point2 => ({ x: a.x + ux * s, y: a.y + uy * s });
    // Rincones en las puntas: ahí la pared se oscurece un poco.
    const cornerAt = (s: number) => {
      const p = at(s);
      return look.kind !== NO_ROOM && bake.corner(p.x + nx * 0.05, p.y + ny * 0.05) > CORNER_FROM;
    };
    const startCorner = cornerAt(Math.min(run.from + 0.05, run.to));
    const endCorner = cornerAt(Math.max(run.to - 0.05, run.from));
    const code = look.kind + 4 * style;
    let previous: number[] = [];
    for (let column = 0; column <= columns; column++) {
      const s = run.from + (wide * column) / columns;
      const p = at(s);
      const inner = at(Math.min(Math.max(s, run.from + Math.min(0.06, wide / 2)), run.to - Math.min(0.06, wide / 2)));
      const lights = look.light ? rows.map(() => look.light!) : run.room === 0 ? null : bake.wall(run.room, inner.x + nx * LIGHT_GAP_M, inner.y + ny * LIGHT_GAP_M, lit, nx, ny);
      const ids = rows.map((h, row) =>
        mesh.vertex(
          place.x(p.x),
          place.y(h),
          place.z(p.y),
          nx,
          0,
          -ny,
          [startCorner ? s - run.from : NO_CORNER_M, h, endCorner ? run.to - s : NO_CORNER_M, scene.ceilingM - h],
          lights ? lights[row] : { day: 0.6, lamp: 0 },
          run.room,
          code,
        ),
      );
      for (let row = 0; column > 0 && row + 1 < rows.length; row++) {
        const [a0, a1, b0, b1] = [previous[row], previous[row + 1], ids[row], ids[row + 1]];
        if (sign > 0) {
          mesh.triangle(a0, b1, b0);
          mesh.triangle(a0, a1, b1);
        } else {
          mesh.triangle(a0, b0, b1);
          mesh.triangle(a0, b1, a1);
        }
      }
      previous = ids;
    }
  }
}

const wetCache = new WeakMap<object, Set<number>>();
/** Estancias alicatadas: baños y cocinas. */
function wetRoomsOf(floor: BuildingFloor): Set<number> {
  let wet = wetCache.get(floor.analysis);
  if (!wet) {
    wet = new Set(floor.analysis.rooms.filter((room) => room.type === "bathroom" || room.type === "kitchen").map((room) => room.id));
    wetCache.set(floor.analysis, wet);
  }
  return wet;
}

/** Vector a lo largo de un hueco, de `a` a `b`. */
const alongOf = (opening: Opening): Point2 => ({ x: (opening.b.x - opening.a.x) / opening.widthM, y: (opening.b.y - opening.a.y) / opening.widthM });

/** Cara de abajo del dintel de un hueco, partida como el dintel. */
function soffit(work: FloorWork, mesh: WallMesh, opening: Opening, corner: (point: Point2) => Point2) {
  if (opening.thicknessM < 0.03 || opening.topM >= work.scene.ceilingM - 1e-6) return;
  const { place, bake } = work;
  const half = opening.thicknessM / 2;
  const room = opening.rooms[0] || opening.rooms[1];
  const out = (half + 0.1) * (opening.rooms[0] ? 1 : -1);
  const light = bake.around(room, (opening.a.x + opening.b.x) / 2 + opening.normal.x * out, (opening.a.y + opening.b.y) / 2 + opening.normal.y * out, opening.topM);
  const tone = { day: light.day * 0.85, lamp: light.lamp * 0.6 };
  const columns = Math.max(1, Math.ceil(opening.widthM / (work.detailed ? COLUMN_M.detailed : COLUMN_M.simple)));
  // Hacia abajo: el sentido depende de a qué lado queda la normal.
  const u = alongOf(opening);
  const left = -u.y * opening.normal.x + u.x * opening.normal.y > 0;
  const edges = [1, -1].map((side) => [opening.a, opening.b].map((end) => corner({ x: end.x + opening.normal.x * half * side, y: end.y + opening.normal.y * half * side })));
  let previous: [number, number] | null = null;
  for (let column = 0; column <= columns; column++) {
    const t = column / columns;
    const ids = edges.map(([from, to]) => {
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      return mesh.vertex(place.x(x), place.y(opening.topM), place.z(y), 0, -1, 0, [NO_CORNER_M, opening.topM, NO_CORNER_M, 1], tone, room, FRONT_ONLY + 4 * PLAIN);
    }) as [number, number];
    if (previous) {
      const ring = [previous[0], ids[0], ids[1], previous[1]];
      if (!left) ring.reverse();
      mesh.triangle(ring[0], ring[1], ring[2]);
      mesh.triangle(ring[0], ring[2], ring[3]);
    }
    previous = ids;
  }
}

/** Costados de un hueco: las dos testas del muro. */
function revealsOf(opening: Opening): Segment[] {
  const half = opening.thicknessM / 2;
  const across = (end: Point2): Segment => ({
    a: { x: end.x - opening.normal.x * half, y: end.y - opening.normal.y * half },
    b: { x: end.x + opening.normal.x * half, y: end.y + opening.normal.y * half },
  });
  return [across(opening.a), across(opening.b)];
}

/** Caras del antepecho de una ventana: la de la estancia y la de la calle (o la de la terraza a la que da). */
function parapetsOf(opening: Opening): WallFace[] {
  if (opening.sillM <= 0) return [];
  const half = opening.thicknessM / 2;
  const shift = (side: number): Segment => ({
    a: { x: opening.a.x + opening.normal.x * half * side, y: opening.a.y + opening.normal.y * half * side },
    b: { x: opening.b.x + opening.normal.x * half * side, y: opening.b.y + opening.normal.y * half * side },
  });
  const u = alongOf(opening);
  const roomOnLeft = -u.y * opening.normal.x + u.x * opening.normal.y > 0;
  const inner: WallFace = { ...shift(1), side: roomOnLeft ? "left" : "right", fromM: 0, toM: opening.sillM };
  if (half < 0.01) return [inner];
  return [inner, { ...shift(-1), side: opening.rooms[1] === 0 ? "none" : roomOnLeft ? "right" : "left", fromM: 0, toM: opening.sillM }];
}

const middleOf = (segment: Segment): Point2 => ({ x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 });

/** Hasta dónde se corre la punta de un remate para que acabe justo en la punta de su muro. */
const SNAP_M = 0.03;

/**
 * Lleva un punto a la punta de muro más cercana. Los dinteles, los antepechos y
 * las testas salen del hueco, que se mide con un margen de milímetros: sin esto
 * quedaría una rendija entre ellos y la pared.
 */
function wallCorners(scene: PlanScene): (point: Point2) => Point2 {
  const cell = (value: number) => Math.floor(value / SNAP_M);
  const near = new Map<string, Point2[]>();
  for (const face of scene.faces) {
    if (face.fromM > 0) continue;
    for (const end of [face.a, face.b]) {
      const key = `${cell(end.x)}|${cell(end.y)}`;
      const list = near.get(key);
      if (list) list.push(end);
      else near.set(key, [end]);
    }
  }
  return (point) => {
    let best = point;
    let gap = SNAP_M;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const end of near.get(`${cell(point.x) + dx}|${cell(point.y) + dy}`) ?? []) {
          const distance = Math.hypot(end.x - point.x, end.y - point.y);
          if (distance >= gap) continue;
          gap = distance;
          best = end;
        }
      }
    }
    return best;
  };
}

/** Todas las caras macizas de la planta: las de la escena (sin las repetidas) y los antepechos. */
export function solidFaces(scene: PlanScene, corner = wallCorners(scene)): WallFace[] {
  const seen = new Set<string>();
  const mm = (value: number) => Math.round(value * 1000);
  const fit = (face: WallFace): WallFace => ({ ...face, a: corner(face.a), b: corner(face.b) });
  const faces = scene.faces.map((face) => (face.fromM > 0 ? fit(face) : face));
  const once = faces.filter((face) => {
    // Un dintel sale dos veces cuando su hueco se cierra por las dos caras del muro.
    const flip = mm(face.a.x) > mm(face.b.x) || (mm(face.a.x) === mm(face.b.x) && mm(face.a.y) > mm(face.b.y));
    const [a, b] = flip ? [face.b, face.a] : [face.a, face.b];
    const side = flip && face.side === "left" ? "right" : flip && face.side === "right" ? "left" : face.side;
    const key = [mm(a.x), mm(a.y), mm(b.x), mm(b.y), mm(face.fromM), mm(face.toM), side].join();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...once, ...scene.openings.flatMap(parapetsOf).map(fit)];
}

/** Corte de un muro: su tira en planta, hacia dónde mira y, en una esquina, la cara que tiene que verse para que se vea él. */
export interface SectionCap {
  a: Point2;
  b: Point2;
  outward: Point2;
  beside: Point2 | null;
}

/**
 * Cortes que quedan a la vista al quitar el muro de delante. Desde fuera, los
 * muros que dan la espalda no se pintan, y sin esto los tabiques que llegan a
 * ellos se verían huecos. Hay uno donde un tabique llega a otro muro (la cara
 * de la estancia se interrumpe y sigue en la de al lado) y otro en cada
 * esquina, en la prolongación de la cara de la estancia.
 */
export function sectionCaps(scene: PlanScene): SectionCap[] {
  interface Side {
    a: Point2;
    b: Point2;
    u: Point2;
    /** Hacia la estancia. */
    n: Point2;
  }
  const sides: Side[] = [];
  const lines: Side[] = [];
  for (const face of scene.faces) {
    if (face.fromM > 0) continue;
    const [a, b] = face.side === "right" ? [face.b, face.a] : [face.a, face.b];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-3) continue;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const line = { a, b, u, n: { x: -u.y, y: u.x } };
    lines.push(line);
    if (face.side === "left" || face.side === "right") sides.push(line);
  }
  const inOpening = (point: Point2): boolean =>
    scene.openings.some((opening) => Math.hypot((opening.a.x + opening.b.x) / 2 - point.x, (opening.a.y + opening.b.y) / 2 - point.y) < opening.widthM / 2);
  const caps: SectionCap[] = [];
  for (const side of sides) {
    for (const [end, sign] of [
      [side.b, 1],
      [side.a, -1],
    ] as const) {
      const d = { x: side.u.x * sign, y: side.u.y * sign };
      const outward = { x: -side.n.x, y: -side.n.y };
      const ahead = (point: Point2) => (point.x - end.x) * d.x + (point.y - end.y) * d.y;
      const aside = (point: Point2) => Math.abs((point.x - end.x) * side.n.x + (point.y - end.y) * side.n.y);
      // La cara sigue más allá, en la estancia de al lado: en medio llega un tabique.
      let next: Point2 | null = null;
      for (const other of sides) {
        if (other === side || other.n.x * side.n.x + other.n.y * side.n.y < 0.999) continue;
        const near = sign > 0 ? other.a : other.b;
        const gap = ahead(near);
        if (gap > 0.02 && gap < SECTION_MAX_M && aside(near) < 0.012 && (!next || gap < ahead(next))) next = near;
      }
      if (next) {
        if (sign > 0 && !inOpening({ x: (end.x + next.x) / 2, y: (end.y + next.y) / 2 })) caps.push({ a: end, b: next, outward, beside: null });
        continue;
      }
      // Esquina de la estancia: el muro que la cierra se corta en la prolongación de esta cara.
      const corner = sides.find((other) => other.n.x * d.x + other.n.y * d.y < -0.9 && Math.min(Math.hypot(other.a.x - end.x, other.a.y - end.y), Math.hypot(other.b.x - end.x, other.b.y - end.y)) < 0.015);
      if (!corner) continue;
      let depth = SECTION_MAX_M;
      for (const other of lines) {
        const across = other.u.x * d.y - other.u.y * d.x;
        if (Math.abs(across) < 0.9) continue;
        // Dónde corta la prolongación a la otra cara del muro.
        const reach = ((other.a.x - end.x) * other.u.y - (other.a.y - end.y) * other.u.x) / (d.x * other.u.y - d.y * other.u.x);
        if (reach < 0.02 || reach >= depth) continue;
        const along = (end.x + d.x * reach - other.a.x) * other.u.x + (end.y + d.y * reach - other.a.y) * other.u.y;
        if (along >= -0.02 && along <= Math.hypot(other.b.x - other.a.x, other.b.y - other.a.y) + 0.02) depth = reach;
      }
      if (depth < SECTION_MAX_M) caps.push({ a: end, b: { x: end.x + d.x * depth, y: end.y + d.y * depth }, outward, beside: corner.n });
    }
  }
  return caps;
}

/** `copies`: contorno de la planta (en su plano), si se repite: sus copias se levantan solo con los muros de fuera. */
export function buildWalls(work: FloorWork, copies: readonly Segment[] = []): MeshChunk {
  const { scene, bake } = work;
  const mesh = new WallMesh(work.floorIndex);
  const levels = levelsOf(scene, work.detailed);
  const corner = wallCorners(scene);
  // Las testas de los huecos se levantan aparte, para que se vean también desde fuera.
  const reveals = scene.openings
    .filter((opening) => opening.thicknessM >= 0.03)
    .flatMap((opening) => revealsOf(opening).map(({ a, b }) => ({ opening, segment: { a: corner(a), b: corner(b) } })))
    .map((item) => ({ ...item, middle: middleOf(item.segment) }));
  const isReveal = (face: WallFace): boolean => {
    if (face.side !== "none") return false;
    const middle = middleOf(face);
    const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y);
    return reveals.some((item) => Math.hypot(item.middle.x - middle.x, item.middle.y - middle.y) < 0.04 && length <= item.opening.thicknessM + 0.06);
  };
  for (const face of solidFaces(scene, corner)) {
    if (isReveal(face)) continue;
    if (face.side === "none") raise(work, mesh, levels, face.a, face.b, 1, face.fromM, face.toM, { kind: NO_ROOM });
    else if (face.side === "both") {
      raise(work, mesh, levels, face.a, face.b, 1, face.fromM, face.toM, { kind: FRONT_ONLY });
      raise(work, mesh, levels, face.a, face.b, -1, face.fromM, face.toM, { kind: FRONT_ONLY });
    } else raise(work, mesh, levels, face.a, face.b, face.side === "left" ? 1 : -1, face.fromM, face.toM, { kind: ONE_ROOM });
  }
  for (const { segment, opening } of reveals) {
    // En una puerta las tapa el marco.
    if (opening.kind === "door") continue;
    // Mira hacia el centro del hueco y le llega la luz de su estancia.
    const centre = middleOf({ a: opening.a, b: opening.b });
    const side = (segment.b.x - segment.a.x) * (centre.y - segment.a.y) - (segment.b.y - segment.a.y) * (centre.x - segment.a.x) > 0 ? 1 : -1;
    const room = opening.rooms[0] || opening.rooms[1];
    const out = (opening.thicknessM / 2 + 0.1) * (opening.rooms[0] ? 1 : -1);
    const light = bake.around(room, centre.x + opening.normal.x * out, centre.y + opening.normal.y * out, 1.4);
    raise(work, mesh, levels, segment.a, segment.b, side, opening.sillM, opening.topM, { kind: FRONT_ONLY, style: PLAIN, light: { room, day: light.day * 0.95, lamp: light.lamp * 0.8 } });
  }
  for (const opening of scene.openings) if (opening.kind !== "door") soffit(work, mesh, opening, corner);
  for (const cap of sectionCaps(scene)) {
    // Partido a las mismas alturas que las paredes con las que se junta.
    const { place } = work;
    const forward = (cap.b.x - cap.a.x) * cap.outward.y - (cap.b.y - cap.a.y) * cap.outward.x > 0;
    const [a, b] = forward ? [cap.a, cap.b] : [cap.b, cap.a];
    const wall: [number, number, number, number] = cap.beside ? [cap.beside.x, -cap.beside.y, 1, 0] : [0, 0, 0, 0];
    let previous: number[] = [];
    for (const h of levels) {
      const ids = [a, b].map((end) => mesh.vertex(place.x(end.x), place.y(h), place.z(end.y), cap.outward.x, 0, -cap.outward.y, wall, { day: 1, lamp: 0 }, 0, FRONT_ONLY + 4 * SECTION));
      if (previous.length > 0) {
        mesh.triangle(previous[0], ids[1], previous[1]);
        mesh.triangle(previous[0], ids[0], ids[1]);
      }
      previous = ids;
    }
  }
  const { repeat, heightM } = work.floor;
  for (let copy = 1; copy < repeat; copy++) for (const { a, b } of copies) raise(work, mesh, [], a, b, -1, copy * heightM, copy * heightM + scene.ceilingM, { kind: NO_ROOM });
  return mesh.done();
}

/** Caras de muro para apuntar con el cursor y para no atravesarlas: ax, az, bx, bz, fromM, toM, tipo, nx, nz. */
export function facesData(work: FloorWork): Float32Array {
  const { place, scene } = work;
  const faces = new Floats(1024);
  const kinds: Record<WallFace["side"], number> = { left: 0, right: 0, both: 1, none: 2 };
  for (const face of solidFaces(scene)) {
    const dx = face.b.x - face.a.x;
    const dy = face.b.y - face.a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const sign = face.side !== "right" ? 1 : -1;
    faces.push(place.x(face.a.x), place.z(face.a.y), place.x(face.b.x), place.z(face.b.y), face.fromM, face.toM, kinds[face.side], (-dy / length) * sign, (-dx / length) * sign);
  }
  return faces.done();
}

/** Aristas de los muros y trazas de la carpintería en el suelo. Atributos: position, aRole (0 arista, 1 arista que tapa la carpintería, 2 traza), aFloor. */
export function buildLines(work: FloorWork): MeshChunk {
  const { place, scene, floor } = work;
  const positions = new Floats(4096);
  const roles = new Floats(1024);
  const floors = new Floats(1024);
  const line = (a: Point2, b: Point2, h: number, role: number) => {
    positions.push(place.x(a.x), place.y(h), place.z(a.y), place.x(b.x), place.y(h), place.z(b.y));
    roles.push(role, role);
    floors.push(work.floorIndex, work.floorIndex);
  };
  for (const face of solidFaces(scene)) {
    line(face.a, face.b, face.fromM, face.fromM > 0 ? 1 : 0);
    line(face.a, face.b, face.toM, face.toM < scene.ceilingM - 1e-6 ? 1 : 0);
  }
  for (const segment of floor.analysis.geometry.openings) line(segment.a, segment.b, 0.012, 2);
  return { count: positions.length / 3, attributes: { position: positions.done(), aRole: roles.done(), aFloor: floors.done() }, index: null };
}

// ---------------------------------------------------------------------------
// Ventanas y puertas
// ---------------------------------------------------------------------------

/** Grupo de piezas en un hueco: X a lo largo del muro, Z hacia la estancia (o hacia donde abre). */
function openingAssembly(work: FloorWork, instances: InstanceSet, opening: Opening, room: number, side: number): Assembly {
  const { place, bake } = work;
  const cx = (opening.a.x + opening.b.x) / 2;
  const cy = (opening.a.y + opening.b.y) / 2;
  const out = opening.thicknessM / 2 + 0.12;
  const light = bake.around(room, cx + opening.normal.x * out * side, cy + opening.normal.y * out * side, 1.4);
  return new Assembly(instances, place.x(cx), place.y(0), place.z(cy), Math.atan2(opening.normal.x, -opening.normal.y), work.floorIndex, { channel: -3, light, room });
}

/** Ventana o balconera: marco, hojas, manilla y vierteaguas. */
function addWindow(work: FloorWork, instances: InstanceSet, opening: Opening) {
  const group = openingAssembly(work, instances, opening, opening.rooms[0], 1);
  const wide = opening.widthM;
  const low = opening.sillM;
  const high = opening.topM;
  const tall = high - low;
  const middle = (low + high) / 2;
  const p = WINDOW_PROFILE_M;
  const put = (x: number, y: number, z: number, w: number, h: number, d: number, color = WINDOW_FRAME, bevel = 0.004) => group.put("joinery", x, y, z, w, h, d, color, { bevel });
  for (const end of [-1, 1]) put(end * (wide / 2 - p / 2), middle, 0, p, tall, WINDOW_DEPTH_M);
  put(0, high - p / 2, 0, wide - 2 * p, p, WINDOW_DEPTH_M);
  put(0, low + (low > 0 ? p / 2 : 0.012), 0, wide - 2 * p, low > 0 ? p : 0.024, WINDOW_DEPTH_M);
  const balcony = opening.kind === "balcony";
  const clear = wide - 2 * p;
  const sashes = clear < 0.75 ? 1 : clear < 2 ? 2 : Math.min(4, Math.round(clear / 0.8));
  const each = clear / sashes;
  const from = low > 0 ? low + p : 0.024;
  const to = high - p;
  const q = SASH_PROFILE_M;
  if (!work.detailed) {
    // En un edificio basta con los montantes entre hojas.
    for (let i = 1; i < sashes; i++) put(-clear / 2 + each * i, (from + to) / 2, 0.012, 0.075, to - from, SASH_DEPTH_M);
  } else {
    for (let i = 0; i < sashes; i++) {
      const x = -clear / 2 + each * (i + 0.5);
      // Una balconera es corredera: cada hoja va por su carril.
      const z = balcony ? (i % 2 === 0 ? 0.016 : -0.016) : 0.02;
      const depth = balcony ? 0.03 : SASH_DEPTH_M;
      for (const end of [-1, 1]) put(x + end * (each / 2 - q / 2), (from + to) / 2, z, q, to - from, depth);
      put(x, to - q / 2, z, each - 2 * q, q, depth);
      put(x, from + q / 2, z, each - 2 * q, q, depth);
    }
    // Manilla en el encuentro de las hojas (o en el canto, si solo hay una).
    const handleX = sashes === 1 ? clear / 2 - q / 2 : sashes % 2 === 0 ? q / 2 : -clear / 2 + each - q / 2;
    const handleY = balcony ? Math.min(1.05, (from + to) / 2) : (from + to) / 2;
    const face = (balcony ? 0.016 + 0.015 : 0.02 + SASH_DEPTH_M / 2) + 0.004;
    put(handleX, handleY, face, 0.026, 0.07, 0.008, METAL, 0.002);
    if (balcony) put(handleX, handleY, face + 0.014, 0.014, 0.18, 0.018, METAL, 0.004);
    else put(handleX, handleY - 0.045, face + 0.018, 0.016, 0.11, 0.014, METAL, 0.004);
  }
  if (low > 0) {
    const depth = Math.max(opening.thicknessM, 0.05);
    put(0, low - 0.011, 0.006, wide + (work.detailed ? 0.07 : 0.02), 0.022, depth + 0.062, SILL_STONE, 0.004);
  }
}

/** Puerta seccional de un garaje: guías, cuatro paneles con su nervio y el tirador. */
function addGarageDoor(work: FloorWork, instances: InstanceSet, opening: Opening) {
  const group = openingAssembly(work, instances, opening, opening.rooms[0], 1);
  const p = WINDOW_PROFILE_M;
  const [wide, tall] = [opening.widthM - 2 * p, opening.topM - p];
  for (const end of [-1, 1]) group.put("joinery", end * (opening.widthM / 2 - p / 2), opening.topM / 2, 0, p, opening.topM, WINDOW_DEPTH_M, WINDOW_FRAME, { bevel: 0.004 });
  group.put("joinery", 0, opening.topM - p / 2, 0, wide, p, WINDOW_DEPTH_M, WINDOW_FRAME, { bevel: 0.004 });
  const panels = 4;
  const each = tall / panels;
  for (let i = 0; i < panels; i++) {
    const y = each * (i + 0.5);
    group.put("joinery", 0, y, 0, wide, each - 0.004, 0.04, GARAGE_PANEL, { bevel: 0.006 });
    if (work.detailed) for (const side of [-1, 1]) for (const at of [-1, 1]) group.put("joinery", 0, y + at * each * 0.17, side * 0.021, wide - 0.004, 0.012, 0.006, GARAGE_PANEL, { bevel: 0.002 });
  }
  group.put("joinery", 0, 0.012, 0, wide, 0.024, 0.044, METAL_DARK, { bevel: 0.004 });
  for (const side of [-1, 1]) group.put("joinery", 0, each * 1.12, side * 0.036, 0.16, 0.022, 0.03, METAL, { bevel: 0.006 });
}

/** Marco de una puerta: dos jambas y el cabecero, con su tapajuntas. */
function addDoorFrame(work: FloorWork, instances: InstanceSet, opening: Opening, entrance: boolean) {
  const room = opening.rooms[0] || opening.rooms[1];
  const group = openingAssembly(work, instances, opening, room, opening.rooms[0] ? 1 : -1);
  const color = entrance ? WOOD_DARK : FRAME;
  const depth = Math.max(opening.thicknessM, 0.045) + 2 * JAMB_OUT_M;
  const width = JAMB_IN_M + JAMB_OVER_M;
  const top = opening.topM + JAMB_OVER_M;
  for (const end of [-1, 1]) group.put("joinery", end * (opening.widthM / 2 + (JAMB_OVER_M - JAMB_IN_M) / 2), top / 2, 0, width, top, depth, color, { bevel: 0.004 });
  group.put("joinery", 0, opening.topM + (JAMB_OVER_M - JAMB_IN_M) / 2, 0, opening.widthM - 2 * JAMB_IN_M, width, depth, color, { bevel: 0.004 });
}

/** Hojas de puerta. Devuelve ax, az, bx, bz, toM por hoja; las piezas de cada una llevan su número en el canal. */
export function buildJoinery(work: FloorWork, instances: InstanceSet): Float32Array {
  const { scene, place, bake, entrances } = work;
  const doors = new Floats(256);
  const isEntrance = (point: Point2): boolean => entrances.some((segment) => Math.hypot(point.x - (segment.a.x + segment.b.x) / 2, point.y - (segment.a.y + segment.b.y) / 2) < 0.8);
  const entranceLeaves = new Set<number>();
  for (const opening of scene.openings) {
    if (opening.kind === "window" || opening.kind === "balcony") addWindow(work, instances, opening);
    else if (opening.kind === "garage") addGarageDoor(work, instances, opening);
    else if (opening.kind === "door") {
      const entrance = opening.facade || isEntrance({ x: (opening.a.x + opening.b.x) / 2, y: (opening.a.y + opening.b.y) / 2 });
      if (entrance) for (const leaf of opening.leaves) entranceLeaves.add(leaf.index);
      addDoorFrame(work, instances, opening, entrance);
    }
  }

  // El canto libre de la hoja es el que queda más lejos de las paredes.
  const standing = scene.faces.filter((face) => face.fromM <= 0);
  const gapToWalls = (point: Point2): number => {
    let best = Infinity;
    for (const face of standing) {
      const dx = face.b.x - face.a.x;
      const dy = face.b.y - face.a.y;
      const lengthSq = dx * dx + dy * dy;
      const along = lengthSq < 1e-12 ? 0 : Math.min(1, Math.max(0, ((point.x - face.a.x) * dx + (point.y - face.a.y) * dy) / lengthSq));
      best = Math.min(best, Math.hypot(point.x - (face.a.x + dx * along), point.y - (face.a.y + dy * along)));
    }
    return best;
  };
  const map = work.floor.analysis.floor;
  scene.leaves.forEach((leaf, leafIndex) => {
    const length = Math.hypot(leaf.b.x - leaf.a.x, leaf.b.y - leaf.a.y);
    if (length < 0.25) return;
    const door = doors.length / 5;
    const [ax, az, bx, bz] = [place.x(leaf.a.x), place.z(leaf.a.y), place.x(leaf.b.x), place.z(leaf.b.y)];
    doors.push(ax, az, bx, bz, leaf.toM);
    const centre = middleOf(leaf);
    const room = roomIdAt(map, centre.x, centre.y) || roomIdAt(map, centre.x + 0.1, centre.y) || roomIdAt(map, centre.x, centre.y + 0.1);
    const light = bake.around(room, centre.x, centre.y, 1.2);
    const group = new Assembly(instances, (ax + bx) / 2, place.y(0), (az + bz) / 2, -Math.atan2(bz - az, bx - ax), work.floorIndex, { channel: door, light, room });
    const entrance = entranceLeaves.has(leafIndex);
    const color = entrance ? WOOD_DARK : WOOD;
    const low = 0.008;
    const tall = leaf.toM - low;
    if (work.detailed) {
      // Alma lisa y cuatro tableros con su canto: entre uno y otro queda la ranura.
      group.put("joinery", 0, low + tall / 2, 0, length - 0.004, tall - 0.004, DOOR_LEAF_M - 0.008, color);
      const panels = 4;
      for (let i = 0; i < panels; i++) group.put("joinery", 0, low + (tall * (i + 0.5)) / panels, 0, length, tall / panels - 0.003, DOOR_LEAF_M, color, { bevel: 0.0035 });
    } else group.put("joinery", 0, low + tall / 2, 0, length, tall, DOOR_LEAF_M, color, { bevel: 0.004 });

    const free = gapToWalls(leaf.b) >= gapToWalls(leaf.a) ? 1 : -1;
    const x = free * (length / 2 - 0.065);
    const y = Math.min(HANDLE_HEIGHT_M, leaf.toM - 0.2);
    for (const side of [1, -1]) {
      const face = side * (DOOR_LEAF_M / 2);
      if (!work.detailed) {
        group.put("joinery", x - free * 0.045, y, face + side * 0.03, 0.12, 0.02, 0.02, METAL, { bevel: 0.005 });
        continue;
      }
      group.put("joinery", x, y, face + side * 0.004, 0.05, 0.05, 0.009, METAL, { bevel: 0.003 });
      group.put("joinery", x, y, face + side * 0.026, 0.018, 0.018, 0.04, METAL, { bevel: 0.004 });
      group.put("joinery", x - free * 0.05, y, face + side * 0.046, 0.128, 0.018, 0.014, METAL, { bevel: 0.005 });
      // Cerradura: bocallave en las de paso y cilindro con escudo en la de entrada.
      group.put("joinery", x, y - 0.09, face + side * 0.004, entrance ? 0.056 : 0.04, entrance ? 0.056 : 0.04, entrance ? 0.02 : 0.008, entrance ? METAL_DARK : METAL, { bevel: entrance ? 0.006 : 0.003 });
      if (entrance) group.put("joinery", 0, PEEPHOLE_HEIGHT_M, face + side * 0.003, 0.026, 0.026, 0.009, METAL_DARK, { bevel: 0.006 });
    }
    if (work.detailed) for (const h of [0.25, leaf.toM / 2, leaf.toM - 0.25]) group.put("joinery", -free * (length / 2 + 0.002), h, 0, 0.014, 0.09, DOOR_LEAF_M + 0.012, METAL, { bevel: 0.004 });
  });
  return doors.done();
}

/** Vidrios. Atributos: position, aPane (0 abajo, 1 arriba), aFloor. */
export function buildGlass(work: FloorWork): MeshChunk {
  const { place, scene } = work;
  const positions = new Floats(1024);
  const panes = new Floats(256);
  const floors = new Floats(256);
  const index = new Indices();
  let count = 0;
  const pane = (a: Point2, b: Point2, low: number, high: number) => {
    const first = count;
    for (const [end, h, v] of [[a, low, 0], [b, low, 0], [b, high, 1], [a, high, 1]] as Array<[Point2, number, number]>) {
      positions.push(place.x(end.x), place.y(h), place.z(end.y));
      panes.push(v);
      floors.push(work.floorIndex);
      count++;
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const windows = scene.openings.filter((opening) => opening.kind === "window" || opening.kind === "balcony");
  for (const opening of windows) {
    const u = alongOf(opening);
    const inset = WINDOW_PROFILE_M * 0.6;
    const low = opening.sillM > 0 ? opening.sillM + inset : 0.02;
    pane({ x: opening.a.x + u.x * inset, y: opening.a.y + u.y * inset }, { x: opening.b.x - u.x * inset, y: opening.b.y - u.y * inset }, low, opening.topM - inset);
  }
  // Vidrios que no han dado una ventana reconocible: como siempre, hasta el suelo.
  const closed = scene.openings.filter((opening) => opening.kind === "garage" || windows.includes(opening));
  for (const panel of scene.glass) {
    const middle = middleOf(panel);
    const known = closed.some((opening) => Math.hypot((opening.a.x + opening.b.x) / 2 - middle.x, (opening.a.y + opening.b.y) / 2 - middle.y) < 0.35);
    if (!known) pane(panel.a, panel.b, 0, panel.toM);
  }
  return { count, attributes: { position: positions.done(), aPane: panes.done(), aFloor: floors.done() }, index: index.done() };
}
