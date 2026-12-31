// Llevar a la memoria (/documentos) lo calculado en otra parte de la web: un
// circuito de las calculadoras de caída de tensión, sección de cable o recarga
// del coche eléctrico, o el cuadro entero de /cuadro (IGA, diferenciales y
// circuitos). La herramienta deja el encargo en el navegador y Memorias lo
// aplica al abrirse, con «Deshacer».
//
// Aquí no hay interfaz: el encargo, cómo se lee y cómo cambia el expediente.

import { z } from "zod";
import type { VoltageDropInput } from "@/lib/calc/caida-tension";
import type { DwellingEvInput, DwellingEvResult } from "@/lib/calc/recarga-ve";
import type { CableSectionInput, CableSectionResult } from "@/lib/calc/seccion-cable";
import type { Panel } from "@/lib/cuadro/modelo";
import { formatCompact } from "@/lib/formato";
import { DISCHARGE_LAMP_VA_PER_W } from "@/lib/normativa/receptores";
import {
  baseDwellingCircuit,
  dwellingCircuitSpec,
  DWELLING_CIRCUIT_CODES,
  ELECTRIFICATION_MIN_POWER_W,
  NOMINAL_VOLTAGE,
  type AnyDwellingCircuitCode,
  type DwellingCircuitCode,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { dwellingCircuit, newCircuit, newRcd } from "./expediente";
import { LINE_METHOD_IDS } from "./metodos";
import type { Circuit, Dossier, Line, LineMethod, Rcd } from "./tipos";

/** Encargo pendiente para Memorias (se borra en cuanto se aplica). */
export const MEMORIA_HANDOFF_KEY = "instalacalc:memoria:traer:v1";

/** Pasado este tiempo, un encargo que nadie recogió ya no se aplica. */
export const HANDOFF_MAX_AGE_MS = 30 * 60 * 1000;

/** Lo que se lleva de una línea calculada (lo que vale `null` no se toca en la memoria). */
export interface LineData {
  lineType: Line["lineType"];
  powerW: number | null;
  powerFactor: number | null;
  lengthM: number | null;
  sectionMm2: number | null;
  material: Line["material"] | null;
  insulation: Line["insulation"] | null;
  method: LineMethod | null;
  /** Automático de la línea; en la derivación individual, el interruptor general, y en la LGA, los fusibles de la CGP. */
  protectionA: number | null;
  correctionFactor: number | null;
  /** Intensidad admisible ya corregida, cuando no es la de la tabla que usa la memoria (unipolares enterrados). */
  ampacityA: number | null;
}

/** Un circuito interior, la derivación individual o la LGA, desde una calculadora. */
export interface LineHandoff {
  kind: "linea";
  /** Calculadora de la que sale: «la calculadora de caída de tensión». */
  source: string;
  target: "circuito" | "di" | "lga";
  /** Para un circuito: código propuesto («C13») o vacío para el siguiente libre. */
  code: string;
  name: string;
  use: Circuit["use"];
  line: LineData;
  /** Recarga del coche eléctrico (ITC-BT-52): potencia de la recarga en kW. */
  evPowerKw: number | null;
  /** Si alimenta un solo motor o la recarga de un coche: la norma pide otra cosa (ver `Circuit.load`). */
  load?: "motor" | "ev";
  /** Qué circuito de la vivienda es, si se ha indicado: la memoria comprueba sus mínimos (ITC-BT-25, tabla 1). */
  dwellingCircuit?: AnyDwellingCircuitCode;
}

/** Un circuito del cuadro de /cuadro. */
export interface PanelCircuitData {
  code: string;
  name: string;
  use: Circuit["use"];
  dwellingCode: DwellingCircuitCode | null;
  /** Puntos de utilización si se saben (el C4 desdoblado alimenta un solo aparato). */
  points: number | null;
  breakerA: number;
  sectionMm2: number;
  conduitMm: number | null;
  /** Diferencial del que cuelga: 1, 2… o «VE». */
  rcd: number | "VE";
  ev: boolean;
}

/** El cuadro entero de /cuadro. */
export interface PanelHandoff {
  kind: "cuadro";
  source: string;
  panelKind: "dwelling" | "premises";
  /** Título del cuadro: «Vivienda de 85 m² · electrificación básica». */
  title: string;
  mainBreakerA: number;
  rcdCount: number;
  rcdRatingA: number;
  circuits: PanelCircuitData[];
  /** Automáticos añadidos a mano en el cuadro (no se sabe qué alimentan). */
  extraBreakers: number;
  /** El cuadro es de una vivienda con electrificación elevada. */
  high: boolean;
}

export type MemoriaHandoff = (LineHandoff | PanelHandoff) & { at: string };

const num = z.number().finite();
const dwellingCodes = ["C1", "C2", "C3", "C4", "C5", "C8", "C9", "C10", "C11"] as const satisfies ReadonlyArray<DwellingCircuitCode>;
const lineSchema = z.object({
  lineType: z.enum(["singlePhase", "threePhase"]),
  powerW: num.positive().nullable(),
  powerFactor: num.gt(0).lte(1).nullable(),
  lengthM: num.positive().nullable(),
  sectionMm2: num.positive().nullable(),
  material: z.enum(["copper", "aluminium"]).nullable(),
  insulation: z.enum(["PVC", "XLPE"]).nullable(),
  method: z.enum(LINE_METHOD_IDS).nullable(),
  protectionA: num.positive().nullable(),
  correctionFactor: num.positive().lte(1.5).nullable(),
  // Los encargos de antes de esta casilla no la traen
  ampacityA: num.positive().nullable().default(null),
});
const handoffSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("linea"),
    at: z.string().max(40),
    source: z.string().max(80),
    target: z.enum(["circuito", "di", "lga"]),
    code: z.string().max(12),
    name: z.string().max(120),
    use: z.enum(["lighting", "power"]),
    line: lineSchema,
    evPowerKw: num.positive().nullable(),
    load: z.enum(["motor", "ev"]).optional(),
    dwellingCircuit: z.enum(DWELLING_CIRCUIT_CODES).optional(),
  }),
  z.object({
    kind: z.literal("cuadro"),
    at: z.string().max(40),
    source: z.string().max(80),
    panelKind: z.enum(["dwelling", "premises"]),
    title: z.string().max(200),
    mainBreakerA: num.positive(),
    rcdCount: z.number().int().min(0).max(20),
    rcdRatingA: num.positive(),
    circuits: z
      .array(
        z.object({
          code: z.string().max(12),
          name: z.string().max(120),
          use: z.enum(["lighting", "power"]),
          dwellingCode: z.enum(dwellingCodes).nullable(),
          points: z.number().int().positive().nullable(),
          breakerA: num.positive(),
          sectionMm2: num.positive(),
          conduitMm: num.positive().nullable(),
          rcd: z.union([z.number().int().min(1).max(20), z.literal("VE")]),
          ev: z.boolean(),
        }),
      )
      .max(80),
    extraBreakers: z.number().int().min(0).max(100),
    // Los encargos de antes no lo traen
    high: z.boolean().default(false),
  }),
]);

/** Lee el encargo guardado. `null` si no hay, no se entiende o es de hace más de media hora. */
export function parseHandoff(raw: string | null, now: number = Date.now()): MemoriaHandoff | null {
  if (!raw) return null;
  try {
    const parsed = handoffSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const age = now - Date.parse(parsed.data.at);
    return Number.isFinite(age) && age >= -60_000 && age <= HANDOFF_MAX_AGE_MS ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Desde las calculadoras y el cuadro
// ---------------------------------------------------------------------------

/** Tramo de las calculadoras → dónde va en la memoria. */
export function targetForStretch(stretch: InstallationStretch): LineHandoff["target"] {
  if (stretch.startsWith("di")) return "di";
  if (stretch.startsWith("lga")) return "lga";
  return "circuito";
}

/**
 * Método de la UNE-HD 60364-5-52 (calculadoras) → fila de la tabla 1 de la
 * ITC-BT-19 (memoria): A, A2, B, B2, C, E, F y G son A1, A2, B1, B2, C, E, F
 * y G de la UNE. Los enterrados (D1, D2) no tienen fila.
 */
export function memoriaMethod(method: string): LineMethod | null {
  const map: Record<string, LineMethod> = { A1: "A", A2: "A2", B1: "B", B2: "B2", C: "C", D1: "D1", D2: "D2", E: "E", F: "F", G: "G" };
  return map[method] ?? null;
}

const isLightingStretch = (stretch: InstallationStretch) => stretch === "otherLighting" || stretch === "ownTransformerLighting";

/** Potencia activa de una carga dada por su intensidad, en W. */
function powerFromCurrent(lineType: Line["lineType"], currentA: number, powerFactor: number): number {
  const voltage = NOMINAL_VOLTAGE[lineType];
  return (lineType === "threePhase" ? Math.sqrt(3) : 1) * voltage * currentA * powerFactor;
}

/**
 * Potencia de un circuito de vivienda con el automático ya decidido: si la carga
 * pasa de su calibre, por la línea no va más que lo que deja pasar.
 */
function cappedByBreaker(lineType: Line["lineType"], powerW: number, powerFactor: number, breakerA: number | null): number {
  return breakerA === null ? powerW : Math.min(powerW, Math.floor(powerFromCurrent(lineType, breakerA, powerFactor) + 1e-6));
}

/** Código, nombre y uso del circuito: los de la tabla 1 si se ha dicho cuál es; si no, los pone la memoria. */
function circuitIdentity(stretch: InstallationStretch, circuit: AnyDwellingCircuitCode | undefined): Pick<LineHandoff, "code" | "name" | "use" | "dwellingCircuit"> {
  if (stretch !== "dwelling" || circuit === undefined) return { code: "", name: "", use: isLightingStretch(stretch) ? "lighting" : "power" };
  return { code: circuit, name: dwellingCircuitSpec(circuit).name, use: baseDwellingCircuit(circuit) === "C1" ? "lighting" : "power", dwellingCircuit: circuit };
}

/** Circuito o línea de la calculadora de caída de tensión (E1). */
export function voltageDropHandoff(input: VoltageDropInput): LineHandoff {
  const { load } = input;
  // En una vivienda la caída sale del automático: va con el circuito para que la memoria dé lo mismo
  const breakerA = input.stretch === "dwelling" ? (input.breakerA ?? null) : null;
  return {
    kind: "linea",
    source: "la calculadora de caída de tensión",
    target: targetForStretch(input.stretch),
    ...circuitIdentity(input.stretch, input.circuit),
    line: {
      lineType: input.lineType,
      powerW: cappedByBreaker(
        input.lineType,
        load.kind === "power" ? load.powerW : powerFromCurrent(input.lineType, load.currentA, load.powerFactor),
        load.powerFactor ?? 1,
        breakerA,
      ),
      powerFactor: load.kind === "current" ? load.powerFactor : null,
      lengthM: input.lengthM,
      sectionMm2: input.sectionMm2,
      material: input.material,
      insulation: input.insulation,
      method: null,
      protectionA: breakerA,
      correctionFactor: null,
      ampacityA: null,
    },
    evPowerKw: null,
  };
}

/** Circuito o línea de la calculadora de sección de cable (E2), con la sección y el automático que salen. */
export function cableSectionHandoff(input: CableSectionInput, result: CableSectionResult): LineHandoff {
  const { load } = input;
  // La memoria no distingue los unipolares enterrados sin tubo: su intensidad se lleva ya hecha
  const singleCoreBuried = input.method === "D2" && (input.buriedCable ?? "singleCore") === "singleCore";
  // Con lámparas de descarga, la potencia de cálculo es 1,8 veces la suya, en VA (ITC-BT-44)
  const discharge = input.loadRule === "discharge" && load.kind === "power";
  const powerW =
    load.kind === "power"
      ? discharge
        ? DISCHARGE_LAMP_VA_PER_W * load.powerW
        : load.powerW
      : powerFromCurrent(input.lineType, load.currentA, input.powerFactor);
  return {
    kind: "linea",
    source: "la calculadora de sección de cable",
    target: targetForStretch(input.stretch),
    ...circuitIdentity(input.stretch, input.circuit),
    line: {
      lineType: input.lineType,
      powerW: cappedByBreaker(input.lineType, powerW, discharge ? 1 : input.powerFactor, result.dropBreakerA),
      powerFactor: discharge ? 1 : input.powerFactor,
      lengthM: input.lengthM,
      sectionMm2: result.sectionMm2,
      material: input.material,
      insulation: input.insulation,
      method: memoriaMethod(input.method),
      protectionA: result.fuseA ?? result.breakerA,
      correctionFactor: result.correctionFactor !== 1 ? Math.round(result.correctionFactor * 1000) / 1000 : null,
      ampacityA: singleCoreBuried ? Math.floor(result.correctedAmpacityA * 10) / 10 : null,
    },
    evPowerKw: null,
    // La memoria tiene que comprobar el cable con el 125 %, como la calculadora (ITC-BT-47)
    ...(input.loadRule === "motor" ? { load: "motor" as const } : {}),
  };
}

/** Circuito de recarga de una vivienda (E10), el C13 de la ITC-BT-52. */
export function evChargingHandoff(input: DwellingEvInput, result: DwellingEvResult): LineHandoff {
  return {
    kind: "linea",
    source: "la calculadora de recarga del vehículo eléctrico",
    target: "circuito",
    code: "C13",
    name: "Recarga del vehículo eléctrico",
    use: "power",
    line: {
      lineType: input.supply,
      powerW: result.installedPowerW,
      powerFactor: null,
      lengthM: input.cable?.lengthM ?? null,
      sectionMm2: input.cable?.sectionMm2 ?? null,
      material: input.cable?.material ?? null,
      insulation: input.cable?.insulation ?? null,
      method: null,
      protectionA: result.breakerA,
      correctionFactor: null,
      ampacityA: null,
    },
    evPowerKw: Math.round(result.installedPowerW / 10) / 100,
    load: "ev",
  };
}

const PANEL_DWELLING_CODE: Partial<Record<NonNullable<Panel["setup"]["circuits"][number]["base"]>, DwellingCircuitCode>> = {
  C1: "C1", C2: "C2", C3: "C3", C4: "C4", C4d: "C4", C5: "C5", C8: "C8", C9: "C9", C10: "C10", C11: "C11",
};

/** El cuadro de /cuadro como encargo: IGA, diferenciales y circuitos en el orden del carril. */
export function panelHandoff(panel: Panel): PanelHandoff {
  const { setup } = panel;
  const groups: Array<number | "VE"> = [...Array.from({ length: panel.rcdCount }, (_, index) => index + 1), "VE"];
  const circuits: PanelCircuitData[] = [];
  for (const group of groups) {
    for (const circuit of setup.circuits.filter((item) => item.rcd === group)) {
      const dwellingCode = setup.kind === "dwelling" && circuit.base ? (PANEL_DWELLING_CODE[circuit.base] ?? null) : null;
      circuits.push({
        code: circuit.name.slice(0, 12),
        name: (circuit.base === "C13" ? "Recarga del vehículo eléctrico" : circuit.use).slice(0, 120),
        use: circuit.base === "C1" || (circuit.base === null && circuit.icon === "light") ? "lighting" : "power",
        dwellingCode,
        points: circuit.base === "C4d" ? 1 : null,
        breakerA: circuit.breakerA,
        sectionMm2: circuit.sectionMm2,
        conduitMm: circuit.conduitMm,
        rcd: circuit.rcd,
        ev: circuit.ev || circuit.base === "C13",
      });
    }
  }
  return {
    kind: "cuadro",
    source: "el cuadro",
    panelKind: setup.kind,
    title: setup.title.slice(0, 200),
    mainBreakerA: setup.mainBreakerA,
    rcdCount: panel.rcdCount,
    rcdRatingA: setup.rcdRatingA,
    circuits: circuits.slice(0, 80),
    extraBreakers: panel.devices.filter((device) => device.kind === "pia" && device.extra).length,
    high: setup.kind === "dwelling" && setup.high,
  };
}

/** El encargo listo para guardar, con su hora. */
export function serializeHandoff(handoff: LineHandoff | PanelHandoff, now: Date = new Date()): string {
  return JSON.stringify({ ...handoff, at: now.toISOString() });
}

// ---------------------------------------------------------------------------
// En la memoria
// ---------------------------------------------------------------------------

/** Siguiente código libre de circuito: C1, C2… (o L1, L2… fuera de viviendas). */
function nextCode(circuits: ReadonlyArray<Circuit>, prefix: string): string {
  const used = new Set(circuits.map((circuit) => circuit.code.trim().toUpperCase()));
  for (let index = circuits.length + 1; ; index++) {
    const code = `${prefix}${index}`;
    if (!used.has(code)) return code;
  }
}

/** Código para otro circuito del mismo tipo: C4.2, C4.3… Con el siguiente libre, un segundo C4 pasaría por un C6. */
function nextSameType(circuits: ReadonlyArray<Circuit>, type: AnyDwellingCircuitCode): string {
  const used = new Set(circuits.map((circuit) => circuit.code.trim().toUpperCase()));
  for (let index = 2; ; index++) {
    const code = `${type}.${index}`;
    if (!used.has(code)) return code;
  }
}

function applyLine<T extends Line>(target: T, line: LineData): T {
  const next = { ...target, lineType: line.lineType };
  if (line.powerW !== null) next.powerW = Math.round(line.powerW);
  if (line.powerFactor !== null) next.powerFactor = line.powerFactor;
  if (line.lengthM !== null) next.lengthM = line.lengthM;
  if (line.sectionMm2 !== null) next.sectionMm2 = line.sectionMm2;
  if (line.material !== null) next.material = line.material;
  if (line.insulation !== null) next.insulation = line.insulation;
  if (line.method !== null) {
    next.method = line.method;
    // La intensidad escrita a mano era de la línea de antes: manda otra vez la tabla
    next.manualAmpacityA = null;
  }
  if (line.ampacityA !== null) next.manualAmpacityA = line.ampacityA;
  if (line.protectionA !== null) next.protectionA = line.protectionA;
  if (line.correctionFactor !== null) next.correctionFactor = line.correctionFactor;
  return next;
}

/** Cómo se llama la protección que trae la línea, según adónde va. */
const PROTECTION_NAMES: Record<LineHandoff["target"], string> = {
  circuito: "automático",
  di: "interruptor general",
  lga: "fusibles de la CGP",
};

/** Lo que se ha puesto, en pocas palabras, para enseñarlo. */
function lineSummary(line: LineData, target: LineHandoff["target"]): string {
  return [
    line.powerW !== null && `${formatCompact(Math.round(line.powerW))} W`,
    line.lengthM !== null && `${formatCompact(line.lengthM)} m`,
    line.sectionMm2 !== null && `${formatCompact(line.sectionMm2)} mm² de ${line.material === "aluminium" ? "aluminio" : "cobre"}`,
    line.ampacityA !== null && `intensidad admisible de ${formatCompact(line.ampacityA, 1)} A`,
    line.protectionA !== null && `${PROTECTION_NAMES[target]} de ${formatCompact(line.protectionA)} A`,
  ]
    .filter(Boolean)
    .join(", ");
}

export interface HandoffApplied {
  dossier: Dossier;
  title: string;
  filled: string[];
  review: string[];
  /** Apartados del formulario que conviene abrir. */
  sections: Array<"enlace" | "cuadro" | "circuitos" | "especiales">;
}

const isDwelling = (dossier: Dossier) => dossier.kind === "dwelling" || dossier.kind === "detachedDwelling";

const SUPPLY_NAMES: Record<Line["lineType"], string> = { singlePhase: "monofásico", threePhase: "trifásico" };

/**
 * La derivación individual se calcula con el suministro y la potencia prevista
 * de la memoria, no con los de la línea que llega. En una memoria sin empezar
 * se ponen los de la línea; en una empezada, si no coinciden, se dice.
 */
function supplyFromLine(dossier: Dossier, next: Dossier, line: LineData, { filled, review }: { filled: string[]; review: string[] }): void {
  const { supply, link } = dossier;
  const powerW = line.powerW !== null ? Math.round(line.powerW) : null;
  const matches = (candidate: Dossier["supply"]) => candidate.lineType === line.lineType && (powerW === null || candidate.plannedPowerW === powerW);
  if (matches(supply)) return;
  const blank =
    dossier.circuits.length === 0 &&
    link.di.sectionMm2 === null &&
    link.di.lengthM === null &&
    (supply.plannedPowerW === null || supply.plannedPowerW === ELECTRIFICATION_MIN_POWER_W[supply.grade]);
  if (blank) {
    next.supply.lineType = line.lineType;
    // En una vivienda no se baja del mínimo de su grado de electrificación
    if (powerW !== null) next.supply.plannedPowerW = isDwelling(dossier) ? Math.max(powerW, ELECTRIFICATION_MIN_POWER_W[supply.grade]) : powerW;
    filled.push(`Suministro ${SUPPLY_NAMES[line.lineType]}${next.supply.plannedPowerW !== null ? `, con una potencia prevista de ${formatCompact(next.supply.plannedPowerW)} W` : ""}`);
    if (matches(next.supply)) return;
  }
  const own = [SUPPLY_NAMES[next.supply.lineType], next.supply.plannedPowerW !== null ? `${formatCompact(next.supply.plannedPowerW)} W` : "sin potencia prevista"].join(", ");
  const theirs = [SUPPLY_NAMES[line.lineType], powerW !== null ? `${formatCompact(powerW)} W` : ""].filter(Boolean).join(", ");
  review.push(`El suministro: la línea que traes es para uno ${theirs} y esta memoria tiene uno ${own}. La derivación se calcula con lo de la memoria: cámbialo si no es así.`);
}

/** Pone en el expediente el circuito o la línea de una calculadora. */
export function applyLineHandoff(dossier: Dossier, handoff: LineHandoff, makeId: (prefix: string) => string): HandoffApplied {
  const next = structuredClone(dossier);
  const filled: string[] = [];
  const review: string[] = [];
  if (handoff.target === "di" || handoff.target === "lga") {
    const key = handoff.target;
    const name = key === "di" ? "Derivación individual" : "Línea general de alimentación";
    // La protección de estas líneas tiene su propia casilla: el interruptor general del cuadro o los fusibles de la CGP
    const { protectionA } = handoff.line;
    const line: LineData = { ...handoff.line, protectionA: null };
    if (key === "di") {
      next.link.di = applyLine(next.link.di, line);
      if (protectionA !== null) next.board.mainBreakerA = protectionA;
      supplyFromLine(dossier, next, handoff.line, { filled, review });
    } else {
      next.link.lga = { ...applyLine(next.link.lga, line), present: true };
      if (protectionA !== null) next.link.cgp = { ...next.link.cgp, fuseA: protectionA };
    }
    filled.push(`${name}: ${lineSummary(handoff.line, key)}`);
    if (handoff.line.method === null) review.push(`La forma de instalación de la ${name.toLowerCase()} (la calculadora no la pide).`);
    return { dossier: next, title: `${name} traída de ${handoff.source}`, filled, review, sections: ["enlace"] };
  }

  const dwelling = isDwelling(dossier);
  // Los circuitos de la ITC-BT-25 solo existen en la memoria de una vivienda
  const type = dwelling ? handoff.dwellingCircuit : undefined;
  const wanted = handoff.dwellingCircuit && !type ? "" : handoff.code.trim().toUpperCase();
  const taken = wanted !== "" && next.circuits.some((circuit) => circuit.code.trim().toUpperCase() === wanted);
  const code = taken && type ? nextSameType(next.circuits, type) : wanted === "" || taken ? nextCode(next.circuits, dwelling ? "C" : "L") : handoff.code;
  const dwellingCode = type ? baseDwellingCircuit(type) : null;
  const fresh: Circuit = { ...newCircuit(handoff.line.lineType, makeId("c")), code, name: handoff.name, use: handoff.use, dwellingCode, rcdId: next.board.rcds[0]?.id ?? "", ...(handoff.load ? { load: handoff.load } : {}) };
  const circuit = applyLine(fresh, handoff.line);
  if (circuit.insulation === "XLPE") circuit.cable = "RZ1-K (AS) 0,6/1 kV";
  next.circuits.push(circuit);
  filled.push(`Circuito ${code}${handoff.name ? ` · ${handoff.name}` : ""}: ${lineSummary(handoff.line, "circuito")}`);
  const sections: HandoffApplied["sections"] = ["circuitos"];
  if (handoff.evPowerKw !== null) {
    next.ev.present = true;
    next.ev.powerKw = handoff.evPowerKw;
    filled.push(`Recarga del vehículo eléctrico: ${formatCompact(handoff.evPowerKw)} kW`);
    review.push("El esquema de la recarga (ITC-BT-52), en «Baños, locales especiales y otras instalaciones».");
    sections.push("especiales");
  }
  if (taken) review.push(`Ya había un circuito ${handoff.code}: el nuevo se llama ${code}.`);
  if (dwellingCode && fresh.points === null) review.push(`Los puntos del circuito ${code} (la calculadora no los pide).`);
  if (dwelling && !dwellingCode && handoff.evPowerKw === null) {
    review.push(`El «Tipo (ITC-BT-25)» del circuito ${code}: sin él no se comprueba su sección mínima.`);
  }
  if (!handoff.name) review.push(`El código y el nombre del circuito ${code} (se ha puesto el siguiente código libre).`);
  if (handoff.line.method === null) review.push(`La forma de instalación del circuito ${code} (se ha puesto la B, tubo empotrado).`);
  if (handoff.line.protectionA === null) review.push(`El automático del circuito ${code}.`);
  if (circuit.insulation === "XLPE") review.push(`La designación del cable del circuito ${code} (se ha puesto RZ1-K (AS) 0,6/1 kV por ser XLPE).`);
  if (next.board.rcds.length > 1) review.push(`De qué diferencial cuelga el circuito ${code} (se ha puesto en el primero).`);
  return { dossier: next, title: `Circuito añadido desde ${handoff.source}`, filled, review, sections };
}

/**
 * Pone en el expediente el cuadro de /cuadro: IGA, diferenciales y
 * circuitos. Lo que el cuadro no sabe (longitudes, puntos, potencias, forma
 * de instalación) se conserva de los circuitos que ya tenían el mismo código.
 */
export function applyPanelHandoff(dossier: Dossier, handoff: PanelHandoff, makeId: (prefix: string) => string): HandoffApplied {
  const next = structuredClone(dossier);
  const rcds: Rcd[] = [];
  for (let index = 0; index < handoff.rcdCount; index++) {
    const kept = dossier.board.rcds[index];
    rcds.push(kept ? { ...kept, ratedA: handoff.rcdRatingA, sensitivityMa: kept.sensitivityMa ?? 30 } : { ...newRcd(makeId("d"), handoff.rcdRatingA), sensitivityMa: 30 });
  }
  const hasEv = handoff.circuits.some((circuit) => circuit.rcd === "VE");
  const evRcd: Rcd | null = hasEv ? { ...newRcd(makeId("d"), handoff.rcdRatingA), sensitivityMa: 30, type: "A" } : null;
  if (evRcd) rcds.push(evRcd);

  const previous = new Map(dossier.circuits.map((circuit) => [circuit.code.trim().toUpperCase(), circuit]));
  let kept = 0;
  const circuits = handoff.circuits.map((data): Circuit => {
    const rcdId = data.rcd === "VE" ? (evRcd?.id ?? "") : (rcds[data.rcd - 1]?.id ?? rcds[0]?.id ?? "");
    const before = previous.get(data.code.trim().toUpperCase());
    if (before) kept++;
    const fresh = data.dwellingCode
      ? dwellingCircuit(data.dwellingCode, { id: makeId("c"), rcdId, ...(data.points !== null ? { points: data.points } : {}) })
      : { ...newCircuit("singlePhase", makeId("c")), use: data.use };
    const base: Circuit = before ?? fresh;
    return {
      ...base,
      code: data.code,
      name: data.name || base.name,
      use: data.use,
      dwellingCode: data.dwellingCode ?? (before ? before.dwellingCode : null),
      protectionA: data.breakerA,
      sectionMm2: data.sectionMm2,
      conduitMm: data.conduitMm ?? base.conduitMm,
      rcdId,
      ...(data.ev ? { load: "ev" as const } : {}),
    };
  });

  next.board.mainBreakerA = handoff.mainBreakerA;
  next.board.rcds = rcds;
  next.circuits = circuits;
  const sections: HandoffApplied["sections"] = ["cuadro", "circuitos"];
  const evCircuit = handoff.circuits.find((circuit) => circuit.ev);
  if (evCircuit) {
    next.ev.present = true;
    sections.push("especiales");
  }

  // Electrificación elevada: el grado y su potencia mínima, sin bajar nunca lo que ya hubiera (ITC-BT-10, apdo. 2.2)
  const minimumW = ELECTRIFICATION_MIN_POWER_W.high;
  const raised = handoff.high && isDwelling(dossier) && (next.supply.grade !== "high" || (next.supply.plannedPowerW ?? 0) < minimumW);
  if (raised) {
    next.supply.grade = "high";
    next.supply.plannedPowerW = Math.max(next.supply.plannedPowerW ?? 0, minimumW);
  }

  const general = rcds.length - (evRcd ? 1 : 0);
  const filled = [
    `Interruptor general automático de ${formatCompact(handoff.mainBreakerA)} A`,
    `${general} ${general === 1 ? "diferencial" : "diferenciales"} de ${formatCompact(handoff.rcdRatingA)} A y 30 mA${evRcd ? ", y el de la recarga, de clase A" : ""}`,
    `${circuits.length} ${circuits.length === 1 ? "circuito" : "circuitos"} con su automático, su sección y su diferencial`,
    ...(raised ? [`Electrificación elevada, con una potencia prevista de ${formatCompact(next.supply.plannedPowerW ?? minimumW)} W`] : []),
  ];
  const review: string[] = [];
  const fresh = circuits.length - kept;
  if (fresh > 0) review.push(`La longitud y los puntos de ${fresh === 1 ? "1 circuito nuevo" : `los ${fresh} circuitos nuevos`}: el cuadro no los sabe (los puntos salen con los de partida).`);
  if (fresh > 0 && dossier.supply.lineType === "threePhase") review.push("Los circuitos nuevos entran en monofásico, que es como los monta el cuadro. Cambia los que sean trifásicos.");
  if (kept > 0) review.push(`${kept === 1 ? "1 circuito ya estaba y conserva" : `${kept} circuitos ya estaban y conservan`} su longitud, sus puntos y su potencia.`);
  const gone = dossier.circuits.filter((circuit) => !circuits.some((item) => item.code.trim().toUpperCase() === circuit.code.trim().toUpperCase()));
  if (gone.length > 0) review.push(`Ya no están porque no salen en el cuadro: ${gone.map((circuit) => circuit.code || circuit.name || "sin nombre").join(", ")}.`);
  if (raised && next.supply.plannedPowerW === minimumW) review.push(`La potencia prevista: se ha puesto el mínimo de la electrificación elevada, ${formatCompact(minimumW)} W.`);
  if (evCircuit && next.ev.powerKw === null) review.push("La potencia de la recarga del vehículo eléctrico y su esquema (ITC-BT-52).");
  if (handoff.extraBreakers > 0) {
    review.push(`${handoff.extraBreakers === 1 ? "El automático añadido a mano en el cuadro no se ha traído" : `Los ${handoff.extraBreakers} automáticos añadidos a mano en el cuadro no se han traído`}: añádelos como circuitos si lo son.`);
  }
  if (handoff.panelKind === "dwelling" && !isDwelling(dossier)) review.push("El cuadro es de una vivienda y la memoria no: revisa el tipo de instalación.");
  if (handoff.panelKind === "premises" && isDwelling(dossier)) review.push("El cuadro es de un local y la memoria es de una vivienda: revisa el tipo de instalación.");
  return { dossier: next, title: `Cuadro traído de /cuadro: ${handoff.title}`, filled, review, sections };
}

/** Aplica cualquier encargo. */
export function applyHandoff(dossier: Dossier, handoff: MemoriaHandoff, makeId: (prefix: string) => string): HandoffApplied {
  return handoff.kind === "cuadro" ? applyPanelHandoff(dossier, handoff, makeId) : applyLineHandoff(dossier, handoff, makeId);
}
