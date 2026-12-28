// Enlace del edificio con la red: derivaciones individuales (ITC-BT-15), línea
// general de alimentación (ITC-BT-14) y previsión de cargas (ITC-BT-10).
//
// · Cada vivienda, local, oficina o garaje con cuadro, y los servicios
//   generales, tienen una derivación individual desde la centralización de
//   contadores hasta su cuadro. Va por las zonas comunes: en la planta de los
//   contadores hasta la canaladura (el patinillo dibujado o, si no lo hay, la
//   vertical de los contadores), sube por ella y en la planta de la unidad
//   sigue por el rellano hasta el cuadro.
// · La sección es la mayor de tres: el mínimo de la ITC-BT-15 (6 mm²), la que
//   cumple la caída de tensión con la potencia prevista y la que aguanta la
//   intensidad: el interruptor general de la unidad tiene que proteger el cable
//   (In ≤ Iz, tabla 1 de la ITC-BT-19 para conductores en tubo).
// · La línea general de alimentación va de la caja general de protección a la
//   centralización, con la carga total del edificio y los mismos tres criterios
//   (mínimo de la ITC-BT-14: 10 mm²; intensidad de la carga ≤ Iz).

import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { LIMIT_TOLERANCE } from "@/lib/calc/comun";
import { calculateLoadForecast, type BuildingForecastResult } from "@/lib/calc/prevision-cargas";
import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import type { CalcWarning, ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { INDIVIDUAL_LINE, LGA_MIN_SECTION_MM2, LGA_TABLE } from "@/lib/normativa/edificios";
import { BT19_AMBIENT_TEMPERATURE_C, bt19Ampacity } from "@/lib/normativa/itc-bt-19";
import {
  COMMERCIAL_LOAD,
  DWELLING_MAIN_BREAKER_MIN_A,
  ELECTRIFICATION_MIN_POWER_W,
  GARAGE_LOAD,
  NOMINAL_VOLTAGE,
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_SECTIONS_MM2,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { countOf } from "./analizar";
import type { Segment } from "./aplanar";
import { nearestInside, roomCells, unitFloor } from "./cableado";
import type { Point2 } from "./dxf";
import type { BuildingFloor, BuildingOptions, BuildingUnit } from "./edificio";
import type { FloorMap } from "./estancias";
import { DEFAULT_LINK_HEIGHTS_M } from "./parametros";
import { floorNameOf } from "./plantas";
import { buildRouteGraph, routeTree } from "./trazado";
import type { UnitType } from "./unidades";

// ---------------------------------------------------------------------------
// Opciones (criterios de la herramienta)
// ---------------------------------------------------------------------------

export interface LinkOptions {
  /** Dónde están los contadores. "auto" = lo que se ve en el plano. */
  meters: "auto" | "concentrated" | "byFloors";
  /** Potencia de los servicios generales (ascensor, alumbrado de zonas comunes, grupo de presión...), en W. 0 = sin dato. */
  commonServicesW: number;
  /** Ventilación del garaje, para su previsión de carga (ITC-BT-10). */
  garageVentilation: "natural" | "forced";
  /** Aislamiento de las derivaciones individuales y de la LGA (fija la temperatura para la caída de tensión). */
  individualInsulation: "PVC" | "XLPE";
  lgaInsulation: "PVC" | "XLPE";
  /** Por encima de esta potencia, la derivación de un local, garaje o servicios generales se calcula trifásica, en W. */
  threePhaseFromW: number;
  /** Altura de la centralización de contadores y de la caja general de protección, en metros. */
  heightsM: { meters: number; cgp: number };
}

export const DEFAULT_LINK_OPTIONS: LinkOptions = {
  meters: "auto",
  commonServicesW: 0,
  garageVentilation: "forced",
  // Cables de 450/750 V de aislamiento termoplástico en las derivaciones y de
  // 0,6/1 kV con aislamiento termoestable en la LGA: lo habitual. Criterio.
  individualInsulation: "PVC",
  lgaInsulation: "XLPE",
  // 63 A a 230 V. Criterio de la herramienta: cada compañía distribuidora fija el suyo.
  threePhaseFromW: 14490,
  heightsM: { ...DEFAULT_LINK_HEIGHTS_M },
};

/** Distancia máxima para llevar la vertical de la canaladura a la zona común de una planta, en metros. */
const SHAFT_REACH_M = 30;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Lo que tiene una línea en una planta. */
export interface LinkRoutePart {
  floorKey: string;
  /** Tramos en planta, en coordenadas de la planta. */
  segments: Segment[];
  horizontalM: number;
  outsideM: number;
}

export interface MetersLocation {
  floorKey: string;
  /** Copia de la planta (plantas tipo): 0 la primera. Cada copia tiene su centralización, en el mismo sitio. */
  copy: number;
  /** Nombre de la planta en la que está, contando la copia: «Planta 3ª». */
  floorName: string;
  /** Posición en la planta, en metros. */
  position: Point2;
  source: "block" | "room" | "panel";
  /** Derivaciones que salen de aquí. */
  lines: number;
  /** Tubos de reserva: uno por cada 10 derivaciones o fracción (ITC-BT-15). */
  spareConduits: number;
  /** Longitud de cada tubo de reserva: la de la derivación más larga (criterio). */
  spareConduitM: number;
}

/** Por qué una línea lleva más del mínimo: por la caída de tensión o por la intensidad. */
export type RaisedBy = "drop" | "ampacity";

export type PowerSource = "basic" | "high" | "premises" | "garage" | "common" | "missing";

export interface IndividualLine {
  /** Clave de la línea: unidad y copia («0.1/4#2»). */
  key: string;
  unitKey: string;
  /** Copia de la unidad (plantas tipo): 0 la primera. */
  copy: number;
  name: string;
  type: UnitType;
  /** Potencia prevista (ITC-BT-10), en W, o `null` si falta el dato. */
  powerW: number | null;
  powerSource: PowerSource;
  phases: 1 | 3;
  /** Intensidad con esa potencia, en A. */
  currentA: number | null;
  /** Centralización de la que sale (índice en `meters`), o `null` si no se ha podido medir. */
  metersIndex: number | null;
  /** Planta del cuadro y cota de su suelo (la de la copia). */
  floorKey: string;
  elevationM: number;
  /** Longitud total, en metros: en planta más vertical. `null` si no se ha podido medir. */
  lengthM: number | null;
  horizontalM: number;
  verticalM: number;
  /** Metros que salen de las zonas comunes y de la propia unidad. */
  outsideM: number;
  stretch: InstallationStretch;
  dropLimitPercent: number;
  /** Sección de fase y neutro, en mm². */
  sectionMm2: number;
  /** Sección del conductor de protección (ITC-BT-18 tabla 2, nunca menos de 6 mm²). */
  protectionMm2: number;
  /** Interruptor general de la unidad: el calibre normalizado que cubre la intensidad, en A. `null` si no hay dato o pasa del mayor. */
  breakerA: number | null;
  /** Intensidad admisible de la sección elegida (ITC-BT-19, tabla 1, en tubo), en A. */
  ampacityA: number | null;
  /** Hilo de mando (ITC-BT-15). */
  controlWireMm2: number;
  /** Conductores de fase y neutro (2 en monofásica, 4 en trifásica). */
  polarConductors: number;
  dropPercent: number | null;
  status: ComplianceStatus | null;
  /** Por qué la sección pasa de 6 mm², o `null` si basta con el mínimo. */
  raisedBy: RaisedBy | null;
  /** Diámetro exterior mínimo del tubo, en mm (ITC-BT-15). */
  conduitMm: number;
  /** Tubos de la derivación: uno, o uno por cada 50 m² en un local sin distribución (ITC-BT-15). */
  conduits: number;
  parts: LinkRoutePart[];
  warnings: CalcWarning[];
}

export interface GeneralLine {
  from: { floorKey: string; position: Point2 };
  to: { floorKey: string; position: Point2 };
  lengthM: number;
  horizontalM: number;
  verticalM: number;
  outsideM: number;
  powerW: number;
  currentA: number;
  stretch: InstallationStretch;
  dropLimitPercent: number;
  sectionMm2: number;
  neutralMm2: number;
  conduitMm: number;
  /** Intensidad admisible de la sección elegida (ITC-BT-19, tabla 1, en tubo), en A. */
  ampacityA: number | null;
  dropPercent: number;
  status: ComplianceStatus;
  /** Por qué la sección pasa de 10 mm², o `null` si basta con el mínimo. */
  raisedBy: RaisedBy | null;
  parts: LinkRoutePart[];
  warnings: CalcWarning[];
}

export interface BuildingLinks {
  /**
   * Cómo están los contadores: un único usuario (sin LGA), todos juntos, en
   * más de un sitio, o `none` si no se han encontrado.
   */
  arrangement: "single" | "concentrated" | "byFloors" | "none";
  meters: MetersLocation[];
  cgp: { floorKey: string; position: Point2 } | null;
  /** Canaladura: posición en el edificio y en cada planta (coordenadas de la planta). */
  shaft: { source: "drawn" | "meters"; floors: Array<{ floorKey: string; position: Point2 }> } | null;
  lines: IndividualLine[];
  general: GeneralLine | null;
  /** Previsión de cargas del edificio (ITC-BT-10), o `null` si no hay nada que prever. */
  forecast: BuildingForecastResult | null;
  totals: {
    lines: number;
    /** Metros de derivación (sin margen). */
    lengthM: number;
    /** Tubo de las derivaciones y de reserva, con el margen. */
    conduitOrderM: number;
    spareConduitOrderM: number;
    /** Conductor de cada sección, con el margen (fase, neutro y protección). */
    cableBySection: Array<{ sectionMm2: number; orderM: number }>;
    /** Hilo de mando, con el margen. */
    controlWireOrderM: number;
  };
  warnings: CalcWarning[];
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

export interface LinkInput {
  floors: BuildingFloor[];
  units: BuildingUnit[];
  options: BuildingOptions;
}

/** Nombre de cada copia de una planta tipo: «Planta 1ª», «Planta 2ª»... */
function floorCopyName(floor: BuildingFloor, copy: number): string {
  if (floor.repeat <= 1) return floor.name;
  const rank = floor.rank + copy;
  return Number.isInteger(rank) ? floorNameOf(rank) : `copia ${copy + 1}`;
}

/** Nombre de cada copia de una unidad de una planta tipo: «Tipo A» → «1ºA», «2ºA»... */
export function copyName(unit: BuildingUnit, floor: BuildingFloor, copy: number): string {
  if (floor.repeat <= 1) return unit.name;
  const rank = floor.rank + copy;
  if (/^Tipo\s/.test(unit.name) && Number.isInteger(floor.rank) && floor.rank >= 1) return `${rank}º${unit.name.replace(/^Tipo\s+/, "")}`;
  return `${unit.name} · ${floorCopyName(floor, copy)}`;
}

/** Potencia prevista de una unidad según la ITC-BT-10. */
function unitPower(unit: BuildingUnit, options: LinkOptions): { powerW: number | null; source: PowerSource } {
  if (unit.type === "dwelling") {
    const grade = unit.dwelling?.grade ?? "basic";
    return { powerW: ELECTRIFICATION_MIN_POWER_W[grade], source: grade };
  }
  if (unit.type === "premises" || unit.type === "office") {
    return { powerW: Math.max(unit.areaM2 * COMMERCIAL_LOAD.wPerM2, COMMERCIAL_LOAD.minPerPremisesW), source: "premises" };
  }
  if (unit.type === "garage") {
    const perM2 = options.garageVentilation === "natural" ? GARAGE_LOAD.naturalVentilationWPerM2 : GARAGE_LOAD.forcedVentilationWPerM2;
    return { powerW: Math.max(unit.areaM2 * perM2, GARAGE_LOAD.minW), source: "garage" };
  }
  return options.commonServicesW > 0 ? { powerW: options.commonServicesW, source: "common" } : { powerW: null, source: "missing" };
}

/** Sección del conductor de protección para una sección de fase (ITC-BT-18, tabla 2), con el mínimo de la ITC-BT-15. */
function protectionFor(sectionMm2: number): number {
  return Math.max(protectiveConductorSection(sectionMm2), INDIVIDUAL_LINE.minSectionMm2);
}

/** Intensidad admisible de conductores de cobre en tubo (fila B de la tabla 1 de la ITC-BT-19), en A. */
function conduitAmpacity(insulation: "PVC" | "XLPE", phases: 1 | 3, sectionMm2: number): number | null {
  return bt19Ampacity("B", insulation, phases === 3 ? 3 : 2, sectionMm2);
}

/** Menor sección normalizada, desde `fromMm2`, que en tubo admite esa intensidad. `null` si ninguna llega. */
function sectionForCurrent(insulation: "PVC" | "XLPE", phases: 1 | 3, currentA: number, fromMm2: number): number | null {
  return (
    STANDARD_SECTIONS_MM2.find((section) => section >= fromMm2 && (conduitAmpacity(insulation, phases, section) ?? 0) >= currentA * (1 - LIMIT_TOLERANCE)) ??
    null
  );
}

/** Interruptor general de una unidad: el menor calibre que cubre la intensidad, con el mínimo de 25 A de las viviendas. */
function mainBreakerFor(currentA: number, type: UnitType): number | null {
  const floor = type === "dwelling" ? DWELLING_MAIN_BREAKER_MIN_A : 0;
  return STANDARD_BREAKER_RATINGS_A.find((rating) => rating >= Math.max(currentA, floor) * (1 - LIMIT_TOLERANCE)) ?? null;
}

interface FloorTools {
  floor: BuildingFloor;
  cells: Map<number, number[]>;
  common: number[];
  zones: Map<string, FloorMap>;
}

/**
 * Calcula las derivaciones individuales, la LGA y la previsión de cargas.
 */
export function calculateLinks(input: LinkInput): BuildingLinks {
  const { floors, units, options } = input;
  const link = options.link;
  const plan = options.plan;
  const warnings: CalcWarning[] = [];
  const margin = 1 + plan.marginPercent / 100;
  const floorByKey = new Map(floors.map((floor) => [floor.key, floor]));

  // ----- Herramientas por planta: zonas por las que puede ir una línea -----
  const tools = new Map<string, FloorTools>();
  const toolsOf = (floor: BuildingFloor): FloorTools => {
    let item = tools.get(floor.key);
    if (!item) {
      const common = Object.entries(floor.roomUnits)
        .filter(([, unitKey]) => unitKey === "common")
        .map(([room]) => Number(room));
      item = { floor, cells: roomCells(floor.analysis.floor), common, zones: new Map() };
      tools.set(floor.key, item);
    }
    return item;
  };
  const zoneOf = (floor: BuildingFloor, rooms: number[]): FloorMap => {
    const item = toolsOf(floor);
    const sorted = [...new Set(rooms)].sort((a, b) => a - b);
    const key = sorted.join(",");
    let zone = item.zones.get(key);
    if (!zone) {
      zone = sorted.length > 0 ? unitFloor(floor.analysis.floor, item.cells, sorted) : floor.analysis.floor;
      item.zones.set(key, zone);
    }
    return zone;
  };
  /** Recorrido en planta entre dos puntos por las estancias dadas. */
  const route = (floor: BuildingFloor, rooms: number[], from: Point2, to: Point2): LinkRoutePart => {
    if (Math.abs(from.x - to.x) + Math.abs(from.y - to.y) < 1e-6) return { floorKey: floor.key, segments: [], horizontalM: 0, outsideM: 0 };
    const zone = zoneOf(floor, rooms);
    const graph = buildRouteGraph(zone, [from, to]);
    const tree = routeTree(graph, from, [to]);
    return { floorKey: floor.key, segments: tree.segments, horizontalM: tree.lengthM, outsideM: tree.outsideM };
  };
  const levelOf = (floor: BuildingFloor) => (plan.routeLevel === "ceiling" ? floor.clearHeightM : 0);
  const toBuilding = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x + floor.offset.x, y: point.y + floor.offset.y });
  const toFloor = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x - floor.offset.x, y: point.y - floor.offset.y });

  // ----- Centralizaciones, CGP y canaladura -----
  const metersSymbols: Array<{ floor: BuildingFloor; position: Point2; source: MetersLocation["source"] }> = [];
  let cgp: { floor: BuildingFloor; position: Point2 } | null = null;
  for (const floor of floors) {
    for (const symbol of floor.symbols) {
      if (symbol.kind === "meters") {
        // El mismo cuarto rotulado y con el símbolo dentro cuenta una vez.
        const near = metersSymbols.find((other) => other.floor === floor && Math.hypot(other.position.x - symbol.position.x, other.position.y - symbol.position.y) < 3);
        if (!near) metersSymbols.push({ floor, position: symbol.position, source: symbol.source });
        else if (near.source === "room" && symbol.source !== "room") Object.assign(near, { position: symbol.position, source: symbol.source });
      } else if (symbol.kind === "cgp" && !cgp) {
        cgp = { floor, position: symbol.position };
      }
    }
  }
  const realUnits = units.filter((unit) => unit.type !== "common");
  const fedUnits = units.filter((unit) => unit.panel !== null && (unit.type !== "common" || unit.panels.length > 0));
  const commonFed = fedUnits.some((unit) => unit.type === "common");
  const copiesOf = (unit: BuildingUnit) => (unit.panel ? (floorByKey.get(unit.panel.floorKey)?.repeat ?? 1) : unit.copies);
  const totalUsers = fedUnits.reduce((sum, unit) => sum + copiesOf(unit), 0);
  // Los contadores dibujados en una planta tipo están en cada una de sus copias, salvo que se diga que van todos juntos.
  const metersCopies = metersSymbols.flatMap((symbol) =>
    Array.from({ length: link.meters === "concentrated" ? 1 : symbol.floor.repeat }, (_, copy) => ({ ...symbol, copy, elevationM: symbol.floor.elevationM + copy * symbol.floor.heightM })),
  );
  let arrangement: BuildingLinks["arrangement"];
  if (totalUsers === 1 && !commonFed) arrangement = "single";
  else if (link.meters !== "auto") arrangement = link.meters;
  else if (metersCopies.length === 0) arrangement = "none";
  else if (metersCopies.length === 1) arrangement = "concentrated";
  else arrangement = "byFloors";

  // Un único usuario: la derivación sale de la caja de protección y medida (o de los contadores dibujados).
  const origins: typeof metersCopies =
    arrangement === "single" ? (cgp ? [{ floor: cgp.floor, position: cgp.position, source: "block", copy: 0, elevationM: cgp.floor.elevationM }] : metersCopies.slice(0, 1)) : metersCopies;
  if (origins.length === 0 && fedUnits.length > 0) {
    warnings.push(
      arrangement === "single"
        ? { code: "no-meter", message: "No se ha encontrado la caja de protección y medida (CPM) ni el contador: la derivación individual no se ha medido. Dibuja el bloque «CPM» o «CGP» en la fachada." }
        : { code: "no-meters", message: "No se ha encontrado la centralización de contadores (un bloque o un cuarto rotulado «CONTADORES»): las derivaciones individuales no se han medido." },
    );
  }

  // Canaladura: el patinillo dibujado más cercano a los contadores o, si no hay, la vertical de los contadores.
  let shaftXY: Point2 | null = null;
  let shaftSource: "drawn" | "meters" = "meters";
  if (origins.length > 0) {
    const main = toBuilding(origins[0].floor, origins[0].position);
    let best = Infinity;
    for (const floor of floors) {
      for (const room of floor.shaftRooms) {
        const center = toBuilding(floor, floor.analysis.floor.rooms[room - 1].center);
        const distance = Math.hypot(center.x - main.x, center.y - main.y);
        if (distance < best) {
          best = distance;
          shaftXY = center;
          shaftSource = "drawn";
        }
      }
    }
    if (!shaftXY) shaftXY = main;
  }
  /** Punto de la canaladura en una planta: en su zona común o, si no tiene, en las estancias dadas. */
  const shaftOn = (floor: BuildingFloor, rooms: number[]): Point2 => {
    const local = toFloor(floor, shaftXY!);
    const common = toolsOf(floor).common;
    const zone = zoneOf(floor, common.length > 0 ? common : rooms);
    return nearestInside(zone, local, SHAFT_REACH_M);
  };

  // ----- Derivaciones individuales -----
  const stretch: InstallationStretch = arrangement === "single" ? "diSingleUser" : arrangement === "byFloors" ? "diMultiple" : "diConcentrated";
  const lines: IndividualLine[] = [];
  const shaftFloors = new Map<string, Point2>();
  for (const unit of fedUnits) {
    const panelFloor = floorByKey.get(unit.panel!.floorKey);
    if (!panelFloor) continue;
    const panelPoint = panelFloor.analysis.points.find((point) => point.id === unit.panel!.pointId);
    if (!panelPoint) continue;
    const unitRooms = unit.parts.filter((part) => part.floorKey === panelFloor.key).flatMap((part) => part.rooms);
    const { powerW, source } = unitPower(unit, link);
    const phases: 1 | 3 = unit.type !== "dwelling" && powerW !== null && powerW > link.threePhaseFromW ? 3 : 1;
    const voltage = phases === 3 ? NOMINAL_VOLTAGE.threePhase : NOMINAL_VOLTAGE.singlePhase;
    const currentA = powerW === null ? null : phases === 3 ? powerW / (Math.sqrt(3) * voltage) : powerW / voltage;
    // Local u oficina sin distribución interior: un tubo por cada 50 m² (ITC-BT-15).
    const openPlan = (unit.type === "premises" || unit.type === "office") && unit.parts.reduce((sum, part) => sum + part.rooms.length, 0) === 1;
    const conduits = openPlan ? Math.max(1, Math.ceil(unit.areaM2 / INDIVIDUAL_LINE.premisesM2PerConduit - 1e-9)) : 1;

    // Recorrido en planta desde unos contadores: es el mismo en todas las copias de una planta tipo.
    const routes = new Map<Point2, LinkRoutePart[]>();
    const partsFrom = (origin: (typeof origins)[number]): LinkRoutePart[] => {
      let parts = routes.get(origin.position);
      if (parts) return parts;
      if (origin.floor === panelFloor) {
        parts = [route(panelFloor, [...toolsOf(panelFloor).common, ...unitRooms], origin.position, panelPoint.position)];
      } else {
        const start = shaftOn(origin.floor, []);
        const end = shaftOn(panelFloor, unitRooms);
        shaftFloors.set(origin.floor.key, start);
        shaftFloors.set(panelFloor.key, end);
        parts = [route(origin.floor, toolsOf(origin.floor).common, origin.position, start), route(panelFloor, [...toolsOf(panelFloor).common, ...unitRooms], end, panelPoint.position)];
      }
      routes.set(origin.position, parts);
      return parts;
    };

    const copies = copiesOf(unit);
    for (let copy = 0; copy < copies; copy++) {
      const lineWarnings: CalcWarning[] = [];
      const elevationM = panelFloor.elevationM + copy * panelFloor.heightM;
      // Centralización: la más cercana en altura (a igualdad, la de abajo).
      let originIndex: number | null = null;
      let bestGap = Infinity;
      origins.forEach((origin, index) => {
        const gap = Math.abs(origin.elevationM - elevationM) + (origin.elevationM > elevationM ? 0.001 : 0);
        if (gap < bestGap) {
          bestGap = gap;
          originIndex = index;
        }
      });
      const origin = originIndex === null ? null : origins[originIndex];
      const parts = origin ? partsFrom(origin) : [];
      const horizontalM = parts.reduce((sum, part) => sum + part.horizontalM, 0);
      const outsideM = parts.reduce((sum, part) => sum + part.outsideM, 0);
      let lengthM: number | null = null;
      let verticalM = 0;
      if (origin) {
        const originHeight = arrangement === "single" && cgp ? link.heightsM.cgp : link.heightsM.meters;
        const originLevel = levelOf(origin.floor);
        verticalM =
          Math.abs(originLevel - originHeight) +
          Math.abs(levelOf(panelFloor) - panelPoint.heightM) +
          Math.abs(elevationM + levelOf(panelFloor) - (origin.elevationM + originLevel));
        lengthM = horizontalM + verticalM;
      }
      let sectionMm2: number = INDIVIDUAL_LINE.minSectionMm2;
      let dropPercent: number | null = null;
      let status: ComplianceStatus | null = null;
      let raisedBy: RaisedBy | null = null;
      // Por intensidad: el cable tiene que quedar protegido por el interruptor general de la unidad (Ib ≤ In ≤ Iz).
      const breakerA = currentA === null ? null : mainBreakerFor(currentA, unit.type);
      if (currentA !== null) {
        const byCurrent = sectionForCurrent(link.individualInsulation, phases, breakerA ?? currentA, sectionMm2);
        if (byCurrent === null) {
          sectionMm2 = STANDARD_SECTIONS_MM2[STANDARD_SECTIONS_MM2.length - 1];
          raisedBy = "ampacity";
          lineWarnings.push({
            code: "line-ampacity-exceeded",
            message: `Ninguna sección normalizada en tubo admite ${formatNumber(breakerA ?? currentA, 0)} A: reparte la carga en varias líneas o estudia otra forma de instalación.`,
          });
        } else if (byCurrent > sectionMm2) {
          sectionMm2 = byCurrent;
          raisedBy = "ampacity";
        }
      }
      if (lengthM !== null && powerW !== null) {
        const dropFor = (section: number) =>
          calculateVoltageDrop({
            lineType: phases === 3 ? "threePhase" : "singlePhase",
            load: { kind: "power", powerW },
            lengthM: Math.max(lengthM!, 0.01),
            sectionMm2: section,
            material: "copper",
            insulation: link.individualInsulation,
            stretch,
          });
        let drop = dropFor(sectionMm2);
        if (!drop.compliant && drop.minimumSection) {
          sectionMm2 = drop.minimumSection.sectionMm2;
          drop = dropFor(sectionMm2);
          raisedBy = "drop";
        } else if (!drop.compliant) {
          lineWarnings.push({ code: "line-drop-exceeded", message: "Ninguna sección normalizada cumple la caída de tensión con esta longitud: acerca los contadores o revisa el recorrido." });
        }
        dropPercent = drop.dropPercent;
        status = drop.status;
      } else if (powerW === null) {
        lineWarnings.push({
          code: "common-power-missing",
          message: "Falta la potencia de los servicios generales (ascensor, alumbrado de zonas comunes, grupo de presión...): indícala para calcular la sección de su derivación.",
        });
      }
      if (outsideM > 0.5) {
        lineWarnings.push({
          code: "line-outside",
          message: `${formatNumber(outsideM, 1)} m del recorrido no pasan por zonas comunes ni por la propia unidad: revisa por dónde va (o rotula el rellano y la escalera).`,
        });
      }
      lines.push({
        key: `${unit.key}#${copy}`,
        unitKey: unit.key,
        copy,
        name: copyName(unit, panelFloor, copy),
        type: unit.type,
        powerW,
        powerSource: source,
        phases,
        currentA,
        metersIndex: originIndex,
        floorKey: panelFloor.key,
        elevationM,
        lengthM,
        horizontalM,
        verticalM,
        outsideM,
        stretch,
        dropLimitPercent: VOLTAGE_DROP_LIMITS[stretch].percent,
        sectionMm2,
        protectionMm2: protectionFor(sectionMm2),
        breakerA,
        ampacityA: conduitAmpacity(link.individualInsulation, phases, sectionMm2),
        controlWireMm2: INDIVIDUAL_LINE.controlWireMm2,
        polarConductors: phases === 3 ? 4 : 2,
        dropPercent,
        status,
        raisedBy,
        conduitMm: INDIVIDUAL_LINE.minConduitMm,
        conduits,
        parts,
        warnings: lineWarnings,
      });
    }
  }

  // ----- Centralizaciones: derivaciones y tubos de reserva -----
  const meters: MetersLocation[] = origins.map((origin, index) => {
    const own = lines.filter((line) => line.metersIndex === index);
    const spare = arrangement === "single" || own.length === 0 ? 0 : Math.ceil(own.length / INDIVIDUAL_LINE.derivationsPerSpareConduit);
    return {
      floorKey: origin.floor.key,
      copy: origin.copy,
      floorName: floorCopyName(origin.floor, origin.copy),
      position: origin.position,
      source: origin.source,
      lines: own.length,
      spareConduits: spare,
      spareConduitM: own.reduce((max, line) => Math.max(max, line.lengthM ?? 0), 0),
    };
  });

  // ----- Previsión de cargas (ITC-BT-10) -----
  let forecast: BuildingForecastResult | null = null;
  if (arrangement !== "single") {
    let basicDwellings = 0;
    let highDwellings = 0;
    const premisesSurfacesM2: number[] = [];
    let garageSurfaceM2 = 0;
    for (const unit of realUnits) {
      const copies = copiesOf(unit);
      if (unit.type === "dwelling") {
        if ((unit.dwelling?.grade ?? "basic") === "high") highDwellings += copies;
        else basicDwellings += copies;
      } else if (unit.type === "premises" || unit.type === "office") {
        for (let copy = 0; copy < copies; copy++) if (unit.areaM2 > 0) premisesSurfacesM2.push(unit.areaM2);
      } else if (unit.type === "garage") {
        garageSurfaceM2 += unit.areaM2 * copies;
      }
    }
    for (const unit of units) if (unit.type === "common") garageSurfaceM2 += unit.garageAreaM2;
    const anything = basicDwellings + highDwellings > 0 || link.commonServicesW > 0 || premisesSurfacesM2.length > 0 || garageSurfaceM2 > 0;
    if (anything && realUnits.length > 0) {
      forecast = calculateLoadForecast({
        mode: "building",
        basicDwellings,
        highDwellings,
        basicPowerW: ELECTRIFICATION_MIN_POWER_W.basic,
        highPowerW: ELECTRIFICATION_MIN_POWER_W.high,
        commonServicesW: link.commonServicesW,
        premisesSurfacesM2: premisesSurfacesM2.slice(0, 200),
        garageSurfaceM2,
        garageVentilation: link.garageVentilation,
      });
    }
  }
  if (arrangement !== "single" && realUnits.length > 0 && link.commonServicesW <= 0) {
    warnings.push({
      code: "common-services-missing",
      message: "La previsión de cargas no incluye los servicios generales (ascensor, alumbrado de zonas comunes, grupo de presión...): indica su potencia en los ajustes.",
    });
  }

  // ----- Línea general de alimentación (ITC-BT-14) -----
  let general: GeneralLine | null = null;
  if ((arrangement === "concentrated" || arrangement === "byFloors") && origins.length > 0) {
    if (!cgp) {
      warnings.push({ code: "no-cgp", message: "No se ha encontrado la caja general de protección (un bloque «CGP»): la línea general de alimentación no se ha medido." });
    } else if (forecast && forecast.totalW > 0) {
      const from = cgp;
      // Con varias centralizaciones, la LGA llega hasta la más alejada (criterio).
      let target = origins[0];
      let farthest = -Infinity;
      const cgpXY = toBuilding(from.floor, from.position);
      for (const origin of origins) {
        const xy = toBuilding(origin.floor, origin.position);
        const distance = Math.abs(origin.elevationM - from.floor.elevationM) + Math.hypot(xy.x - cgpXY.x, xy.y - cgpXY.y);
        if (distance > farthest) {
          farthest = distance;
          target = origin;
        }
      }
      let parts: LinkRoutePart[];
      if (target.floor === from.floor) {
        parts = [route(from.floor, toolsOf(from.floor).common, from.position, target.position)];
      } else {
        const start = shaftOn(from.floor, []);
        const end = shaftOn(target.floor, []);
        shaftFloors.set(from.floor.key, start);
        shaftFloors.set(target.floor.key, end);
        parts = [route(from.floor, toolsOf(from.floor).common, from.position, start), route(target.floor, toolsOf(target.floor).common, end, target.position)];
      }
      const horizontalM = parts.reduce((sum, part) => sum + part.horizontalM, 0);
      const outsideM = parts.reduce((sum, part) => sum + part.outsideM, 0);
      const fromLevel = levelOf(from.floor);
      const toLevel = levelOf(target.floor);
      const verticalM =
        Math.abs(fromLevel - link.heightsM.cgp) + Math.abs(from.floor.elevationM + fromLevel - (target.elevationM + toLevel)) + Math.abs(toLevel - link.heightsM.meters);
      const lengthM = horizontalM + verticalM;
      const lgaStretch: InstallationStretch = arrangement === "byFloors" ? "lgaPartial" : "lgaConcentrated";
      const powerW = forecast.totalW;
      const dropFor = (section: number) =>
        calculateVoltageDrop({
          lineType: "threePhase",
          load: { kind: "power", powerW },
          lengthM: Math.max(lengthM, 0.01),
          sectionMm2: section,
          material: "copper",
          insulation: link.lgaInsulation,
          stretch: lgaStretch,
        });
      const currentA = powerW / (Math.sqrt(3) * NOMINAL_VOLTAGE.threePhase);
      let sectionMm2: number = LGA_MIN_SECTION_MM2.copper;
      let raisedBy: RaisedBy | null = null;
      const lgaWarnings: CalcWarning[] = [];
      const byCurrent = sectionForCurrent(link.lgaInsulation, 3, currentA, sectionMm2);
      if (byCurrent === null) {
        sectionMm2 = STANDARD_SECTIONS_MM2[STANDARD_SECTIONS_MM2.length - 1];
        raisedBy = "ampacity";
        lgaWarnings.push({
          code: "lga-ampacity-exceeded",
          message: `Ninguna sección normalizada en tubo admite los ${formatNumber(currentA, 0)} A del edificio: hacen falta varias líneas generales de alimentación.`,
        });
      } else if (byCurrent > sectionMm2) {
        sectionMm2 = byCurrent;
        raisedBy = "ampacity";
      }
      let drop = dropFor(sectionMm2);
      if (!drop.compliant && drop.minimumSection) {
        sectionMm2 = drop.minimumSection.sectionMm2;
        drop = dropFor(sectionMm2);
        raisedBy = "drop";
      } else if (!drop.compliant) {
        lgaWarnings.push({ code: "lga-drop-exceeded", message: "Ninguna sección normalizada cumple la caída de tensión de la LGA con esta longitud." });
      }
      const row = LGA_TABLE.find((item) => item.phaseMm2 >= sectionMm2 - 1e-9) ?? LGA_TABLE[LGA_TABLE.length - 1];
      if (sectionMm2 > LGA_TABLE[LGA_TABLE.length - 1].phaseMm2) {
        lgaWarnings.push({ code: "lga-beyond-table", message: `La sección (${formatCompact(sectionMm2)} mm²) pasa de la tabla 1 de la ITC-BT-14: el neutro y el tubo hay que elegirlos a mano.` });
      }
      if (outsideM > 0.5) {
        lgaWarnings.push({ code: "lga-outside", message: `${formatNumber(outsideM, 1)} m de la LGA no pasan por zonas comunes: revisa por dónde va.` });
      }
      general = {
        from: { floorKey: from.floor.key, position: from.position },
        to: { floorKey: target.floor.key, position: target.position },
        lengthM,
        horizontalM,
        verticalM,
        outsideM,
        powerW,
        currentA,
        stretch: lgaStretch,
        dropLimitPercent: VOLTAGE_DROP_LIMITS[lgaStretch].percent,
        sectionMm2,
        neutralMm2: row.neutralMm2,
        conduitMm: row.conduitMm,
        ampacityA: conduitAmpacity(link.lgaInsulation, 3, sectionMm2),
        dropPercent: drop.dropPercent,
        status: drop.status,
        raisedBy,
        parts,
        warnings: lgaWarnings,
      };
    }
  }

  // ----- Totales y avisos -----
  const bySection = new Map<number, number>();
  let lengthM = 0;
  let conduitOrderM = 0;
  let controlWireOrderM = 0;
  for (const line of lines) {
    if (line.lengthM === null) continue;
    const order = line.lengthM * margin;
    lengthM += line.lengthM;
    conduitOrderM += order * line.conduits;
    controlWireOrderM += order;
    bySection.set(line.sectionMm2, (bySection.get(line.sectionMm2) ?? 0) + order * line.polarConductors);
    bySection.set(line.protectionMm2, (bySection.get(line.protectionMm2) ?? 0) + order);
  }
  const spareConduitOrderM = meters.reduce((sum, item) => sum + item.spareConduits * item.spareConduitM * margin, 0);
  if (lines.some((line) => line.lengthM !== null)) {
    warnings.push({
      code: "admissible-current-basis",
      message: `La sección de cada derivación cumple la caída de tensión y la intensidad de su interruptor general, con conductores de cobre en tubo a ${BT19_AMBIENT_TEMPERATURE_C} °C (ITC-BT-19, tabla 1). Si van enterradas, pasan por zonas más calientes o varias comparten canal, compruébalas en la calculadora de sección de cable.`,
    });
    warnings.push({
      code: "conduit-enlargement",
      message: `El tubo de cada derivación tiene que medir ${INDIVIDUAL_LINE.minConduitMm} mm de diámetro exterior como mínimo y permitir ampliar la sección un ${INDIVIDUAL_LINE.enlargementPercent} % (ITC-BT-15): con secciones grandes, compruébalo con las tablas de tubos de la ITC-BT-21.`,
    });
  }
  const raisedByDrop = lines.filter((line) => line.raisedBy === "drop").length;
  if (raisedByDrop > 0) {
    warnings.push({
      code: "lines-section-raised",
      message: `${countOf(raisedByDrop, "derivación necesita", "derivaciones necesitan")} más sección para no pasar del ${formatCompact(VOLTAGE_DROP_LIMITS[stretch].percent)} % de caída de tensión.`,
    });
  }
  const raisedByCurrent = lines.filter((line) => line.raisedBy === "ampacity").length;
  if (raisedByCurrent > 0) {
    warnings.push({
      code: "lines-section-current",
      message: `${countOf(raisedByCurrent, "derivación necesita", "derivaciones necesitan")} más de ${INDIVIDUAL_LINE.minSectionMm2} mm² para que su interruptor general proteja el cable.`,
    });
  }

  const shaft =
    shaftXY && shaftFloors.size > 0
      ? {
          source: shaftSource,
          floors: floors.filter((floor) => shaftFloors.has(floor.key)).map((floor) => ({ floorKey: floor.key, position: shaftFloors.get(floor.key)! })),
        }
      : null;

  return {
    arrangement,
    meters,
    cgp: cgp ? { floorKey: cgp.floor.key, position: cgp.position } : null,
    shaft,
    lines,
    general,
    forecast,
    totals: {
      lines: lines.length,
      lengthM,
      conduitOrderM,
      spareConduitOrderM,
      cableBySection: [...bySection.entries()].sort((a, b) => a[0] - b[0]).map(([sectionMm2, orderM]) => ({ sectionMm2, orderM })),
      controlWireOrderM,
    },
    warnings,
  };
}
