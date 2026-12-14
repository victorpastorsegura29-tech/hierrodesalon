// Generador de edificios en DXF: varias plantas, con viviendas, locales,
// oficinas, garaje y zonas comunes, y con los símbolos de electricidad y de
// telecomunicaciones.
//
// Cada planta se describe con rectángulos (estancias), las puertas que unen
// cada pareja de estancias y los puntos de cada estancia. Este archivo lo
// convierte en la descripción del generador de viviendas (`generador.ts`),
// dibuja cada planta con él y las junta en uno o varios archivos, con su
// título y los símbolos que el generador de viviendas no conoce (tomas de
// telecomunicaciones, contadores, caja general de protección, recintos...).
//
// Junto al dibujo devuelve la «verdad» del edificio: plantas, unidades, a qué
// unidad pertenece cada estancia y cada punto, y dónde está cada planta en el
// dibujo. Se usa en el edificio de ejemplo de la web y en los tests.

import type { RoomType } from "./clasificar";
import type { Point2 } from "./dxf";
import type { DrawBlock, DrawItem, Drawing } from "./escribir-dxf";
import { generatePlan, type NamingStyle, type OpeningSpec, type PlanSpec, type PointSpec, type SpecKind } from "./generador";
import { UNIT_FACTORS } from "./parametros";
import type { UnitType } from "./unidades";

// ---------------------------------------------------------------------------
// Descripción
// ---------------------------------------------------------------------------

/** Símbolos que no dibuja el generador de viviendas. */
export type ExtraKind = "emergency" | "pau" | "data" | "rtv" | "tba" | "fiber" | "configurable" | "meters" | "cgp" | "riti" | "rits" | "ritu";

export type LayoutPointKind = SpecKind | ExtraKind;

export interface LayoutRoom {
  /** Rótulo ("" = sin rótulo). */
  label: string;
  type: RoomType;
  /** Unidad a la que pertenece (clave de `BuildingLayout.units`), o `null` si es zona común. */
  unit: string | null;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface LayoutPoint {
  kind: LayoutPointKind;
  room: number;
  /** Posición exacta (puntos de luz), o `undefined` para ponerlo en una pared de la estancia. */
  at?: Point2;
  /** En la pared de la puerta de entrada de la estancia (cuadros, PAU, interruptores). */
  nearDoor?: boolean;
  /** Para las tomas de teleco: dejar una base de enchufe a menos de 50 cm (por defecto, sí). */
  withSocket?: boolean;
}

export interface LayoutFloor {
  /** Título que se escribe debajo de la planta, o `null` para no escribirlo. */
  title: string | null;
  rooms: LayoutRoom[];
  /** Puertas: estancia con estancia, o con la calle (−1). */
  doors: Array<{ a: number; b: number; width?: number }>;
  points: LayoutPoint[];
  /** Textos con el nombre de la unidad, dentro de una de sus estancias. */
  unitLabels: Array<{ room: number; text: string }>;
  /** Lo que se espera leer. */
  expected: { name: string; rank: number; repeat: number };
}

export interface LayoutUnit {
  key: string;
  type: UnitType;
  /** Nombre que se espera (si lleva rótulo), o `null`. */
  name: string | null;
}

export interface SymbolNames {
  layer: string;
  emergencyLayer: string;
  names: Record<ExtraKind, string>;
}

/** Nombres de los símbolos de edificio y de telecomunicaciones, con varias costumbres de dibujo. */
export const SYMBOL_STYLES: SymbolNames[] = [
  {
    layer: "TELECOMUNICACIONES",
    emergencyLayer: "ALUMBRADO EMERGENCIA",
    names: {
      emergency: "LUMINARIA_EMERGENCIA",
      pau: "PAU",
      data: "TOMA_RJ45",
      rtv: "TOMA_TV",
      tba: "COAXIAL_TBA",
      fiber: "TOMA_FIBRA",
      configurable: "RJ45_CONFIGURABLE",
      meters: "CONTADORES",
      cgp: "CGP",
      riti: "RITI",
      rits: "RITS",
      ritu: "RITU",
    },
  },
  {
    layer: "ICT",
    emergencyLayer: "E-ALUMBRADO",
    names: {
      emergency: "EMERGENCIA",
      pau: "RTR",
      data: "RJ45",
      rtv: "TV",
      tba: "TBA",
      fiber: "FIBRA",
      configurable: "TOMA_CONFIGURABLE_RJ45",
      meters: "CENTRALIZACION_CONTADORES",
      cgp: "CAJA_GENERAL_PROTECCION",
      riti: "RECINTO_INFERIOR",
      rits: "RECINTO_SUPERIOR",
      ritu: "RECINTO_UNICO",
    },
  },
];

export interface BuildingLayout {
  floors: LayoutFloor[];
  units: LayoutUnit[];
  naming: NamingStyle;
  symbols: SymbolNames;
  unit: "mm" | "cm" | "m";
  declareUnit: boolean;
  wallM: number;
  wallStyle: PlanSpec["wallStyle"];
  /** Cómo se colocan las plantas: en fila, en columna, en cuadrícula o un archivo por planta. */
  arrangement: "row" | "column" | "grid" | "files";
  /** Separación entre plantas en el dibujo, en metros. */
  gapM: number;
  /** Desplazamiento extra de cada planta (para comprobar la alineación), en metros. */
  shifts: Point2[];
  /** Semilla para colocar puertas y mecanismos. */
  seed: number;
}

// ---------------------------------------------------------------------------
// Verdad
// ---------------------------------------------------------------------------

export interface TruthBuildingPoint {
  kind: LayoutPointKind;
  /** Posición en el dibujo, en metros. */
  position: Point2;
  room: number;
  unit: string | null;
}

export interface BuildingTruthFloor {
  title: string | null;
  name: string;
  rank: number;
  repeat: number;
  /** Archivo en el que está y desplazamiento de la planta en el dibujo, en metros. */
  file: number;
  origin: Point2;
  rooms: Array<{ label: string; type: RoomType; unit: string | null; inside: Point2; areaM2: number }>;
  points: TruthBuildingPoint[];
}

export interface BuildingTruth {
  floors: BuildingTruthFloor[];
  units: LayoutUnit[];
}

export interface GeneratedBuilding {
  files: Array<{ name: string; drawing: Drawing }>;
  truth: BuildingTruth;
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

/** Separación entre una toma de telecomunicaciones y su base de enchufe, en metros. */
const PAIR_SPACING_M = 0.25;
/** Más ancha que esto, una puerta se dibuja solo como hueco (una hoja de garaje no se dibuja con arco). */
const WIDE_DOOR_M = 1.25;

function seededRandom(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    range: (min: number, max: number, step = 0.01): number => Math.round((min + next() * (max - min)) / step) * step,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    shuffle: <T>(items: T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of sorted) if (result.length === 0 || value - result[result.length - 1] > 1e-6) result.push(Math.round(value * 1000) / 1000);
  return result;
}

interface GridEdge {
  vertical: boolean;
  line: number;
  from: number;
  to: number;
  low: number;
  high: number;
}

/** Dibujo de cada símbolo extra (a escala 1 m), con la base en el centro. */
function extraItems(kind: ExtraKind): DrawItem[] {
  const layer = "0";
  const line = (ax: number, ay: number, bx: number, by: number): DrawItem => ({ type: "line", layer, a: { x: ax, y: ay }, b: { x: bx, y: by } });
  const box = (w: number, h: number): DrawItem => ({
    type: "polyline",
    layer,
    closed: true,
    points: [
      { x: -w / 2, y: 0 },
      { x: w / 2, y: 0 },
      { x: w / 2, y: h },
      { x: -w / 2, y: h },
    ],
  });
  switch (kind) {
    case "emergency":
      return [box(0.3, 0.12), line(-0.15, 0, 0.15, 0.12), line(-0.15, 0.12, 0.15, 0)];
    case "pau":
      return [box(0.3, 0.18), line(-0.15, 0.09, 0.15, 0.09)];
    case "meters":
    case "cgp":
    case "riti":
    case "rits":
    case "ritu":
      return [box(0.6, 0.25), line(-0.3, 0, 0.3, 0.25)];
    default:
      return [{ type: "circle", layer, center: { x: 0, y: 0.08 }, radius: 0.07 }, line(-0.07, 0, 0.07, 0)];
  }
}

function scaleItems(items: DrawItem[], scale: number): DrawItem[] {
  const point = (value: Point2): Point2 => ({ x: value.x * scale, y: value.y * scale });
  return items.map((item): DrawItem => {
    switch (item.type) {
      case "line":
        return { ...item, a: point(item.a), b: point(item.b) };
      case "polyline":
        return { ...item, points: item.points.map((vertex) => ({ ...vertex, ...point(vertex) })) };
      case "circle":
        return { ...item, center: point(item.center), radius: item.radius * scale };
      case "arc":
        return { ...item, center: point(item.center), radius: item.radius * scale };
      default:
        return item;
    }
  });
}

// ---------------------------------------------------------------------------
// Una planta
// ---------------------------------------------------------------------------

interface FloorBuild {
  spec: PlanSpec;
  /** Símbolos extra, en metros de la planta (sin el desplazamiento del dibujo). */
  extras: Array<{ kind: ExtraKind; x: number; y: number; angleDeg: number }>;
  /** Puntos en el orden de `floor.points`, en metros de la planta, con su estancia. */
  placed: Array<{ kind: LayoutPointKind; position: Point2; room: number }>;
  width: number;
  height: number;
}

function buildFloor(layout: BuildingLayout, floor: LayoutFloor, seed: number): FloorBuild {
  const random = seededRandom(seed);
  const half = layout.wallM / 2;
  const xs = uniqueSorted(floor.rooms.flatMap((room) => [room.x0, room.x1]));
  const ys = uniqueSorted(floor.rooms.flatMap((room) => [room.y0, room.y1]));
  const columns = xs.length - 1;
  const rows = ys.length - 1;
  const cells: number[][] = [];
  for (let row = 0; row < rows; row++) {
    const line: number[] = [];
    const cy = (ys[row] + ys[row + 1]) / 2;
    for (let column = 0; column < columns; column++) {
      const cx = (xs[column] + xs[column + 1]) / 2;
      line.push(floor.rooms.findIndex((room) => cx > room.x0 && cx < room.x1 && cy > room.y0 && cy < room.y1));
    }
    cells.push(line);
  }
  const at = (row: number, column: number): number => (row >= 0 && row < rows && column >= 0 && column < columns ? cells[row][column] : -1);
  const edges: GridEdge[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const low = at(row, column - 1);
      const high = at(row, column);
      if (low !== high) edges.push({ vertical: true, line: column, from: ys[row], to: ys[row + 1], low, high });
    }
  }
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column < columns; column++) {
      const low = at(row - 1, column);
      const high = at(row, column);
      if (low !== high) edges.push({ vertical: false, line: row, from: xs[column], to: xs[column + 1], low, high });
    }
  }
  // Un muro largo entre las mismas dos estancias se trata como un solo borde.
  edges.sort((a, b) => Number(a.vertical) - Number(b.vertical) || a.line - b.line || a.from - b.from);
  const merged: GridEdge[] = [];
  for (const edge of edges) {
    const last = merged[merged.length - 1];
    if (last && last.vertical === edge.vertical && last.line === edge.line && last.low === edge.low && last.high === edge.high && Math.abs(last.to - edge.from) < 1e-6) {
      last.to = edge.to;
    } else {
      merged.push({ ...edge });
    }
  }
  const taken = new Map<GridEdge, Array<[number, number]>>();
  const take = (edge: GridEdge, from: number, to: number) => taken.set(edge, [...(taken.get(edge) ?? []), [from, to]]);
  const placeSpan = (edge: GridEdge, width: number, padding: number): number | null => {
    const min = edge.from + half + 0.15 + padding;
    const max = edge.to - half - 0.15 - padding - width;
    if (max < min) return null;
    for (let attempt = 0; attempt < 16; attempt++) {
      const start = Math.round(random.range(min, max) * 100) / 100;
      if (start < min - 1e-9 || start > max + 1e-9) continue;
      const overlaps = (taken.get(edge) ?? []).some(([a, b]) => start - padding < b && start + width + padding > a);
      if (!overlaps) return start;
    }
    return null;
  };

  // ----- Puertas -----
  const doors: OpeningSpec[] = [];
  const doorEdges = new Map<number, GridEdge[]>();
  for (const door of floor.doors) {
    const candidates = merged.filter((edge) => (edge.low === door.a && edge.high === door.b) || (edge.low === door.b && edge.high === door.a));
    const width = door.width ?? random.pick([0.8, 0.8, 0.9]);
    let placed = false;
    for (const edge of random.shuffle(candidates).sort((a, b) => b.to - b.from - (a.to - a.from))) {
      const start = placeSpan(edge, width, 0.1);
      if (start === null) continue;
      take(edge, start - 0.1, start + width + 0.1);
      let side: 1 | -1 = random.pick([1, -1] as const);
      if (edge.low < 0) side = 1;
      if (edge.high < 0) side = -1;
      // Las puertas anchas (garaje, escaparate) no se dibujan con hoja: solo el hueco.
      doors.push({ vertical: edge.vertical, line: edge.line, start, width, symbol: width > WIDE_DOOR_M ? "none" : "arc", side, hingeAtEnd: random.pick([true, false]) });
      for (const room of [door.a, door.b]) if (room >= 0) doorEdges.set(room, [...(doorEdges.get(room) ?? []), edge]);
      placed = true;
      break;
    }
    if (!placed) throw new Error(`No cabe la puerta entre ${door.a} y ${door.b}`);
  }

  // ----- Ventanas en fachada -----
  const windows: OpeningSpec[] = [];
  for (const edge of merged) {
    if ((edge.low >= 0 && edge.high >= 0) || edge.to - edge.from < 1.8) continue;
    const width = Math.min(1.4, Math.round((edge.to - edge.from - 0.9) * 10) / 10);
    const start = placeSpan(edge, width, 0.1);
    if (start === null) continue;
    take(edge, start - 0.1, start + width + 0.1);
    windows.push({ vertical: edge.vertical, line: edge.line, start, width, symbol: "lines" });
  }

  // ----- Puntos -----
  const points: PointSpec[] = [];
  const extras: FloorBuild["extras"] = [];
  const placed: FloorBuild["placed"] = [];
  /** Sitio libre en una pared de la estancia; con `pair`, deja otro a 25 cm en la misma pared. */
  const wallSpot = (room: number, preferred: GridEdge[], pair = false): { x: number; y: number; angleDeg: number; second: Point2 | null } | null => {
    const own = merged.filter((edge) => edge.low === room || edge.high === room);
    const width = pair ? PAIR_SPACING_M : 0;
    for (const edge of [...preferred.filter((item) => own.includes(item)), ...random.shuffle(own)]) {
      const along = placeSpan(edge, width, 0.16);
      if (along === null) continue;
      take(edge, along - 0.16, along + width + 0.16);
      const sign = edge.high === room ? 1 : -1;
      const line = edge.vertical ? xs[edge.line] : ys[edge.line];
      const across = line + sign * half;
      const angleDeg = edge.vertical ? (sign === 1 ? 0 : 180) : sign === 1 ? 90 : 270;
      const at = (value: number): Point2 => (edge.vertical ? { x: across, y: value } : { x: value, y: across });
      return { ...at(along), angleDeg, second: pair ? at(Math.round((along + width) * 1000) / 1000) : null };
    }
    return null;
  };
  const isExtra = (kind: LayoutPointKind): kind is ExtraKind =>
    kind === "emergency" ||
    kind === "pau" ||
    kind === "data" ||
    kind === "rtv" ||
    kind === "tba" ||
    kind === "fiber" ||
    kind === "configurable" ||
    kind === "meters" ||
    kind === "cgp" ||
    kind === "riti" ||
    kind === "rits" ||
    kind === "ritu";
  const telecom = new Set<LayoutPointKind>(["data", "rtv", "tba", "fiber", "configurable"]);
  for (const point of floor.points) {
    const room = floor.rooms[point.room];
    // Toma de teleco: con su base de enchufe al lado, en la misma pared.
    const pair = telecom.has(point.kind) && point.withSocket !== false && !point.at;
    const spot = point.at ? { x: point.at.x, y: point.at.y, angleDeg: 90, second: null } : wallSpot(point.room, point.nearDoor ? (doorEdges.get(point.room) ?? []) : [], pair);
    if (!spot) throw new Error(`No cabe el punto ${point.kind} en ${room.label || point.room}`);
    const position = { x: spot.x, y: spot.y };
    if (isExtra(point.kind)) extras.push({ kind: point.kind, ...position, angleDeg: spot.angleDeg });
    else points.push({ kind: point.kind, ...position, angleDeg: spot.angleDeg });
    placed.push({ kind: point.kind, position, room: point.room });
    if (spot.second) {
      points.push({ kind: "socket", ...spot.second, angleDeg: spot.angleDeg });
      placed.push({ kind: "socket", position: spot.second, room: point.room });
    }
  }

  const spec: PlanSpec = {
    xs,
    ys,
    cells,
    rooms: floor.rooms.map((room) => ({ label: room.label, type: room.type })),
    wallM: layout.wallM,
    wallStyle: layout.wallStyle,
    doors,
    windows,
    points,
    naming: layout.naming,
    unit: layout.unit,
    declareUnit: layout.declareUnit,
    origin: { x: 0, y: 0 },
    extras: { furniture: false, dimensions: false, frame: false, legend: false, hiddenLayer: false, areaTexts: false, mtext: false, centeredText: true },
  };
  return { spec, extras, placed, width: xs[xs.length - 1] - xs[0], height: ys[ys.length - 1] - ys[0] };
}

// ---------------------------------------------------------------------------
// Edificio
// ---------------------------------------------------------------------------

/** Dibuja el edificio y devuelve los archivos y la verdad. */
export function generateBuilding(layout: BuildingLayout): GeneratedBuilding {
  const builds = layout.floors.map((floor, index) => buildFloor(layout, floor, layout.seed * 31 + index * 7 + 1));
  const scale = 1 / UNIT_FACTORS[layout.unit];
  const maxWidth = Math.max(...builds.map((build) => build.width));
  const maxHeight = Math.max(...builds.map((build) => build.height));
  const columns = layout.arrangement === "grid" ? Math.ceil(Math.sqrt(builds.length)) : builds.length;
  // Posición de cada planta en el dibujo (en metros).
  const origins: Point2[] = builds.map((_, index) => {
    const shift = layout.shifts[index] ?? { x: 0, y: 0 };
    const step = { x: maxWidth + layout.gapM, y: maxHeight + layout.gapM };
    let base: Point2;
    if (layout.arrangement === "row") base = { x: index * step.x, y: 0 };
    else if (layout.arrangement === "column") base = { x: 0, y: -index * step.y };
    else if (layout.arrangement === "grid") base = { x: (index % columns) * step.x, y: -Math.floor(index / columns) * step.y };
    else base = { x: 0, y: 0 };
    return { x: Math.round((base.x + shift.x) * 1000) / 1000, y: Math.round((base.y + shift.y) * 1000) / 1000 };
  });

  const files: Array<{ name: string; drawing: Drawing }> = [];
  const fileOf = (index: number) => (layout.arrangement === "files" ? index : 0);
  const fileCount = layout.arrangement === "files" ? builds.length : 1;
  for (let file = 0; file < fileCount; file++) {
    files.push({
      name: layout.arrangement === "files" ? fileName(layout.floors[file], file) : "edificio.dxf",
      drawing: { insUnits: layout.declareUnit ? { mm: 4, cm: 5, m: 6 }[layout.unit] : null, layers: [], blocks: [], items: [] },
    });
  }
  const layerSets = files.map(() => new Set<string>(["0"]));
  const blockMaps = files.map(() => new Map<string, DrawBlock>());

  const truthFloors: BuildingTruthFloor[] = [];
  builds.forEach((build, index) => {
    const floor = layout.floors[index];
    const origin = origins[index];
    const generated = generatePlan({ ...build.spec, origin });
    const file = fileOf(index);
    const drawing = files[file].drawing;
    for (const item of generated.drawing.items) {
      drawing.items.push(item);
      layerSets[file].add(item.layer);
    }
    for (const block of generated.drawing.blocks) if (!blockMaps[file].has(block.name)) blockMaps[file].set(block.name, block);
    for (const layer of generated.drawing.layers) layerSets[file].add(layer.name);
    const place = (point: Point2): Point2 => ({ x: (point.x + origin.x) * scale, y: (point.y + origin.y) * scale });

    // Símbolos extra.
    for (const extra of build.extras) {
      const name = layout.symbols.names[extra.kind];
      if (!blockMaps[file].has(name)) blockMaps[file].set(name, { name, base: { x: 0, y: 0 }, items: scaleItems(extraItems(extra.kind), scale) });
      const layer = extra.kind === "emergency" ? layout.symbols.emergencyLayer : extra.kind === "meters" || extra.kind === "cgp" ? layout.naming.layers.points.panel : layout.symbols.layer;
      drawing.items.push({ type: "insert", layer, name, position: place(extra), rotationDeg: extra.angleDeg - 90 });
      layerSets[file].add(layer);
    }
    // Nombre de cada unidad, debajo del rótulo de una de sus estancias.
    for (const label of floor.unitLabels) {
      const room = floor.rooms[label.room];
      const center = { x: (room.x0 + room.x1) / 2, y: (room.y0 + room.y1) / 2 - 0.45 };
      drawing.items.push({ type: "text", layer: layout.naming.layers.text, position: place(center), height: 0.16 * scale, text: label.text, centered: true });
    }
    // Título debajo de la planta.
    if (floor.title) {
      const position = { x: build.width / 2 - floor.title.length * 0.35 * 0.3, y: -1.6 };
      drawing.items.push({ type: "text", layer: layout.naming.layers.text, position: place(position), height: 0.35 * scale, text: floor.title });
    }

    truthFloors.push({
      title: floor.title,
      name: floor.expected.name,
      rank: floor.expected.rank,
      repeat: floor.expected.repeat,
      file,
      origin,
      rooms: floor.rooms.map((room, roomIndex) => ({
        label: room.label,
        type: room.type,
        unit: room.unit,
        inside: { x: generated.truth.rooms[roomIndex].inside.x, y: generated.truth.rooms[roomIndex].inside.y },
        areaM2: generated.truth.rooms[roomIndex].areaM2,
      })),
      points: build.placed.map((point) => ({
        kind: point.kind,
        position: { x: point.position.x + origin.x, y: point.position.y + origin.y },
        room: point.room,
        unit: floor.rooms[point.room].unit,
      })),
    });
  });
  files.forEach((file, index) => {
    file.drawing.layers = [...layerSets[index]].map((name) => ({ name }));
    file.drawing.blocks = [...blockMaps[index].values()];
  });
  return { files, truth: { floors: truthFloors, units: layout.units } };
}

/** Nombre de archivo de una planta suelta: «planta-baja.dxf», «sotano.dxf»... */
function fileName(floor: LayoutFloor, index: number): string {
  const base = (floor.title ?? `dibujo ${index + 1}`)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || `planta-${index + 1}`}.dxf`;
}
