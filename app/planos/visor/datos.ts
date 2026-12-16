// Datos de dibujo de cada planta, en listas de números listas para la tarjeta
// gráfica. Se calculan en el trabajador del análisis (o en la página si no hay
// trabajador) y llegan al visor como arrays que se pasan sin copiarse.
//
// Aquí no se usa three.js ni el DOM: solo cuentas. Todo sale de la escena de
// /lib/planos/escena.ts y de la medición del edificio; ningún metro de los que
// se enseñan en la página se calcula aquí. Las medidas de este archivo son
// criterios de dibujo de la herramienta.
//
// Coordenadas: las del edificio, con el centro del edificio en el origen. La X
// del plano es la X; la Y del plano es la −Z; la altura es la Y (en metros,
// desde el suelo de la planta más baja).

import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { buildPlanScene, type PlanScene, type PointScene, type WallFace } from "@/lib/planos/escena";
import type { Point2 } from "@/lib/planos/dxf";
import type { TelecomCable, TelecomOutlet } from "@/lib/planos/teleco";
import { circuitColor, LINK_COLORS, pointColor, TELECOM_COLORS } from "../colores";
import { SYMBOL_INDEX, symbolOfOutlet, symbolOfPoint, type SymbolKey } from "../simbolos-mecanismos";

export type ModelKind = "electric" | "telecom";

/** Encaje de todas las plantas en un mismo espacio. */
export interface BuildingFrame {
  /** Punto del plano que queda en el origen (centro del edificio). */
  originX: number;
  originY: number;
  /** Cota del suelo de la planta más baja: queda a la altura 0. */
  baseM: number;
}

/** Pieza que se puede juntar con las de otras plantas en una sola llamada de dibujo. */
export interface MeshChunk {
  /** Número de vértices. */
  count: number;
  attributes: Record<string, Float32Array>;
  /** Índices de los triángulos (o `null` si son líneas sueltas). */
  index: Uint32Array | null;
}

/** Copias de una misma pieza (caja, cilindro...) con su posición, giro y tamaño. */
export interface InstanceChunk {
  count: number;
  /** 16 números por copia (matriz por columnas). */
  matrices: Float32Array;
  /** Color de cada copia, en espacio lineal. */
  colors: Float32Array;
  /** Canal de cada copia (índice en la lista de canales del trozo, o −1 si no tiene). */
  channels: Float32Array;
  floors: Float32Array;
  /** Opacidad de cada copia (1 = maciza). */
  opacity: Float32Array;
  /** Símbolo del mecanismo al que pertenece cada copia (su número en `SYMBOL_KEYS`), o −1 si no es de un mecanismo. */
  symbols: Float32Array;
}

/** Tipos de copias: cada uno es una sola llamada de dibujo para todo el edificio. */
export type InstanceKind = "litBox" | "litCylinder" | "unlitBox" | "unlitSphere" | "glassBox" | "doorPanel" | "doorMetal";

/** Imagen de datos del suelo de una planta: el color lo pone el visor según el tema. */
export interface SurfaceData {
  width: number;
  height: number;
  /** Lado de cada píxel, en metros. */
  texel: number;
  /** Esquina del píxel (0, 0) en el mundo (X) y en el plano (Z = −Y). */
  x0: number;
  z0: number;
  /**
   * RGBA por píxel. R: clase (0 fuera, 1 baldosa, 2 tarima, 3 paso de hueco,
   * 4 huella de muro) + 8 si hay dintel encima + 16 × sombra del sol (0–15).
   * G: sombra junto a las paredes. B: luz de los puntos de luz. A: sombra de apoyo.
   */
  data: Uint8Array;
  /** Unidad de cada píxel: índice en `unitKeys` + 1, o 0. */
  units: Uint8Array;
  unitKeys: string[];
}

export interface FloorBase {
  floorIndex: number;
  /** Altura del suelo de la planta en el mundo (sin separar). */
  elevation: number;
  ceilingM: number;
  routeLevel: "ceiling" | "floor";
  /** Caja de la planta en el mundo (X y Z). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  surface: SurfaceData;
  /** Atributos: position, normal, aShade, aKind (0 da a una estancia, 1 a dos, 2 a ninguna), aFloor. */
  walls: MeshChunk;
  /** Atributos: position, aRole (0 arista, 1 marco de vidrio, 2 traza de carpintería), aFloor. */
  lines: MeshChunk;
  /** Atributos: position, aFloor. */
  glass: MeshChunk;
  instances: Partial<Record<InstanceKind, InstanceChunk>>;
  /** Hojas de puerta: ax, az, bx, bz, toM por hoja (en el mundo; alturas desde el suelo de la planta). */
  doors: Float32Array;
  /** Caras de muro: ax, az, bx, bz, fromM, toM, kind, nx, nz (normal hacia donde se pinta). */
  faces: Float32Array;
  /** Celdas por las que se puede caminar (misma cuadrícula que el análisis de la planta). */
  walkable: Uint8Array;
}

export interface ChannelInfo {
  key: string;
  color: string;
  radiusM: number;
}

/** Datos de picado de un tramo: 10 números por tramo. */
export const SEGMENT_STRIDE = 10;

export interface PointPick {
  id: number;
  kind: string;
  /** Símbolo con el que se dibuja (número en `SYMBOL_KEYS`): si su tipo está oculto, no se puede tocar. */
  symbol: number;
  /** Canal (índice en la lista de canales del trozo) o −1. */
  channel: number;
  circuitId: string | null;
  /** Posición del mecanismo (un poco fuera de la pared). */
  x: number;
  y: number;
  z: number;
  /** Hacia dónde mira, en el mundo (0, 0 si no mira a ningún lado). */
  fx: number;
  fz: number;
  floorIndex: number;
}

export interface FloorInstall {
  floorIndex: number;
  model: ModelKind;
  channels: ChannelInfo[];
  /** Atributos: position (eje del tubo), normal, aAxis, aAlong, aChannel, aFloors (planta del extremo + 1024 × planta del otro). */
  conduits: MeshChunk;
  /** Los mismos tubos con menos detalle, para verlos de lejos (mismos atributos). */
  conduitsFar: MeshChunk;
  /** Atributos: position, normal, aChannel, aFloors, aWire (papel del conductor + vuelta / 1,01). */
  wires: MeshChunk;
  instances: Partial<Record<InstanceKind, InstanceChunk>>;
  /** Símbolos de lejos. Atributos: position, aSymbol (número en `SYMBOL_KEYS`), aSize, aChannel, aFloor. */
  dots: MeshChunk;
  /** Atributos: position (centro), aChannel, aFloor. */
  halos: MeshChunk;
  /** ax, ay, az, bx, by, bz, canal, punto (−1), parte (0 subida, 1 recorrido, 2 bajada, 3 enlace), planta del extremo b. */
  segments: Float32Array;
  points: PointPick[];
}

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Píxeles de la imagen del suelo en su lado más largo, como mucho. */
const SURFACE_MAX_PX = 1280;
/** Hasta dónde llega un dintel sobre el paso de su hueco, en metros. */
const LINTEL_REACH_M = 0.4;
/** De dónde viene el sol (vector hacia el sol en el mundo). */
export const SUN_DIRECTION = { x: -0.38, y: 1, z: 0.3 };
/** Rodapié: alto y cuánto se oscurece. */
const BASEBOARD_M = 0.08;
const BASEBOARD_SHADE = 0.6;
/** Hoja de puerta: grueso y altura de la maneta. */
const LEAF_THICKNESS_M = 0.04;
const HANDLE_HEIGHT_M = 1.05;
/** Mecanismos. */
const PLATE_M = 0.082;
const BOX_DEPTH_M = 0.032;
const PANEL_HEIGHT_M = 0.42;
const PANEL_DEPTH_M = 0.1;
const BREAKER_WIDTH_M = 0.018;
/**
 * Lado en pantalla (píxeles CSS) del recuadro del símbolo de un mecanismo, de
 * un cuadro y de las piezas comunes del edificio. El símbolo con su borde
 * ocupa unas tres cuartas partes del recuadro (unos 18, 21 y 23 píxeles).
 */
const SYMBOL_PX = 23;
const SYMBOL_PANEL_PX = 27;
const SYMBOL_COMMON_PX = 29;
/** Tramos de tubo de como mucho un metro (el grosor mínimo se calcula en cada anillo). */
const TUBE_PIECE_M = 1;
const CONDUIT_SIDES = 12;
/** Codos: una esfera algo más basta que el tubo (solo se ve el cuarto de fuera). */
const JOINT_SIDES = 8;
/** De lejos (unos pocos píxeles de grueso) basta un tubo de seis caras sin trozos y un octaedro en los codos. */
const FAR_CONDUIT_SIDES = 6;
const WIRE_SIDES = 8;
const WIRE_JOINT_SIDES = 6;
/** Forjado y piezas comunes del edificio. */
const SLAB_DRAW_M = 0.18;
const LINK_INSET_M = 0.12;
const INDIVIDUAL_RADIUS_M = 0.016;
const GENERAL_RADIUS_M = 0.045;
const PRINCIPAL_RADIUS_M = 0.04;
const TELECOM_RADIUS_M = 0.01;
const SECONDARY_RADIUS_M = 0.02;

/** Colores fijos de las piezas (no cambian con el tema). */
const PIECE_COLORS = {
  white: "#f3f4f7",
  offWhite: "#e2e5eb",
  dark: "#1c2333",
  body: "#cdd3de",
  smoked: "#2a3246",
  lamp: "#ffe6ad",
  wood: "#d2b088",
  metal: "#c3c8d0",
  meters: "#64748b",
  ghost: "#94a3b8",
};

/** Cable de cada servicio de telecomunicaciones (como en el cálculo). */
const CABLE_OF_SERVICE: Record<string, TelecomCable | null> = { data: "utp", rtv: "coax", tba: "coax", fiber: "fiber", configurable: null, generic: null };

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

/** Color #rrggbb a valores lineales (como los usa three.js para la luz). */
export function linearRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  const channel = (byte: number) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [channel((value >> 16) & 255), channel((value >> 8) & 255), channel(value & 255)];
}

/** Desenfoque de caja en las dos direcciones. */
function boxBlur(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return values;
  const pass = (source: Float32Array, horizontal: boolean): Float32Array => {
    const result = new Float32Array(source.length);
    const lines = horizontal ? height : width;
    const count = horizontal ? width : height;
    const stride = horizontal ? 1 : width;
    for (let line = 0; line < lines; line++) {
      const start = horizontal ? line * width : line;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += source[start + Math.min(count - 1, Math.max(0, i)) * stride];
      for (let i = 0; i < count; i++) {
        result[start + i * stride] = sum / (2 * radius + 1);
        sum += source[start + Math.min(count - 1, i + radius + 1) * stride] - source[start + Math.max(0, i - radius) * stride];
      }
    }
    return result;
  };
  return pass(pass(values, true), false);
}

/** Lista de números que crece sin copiar a cada paso. */
class Floats {
  array: Float32Array;
  length = 0;
  constructor(capacity = 1024) {
    this.array = new Float32Array(capacity);
  }
  push(...values: number[]) {
    if (this.length + values.length > this.array.length) {
      const next = new Float32Array(Math.max(this.array.length * 2, this.length + values.length));
      next.set(this.array.subarray(0, this.length));
      this.array = next;
    }
    for (const value of values) this.array[this.length++] = value;
  }
  done(): Float32Array {
    return this.array.slice(0, this.length);
  }
}

class Indices {
  array = new Uint32Array(1024);
  length = 0;
  push(...values: number[]) {
    if (this.length + values.length > this.array.length) {
      const next = new Uint32Array(Math.max(this.array.length * 2, this.length + values.length));
      next.set(this.array.subarray(0, this.length));
      this.array = next;
    }
    for (const value of values) this.array[this.length++] = value;
  }
  done(): Uint32Array {
    return this.array.slice(0, this.length);
  }
}

/** Matriz de una copia: sitio (t), giro alrededor de Y (del grupo) y de X (de la pieza) y tamaño (s). */
function compose(target: Floats, tx: number, ty: number, tz: number, rotY: number, rotX: number, sx: number, sy: number, sz: number) {
  const cy = Math.cos(rotY);
  const sY = Math.sin(rotY);
  const cx = Math.cos(rotX);
  const sX = Math.sin(rotX);
  // R = Ry · Rx; columnas de R multiplicadas por la escala.
  const r00 = cy;
  const r01 = sY * sX;
  const r02 = sY * cx;
  const r10 = 0;
  const r11 = cx;
  const r12 = -sX;
  const r20 = -sY;
  const r21 = cy * sX;
  const r22 = cy * cx;
  target.push(r00 * sx, r10 * sx, r20 * sx, 0, r01 * sy, r11 * sy, r21 * sy, 0, r02 * sz, r12 * sz, r22 * sz, 0, tx, ty, tz, 1);
}

/** Juego de copias en construcción. */
class Instances {
  matrices = new Floats(16 * 64);
  colors = new Floats(3 * 64);
  channels = new Floats(64);
  floors = new Floats(64);
  opacity = new Floats(64);
  symbols = new Floats(64);
  count = 0;
  add(tx: number, ty: number, tz: number, rotY: number, rotX: number, sx: number, sy: number, sz: number, color: string, channel: number, floor: number, opacity = 1, symbol = -1) {
    compose(this.matrices, tx, ty, tz, rotY, rotX, sx, sy, sz);
    this.colors.push(...linearRgb(color));
    this.channels.push(channel);
    this.floors.push(floor);
    this.opacity.push(opacity);
    this.symbols.push(symbol);
    this.count++;
  }
  done(): InstanceChunk {
    return {
      count: this.count,
      matrices: this.matrices.done(),
      colors: this.colors.done(),
      channels: this.channels.done(),
      floors: this.floors.done(),
      opacity: this.opacity.done(),
      symbols: this.symbols.done(),
    };
  }
}

class InstanceSet {
  private sets = new Map<InstanceKind, Instances>();
  of(kind: InstanceKind): Instances {
    let set = this.sets.get(kind);
    if (!set) {
      set = new Instances();
      this.sets.set(kind, set);
    }
    return set;
  }
  done(): Partial<Record<InstanceKind, InstanceChunk>> {
    const result: Partial<Record<InstanceKind, InstanceChunk>> = {};
    for (const [kind, set] of this.sets) if (set.count > 0) result[kind] = set.done();
    return result;
  }
}

// ---------------------------------------------------------------------------
// Encaje del edificio
// ---------------------------------------------------------------------------

/** Centro del edificio y cota más baja: lo mismo en el trabajador y en la página. */
export function buildingFrame(building: BuildingAnalysis): BuildingFrame {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let baseM = Infinity;
  for (const floor of building.floors) {
    const { grid } = floor.analysis.floor;
    minX = Math.min(minX, grid.originX + floor.offset.x);
    minY = Math.min(minY, grid.originY + floor.offset.y);
    maxX = Math.max(maxX, grid.originX + grid.nx * grid.cell + floor.offset.x);
    maxY = Math.max(maxY, grid.originY + grid.ny * grid.cell + floor.offset.y);
    baseM = Math.min(baseM, floor.elevationM);
  }
  if (!Number.isFinite(minX)) return { originX: 0, originY: 0, baseM: 0 };
  return { originX: (minX + maxX) / 2, originY: (minY + maxY) / 2, baseM };
}

/** Paso del plano de una planta al mundo. */
export interface Placer {
  x: (planX: number) => number;
  z: (planY: number) => number;
  /** Altura en el mundo de una altura medida desde el suelo de la planta. */
  y: (h: number) => number;
}

export function placerOf(floor: BuildingFloor, frame: BuildingFrame): Placer {
  const elevation = floor.elevationM - frame.baseM;
  return {
    x: (planX) => planX + floor.offset.x - frame.originX,
    z: (planY) => -(planY + floor.offset.y - frame.originY),
    y: (h) => elevation + h,
  };
}

/** Escenas de dibujo de cada planta, ya preparadas. */
export class SceneCache {
  private scenes = new Map<string, PlanScene>();
  constructor(private building: BuildingAnalysis) {}
  of(floor: BuildingFloor): PlanScene {
    let scene = this.scenes.get(floor.key);
    if (!scene) {
      scene = buildPlanScene(floor.analysis);
      this.scenes.set(floor.key, scene);
    }
    return scene;
  }
  byKey(key: string): PlanScene | null {
    const floor = this.building.floors.find((item) => item.key === key);
    return floor ? this.of(floor) : null;
  }
}

// ---------------------------------------------------------------------------
// Suelo, techo y remate: una imagen de datos
// ---------------------------------------------------------------------------

function buildSurface(floor: BuildingFloor, scene: PlanScene, place: Placer): SurfaceData {
  const analysis = floor.analysis;
  const { grid, roomIds, inside } = analysis.floor;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / SURFACE_MAX_PX));
  const width = Math.ceil(grid.nx / step);
  const height = Math.ceil(grid.ny / step);
  const texel = grid.cell * step;
  const cellAt = (px: number, py: number): number => Math.min(grid.ny - 1, py * step) * grid.nx + Math.min(grid.nx - 1, px * step);
  const size = width * height;

  // Sombra junto a las paredes: cuánto «no estancia» hay alrededor.
  const solid = new Float32Array(size);
  const covered = new Float32Array(size);
  const cells = new Int32Array(size);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const cell = cellAt(px, py);
      const index = py * width + px;
      cells[index] = cell;
      solid[index] = roomIds[cell] > 0 || scene.threshold[cell] === 1 ? 0 : 1;
      covered[index] = inside[cell];
    }
  }
  const occlusion = boxBlur(solid, width, height, Math.max(1, Math.round(0.2 / texel)));
  const spread = boxBlur(covered, width, height, Math.max(1, Math.round(0.45 / texel)));

  // Luz de cada punto de luz, solo dentro de su estancia.
  const glow = new Float32Array(size);
  const glowRadiusM = 2;
  for (const point of scene.points) {
    if (point.kind !== "light") continue;
    const cx = Math.floor((point.position.x - grid.originX) / texel);
    const cy = Math.floor((point.position.y - grid.originY) / texel);
    if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
    const room = roomIds[cellAt(cx, cy)];
    const reach = Math.ceil(glowRadiusM / texel);
    for (let py = Math.max(0, cy - reach); py <= Math.min(height - 1, cy + reach); py++) {
      for (let px = Math.max(0, cx - reach); px <= Math.min(width - 1, cx + reach); px++) {
        const gap = Math.hypot(px - cx, py - cy) / reach;
        if (gap >= 1 || roomIds[cells[py * width + px]] !== room) continue;
        glow[py * width + px] += (1 - gap) * (1 - gap);
      }
    }
  }

  // Dinteles: el paso de un hueco con muro encima.
  const lintelOver = new Uint8Array(grid.nx * grid.ny);
  for (const face of scene.faces) {
    if (face.fromM <= 0) continue;
    const dx = face.b.x - face.a.x;
    const dy = face.b.y - face.a.y;
    const lengthSq = dx * dx + dy * dy;
    const fromX = Math.max(0, Math.floor((Math.min(face.a.x, face.b.x) - LINTEL_REACH_M - grid.originX) / grid.cell));
    const toX = Math.min(grid.nx - 1, Math.floor((Math.max(face.a.x, face.b.x) + LINTEL_REACH_M - grid.originX) / grid.cell));
    const fromY = Math.max(0, Math.floor((Math.min(face.a.y, face.b.y) - LINTEL_REACH_M - grid.originY) / grid.cell));
    const toY = Math.min(grid.ny - 1, Math.floor((Math.max(face.a.y, face.b.y) + LINTEL_REACH_M - grid.originY) / grid.cell));
    for (let iy = fromY; iy <= toY; iy++) {
      for (let ix = fromX; ix <= toX; ix++) {
        const x = grid.originX + (ix + 0.5) * grid.cell;
        const y = grid.originY + (iy + 0.5) * grid.cell;
        const along = lengthSq < 1e-12 ? 0 : ((x - face.a.x) * dx + (y - face.a.y) * dy) / lengthSq;
        if (along < 0 || along > 1) continue;
        if (Math.hypot(x - (face.a.x + dx * along), y - (face.a.y + dy * along)) <= LINTEL_REACH_M) lintelOver[iy * grid.nx + ix] = 1;
      }
    }
  }

  // Sombra del sol: la altura de la sombra se arrastra en la dirección del sol
  // y baja con la pendiente de sus rayos (dos píxeles por paso, ya calculados).
  const horizontal = Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z);
  const sunX = SUN_DIRECTION.x / horizontal;
  // La Y del plano es la −Z del mundo.
  const sunY = -SUN_DIRECTION.z / horizontal;
  const drop = (2 * texel * SUN_DIRECTION.y) / horizontal;
  const shade = new Float32Array(size);
  const reach = new Float32Array(size);
  const sample = (x: number, y: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const at = (px: number, py: number) => (px < 0 || py < 0 || px >= width || py >= height ? 0 : reach[py * width + px]);
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
  // Se recorre en el orden en que los píxeles de los que se hereda ya están hechos.
  const ys = sunY < 0 ? { from: 0, to: height, by: 1 } : { from: height - 1, to: -1, by: -1 };
  const xs = sunX < 0 ? { from: 0, to: width, by: 1 } : { from: width - 1, to: -1, by: -1 };
  for (let py = ys.from; py !== ys.to; py += ys.by) {
    for (let px = xs.from; px !== xs.to; px += xs.by) {
      const index = py * width + px;
      const cell = cells[index];
      const wall = inside[cell] === 1 && roomIds[cell] === 0 && scene.threshold[cell] === 0 ? scene.ceilingM : 0;
      const carried = sample(px + sunX * 2, py + sunY * 2) - drop;
      reach[index] = Math.max(wall, carried);
      shade[index] = wall > 0 ? 0 : Math.min(1, Math.max(0, carried / 0.12));
    }
  }

  const wooden = new Set(analysis.rooms.filter((room) => room.type === "living" || room.type === "bedroom" || room.type === "hall").map((room) => room.id));
  const unitIndex = new Map(floor.unitKeys.map((key, index) => [key, index + 1]));
  const data = new Uint8Array(size * 4);
  const units = new Uint8Array(size);
  for (let index = 0; index < size; index++) {
    const cell = cells[index];
    const room = roomIds[cell];
    let kind = 0;
    if (room > 0) kind = wooden.has(room) ? 2 : 1;
    else if (scene.threshold[cell] === 1) kind = 3;
    else if (inside[cell] === 1) kind = 4;
    const lintel = lintelOver[cell] === 1 ? 8 : 0;
    const sun = Math.round(shade[index] * 15) << 4;
    data[index * 4] = kind | lintel | sun;
    data[index * 4 + 1] = Math.round(Math.min(1, occlusion[index] * 2) * 255);
    data[index * 4 + 2] = Math.round(Math.min(1, glow[index]) * 255);
    data[index * 4 + 3] = Math.round(Math.min(1, spread[index]) * 255);
    if (room > 0) units[index] = Math.min(255, unitIndex.get(floor.roomUnits[room]) ?? 0);
  }
  return {
    width,
    height,
    texel,
    x0: place.x(grid.originX),
    z0: place.z(grid.originY),
    data,
    units,
    unitKeys: floor.unitKeys,
  };
}

// ---------------------------------------------------------------------------
// Muros, huecos y puertas
// ---------------------------------------------------------------------------

const FACE_KIND: Record<WallFace["side"], number> = { left: 0, right: 0, both: 1, none: 2 };

function wallRows(face: WallFace): Array<{ h: number; shade: number }> {
  const tall = face.toM - face.fromM;
  if (face.fromM > 0 || tall < 0.8) return [{ h: face.fromM, shade: 0.9 }, { h: face.toM, shade: 0.94 }];
  // Un poco más oscuro junto al suelo y junto al techo, como la sombra de un rincón.
  const rows = [
    { h: 0.3, shade: 1 },
    { h: face.toM - 0.22, shade: 1 },
    { h: face.toM, shade: 0.88 },
  ];
  if (face.side === "none") return [{ h: 0, shade: 0.74 }, ...rows];
  // Las caras que dan a una estancia llevan rodapié.
  return [{ h: 0, shade: BASEBOARD_SHADE }, { h: BASEBOARD_M, shade: BASEBOARD_SHADE }, { h: BASEBOARD_M + 0.002, shade: 0.86 }, ...rows];
}

function buildBase(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): FloorBase {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const place = placerOf(floor, frame);
  const f = floorIndex;

  // ----- Muros -----
  const positions = new Floats(4096);
  const normals = new Floats(4096);
  const shades = new Floats(2048);
  const kinds = new Floats(2048);
  const floors = new Floats(2048);
  const index = new Indices();
  const faces = new Floats(1024);
  let vertex = 0;
  for (const face of scene.faces) {
    const dx = face.b.x - face.a.x;
    const dy = face.b.y - face.a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const frontLeft = face.side !== "right";
    const sign = frontLeft ? 1 : -1;
    // Normal en planta hacia la izquierda de a→b, en el mundo (la Y del plano es −Z).
    const nx = (-dy / length) * sign;
    const nz = (-dx / length) * sign;
    const kind = FACE_KIND[face.side];
    const rows = wallRows(face);
    const first = vertex;
    for (const row of rows) {
      for (const end of [face.a, face.b]) {
        positions.push(place.x(end.x), place.y(row.h), place.z(end.y));
        normals.push(nx, 0, nz);
        shades.push(row.shade);
        kinds.push(kind);
        floors.push(f);
        vertex++;
      }
    }
    for (let row = 0; row + 1 < rows.length; row++) {
      const a0 = first + row * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      if (frontLeft) index.push(a0, b1, b0, a0, a1, b1);
      else index.push(a0, b0, b1, a0, b1, a1);
    }
    faces.push(place.x(face.a.x), place.z(face.a.y), place.x(face.b.x), place.z(face.b.y), face.fromM, face.toM, kind, nx, nz);
  }
  const walls: MeshChunk = {
    count: vertex,
    attributes: { position: positions.done(), normal: normals.done(), aShade: shades.done(), aKind: kinds.done(), aFloor: floors.done() },
    index: index.done(),
  };

  // ----- Líneas: aristas de los muros, marcos de los vidrios y trazas de carpintería -----
  const linePositions = new Floats(4096);
  const lineRoles = new Floats(1024);
  const lineFloors = new Floats(1024);
  const line = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, role: number) => {
    linePositions.push(ax, ay, az, bx, by, bz);
    lineRoles.push(role, role);
    lineFloors.push(f, f);
  };
  for (const face of scene.faces) {
    const ax = place.x(face.a.x);
    const az = place.z(face.a.y);
    const bx = place.x(face.b.x);
    const bz = place.z(face.b.y);
    line(ax, place.y(face.fromM), az, bx, place.y(face.fromM), bz, 0);
    line(ax, place.y(face.toM), az, bx, place.y(face.toM), bz, 0);
  }
  for (const panel of scene.glass) {
    const corners: Array<[number, number, number]> = [
      [place.x(panel.a.x), place.y(0), place.z(panel.a.y)],
      [place.x(panel.b.x), place.y(0), place.z(panel.b.y)],
      [place.x(panel.b.x), place.y(panel.toM), place.z(panel.b.y)],
      [place.x(panel.a.x), place.y(panel.toM), place.z(panel.a.y)],
    ];
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % 4];
      line(corner[0], corner[1], corner[2], next[0], next[1], next[2], 1);
    });
  }
  for (const segment of floor.analysis.geometry.openings) {
    line(place.x(segment.a.x), place.y(0.012), place.z(segment.a.y), place.x(segment.b.x), place.y(0.012), place.z(segment.b.y), 2);
  }
  const lines: MeshChunk = {
    count: linePositions.length / 3,
    attributes: { position: linePositions.done(), aRole: lineRoles.done(), aFloor: lineFloors.done() },
    index: null,
  };

  // ----- Vidrios -----
  const glassPositions = new Floats(1024);
  const glassFloors = new Floats(256);
  const glassIndex = new Indices();
  let glassVertex = 0;
  for (const panel of scene.glass) {
    const first = glassVertex;
    for (const [end, h] of [
      [panel.a, 0],
      [panel.b, 0],
      [panel.b, panel.toM],
      [panel.a, panel.toM],
    ] as Array<[Point2, number]>) {
      glassPositions.push(place.x(end.x), place.y(h), place.z(end.y));
      glassFloors.push(f);
      glassVertex++;
    }
    glassIndex.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const glass: MeshChunk = { count: glassVertex, attributes: { position: glassPositions.done(), aFloor: glassFloors.done() }, index: glassIndex.done() };

  // ----- Puertas -----
  const instances = new InstanceSet();
  const doors = new Floats(256);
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
  for (const leaf of scene.leaves) {
    const ax = place.x(leaf.a.x);
    const az = place.z(leaf.a.y);
    const bx = place.x(leaf.b.x);
    const bz = place.z(leaf.b.y);
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.25) continue;
    const cx = (ax + bx) / 2;
    const cz = (az + bz) / 2;
    // El eje X de la hoja va de un canto al otro.
    const rotY = -Math.atan2(bz - az, bx - ax);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    // Punto de la hoja (x a lo largo, z a través) en el mundo.
    const at = (x: number, y: number, z: number): [number, number, number] => [cx + x * cos + z * sin, place.y(y), cz - x * sin + z * cos];
    const door = doors.length / 5;
    doors.push(ax, az, bx, bz, leaf.toM);
    instances.of("doorPanel").add(...at(0, leaf.toM / 2, 0), rotY, 0, length, leaf.toM, LEAF_THICKNESS_M, PIECE_COLORS.wood, door, f);
    const free = gapToWalls(leaf.b) >= gapToWalls(leaf.a) ? 1 : -1;
    const along = free * (length / 2 - 0.09);
    const handle = Math.min(HANDLE_HEIGHT_M, leaf.toM - 0.2);
    instances.of("doorMetal").add(...at(along, handle, 0), rotY, 0, 0.02, 0.02, LEAF_THICKNESS_M + 0.09, PIECE_COLORS.metal, door, f);
    for (const side of [1, -1]) {
      instances.of("doorMetal").add(...at(along - free * 0.045, handle, side * (LEAF_THICKNESS_M / 2 + 0.04)), rotY, 0, 0.11, 0.018, 0.018, PIECE_COLORS.metal, door, f);
    }
  }

  // ----- Forjado y copias de la planta tipo -----
  const bounds = { minX: place.x(scene.bounds.minX), maxX: place.x(scene.bounds.maxX), minZ: place.z(scene.bounds.maxY), maxZ: place.z(scene.bounds.minY) };
  if (!building.single) {
    const width = bounds.maxX - bounds.minX;
    const depth = bounds.maxZ - bounds.minZ;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minZ + bounds.maxZ) / 2;
    // El color del canto lo pone el tema (canal −2).
    instances.of("litBox").add(cx, place.y(-SLAB_DRAW_M / 2 - 0.002), cz, 0, 0, width, SLAB_DRAW_M, depth, PIECE_COLORS.ghost, -2, f);
    for (let copy = 1; copy < floor.repeat; copy++) {
      instances.of("glassBox").add(cx, place.y(copy * floor.heightM + floor.clearHeightM / 2), cz, 0, 0, width, floor.clearHeightM, depth, PIECE_COLORS.ghost, -3, f, 0.14);
    }
  }

  return {
    floorIndex,
    elevation: place.y(0),
    ceilingM: scene.ceilingM,
    routeLevel: scene.routeLevel,
    bounds,
    surface: buildSurface(floor, scene, place),
    walls,
    lines,
    glass,
    instances: instances.done(),
    doors: doors.done(),
    faces: faces.done(),
    walkable: scene.walkable,
  };
}

// ---------------------------------------------------------------------------
// Tubos y conductores
// ---------------------------------------------------------------------------

interface TubeSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  channel: number;
  floorA: number;
  floorB: number;
  pointId: number;
  part: number;
}

const PART_CODE = { riser: 0, route: 1, drop: 2, link: 3 } as const;

/** Anillos de tubos (radio en el material) y de conductores (radio fijo), con codos esféricos. */
class TubeBuilder {
  positions = new Floats(8192);
  normals = new Floats(8192);
  axes = new Floats(8192);
  alongs = new Floats(4096);
  channels = new Floats(4096);
  floors = new Floats(4096);
  wires = new Floats(4096);
  index = new Indices();
  vertex = 0;
  /** `pieces`: partir los tramos largos en trozos de un metro (de cerca hace falta para el grosor mínimo). */
  constructor(
    private conduit: boolean,
    private pieces = conduit,
  ) {}

  private push(cx: number, cy: number, cz: number, nx: number, ny: number, nz: number, radius: number, axis: [number, number, number], along: number, channel: number, floors: number, wire: number) {
    this.positions.push(cx + nx * radius, cy + ny * radius, cz + nz * radius);
    this.normals.push(nx, ny, nz);
    if (this.conduit) {
      this.axes.push(axis[0], axis[1], axis[2]);
      this.alongs.push(along);
    } else this.wires.push(wire);
    this.channels.push(channel);
    this.floors.push(floors);
    this.vertex++;
  }

  /** Un tramo recto (en trozos de como mucho un metro si es un tubo). */
  segment(s: TubeSegment, sides: number, radius: number, offset: [number, number, number], role: number) {
    let dx = s.bx - s.ax;
    let dy = s.by - s.ay;
    let dz = s.bz - s.az;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return;
    dx /= length;
    dy /= length;
    dz /= length;
    // Dos direcciones perpendiculares al tubo, con side × up = eje.
    let sx: number;
    let sy: number;
    let sz: number;
    if (Math.abs(dy) > 0.99) {
      sx = 1;
      sy = 0;
      sz = 0;
    } else {
      // (0, 1, 0) × eje, normalizado y con el signo cambiado.
      sx = -dz;
      sy = 0;
      sz = dx;
      const n = Math.hypot(sx, sz);
      sx = -sx / n;
      sz = -sz / n;
    }
    const ux = dy * sz - dz * sy;
    const uy = dz * sx - dx * sz;
    const uz = dx * sy - dy * sx;
    const pieces = this.pieces ? Math.max(1, Math.ceil(length / TUBE_PIECE_M)) : 1;
    const first = this.vertex;
    for (let step = 0; step <= pieces; step++) {
      const t = step / pieces;
      // Cada extremo es de su planta (los montantes van de una a otra).
      const floors = (t < 0.5 ? s.floorA : s.floorB) + 1024 * (t < 0.5 ? s.floorB : s.floorA);
      const cx = s.ax + (s.bx - s.ax) * t + offset[0];
      const cy = s.ay + (s.by - s.ay) * t + offset[1];
      const cz = s.az + (s.bz - s.az) * t + offset[2];
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const c = Math.cos(angle);
        const n = Math.sin(angle);
        this.push(cx, cy, cz, sx * c + ux * n, sy * c + uy * n, sz * c + uz * n, radius, [dx, dy, dz], t * length, s.channel, floors, role + (i / sides) / 1.01);
      }
    }
    const ring = sides + 1;
    for (let step = 0; step < pieces; step++) {
      for (let i = 0; i < sides; i++) {
        const a0 = first + step * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        this.index.push(a0, a1, b0, a1, b1, b0);
      }
    }
  }

  /** Codo o punta: una esfera del mismo radio. */
  joint(x: number, y: number, z: number, sides: number, radius: number, channel: number, floors: number, role: number) {
    const rings = Math.max(3, Math.floor(sides / 2));
    const first = this.vertex;
    for (let j = 0; j <= rings; j++) {
      const latitude = (j / rings - 0.5) * Math.PI;
      for (let i = 0; i <= sides; i++) {
        const longitude = (i / sides) * Math.PI * 2;
        this.push(x, y, z, Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude), radius, [0, 0, 0], 0, channel, floors, role + (i / sides) / 1.01);
      }
    }
    const ring = sides + 1;
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < sides; i++) {
        const a0 = first + j * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        this.index.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }

  /** Codo de lejos: un octaedro (seis vértices), que a unos pocos píxeles se ve redondo. */
  lowJoint(x: number, y: number, z: number, channel: number, floors: number) {
    const first = this.vertex;
    const directions: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [nx, ny, nz] of directions) this.push(x, y, z, nx, ny, nz, 0, [0, 0, 0], 0, channel, floors, 0);
    // Caras con la normal hacia fuera (orden antihorario visto desde fuera).
    const faces: Array<[number, number, number]> = [
      [0, 2, 4],
      [2, 1, 4],
      [1, 3, 4],
      [3, 0, 4],
      [2, 0, 5],
      [1, 2, 5],
      [3, 1, 5],
      [0, 3, 5],
    ];
    for (const [a, b, c] of faces) this.index.push(first + a, first + b, first + c);
  }

  done(): MeshChunk {
    const attributes: Record<string, Float32Array> = { position: this.positions.done(), normal: this.normals.done(), aChannel: this.channels.done(), aFloors: this.floors.done() };
    if (this.conduit) {
      attributes.aAxis = this.axes.done();
      attributes.aAlong = this.alongs.done();
    } else attributes.aWire = this.wires.done();
    return { count: this.vertex, attributes, index: this.index.done() };
  }
}

/**
 * Sitio de cada conductor dentro del tubo, en el mundo: repartidos en altura y
 * en planta a la vez, para que se vean separados en un tramo horizontal y en
 * una bajada.
 */
export function conductorOffsets(wireRadiusM: number): Array<[number, number, number]> {
  const rise = 2.1 * wireRadiusM;
  const spread = 1.25 * wireRadiusM;
  return [0, 1, 2].map((index) => {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6;
    return [Math.cos(angle) * spread, (1 - index) * rise, Math.sin(angle) * spread];
  });
}

/** Puntas de los tramos donde hace falta codo: las que no siguen recto. */
function jointsOf(segments: TubeSegment[]): Array<{ x: number; y: number; z: number; channel: number; floors: number }> {
  const ends = new Map<string, { x: number; y: number; z: number; channel: number; floors: number; directions: Array<[number, number, number]> }>();
  for (const s of segments) {
    const length = Math.hypot(s.bx - s.ax, s.by - s.ay, s.bz - s.az);
    if (length < 1e-6) continue;
    const direction: [number, number, number] = [(s.bx - s.ax) / length, (s.by - s.ay) / length, (s.bz - s.az) / length];
    for (const [x, y, z, floor, other] of [
      [s.ax, s.ay, s.az, s.floorA, s.floorB],
      [s.bx, s.by, s.bz, s.floorB, s.floorA],
    ]) {
      const key = `${s.channel}|${Math.round(x * 1e4)}|${Math.round(y * 1e4)}|${Math.round(z * 1e4)}`;
      let end = ends.get(key);
      if (!end) {
        end = { x, y, z, channel: s.channel, floors: floor + 1024 * other, directions: [] };
        ends.set(key, end);
      }
      end.directions.push(direction);
    }
  }
  const result: Array<{ x: number; y: number; z: number; channel: number; floors: number }> = [];
  for (const end of ends.values()) {
    // Dos tramos en línea no necesitan codo.
    if (end.directions.length === 2) {
      const [a, b] = end.directions;
      if (Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) > 0.999) continue;
    }
    result.push(end);
  }
  return result;
}

function buildTubes(segments: TubeSegment[], wireRadius: Map<number, number>): { conduits: MeshChunk; conduitsFar: MeshChunk; wires: MeshChunk } {
  const conduits = new TubeBuilder(true);
  const far = new TubeBuilder(true, false);
  const wires = new TubeBuilder(false);
  for (const s of segments) {
    conduits.segment(s, CONDUIT_SIDES, 0, [0, 0, 0], 0);
    far.segment(s, FAR_CONDUIT_SIDES, 0, [0, 0, 0], 0);
  }
  const joints = jointsOf(segments);
  for (const joint of joints) {
    conduits.joint(joint.x, joint.y, joint.z, JOINT_SIDES, 0, joint.channel, joint.floors, 0);
    far.lowJoint(joint.x, joint.y, joint.z, joint.channel, joint.floors);
  }
  // Conductores: solo en los circuitos que los llevan dibujados.
  for (const s of segments) {
    const radius = wireRadius.get(s.channel);
    if (!radius) continue;
    conductorOffsets(radius).forEach((offset, role) => wires.segment(s, WIRE_SIDES, radius, offset, role));
  }
  for (const joint of joints) {
    const radius = wireRadius.get(joint.channel);
    if (!radius) continue;
    conductorOffsets(radius).forEach((offset, role) => wires.joint(joint.x + offset[0], joint.y + offset[1], joint.z + offset[2], WIRE_JOINT_SIDES, radius, joint.channel, joint.floors, role));
  }
  return { conduits: conduits.done(), conduitsFar: far.done(), wires: wires.done() };
}

// ---------------------------------------------------------------------------
// Mecanismos, puntos de color y halos
// ---------------------------------------------------------------------------

function addMechanism(instances: InstanceSet, point: PointScene, place: Placer, floor: number, channel: number, colorOfChannel: (id: string) => string, channelOf: (id: string | null) => number, symbol: number) {
  const gx = place.x(point.position.x);
  const gy = place.y(point.position.h);
  const gz = place.z(point.position.y);
  const rotY = point.facing ? Math.atan2(point.facing.x, -point.facing.y) : 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const at = (x: number, y: number, z: number): [number, number, number] => [gx + x * cos + z * sin, gy + y, gz - x * sin + z * cos];
  const box = (kind: InstanceKind, x: number, y: number, z: number, w: number, h: number, d: number, color: string, part = channel, rotX = 0, opacity = 1) =>
    instances.of(kind).add(...at(x, y, z), rotY, rotX, w, h, d, color, part, floor, opacity, symbol);
  const disc = (x: number, y: number, z: number, radius: number, depth: number, color: string) => instances.of("litCylinder").add(...at(x, y, z), rotY, Math.PI / 2, radius, depth, radius, color, channel, floor, 1, symbol);
  const front = BOX_DEPTH_M;
  const wallBox = () => {
    box("litBox", 0, 0, BOX_DEPTH_M / 2, PLATE_M, PLATE_M, BOX_DEPTH_M, PIECE_COLORS.white);
    box("unlitBox", 0, -0.033, BOX_DEPTH_M + 0.001, 0.05, 0.005, 0.002, point.circuitId ? colorOfChannel(point.circuitId) : pointColor(point.kind));
  };
  switch (point.kind) {
    case "light":
      instances.of("litCylinder").add(...at(0, -0.007, 0), rotY, 0, 0.062, 0.014, 0.062, PIECE_COLORS.white, channel, floor, 1, symbol);
      instances.of("unlitSphere").add(...at(0, -0.016, 0), rotY, 0, 0.046, 0.023, 0.046, PIECE_COLORS.lamp, channel, floor, 1, symbol);
      break;
    case "panel": {
      const width = point.widthM ?? 0.3;
      box("litBox", 0, 0, PANEL_DEPTH_M / 2, width, PANEL_HEIGHT_M, PANEL_DEPTH_M, PIECE_COLORS.body);
      const count = point.circuitIds.length;
      const row = Math.min(width - 0.05, Math.max(count, 4) * BREAKER_WIDTH_M + 0.02);
      box("litBox", 0, 0.03, PANEL_DEPTH_M + 0.002, row, 0.1, 0.004, PIECE_COLORS.dark);
      point.circuitIds.forEach((id, index) => {
        const x = (index - (count - 1) / 2) * BREAKER_WIDTH_M;
        box("litBox", x, 0.03, PANEL_DEPTH_M + 0.008, BREAKER_WIDTH_M - 0.002, 0.07, 0.012, PIECE_COLORS.white);
        box("unlitBox", x, 0.036, PANEL_DEPTH_M + 0.017, 0.007, 0.016, 0.008, colorOfChannel(id), channelOf(id));
      });
      box("glassBox", 0, 0, PANEL_DEPTH_M + 0.026, width - 0.03, PANEL_HEIGHT_M - 0.06, 0.006, PIECE_COLORS.smoked, channel, 0, 0.72);
      break;
    }
    case "switch":
      wallBox();
      box("litBox", 0, 0.003, front + 0.003, 0.056, 0.056, 0.007, PIECE_COLORS.offWhite, channel, 0.07);
      break;
    case "telecom":
      wallBox();
      box("litBox", 0, 0.004, front + 0.001, 0.016, 0.014, 0.003, PIECE_COLORS.dark);
      break;
    case "automation":
      wallBox();
      box("litBox", 0, 0.006, front + 0.001, 0.044, 0.03, 0.002, PIECE_COLORS.dark);
      break;
    case "ev":
      box("litBox", 0, 0, 0.055, 0.2, 0.3, 0.11, PIECE_COLORS.body);
      box("unlitBox", 0, 0.09, 0.111, 0.12, 0.012, 0.003, "#22c55e");
      break;
    default:
      // Bases de enchufe de todo tipo.
      wallBox();
      disc(0, 0.003, front + 0.001, 0.0205, 0.002, PIECE_COLORS.offWhite);
      disc(-0.0095, 0.003, front + 0.0015, 0.0024, 0.0024, PIECE_COLORS.dark);
      disc(0.0095, 0.003, front + 0.0015, 0.0024, 0.0024, PIECE_COLORS.dark);
  }
}

/** Trozo de instalación en construcción: canales, tramos, mecanismos y puntos. */
class InstallBuilder {
  channels: ChannelInfo[] = [];
  private channelIndex = new Map<string, number>();
  wireRadius = new Map<number, number>();
  segments: TubeSegment[] = [];
  instances = new InstanceSet();
  points: PointPick[] = [];
  dots = { positions: new Floats(), symbols: new Floats(), sizes: new Floats(), channels: new Floats(), floors: new Floats(), count: 0 };
  halos = { positions: new Floats(), channels: new Floats(), floors: new Floats(), count: 0 };

  channel(key: string, color: string, radiusM: number): number {
    let index = this.channelIndex.get(key);
    if (index === undefined) {
      index = this.channels.length;
      this.channels.push({ key, color, radiusM });
      this.channelIndex.set(key, index);
    }
    return index;
  }

  tube(a: [number, number, number], b: [number, number, number], channel: number, floorA: number, floorB: number, part: number, pointId: number | null) {
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-5) return;
    this.segments.push({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], channel, floorA, floorB, pointId: pointId ?? -1, part });
  }

  /** Símbolo de lejos en un sitio del mundo (`size` en píxeles de pantalla). */
  marker(x: number, y: number, z: number, symbol: SymbolKey, size: number, channel: number, floor: number) {
    this.dots.positions.push(x, y, z);
    this.dots.symbols.push(SYMBOL_INDEX[symbol]);
    this.dots.sizes.push(size);
    this.dots.channels.push(channel);
    this.dots.floors.push(floor);
    this.dots.count++;
  }

  point(point: PointScene, place: Placer, floor: number, channel: number, colorOfChannel: (id: string) => string, channelOf: (id: string | null) => number, symbol: SymbolKey | null = symbolOfPoint(point.kind, point.wet)) {
    const symbolIndex = symbol ? SYMBOL_INDEX[symbol] : -1;
    addMechanism(this.instances, point, place, floor, channel, colorOfChannel, channelOf, symbolIndex);
    const out = point.facing ? 0.03 : 0;
    const fx = point.facing ? point.facing.x : 0;
    const fz = point.facing ? -point.facing.y : 0;
    this.points.push({
      id: point.id,
      kind: point.kind,
      symbol: symbolIndex,
      channel,
      circuitId: point.circuitId,
      x: place.x(point.position.x) + fx * out,
      y: place.y(point.position.h),
      z: place.z(point.position.y) + fz * out,
      fx,
      fz,
      floorIndex: floor,
    });
    // Símbolo de lejos, un poco separado de la pared o del techo.
    if (symbol) {
      const far = point.facing ? 0.05 : 0;
      this.marker(place.x(point.position.x) + fx * far, place.y(point.position.h - (point.kind === "light" ? 0.05 : 0)), place.z(point.position.y) + fz * far, symbol, point.kind === "panel" ? SYMBOL_PANEL_PX : SYMBOL_PX, channel, floor);
    }
    if (point.kind === "light") {
      this.halos.positions.push(place.x(point.position.x), place.y(point.position.h - 0.04), place.z(point.position.y));
      this.halos.channels.push(channel);
      this.halos.floors.push(floor);
      this.halos.count++;
    }
  }

  done(floorIndex: number, model: ModelKind): FloorInstall {
    const { conduits, conduitsFar, wires } = buildTubes(this.segments, this.wireRadius);
    const segments = new Float32Array(this.segments.length * SEGMENT_STRIDE);
    this.segments.forEach((s, i) => {
      segments.set([s.ax, s.ay, s.az, s.bx, s.by, s.bz, s.channel, s.pointId, s.part, s.floorB], i * SEGMENT_STRIDE);
    });
    return {
      floorIndex,
      model,
      channels: this.channels,
      conduits,
      conduitsFar,
      wires,
      instances: this.instances.done(),
      dots: {
        count: this.dots.count,
        attributes: {
          position: this.dots.positions.done(),
          aSymbol: this.dots.symbols.done(),
          aSize: this.dots.sizes.done(),
          aChannel: this.dots.channels.done(),
          aFloor: this.dots.floors.done(),
        },
        index: null,
      },
      halos: { count: this.halos.count, attributes: { position: this.halos.positions.done(), aChannel: this.halos.channels.done(), aFloor: this.halos.floors.done() }, index: null },
      segments,
      points: this.points,
    };
  }
}

/** Clave del canal de un circuito. */
export const circuitChannel = (id: string) => `c:${id}`;
/** Canal de lo que no pertenece a ningún circuito (cuadros, PAU...) en cada modelo. */
export const NONE_CHANNEL: Record<ModelKind, string> = { electric: "none:electric", telecom: "none:telecom" };

function buildElectric(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): FloorInstall {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const place = placerOf(floor, frame);
  const builder = new InstallBuilder();
  const codeOf = new Map(scene.circuits.map((circuit) => [circuit.id, circuit.code]));
  for (const circuit of building.circuits) if (!codeOf.has(circuit.id)) codeOf.set(circuit.id, circuit.code);
  const colorOfCircuit = (id: string) => circuitColor(codeOf.get(id) ?? id);
  const none = builder.channel(NONE_CHANNEL.electric, "#64748b", 0);
  const channelOf = (id: string | null) => (id ? builder.channel(circuitChannel(id), colorOfCircuit(id), scene.circuits.find((item) => item.id === id)?.conduitRadiusM ?? 0.01) : none);

  for (const circuit of scene.circuits) {
    const channel = builder.channel(circuitChannel(circuit.id), colorOfCircuit(circuit.id), circuit.conduitRadiusM);
    builder.wireRadius.set(channel, circuit.wireRadiusM);
    for (const run of circuit.runs) {
      builder.tube([place.x(run.a.x), place.y(run.a.h), place.z(run.a.y)], [place.x(run.b.x), place.y(run.b.h), place.z(run.b.y)], channel, floorIndex, floorIndex, PART_CODE[run.part], run.pointId);
    }
  }
  // Mecanismos: en una vivienda suelta todos; en un edificio, los de telecomunicaciones van en su modelo.
  for (const point of scene.points) {
    if (point.kind === "ignored" || (!building.single && point.kind === "telecom")) continue;
    builder.point(point, place, floorIndex, channelOf(point.circuitId), colorOfCircuit, channelOf);
  }

  if (!building.single) {
    // Derivaciones individuales y LGA por esta planta.
    const level = building.options.plan.routeLevel === "ceiling" ? floor.clearHeightM - LINK_INSET_M : LINK_INSET_M;
    const individual = builder.channel("link:individual", LINK_COLORS.individual, INDIVIDUAL_RADIUS_M);
    const general = builder.channel("link:general", LINK_COLORS.general, GENERAL_RADIUS_M);
    const flat = (segments: Array<{ a: Point2; b: Point2 }>, channel: number) => {
      for (const segment of segments) builder.tube([place.x(segment.a.x), place.y(level), place.z(segment.a.y)], [place.x(segment.b.x), place.y(level), place.z(segment.b.y)], channel, floorIndex, floorIndex, 3, null);
    };
    for (const line of building.links.lines) for (const part of line.parts) if (part.floorKey === floor.key) flat(part.segments, individual);
    for (const part of building.links.general?.parts ?? []) if (part.floorKey === floor.key) flat(part.segments, general);
    for (const meters of building.links.meters) {
      if (meters.floorKey !== floor.key) continue;
      const height = building.options.link.heightsM.meters;
      builder.instances.of("litBox").add(place.x(meters.position.x), place.y(height), place.z(meters.position.y), 0, 0, 1.2, 1.5, 0.3, PIECE_COLORS.meters, individual, floorIndex, 1, SYMBOL_INDEX.meters);
      builder.marker(place.x(meters.position.x), place.y(height + 0.95), place.z(meters.position.y), "meters", SYMBOL_COMMON_PX, individual, floorIndex);
    }
    if (building.links.cgp?.floorKey === floor.key) {
      const cgp = building.links.cgp;
      const height = building.options.link.heightsM.cgp;
      builder.instances.of("litBox").add(place.x(cgp.position.x), place.y(height), place.z(cgp.position.y), 0, 0, 0.45, 0.6, 0.2, LINK_COLORS.general, general, floorIndex, 1, SYMBOL_INDEX.cgp);
      builder.marker(place.x(cgp.position.x), place.y(height + 0.5), place.z(cgp.position.y), "cgp", SYMBOL_COMMON_PX, general, floorIndex);
    }

    // Lo que sube a la planta de encima: montantes de los circuitos y canaladura de las derivaciones.
    const above = (keys: string[]): BuildingFloor | null => {
      const order = building.floors.filter((item) => keys.includes(item.key));
      const at = order.findIndex((item) => item.key === floor.key);
      return at >= 0 && at + 1 < order.length ? order[at + 1] : null;
    };
    for (const circuit of building.circuits) {
      if (circuit.floorKeys.length < 2) continue;
      const upper = above(circuit.floorKeys);
      if (!upper) continue;
      const from = scene.circuits.find((item) => item.id === circuit.id)?.runs.find((run) => run.part === "riser" && run.pointId === null && run.b.h > run.a.h);
      const to = scenes.of(upper).circuits.find((item) => item.id === circuit.id)?.runs.find((run) => run.part === "riser" && run.pointId === null && run.b.h < run.a.h);
      if (!from || !to) continue;
      const upperPlace = placerOf(upper, frame);
      const channel = builder.channel(circuitChannel(circuit.id), colorOfCircuit(circuit.id), circuit.conduitMm / 2000);
      builder.tube([place.x(from.b.x), place.y(from.b.h), place.z(from.b.y)], [upperPlace.x(to.b.x), upperPlace.y(to.b.h), upperPlace.z(to.b.y)], channel, floorIndex, building.floors.indexOf(upper), 0, null);
    }
    const shaft = building.links.shaft;
    if (shaft && building.links.lines.length > 0) {
      const upper = above(shaft.floors.map((item) => item.floorKey));
      const here = shaft.floors.find((item) => item.floorKey === floor.key);
      const there = upper ? shaft.floors.find((item) => item.floorKey === upper.key) : undefined;
      if (upper && here && there) {
        const upperPlace = placerOf(upper, frame);
        const upperLevel = building.options.plan.routeLevel === "ceiling" ? upper.clearHeightM - LINK_INSET_M : LINK_INSET_M;
        const shaftChannel = builder.channel("link:shaft", LINK_COLORS.individual, INDIVIDUAL_RADIUS_M * 2.5);
        builder.tube([place.x(here.position.x), place.y(level), place.z(here.position.y)], [upperPlace.x(there.position.x), upperPlace.y(upperLevel), upperPlace.z(there.position.y)], shaftChannel, floorIndex, building.floors.indexOf(upper), 0, null);
      }
    }
  }
  return builder.done(floorIndex, "electric");
}

/** Clave del canal de cada tipo de cable o canalización de telecomunicaciones. */
export const telecomChannel = (kind: TelecomCable | "other" | "secondary" | "principal") => `tel:${kind}`;

function buildTelecom(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): FloorInstall {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const place = placerOf(floor, frame);
  const builder = new InstallBuilder();
  const routeLevel = building.options.plan.routeLevel;
  const levelOf = (item: BuildingFloor) => (routeLevel === "ceiling" ? item.clearHeightM - 0.2 : 0.08);
  const level = levelOf(floor);
  const none = builder.channel(NONE_CHANNEL.telecom, TELECOM_COLORS.pau, 0);
  const cableChannel = (cable: TelecomCable | "other") => builder.channel(telecomChannel(cable), TELECOM_COLORS[cable], TELECOM_RADIUS_M);
  const secondary = builder.channel(telecomChannel("secondary"), TELECOM_COLORS.secondary, SECONDARY_RADIUS_M);
  const at = (point: Point2, h: number): [number, number, number] => [place.x(point.x), place.y(h), place.z(point.y)];

  for (const unit of building.telecom.units) {
    for (const outlet of unit.outlets) {
      if (outlet.floorKey !== floor.key) continue;
      const cable = outlet.services.map((service) => CABLE_OF_SERVICE[service]).find((value) => value) ?? "other";
      const channel = cableChannel(cable);
      for (const segment of outlet.segments) builder.tube(at(segment.a, level), at(segment.b, level), channel, floorIndex, floorIndex, 1, null);
      // Bajada hasta la toma.
      const last = outlet.segments.at(-1)?.b ?? outlet.position;
      builder.tube(at(last, level), at(outlet.position, outlet.heightM), channel, floorIndex, floorIndex, 2, null);
    }
    if (unit.secondary?.floorKey === floor.key) {
      for (const segment of unit.secondary.segments) builder.tube(at(segment.a, level), at(segment.b, level), secondary, floorIndex, floorIndex, 3, null);
    }
    if (unit.pau?.floorKey === floor.key) {
      const height = building.options.telecomHeightsM.pau;
      builder.instances.of("litBox").add(...at(unit.pau.position, height), 0, 0, 0.3, 0.4, 0.1, TELECOM_COLORS.pau, none, floorIndex, 1, SYMBOL_INDEX.pau);
      builder.marker(...at(unit.pau.position, height + 0.34), "pau", SYMBOL_PANEL_PX, none, floorIndex);
    }
  }
  for (const register of building.telecom.secondaryRegisters) {
    if (register.floorKey !== floor.key) continue;
    const height = Math.min(2, floor.clearHeightM - 0.4);
    builder.instances.of("litBox").add(...at(register.position, height), 0, 0, 0.45, 0.45, 0.15, TELECOM_COLORS.secondary, secondary, floorIndex, 1, SYMBOL_INDEX.register);
    builder.marker(...at(register.position, height + 0.36), "register", SYMBOL_PANEL_PX, secondary, floorIndex);
  }
  const principal = builder.channel(telecomChannel("principal"), TELECOM_COLORS.principal, PRINCIPAL_RADIUS_M);
  for (const enclosure of building.telecom.enclosures) {
    if (enclosure.floorKey !== floor.key) continue;
    builder.instances.of("litBox").add(...at(enclosure.position, 0.9), 0, 0, 0.8, 1.8, 0.45, TELECOM_COLORS.principal, none, floorIndex, 1, SYMBOL_INDEX.enclosure);
    builder.marker(...at(enclosure.position, 2.0), "enclosure", SYMBOL_COMMON_PX, none, floorIndex);
  }
  // Canalización principal hasta la planta de encima.
  const riser = building.telecom.riser;
  if (riser) {
    const order = building.floors.filter((item) => riser.floors.some((entry) => entry.floorKey === item.key));
    const atIndex = order.findIndex((item) => item.key === floor.key);
    const upper = atIndex >= 0 && atIndex + 1 < order.length ? order[atIndex + 1] : null;
    const here = riser.floors.find((entry) => entry.floorKey === floor.key);
    const there = upper ? riser.floors.find((entry) => entry.floorKey === upper.key) : undefined;
    if (upper && here && there) {
      const upperPlace = placerOf(upper, frame);
      builder.tube(at(here.position, level), [upperPlace.x(there.position.x), upperPlace.y(levelOf(upper)), upperPlace.z(there.position.y)], principal, floorIndex, building.floors.indexOf(upper), 0, null);
    }
  }
  // Cada toma con el símbolo de su servicio (el de su cable).
  const servicesOf = new Map<number, TelecomOutlet["services"]>();
  for (const unit of building.telecom.units) for (const outlet of unit.outlets) if (outlet.floorKey === floor.key) servicesOf.set(outlet.pointId, outlet.services);
  for (const point of scene.points) {
    if (point.kind !== "telecom") continue;
    builder.point(point, place, floorIndex, none, () => TELECOM_COLORS.utp, () => none, symbolOfOutlet(servicesOf.get(point.id) ?? []));
  }
  return builder.done(floorIndex, "telecom");
}

/** Lo que pide el visor: la base de una planta o la instalación de un modelo. */
export type FloorRequest = { floorIndex: number; part: "base" } | { floorIndex: number; part: ModelKind };

export type FloorData = { part: "base"; base: FloorBase } | { part: ModelKind; install: FloorInstall };

export function buildFloorData(building: BuildingAnalysis, request: FloorRequest, scenes: SceneCache): FloorData {
  const frame = buildingFrame(building);
  if (request.part === "base") return { part: "base", base: buildBase(building, request.floorIndex, frame, scenes) };
  const install = request.part === "electric" ? buildElectric(building, request.floorIndex, frame, scenes) : buildTelecom(building, request.floorIndex, frame, scenes);
  return { part: request.part, install };
}

/** Arrays que se pueden pasar al visor sin copiarlos. */
export function transferablesOf(data: FloorData): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const add = (array: { buffer: ArrayBufferLike } | null | undefined) => {
    if (array && array.buffer instanceof ArrayBuffer) buffers.add(array.buffer);
  };
  const chunk = (mesh: MeshChunk) => {
    for (const array of Object.values(mesh.attributes)) add(array);
    add(mesh.index);
  };
  const instances = (set: Partial<Record<InstanceKind, InstanceChunk>>) => {
    for (const item of Object.values(set)) {
      if (!item) continue;
      add(item.matrices);
      add(item.colors);
      add(item.channels);
      add(item.floors);
      add(item.opacity);
      add(item.symbols);
    }
  };
  if (data.part === "base") {
    const base = data.base;
    chunk(base.walls);
    chunk(base.lines);
    chunk(base.glass);
    instances(base.instances);
    add(base.surface.data);
    add(base.surface.units);
    add(base.doors);
    add(base.faces);
    // La cuadrícula de caminar es de la escena (que se guarda): se copia.
  } else {
    const install = data.install;
    chunk(install.conduits);
    chunk(install.conduitsFar);
    chunk(install.wires);
    chunk(install.dots);
    chunk(install.halos);
    instances(install.instances);
    add(install.segments);
  }
  return [...buffers];
}
