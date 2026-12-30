// Lo que se lleva de la medición de un plano a otras herramientas (la memoria
// técnica de /documentos y el presupuesto): una unidad (vivienda, local u
// oficina) con su superficie, sus circuitos medidos, su derivación individual
// y los puntos de cada tipo.
//
// Es un resumen plano y sin geometría, para poder guardarlo en el navegador y
// abrirlo desde otra página. No hace cálculos nuevos: copia lo que ya ha
// medido /planos.

import type { ElectrificationGrade, DwellingCircuitCode } from "@/lib/normativa/rebt";
import type { CircuitCategory } from "./analizar";
import type { PointKind, RoomType } from "./clasificar";
import type { BuildingAnalysis, BuildingUnit } from "./edificio";
import type { UnitType } from "./unidades";

/** Versión del formato, para no leer resúmenes antiguos con otra forma. */
export const PLAN_EXTRACT_VERSION = 1;

export interface ExtractCircuit {
  /** Nombre en el plano: "C1", "C7 (2)", "A1"... */
  code: string;
  name: string;
  /** Fila de la tabla 1 de la ITC-BT-25 de la que toma sus características. */
  baseCode: DwellingCircuitCode;
  category: CircuitCategory;
  use: "lighting" | "power";
  /** Puntos de utilización que cuentan (sin interruptores). */
  points: number;
  /** Puntos de cada tipo, interruptores incluidos (para el presupuesto). */
  pointKinds: Partial<Record<PointKind, number>>;
  breakerA: number;
  /** Sección elegida (puede ser mayor que la de la tabla por la caída de tensión). */
  sectionMm2: number;
  sectionRaised: boolean;
  conduitMm: number;
  /** Longitud del cuadro al punto más alejado, en m (la de la caída de tensión). */
  farthestM: number;
  dropPercent: number;
  /** Metros de tubo y de conductor con el margen. */
  conduitOrderM: number;
  cableOrderM: number;
  conductors: number;
}

export interface ExtractIndividualLine {
  lengthM: number;
  phases: 1 | 3;
  sectionMm2: number;
  protectionMm2: number;
  controlWireMm2: number;
  conduitMm: number;
  conduits: number;
  powerW: number | null;
  dropPercent: number | null;
}

export interface PlanExtract {
  version: typeof PLAN_EXTRACT_VERSION;
  /** Fecha y hora en que se sacó, en ISO. */
  createdAt: string;
  /** Archivos del plano. */
  files: string[];
  unitName: string;
  unitType: UnitType;
  /** Veces que se repite la unidad en el edificio (plantas tipo). */
  copies: number;
  publicConcurrence: boolean;
  occupancy: number | null;
  areaM2: number;
  /** Estancias con su tipo (para saber si hay baño). */
  rooms: Array<{ name: string; type: RoomType; areaM2: number }>;
  /** En viviendas: grado de electrificación y lo que pide la ITC-BT-25. */
  dwelling: { grade: ElectrificationGrade; gradeName: string; minPowerW: number; mainBreakerA: number; rcdCount: number; rcdSensitivityMa: number } | null;
  /** Potencia prevista de la unidad según la ITC-BT-10 (la de su derivación), en W. */
  plannedPowerW: number | null;
  circuits: ExtractCircuit[];
  /** Derivación individual medida en el edificio, o `null` en un plano suelto. */
  individualLine: ExtractIndividualLine | null;
  /** Puntos de cada tipo de toda la unidad. */
  counts: Partial<Record<PointKind, number>>;
  /** Estancia en la que está dibujado el cuadro de la unidad, o `null` si no se sabe. (Falta en los resúmenes de antes del 18-12-2026.) */
  panelRoom?: string | null;
  /** Altura del cuadro sobre el suelo con la que se ha medido, en m (falta en los resúmenes de antes del 18-12-2026). */
  panelHeightM?: number | null;
  /** Margen de cable y tubo aplicado, en %. */
  marginPercent: number;
  /** Altura de suelo a techo, en m. */
  ceilingHeightM: number;
  /** Por dónde van los tubos. */
  routeLevel: "ceiling" | "floor";
}

/** Unidades del edificio que se pueden llevar a una memoria: las que tienen circuitos y no son zonas comunes. */
export function exportableUnits(building: BuildingAnalysis): BuildingUnit[] {
  return building.units.filter((unit) => unit.type !== "common" && unit.circuitIds.length > 0);
}

/** Saca el resumen de una unidad del plano. Devuelve `null` si la unidad no existe o no tiene circuitos. */
export function extractUnit(building: BuildingAnalysis, unitKey: string, now: Date = new Date()): PlanExtract | null {
  const unit = building.units.find((item) => item.key === unitKey);
  if (!unit || unit.circuitIds.length === 0) return null;

  // Puntos y estancias de la unidad, planta a planta
  const pointsById = new Map<string, { kind: PointKind }>();
  const rooms: PlanExtract["rooms"] = [];
  for (const part of unit.parts) {
    const floor = building.floors.find((item) => item.key === part.floorKey);
    if (!floor) continue;
    for (const point of floor.analysis.points) pointsById.set(`${floor.key}:${point.id}`, point);
    for (const roomId of part.rooms) {
      const room = floor.analysis.rooms.find((item) => item.id === roomId);
      if (room) rooms.push({ name: room.name, type: room.type, areaM2: round(room.areaM2, 2) });
    }
  }
  // En un plano suelto la unidad no tiene partes con estancias: son todas las de la planta
  if (building.single && rooms.length === 0) {
    for (const room of building.floors[0].analysis.rooms) rooms.push({ name: room.name, type: room.type, areaM2: round(room.areaM2, 2) });
  }

  const ids = new Set(unit.circuitIds);
  const circuits: ExtractCircuit[] = building.circuits
    .filter((circuit) => ids.has(circuit.id))
    .map((circuit) => {
      const pointKinds: Partial<Record<PointKind, number>> = {};
      // Los puntos del circuito pueden estar en varias plantas: se cuentan en todas las de la unidad
      for (const floorKey of circuit.floorKeys) {
        const floor = building.floors.find((item) => item.key === floorKey);
        const part = floor?.analysis.circuits.find((item) => item.id === circuit.id);
        for (const pointId of part?.pointIds ?? []) {
          const point = pointsById.get(`${floorKey}:${pointId}`);
          if (point) pointKinds[point.kind] = (pointKinds[point.kind] ?? 0) + 1;
        }
      }
      if (Object.keys(pointKinds).length === 0) {
        // Plano suelto: los puntos están en la única planta
        const floor = building.floors[0];
        for (const pointId of circuit.pointIds) {
          const point = floor.analysis.points.find((item) => item.id === pointId);
          if (point) pointKinds[point.kind] = (pointKinds[point.kind] ?? 0) + 1;
        }
      }
      const category: CircuitCategory = circuit.category ?? "dwelling";
      const lighting = category === "lighting" || category === "emergency" || (category === "dwelling" && circuit.baseCode === "C1");
      return {
        // El nombre en un edificio lleva delante la unidad («Local 1 · A2»); en la memoria basta el del circuito
        code: circuit.id.replace(/^.* · /, ""),
        name: circuit.name,
        baseCode: circuit.baseCode,
        category,
        use: lighting ? "lighting" : "power",
        points: circuit.whole?.points ?? circuit.countedPoints,
        pointKinds,
        breakerA: circuit.breakerA,
        sectionMm2: circuit.sectionMm2,
        sectionRaised: circuit.sectionRaised,
        conduitMm: circuit.conduitMm,
        farthestM: round(circuit.farthestM, 2),
        dropPercent: round(circuit.dropPercent, 3),
        conduitOrderM: round(circuit.whole?.conduitOrderM ?? circuit.conduitOrderM, 2),
        cableOrderM: round(circuit.whole?.cableOrderM ?? circuit.cableOrderM, 2),
        conductors: circuit.conductors,
      } satisfies ExtractCircuit;
    });

  const line = building.single ? null : (building.links.lines.find((item) => item.unitKey === unit.key && item.copy === 0) ?? null);
  const individualLine: ExtractIndividualLine | null =
    line && line.lengthM !== null
      ? {
          lengthM: round(line.lengthM, 2),
          phases: line.phases,
          sectionMm2: line.sectionMm2,
          protectionMm2: line.protectionMm2,
          controlWireMm2: line.controlWireMm2,
          conduitMm: line.conduitMm,
          conduits: line.conduits,
          powerW: line.powerW,
          dropPercent: line.dropPercent === null ? null : round(line.dropPercent, 3),
        }
      : null;

  const dwelling = unit.dwelling
    ? {
        grade: unit.dwelling.grade,
        gradeName: unit.dwelling.gradeName,
        minPowerW: unit.dwelling.minPowerW,
        mainBreakerA: unit.dwelling.mainBreakerA,
        rcdCount: unit.dwelling.rcdCount,
        rcdSensitivityMa: unit.dwelling.rcdSensitivityMa,
      }
    : null;
  const options = building.floors[0].analysis.options;

  // Estancia del cuadro, para la «situación del cuadro» de la memoria
  let panelRoom: string | null = null;
  let panelHeightM: number | null = null;
  if (unit.panel) {
    const { floorKey, pointId } = unit.panel;
    const point = building.floors.find((item) => item.key === floorKey)?.analysis.points.find((item) => item.id === pointId);
    if (point && point.roomId !== 0 && point.roomName.trim() !== "") panelRoom = point.roomName.trim();
    if (point && Number.isFinite(point.heightM) && point.heightM > 0) panelHeightM = round(point.heightM, 2);
  }

  return {
    version: PLAN_EXTRACT_VERSION,
    createdAt: now.toISOString(),
    files: building.files.map((file) => file.name),
    unitName: unit.name,
    unitType: unit.type,
    copies: unit.copies,
    publicConcurrence: unit.publicConcurrence,
    occupancy: unit.occupancy,
    areaM2: round(unit.areaM2, 2),
    rooms,
    dwelling,
    plannedPowerW: line?.powerW != null ? Math.round(line.powerW) : (dwelling?.minPowerW ?? null),
    circuits,
    individualLine,
    counts: { ...unit.counts },
    panelRoom,
    panelHeightM,
    marginPercent: options.marginPercent,
    ceilingHeightM: options.ceilingHeightM,
    routeLevel: options.routeLevel,
  };
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// ---------------------------------------------------------------------------
// Guardar y leer en el navegador
// ---------------------------------------------------------------------------

/** Clave del último resumen sacado de /planos. */
export const PLAN_EXTRACT_STORAGE_KEY = "instalacalc:planos:extracto:v1";

/**
 * Aviso de «acabo de pulsar Hacer el papeleo» (en sessionStorage): la
 * página de documentos lo lee al abrirse y trae el plano una sola vez.
 */
export const PLAN_IMPORT_PENDING_KEY = "instalacalc:planos:pendiente";

/** Lee un resumen guardado; `null` si no hay o tiene otra forma. */
export function parsePlanExtract(raw: string | null): PlanExtract | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PlanExtract>;
    if (value?.version !== PLAN_EXTRACT_VERSION || !Array.isArray(value.circuits) || typeof value.unitName !== "string") return null;
    return value as PlanExtract;
  } catch {
    return null;
  }
}

/**
 * Por qué no se puede montar en /cuadro el cuadro de un plano, o `null` si se puede.
 * El cuadro es monofásico (aparatos de dos polos, un hilo de fase): con un
 * suministro trifásico el IGA saldría calculado a 230 V, que no es el suyo.
 */
export function planPanelProblem(extract: PlanExtract): string | null {
  if (extract.individualLine?.phases !== 3) return null;
  return `«${extract.unitName}» lleva suministro trifásico y el cuadro de esta web es solo monofásico: no se puede montar. Sus protecciones, con el interruptor general de cuatro polos, salen en el presupuesto y en la memoria.`;
}
