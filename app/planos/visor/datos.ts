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

import type { Segment } from "@/lib/planos/aplanar";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import type { StreetLevel } from "@/lib/planos/carpinteria";
import type { Point2 } from "@/lib/planos/dxf";
import { storeyShape, type StoreyShape } from "@/lib/planos/envolvente";
import { LightBake, type LightMap } from "@/lib/planos/luz";
import { ENTRY_CHAMBER } from "@/lib/normativa/ict-canalizaciones";
import { buildPlanScene, cellIndexAt, roomIdAt, type PlanScene, type PointScene } from "@/lib/planos/escena";
import type { TelecomCable, TelecomOutlet } from "@/lib/planos/teleco";
import { assumedEquipmentAt, CHAMBER_SYMBOL_ABOVE_M, MAST_SYMBOL_ABOVE_M, networkDrawing } from "@/lib/planos/teleco-dibujo";
import { EQUIPMENT_HEIGHT_M, type NetworkRoom } from "@/lib/planos/teleco-red";
import { circuitColor, LINK_COLORS, pointColor, TELECOM_COLORS } from "../colores";
import { SYMBOL_INDEX, symbolOfOutlet, symbolOfPoint, type SymbolKey } from "../simbolos-mecanismos";
import { buildFurniture, type FloorFurniture } from "./amueblar";
import { addCabinet, addMast, addMechanism, PIECE_COLORS, type CabinetDetail, type CabinetKind, type MastAntenna } from "./mecanismos";
import { packOutline, signedOutline } from "./contorno";
import { buildFacade, buildShell, type FloorFacade, type FloorShell, type ShellPlacer, type ShellWork } from "./fachada";
import { buildGlass, buildJoinery, buildLines, buildWalls, facesData, type FloorWork } from "./obra";
import { Floats, InstanceSet, roomSlot, type InstanceChunk, type InstanceKind, type MeshChunk } from "./piezas";
import { buildTubes, PART_CODE, type TubeSegment } from "./tubos";

export { linearRgb, type InstanceChunk, type InstanceKind, type MeshChunk } from "./piezas";

export type ModelKind = "electric" | "telecom";

/** Encaje de todas las plantas en un mismo espacio. */
export interface BuildingFrame {
  /** Punto del plano que queda en el origen (centro del edificio). */
  originX: number;
  originY: number;
  /** Cota del suelo de la planta más baja: queda a la altura 0. */
  baseM: number;
}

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
   * Qué hay en cada píxel (RGBA, sin suavizar). R: clase (0 fuera o macizo, 1
   * baldosa, 2 tarima, 3 umbral a la calle). G: unidad (índice en `unitKeys` + 1,
   * o 0). B: estancia (su sitio en la tabla de lámparas). A: libre. El suelo de
   * cada estancia sigue un poco por debajo de sus muros: el borde lo recorta
   * `shades`.
   */
  places: Uint8Array;
  /**
   * Lo que cambia poco a poco (RGBA, suavizado). R: sombra junto a las paredes.
   * G: sombra del sol. B y A: distancia con signo al canto de los muros, a la
   * altura del suelo y por arriba (con los dinteles); ver `contorno.ts`.
   */
  shades: Uint8Array;
  /** Un número por píxel, suavizado: sol que entra por las ventanas o, fuera, sombra de apoyo. */
  sun: Uint8Array;
  unitKeys: string[];
  /** Altura de los dinteles: un corte por encima también los corta. */
  lintelM: number;
  /**
   * Piezas planas con su sitio exacto: x, z de sus cuatro esquinas, tipo
   * (`FLAT_PIECE`) y, en los antepechos, su altura.
   */
  pieces: Float32Array;
  /**
   * La imagen, en bloques de `side` píxeles: qué hay que pintar en cada uno
   * (`BLOCK`). Los remates de los muros y la sombra de apoyo ocupan poco: así no
   * se recorre toda la planta para pintarlos.
   */
  blocks: { side: number; nx: number; ny: number; marks: Uint8Array };
}

/** Lo que puede haber en un bloque de la imagen: suelo o techo, remate de un muro, sombra en el terreno. */
export const BLOCK = { floor: 1, wall: 2, ground: 4 } as const;
/** Lado de cada bloque. */
const BLOCK_M = 0.4;

/** Piezas planas del suelo: huella de un antepecho, su remate al cortar y la pletina entre dos suelos distintos. */
export const FLAT_PIECE = { footprint: 4, sillCap: 5, strip: 6 } as const;
export const FLAT_PIECE_STRIDE = 10;

export interface FloorBase {
  floorIndex: number;
  /** Altura del suelo de la planta en el mundo (sin separar). */
  elevation: number;
  ceilingM: number;
  routeLevel: "ceiling" | "floor";
  /** Caja de la planta en el mundo (X y Z). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  surface: SurfaceData;
  /** Luz del suelo y del techo. */
  light: LightMap;
  /**
   * Atributos: position, normal, aWall (distancia al rincón de un lado, altura,
   * distancia al rincón del otro lado, distancia al techo), aLight (luz de día,
   * de lámparas, estancia y tipo de cara + 4 × acabado), aFloor.
   */
  walls: MeshChunk;
  /** Atributos: position, aRole (0 arista, 2 traza de carpintería), aFloor. */
  lines: MeshChunk;
  /** Atributos: position, aPane (0 abajo, 1 arriba), aFloor. */
  glass: MeshChunk;
  /** Forjado, petos y acera (en un edificio). */
  shell: FloorShell | null;
  instances: Partial<Record<InstanceKind, InstanceChunk>>;
  /** Hojas de puerta: ax, az, bx, bz, toM por hoja (en el mundo; alturas desde el suelo de la planta). */
  doors: Float32Array;
  /** Caras de muro: ax, az, bx, bz, fromM, toM, kind, nx, nz (normal hacia donde se pinta). */
  faces: Float32Array;
  /** Celdas por las que se puede caminar (misma cuadrícula que el análisis de la planta). */
  walkable: Uint8Array;
  /** Ventanas y balconeras que se ven desde dentro: x, z y estancia de cada una. */
  windows: Float32Array;
}

export interface ChannelInfo {
  key: string;
  color: string;
  radiusM: number;
  /** Radio de cada conductor dentro del tubo (0 si no se dibujan). */
  wireRadiusM: number;
}

/** Datos de picado de un tramo: 10 números por tramo. */
export const SEGMENT_STRIDE = 10;

/** Lo que se aparta de su pared el sitio en el que se toca un mecanismo. */
export const POINT_OUT_M = 0.03;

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
  /** Atributos: position (eje del tubo), normal, aAxis, aAlong (metros de tubo desde el cuadro), aChannel, aFloors (planta del extremo + 1024 × planta del otro). */
  conduits: MeshChunk;
  /** Los mismos tubos con menos detalle, para verlos de lejos (mismos atributos). */
  conduitsFar: MeshChunk;
  /** Atributos: position (eje del conductor), normal, aChannel, aFloors, aWire (papel del conductor + vuelta / 1,01). */
  wires: MeshChunk;
  instances: Partial<Record<InstanceKind, InstanceChunk>>;
  /** Símbolos de lejos. Atributos: position, aSymbol (número en `SYMBOL_KEYS`), aSize, aChannel, aFloor. */
  dots: MeshChunk;
  /** Atributos: position (centro), aRoom (sitio en la tabla de lámparas), aChannel, aFloor. */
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
/** Hasta dónde se apunta la distancia al canto de un muro (ver `contorno.ts`). */
const OUTLINE_REACH_M = 0.08;
/** Media anchura de la pletina entre dos suelos distintos. */
const STRIP_HALF_M = 0.016;
/** Hasta dónde llega un dintel sobre el paso de su hueco, en metros. */
const LINTEL_REACH_M = 0.4;
/** De dónde viene el sol (vector hacia el sol en el mundo). */
export const SUN_DIRECTION = { x: -0.38, y: 1, z: 0.3 };
/** Altura del sol que entra por las ventanas al ver la casa por dentro (más bajo que el de la maqueta, para que entre). */
const INDOOR_SUN_SLOPE = 0.95;
/** Lado de cada casilla de la imagen de la luz: en una vivienda y en un edificio. */
const LIGHT_TEXEL_M = { dwelling: 0.08, building: 0.14 };
/** Tope de píxeles por lado de la imagen de la luz: en una planta de cientos de metros llenaría la memoria. */
const LIGHT_MAX_PX = 2048;
/**
 * Lado en pantalla (píxeles CSS) del recuadro del símbolo de un mecanismo, de
 * un cuadro y de las piezas comunes del edificio. El símbolo con su borde
 * ocupa unas tres cuartas partes del recuadro (unos 18, 21 y 23 píxeles).
 */
const SYMBOL_PX = 23;
const SYMBOL_PANEL_PX = 27;
const SYMBOL_COMMON_PX = 29;
/** Piezas comunes del edificio. */
const LINK_INSET_M = 0.12;
const INDIVIDUAL_RADIUS_M = 0.016;
const GENERAL_RADIUS_M = 0.045;
const PRINCIPAL_RADIUS_M = 0.04;
const TELECOM_RADIUS_M = 0.01;
const SECONDARY_RADIUS_M = 0.02;
/** Red común de telecomunicaciones: cables de RTV (los de las antenas y las bajantes) y canalización de enlace. */
const RTV_RADIUS_M = 0.013;
const ENTRY_RADIUS_M = 0.03;
/** Lo que se aparta cada bajante del eje de la canalización principal, a un lado y en altura, para que se vean las dos. */
const TRUNK_OFFSET_M = 0.075;
const TRUNK_RISE_M = 0.07;
/** Lo mismo para los cables de las antenas, que van por el otro lado. */
const CAPTURE_OFFSET_M = 0.08;
const CAPTURE_RISE_M = 0.11;
/** Lo que queda un derivador por debajo del centro de su registro, y del anterior de la misma bajante. */
const TAP_BELOW_M = 0.36;
const TAP_PITCH_M = 0.13;
/** Si el registro cae sobre el armario de un recinto (a menos de esto de su eje), lo que se apartan los derivadores a cada lado para que el armario no los tape. */
const TAP_BESIDE_M = 0.5;
/** Lo que queda el distribuidor por debajo del centro del PAU. */
const DISTRIBUTOR_BELOW_M = 0.245;
/** Alto del armario de un recinto, y medio alto de la placa del equipo que se supone sin recinto. */
const ENCLOSURE_HEIGHT_M = 1.8;
const EQUIPMENT_HALF_M = 0.2;
/** Altura de la canalización de enlace: por dentro, pegada al suelo, y por fuera, medio enterrada en la acera. */
const ENTRY_HEIGHT_M = { inside: 0.06, outside: -0.02 };
/** Altura del marco de la arqueta: asoma un poco de la acera. */
const CHAMBER_HEIGHT_M = -0.03;
/** Lo que baja el cable de la antena más alta desde la punta del mástil. */
const MAST_CABLE_BELOW_M = 0.3;

/** Cable de cada servicio de telecomunicaciones (como en el cálculo). */
const CABLE_OF_SERVICE: Record<string, TelecomCable | null> = { data: "utp", rtv: "coax", tba: "coax", fiber: "fiber", configurable: null, generic: null };

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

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

/** Una planta a esta altura es la que pisa la calle. */
const STREET_M = 0.01;

/** Entradas y estancias de los locales que dan a la calle en una planta (solo en la planta baja). */
function streetLevelOf(building: BuildingAnalysis, floor: BuildingFloor): StreetLevel | undefined {
  if (Math.abs(floor.elevationM) > STREET_M) return undefined;
  const shops = building.units.filter((unit) => unit.type === "premises").flatMap((unit) => unit.parts.filter((part) => part.floorKey === floor.key));
  return { shopDoors: shops.flatMap((part) => part.entrance ?? []), shopRooms: shops.flatMap((part) => part.rooms) };
}

/** Escenas de dibujo de cada planta, su luz y su envolvente, ya preparadas. */
export class SceneCache {
  private scenes = new Map<string, PlanScene>();
  private lights = new Map<string, LightBake>();
  private shapes = new Map<string, StoreyShape>();
  constructor(private building: BuildingAnalysis) {}
  of(floor: BuildingFloor): PlanScene {
    let scene = this.scenes.get(floor.key);
    if (!scene) {
      scene = buildPlanScene(floor.analysis, streetLevelOf(this.building, floor));
      this.scenes.set(floor.key, scene);
    }
    return scene;
  }
  lightOf(floor: BuildingFloor): LightBake {
    let light = this.lights.get(floor.key);
    if (!light) {
      const scene = this.of(floor);
      light = new LightBake(floor.analysis, scene, scene.openings);
      this.lights.set(floor.key, light);
    }
    return light;
  }
  shapeOf(floor: BuildingFloor): StoreyShape {
    let shape = this.shapes.get(floor.key);
    if (!shape) {
      const { floors } = this.building;
      const below = floors[floors.indexOf(floor) - 1];
      shape = storeyShape({ floor, scene: this.of(floor) }, below ? { floor: below, scene: this.of(below) } : null, floor.elevationM <= STREET_M);
      this.shapes.set(floor.key, shape);
    }
    return shape;
  }
}

// ---------------------------------------------------------------------------
// Suelo, techo y remate: una imagen de datos
// ---------------------------------------------------------------------------

/** Píxeles de la imagen del suelo de una planta y cuánto mide cada uno. */
function surfaceSize(floor: BuildingFloor): { step: number; width: number; height: number; texel: number } {
  const { grid } = floor.analysis.floor;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / SURFACE_MAX_PX));
  return { step, width: Math.ceil(grid.nx / step), height: Math.ceil(grid.ny / step), texel: grid.cell * step };
}

function buildSurface(floor: BuildingFloor, scene: PlanScene, place: Placer): SurfaceData {
  const analysis = floor.analysis;
  const { grid, roomIds, inside } = analysis.floor;
  const { step, width, height, texel } = surfaceSize(floor);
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

  const sun = sunThroughWindows(scene, analysis.floor, { width, height, texel, cells });
  const sills = sillCells(scene, analysis.floor);
  const wooden = new Set(analysis.rooms.filter((room) => room.type === "living" || room.type === "bedroom" || room.type === "hall").map((room) => room.id));
  const unitIndex = new Map(floor.unitKeys.map((key, index) => [key, index + 1]));

  // Canto exacto de los muros, a ras de suelo y por arriba (donde los dinteles tapan los huecos).
  const { threshold } = scene;
  const cellOf = (x: number, y: number): number => {
    const ix = Math.floor((x - grid.originX) / grid.cell);
    const iy = Math.floor((y - grid.originY) / grid.cell);
    return ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny ? -1 : iy * grid.nx + ix;
  };
  const walled = (cell: number): boolean => cell >= 0 && inside[cell] === 1 && roomIds[cell] === 0;
  const image = { width, height, texel, originX: grid.originX, originY: grid.originY };
  const outlineReach = Math.max(OUTLINE_REACH_M, texel * 2);
  const standing = scene.faces.filter((face) => face.fromM <= 0);
  const low = signedOutline(image, standing, (x, y) => {
    const cell = cellOf(x, y);
    return walled(cell) && threshold[cell] === 0 && !(sills && sills[cell] > 0);
  }, grid.cell, outlineReach);
  const high = signedOutline(image, scene.faces.filter((face) => face.toM >= scene.ceilingM - 1e-6), (x, y) => {
    const cell = cellOf(x, y);
    return walled(cell) && (threshold[cell] === 0 || lintelOver[cell] === 1 || (sills !== null && sills[cell] > 0));
  }, grid.cell, outlineReach);

  // Suelo de cada estancia, que sigue por debajo de sus muros y por el paso de las puertas de dentro.
  const owner = new Int16Array(size);
  for (let index = 0; index < size; index++) owner[index] = roomIds[cells[index]];
  joinPassages(owner, scene, image);
  spreadRooms(owner, width, height, (index) => walled(cells[index]), Math.max(2, Math.ceil(0.05 / texel)));

  const places = new Uint8Array(size * 4);
  const shades = new Uint8Array(size * 4);
  const patch = new Uint8Array(size);
  for (let index = 0; index < size; index++) {
    const cell = cells[index];
    const room = owner[index];
    const kind = room > 0 ? (wooden.has(room) ? 2 : 1) : threshold[cell] === 1 ? 3 : 0;
    // Por una ventana pasa el sol: ahí la pared no hace sombra.
    const dark = Math.max(0, shade[index] - sun.outside[index]);
    places[index * 4] = kind;
    places[index * 4 + 1] = room > 0 ? Math.min(255, unitIndex.get(floor.roomUnits[room]) ?? 0) : 0;
    places[index * 4 + 2] = roomSlot(room);
    shades[index * 4] = Math.round(Math.min(1, occlusion[index] * 2) * 255);
    shades[index * 4 + 1] = Math.round(dark * 255);
    shades[index * 4 + 2] = packOutline(low[index], outlineReach);
    shades[index * 4 + 3] = packOutline(high[index], outlineReach);
    patch[index] = Math.round((roomIds[cell] > 0 ? sun.inside[index] : room > 0 ? 0 : Math.min(1, spread[index])) * 255);
  }
  const blocks = blocksOf(width, height, texel, (index) => {
    const wallHere = shades[index * 4 + 2] < 255;
    const floorHere = places[index * 4] > 0 || wallHere;
    // El terreno solo se ve alrededor de la planta, no debajo de sus muros.
    const groundHere = !floorHere && spread[index] > 0;
    return (floorHere ? BLOCK.floor : 0) | (shades[index * 4 + 3] < 255 ? BLOCK.wall : 0) | (groundHere ? BLOCK.ground : 0);
  });
  const lintels = scene.faces.filter((face) => face.fromM > 0);
  return {
    width,
    height,
    texel,
    x0: place.x(grid.originX),
    z0: place.z(grid.originY),
    places,
    shades,
    sun: patch,
    unitKeys: floor.unitKeys,
    lintelM: lintels.reduce((lowest, face) => Math.min(lowest, face.fromM), scene.ceilingM),
    pieces: flatPieces(scene, place, wooden),
    blocks,
  };
}

/** Reparte una imagen en bloques y apunta lo que toca cada uno, con un píxel de margen (el que mezcla la tarjeta gráfica al suavizar). */
export function blocksOf(width: number, height: number, texel: number, markAt: (index: number) => number): SurfaceData["blocks"] {
  const side = Math.max(4, Math.round(BLOCK_M / texel));
  const nx = Math.ceil(width / side);
  const ny = Math.ceil(height / side);
  const marks = new Uint8Array(nx * ny);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const mark = markAt(py * width + px);
      if (mark === 0) continue;
      const toX = Math.min(nx - 1, Math.floor((px + 1) / side));
      const toY = Math.min(ny - 1, Math.floor((py + 1) / side));
      for (let by = Math.floor(Math.max(0, py - 1) / side); by <= toY; by++) {
        for (let bx = Math.floor(Math.max(0, px - 1) / side); bx <= toX; bx++) marks[by * nx + bx] |= mark;
      }
    }
  }
  // La sombra del terreno queda por debajo del suelo: vista de lado asoma un poco más adentro.
  const ground = marks.map((mark) => mark & BLOCK.ground);
  for (let by = 0; by < ny; by++) {
    for (let bx = 0; bx < nx; bx++) {
      if (!ground[by * nx + bx]) continue;
      for (let y = Math.max(0, by - 1); y <= Math.min(ny - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(nx - 1, bx + 1); x++) marks[y * nx + x] |= BLOCK.ground;
    }
  }
  return { side, nx, ny, marks };
}

/** El suelo sigue por el paso de las puertas de dentro: media puerta es de una estancia y media de la otra. */
function joinPassages(owner: Int16Array, scene: PlanScene, image: { width: number; height: number; texel: number; originX: number; originY: number }) {
  const { width, height, texel, originX, originY } = image;
  for (const opening of scene.openings) {
    if (!opening.rooms[0] || !opening.rooms[1] || opening.sillM > 0) continue;
    const half = opening.thicknessM / 2 + texel;
    const ux = (opening.b.x - opening.a.x) / opening.widthM;
    const uy = (opening.b.y - opening.a.y) / opening.widthM;
    const [minX, maxX] = [Math.min(opening.a.x, opening.b.x) - half, Math.max(opening.a.x, opening.b.x) + half];
    const [minY, maxY] = [Math.min(opening.a.y, opening.b.y) - half, Math.max(opening.a.y, opening.b.y) + half];
    for (let py = Math.max(0, Math.floor((minY - originY) / texel)); py <= Math.min(height - 1, Math.ceil((maxY - originY) / texel)); py++) {
      for (let px = Math.max(0, Math.floor((minX - originX) / texel)); px <= Math.min(width - 1, Math.ceil((maxX - originX) / texel)); px++) {
        const index = py * width + px;
        if (owner[index] > 0) continue;
        const dx = originX + (px + 0.5) * texel - opening.a.x;
        const dy = originY + (py + 0.5) * texel - opening.a.y;
        const along = dx * ux + dy * uy;
        const across = dx * opening.normal.x + dy * opening.normal.y;
        if (along > -texel && along < opening.widthM + texel && Math.abs(across) <= half) owner[index] = across >= 0 ? opening.rooms[0] : opening.rooms[1];
      }
    }
  }
}

/** Alarga cada estancia unos píxeles por debajo de sus muros: el canto justo lo recorta `places`. */
function spreadRooms(owner: Int16Array, width: number, height: number, solid: (index: number) => boolean, passes: number) {
  let edge: number[] = [];
  for (let index = 0; index < owner.length; index++) if (owner[index] > 0) edge.push(index);
  for (let pass = 0; pass < passes && edge.length > 0; pass++) {
    const next: number[] = [];
    for (const index of edge) {
      const px = index % width;
      for (const [step, fits] of [[-1, px > 0], [1, px < width - 1], [-width, index >= width], [width, index < width * (height - 1)]] as Array<[number, boolean]>) {
        const to = index + step;
        if (!fits || owner[to] !== 0 || !solid(to)) continue;
        owner[to] = owner[index];
        next.push(to);
      }
    }
    edge = next;
  }
}

/** Huellas y remates de los antepechos, y pletinas donde cambia el suelo de un lado a otro de una puerta. */
function flatPieces(scene: PlanScene, place: Placer, wooden: ReadonlySet<number>): Float32Array {
  const pieces = new Floats(256);
  for (const opening of scene.openings) {
    const strip = opening.sillM <= 0 && opening.rooms[0] > 0 && opening.rooms[1] > 0 && wooden.has(opening.rooms[0]) !== wooden.has(opening.rooms[1]);
    if (opening.sillM <= 0 && !strip) continue;
    const half = strip ? STRIP_HALF_M : Math.max(opening.thicknessM / 2 - 0.004, 0.02);
    const corners: number[] = [];
    for (const [end, side] of [[opening.a, 1], [opening.b, 1], [opening.b, -1], [opening.a, -1]] as Array<[Point2, number]>) corners.push(place.x(end.x + opening.normal.x * half * side), place.z(end.y + opening.normal.y * half * side));
    if (strip) pieces.push(...corners, FLAT_PIECE.strip, 0);
    else for (const kind of [FLAT_PIECE.footprint, FLAT_PIECE.sillCap]) pieces.push(...corners, kind, opening.sillM);
  }
  return pieces.done();
}

/** Celdas de debajo de una ventana, con la altura de su antepecho en centímetros. */
function sillCells(scene: PlanScene, map: BuildingFloor["analysis"]["floor"]): Uint8Array | null {
  const windows = scene.openings.filter((opening) => opening.sillM > 0);
  if (windows.length === 0) return null;
  const { grid, roomIds } = map;
  const sills = new Uint8Array(grid.nx * grid.ny);
  for (const opening of windows) {
    const half = opening.thicknessM / 2 + grid.cell;
    const ux = (opening.b.x - opening.a.x) / opening.widthM;
    const uy = (opening.b.y - opening.a.y) / opening.widthM;
    const from = (value: number, origin: number) => Math.max(0, Math.floor((value - half - origin) / grid.cell));
    const to = (value: number, origin: number, count: number) => Math.min(count - 1, Math.floor((value + half - origin) / grid.cell));
    for (let iy = from(Math.min(opening.a.y, opening.b.y), grid.originY); iy <= to(Math.max(opening.a.y, opening.b.y), grid.originY, grid.ny); iy++) {
      for (let ix = from(Math.min(opening.a.x, opening.b.x), grid.originX); ix <= to(Math.max(opening.a.x, opening.b.x), grid.originX, grid.nx); ix++) {
        const cell = iy * grid.nx + ix;
        if (roomIds[cell] > 0) continue;
        const dx = grid.originX + (ix + 0.5) * grid.cell - opening.a.x;
        const dy = grid.originY + (iy + 0.5) * grid.cell - opening.a.y;
        const along = dx * ux + dy * uy;
        if (along >= 0 && along <= opening.widthM && Math.abs(dx * uy - dy * ux) <= half) sills[cell] = Math.min(255, Math.round(opening.sillM * 100));
      }
    }
  }
  return sills;
}

/**
 * Sol que entra por las ventanas y las balconeras y dibuja su mancha en el
 * suelo, con la sombra de los montantes. `outside` es para la maqueta vista
 * desde fuera (con el sol de fuera) e `inside` para verla por dentro.
 */
function sunThroughWindows(scene: PlanScene, map: BuildingFloor["analysis"]["floor"], surface: { width: number; height: number; texel: number; cells: Int32Array }): { outside: Float32Array; inside: Float32Array } {
  const { grid, roomIds } = map;
  const { width, height, texel, cells } = surface;
  const outside = new Float32Array(width * height);
  const inside = new Float32Array(width * height);
  const flat = Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z);
  // Hacia el sol, en el plano (la Y del plano es la −Z del mundo).
  const sx = SUN_DIRECTION.x / flat;
  const sy = -SUN_DIRECTION.z / flat;
  for (const opening of scene.openings) {
    if (opening.kind !== "window" && opening.kind !== "balcony") continue;
    // La normal va hacia la estancia: el sol entra si viene del otro lado.
    const facing = -(sx * opening.normal.x + sy * opening.normal.y);
    if (facing < 0.15) continue;
    const ux = (opening.b.x - opening.a.x) / opening.widthM;
    const uy = (opening.b.y - opening.a.y) / opening.widthM;
    const half = opening.thicknessM / 2;
    const room = opening.rooms[0];
    const sashes = opening.widthM < 0.85 ? 1 : opening.widthM < 2.1 ? 2 : Math.min(4, Math.round(opening.widthM / 0.8));
    for (const [target, slope] of [
      [outside, SUN_DIRECTION.y / flat],
      [inside, INDOOR_SUN_SLOPE],
    ] as Array<[Float32Array, number]>) {
      const reach = opening.topM / slope + half + 0.2;
      const xs = [opening.a.x, opening.b.x, opening.a.x - sx * reach, opening.b.x - sx * reach];
      const ys = [opening.a.y, opening.b.y, opening.a.y - sy * reach, opening.b.y - sy * reach];
      const px0 = Math.max(0, Math.floor((Math.min(...xs) - grid.originX) / texel));
      const px1 = Math.min(width - 1, Math.ceil((Math.max(...xs) - grid.originX) / texel));
      const py0 = Math.max(0, Math.floor((Math.min(...ys) - grid.originY) / texel));
      const py1 = Math.min(height - 1, Math.ceil((Math.max(...ys) - grid.originY) / texel));
      for (let py = py0; py <= py1; py++) {
        for (let px = px0; px <= px1; px++) {
          const index = py * width + px;
          if (roomIds[cells[index]] !== room) continue;
          const dx = grid.originX + (px + 0.5) * texel - opening.a.x;
          const dy = grid.originY + (py + 0.5) * texel - opening.a.y;
          // Rayo hacia el sol: dónde y a qué altura cruza cada cara del muro.
          const across = dx * opening.normal.x + dy * opening.normal.y;
          let light = 1;
          for (const face of half > 0.02 ? [half, -half] : [0]) {
            const t = (across - face) / facing;
            const h = t * slope;
            const along = dx * ux + dy * uy + t * (sx * ux + sy * uy);
            if (t < 0) light = 0;
            // Bordes suaves: el sol no es un punto.
            const soft = 0.03 + t * 0.012;
            const edge = (value: number) => Math.min(1, Math.max(0, value / soft + 0.5));
            light *= edge(h - opening.sillM - 0.05) * edge(opening.topM - 0.05 - h) * edge(along - 0.05) * edge(opening.widthM - 0.05 - along);
            if (face === half || half <= 0.02) {
              for (let i = 1; i < sashes; i++) light *= 1 - edge(0.045 - Math.abs(along - (opening.widthM * i) / sashes));
            }
            if (light <= 0) break;
          }
          if (light > target[index]) target[index] = light;
        }
      }
    }
  }
  return { outside, inside };
}

// ---------------------------------------------------------------------------
// La planta
// ---------------------------------------------------------------------------

/** Puertas por las que se entra a cada unidad que pasa por esta planta. */
function entrancesOf(building: BuildingAnalysis, floor: BuildingFloor): Segment[] {
  const entrances: Segment[] = [];
  for (const unit of building.units) for (const part of unit.parts) if (part.floorKey === floor.key && part.entrance) entrances.push(part.entrance);
  return entrances;
}

/** Lo que hace falta para levantar la envolvente de una planta. */
export function shellWork(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): ShellWork {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const place: ShellPlacer = { x: (x) => x - frame.originX, z: (y) => -(y - frame.originY), y: placerOf(floor, frame).y };
  return { floor, floorIndex, scene, place, shape: scenes.shapeOf(floor), copyShape: floor.repeat > 1 ? storeyShape({ floor, scene }, { floor, scene }, false) : null };
}

function buildBase(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): FloorBase {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const bake = scenes.lightOf(floor);
  const place = placerOf(floor, frame);
  const { grid } = floor.analysis.floor;
  const longestM = Math.max(grid.nx, grid.ny) * grid.cell;
  const work: FloorWork = { floor, floorIndex, scene, bake, place, detailed: building.single, entrances: entrancesOf(building, floor) };
  const instances = new InstanceSet();
  const doors = buildJoinery(work, instances);

  const bounds = { minX: place.x(scene.bounds.minX), maxX: place.x(scene.bounds.maxX), minZ: place.z(scene.bounds.maxY), maxZ: place.z(scene.bounds.minY) };
  // Contorno de la planta, en su plano: con él se levantan las copias de una que se repite.
  const inPlan = ({ x, y }: Point2): Point2 => ({ x: x - floor.offset.x, y: y - floor.offset.y });
  const copies = floor.repeat > 1 ? scenes.shapeOf(floor).covered.flatMap((ring) => ring.map((a, i) => ({ a: inPlan(a), b: inPlan(ring[(i + 1) % ring.length]) }))) : [];

  return {
    floorIndex,
    elevation: place.y(0),
    ceilingM: scene.ceilingM,
    routeLevel: scene.routeLevel,
    bounds,
    surface: buildSurface(floor, scene, place),
    light: bake.map(Math.max(building.single ? LIGHT_TEXEL_M.dwelling : LIGHT_TEXEL_M.building, longestM / LIGHT_MAX_PX)),
    walls: buildWalls(work, copies),
    lines: buildLines(work),
    glass: buildGlass(work),
    shell: building.single ? null : buildShell(shellWork(building, floorIndex, frame, scenes)),
    instances: instances.done(),
    doors,
    faces: facesData(work),
    walkable: scene.walkable,
    windows: Float32Array.from(scene.openings.filter((opening) => opening.facade && (opening.kind === "window" || opening.kind === "balcony")).flatMap(({ a, b, rooms }) => [place.x((a.x + b.x) / 2), place.z((a.y + b.y) / 2), rooms[0] || rooms[1]])),
  };
}

// ---------------------------------------------------------------------------
// Mecanismos, puntos de color y halos
// ---------------------------------------------------------------------------

/** Trozo de instalación en construcción: canales, tramos, mecanismos y puntos. */
class InstallBuilder {
  channels: ChannelInfo[] = [];
  private channelIndex = new Map<string, number>();
  segments: TubeSegment[] = [];
  instances = new InstanceSet();
  points: PointPick[] = [];
  dots = { positions: new Floats(), symbols: new Floats(), sizes: new Floats(), channels: new Floats(), floors: new Floats(), count: 0 };
  halos = { positions: new Floats(), rooms: new Floats(), channels: new Floats(), floors: new Floats(), count: 0 };
  constructor(
    private floor: BuildingFloor,
    private bake: LightBake,
  ) {}

  channel(key: string, color: string, radiusM: number): number {
    let index = this.channelIndex.get(key);
    if (index === undefined) {
      index = this.channels.length;
      this.channels.push({ key, color, radiusM, wireRadiusM: 0 });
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
    // La luz se mira un poco separado de la pared, dentro de su estancia.
    const lookX = point.position.x + (point.facing?.x ?? 0) * 0.12;
    const lookY = point.position.y + (point.facing?.y ?? 0) * 0.12;
    const room = roomIdAt(this.floor.analysis.floor, lookX, lookY);
    const stripe = point.circuitId ? colorOfChannel(point.circuitId) : pointColor(point.kind);
    addMechanism(this.instances, point, { x: place.x(point.position.x), y: place.y(point.position.h), z: place.z(point.position.y), floorIndex: floor, channel, symbol, light: this.bake.around(room, lookX, lookY, point.position.h), room }, colorOfChannel, channelOf, stripe);
    const out = point.facing ? POINT_OUT_M : 0;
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
      this.halos.rooms.push(roomSlot(room));
      this.halos.channels.push(channel);
      this.halos.floors.push(floor);
      this.halos.count++;
    }
  }

  /** Armario o pieza común (contadores, registros, derivadores...) con su símbolo encima, si lo lleva. */
  cabinet(kind: CabinetKind, position: Point2, h: number, place: Placer, floor: number, color: string, channel: number, symbol: SymbolKey | null, above: number, size: number, detail?: CabinetDetail) {
    const room = roomIdAt(this.floor.analysis.floor, position.x, position.y);
    const light = this.bake.around(room, position.x, position.y, h);
    addCabinet(this.instances, kind, { x: place.x(position.x), y: place.y(h), z: place.z(position.y), floorIndex: floor, channel, symbol, light, room }, color, detail);
    if (symbol) this.marker(place.x(position.x), place.y(h + above), place.z(position.y), symbol, size, channel, floor);
  }

  /** Mástil con sus antenas sobre la cubierta (a `roofM` del suelo de la planta), con su símbolo en la punta. */
  mast(position: Point2, roofM: number, heightM: number, anchorM: number, antennas: ReadonlyArray<MastAntenna>, place: Placer, floor: number, channel: number) {
    // Está al aire libre: la luz de fuera.
    const light = this.bake.around(0, position.x, position.y, roofM);
    addMast(this.instances, { x: place.x(position.x), y: place.y(roofM), z: place.z(position.y), floorIndex: floor, channel, symbol: "antenna", light, room: 0 }, heightM, anchorM, antennas);
    this.marker(place.x(position.x), place.y(roofM + heightM + MAST_SYMBOL_ABOVE_M), place.z(position.y), "antenna", SYMBOL_COMMON_PX, channel, floor);
  }

  done(floorIndex: number, model: ModelKind): FloorInstall {
    const { conduits, conduitsFar, wires } = buildTubes(this.segments, (channel) => this.channels[channel].wireRadiusM);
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
      halos: { count: this.halos.count, attributes: { position: this.halos.positions.done(), aRoom: this.halos.rooms.done(), aChannel: this.halos.channels.done(), aFloor: this.halos.floors.done() }, index: null },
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
  const builder = new InstallBuilder(floor, scenes.lightOf(floor));
  const codeOf = new Map(scene.circuits.map((circuit) => [circuit.id, circuit.code]));
  for (const circuit of building.circuits) if (!codeOf.has(circuit.id)) codeOf.set(circuit.id, circuit.code);
  const colorOfCircuit = (id: string) => circuitColor(codeOf.get(id) ?? id);
  const none = builder.channel(NONE_CHANNEL.electric, "#64748b", 0);
  const channelOf = (id: string | null) => (id ? builder.channel(circuitChannel(id), colorOfCircuit(id), scene.circuits.find((item) => item.id === id)?.conduitRadiusM ?? 0.01) : none);

  for (const circuit of scene.circuits) {
    const channel = builder.channel(circuitChannel(circuit.id), colorOfCircuit(circuit.id), circuit.conduitRadiusM);
    builder.channels[channel].wireRadiusM = circuit.wireRadiusM;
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
      if (meters.floorKey !== floor.key || meters.copy > 0) continue;
      builder.cabinet("meters", meters.position, building.options.link.heightsM.meters, place, floorIndex, PIECE_COLORS.meters, individual, "meters", 0.95, SYMBOL_COMMON_PX);
    }
    if (building.links.cgp?.floorKey === floor.key) {
      builder.cabinet("cgp", building.links.cgp.position, building.options.link.heightsM.cgp, place, floorIndex, LINK_COLORS.general, general, "cgp", 0.5, SYMBOL_COMMON_PX);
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

/**
 * Clave del canal de cada tipo de cable o canalización de telecomunicaciones.
 * `rtv` son los cables de la red común de radio y televisión (de las antenas a
 * la cabecera y las bajantes) y `entry`, la entrada de los operadores.
 */
export const telecomChannel = (kind: TelecomCable | "other" | "secondary" | "principal" | "rtv" | "entry") => `tel:${kind}`;

/** Altura del centro del registro secundario de una planta. */
const registerHeight = (floor: BuildingFloor): number => Math.min(2, floor.clearHeightM - 0.4);

function buildTelecom(building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, scenes: SceneCache): FloorInstall {
  const floor = building.floors[floorIndex];
  const scene = scenes.of(floor);
  const place = placerOf(floor, frame);
  const builder = new InstallBuilder(floor, scenes.lightOf(floor));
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
      builder.cabinet("pau", unit.pau.position, building.options.telecomHeightsM.pau, place, floorIndex, TELECOM_COLORS.pau, none, "pau", 0.34, SYMBOL_PANEL_PX);
    }
  }
  for (const register of building.telecom.secondaryRegisters) {
    if (register.floorKey !== floor.key) continue;
    builder.cabinet("register", register.position, registerHeight(floor), place, floorIndex, TELECOM_COLORS.secondary, secondary, "register", 0.36, SYMBOL_PANEL_PX);
  }
  const principal = builder.channel(telecomChannel("principal"), TELECOM_COLORS.principal, PRINCIPAL_RADIUS_M);
  const network = building.telecom.network;
  for (const enclosure of building.telecom.enclosures) {
    if (enclosure.floorKey !== floor.key) continue;
    // El armario enseña el equipo que lleva: la cabecera de RTV, los registros principales o las dos cosas.
    const holds = (room: NetworkRoom | undefined) => room !== undefined && room.source === enclosure.kind && room.floorKey === enclosure.floorKey;
    builder.cabinet("enclosure", enclosure.position, ENCLOSURE_HEIGHT_M / 2, place, floorIndex, TELECOM_COLORS.principal, none, "enclosure", 1.1, SYMBOL_COMMON_PX, { headend: holds(network?.headend), mainRegisters: holds(network?.origin) });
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
  addTelecomNetwork(builder, building, floorIndex, frame, levelOf, none, principal);
  // Cada toma con el símbolo de su servicio (el de su cable).
  const servicesOf = new Map<number, TelecomOutlet["services"]>();
  for (const unit of building.telecom.units) for (const outlet of unit.outlets) if (outlet.floorKey === floor.key) servicesOf.set(outlet.pointId, outlet.services);
  for (const point of scene.points) {
    if (point.kind !== "telecom") continue;
    builder.point(point, place, floorIndex, none, () => TELECOM_COLORS.utp, () => none, symbolOfOutlet(servicesOf.get(point.id) ?? []));
  }
  return builder.done(floorIndex, "telecom");
}

/**
 * Lo que se dibuja en una planta de la red común de telecomunicaciones: el
 * mástil con los cables de las antenas, las bajantes de RTV con sus
 * derivadores, el distribuidor de cada PAU, el tramo de la canalización
 * principal de cada recinto a la vertical y la entrada de los operadores con
 * su arqueta. Las medidas salen de la red calculada (`teleco-red.ts`); lo que
 * se aparta cada cable de los demás es solo para que se vean todos.
 */
function addTelecomNetwork(builder: InstallBuilder, building: BuildingAnalysis, floorIndex: number, frame: BuildingFrame, levelOf: (floor: BuildingFloor) => number, none: number, principal: number) {
  const { telecom } = building;
  const network = telecom.network;
  const drawing = networkDrawing(telecom);
  const riser = telecom.riser;
  if (!network || !drawing || !riser) return;
  const floor = building.floors[floorIndex];
  const place = placerOf(floor, frame);
  const level = levelOf(floor);
  const rtv = builder.channel(telecomChannel("rtv"), TELECOM_COLORS.coax, RTV_RADIUS_M);
  /** Punto del mundo: un sitio de una planta, a una altura de su suelo, apartado `dx` y `dz` metros. */
  const spot = (item: BuildingFloor, point: Point2, h: number, dx = 0, dz = 0): [number, number, number] => {
    const placer = item === floor ? place : placerOf(item, frame);
    return [placer.x(point.x) + dx, placer.y(h), placer.z(point.y) + dz];
  };
  const indexOf = (item: BuildingFloor) => building.floors.indexOf(item);
  const floorOf = (key: string) => building.floors.find((item) => item.key === key);
  const chain = building.floors.filter((item) => riser.floors.some((entry) => entry.floorKey === item.key));
  const riserAt = (item: BuildingFloor): Point2 | undefined => riser.floors.find((entry) => entry.floorKey === item.key)?.position;
  const here = chain.indexOf(floor);
  const headAt = chain.findIndex((item) => item.key === network.headend.floorKey);
  const samePlace = (a: Point2, b: Point2) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

  /** Sitio del equipo de un recinto sin dibujar, junto a la vertical. */
  const assumedAt = (room: NetworkRoom): Point2 => assumedEquipmentAt(network, room);
  /** Lleva un cable que llega a un recinto a la altura `h` hasta su equipo: por arriba si viene por el techo y por abajo si viene por el suelo. */
  const intoEquipment = (room: NetworkRoom, h: number, dx: number, dz: number, channel: number) => {
    if (room.source === "riser") {
      const end = h > EQUIPMENT_HEIGHT_M ? EQUIPMENT_HEIGHT_M + EQUIPMENT_HALF_M : EQUIPMENT_HEIGHT_M - EQUIPMENT_HALF_M;
      builder.tube(spot(floor, room.position, h, dx, dz), spot(floor, assumedAt(room), end, dx / 2, dz / 2), channel, floorIndex, floorIndex, PART_CODE.drop, null);
    } else if (h > ENCLOSURE_HEIGHT_M) builder.tube(spot(floor, room.position, h, dx, dz), spot(floor, room.position, ENCLOSURE_HEIGHT_M, dx, dz), channel, floorIndex, floorIndex, PART_CODE.drop, null);
  };

  // ----- Recintos: su tramo de canalización principal hasta la vertical o, si no están dibujados, el equipo junto a ella -----
  const drawn = new Set<string>();
  for (const room of [network.headend, network.origin]) {
    if (room.floorKey !== floor.key) continue;
    if (room.source === "riser") {
      builder.cabinet(room === network.headend ? "headend" : "mainRegisters", assumedAt(room), EQUIPMENT_HEIGHT_M, place, floorIndex, TELECOM_COLORS.principal, none, null, 0, 0);
      continue;
    }
    // Un recinto único lleva la cabecera y los registros principales: su tramo se dibuja una vez.
    if (drawn.has(room.source)) continue;
    drawn.add(room.source);
    for (const segment of room.toRiser) builder.tube(spot(floor, segment.a, level), spot(floor, segment.b, level), principal, floorIndex, floorIndex, PART_CODE.route, null);
    intoEquipment(room, level, 0, 0, principal);
  }

  // ----- Bajantes de RTV: de la cabecera al último derivador de cada rama, junto a la canalización principal -----
  const tapFloors = new Set(drawing.taps.map((tap) => tap.floorKey));
  const withTaps = chain.flatMap((item, index) => (tapFloors.has(item.key) ? [index] : []));
  const lowest = Math.min(headAt, ...withTaps);
  const highest = Math.max(headAt, ...withTaps);
  const trunkShift = (trunk: number) => (trunk - (network.trunks - 1) / 2) * 2 * TRUNK_OFFSET_M;
  /**
   * Dónde cuelgan los derivadores de una planta: en el registro, por debajo
   * de él, cada uno en su bajante. Si el registro cae sobre el armario de un
   * recinto, a los lados del armario, que si no los taparía.
   */
  const tapsAt = (item: BuildingFloor) => {
    const taps = drawing.taps.filter((tap) => tap.floorKey === item.key);
    const position = riserAt(item);
    if (taps.length === 0 || !position) return null;
    const register = taps[0].position;
    const top = registerHeight(item) - TAP_BELOW_M;
    const bottom = top - Math.max(...taps.map((tap) => tap.part)) * TAP_PITCH_M;
    const beside = telecom.enclosures.some((enclosure) => enclosure.floorKey === item.key && Math.hypot(enclosure.position.x - register.x, enclosure.position.y - register.y) < TAP_BESIDE_M);
    const shift = (trunk: number) => (beside ? (trunkShift(trunk) < 0 ? -TAP_BESIDE_M : TAP_BESIDE_M) : trunkShift(trunk));
    // En la misma vertical, la bajante pasa por ellos de camino a la otra planta.
    return { taps, register, top, bottom, shift, inLine: !beside && samePlace(register, position) };
  };
  /** Alturas entre las que la bajante cruza una planta por la vertical: la de la canalización y, si los lleva en línea, las de sus derivadores. */
  const crossing = (item: BuildingFloor): { low: number; high: number } => {
    const itemLevel = levelOf(item);
    const hang = tapsAt(item);
    return hang?.inLine ? { low: Math.min(itemLevel, hang.bottom), high: Math.max(itemLevel, hang.top) } : { low: itemLevel, high: itemLevel };
  };
  const riserHere = riserAt(floor);
  if (headAt >= 0 && here >= 0 && riserHere) {
    for (let trunk = 0; trunk < network.trunks; trunk++) {
      const dx = trunkShift(trunk);
      if (here >= lowest && here < highest) {
        const upper = chain[here + 1];
        builder.tube(spot(floor, riserHere, crossing(floor).high, dx), spot(upper, riserAt(upper)!, crossing(upper).low, dx), rtv, floorIndex, indexOf(upper), PART_CODE.riser, null);
      }
      if (here !== headAt) continue;
      // De la cabecera a la vertical, cada bajante a su altura.
      const h = level + Math.sign(dx) * TRUNK_RISE_M;
      intoEquipment(network.headend, h, dx, 0, rtv);
      for (const segment of network.headend.toRiser) builder.tube(spot(floor, segment.a, h, dx), spot(floor, segment.b, h, dx), rtv, floorIndex, floorIndex, PART_CODE.route, null);
      builder.tube(spot(floor, riserHere, h, dx), spot(floor, riserHere, level, dx), rtv, floorIndex, floorIndex, PART_CODE.route, null);
    }
  }

  // ----- Derivadores: uno por bajante en el registro de la planta, con su tramo de bajante -----
  const hang = tapsAt(floor);
  if (hang && riserHere) {
    const { register, top, bottom } = hang;
    for (const tap of hang.taps) {
      const tx = hang.shift(tap.trunk);
      builder.cabinet("tap", { x: register.x + tx, y: register.y }, top - tap.part * TAP_PITCH_M, place, floorIndex, TELECOM_COLORS.coax, rtv, "tap", 0, SYMBOL_PX, { outputs: tap.outputs, side: tx < 0 ? -1 : 1, load: tap.last ? tap.direction : undefined });
    }
    const { low, high } = crossing(floor);
    for (let trunk = 0; trunk < network.trunks; trunk++) {
      const dx = trunkShift(trunk);
      const tx = hang.shift(trunk);
      if (hang.inLine) {
        // El trozo de bajante que cruza la planta: se ve también con la planta sola, sin los tramos que la unen a las demás.
        if (high - low > 1e-6) builder.tube(spot(floor, register, low, dx), spot(floor, register, high, dx), rtv, floorIndex, floorIndex, PART_CODE.drop, null);
        continue;
      }
      // Apartados de la vertical: de ella al registro por la altura de la canalización, y de ahí a los derivadores.
      if (!samePlace(register, riserHere) || Math.abs(tx - dx) > 1e-6) builder.tube(spot(floor, riserHere, level, dx), spot(floor, register, level, tx), rtv, floorIndex, floorIndex, PART_CODE.route, null);
      if (bottom < level) builder.tube(spot(floor, register, level, tx), spot(floor, register, bottom, tx), rtv, floorIndex, floorIndex, PART_CODE.drop, null);
      if (top > level) builder.tube(spot(floor, register, level, tx), spot(floor, register, top, tx), rtv, floorIndex, floorIndex, PART_CODE.drop, null);
    }
  }

  // ----- Distribuidor de cada PAU que reparte a varias tomas -----
  for (const item of drawing.distributors) {
    if (item.floorKey !== floor.key) continue;
    builder.cabinet("distributor", item.position, building.options.telecomHeightsM.pau - DISTRIBUTOR_BELOW_M, place, floorIndex, TELECOM_COLORS.coax, rtv, "distributor", 0, SYMBOL_PX, { outputs: item.outputs });
  }

  // ----- Antenas: el mástil en la cubierta y sus cables hasta la cabecera -----
  const { capture, headend } = network;
  const topFloor = floorOf(capture.floorKey);
  const headFloor = floorOf(headend.floorKey);
  if (topFloor && headFloor) {
    const dz = CAPTURE_OFFSET_M;
    const cableAt = (item: BuildingFloor) => levelOf(item) + CAPTURE_RISE_M;
    if (floor === topFloor) {
      const roofM = floor.repeat * floor.heightM;
      // Sobre un muro, el tubo baja hasta él; si no, se apoya en la cubierta.
      const cell = cellIndexAt(floor.analysis.floor, capture.position.x, capture.position.y);
      const onWall = cell >= 0 && floor.analysis.floor.blocked[cell] === 1;
      builder.mast(capture.position, roofM, capture.mastM, onWall ? Math.max(0, floor.heightM - floor.clearHeightM) : 0, capture.antennas, place, floorIndex, rtv);
      const h = cableAt(floor);
      builder.tube(spot(floor, capture.position, roofM + capture.mastM - MAST_CABLE_BELOW_M, 0, dz), spot(floor, capture.position, h, 0, dz), rtv, floorIndex, floorIndex, PART_CODE.drop, null);
      for (const segment of capture.run) builder.tube(spot(floor, segment.a, h, 0, dz), spot(floor, segment.b, h, 0, dz), rtv, floorIndex, floorIndex, PART_CODE.route, null);
    }
    if (floor === headFloor) {
      const h = cableAt(floor);
      // Si bajan por la vertical, de ella a la cabecera por el mismo camino que las bajantes.
      if (capture.viaRiser) for (const segment of headend.toRiser) builder.tube(spot(floor, segment.a, h, 0, dz), spot(floor, segment.b, h, 0, dz), rtv, floorIndex, floorIndex, PART_CODE.route, null);
      intoEquipment(headend, h, 0, dz, rtv);
    }
    if (capture.viaRiser && floor !== topFloor && here >= headAt && headAt >= 0 && riserHere) {
      // Tramo de la vertical hasta la planta de encima (la última, aunque la vertical no llegue a ella).
      const next = chain[here + 1];
      const upper = next ?? topFloor;
      const target = next ? riserAt(next)! : capture.target;
      builder.tube(spot(floor, riserHere, cableAt(floor), 0, dz), spot(upper, target, cableAt(upper), 0, dz), rtv, floorIndex, indexOf(upper), PART_CODE.riser, null);
    }
  }

  // ----- Entrada de los operadores: arqueta, canalización externa y de enlace hasta los registros principales -----
  const { entry, origin } = network;
  const originFloor = floorOf(origin.floorKey);
  if (entry && originFloor && entry.floorKey === floor.key) {
    const link = builder.channel(telecomChannel("entry"), TELECOM_COLORS.principal, ENTRY_RADIUS_M);
    const [long, wide] = (ENTRY_CHAMBER.find((row) => network.conduits.pau <= row.upToPau) ?? ENTRY_CHAMBER[0]).size;
    builder.cabinet("chamber", entry.chamber, CHAMBER_HEIGHT_M, place, floorIndex, TELECOM_COLORS.principal, link, "chamber", CHAMBER_SYMBOL_ABOVE_M - CHAMBER_HEIGHT_M, SYMBOL_COMMON_PX, { lid: [long / 1000, wide / 1000] });
    builder.tube(spot(floor, entry.chamber, ENTRY_HEIGHT_M.outside), spot(floor, entry.facade, ENTRY_HEIGHT_M.outside), link, floorIndex, floorIndex, PART_CODE.link, null);
    builder.tube(spot(floor, entry.facade, ENTRY_HEIGHT_M.outside), spot(floor, entry.facade, ENTRY_HEIGHT_M.inside), link, floorIndex, floorIndex, PART_CODE.link, null);
    for (const segment of entry.run) builder.tube(spot(floor, segment.a, ENTRY_HEIGHT_M.inside), spot(floor, segment.b, ENTRY_HEIGHT_M.inside), link, floorIndex, floorIndex, PART_CODE.link, null);
    // Del final del enlace al equipo: en la misma planta o subiendo (o bajando) a la del recinto.
    const equipment = origin.source === "riser" ? assumedAt(origin) : origin.position;
    const foot = spot(originFloor, origin.position, 0);
    const from: [number, number, number] = [foot[0], place.y(ENTRY_HEIGHT_M.inside), foot[2]];
    const below = originFloor.elevationM < floor.elevationM;
    const end = origin.source === "riser" ? EQUIPMENT_HEIGHT_M + (below ? EQUIPMENT_HALF_M : -EQUIPMENT_HALF_M) : below ? ENCLOSURE_HEIGHT_M : ENTRY_HEIGHT_M.inside;
    if (originFloor !== floor || origin.source === "riser") builder.tube(from, spot(originFloor, equipment, end), link, floorIndex, indexOf(originFloor), originFloor === floor ? PART_CODE.drop : PART_CODE.riser, null);
  }
}

/** Lo que pide el visor: la base de una planta, la instalación de un modelo, los muebles o su fachada. */
export type FloorRequest = { floorIndex: number; part: "base" | "furniture" | "facade" | ModelKind };

export type FloorData = { part: "base"; base: FloorBase } | { part: "furniture"; furniture: FloorFurniture } | { part: "facade"; facade: FloorFacade } | { part: ModelKind; install: FloorInstall };

export function buildFloorData(building: BuildingAnalysis, request: FloorRequest, scenes: SceneCache): FloorData {
  const frame = buildingFrame(building);
  if (request.part === "base") return { part: "base", base: buildBase(building, request.floorIndex, frame, scenes) };
  if (request.part === "furniture") {
    const floor = building.floors[request.floorIndex];
    const { width, height, texel } = surfaceSize(floor);
    const furniture = buildFurniture({ building, floor, floorIndex: request.floorIndex, scene: scenes.of(floor), bake: scenes.lightOf(floor), place: placerOf(floor, frame), sizeX: width * texel, sizeZ: height * texel, sun: SUN_DIRECTION });
    return { part: "furniture", furniture };
  }
  if (request.part === "facade") return { part: "facade", facade: buildFacade(shellWork(building, request.floorIndex, frame, scenes), request.floorIndex === building.floors.length - 1) };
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
      add(item.lights);
      add(item.widths);
    }
  };
  if (data.part === "base") {
    const base = data.base;
    chunk(base.walls);
    chunk(base.lines);
    chunk(base.glass);
    if (base.shell) for (const mesh of [base.shell.slab, base.shell.street]) if (mesh) chunk(mesh);
    instances(base.instances);
    add(base.surface.places);
    add(base.surface.shades);
    add(base.surface.sun);
    add(base.surface.pieces);
    add(base.light.data);
    add(base.doors);
    add(base.faces);
    add(base.windows);
    // La cuadrícula de caminar es de la escena (que se guarda): se copia.
  } else if (data.part === "furniture") {
    instances(data.furniture.instances);
    add(data.furniture.shade.data);
    add(data.furniture.footprints);
  } else if (data.part === "facade") {
    add(data.facade.faces);
    for (const mesh of [data.facade.walls, data.facade.copies, data.facade.roof]) if (mesh) chunk(mesh);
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
