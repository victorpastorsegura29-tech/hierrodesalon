// Carpintería del modelo 3D: qué es cada hueco del plano (puerta, ventana,
// balconera o paso abierto), en qué eje del muro va y con qué forma se dibuja.
//
// Aquí no se mide nada. El plano dice dónde está cada hueco y lo ancho que es;
// las alturas (antepecho, dintel) no salen en una planta, así que son criterios
// de dibujo de la herramienta: no son valores normativos ni cambian la medición.

import type { PlanAnalysis } from "./analizar";
import type { Segment } from "./aplanar";
import { isWetRoom, normalizeName, type RoomType } from "./clasificar";
import type { Point2 } from "./dxf";
import type { FloorMap } from "./estancias";
import { isDeclaredOutside, type Closure } from "./huecos-declarados";
import type { WallDrawing } from "./ventanas";

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Altura del paso de una puerta o de una ventana dibujada. */
export const LINTEL_HEIGHT_M = 2.05;
/** Muro que queda como mínimo por encima de un hueco. */
const LINTEL_MIN_M = 0.25;
/** Un hueco interior sin hoja más ancho que esto se deja abierto hasta el techo. */
export const NARROW_OPENING_M = 1.3;
/** Hasta dónde se busca qué hay al otro lado de un hueco. */
export const OPENING_REACH_M = 0.7;
/** Una hoja de puerta a menos de esto de un cierre de hueco es la de ese hueco. */
export const LEAF_NEAR_M = 0.14;

/** Lo que se puede desviar la hoja de una puerta declarada de su sitio exacto (el redondeo del archivo). */
const DECLARED_LEAF_M = 0.01;

/** Altura del antepecho de una ventana según la estancia, en metros. */
const SILL_M: Partial<Record<RoomType, number>> = { bathroom: 1.2, kitchen: 1.05 };
const SILL_DEFAULT_M = 0.95;
/** Un hueco de fachada de un salón al menos así de ancho se dibuja como balconera, hasta el suelo. */
const BALCONY_LIVING_M = 1.5;
/** Y en cualquier otra estancia seca, a partir de este ancho. */
const BALCONY_ANY_M = 2.1;
/** Estancias donde se guarda el coche. */
export const GARAGE_NAME = /\b(garaje\w*|garage\w*|cochera\w*|parking)\b/;
/** Zonas al aire libre: lo que da a ellas es fachada, con sus ventanas y sus balconeras. */
export const OPEN_AIR_NAME = /\b(terraza\w*|terrassa\w*|balcon\w*|balco|balkoi\w*|porche\w*|porxo|patio\w*|pati)\b/;
/** En un garaje, un hueco de fachada sin hoja al menos así de ancho lleva una puerta seccional, no una cristalera. */
const GARAGE_DOOR_M = 1.9;
/** Antepecho de un escaparate, en un local a pie de calle. */
const SHOP_SILL_M = 0.45;
/** La puerta de un local y su hueco son el mismo si sus centros están a menos de esto. */
const SHOP_DOOR_NEAR_M = 0.4;
/** Cuartos de un local que no dan al público: sus ventanas son como las demás. */
const BACK_ROOM_NAME = /\b(almacen\w*|trastero\w*|archivo\w*|vestuario\w*|despacho\w*|obrador\w*|instalaciones|contadores)\b/;
/** Un hueco más estrecho que esto no se dibuja con carpintería. */
const MIN_WIDTH_M = 0.35;
/** Dos cierres paralelos a menos de esto son las dos caras del mismo muro. */
const MAX_WALL_M = 0.46;
/** Un muro más fino que esto se dibuja como una sola línea: no tiene grueso. */
const THIN_WALL_M = 0.05;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/**
 *  - `door`: hueco con hoja; `entrance` dice si da a la calle.
 *  - `window`: hueco de fachada con antepecho.
 *  - `balcony`: hueco de fachada acristalado hasta el suelo.
 *  - `garage`: hueco de fachada de un garaje, con su puerta seccional.
 *  - `passage`: hueco interior sin hoja, con dintel.
 *  - `open`: hueco interior ancho, abierto hasta el techo.
 */
export type OpeningKind = "door" | "window" | "balcony" | "garage" | "passage" | "open";

export interface Opening {
  kind: OpeningKind;
  /** Puntas del hueco, en el eje del muro. */
  a: Point2;
  b: Point2;
  widthM: number;
  /** Vector unitario a través del muro: hacia la estancia (fachadas) o hacia donde abre la hoja. */
  normal: Point2;
  /** Grueso del muro en el hueco (0 si está dibujado con una sola línea). */
  thicknessM: number;
  /** Alturas entre las que está abierto, en metros. */
  sillM: number;
  topM: number;
  /** Estancia al lado de la normal y al contrario (0 = ninguna: la calle o un hueco sin nombre). */
  rooms: [number, number];
  /** `true` si por un lado da a la calle o, sin puerta, a una terraza o un patio. */
  facade: boolean;
  /** Hojas del hueco: su número en `geometry.doorLeaves` y si gira en la punta `a` o en la `b`. */
  leaves: Array<{ index: number; hinge: "a" | "b" }>;
}

/** Lo que se sabe de una planta por el edificio en el que está. */
export interface StreetLevel {
  /** Entradas de los locales desde la calle: sin hoja dibujada, van acristaladas hasta el suelo. */
  shopDoors: Segment[];
  /** Estancias de los locales a pie de calle: sus ventanas son escaparates. */
  shopRooms: number[];
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const distance = (p: Point2, q: Point2): number => Math.hypot(p.x - q.x, p.y - q.y);

/** Punto del tramo más cercano a `p`. */
export function closestOnSegment(p: Point2, segment: Segment): Point2 {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const squared = dx * dx + dy * dy;
  if (squared < 1e-12) return segment.a;
  const t = Math.max(0, Math.min(1, ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / squared));
  return { x: segment.a.x + dx * t, y: segment.a.y + dy * t };
}

/** Distancia mínima aproximada entre dos tramos (de las puntas de cada uno al otro). */
export function segmentGap(first: Segment, second: Segment): number {
  return Math.min(
    distance(first.a, closestOnSegment(first.a, second)),
    distance(first.b, closestOnSegment(first.b, second)),
    distance(second.a, closestOnSegment(second.a, first)),
    distance(second.b, closestOnSegment(second.b, first)),
  );
}

function cellAt(floor: FloorMap, x: number, y: number): number {
  const { grid } = floor;
  const ix = Math.floor((x - grid.originX) / grid.cell);
  const iy = Math.floor((y - grid.originY) / grid.cell);
  return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? iy * grid.nx + ix : -1;
}

/** Estancias al aire libre. Una que además tenga otro rótulo (un salón abierto a la terraza) no lo es. */
export function openAirRooms(rooms: PlanAnalysis["rooms"]): Set<number> {
  const outdoors = rooms.filter((room) => {
    const names = room.labels.length > 0 ? room.labels.map((label) => label.text) : [room.name];
    return room.type === "other" && names.every((name) => OPEN_AIR_NAME.test(normalizeName(name)));
  });
  return new Set(outdoors.map((room) => room.id));
}

/** Altura del dintel de los huecos con un techo dado. */
export function lintelHeight(ceilingM: number): number {
  return Math.min(LINTEL_HEIGHT_M, ceilingM - LINTEL_MIN_M);
}

/** Qué hay al otro lado de un cierre de hueco, avanzando en una dirección. */
export function lookBeyond(floor: FloorMap, from: Point2, nx: number, ny: number): { kind: "room" | "outside" | "unknown"; reachM: number; room: number } {
  const step = Math.max(floor.grid.cell, 0.02);
  for (let reach = 2 * step; reach <= OPENING_REACH_M; reach += step) {
    const index = cellAt(floor, from.x + nx * reach, from.y + ny * reach);
    if (index < 0 || floor.inside[index] === 0) return { kind: "outside", reachM: reach, room: 0 };
    if (floor.roomIds[index] > 0) return { kind: "room", reachM: reach, room: floor.roomIds[index] };
  }
  return { kind: "unknown", reachM: OPENING_REACH_M, room: 0 };
}

// ---------------------------------------------------------------------------
// Huecos
// ---------------------------------------------------------------------------

interface Group {
  /** Dirección a lo largo del hueco y normal hacia su izquierda. */
  u: Point2;
  n: Point2;
  origin: Point2;
  members: Array<{ segment: Closure; start: number; end: number; across: number }>;
}

/** Junta los cierres que son del mismo hueco: las dos caras del muro y las líneas repetidas. */
function groupClosures(closures: Closure[]): Group[] {
  const groups: Group[] = [];
  for (const segment of closures) {
    const length = distance(segment.a, segment.b);
    if (length < MIN_WIDTH_M) continue;
    let ux = (segment.b.x - segment.a.x) / length;
    let uy = (segment.b.y - segment.a.y) / length;
    if (ux < -1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0)) {
      ux = -ux;
      uy = -uy;
    }
    const middle = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
    const place = (group: Group) => {
      const along = (p: Point2) => (p.x - group.origin.x) * group.u.x + (p.y - group.origin.y) * group.u.y;
      const across = (middle.x - group.origin.x) * group.n.x + (middle.y - group.origin.y) * group.n.y;
      const ends = [along(segment.a), along(segment.b)].sort((p, q) => p - q);
      return { start: ends[0], end: ends[1], across };
    };
    let home: Group | null = null;
    let spot = { start: 0, end: 0, across: 0 };
    for (const group of groups) {
      const first = group.members[0];
      if (segment.declared || first.segment.declared) {
        if (segment.declared?.opening !== first.segment.declared?.opening) continue;
        home = group;
        spot = place(group);
        break;
      }
      if (Math.abs(ux * group.u.y - uy * group.u.x) > 0.05) continue;
      const at = place(group);
      const low = Math.min(...group.members.map((item) => item.across));
      const high = Math.max(...group.members.map((item) => item.across));
      if (Math.max(high, at.across) - Math.min(low, at.across) > MAX_WALL_M) continue;
      if (Math.abs(at.start + at.end - first.start - first.end) / 2 > 0.16) continue;
      if (Math.abs(at.end - at.start - (first.end - first.start)) > 0.26) continue;
      home = group;
      spot = at;
      break;
    }
    if (!home) {
      home = { u: { x: ux, y: uy }, n: { x: -uy, y: ux }, origin: middle, members: [] };
      groups.push(home);
      spot = { start: -length / 2, end: length / 2, across: 0 };
    }
    home.members.push({ segment, ...spot });
  }
  return groups;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Antepecho de una ventana en una estancia de ese tipo. */
const windowSill = (type: RoomType | undefined, topM: number): number => Math.max(0.4, Math.min((type && SILL_M[type]) ?? SILL_DEFAULT_M, topM - 0.7));

/** Antepecho de un hueco de fachada sin hoja: 0 si es una balconera. */
function sillOf(type: RoomType | undefined, widthM: number, topM: number): number {
  const wet = type === "bathroom" || type === "kitchen";
  if (!wet && widthM >= (type === "living" ? BALCONY_LIVING_M : BALCONY_ANY_M)) return 0;
  return windowSill(type, topM);
}

/** Huecos de la planta con su forma, a partir de sus cierres y de las hojas que ha encontrado el análisis. */
export function findOpenings(analysis: Pick<PlanAnalysis, "floor" | "geometry" | "rooms" | "options">, { closures, windows }: Pick<WallDrawing, "closures" | "windows">, street?: StreetLevel): Opening[] {
  const { floor } = analysis;
  const { doorLeaves } = analysis.geometry;
  const outdoors = openAirRooms(analysis.rooms);
  const showrooms = new Set(analysis.rooms.filter((room) => street?.shopRooms.includes(room.id) && !isWetRoom(room.type) && !BACK_ROOM_NAME.test(normalizeName(room.name))).map((room) => room.id));
  const ceilingM = analysis.options.ceilingHeightM;
  const lintelM = lintelHeight(ceilingM);
  const typeOf = new Map(analysis.rooms.map((room) => [room.id, room.type]));
  const garages = new Set(analysis.rooms.filter((room) => GARAGE_NAME.test([room.name, ...room.labels.map((label) => label.text)].map(normalizeName).join(" "))).map((room) => room.id));
  const openings: Opening[] = [];
  for (const group of groupClosures(closures)) {
    const acrosses = group.members.map((item) => item.across);
    const low = Math.min(...acrosses);
    const high = Math.max(...acrosses);
    let start = median(group.members.map((item) => item.start));
    let end = median(group.members.map((item) => item.end));
    // Una línea que casi va con los ejes del plano va con ellos (los cierres de las puertas a veces se tuercen un milímetro).
    let { u, n } = group;
    if (Math.abs(u.x) > 0.9995) [u, n] = [{ x: 1, y: 0 }, { x: 0, y: 1 }];
    else if (Math.abs(u.y) > 0.9995) [u, n] = [{ x: 0, y: 1 }, { x: -1, y: 0 }];
    const at = (along: number, across: number): Point2 => ({ x: group.origin.x + u.x * along + n.x * across, y: group.origin.y + u.y * along + n.y * across });

    const middle = (start + end) / 2;
    const left = lookBeyond(floor, at(middle, high), n.x, n.y);
    const right = lookBeyond(floor, at(middle, low), -n.x, -n.y);
    if (left.kind !== "room" && right.kind !== "room") continue;
    // Grueso del muro: entre los dos cierres o, si solo hay uno, hasta donde empieza lo que hay a cada lado.
    let from = low;
    let to = high;
    if (high - low < THIN_WALL_M) {
      const step = Math.max(floor.grid.cell, 0.02);
      const more = (look: typeof left) => (look.kind === "unknown" ? 0 : Math.max(0, look.reachM - 2 * step));
      to = high + more(left);
      from = low - more(right);
      if (to - from < THIN_WALL_M) from = to = (low + high) / 2;
    }
    const thicknessM = to - from;
    const centre = (from + to) / 2;

    const leaves: Opening["leaves"] = [];
    let opensLeft = 0;
    // Lo que declara el archivo manda sobre lo que se deduce del ancho, de la estancia o de una hoja que quede cerca.
    const declared = group.members[0].segment.declared?.kind;
    const leafless = declared ? declared !== "door" : group.members.some((item) => windows.has(item.segment));
    /** La hoja de una puerta declarada sale justo de una de sus puntas y mide lo que ella (o la mitad, si son dos). */
    const isOwn = (leaf: Segment): boolean =>
      group.members.some(({ segment }) => [segment.a, segment.b].some((end) => Math.min(distance(end, leaf.a), distance(end, leaf.b)) < DECLARED_LEAF_M)) &&
      [end - start, (end - start) / 2].some((width) => Math.abs(distance(leaf.a, leaf.b) - width) < DECLARED_LEAF_M);
    doorLeaves.forEach((leaf, index) => {
      if (leafless || !(declared ? isOwn(leaf) : group.members.some((item) => segmentGap(leaf, item.segment) <= LEAF_NEAR_M))) return;
      const toA = Math.min(distance(leaf.a, at(start, centre)), distance(leaf.b, at(start, centre)));
      const toB = Math.min(distance(leaf.a, at(end, centre)), distance(leaf.b, at(end, centre)));
      // La hoja tiene que salir de este hueco, no solo pasar cerca.
      if (Math.min(toA, toB) > LEAF_NEAR_M + thicknessM) return;
      leaves.push({ index, hinge: toA <= toB ? "a" : "b" });
      const swing = { x: (leaf.a.x + leaf.b.x) / 2 - group.origin.x, y: (leaf.a.y + leaf.b.y) / 2 - group.origin.y };
      opensLeft += Math.sign(swing.x * n.x + swing.y * n.y - centre);
    });

    const widthM = end - start;
    // Da a la calle o, sin hoja, a una terraza o un patio.
    const terrace = leaves.length === 0 && left.kind === "room" && right.kind === "room" && outdoors.has(left.room) !== outdoors.has(right.room);
    const facade = left.kind !== "room" || right.kind !== "room" || terrace || isDeclaredOutside(declared);
    // La normal va hacia la estancia; en una puerta interior, hacia donde abre.
    const toLeft = terrace ? outdoors.has(right.room) : facade ? left.kind === "room" : opensLeft >= 0;
    const rooms: [number, number] = toLeft ? [left.room, right.room] : [right.room, left.room];
    const type = typeOf.get(rooms[0]);
    let kind: OpeningKind;
    let sillM = 0;
    let topM = lintelM;
    if (leaves.length > 0) kind = "door";
    else if (declared === "garage") kind = "garage";
    else if (declared && facade) {
      sillM = declared === "window" ? windowSill(type, lintelM) : 0;
      kind = sillM > 0 ? "window" : "balcony";
    } else if (declared) {
      kind = declared === "open" ? "open" : "passage";
      if (kind === "open") topM = ceilingM;
    } else if (facade && garages.has(rooms[0]) && widthM >= GARAGE_DOOR_M) kind = "garage";
    else if (facade) {
      const centreAt = at(middle, centre);
      const shopDoor = street?.shopDoors.some((door) => distance(centreAt, { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 }) < SHOP_DOOR_NEAR_M);
      sillM = shopDoor ? 0 : showrooms.has(rooms[0]) ? SHOP_SILL_M : sillOf(type, widthM, lintelM);
      kind = sillM > 0 ? "window" : "balcony";
    } else if (widthM <= NARROW_OPENING_M) kind = "passage";
    else {
      kind = "open";
      topM = ceilingM;
    }
    if (start > end) [start, end] = [end, start];
    openings.push({
      kind,
      a: at(start, centre),
      b: at(end, centre),
      widthM,
      normal: toLeft ? { x: n.x, y: n.y } : { x: -n.x, y: -n.y },
      thicknessM,
      sillM,
      topM,
      rooms,
      facade,
      leaves,
    });
  }
  return openings;
}
