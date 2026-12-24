// Plano dibujado a mano: qué se guarda de cada dibujo.
//
// El dibujo va por estancias, como se mide una vivienda en la obra: cada
// estancia es un polígono con sus medidas libres (de pared a pared, lo que da
// el medidor láser) y los muros salen solos de lo que queda entre ellas y
// alrededor. Las puertas y ventanas van sujetas a una pared de una estancia, y
// los mecanismos, a una pared o al techo.
//
// Todo va en metros, con la X hacia la derecha y la Y hacia ABAJO (como la
// pantalla). Los vértices van en el sentido de las agujas del reloj visto en
// pantalla. Solo al pasar a DXF se le da la vuelta a la Y.

import type { DwellingRoomKind } from "@/lib/normativa/itc-bt-25";
import type { DwellingCircuitCode } from "@/lib/normativa/rebt";
import type { RoomType } from "../clasificar";
import type { Vec } from "./geometria";

export const DRAWING_VERSION = 1;

// ---------------------------------------------------------------------------
// Estancias
// ---------------------------------------------------------------------------

export type DrawnRoomKind =
  | "living"
  | "kitchen"
  | "bedroom"
  | "bathroom"
  | "toilet"
  | "hall"
  | "corridor"
  | "study"
  | "dressing"
  | "laundry"
  | "storage"
  | "terrace"
  | "patio"
  | "garage"
  | "other";

export interface RoomKindSpec {
  /** Nombre con el que nace la estancia (y su rótulo en el plano). */
  name: string;
  /** Lo que entiende el lector de planos: decide el circuito de los enchufes y los muebles. */
  type: RoomType;
  /** Fila de la tabla 2 de la ITC-BT-25. */
  table: DwellingRoomKind;
  /** Medidas con las que se ofrece, en metros: ancho y largo (criterio de la herramienta). */
  size: readonly [number, number];
  /** Al aire libre: sus paredes de fuera son un peto y no una fachada. */
  open?: boolean;
  /** Lleva número si hay más de una («Dormitorio 2»). */
  numbered?: boolean;
}

export const ROOM_KINDS: Record<DrawnRoomKind, RoomKindSpec> = {
  living: { name: "Salón", type: "living", table: "living", size: [4.5, 4.2] },
  kitchen: { name: "Cocina", type: "kitchen", table: "kitchen", size: [2.6, 3.4] },
  bedroom: { name: "Dormitorio", type: "bedroom", table: "bedroom", size: [3, 3.5], numbered: true },
  bathroom: { name: "Baño", type: "bathroom", table: "bathroom", size: [1.7, 2.4], numbered: true },
  toilet: { name: "Aseo", type: "bathroom", table: "bathroom", size: [1.2, 1.8], numbered: true },
  hall: { name: "Recibidor", type: "hall", table: "hall", size: [1.6, 1.8] },
  corridor: { name: "Pasillo", type: "hall", table: "corridor", size: [1, 3.6], numbered: true },
  study: { name: "Despacho", type: "other", table: "garage", size: [2.6, 2.8] },
  dressing: { name: "Vestidor", type: "other", table: "terrace", size: [1.8, 2] },
  laundry: { name: "Lavadero", type: "other", table: "garage", size: [1.4, 1.8] },
  storage: { name: "Trastero", type: "other", table: "garage", size: [1.5, 1.8] },
  terrace: { name: "Terraza", type: "other", table: "terrace", size: [3.6, 1.5], open: true, numbered: true },
  patio: { name: "Patio", type: "other", table: "terrace", size: [2.5, 2.5], open: true },
  garage: { name: "Garaje", type: "other", table: "garage", size: [3, 5.2] },
  other: { name: "Cuarto", type: "other", table: "garage", size: [2.4, 2.4], numbered: true },
};

/** Orden en que se ofrecen al añadir una estancia: lo más corriente, primero. */
export const ROOM_KIND_ORDER: ReadonlyArray<DrawnRoomKind> = [
  "living",
  "kitchen",
  "bedroom",
  "bathroom",
  "corridor",
  "hall",
  "toilet",
  "terrace",
  "study",
  "dressing",
  "laundry",
  "storage",
  "garage",
  "patio",
  "other",
];

/** Vértice con nombre propio: una pared se llama como el vértice en el que empieza. */
export interface DrawnVertex extends Vec {
  id: string;
}

export interface DrawnRoom {
  id: string;
  kind: DrawnRoomKind;
  name: string;
  vertices: DrawnVertex[];
}

// ---------------------------------------------------------------------------
// Huecos
// ---------------------------------------------------------------------------

export type DrawnOpeningKind = "door" | "entrance" | "double" | "sliding" | "passage" | "open" | "window" | "balcony" | "garage";

export interface OpeningKindSpec {
  name: string;
  /** Ancho con el que se pone, en metros. */
  width: number;
  /** Anchos de un toque, en metros: los de catálogo más corrientes en obra. */
  presets: ReadonlyArray<number>;
  min: number;
  max: number;
  /** Tiene hoja que gira: se puede cambiar de mano y de lado. */
  leaf?: 1 | 2;
  /** Deja pasar a pie: comunica las dos estancias. */
  passable: boolean;
  /** Solo tiene sentido en una pared que da a la calle o a una terraza. */
  outside?: boolean;
}

/** Los anchos son de criterio: el paso libre de las puertas de 62, 72 y 82 y las ventanas más corrientes. */
export const OPENING_KINDS: Record<DrawnOpeningKind, OpeningKindSpec> = {
  door: { name: "Puerta", width: 0.8, presets: [0.6, 0.7, 0.8, 0.9], min: 0.5, max: 1.2, leaf: 1, passable: true },
  entrance: { name: "Puerta de entrada", width: 0.9, presets: [0.8, 0.9, 1], min: 0.7, max: 1.2, leaf: 1, passable: true },
  double: { name: "Puerta de dos hojas", width: 1.4, presets: [1.2, 1.4, 1.6], min: 1, max: 2.4, leaf: 2, passable: true },
  sliding: { name: "Puerta corredera", width: 0.8, presets: [0.7, 0.8, 0.9, 1.6], min: 0.5, max: 2.8, passable: true },
  passage: { name: "Paso sin puerta", width: 0.9, presets: [0.8, 0.9, 1.2, 1.6], min: 0.5, max: 2.8, passable: true },
  open: { name: "Sin tabique", width: 2.4, presets: [], min: 0.5, max: 30, passable: true },
  window: { name: "Ventana", width: 1.2, presets: [0.6, 1, 1.2, 1.5, 1.8], min: 0.4, max: 3, passable: false, outside: true },
  balcony: { name: "Puerta de terraza", width: 1.6, presets: [0.8, 1.2, 1.6, 2, 2.4], min: 0.6, max: 3, passable: true, outside: true },
  garage: { name: "Puerta de garaje", width: 2.4, presets: [2.2, 2.4, 2.8], min: 1.9, max: 3, passable: false, outside: true },
};

export interface DrawnOpening {
  id: string;
  kind: DrawnOpeningKind;
  /** Estancia y pared en las que va; si al otro lado hay otra estancia, el hueco atraviesa el tabique. */
  roomId: string;
  edge: string;
  /** Metros desde el principio de la pared hasta el centro del hueco. */
  at: number;
  width: number;
  /** En qué lado va la bisagra, mirando la pared desde dentro: hacia el principio o hacia el final. */
  hinge?: "start" | "end";
  /** Hacia dónde abre: a la estancia en la que va o a la de al lado. */
  swing?: "in" | "out";
}

// ---------------------------------------------------------------------------
// Mecanismos
// ---------------------------------------------------------------------------

export interface DrawnPoint {
  id: string;
  /** Bloque de la biblioteca (`lib/planos/bloques.ts`): dice qué es y cómo se dibuja. */
  block: string;
  roomId: string;
  /** Los de pared: en qué pared y a cuántos metros de su principio. */
  edge?: string;
  at?: number;
  /** En la cara de fuera de esa pared (el pulsador del timbre). */
  outside?: boolean;
  /** Los de techo: su sitio en el plano. */
  x?: number;
  y?: number;
  /** Circuito elegido a mano; si no, el que le toca por lo que es y por dónde está. */
  circuit?: DwellingCircuitCode;
  /** Lo ha puesto la herramienta y nadie lo ha movido. */
  auto?: boolean;
}

// ---------------------------------------------------------------------------
// El dibujo
// ---------------------------------------------------------------------------

/** Imagen que se calca. La foto va aparte (IndexedDB); aquí, cómo se coloca. */
export interface DrawnUnderlay {
  /** Clave de la imagen guardada en el dispositivo. */
  imageId: string;
  /** Tamaño de la imagen en píxeles. */
  width: number;
  height: number;
  /** Metros que mide un píxel de la imagen. */
  metersPerPixel: number;
  /** Esquina de arriba a la izquierda de la imagen, en metros del plano. */
  x: number;
  y: number;
  /** Giro alrededor de esa esquina, en grados (en el sentido de las agujas del reloj). */
  angleDeg: number;
  /** De 0 (no se ve) a 1. */
  opacity: number;
  /** `true` cuando la escala sale de una medida que se ha dado y no de la que se supone al ponerla. */
  scaled: boolean;
}

export interface PlanDrawing {
  version: typeof DRAWING_VERSION;
  id: string;
  name: string;
  /** Fechas ISO. */
  createdAt: string;
  updatedAt: string;
  walls: {
    /** Grosor de los muros que dan fuera, en metros. */
    outer: number;
    /** Grosor de los tabiques: a esa distancia se pegan las estancias. */
    inner: number;
  };
  /** Altura libre de suelo a techo, en metros. */
  ceilingM: number;
  rooms: DrawnRoom[];
  openings: DrawnOpening[];
  points: DrawnPoint[];
  underlay?: DrawnUnderlay;
  /** Cuenta para dar nombre a las piezas nuevas. */
  seq: number;
}

/** Grosores de partida y los que se ofrecen, en metros (criterio de la herramienta). */
export const DEFAULT_WALLS = { outer: 0.25, inner: 0.1 } as const;
export const OUTER_WALL_OPTIONS: ReadonlyArray<number> = [0.15, 0.2, 0.25, 0.3];
export const INNER_WALL_OPTIONS: ReadonlyArray<number> = [0.07, 0.1, 0.12, 0.15];
/** El peto de una terraza o un patio nunca es más grueso que esto. */
export const OPEN_AIR_WALL_M = 0.12;

/** Lo que más pueden separarse dos paredes para que lo de en medio sea un muro (lo mismo que admite el lector). */
export const MAX_SHARED_WALL_M = 0.6;
/** Lo que menos: por debajo, las dos estancias se pisan o se tocan. */
export const MIN_SHARED_WALL_M = 0.03;

export const DEFAULT_CEILING_M = 2.5;

/** Límites de lo que se dibuja: por encima, el dibujo no es una vivienda ni un local. */
export const MAX_ROOMS = 60;
export const MAX_POINTS = 600;
export const MAX_SIDE_M = 40;

export function newDrawing(id: string, name: string, now: Date): PlanDrawing {
  const stamp = now.toISOString();
  return {
    version: DRAWING_VERSION,
    id,
    name,
    createdAt: stamp,
    updatedAt: stamp,
    walls: { ...DEFAULT_WALLS },
    ceilingM: DEFAULT_CEILING_M,
    rooms: [],
    openings: [],
    points: [],
    seq: 1,
  };
}

/** Grosor del muro que da fuera en una estancia: el de fachada o el peto de una terraza. */
export function outerWallOf(drawing: PlanDrawing, room: DrawnRoom): number {
  return ROOM_KINDS[room.kind].open ? Math.min(OPEN_AIR_WALL_M, drawing.walls.outer) : drawing.walls.outer;
}

/** Grosor del muro entre dos estancias: tabique, o fachada si una de las dos está al aire libre. */
export function wallBetween(drawing: PlanDrawing, first: DrawnRoomKind, second: DrawnRoomKind): number {
  return ROOM_KINDS[first].open !== ROOM_KINDS[second].open ? drawing.walls.outer : drawing.walls.inner;
}

export const roomById = (drawing: PlanDrawing, id: string): DrawnRoom | undefined => drawing.rooms.find((room) => room.id === id);

/** Nombre para una estancia nueva: «Dormitorio 1», «Dormitorio 2»... sin repetir ninguno. */
export function freeRoomName(drawing: PlanDrawing, kind: DrawnRoomKind): string {
  const { name, numbered } = ROOM_KINDS[kind];
  const taken = new Set(drawing.rooms.map((room) => room.name.trim().toLowerCase()));
  const plain = name.toLowerCase();
  // La primera de las que no suelen repetirse va sin número.
  if (!numbered && !taken.has(plain)) return name;
  if (numbered && (kind === "corridor" || kind === "terrace" || kind === "bathroom" || kind === "toilet" || kind === "other") && !taken.has(plain) && !taken.has(`${plain} 1`)) return name;
  for (let number = numbered && kind === "bedroom" ? 1 : 2; ; number++) {
    const candidate = `${name} ${number}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
