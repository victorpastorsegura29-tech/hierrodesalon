// Medición automática de una instalación de vivienda a partir de su plano DXF.
//
// Recorrido completo, de archivo a medición:
//   1. Leer el DXF y deshacer sus bloques.
//   2. Reconocer por el nombre qué capas son muros y qué bloques son enchufes,
//      puntos de luz, interruptores, cuadro...
//   3. Pasar el dibujo a metros.
//   4. Sacar la planta y las estancias (con su nombre y su superficie).
//   5. Repartir los puntos en circuitos según la ITC-BT-25.
//   6. Trazar cada circuito desde el cuadro y medirlo.
//   7. Comprobar la sección de cada circuito por caída de tensión.
//
// Es una función pura: no toca el navegador ni la red, así que el servidor
// puede repetir el mismo cálculo al generar el informe.

import { calculateDwellingCircuits, type DwellingCircuitsResult } from "@/lib/calc/circuitos-vivienda";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { GRADE_NAMES } from "@/lib/calc/grado-electrificacion";
import type { CalcWarning, ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";
import {
  ADDITIONAL_DWELLING_CIRCUITS,
  DWELLING_CIRCUITS,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  NOMINAL_VOLTAGE,
  type DwellingCircuitCode,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { dominantAngle, flattenDxf, rotatePlan, scalePlan, tessellateArc, tessellateCircle, type FlatArc, type FlatPlan, type Segment } from "./aplanar";
import {
  CIRCUIT_BY_KIND,
  classifyLayer,
  classifyRoomLabel,
  classifySymbol,
  explicitCircuit,
  isOpeningBlock,
  isWetRoom,
  layerPointKind,
  POINT_KIND_NAMES,
  type LayerRole,
  type PointKind,
} from "./clasificar";
import { parseDxf, type DxfDocument, type Point2 } from "./dxf";
import { applyFloorEdits, pointEditKey, type FloorEdits } from "./correcciones";
import { classifyBuildingSymbol } from "./simbolos-edificio";
import { buildFloorMap, DEFAULT_FLOOR_OPTIONS, evaluateClosure, labelFloorZones, nearInside, paintClosure, rasterizeSegments, roomAt, roomsWithDeepAnchor, zoneNear, type FloorMap, type Room, type RoomLabel } from "./estancias";
import { DEFAULT_OPENING_OPTIONS, findWallOpenings, type WallOpening } from "./huecos";
import { openAirRooms } from "./carpinteria";
import { declaredOpeningOf, DRAWN_PLAN_LAYER, isDeclaringLayer, type Closure } from "./huecos-declarados";
import {
  DEFAULT_PLAN_OPTIONS,
  INSUNITS_CODES,
  SINGLE_PHASE_CONDUCTORS,
  UNIT_FACTORS,
  UNIT_NAMES,
  type PlanOptions,
  type PlanUnit,
  type PremisesCircuitKind,
  type WiredKind,
} from "./parametros";
import { buildRouteGraph, routeTree, type RouteGraph } from "./trazado";

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface PlanPoint {
  id: number;
  kind: PointKind;
  /** Posición en planta, en metros. */
  position: Point2;
  /** Bloque del que sale, o `null` si era un círculo o un punto suelto. */
  block: string | null;
  layer: string;
  /** Cómo se ha reconocido. */
  matchedBy: "block" | "attribute" | "layer" | "manual" | "shape" | "text";
  /** Estancia en la que está (0 = ninguna). */
  roomId: number;
  roomName: string;
  /** `true` si está en un baño o en una cocina. */
  wet: boolean;
  /** Altura de montaje sobre el suelo, en metros. */
  heightM: number;
  /** Circuito al que se ha asignado, o `null` si no se cablea. */
  circuitId: string | null;
  /** Metros de tubo desde el cuadro hasta el punto, verticales incluidas. `null` si no se cablea. */
  lengthM: number | null;
  /** Clave para corregirlo a mano (ver `correcciones.ts`): no cambia aunque cambien los ajustes. */
  editKey: string;
  /** Si se ha corregido a mano: añadido o cambiado. */
  edited?: "added" | "changed";
}

export interface PlanCircuit {
  /** Nombre único: "C1", "C7", "C7 (2)". Con varios cuadros lleva delante el cuadro. */
  id: string;
  /** Código del circuito: "C1", "C7"... */
  code: string;
  /** Fila de la tabla 1 de la ITC-BT-25 de la que toma sus características. */
  baseCode: DwellingCircuitCode;
  name: string;
  /** Punto (de tipo cuadro) del que sale. En un edificio, −1 en las plantas que no tienen su cuadro. */
  panelId: number;
  pointIds: number[];
  /** Puntos de utilización que cuentan para el máximo (los interruptores no cuentan). */
  countedPoints: number;
  maxPoints: number | null;
  breakerA: number;
  /** Sección mínima de la tabla, en mm². */
  tableSectionMm2: number;
  /** Sección elegida, en mm² (mayor que la de la tabla si lo pide la caída de tensión). */
  sectionMm2: number;
  sectionRaised: boolean;
  /** Diámetro del tubo de la tabla, en mm. */
  conduitMm: number;
  /** Metros de tubo en horizontal (medidos en planta). */
  horizontalM: number;
  /** Metros de tubo en vertical (subidas y bajadas por la pared). */
  verticalM: number;
  /** Metros de tubo: horizontal + vertical, sin margen. */
  conduitM: number;
  /** Metros de tubo con el margen añadido. */
  conduitOrderM: number;
  /** Número de conductores (fase, neutro y protección). */
  conductors: number;
  /** Metros de conductor con el margen añadido. */
  cableOrderM: number;
  /** Longitud del cuadro al punto más alejado, en metros (la que se usa para la caída de tensión). */
  farthestM: number;
  farthestPointId: number | null;
  dropPercent: number;
  dropLimitPercent: number;
  status: ComplianceStatus;
  /** Metros de trazado que caen fuera de la planta detectada (0 = todo por dentro). */
  outsideM: number;
  /** Trazado en planta, para dibujarlo. */
  segments: Segment[];
  warnings: CalcWarning[];
  /** En edificios: tipo de circuito (de vivienda o de local) y unidad a la que pertenece. */
  category?: CircuitCategory;
  unitKey?: string;
  /** En edificios, si el circuito pasa por varias plantas: metros de toda la línea (los demás campos son los de esta planta). */
  whole?: { conduitM: number; conduitOrderM: number; cableOrderM: number; horizontalM: number; verticalM: number; points: number; floors: number };
  /** En edificios, si el circuito pasa por varias plantas: su montante en esta planta. */
  riser?: CircuitRiser | null;
}

/** Montante de un circuito que pasa por varias plantas, visto desde una de ellas. */
export interface CircuitRiser {
  /** Dónde sube o baja, en coordenadas de la planta. */
  at: Point2;
  /** Si desde esta planta sigue hacia arriba o hacia abajo. */
  up: boolean;
  down: boolean;
}

/** Tipo de circuito: de vivienda (tabla de la ITC-BT-25) o de local, oficina o zonas comunes. */
export type CircuitCategory = "dwelling" | PremisesCircuitKind;

export interface LayerInfo {
  name: string;
  role: LayerRole;
  /** Número de piezas de dibujo que hay en la capa. */
  entities: number;
}

export interface UnknownBlock {
  name: string;
  layer: string;
  count: number;
}

export interface PlanTotals {
  /** Metros de conductor por sección, con el margen añadido. */
  cableBySection: Array<{ sectionMm2: number; meters: number }>;
  /** Metros de tubo por diámetro, con el margen añadido. */
  conduitByDiameter: Array<{ diameterMm: number; meters: number }>;
  cableM: number;
  conduitM: number;
}

export interface PlanAnalysis {
  /** Unidad en la que estaba dibujado el plano. */
  unit: PlanUnit;
  /** De dónde sale la unidad: del archivo, deducida del tamaño o elegida a mano. */
  unitSource: "file" | "guessed" | "manual";
  /** Ancho y alto del dibujo de muros, en metros. */
  sizeM: { width: number; height: number };
  /**
   * Giro que se ha deshecho para enderezar el plano: estaba dibujado `angleDeg`
   * grados girado alrededor de `pivot` (en metros). Todas las coordenadas del
   * resultado están en el plano ya enderezado.
   */
  alignment: { angleDeg: number; pivot: Point2 };
  /** Superficie útil: suma de las estancias sin las terrazas ni los patios, en m². */
  usefulAreaM2: number;
  rooms: Room[];
  points: PlanPoint[];
  circuits: PlanCircuit[];
  totals: PlanTotals;
  /** Circuitos mínimos, grado de electrificación y diferenciales según la ITC-BT-25. `null` si no hay datos suficientes. */
  dwelling: DwellingSummary | null;
  /** Recuento de puntos por tipo. */
  counts: Partial<Record<PointKind, number>>;
  layers: LayerInfo[];
  /** Bloques que no se han reconocido (candidatos a asignar a mano). */
  unknownBlocks: UnknownBlock[];
  warnings: CalcWarning[];
  /** Geometría para dibujar el modelo: muros, carpintería y cierres de hueco, en metros. */
  geometry: { walls: Segment[]; openings: Segment[]; closures: Closure[]; doorLeaves: Segment[] };
  floor: FloorMap;
  options: PlanOptions;
  normativeVersion: string;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/** Un arco de un cuarto de vuelta con este radio es el barrido de una puerta. */
const DOOR_ARC = { minRadiusM: 0.45, maxRadiusM: 1.3, minSweep: (80 * Math.PI) / 180, maxSweep: (100 * Math.PI) / 180 };
/** Lo dibujado a menos de esta distancia de la línea eje–arco es la hoja de la puerta (puede ser un rectángulo fino). */
const DOOR_LEAF_STRIP_M = 0.06;
/** Dos líneas a menos de esto son la misma línea dibujada dos veces. */
const DOOR_LEAF_SAME_M = 0.015;
/** Tamaño razonable del dibujo de una planta, en metros. Fuera de aquí, la unidad está mal. */
const PLAUSIBLE_SIZE_M = { min: 2, max: 2000 };
// Para adivinar la unidad cuando el archivo no la dice (criterios de la herramienta):
/** Radio de la hoja de una puerta normal, en metros. */
const USUAL_DOOR_M = { min: 0.55, max: 1.1 };
/** Tamaño normal de una planta, en metros. */
const USUAL_SIZE_M = { min: 2, max: 150 };
/** Lo que separa un muro del paralelo más cercano: desde un tabique fino hasta el ancho de una estancia muy grande. */
const USUAL_WALL_SPACING_M = { min: 0.04, max: 15 };
/** Altura normal de los textos de un plano, en metros (legibles al imprimir a 1:50 o 1:100). */
const USUAL_TEXT_HEIGHT_M = { min: 0.05, max: 0.8 };
/** Tramos de muro que se miran para estimar la separación entre paralelos. */
const WALL_SPACING_SAMPLE = 200;
/** Radio máximo de un círculo suelto para contarlo como símbolo, en metros. */
const MAX_SHAPE_SYMBOL_RADIUS_M = 0.5;
/** Dos símbolos iguales a menos de esto son el mismo dibujado dos veces. */
const DUPLICATE_DISTANCE_M = 0.005;
const MAX_UNKNOWN_BLOCKS = 40;
/** Un símbolo a más de esta distancia de la planta no pertenece a ella (leyenda, cajetín...). */
export const OUTSIDE_SYMBOL_M = 1;
/** Distancia a la que se mira qué estancia hay a cada lado de un hueco dudoso. */
const WEAK_OPENING_PROBE_M = 0.12;
/** Giro mínimo del plano para enderezarlo (0,005°: 2 mm de desvío a 20 m). */
const MIN_STRAIGHTEN_RAD = (0.005 * Math.PI) / 180;

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

function isDoorArc(arc: FlatArc): boolean {
  return (
    arc.radius >= DOOR_ARC.minRadiusM &&
    arc.radius <= DOOR_ARC.maxRadiusM &&
    arc.sweep >= DOOR_ARC.minSweep &&
    arc.sweep <= DOOR_ARC.maxSweep
  );
}

/** «1 toma» o «3 tomas»: el número con la palabra en singular o en plural. */
export function countOf(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function pathSegments(points: Point2[]): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) segments.push({ a: points[i], b: points[i + 1] });
  return segments;
}

/** Rectángulo que encierra unos tramos (infinito y al revés si no hay ninguno). */
function boxOf(segments: Segment[]): FloorRegion {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { a, b } of segments) {
    box.minX = Math.min(box.minX, a.x, b.x);
    box.maxX = Math.max(box.maxX, a.x, b.x);
    box.minY = Math.min(box.minY, a.y, b.y);
    box.maxY = Math.max(box.maxY, a.y, b.y);
  }
  return box;
}

/** Valor central de una lista de números, o `null` si está vacía. */
function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Distancia típica de un tramo de muro al paralelo más cercano que tiene al
 * lado, en unidades del dibujo: el grosor del muro si está dibujado con dos
 * líneas, o el ancho de las estancias si está dibujado con una. `null` si no
 * hay bastantes muros para saberlo.
 */
function typicalWallSpacing(walls: Segment[]): number | null {
  const pieces = walls
    .map((wall) => ({ wall, size: Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y) }))
    .filter((piece) => piece.size > 0);
  const probes = [...pieces].sort((a, b) => b.size - a.size).slice(0, WALL_SPACING_SAMPLE);
  const nearest: number[] = [];
  for (const probe of probes) {
    const ux = (probe.wall.b.x - probe.wall.a.x) / probe.size;
    const uy = (probe.wall.b.y - probe.wall.a.y) / probe.size;
    let best = Infinity;
    for (const other of pieces) {
      if (other === probe) continue;
      const vx = (other.wall.b.x - other.wall.a.x) / other.size;
      const vy = (other.wall.b.y - other.wall.a.y) / other.size;
      // Solo los paralelos...
      if (Math.abs(ux * vy - uy * vx) > 0.02) continue;
      // ...que queden al lado (no a continuación)...
      const fromA = (other.wall.a.x - probe.wall.a.x) * ux + (other.wall.a.y - probe.wall.a.y) * uy;
      const fromB = (other.wall.b.x - probe.wall.a.x) * ux + (other.wall.b.y - probe.wall.a.y) * uy;
      const overlap = Math.min(Math.max(fromA, fromB), probe.size) - Math.max(Math.min(fromA, fromB), 0);
      if (overlap < 0.2 * Math.min(probe.size, other.size)) continue;
      // ...y que no sean la misma línea dibujada dos veces.
      const apart = Math.abs((other.wall.a.x - probe.wall.a.x) * uy - (other.wall.a.y - probe.wall.a.y) * ux);
      if (apart > probe.size * 1e-4 && apart < best) best = apart;
    }
    if (Number.isFinite(best)) nearest.push(best);
  }
  return nearest.length >= 3 ? medianOf(nearest) : null;
}

/** Un grupo de hasta estos tramos no cierra ninguna estancia: no puede ser otra planta. */
const STRAY_MAX_LINES = 2;
/** Un trazo suelto está «lejos» a partir de estas veces lo que mide todo lo demás. */
const STRAY_GAP = 2;
/** Un tramo tantas veces más largo que todo lo demás junto no es un muro: es un vértice mal puesto (que estira dos). */
const STRAY_LENGTH = 20;

/**
 * Trazos sueltos que no son de la planta: una o dos rayas perdidas muy lejos, o
 * una raya larguísima. No cuentan para saber cuánto mide el plano, en qué unidad
 * está ni si está girado. Devuelve sus posiciones en `walls`.
 */
export function strayLines(walls: Segment[]): Set<number> {
  const stray = new Set<number>();
  const extent = (list: number[], axis: "x" | "y"): [number, number] => {
    let min = Infinity;
    let max = -Infinity;
    for (const index of list) {
      min = Math.min(min, walls[index].a[axis], walls[index].b[axis]);
      max = Math.max(max, walls[index].a[axis], walls[index].b[axis]);
    }
    return [min, max];
  };
  const sideOf = (list: number[]): number => Math.max(...(["x", "y"] as const).map((axis) => extent(list, axis)).map(([min, max]) => max - min));
  const remaining = () => walls.map((_, index) => index).filter((index) => !stray.has(index));
  for (let before = -1; before !== stray.size; ) {
    before = stray.size;
    // Rayas larguísimas: la más larga, o las dos, si dejan muy pequeño a todo el resto
    const longest = remaining()
      .map((index) => ({ index, size: Math.hypot(walls[index].b.x - walls[index].a.x, walls[index].b.y - walls[index].a.y) }))
      .sort((a, b) => b.size - a.size);
    for (let count = Math.min(2, longest.length - 3); count > 0; count--) {
      if (longest[count - 1].size <= STRAY_LENGTH * sideOf(longest.slice(count).map(({ index }) => index))) continue;
      for (const { index } of longest.slice(0, count)) stray.add(index);
      break;
    }
    // Rayas perdidas: grupos de uno o dos tramos separados de los demás en horizontal o en vertical
    for (const axis of ["x", "y"] as const) {
      const low = (index: number) => Math.min(walls[index].a[axis], walls[index].b[axis]);
      const groups: Array<{ lines: number[]; min: number; max: number }> = [];
      for (const index of remaining().sort((a, b) => low(a) - low(b))) {
        const high = Math.max(walls[index].a[axis], walls[index].b[axis]);
        const last = groups.at(-1);
        if (last && low(index) <= last.max) {
          last.lines.push(index);
          last.max = Math.max(last.max, high);
        } else groups.push({ lines: [index], min: low(index), max: high });
      }
      const body = groups.filter((group) => group.lines.length > STRAY_MAX_LINES);
      if (body.length === 0) continue;
      const far = STRAY_GAP * sideOf(body.flatMap((group) => group.lines));
      for (const group of groups) {
        if (!body.includes(group) && body.every((other) => group.min - other.max > far || other.min - group.max > far)) {
          for (const index of group.lines) stray.add(index);
        }
      }
    }
  }
  return stray;
}

/** Puertas que se miran para contrastar la unidad que dice el archivo. */
const DOOR_SAMPLE = 100;

/**
 * Radio típico de las puertas que se ven sin duda: un cuarto de círculo con su
 * hoja (una línea del centro a una punta). Una esquina redondeada o la curva de
 * un lavabo no la tienen. En unidades del dibujo; `null` si no hay ninguna.
 */
function clearDoorRadius(arcs: FlatArc[], segments: Segment[]): number | null {
  const near = (a: Point2, b: Point2, reach: number) => Math.hypot(a.x - b.x, a.y - b.y) <= reach;
  const doors = arcs.slice(0, DOOR_SAMPLE).filter((arc) => {
    const reach = arc.radius * 0.1;
    const isTip = (point: Point2) => near(point, arc.start, reach) || near(point, arc.end, reach);
    return segments.some(({ a, b }) => (near(a, arc.center, reach) && isTip(b)) || (near(b, arc.center, reach) && isTip(a)));
  });
  return medianOf(doors.map((arc) => arc.radius));
}

/** Por qué no se acepta la unidad que dice el archivo. */
type UnitRejection = { unit: PlanUnit; reason: "size" | "drawing"; doorM?: undefined } | { unit: PlanUnit; reason: "doors"; doorM: number };

/**
 * Unidad del dibujo a partir de lo que dice el archivo y, si no lo dice, de lo
 * que mide lo dibujado: las puertas, los muros (`wallSpacing`, ver
 * `typicalWallSpacing`), los textos (`textHeight`, su altura típica) y el
 * tamaño total (`rawSize`). `clearDoor` da el radio de las puertas que se ven
 * sin duda (ver `clearDoorRadius`). Todo en unidades del dibujo.
 */
function detectUnit(
  document: DxfDocument,
  rawSize: number,
  doorRadii: number[],
  clearDoor: () => number | null,
  wallSpacing: number | null,
  textHeight: number | null,
  requested: PlanOptions["unit"],
): { unit: PlanUnit; source: PlanAnalysis["unitSource"]; declaredRejected: UnitRejection | null; doubtful?: boolean } {
  if (requested !== "auto") return { unit: requested, source: "manual", declaredRejected: null };

  const within = (value: number, range: { min: number; max: number }) => value >= range.min && value <= range.max;
  const plausible = (unit: PlanUnit) => within(rawSize * UNIT_FACTORS[unit], PLAUSIBLE_SIZE_M);
  const candidates: PlanUnit[] = ["mm", "cm", "m"];
  // Si hay puertas dibujadas, su hoja (60 a 100 cm) delata la unidad.
  const unitOfDoor = (radius: number | null) => (radius === null ? undefined : candidates.find((unit) => within(radius * UNIT_FACTORS[unit], USUAL_DOOR_M)));
  const oddities = (unit: PlanUnit): number => {
    const scale = UNIT_FACTORS[unit];
    const oddWalls = wallSpacing !== null && !within(wallSpacing * scale, USUAL_WALL_SPACING_M);
    const oddTexts = textHeight !== null && !within(textHeight * scale, USUAL_TEXT_HEIGHT_M);
    return Number(oddWalls) + Number(oddTexts);
  };
  const usual = candidates.filter((unit) => within(rawSize * UNIT_FACTORS[unit], USUAL_SIZE_M));

  const declared = document.insUnits !== null ? INSUNITS_CODES[document.insUnits] : undefined;
  let rejected: UnitRejection | null = null;
  if (declared) {
    if (rawSize !== 0 && !plausible(declared)) rejected = { unit: declared, reason: "size" };
    else {
      // Muchos archivos declaran una unidad que no es la del dibujo (la que traía
      // la plantilla). Solo se les lleva la contraria si lo dibujado lo deja claro:
      // las puertas no miden como una puerta y con otra unidad todo encaja, o los
      // muros y los textos salen los dos mal y con otra salen los dos bien.
      const radius = clearDoor();
      const doorM = radius === null ? null : radius * UNIT_FACTORS[declared];
      const doorsFit = doorM !== null && within(doorM, { min: DOOR_ARC.minRadiusM, max: DOOR_ARC.maxRadiusM });
      const fits = (unit: PlanUnit) => usual.includes(unit) && oddities(unit) === 0;
      const byClearDoor = unitOfDoor(radius);
      if (doorM !== null && !doorsFit && byClearDoor && fits(byClearDoor)) {
        return { unit: byClearDoor, source: "guessed", declaredRejected: { unit: declared, reason: "doors", doorM } };
      }
      const byDrawing = !doorsFit && oddities(declared) === 2 ? candidates.find(fits) : undefined;
      if (byDrawing) return { unit: byDrawing, source: "guessed", declaredRejected: { unit: declared, reason: "drawing" } };
      // Sin pruebas para llevarle la contraria, pero con algo raro: se avisa. En
      // pulgadas o en pies no dibuja nadie aquí; es lo que traen las plantillas americanas.
      const doubtful = !doorsFit && (declared === "in" || declared === "ft" || (oddities(declared) > 0 && candidates.some(fits)));
      return { unit: declared, source: "file", declaredRejected: null, doubtful };
    }
  }

  const byDoor = unitOfDoor(medianOf(doorRadii));
  if (byDoor && plausible(byDoor)) return { unit: byDoor, source: "guessed", declaredRejected: rejected };
  // Si no, por el tamaño: una vivienda mide metros, cientos de centímetros o miles de milímetros.
  const bySize: PlanUnit = rawSize >= 2500 ? "mm" : rawSize >= 250 ? "cm" : "m";
  // El tamaño solo no distingue una planta grande en centímetros de una pequeña
  // en milímetros. Entre las unidades que dan un tamaño normal, gana la que deja
  // muros y textos con medidas creíbles; a igualdad, la del tamaño.
  let unit: PlanUnit = usual.length === 0 || usual.includes(bySize) ? bySize : usual[0];
  for (const other of usual) if (oddities(other) < oddities(unit)) unit = other;
  return { unit, source: "guessed", declaredRejected: rejected };
}

/** Lo que no cuadra con la unidad que dice el archivo, para el aviso. */
function rejectionReason(rejected: UnitRejection): string {
  if (rejected.reason === "doors") return `las puertas medirían ${formatNumber(rejected.doorM, rejected.doorM < 0.1 ? 3 : 2)} m de ancho`;
  return rejected.reason === "size" ? "el plano tendría un tamaño imposible" : "los muros y los textos no tendrían un tamaño normal";
}

/** Reparte los puntos en `groups` grupos compactos de tamaños parecidos, cortando por el lado más largo. */
export function splitByPosition<T extends { position: Point2 }>(items: T[], groups: number): T[][] {
  if (groups <= 1 || items.length <= 1) return [items];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    minX = Math.min(minX, item.position.x);
    maxX = Math.max(maxX, item.position.x);
    minY = Math.min(minY, item.position.y);
    maxY = Math.max(maxY, item.position.y);
  }
  const byX = maxX - minX >= maxY - minY;
  const sorted = [...items].sort((a, b) =>
    byX ? a.position.x - b.position.x || a.position.y - b.position.y : a.position.y - b.position.y || a.position.x - b.position.x,
  );
  const leftGroups = Math.floor(groups / 2);
  const leftCount = Math.round((sorted.length * leftGroups) / groups);
  return [...splitByPosition(sorted.slice(0, leftCount), leftGroups), ...splitByPosition(sorted.slice(leftCount), groups - leftGroups)];
}

/** Código del circuito adicional que corresponde a cada circuito básico (C1 → C6...). */
export const ADDITIONAL_OF: Partial<Record<DwellingCircuitCode, string>> = Object.fromEntries(
  Object.entries(ADDITIONAL_DWELLING_CIRCUITS).map(([additional, base]) => [base, additional]),
);

/** Fila de la tabla de la ITC-BT-25 que corresponde a un código escrito a mano (C6 → C1...). */
export function baseCodeOf(code: string): DwellingCircuitCode | null {
  if (code in DWELLING_CIRCUITS) return code as DwellingCircuitCode;
  if (code in ADDITIONAL_DWELLING_CIRCUITS) return ADDITIONAL_DWELLING_CIRCUITS[code as keyof typeof ADDITIONAL_DWELLING_CIRCUITS];
  return null;
}

// ---------------------------------------------------------------------------
// Pasos del análisis
// ---------------------------------------------------------------------------
//
// El análisis va en tres pasos, para poder repetir los dos últimos en cada
// planta de un archivo que trae varias:
//   1. `preparePlan`: leer el archivo entero, reconocer capas y bloques, pasar
//      a metros y enderezar.
//   2. `readFloor`: sacar la planta, las estancias y los puntos de una zona
//      del dibujo (o del dibujo entero).
//   3. Cablear: repartir los puntos en circuitos y medirlos.

/** Tipo de punto de cada inserción de bloque reconocida como símbolo. */
export interface SymbolInfo {
  kind: PointKind;
  matchedBy: PlanPoint["matchedBy"];
}

/** El archivo ya leído, en metros y enderezado, con lo que se ha reconocido de cada capa y bloque. */
export interface PreparedPlan {
  options: PlanOptions;
  /** Dibujo en metros y enderezado. */
  plan: FlatPlan;
  /** Papel de cada inserción de bloque (mismo orden que `plan.inserts`). */
  insertRole: Array<"symbol" | "opening" | "">;
  symbolKind: Map<number, SymbolInfo>;
  /** Papel de una pieza del dibujo según su capa y el bloque en el que va. */
  pieceRole: (layer: string, owner: number) => LayerRole | "symbol";
  roleOf: (layer: string) => LayerRole;
  hasWalls: boolean;
  unit: PlanUnit;
  unitSource: PlanAnalysis["unitSource"];
  alignment: PlanAnalysis["alignment"];
  /** Ancho y alto de todo el dibujo de muros, en metros. */
  sizeM: { width: number; height: number };
  layers: LayerInfo[];
  unknownBlocks: UnknownBlock[];
  /** Avisos del archivo que van delante (unidad y capas de muros). */
  leadWarnings: CalcWarning[];
  /** Avisos del archivo que van detrás (referencias externas y capas apagadas). */
  tailWarnings: CalcWarning[];
}

/** Rectángulo del dibujo, en metros (coordenadas ya enderezadas). */
export interface FloorRegion {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Una planta leída: geometría, estancias y puntos, todavía sin circuitos. */
export interface FloorReading {
  region: FloorRegion | null;
  walls: Segment[];
  openings: Segment[];
  /** Cierres de hueco: los de las puertas dibujadas y los de los huecos sin dibujar. */
  closures: Closure[];
  /** Solo los cierres de las puertas dibujadas (con su arco). */
  doorClosures: Segment[];
  doorLeaves: Segment[];
  floor: FloorMap;
  /** Rótulos de estancia. */
  labels: RoomLabel[];
  /** Textos sueltos de la zona (para reconocer nombres de vivienda, local...). */
  texts: Array<{ text: string; position: Point2 }>;
  points: PlanPoint[];
  /** Circuito escrito a mano en cada punto ("C5"), en el orden de `points`. */
  explicit: Array<string | null>;
  /** Inserción de bloque de la que sale cada punto (índice en `plan.inserts`, −1 si no sale de un bloque). */
  pointInserts: number[];
  /** Avisos de la planta. */
  warnings: CalcWarning[];
  /** Ancho y alto de los muros de la planta, en metros. */
  sizeM: { width: number; height: number };
  /** `true` si hay muros dibujados. */
  hasWalls: boolean;
}

/** Superficie útil de una planta, o de algunas de sus estancias. No cuentan las terrazas, los balcones ni los patios. */
export function usefulAreaOf({ floor }: Pick<FloorReading, "floor">, roomIds?: number[]): number {
  const outdoors = openAirRooms(floor.rooms);
  return floor.rooms.reduce((sum, room) => (outdoors.has(room.id) || (roomIds && !roomIds.includes(room.id)) ? sum : sum + room.areaM2), 0);
}

/** Opciones completas a partir de las que se cambian. */
export function resolvePlanOptions(partialOptions: Partial<PlanOptions> = {}): PlanOptions {
  return {
    ...DEFAULT_PLAN_OPTIONS,
    ...partialOptions,
    heightsM: { ...DEFAULT_PLAN_OPTIONS.heightsM, ...partialOptions.heightsM },
  };
}

/**
 * Analiza un plano DXF y devuelve estancias, puntos, circuitos y mediciones.
 * Lanza `DxfError` si el archivo no se puede leer.
 */
export function analyzePlan(source: string | DxfDocument, partialOptions: Partial<PlanOptions> = {}, edits?: FloorEdits): PlanAnalysis {
  const prepared = preparePlan(source, partialOptions);
  const reading = applyFloorEdits(readFloor(prepared, null), edits, prepared.options);
  const wiring = wireFloor(reading, prepared.options);
  return finishFloorAnalysis(prepared, reading, wiring.circuits, wiring.warnings);
}

/**
 * Paso 1: lee el archivo, reconoce capas y bloques, deduce la unidad y endereza
 * el dibujo. Lanza `DxfError` si el archivo no se puede leer.
 */
export function preparePlan(source: string | DxfDocument, partialOptions: Partial<PlanOptions> = {}): PreparedPlan {
  const options = resolvePlanOptions(partialOptions);
  const warnings: CalcWarning[] = [];
  const document = typeof source === "string" ? parseDxf(source) : source;
  const raw = flattenDxf(document, { includeHiddenLayers: options.includeHiddenLayers });

  // ----- Qué es cada inserción de bloque -----
  // "symbol": símbolo eléctrico (su dibujo no cuenta como muro).
  // "opening": puerta o ventana. "": nada especial, se usa su dibujo según la capa.
  const insertRole: Array<"symbol" | "opening" | ""> = [];
  const symbolKind = new Map<number, { kind: PointKind; matchedBy: PlanPoint["matchedBy"] }>();
  const unknown = new Map<string, UnknownBlock>();
  raw.inserts.forEach((insert, index) => {
    const parentRole = insert.parent >= 0 ? insertRole[insert.parent] : "";
    // Lo que va dentro de un símbolo es parte de su dibujo.
    if (parentRole === "symbol") {
      insertRole[index] = "symbol";
      return;
    }
    const manual = options.blockKinds[insert.name];
    if (manual && manual !== "none") {
      insertRole[index] = "symbol";
      symbolKind.set(index, { kind: manual, matchedBy: "manual" });
      return;
    }
    const layerRole = options.layerRoles[insert.layer] ?? classifyLayer(insert.layer);
    const match = manual === "none" ? null : classifySymbol(insert.name, insert.layer, insert.attributes);
    // Una capa marcada a mano como eléctrica vale como contexto eléctrico.
    const forced = !match && manual !== "none" && options.layerRoles[insert.layer] === "electrical" ? classifySymbol(insert.name, "ELECTRICIDAD", insert.attributes) : null;
    const found = match ?? forced;
    if (found && layerRole !== "furniture") {
      insertRole[index] = "symbol";
      symbolKind.set(index, found);
      return;
    }
    if (parentRole === "opening" || isOpeningBlock(insert.name)) {
      insertRole[index] = "opening";
      return;
    }
    insertRole[index] = "";
    // Candidatos a asignar a mano: bloques sueltos que no son mobiliario ni rótulos.
    if (parentRole === "" && layerRole !== "furniture" && layerRole !== "ignore" && !insert.name.startsWith("*")) {
      const entry = unknown.get(insert.name);
      if (entry) entry.count++;
      else unknown.set(insert.name, { name: insert.name, layer: insert.layer, count: 1 });
    }
  });
  // Un bloque que contiene otros bloques (el plano entero metido en un bloque,
  // una referencia externa enlazada) no es un símbolo: no se ofrece para asignar.
  const parents = new Set<number>();
  for (const insert of raw.inserts) {
    if (insert.parent >= 0) {
      unknown.delete(raw.inserts[insert.parent].name);
      parents.add(insert.parent);
    }
  }
  // Símbolos de edificio (caja general de protección, contadores, recintos de
  // teleco): no son puntos de la vivienda, pero su dibujo tampoco es muro.
  raw.inserts.forEach((insert, index) => {
    if (insertRole[index] !== "" || parents.has(index)) return;
    if (insert.parent >= 0 && insertRole[insert.parent] !== "") return;
    if (!classifyBuildingSymbol(insert.name, insert.layer, insert.attributes)) return;
    insertRole[index] = "symbol";
    unknown.delete(insert.name);
  });

  // ----- Para qué sirve cada capa -----
  const layerCounts = new Map<string, number>();
  const countLayer = (layer: string) => {
    if (!isDeclaringLayer(layer)) layerCounts.set(layer, (layerCounts.get(layer) ?? 0) + 1);
  };
  raw.segments.forEach((item) => countLayer(item.layer));
  raw.arcs.forEach((item) => countLayer(item.layer));
  raw.circles.forEach((item) => countLayer(item.layer));
  raw.points.forEach((item) => countLayer(item.layer));
  const roleCache = new Map<string, LayerRole>();
  const roleOf = (layer: string): LayerRole => {
    let role = roleCache.get(layer);
    if (!role) {
      role = options.layerRoles[layer] ?? classifyLayer(layer);
      roleCache.set(layer, role);
    }
    return role;
  };
  const hasWallLayer = [...layerCounts.keys()].some((layer) => roleOf(layer) === "wall");
  /** Papel de una pieza: el de su bloque si es puerta o símbolo; si no, el de su capa. */
  const pieceRole = (layer: string, owner: number): LayerRole | "symbol" => {
    if (owner >= 0) {
      if (insertRole[owner] === "symbol") return "symbol";
      if (insertRole[owner] === "opening") return "opening";
    }
    const role = roleOf(layer);
    // Sin ninguna capa de muros reconocible, se toman como muros las capas sin clasificar.
    if (role === "other" && !hasWallLayer) return "wall";
    return role;
  };

  // ----- Unidad -----
  const wallsOf = (flat: FlatPlan) => flat.segments.filter((segment) => pieceRole(segment.layer, segment.owner) === "wall");
  const rawWalls = wallsOf(raw);
  const hasWalls = rawWalls.length > 0;
  const stray = strayLines(rawWalls);
  const isMain = (_: Segment, index: number) => !stray.has(index);
  const rawBox = boxOf(rawWalls);
  const mainBox = boxOf(rawWalls.filter(isMain));
  const rawSize = hasWalls ? Math.max(mainBox.maxX - mainBox.minX, mainBox.maxY - mainBox.minY) : 0;
  const doorArcs = raw.arcs.filter((arc) => {
    const role = pieceRole(arc.layer, arc.owner);
    return (role === "wall" || role === "opening") && arc.sweep >= DOOR_ARC.minSweep && arc.sweep <= DOOR_ARC.maxSweep;
  });
  const wallSpacing = options.unit === "auto" ? typicalWallSpacing(rawWalls.filter(isMain)) : null;
  const textHeight = medianOf(raw.texts.map((text) => text.height).filter((height) => height > 0));
  const detected = detectUnit(document, rawSize, doorArcs.map((arc) => arc.radius), () => clearDoorRadius(doorArcs, raw.segments), wallSpacing, textHeight, options.unit);
  const factor = UNIT_FACTORS[detected.unit];
  let plan: FlatPlan = factor === 1 ? raw : scalePlan(raw, factor);

  // ----- Enderezar el plano -----
  // Las estancias y los recorridos se miden con los muros en horizontal y
  // vertical. Si el plano está dibujado girado, se endereza antes de medir.
  const alignment = { angleDeg: 0, pivot: { x: 0, y: 0 } };
  if (hasWalls) {
    const angle = dominantAngle(wallsOf(plan).filter(isMain));
    if (Math.abs(angle) > MIN_STRAIGHTEN_RAD) {
      alignment.angleDeg = (angle * 180) / Math.PI;
      alignment.pivot = { x: ((rawBox.minX + rawBox.maxX) / 2) * factor, y: ((rawBox.minY + rawBox.maxY) / 2) * factor };
      plan = rotatePlan(plan, -angle, alignment.pivot);
    }
  }
  const sizeM = { width: 0, height: 0 };
  if (hasWalls) {
    const box = boxOf(wallsOf(plan).filter(isMain));
    sizeM.width = box.maxX - box.minX;
    sizeM.height = box.maxY - box.minY;
  }
  if (detected.declaredRejected) {
    warnings.push({
      code: "unit-declared-implausible",
      message: `El archivo dice que está dibujado en ${UNIT_NAMES[detected.declaredRejected.unit]}, pero con esa unidad ${rejectionReason(detected.declaredRejected)}. Se han tomado ${UNIT_NAMES[detected.unit]}: compruébalo.`,
    });
  } else if (detected.doubtful) {
    warnings.push({
      code: "unit-doubtful",
      message: `El archivo dice que está dibujado en ${UNIT_NAMES[detected.unit]}. Con esa unidad el plano mide ${formatNumber(sizeM.width, 1)} × ${formatNumber(sizeM.height, 1)} m: si no es lo que mide de verdad, elige la unidad buena en los ajustes de la medición.`,
    });
  } else if (detected.source === "guessed") {
    warnings.push({
      code: "unit-guessed",
      message: `El archivo no dice en qué unidad está dibujado. Por el tamaño se ha supuesto que son ${UNIT_NAMES[detected.unit]}: comprueba que las medidas de las estancias son correctas.`,
    });
  }
  if (!hasWalls) {
    warnings.push({
      code: "no-walls",
      message: "No se ha encontrado ningún muro en el plano. Los recorridos se miden en línea recta en ángulo, sin tener en cuenta la planta.",
    });
  } else if (!hasWallLayer) {
    warnings.push({
      code: "walls-guessed",
      message: "No se ha reconocido ninguna capa de muros por su nombre. Se han tomado como muros las capas sin clasificar: revisa abajo la lista de capas.",
    });
  }

  if (document.truncated) {
    warnings.push({
      code: "file-truncated",
      message: "El archivo está cortado: se acaba antes de tiempo y falta parte del dibujo, así que la medición no está completa. Vuelve a descargarlo o a exportarlo y súbelo de nuevo.",
    });
  }
  if (raw.brokenPieces > 0) {
    warnings.push({
      code: "broken-pieces",
      message: `El archivo tiene ${countOf(raw.brokenPieces, "pieza con una posición imposible, que no se ha", "piezas con una posición imposible, que no se han")} leído. Comprueba que no falta ningún muro.`,
    });
  }
  // Lo que no se sabe leer y puede ser un muro, en el dibujo y en los bloques que usa
  const inserted = new Set(raw.inserts.map((insert) => insert.name));
  const unread = [...document.unread, ...[...inserted].flatMap((name) => document.blocks.get(name)?.unread ?? [])].filter(({ layer }) => {
    const role = roleOf(layer);
    return (role === "wall" || role === "other") && document.layers.get(layer)?.visible !== false;
  });
  if (unread.length > 0) {
    const multilines = unread.filter((piece) => piece.type === "MLINE").length;
    const objects = unread.length - multilines;
    const parts = [
      ...(multilines > 0 ? [countOf(multilines, "línea múltiple (MLINE)", "líneas múltiples (MLINE)")] : []),
      ...(objects > 0 ? [countOf(objects, "objeto especial del programa de CAD", "objetos especiales del programa de CAD")] : []),
    ];
    warnings.push({
      code: "unread-pieces",
      message: `El plano tiene ${parts.join(" y ")} que no se ${unread.length === 1 ? "puede" : "pueden"} leer. Si son muros o tabiques, faltan en la planta: descomponlos en tu programa de CAD (orden DESCOMP) y sube el archivo otra vez.`,
    });
  }

  const tailWarnings: CalcWarning[] = [];
  if (raw.missingBlocks.length > 0) {
    tailWarnings.push({
      code: "missing-blocks",
      message: `El archivo usa ${countOf(raw.missingBlocks.length, "bloque que no trae definido (una referencia externa)", "bloques que no trae definidos (referencias externas)")}. Lo que hubiera dentro no se ha leído.`,
    });
  }
  if (raw.hiddenLayers.length > 0) {
    tailWarnings.push({
      code: "hidden-layers",
      message: `No se ${raw.hiddenLayers.length === 1 ? "ha" : "han"} leído ${countOf(raw.hiddenLayers.length, "capa apagada o inutilizada", "capas apagadas o inutilizadas")}: ${raw.hiddenLayers.slice(0, 6).join(", ")}${raw.hiddenLayers.length > 6 ? "..." : ""}.`,
    });
  }

  const layers: LayerInfo[] = [...layerCounts.entries()]
    .map(([name, entities]) => {
      const role = roleOf(name);
      return { name, role: role === "other" && !hasWallLayer ? ("wall" as LayerRole) : role, entities };
    })
    .sort((a, b) => b.entities - a.entities);

  return {
    options,
    plan,
    insertRole,
    symbolKind,
    pieceRole,
    roleOf,
    hasWalls,
    unit: detected.unit,
    unitSource: detected.source,
    alignment,
    sizeM,
    layers,
    unknownBlocks: [...unknown.values()].sort((a, b) => b.count - a.count).slice(0, MAX_UNKNOWN_BLOCKS),
    leadWarnings: warnings,
    tailWarnings,
  };
}

/** `true` si el punto cae dentro del rectángulo (o si no hay rectángulo). */
function inRegion(region: FloorRegion | null, point: Point2): boolean {
  return region === null || (point.x >= region.minX && point.x <= region.maxX && point.y >= region.minY && point.y <= region.maxY);
}

/** Para leer una planta de un archivo que trae varias. */
export interface FloorFilter {
  /** Dice si un punto del dibujo es de esta planta (lo que cae entre dos plantas se cuenta en una sola). */
  belongs?: (point: Point2) => boolean;
  /** Textos que no son rótulos de estancia (los títulos de planta), por su índice en `plan.texts`. */
  skipTexts?: ReadonlySet<number>;
}

/**
 * Paso 2: saca la planta, las estancias y los puntos de lo dibujado dentro de
 * `region` (o de todo el dibujo si es `null`).
 */
export function readFloor(prepared: PreparedPlan, region: FloorRegion | null, filter: FloorFilter = {}): FloorReading {
  const { options, plan, insertRole, symbolKind, pieceRole, roleOf } = prepared;
  const warnings: CalcWarning[] = [];
  const { belongs, skipTexts } = filter;
  const inside = (point: Point2) => inRegion(region, point) && (!belongs || belongs(point));
  const middleOf = (segment: Segment): Point2 => ({ x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 });

  // ----- Geometría: muros, carpintería y cierres de hueco -----
  const gap = (a: Point2, b: Point2): number => Math.hypot(a.x - b.x, a.y - b.y);
  const walls: Segment[] = [];
  const openings: Segment[] = [];
  const doorClosures: Segment[] = [];
  // Un plano dibujado en la web dice dónde están sus huecos y qué es cada uno (ver `huecos-declarados.ts`).
  const declares = plan.points.some((point) => point.layer === DRAWN_PLAN_LAYER);
  const declared: Closure[] = [];
  for (const segment of plan.segments) {
    if (!inside(middleOf(segment))) continue;
    const kind = declares && declaredOpeningOf(segment.layer);
    if (kind) {
      // Las dos caras de cada hueco van seguidas en el archivo.
      declared.push({ a: segment.a, b: segment.b, declared: { kind, opening: declared.length >> 1 } });
      continue;
    }
    // Un tramo de kilómetros no es un muro: es un vértice mal puesto.
    if (gap(segment.a, segment.b) > PLAUSIBLE_SIZE_M.max) continue;
    const role = pieceRole(segment.layer, segment.owner);
    if (role === "wall") walls.push({ a: segment.a, b: segment.b });
    else if (role === "opening") openings.push({ a: segment.a, b: segment.b });
  }
  // Puertas: un cuarto de círculo (el barrido) con su hoja, que es una línea del
  // eje de giro a uno de los extremos del arco. La hoja abierta no separa nada
  // y se aparta; el hueco se cierra por el otro extremo del arco.
  const doorLeaves: Segment[] = [];
  /**
   * Busca la hoja de una puerta (la línea del eje de giro `from` al extremo del
   * arco `to`) y la aparta. Con la puerta pegada a una esquina, la hoja abierta
   * queda dibujada encima de la cara de la otra pared: por eso solo se quita la
   * línea que va justo de un punto al otro (y su paralela, si la hoja está
   * dibujada con grosor), nunca los demás tramos que pasen por ahí.
   */
  /** Lo lejos que queda un tramo de ir de `from` a `to` (en cualquiera de los dos sentidos). */
  const leafMismatch = (segment: Segment, from: Point2, to: Point2): number =>
    Math.min(Math.max(gap(segment.a, from), gap(segment.b, to)), Math.max(gap(segment.b, from), gap(segment.a, to)));
  /** Lo bien que encaja el mejor candidato a hoja entre `from` y `to` (infinito si no hay ninguno). */
  const bestLeafMismatch = (list: Segment[], from: Point2, to: Point2): number => {
    let best = Infinity;
    for (const segment of list) best = Math.min(best, leafMismatch(segment, from, to));
    return best <= DOOR_LEAF_STRIP_M ? best : Infinity;
  };
  const takeLeaf = (list: Segment[], from: Point2, to: Point2): boolean => {
    const mismatch = (segment: Segment): number => leafMismatch(segment, from, to);
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      if (mismatch(list[i]) <= DOOR_LEAF_STRIP_M && (best < 0 || mismatch(list[i]) < mismatch(list[best]))) best = i;
    }
    if (best < 0) return false;
    const leaf = list[best];
    const removed = [best];
    // La otra cara de una hoja dibujada con grosor: paralela a la primera, a unos
    // centímetros. Con la puerta pegada a una esquina, la cara de la otra pared
    // puede caer justo ahí y medir lo mismo que la hoja. Se distinguen por las
    // puntas: las de la hoja están sueltas o unidas a la primera cara por una
    // rayita; las de la pared siguen con el resto del muro.
    const same = (p: Point2, q: Point2): boolean => gap(p, q) <= DOOR_LEAF_SAME_M;
    const leafEnds = [leaf.a, leaf.b];
    /** `true` si el tramo es la rayita que une ese punto con una punta de la hoja. */
    const isCap = (segment: Segment, point: Point2): boolean => {
      const other = same(segment.a, point) ? segment.b : segment.a;
      return gap(segment.a, segment.b) <= DOOR_LEAF_STRIP_M + DOOR_LEAF_SAME_M && leafEnds.some((end) => same(end, other));
    };
    for (let i = 0; i < list.length; i++) {
      if (i === best || mismatch(list[i]) > DOOR_LEAF_STRIP_M) continue;
      const apart = Math.min(Math.max(gap(list[i].a, leaf.a), gap(list[i].b, leaf.b)), Math.max(gap(list[i].a, leaf.b), gap(list[i].b, leaf.a)));
      if (apart <= DOOR_LEAF_SAME_M) continue;
      const ties = [list[i].a, list[i].b].map((point) => {
        let capped = false;
        let joined = false;
        for (let k = 0; k < list.length; k++) {
          if (k === i || k === best || !(same(list[k].a, point) || same(list[k].b, point))) continue;
          if (isCap(list[k], point)) capped = true;
          else joined = true;
        }
        return { capped, joined };
      });
      const closed = ties.every((tie) => tie.capped);
      const loose = ties.every((tie) => !tie.joined);
      if (closed || loose) removed.push(i);
    }
    // Y, en ese caso, las dos rayitas que cierran la hoja por las puntas.
    if (removed.length > 1) {
      const corners = removed.flatMap((index) => [list[index].a, list[index].b]);
      const isCorner = (point: Point2): boolean => corners.some((corner) => gap(corner, point) <= DOOR_LEAF_SAME_M);
      for (let i = 0; i < list.length; i++) {
        if (removed.includes(i)) continue;
        if (gap(list[i].a, list[i].b) <= DOOR_LEAF_STRIP_M + DOOR_LEAF_SAME_M && isCorner(list[i].a) && isCorner(list[i].b)) removed.push(i);
      }
    }
    for (const index of removed.sort((a, b) => b - a)) doorLeaves.push(...list.splice(index, 1));
    return true;
  };
  const doorArcs: Array<{ arc: (typeof plan.arcs)[number]; role: "wall" | "opening" }> = [];
  for (const arc of plan.arcs) {
    if (!inside(arc.center)) continue;
    const role = pieceRole(arc.layer, arc.owner);
    if (role !== "wall" && role !== "opening") continue;
    if (!isDoorArc(arc)) {
      if (role === "wall") walls.push(...pathSegments(tessellateArc(arc)));
      continue;
    }
    doorArcs.push({ arc, role });
  }
  // Primero las puertas que no admiten duda (solo hay una línea que pueda ser su
  // hoja). Con dos puertas en la misma esquina, la hoja abierta de una cae
  // justo donde cierra la otra: si se empieza por la dudosa, se la puede quitar.
  const clear = doorArcs.map(({ arc, role }) => {
    const list = role === "wall" ? walls : openings;
    return Number.isFinite(bestLeafMismatch(list, arc.center, arc.start)) !== Number.isFinite(bestLeafMismatch(list, arc.center, arc.end));
  });
  const inOrder = [...doorArcs.filter((_, index) => clear[index]), ...doorArcs.filter((_, index) => !clear[index])];
  for (const { arc, role } of inOrder) {
    const list = role === "wall" ? walls : openings;
    // La hoja puede ir del centro a cualquiera de las dos puntas del arco. Se
    // prueba primero la que mejor encaja: con dos puertas en la misma esquina, la
    // hoja abierta de una queda a pocos centímetros de donde cierra la otra.
    const startFirst = bestLeafMismatch(list, arc.center, arc.start) <= bestLeafMismatch(list, arc.center, arc.end);
    const [first, second] = startFirst ? [arc.start, arc.end] : [arc.end, arc.start];
    if (takeLeaf(list, arc.center, first)) {
      doorClosures.push({ a: arc.center, b: second });
    } else if (takeLeaf(list, arc.center, second)) {
      doorClosures.push({ a: arc.center, b: first });
    } else if (role === "wall") {
      // Sin hoja, en una capa de muros es una esquina redondeada.
      walls.push(...pathSegments(tessellateArc(arc)));
    } else {
      // En una capa de puertas es una puerta aunque no se vea la hoja: se cierra por los dos lados.
      doorClosures.push({ a: arc.center, b: arc.start }, { a: arc.center, b: arc.end });
    }
  }
  for (const circle of plan.circles) {
    if (!inside(circle.center)) continue;
    if (pieceRole(circle.layer, circle.owner) === "wall") walls.push(...pathSegments(tessellateCircle(circle)));
  }
  const wallOpenings: WallOpening[] =
    declares
      ? declared.map((line) => ({ lines: [line], weak: false, facing: true, widthM: gap(line.a, line.b), fromWallEnd: true, rank: 0 }))
      : findWallOpenings(walls);

  // ----- Planta y estancias -----
  const labels: RoomLabel[] = [];
  const texts: FloorReading["texts"] = [];
  plan.texts.forEach((text, index) => {
    if (text.owner >= 0 && insertRole[text.owner] === "symbol") return;
    if (!inside(text.position) || skipTexts?.has(index)) return;
    texts.push({ text: text.text, position: text.position });
    const type = classifyRoomLabel(text.text);
    if (type) labels.push({ text: text.text, type, position: text.position });
  });
  // Símbolos eléctricos: una zona con alguno dentro es una estancia aunque no tenga rótulo.
  const anchors: Point2[] = [];
  for (const index of symbolKind.keys()) {
    if (inside(plan.inserts[index].position)) anchors.push(plan.inserts[index].position);
  }
  // Huecos dudosos: un pilar adosado a la pared se parece mucho al arranque de
  // un tabique junto a una puerta. Solo se dan por buenos si separan dos
  // estancias que tienen cada una su rótulo, o una estancia con rótulo del exterior.
  const buildFloor = (accepted: WallOpening[]): FloorMap =>
    buildFloorMap([...walls, ...openings, ...doorClosures, ...accepted.flatMap((opening) => opening.lines)], labels, { ...DEFAULT_FLOOR_OPTIONS, labelledOnly: declares }, anchors);
  const acceptedOpenings = wallOpenings.filter((opening) => !opening.weak);
  let floor = buildFloor(acceptedOpenings);
  /** Un punto a cada lado del hueco, a 12 cm de sus líneas de cierre. */
  const probesOf = (opening: WallOpening): [Point2, Point2] => {
    const ends = opening.lines.flatMap((line) => [line.a, line.b]);
    const center = { x: ends.reduce((sum, point) => sum + point.x, 0) / ends.length, y: ends.reduce((sum, point) => sum + point.y, 0) / ends.length };
    const first = opening.lines[0];
    const size = Math.hypot(first.b.x - first.a.x, first.b.y - first.a.y) || 1;
    const normal = { x: -(first.b.y - first.a.y) / size, y: (first.b.x - first.a.x) / size };
    const half = Math.max(...ends.map((point) => Math.abs((point.x - center.x) * normal.x + (point.y - center.y) * normal.y)));
    const reach = half + WEAK_OPENING_PROBE_M;
    return [
      { x: center.x + normal.x * reach, y: center.y + normal.y * reach },
      { x: center.x - normal.x * reach, y: center.y - normal.y * reach },
    ];
  };
  // De más a menos claros (ver `WallOpening.rank`); a igualdad, primero los que van
  // de un extremo de muro a otro y, después, los más estrechos.
  // Cada vez que se acepta uno se vuelven a mirar los demás desde el principio.
  const pending = wallOpenings
    .filter((opening) => opening.weak)
    .sort((a, b) => a.rank - b.rank || Number(b.facing) - Number(a.facing) || a.widthM - b.widthM)
    .map((opening) => ({ opening, probes: probesOf(opening) }));
  // Solo los muros y los huecos ya aceptados, sin hojas de puerta ni líneas de
  // ventana: para saber si un hueco dudoso comunica de verdad sus dos lados.
  const firm = pending.length > 0 ? rasterizeSegments(floor, [...walls, ...acceptedOpenings.flatMap((opening) => opening.lines)]) : undefined;
  const evidence = (opening: WallOpening, probes: [Point2, Point2]): boolean =>
    evaluateClosure(floor, opening.lines, probes[0], probes[1], labels, undefined, firm).valid;
  let acceptedWeak = 0;
  for (;;) {
    let next = pending.findIndex(({ opening, probes }) => evidence(opening, probes));
    // Antes de aceptar uno, se mira si los que van por delante (más claros, pero
    // que no bastan por sí solos) se explican entre ellos: una estancia puede
    // necesitar varios a la vez (dos ventanas anchas sin dibujar), y entonces
    // cualquier corte que pase entre ellas y el rótulo parecería bueno. Se ponen
    // todos y se van quitando, del menos claro al más claro, los que no hacen
    // falta con los demás puestos. Si queda alguno, se acepta el más claro.
    // Si ninguno bastaba por sí solo, se hace lo mismo con todos.
    const ahead = next < 0 ? pending.length : next;
    if (ahead > 1) {
      const before = floor.blocked.slice();
      const alive = pending.slice(0, ahead).map(() => true);
      for (let index = ahead - 1; index >= 0; index--) {
        for (let position = 0; position < ahead; position++) {
          if (alive[position] && position !== index) paintClosure(floor, pending[position].opening.lines);
        }
        alive[index] = evidence(pending[index].opening, pending[index].probes);
        floor.blocked.set(before);
      }
      const together = alive.indexOf(true);
      if (together >= 0) next = together;
    }
    if (next < 0) break;
    const [chosen] = pending.splice(next, 1);
    paintClosure(floor, chosen.opening.lines);
    if (firm) paintClosure(floor, chosen.opening.lines, undefined, firm);
    acceptedOpenings.push(chosen.opening);
    acceptedWeak++;
  }
  if (acceptedWeak > 0) floor = buildFloor(acceptedOpenings);
  // Boca de patio: un hueco sin dibujar más ancho que una puerta, que da a la
  // calle, y detrás una zona sin rótulo y sin ningún punto eléctrico bien
  // dentro. Es un patio o un porche abierto y no una estancia: se deja abierto.
  // Solo si el plano trae rótulos (si no, que falte uno no quiere decir nada).
  if (labels.length > 0 && !declares) {
    for (;;) {
      const anchored = roomsWithDeepAnchor(floor, anchors);
      const mouth = acceptedOpenings.findIndex((opening) => {
        if (opening.widthM <= DEFAULT_OPENING_OPTIONS.maxSideWidthM + 0.001) return false;
        const sides = probesOf(opening).map((probe) => ({ room: roomAt(floor, probe, 0.1), outside: !nearInside(floor, probe, 0.1) }));
        const behind = sides.find((side) => side.room > 0);
        if (!behind || !sides.some((side) => side.outside)) return false;
        return floor.rooms[behind.room - 1].labels.length === 0 && !anchored.has(behind.room);
      });
      if (mouth < 0) break;
      acceptedOpenings.splice(mouth, 1);
      floor = buildFloor(acceptedOpenings);
    }
  }
  // Los huecos declarados ya traen las dos caras de cada puerta: los arcos solo dicen dónde va la hoja.
  const closures: Closure[] = declares ? declared : [...doorClosures, ...acceptedOpenings.flatMap((opening) => opening.lines)];
  if (floor.coarse) {
    warnings.push({
      code: "plan-very-large",
      message: "El plano es muy grande y se ha analizado con menos detalle. Si contiene varias plantas, sube cada una en un archivo aparte para afinar la medición.",
    });
  }
  // Con la planta entera vale lo que se vio al preparar el archivo; con una zona,
  // si dentro de ella hay muros.
  const hasWalls = region === null ? prepared.hasWalls : walls.length > 0;
  if (hasWalls && floor.rooms.length === 0) {
    warnings.push({
      code: "no-rooms",
      message: "No se ha podido cerrar ninguna estancia: los muros no forman recintos cerrados. Revisa que la capa de muros sea la correcta.",
    });
  }

  // ----- Puntos de la instalación -----
  const points: PlanPoint[] = [];
  const bodyCenters: Point2[] = [];
  const explicit: Array<string | null> = [];
  const pointInserts: number[] = [];
  const seen = new Map<string, Point2[]>();
  let duplicates = 0;
  let outsideSymbols = 0;
  const hasFloor = floor.rooms.length > 0;
  const addPoint = (
    kind: PointKind,
    position: Point2,
    body: Point2,
    block: string | null,
    layer: string,
    matchedBy: PlanPoint["matchedBy"],
    circuit: string | null,
    insertIndex = -1,
  ) => {
    // Lo que queda lejos de la planta es la leyenda del plano o un dibujo aparte.
    if (hasFloor && !nearInside(floor, position, OUTSIDE_SYMBOL_M)) {
      outsideSymbols++;
      return;
    }
    const key = `${kind}|${block ?? ""}`;
    const previous = seen.get(key) ?? [];
    if (previous.some((other) => Math.hypot(other.x - position.x, other.y - position.y) <= DUPLICATE_DISTANCE_M)) {
      duplicates++;
      return;
    }
    previous.push(position);
    seen.set(key, previous);
    const heightM = kind === "light" ? options.ceilingHeightM : kind in options.heightsM ? options.heightsM[kind as WiredKind] : 0;
    points.push({
      id: points.length + 1,
      kind,
      position,
      block,
      layer,
      matchedBy,
      roomId: 0,
      roomName: "",
      wet: false,
      heightM,
      circuitId: null,
      lengthM: null,
      editKey: pointEditKey(kind, position),
    });
    bodyCenters.push(body);
    explicit.push(circuit);
    pointInserts.push(insertIndex);
  };

  plan.inserts.forEach((insert, index) => {
    const symbol = symbolKind.get(index);
    if (!symbol || !inside(insert.position)) return;
    // Centro del dibujo del símbolo: dice hacia qué lado de la pared está.
    let bodyMinX = Infinity;
    let bodyMinY = Infinity;
    let bodyMaxX = -Infinity;
    let bodyMaxY = -Infinity;
    const grow = (point: Point2) => {
      bodyMinX = Math.min(bodyMinX, point.x);
      bodyMaxX = Math.max(bodyMaxX, point.x);
      bodyMinY = Math.min(bodyMinY, point.y);
      bodyMaxY = Math.max(bodyMaxY, point.y);
    };
    for (let i = insert.ranges.segments[0]; i < insert.ranges.segments[1]; i++) {
      grow(plan.segments[i].a);
      grow(plan.segments[i].b);
    }
    for (let i = insert.ranges.arcs[0]; i < insert.ranges.arcs[1]; i++) {
      grow(plan.arcs[i].start);
      grow(plan.arcs[i].end);
    }
    for (let i = insert.ranges.circles[0]; i < insert.ranges.circles[1]; i++) {
      const circle = plan.circles[i];
      grow({ x: circle.center.x - circle.radius, y: circle.center.y - circle.radius });
      grow({ x: circle.center.x + circle.radius, y: circle.center.y + circle.radius });
    }
    const hasBody = Number.isFinite(bodyMinX);
    const body = hasBody ? { x: (bodyMinX + bodyMaxX) / 2, y: (bodyMinY + bodyMaxY) / 2 } : insert.position;
    // Si el punto de inserción está lejos del dibujo (bloque mal hecho), vale el centro del dibujo.
    const farFromBody =
      hasBody &&
      (insert.position.x < bodyMinX - 0.5 || insert.position.x > bodyMaxX + 0.5 || insert.position.y < bodyMinY - 0.5 || insert.position.y > bodyMaxY + 0.5);
    addPoint(
      symbol.kind,
      farFromBody ? body : insert.position,
      body,
      insert.name,
      insert.layer,
      symbol.matchedBy,
      explicitCircuit(insert.name, insert.layer, insert.attributes),
      index,
    );
  });

  // Símbolos sin bloque: círculos y puntos sueltos en una capa que nombra un tipo ("ENCHUFES").
  let shapeSymbols = 0;
  const shapeKind = (layer: string): PointKind | null => (roleOf(layer) === "electrical" ? layerPointKind(layer) : null);
  for (const circle of plan.circles) {
    if (circle.owner >= 0 || circle.radius > MAX_SHAPE_SYMBOL_RADIUS_M || !inside(circle.center)) continue;
    const kind = shapeKind(circle.layer);
    if (!kind || kind === "telecom") continue;
    addPoint(kind, circle.center, circle.center, null, circle.layer, "shape", explicitCircuit("", circle.layer));
    shapeSymbols++;
  }
  for (const point of plan.points) {
    if (point.owner >= 0 || !inside(point.position)) continue;
    const kind = shapeKind(point.layer);
    if (!kind || kind === "telecom") continue;
    addPoint(kind, point.position, point.position, null, point.layer, "shape", explicitCircuit("", point.layer));
    shapeSymbols++;
  }
  if (shapeSymbols > 0) {
    warnings.push({
      code: "shape-symbols",
      message: `${countOf(shapeSymbols, "símbolo no es un bloque", "símbolos no son bloques")}: se han contado los círculos y puntos sueltos de las capas eléctricas. Comprueba el recuento.`,
    });
  }
  // Si no hay bloque de cuadro, vale un rótulo "CGMP" o "CUADRO".
  if (!points.some((point) => point.kind === "panel")) {
    for (const [index, text] of plan.texts.entries()) {
      if (text.owner >= 0 && insertRole[text.owner] === "symbol") continue;
      if (text.text.length > 40 || !inside(text.position) || skipTexts?.has(index)) continue;
      const match = classifySymbol(text.text, "ELECTRICIDAD");
      if (match?.kind === "panel") addPoint("panel", text.position, text.position, null, text.layer, "text", null);
    }
  }
  if (outsideSymbols > 0) {
    warnings.push({
      code: "symbols-outside",
      message: `${countOf(outsideSymbols, "símbolo está", "símbolos están")} fuera de la planta (por ejemplo, en la leyenda del plano) y no se ${outsideSymbols === 1 ? "ha" : "han"} contado.`,
    });
  }
  if (duplicates > 0) {
    warnings.push({
      code: "duplicate-symbols",
      message: `Había ${countOf(duplicates, "símbolo repetido", "símbolos repetidos")} encima de otro igual. Se ${duplicates === 1 ? "ha" : "han"} contado una sola vez.`,
    });
  }

  // Estancia de cada punto.
  points.forEach((point, index) => {
    const id = roomAt(floor, bodyCenters[index], 0.5) || roomAt(floor, point.position, 0.5);
    point.roomId = id;
    if (id === 0) return;
    const room = floor.rooms[id - 1];
    point.roomName = room.name;
    // En una estancia con varios rótulos (cocina abierta al salón) manda el más cercano.
    let type = room.type;
    if (room.labels.length > 1) {
      let nearest = Infinity;
      for (const label of room.labels) {
        const distance = Math.hypot(label.position.x - point.position.x, label.position.y - point.position.y);
        if (distance < nearest) {
          nearest = distance;
          type = label.type;
        }
      }
    }
    point.wet = isWetRoom(type);
  });

  // Tamaño de lo dibujado en esta planta.
  let sizeM = prepared.sizeM;
  if (region !== null) {
    const box = boxOf(walls);
    sizeM = Number.isFinite(box.minX) ? { width: box.maxX - box.minX, height: box.maxY - box.minY } : { width: 0, height: 0 };
  }

  return {
    region,
    walls,
    openings,
    closures,
    doorClosures,
    doorLeaves,
    floor,
    labels,
    texts,
    points,
    explicit,
    pointInserts,
    warnings,
    sizeM,
    hasWalls,
  };
}

/**
 * Paso 3 (plano de una sola planta): reparte los puntos en circuitos y los mide.
 */
export function wireFloor(reading: FloorReading, options: PlanOptions): { circuits: PlanCircuit[]; warnings: CalcWarning[] } {
  const { points, explicit, floor, hasWalls } = reading;
  const warnings: CalcWarning[] = [];
  const hasFloor = floor.rooms.length > 0;

  // ----- Circuitos -----
  const panels = points.filter((point) => point.kind === "panel");
  const wired = points.filter((point) => point.kind in CIRCUIT_BY_KIND);
  const circuits: PlanCircuit[] = [];

  if (panels.length === 0 && wired.length > 0) {
    warnings.push({
      code: "no-panel",
      message: "No se ha encontrado el cuadro general en el plano, así que no se pueden medir los recorridos. Indica abajo qué bloque es el cuadro.",
    });
  }
  if (panels.length > 1) {
    warnings.push({
      code: "several-panels",
      message: `Hay ${panels.length} cuadros en el plano. Cada punto se ha asignado al cuadro de su planta que le queda más cerca por el recorrido.`,
    });
  }

  if (panels.length > 0 && wired.length > 0) {
    const graph = buildRouteGraph(
      floor,
      [...panels, ...wired].map((point) => point.position),
    );

    // Un DXF puede traer varias plantas, una al lado de otra. Cada punto solo
    // puede ir a un cuadro de su misma planta.
    const zones = hasFloor ? labelFloorZones(floor) : null;
    const zoneOf = (point: PlanPoint): number => (zones ? zoneNear(floor, zones, point.position, OUTSIDE_SYMBOL_M) : 0);
    const panelZones = panels.map(zoneOf);
    const panelOf = new Map<number, PlanPoint>();
    let withoutPanel = 0;
    for (const point of wired) {
      const zone = zoneOf(point);
      const candidates = panels.filter((_, index) => panelZones[index] === zone);
      if (candidates.length === 0) {
        withoutPanel++;
      } else if (candidates.length === 1) {
        panelOf.set(point.id, candidates[0]);
      } else {
        // Con varios cuadros en la planta, al que queda más cerca siguiendo el recorrido.
        let best = Infinity;
        for (const panel of candidates) {
          const cost = routeTreeCost(graph, panel.position, point.position);
          if (cost < best) {
            best = cost;
            panelOf.set(point.id, panel);
          }
        }
      }
    }
    if (withoutPanel > 0) {
      warnings.push({
        code: "points-without-panel",
        message: `${countOf(withoutPanel, "punto está", "puntos están")} en otra planta o en otro dibujo del archivo donde no hay cuadro, y no se ${withoutPanel === 1 ? "ha" : "han"} medido. Sube cada planta por separado o dibuja su cuadro.`,
      });
    }

    // Agrupar por cuadro y circuito.
    const groups = new Map<string, { panel: PlanPoint; code: string; base: DwellingCircuitCode; points: PlanPoint[] }>();
    wired.forEach((point) => {
      const panel = panelOf.get(point.id);
      if (!panel) return;
      const written = explicit[point.id - 1];
      const writtenBase = written ? baseCodeOf(written) : null;
      let code: string;
      let base: DwellingCircuitCode;
      if (written && writtenBase) {
        code = written;
        base = writtenBase;
      } else {
        // Una base de 16 A en un baño o en una cocina va al C5.
        const kind = point.kind === "socket" && point.wet ? "wetSocket" : point.kind;
        base = CIRCUIT_BY_KIND[kind]!;
        code = base;
      }
      const key = `${panel.id}|${code}`;
      const group = groups.get(key);
      if (group) group.points.push(point);
      else groups.set(key, { panel, code, base, points: [point] });
    });

    const order = (code: string) => Number.parseInt(code.slice(1), 10);
    const sortedGroups = [...groups.values()].sort((a, b) => a.panel.id - b.panel.id || order(a.code) - order(b.code));
    const usedIds = new Set<string>();

    for (const group of sortedGroups) {
      const spec = DWELLING_CIRCUITS[group.base];
      // Los interruptores llevan cable pero no cuentan como punto de utilización.
      const counted = group.points.filter((point) => point.kind !== "switch");
      const uncounted = group.points.filter((point) => point.kind === "switch");
      const parts = spec.maxPoints !== null && counted.length > spec.maxPoints ? Math.ceil(counted.length / spec.maxPoints) : 1;
      const subsets = splitByPosition(counted, parts).map((subset) => [...subset]);
      // Cada interruptor va con el grupo del punto de luz que tiene más cerca.
      for (const point of uncounted) {
        let target = 0;
        let nearest = Infinity;
        subsets.forEach((subset, index) => {
          for (const other of subset) {
            const distance = Math.hypot(other.position.x - point.position.x, other.position.y - point.position.y);
            if (distance < nearest) {
              nearest = distance;
              target = index;
            }
          }
        });
        subsets[target].push(point);
      }

      subsets.forEach((subset, index) => {
        if (subset.length === 0) return;
        // El primero conserva el código; los adicionales pasan a C6, C7 o C12 si existen.
        let code = group.code;
        if (index > 0 && group.code === group.base) code = ADDITIONAL_OF[group.base] ?? group.base;
        let label = code;
        for (let copy = 2; usedIds.has(`${group.panel.id}|${label}`); copy++) label = `${code} (${copy})`;
        usedIds.add(`${group.panel.id}|${label}`);
        const id = panels.length > 1 ? `Cuadro ${panels.indexOf(group.panel) + 1} · ${label}` : label;
        circuits.push(measureCircuit(id, code, group.base, group.panel, subset, graph, options));
      });
    }
  }

  // Con los rótulos en otro idioma o abreviados, los enchufes del baño y de la cocina acabarían en el C2 sin que nadie lo note.
  if (floor.rooms.length > 0 && !floor.rooms.some((room) => isWetRoom(room.type)) && points.some((point) => point.kind === "socket") && !circuits.some((circuit) => circuit.baseCode === "C5")) {
    warnings.push({
      code: "no-wet-rooms",
      message: "No se ha reconocido ninguna cocina ni ningún baño por su rótulo: todos los enchufes van al circuito de uso general (C2). Si hay alguno en el plano, elige su tipo en «Corregir estancias» y sus enchufes pasarán al C5.",
    });
  }

  // Puntos que no se cablean aquí.
  const telecom = points.filter((point) => point.kind === "telecom").length;
  if (telecom > 0) {
    warnings.push({
      code: "telecom-not-wired",
      message: `Hay ${countOf(telecom, "toma", "tomas")} de telecomunicaciones (TV, teléfono o datos). Se ${telecom === 1 ? "cuenta" : "cuentan"}, pero su cableado no se mide aquí.`,
    });
  }
  const ev = points.filter((point) => point.kind === "ev").length;
  if (ev > 0) {
    warnings.push({
      code: "ev-not-calculated",
      message: "Hay un punto de recarga de vehículo eléctrico. Su circuito (C13) se rige por la ITC-BT-52 y no se calcula aquí.",
    });
  }
  const outside = circuits.reduce((sum, circuit) => sum + circuit.outsideM, 0);
  if (outside > 0.5 && hasWalls) {
    warnings.push({
      code: "route-outside-floor",
      message: `${formatNumber(outside, 1)} m de recorrido caen fuera de la planta detectada (puntos dibujados fuera de los muros, o muros sin cerrar). Revisa esos circuitos.`,
    });
  }
  warnings.push(...missingCircuitWarnings(dwellingSummary(usefulAreaOf(reading), circuits, false), circuits));
  return { circuits, warnings };
}

/** Totales de material de unos circuitos. */
export function totalsOf(circuits: PlanCircuit[]): PlanTotals {
  const cableBySection = new Map<number, number>();
  const conduitByDiameter = new Map<number, number>();
  for (const circuit of circuits) {
    cableBySection.set(circuit.sectionMm2, (cableBySection.get(circuit.sectionMm2) ?? 0) + circuit.cableOrderM);
    conduitByDiameter.set(circuit.conduitMm, (conduitByDiameter.get(circuit.conduitMm) ?? 0) + circuit.conduitOrderM);
  }
  return {
    cableBySection: [...cableBySection.entries()].sort((a, b) => a[0] - b[0]).map(([sectionMm2, meters]) => ({ sectionMm2, meters })),
    conduitByDiameter: [...conduitByDiameter.entries()].sort((a, b) => a[0] - b[0]).map(([diameterMm, meters]) => ({ diameterMm, meters })),
    cableM: circuits.reduce((sum, circuit) => sum + circuit.cableOrderM, 0),
    conduitM: circuits.reduce((sum, circuit) => sum + circuit.conduitOrderM, 0),
  };
}

/** Lo que pide la ITC-BT-25 para una vivienda medida en el plano. */
export type DwellingSummary = Pick<DwellingCircuitsResult, "circuits" | "grade" | "gradeName" | "minPowerW" | "mainBreakerA" | "rcdCount" | "rcdSensitivityMa">;

/**
 * Circuitos mínimos, grado de electrificación y diferenciales de una vivienda
 * según la ITC-BT-25, a partir de su superficie y de sus circuitos medidos.
 * `null` si no hay datos suficientes.
 */
export function dwellingSummary(usefulAreaM2: number, circuits: PlanCircuit[], evCharging: boolean): DwellingSummary | null {
  const inCircuit = (base: DwellingCircuitCode) =>
    circuits.filter((circuit) => circuit.baseCode === base).reduce((sum, circuit) => sum + circuit.countedPoints, 0);
  if (usefulAreaM2 <= 0 || circuits.length === 0) return null;
  const minimum = calculateDwellingCircuits({
    surfaceM2: usefulAreaM2,
    lightPoints: inCircuit("C1"),
    generalSockets: inCircuit("C2"),
    wetSockets: inCircuit("C5"),
    electricHeating: inCircuit("C8") > 0,
    airConditioning: inCircuit("C9") > 0,
    dryer: inCircuit("C10") > 0,
    automation: inCircuit("C11") > 0,
    evCharging,
  });
  // La calculadora no pregunta por las tomas de C3, C4 y C10: si no caben en un
  // circuito hacen falta más. Con más de un C3 o C4 la electrificación es elevada
  // (apdo. 2.3.2). La excepción de la nota 8 de la tabla 1 (un circuito de 16 A
  // para cada aparato del C4) no se da aquí: el C4 se mide con uno de 20 A.
  const rows = minimum.circuits.map((row) =>
    row.code === "C3" || row.code === "C4" || row.code === "C10" ? { ...row, count: Math.max(1, Math.ceil(inCircuit(row.code) / (row.maxPoints ?? Infinity))) } : row,
  );
  const high = minimum.grade === "high" || rows.some((row) => (row.code === "C3" || row.code === "C4") && row.count > 1);
  const minPowerW = high ? ELECTRIFICATION_MIN_POWER_W.high : minimum.minPowerW;
  // Un diferencial por cada cinco circuitos instalados: también los que el plano reparte en más de los necesarios
  const installed = Math.max(circuits.length, rows.reduce((sum, row) => sum + row.count, 0));
  return {
    circuits: rows,
    grade: high ? "high" : "basic",
    gradeName: GRADE_NAMES[high ? "high" : "basic"],
    minPowerW,
    mainBreakerA: minPowerW / NOMINAL_VOLTAGE.singlePhase,
    rcdCount: Math.ceil(installed / DWELLING_RCD.circuitsPerRcd),
    rcdSensitivityMa: minimum.rcdSensitivityMa,
  };
}

/** Aviso con los circuitos que pide la ITC-BT-25 y no están en el plano (lista vacía si no falta ninguno). */
export function missingCircuitWarnings(dwelling: DwellingSummary | null, circuits: PlanCircuit[]): CalcWarning[] {
  const left = new Map<string, number>();
  for (const circuit of circuits) left.set(circuit.baseCode, (left.get(circuit.baseCode) ?? 0) + 1);
  const missing: string[] = [];
  for (const row of dwelling?.circuits ?? []) {
    const base = baseCodeOf(row.code)!;
    const drawn = left.get(base) ?? 0;
    left.set(base, drawn - row.count);
    if (drawn >= row.count) continue;
    const name = row.name.replace(/ \(tipo C\d+\)$/, "").toLowerCase();
    const bySurface = row.code === "C7" ? `, por pasar de ${formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m²` : "";
    missing.push(`${row.code} (${name}${bySurface})`);
  }
  if (missing.length === 0) return [];
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} y ${missing[missing.length - 1]}`;
  return [
    {
      code: "circuits-missing",
      message: `En el plano no ${missing.length === 1 ? "está un circuito que pide" : "están todos los circuitos que pide"} la ITC-BT-25 para esta vivienda: ${missing.length === 1 ? "falta" : "faltan"} ${list}. No ${missing.length === 1 ? "se ha medido ni cuenta" : "se han medido ni cuentan"} en el material: dibuja sus puntos o añádelo${missing.length === 1 ? "" : "s"} aparte.`,
    },
  ];
}

/** Junta lo leído y lo medido de una planta en el resultado completo. */
export function finishFloorAnalysis(prepared: PreparedPlan, reading: FloorReading, circuits: PlanCircuit[], wiringWarnings: CalcWarning[]): PlanAnalysis {
  const { points, floor } = reading;
  const counts: Partial<Record<PointKind, number>> = {};
  for (const point of points) counts[point.kind] = (counts[point.kind] ?? 0) + 1;
  const usefulAreaM2 = usefulAreaOf(reading);
  const ev = points.some((point) => point.kind === "ev");
  return {
    unit: prepared.unit,
    unitSource: prepared.unitSource,
    sizeM: reading.sizeM,
    alignment: prepared.alignment,
    usefulAreaM2,
    rooms: floor.rooms,
    points,
    circuits,
    totals: totalsOf(circuits),
    dwelling: dwellingSummary(usefulAreaM2, circuits, ev),
    counts,
    layers: prepared.layers,
    unknownBlocks: prepared.unknownBlocks,
    warnings: [...prepared.leadWarnings, ...reading.warnings, ...wiringWarnings, ...prepared.tailWarnings],
    geometry: { walls: reading.walls, openings: reading.openings, closures: reading.closures, doorLeaves: reading.doorLeaves },
    floor,
    options: prepared.options,
    normativeVersion: NORMATIVE_VERSION,
  };
}

/** Coste del recorrido desde `root` hasta un punto (para elegir cuadro). */
export function routeTreeCost(graph: RouteGraph, root: Point2, target: Point2): number {
  const tree = routeTree(graph, root, [target]);
  // Lo que cae fuera de la planta pesa mucho más.
  return tree.pathM[0] + tree.outsideM * 1000;
}

/** Diámetro del tubo de un circuito, en mm: el de su tabla o, si la sección ha subido, el que pide la ITC-BT-21 (empotrado, tabla 5). */
export function conduitFor(tableMm: number, sectionMm2: number): number {
  return Math.max(tableMm, minimumConduitDiameter("embedded", sectionMm2, SINGLE_PHASE_CONDUCTORS) ?? 0);
}

/** Traza un circuito, lo mide y comprueba su sección. */
function measureCircuit(
  id: string,
  code: string,
  base: DwellingCircuitCode,
  panel: PlanPoint,
  members: PlanPoint[],
  graph: RouteGraph,
  options: PlanOptions,
): PlanCircuit {
  const spec = DWELLING_CIRCUITS[base];
  const warnings: CalcWarning[] = [];
  const level = options.routeLevel === "ceiling" ? options.ceilingHeightM : 0;
  const tree = routeTree(
    graph,
    panel.position,
    members.map((point) => point.position),
  );

  const panelRise = Math.abs(level - panel.heightM);
  let verticalM = panelRise;
  let farthestM = 0;
  let farthestPointId: number | null = null;
  members.forEach((point, index) => {
    const drop = Math.abs(level - point.heightM);
    verticalM += drop;
    const length = panelRise + tree.pathM[index] + drop;
    point.circuitId = id;
    point.lengthM = length;
    if (length > farthestM) {
      farthestM = length;
      farthestPointId = point.id;
    }
  });

  const conduitM = tree.lengthM + verticalM;
  const margin = 1 + options.marginPercent / 100;
  const counted = members.filter((point) => point.kind !== "switch").length;

  // Sección: la de la tabla y, si no cumple por caída de tensión, la siguiente que cumpla.
  // Se calcula con la intensidad del magnetotérmico (el caso más desfavorable).
  const dropFor = (sectionMm2: number) =>
    calculateVoltageDrop({
      lineType: "singlePhase",
      load: { kind: "current", currentA: spec.breakerA, powerFactor: 1 },
      lengthM: Math.max(farthestM, 0.01),
      sectionMm2,
      material: "copper",
      insulation: options.insulation,
      stretch: "dwelling",
    });
  let sectionMm2 = spec.sectionMm2;
  let drop = dropFor(sectionMm2);
  let sectionRaised = false;
  if (!drop.compliant && drop.minimumSection) {
    sectionMm2 = drop.minimumSection.sectionMm2;
    drop = dropFor(sectionMm2);
    sectionRaised = true;
    warnings.push({
      code: "section-raised",
      message: `Con ${formatCompact(spec.sectionMm2)} mm² la caída de tensión supera el ${formatCompact(drop.limit?.value ?? 3)} % a ${formatNumber(farthestM, 1)} m. Se sube a ${formatCompact(sectionMm2)} mm², con tubo de ${conduitFor(spec.conduitMm, sectionMm2)} mm (ITC-BT-21).`,
    });
  } else if (!drop.compliant) {
    warnings.push({
      code: "voltage-drop-exceeded",
      message: "Ninguna sección normalizada cumple la caída de tensión con esta longitud. Divide el circuito o acerca el cuadro.",
    });
  }
  if (spec.maxPoints !== null && counted > spec.maxPoints) {
    warnings.push({
      code: "too-many-points",
      message: `El circuito tiene ${counted} puntos y el máximo es ${spec.maxPoints} (ITC-BT-25).`,
    });
  }
  if (base === "C1" && counted === 0) {
    warnings.push({ code: "no-light-points", message: "Hay interruptores pero ningún punto de luz reconocido en este circuito." });
  }
  if (tree.outsideM > 0.5) {
    warnings.push({
      code: "outside-floor",
      message: `${formatNumber(tree.outsideM, 1)} m del recorrido caen fuera de la planta detectada.`,
    });
  }

  return {
    id,
    code,
    baseCode: base,
    name: spec.name,
    panelId: panel.id,
    pointIds: members.map((point) => point.id),
    countedPoints: counted,
    maxPoints: spec.maxPoints,
    breakerA: spec.breakerA,
    tableSectionMm2: spec.sectionMm2,
    sectionMm2,
    sectionRaised,
    conduitMm: conduitFor(spec.conduitMm, sectionMm2),
    horizontalM: tree.lengthM,
    verticalM,
    conduitM,
    conduitOrderM: conduitM * margin,
    conductors: SINGLE_PHASE_CONDUCTORS,
    cableOrderM: conduitM * margin * SINGLE_PHASE_CONDUCTORS,
    farthestM,
    farthestPointId,
    dropPercent: drop.dropPercent,
    dropLimitPercent: drop.limit?.value ?? 0,
    status: drop.status,
    outsideM: tree.outsideM,
    segments: tree.segments,
    warnings,
  };
}

export { POINT_KIND_NAMES };
