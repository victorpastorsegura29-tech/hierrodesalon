// De dónde salen los circuitos del cuadro:
// - una vivienda descrita por estancias (tabla 2 de la ITC-BT-25 → puntos
//   mínimos → circuitos de la tabla 1),
// - el plano medido en /planos (el resumen que también usan la memoria y el
//   presupuesto),
// - o un local u oficina con sus circuitos escritos a mano.
//
// Los diferenciales se reparten como en la memoria de /documentos: en
// viviendas, los circuitos conflictivos (lavadora, calefacción, aire y
// secadora) juntos en el último y nunca más de cinco por diferencial; en
// locales, por turnos.

import {
  DWELLING_CIRCUITS,
  DWELLING_MAIN_BREAKER_MIN_A,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  NOMINAL_VOLTAGE,
  type DwellingCircuitCode,
} from "@/lib/normativa/rebt";
import { DWELLING_EV_STEPS, EV_MIN_SECTION_MM2, REFERENCE_STATION_POWER_W } from "@/lib/normativa/itc-bt-52";
import { roomMinimum, type DwellingRoomKind } from "@/lib/normativa/itc-bt-25";
import { determineGrade, GRADE_CONDITION_LABELS } from "@/lib/calc/grado-electrificacion";
import { assignDwellingRcds, CONFLICTIVE_DWELLING_CODES } from "@/lib/documentos/expediente";
import { nextBreaker } from "@/lib/presupuesto/presupuesto";
import type { PlanExtract } from "@/lib/planos/extracto";
import { defaultRcdRating, type CircuitBase, type PanelCircuit, type PanelSetup } from "./modelo";

/** Intensidad de la electrificación elevada a 230 V: 9.200 W / 230 V = 40 A (ITC-BT-10, apdo. 2.2). */
export const HIGH_MAIN_BREAKER_A = ELECTRIFICATION_MIN_POWER_W.high / NOMINAL_VOLTAGE.singlePhase;

/** Cambios hechos a mano en un circuito. */
export interface CircuitOverride {
  breakerA?: number;
  sectionMm2?: number;
  rcd?: number;
}

export type Overrides = Record<string, CircuitOverride>;

// ---------------------------------------------------------------------------
// Vivienda por estancias
// ---------------------------------------------------------------------------

export interface RoomEntry {
  kind: DwellingRoomKind;
  /** Superficie en m² o, en pasillos, longitud en m. */
  size: number;
}

export interface DwellingInput {
  areaM2: number;
  rooms: RoomEntry[];
  /** Puntos previstos; `null` = los mínimos de las estancias. */
  lightPoints: number | null;
  generalSockets: number | null;
  wetSockets: number | null;
  heating: boolean;
  airConditioning: boolean;
  dryer: boolean;
  automation: boolean;
  /** Recarga de vehículo eléctrico (vivienda unifamiliar). */
  ev: boolean;
  /** C4 desdoblado: un circuito de 16 A por aparato (nota 8 de la tabla 1). */
  splitC4: boolean;
  /** `null` = el mínimo del grado. */
  mainBreakerA: number | null;
  /** `null` = el habitual para ese IGA. */
  rcdRatingA: number | null;
}

/** Puntos mínimos de todas las estancias (tabla 2). */
export function dwellingMinimums(rooms: readonly RoomEntry[]): { light: number; general: number; wet: number } {
  return rooms.reduce(
    (sum, room) => {
      const min = roomMinimum(room.kind, Math.max(0, room.size));
      return { light: sum.light + min.light, general: sum.general + min.general, wet: sum.wet + min.wet };
    },
    { light: 0, general: 0, wet: 0 },
  );
}

/** C4 desdoblado: 16 A por aparato (nota 8 de la tabla 1). La sección de 2,5 mm² es la de cada toma desde la caja de derivación. */
const SPLIT_C4 = { breakerA: 16, sectionMm2: 2.5, conduitMm: 20 } as const;
/** Recarga de coche: el PIA del punto de 3.680 W de referencia y la sección mínima de cobre (ITC-BT-52). El tubo de 20 mm es criterio. */
const EV_CIRCUIT = {
  breakerA: DWELLING_EV_STEPS.find((step) => step.supply === "singlePhase" && step.powerW === REFERENCE_STATION_POWER_W)?.breakerA ?? 16,
  sectionMm2: EV_MIN_SECTION_MM2.copper,
  conduitMm: 20,
} as const;

const SHORT_USES: Partial<Record<CircuitBase, string>> = {
  C2: "Tomas de uso general",
  C4: "Lavadora, lavavajillas y termo",
  C5: "Baño y cuarto de cocina",
  C11: "Automatización",
};

function dwellingCircuit(id: string, name: string, base: CircuitBase, use?: string, options: { unit?: string } = {}): PanelCircuit {
  const conflictive = base === "C4d" || CONFLICTIVE_DWELLING_CODES.includes(base as DwellingCircuitCode);
  if (base === "C13") {
    return { id, name, use: use ?? "Recarga del vehículo eléctrico", base, ...EV_CIRCUIT, tableBreakerA: null, tableSectionMm2: null, unit: id, conflictive: false, ev: true, icon: "socket", rcd: "VE" };
  }
  const spec = base === "C4d" ? { ...SPLIT_C4, name: "Lavadora, lavavajillas y termo" } : DWELLING_CIRCUITS[base];
  return {
    id,
    name,
    use: use ?? SHORT_USES[base] ?? spec.name,
    base,
    breakerA: spec.breakerA,
    sectionMm2: spec.sectionMm2,
    conduitMm: spec.conduitMm,
    tableBreakerA: spec.breakerA,
    tableSectionMm2: spec.sectionMm2,
    unit: options.unit ?? id,
    conflictive,
    ev: false,
    icon: base === "C1" ? "light" : "socket",
    rcd: 1,
  };
}

/** Circuitos adicionales cuando los puntos pasan del máximo de un circuito. */
const extraCircuits = (points: number, max: number | null) => (max ? Math.max(0, Math.ceil(points / max) - 1) : 0);

/** Calibres y secciones cambiados a mano. */
function applySizes(circuits: PanelCircuit[], overrides: Overrides): void {
  for (const circuit of circuits) {
    const change = overrides[circuit.id];
    if (change?.breakerA) circuit.breakerA = change.breakerA;
    if (change?.sectionMm2) circuit.sectionMm2 = change.sectionMm2;
  }
}

/** Diferenciales elegidos a mano (después del reparto automático). La recarga siempre va en el suyo. */
function applyRcds(circuits: PanelCircuit[], overrides: Overrides): void {
  for (const circuit of circuits) {
    const rcd = overrides[circuit.id]?.rcd;
    if (rcd && rcd >= 1 && !circuit.ev) circuit.rcd = rcd;
  }
}

/** Reparto de viviendas: el mismo que la memoria, contando una vez el C4 desdoblado. Devuelve cuántos diferenciales hacen falta. */
function assignDwelling(circuits: PanelCircuit[], minimum = 1): number {
  const units: Array<{ key: string; code: DwellingCircuitCode | null; circuits: PanelCircuit[] }> = [];
  for (const circuit of circuits) {
    if (circuit.ev) continue;
    const found = units.find((unit) => unit.key === circuit.unit);
    if (found) found.circuits.push(circuit);
    else units.push({ key: circuit.unit, code: circuit.base === "C4d" ? "C4" : circuit.base && circuit.base !== "C13" ? circuit.base : circuit.conflictive ? "C4" : null, circuits: [circuit] });
  }
  const count = Math.max(minimum, 1, Math.ceil(units.length / DWELLING_RCD.circuitsPerRcd));
  const ids = Array.from({ length: count }, (_, index) => String(index + 1));
  const assigned = assignDwellingRcds(
    units.map((unit) => unit.code),
    ids,
  );
  units.forEach((unit, index) => unit.circuits.forEach((circuit) => (circuit.rcd = Number(assigned[index]))));
  return count;
}

/** Reparto de locales: por turnos, un diferencial por cada cinco circuitos (criterio, como en /documentos). */
function assignInTurns(circuits: PanelCircuit[]): number {
  const general = circuits.filter((circuit) => !circuit.ev);
  const count = Math.max(1, Math.ceil(general.length / DWELLING_RCD.circuitsPerRcd));
  general.forEach((circuit, index) => (circuit.rcd = (index % count) + 1));
  return count;
}

const formatM2 = (value: number) => value.toLocaleString("es-ES", { maximumFractionDigits: 1 });

export function setupFromDwelling(input: DwellingInput, overrides: Overrides = {}): PanelSetup {
  const min = dwellingMinimums(input.rooms);
  const light = input.lightPoints ?? min.light;
  const general = input.generalSockets ?? min.general;
  const wet = input.wetSockets ?? min.wet;
  const area = Math.max(0, input.areaM2);
  const large = area > HIGH_ELECTRIFICATION_SURFACE_M2;
  const circuits: PanelCircuit[] = [];
  const many = (count: number, prefix: string, base: CircuitBase, use: string) => {
    for (let index = 1; index <= count; index++) circuits.push(dwellingCircuit(count > 1 ? `${prefix}-${index}` : prefix, count > 1 ? `${prefix}.${index}` : prefix, base, use));
  };
  circuits.push(dwellingCircuit("C1", "C1", "C1"));
  many(extraCircuits(light, DWELLING_CIRCUITS.C1.maxPoints), "C6", "C1", "Iluminación adicional");
  circuits.push(dwellingCircuit("C2", "C2", "C2"));
  many(Math.max(extraCircuits(general, DWELLING_CIRCUITS.C2.maxPoints), large ? 1 : 0), "C7", "C2", "Tomas de uso general adicionales");
  circuits.push(dwellingCircuit("C3", "C3", "C3"));
  if (input.splitC4) {
    circuits.push(dwellingCircuit("C4-1", "C4.1", "C4d", "Lavadora", { unit: "C4" }));
    circuits.push(dwellingCircuit("C4-2", "C4.2", "C4d", "Lavavajillas", { unit: "C4" }));
    circuits.push(dwellingCircuit("C4-3", "C4.3", "C4d", "Termo eléctrico", { unit: "C4" }));
  } else circuits.push(dwellingCircuit("C4", "C4", "C4"));
  circuits.push(dwellingCircuit("C5", "C5", "C5"));
  many(extraCircuits(wet, DWELLING_CIRCUITS.C5.maxPoints), "C12", "C5", "Baño y cocina adicional");
  if (input.heating) circuits.push(dwellingCircuit("C8", "C8", "C8", "Calefacción"));
  if (input.airConditioning) circuits.push(dwellingCircuit("C9", "C9", "C9", "Aire acondicionado"));
  if (input.dryer) circuits.push(dwellingCircuit("C10", "C10", "C10", "Secadora"));
  if (input.automation) circuits.push(dwellingCircuit("C11", "C11", "C11"));
  if (input.ev) circuits.push(dwellingCircuit("C13", "C13", "C13"));

  const grade = determineGrade({
    largeSurface: large,
    manyLightPoints: light > (DWELLING_CIRCUITS.C1.maxPoints ?? Infinity),
    manyGeneralSockets: general > (DWELLING_CIRCUITS.C2.maxPoints ?? Infinity),
    manyWetSockets: wet > (DWELLING_CIRCUITS.C5.maxPoints ?? Infinity),
    electricHeating: input.heating,
    airConditioning: input.airConditioning,
    dryer: input.dryer,
    automation: input.automation,
    evCharging: input.ev,
  });
  const high = grade.grade === "high";
  const minMain = high ? HIGH_MAIN_BREAKER_A : DWELLING_MAIN_BREAKER_MIN_A;
  const mainBreakerA = input.mainBreakerA ?? minMain;
  applySizes(circuits, overrides);
  const rcdCount = assignDwelling(circuits);
  applyRcds(circuits, overrides);
  return {
    kind: "dwelling",
    title: `Vivienda de ${formatM2(area)} m² · electrificación ${high ? "elevada" : "básica"}`,
    circuits,
    rcdCount,
    rcdRatingA: input.rcdRatingA ?? defaultRcdRating(mainBreakerA),
    mainBreakerA,
    mainBreakerMinA: minMain,
    high,
    highReasons: grade.reasons.map((reason) => GRADE_CONDITION_LABELS[reason].replace(/^./, (first) => first.toLowerCase())),
    points: { light, general, wet, min },
  };
}

// ---------------------------------------------------------------------------
// Local u oficina escrito a mano
// ---------------------------------------------------------------------------

export interface PremisesCircuitInput {
  id: string;
  use: string;
  breakerA: number;
  sectionMm2: number;
}

export interface PremisesInput {
  mainBreakerA: number;
  rcdRatingA: number | null;
  circuits: PremisesCircuitInput[];
}

const LIGHTING_USE = /alumbr|luz|ilumin|emergenc/i;

export function setupFromPremises(input: PremisesInput, overrides: Overrides = {}): PanelSetup {
  const circuits: PanelCircuit[] = input.circuits.map((item, index) => ({
    id: item.id,
    name: `L${index + 1}`,
    use: item.use.trim() || "Circuito",
    base: null,
    breakerA: item.breakerA,
    sectionMm2: item.sectionMm2,
    conduitMm: null,
    tableBreakerA: null,
    tableSectionMm2: null,
    unit: item.id,
    conflictive: false,
    ev: false,
    icon: LIGHTING_USE.test(item.use) ? "light" : "socket",
    rcd: 1,
  }));
  const rcdCount = assignInTurns(circuits);
  applyRcds(circuits, overrides);
  return {
    kind: "premises",
    title: "Local u oficina",
    circuits,
    rcdCount,
    rcdRatingA: input.rcdRatingA ?? defaultRcdRating(input.mainBreakerA),
    mainBreakerA: input.mainBreakerA,
    mainBreakerMinA: null,
    high: false,
    highReasons: [],
    points: null,
  };
}

// ---------------------------------------------------------------------------
// Plano medido en /planos
// ---------------------------------------------------------------------------

/** Lo que se guarda del plano para montar su cuadro (sin geometría). */
export interface PlanSnapshot {
  createdAt: string;
  unitName: string;
  dwelling: boolean;
  areaM2: number;
  /** Grado de la vivienda («Básica», «Elevada») o `null` en locales. */
  gradeName: string | null;
  high: boolean;
  mainBreakerA: number;
  rcdCount: number;
  circuits: Array<{ code: string; name: string; baseCode: DwellingCircuitCode; lighting: boolean; breakerA: number; sectionMm2: number; conduitMm: number }>;
}

/** Saca del resumen del plano lo que hace falta para el cuadro. */
export function snapshotFromExtract(extract: PlanExtract): PlanSnapshot {
  const dwelling = extract.dwelling !== null;
  const mainBreakerA = extract.dwelling?.mainBreakerA ?? (extract.plannedPowerW !== null ? nextBreaker(extract.plannedPowerW / NOMINAL_VOLTAGE.singlePhase) : 40);
  return {
    createdAt: extract.createdAt,
    unitName: extract.unitName,
    dwelling,
    areaM2: extract.areaM2,
    gradeName: extract.dwelling?.gradeName ?? null,
    high: extract.dwelling?.grade === "high",
    mainBreakerA,
    rcdCount: extract.dwelling?.rcdCount ?? Math.max(1, Math.ceil(extract.circuits.length / DWELLING_RCD.circuitsPerRcd)),
    circuits: extract.circuits.map((circuit) => ({
      code: circuit.code,
      name: circuit.name,
      baseCode: circuit.baseCode,
      lighting: circuit.use === "lighting",
      breakerA: circuit.breakerA,
      sectionMm2: circuit.sectionMm2,
      conduitMm: circuit.conduitMm,
    })),
  };
}

/** «C7 (2)» → «C7-2»: sin espacios ni paréntesis, para usarlo en las bornas. */
function safeId(code: string, taken: Set<string>): string {
  const base = code.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "C";
  let id = base;
  for (let index = 2; taken.has(id); index++) id = `${base}-${index}`;
  taken.add(id);
  return id;
}

export function setupFromPlan(plan: PlanSnapshot, overrides: Overrides = {}, mainBreakerA: number | null = null, rcdRatingA: number | null = null): PanelSetup {
  const taken = new Set<string>();
  const circuits: PanelCircuit[] = plan.circuits.map((item) => {
    const spec = DWELLING_CIRCUITS[item.baseCode];
    const conflictive = plan.dwelling && CONFLICTIVE_DWELLING_CODES.includes(item.baseCode);
    return {
      id: safeId(item.code, taken),
      name: item.code,
      use: item.name,
      base: item.baseCode,
      breakerA: item.breakerA,
      sectionMm2: item.sectionMm2,
      conduitMm: item.conduitMm,
      // En viviendas la tabla 1 es obligatoria; la sección puede ser mayor por la caída de tensión
      tableBreakerA: plan.dwelling ? spec.breakerA : null,
      tableSectionMm2: plan.dwelling ? spec.sectionMm2 : null,
      unit: item.code,
      conflictive,
      ev: false,
      icon: item.lighting ? "light" : "socket",
      rcd: 1,
    };
  });
  applySizes(circuits, overrides);
  const rcdCount = plan.dwelling ? assignDwelling(circuits, plan.rcdCount) : assignInTurns(circuits);
  applyRcds(circuits, overrides);
  const main = mainBreakerA ?? plan.mainBreakerA;
  const area = formatM2(plan.areaM2);
  return {
    kind: plan.dwelling ? "dwelling" : "premises",
    title: plan.dwelling ? `${plan.unitName} · ${area} m² · electrificación ${plan.high ? "elevada" : "básica"}` : `${plan.unitName} · ${area} m²`,
    circuits,
    rcdCount,
    rcdRatingA: rcdRatingA ?? defaultRcdRating(main),
    mainBreakerA: main,
    mainBreakerMinA: plan.dwelling ? (plan.high ? HIGH_MAIN_BREAKER_A : DWELLING_MAIN_BREAKER_MIN_A) : null,
    high: plan.high,
    highReasons: [],
    points: null,
  };
}
