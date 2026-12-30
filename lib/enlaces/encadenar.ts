// Encadenar calculadoras: los datos de una pasan a la siguiente por la
// dirección, para que no haya que volver a teclearlos.
//
//   E4 previsión de cargas ──► E5 circuitos de la vivienda (equipos marcados)
//   E4 previsión de cargas ──► E1 / E2 derivación individual o LGA (potencia)
//   E5 circuitos ──► E1 caída de tensión y E2 sección de cada circuito
//
// Ejemplo: /electricidad/caida-de-tension?lin=mono&p=1500&s=1.5&tramo=dwelling&circ=C1&de=C1
// Aquí no hay nada de interfaz: solo construir y leer direcciones.

import { z } from "zod";
import type { CircuitRow, DwellingCircuitsInput } from "@/lib/calc/circuitos-vivienda";
import type { GradeChecklist } from "@/lib/calc/grado-electrificacion";
import { formatCompact } from "@/lib/formato";
import {
  baseDwellingCircuit,
  DWELLING_CIRCUIT_CODES,
  DWELLING_CIRCUIT_LOAD,
  DWELLING_CIRCUITS,
  dwellingCircuitSpec,
  STANDARD_BREAKER_RATINGS_A,
  VOLTAGE_DROP_LIMITS,
  type AnyDwellingCircuitCode,
  type DwellingCircuitCode,
  type InstallationStretch,
  type LineType,
} from "@/lib/normativa/rebt";

export const VOLTAGE_DROP_PATH = "/electricidad/caida-de-tension";
export const CABLE_SECTION_PATH = "/electricidad/seccion-de-cable";
export const DWELLING_CIRCUITS_PATH = "/electricidad/circuitos-vivienda";

// ---------------------------------------------------------------------------
// Datos de una línea (E1 y E2)
// ---------------------------------------------------------------------------

/** Lo que una calculadora le pasa a E1 o E2. Todo es opcional. */
export interface LinePrefill {
  lineType?: LineType;
  powerW?: number;
  lengthM?: number;
  sectionMm2?: number;
  stretch?: InstallationStretch;
  /** Automático del circuito, en A (viviendas: la caída se calcula con él). */
  breakerA?: number;
  /** Qué circuito de la vivienda es: fija su sección mínima (ITC-BT-25, tabla 1). */
  circuit?: AnyDwellingCircuitCode;
  /** De dónde vienen los datos, para el aviso: "Circuito C1 · Iluminación". */
  origin?: string;
}

const stretchKeys = Object.keys(VOLTAGE_DROP_LIMITS) as [InstallationStretch, ...InstallationStretch[]];

/** Parte de la dirección (sin "?") con los datos de la línea. */
export function lineToQuery(prefill: LinePrefill): string {
  const params = new URLSearchParams();
  if (prefill.lineType) params.set("lin", prefill.lineType === "singlePhase" ? "mono" : "tri");
  if (prefill.powerW !== undefined) params.set("p", String(Math.round(prefill.powerW)));
  if (prefill.lengthM !== undefined) params.set("l", String(prefill.lengthM));
  if (prefill.sectionMm2 !== undefined) params.set("s", String(prefill.sectionMm2));
  if (prefill.stretch) params.set("tramo", prefill.stretch);
  if (prefill.breakerA !== undefined) params.set("in", String(prefill.breakerA));
  if (prefill.circuit) params.set("circ", prefill.circuit);
  if (prefill.origin) params.set("de", prefill.origin);
  return params.toString();
}

const positive = z.coerce.number().finite().positive();

/**
 * Lee los datos de la línea de la dirección. Lo que falte o no sea válido se
 * ignora (la calculadora usa su valor de partida). Devuelve `null` si la
 * dirección no trae nada útil.
 */
export function lineFromQuery(search: string | URLSearchParams): LinePrefill | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const prefill: LinePrefill = {};
  const line = params.get("lin");
  if (line === "mono") prefill.lineType = "singlePhase";
  if (line === "tri") prefill.lineType = "threePhase";
  const read = (key: string) => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === "") return undefined;
    const parsed = positive.safeParse(raw.replace(",", "."));
    return parsed.success ? parsed.data : undefined;
  };
  const powerW = read("p");
  const lengthM = read("l");
  const sectionMm2 = read("s");
  if (powerW !== undefined) prefill.powerW = powerW;
  if (lengthM !== undefined) prefill.lengthM = lengthM;
  if (sectionMm2 !== undefined) prefill.sectionMm2 = sectionMm2;
  const stretch = z.enum(stretchKeys).safeParse(params.get("tramo"));
  if (stretch.success) prefill.stretch = stretch.data;
  const breakerA = read("in");
  if (STANDARD_BREAKER_RATINGS_A.some((rating) => rating === breakerA)) prefill.breakerA = breakerA;
  const origin = params.get("de")?.trim().slice(0, 80);
  // Los enlaces de antes solo llevan el circuito en el origen: «Circuito C4 · Lavadora…»
  const fromOrigin = prefill.stretch === "dwelling" ? /^Circuito (C\d+)\b/.exec(origin ?? "")?.[1] : undefined;
  const circuit = z.enum(DWELLING_CIRCUIT_CODES).safeParse((params.get("circ") ?? fromOrigin)?.toUpperCase());
  if (circuit.success) prefill.circuit = circuit.data;
  // ...y los primeros ni siquiera el automático: el de su circuito, que es con el que se calcula la caída
  if (circuit.success && !params.has("circ")) prefill.breakerA ??= dwellingCircuitSpec(circuit.data).breakerA;
  if (origin) prefill.origin = origin;
  return Object.keys(prefill).length > 0 ? prefill : null;
}

/** Número decimal escrito como en los campos de la web (coma decimal). */
export function toFieldText(value: number): string {
  return formatCompact(value, 3).replace(/\./g, "");
}

// ---------------------------------------------------------------------------
// E5 → E1 / E2: potencia prevista de cada circuito de la vivienda
// ---------------------------------------------------------------------------

export interface CircuitDesignLoad {
  /** Potencia prevista del circuito, en W. */
  powerW: number;
  /** Cómo se ha sacado, para enseñarlo al lado del enlace. */
  explanation: string;
}

/** Puntos que van, como mucho, en cada circuito de un tipo repartido en varios. */
function pointsPerCircuit(points: number, circuits: number): number {
  return Math.max(1, Math.ceil(points / Math.max(1, circuits)));
}

/**
 * Potencia prevista de un circuito de la vivienda según la tabla 1 de la
 * ITC-BT-25: P = n · Pa · Fs · Fu, con n las tomas o puntos del circuito.
 *  - C1, C2 y C5 (y sus adicionales C6, C7 y C12): n = puntos de la vivienda
 *    repartidos entre los circuitos de ese tipo.
 *  - C3, C4 y C10: n = número máximo de tomas del circuito en la tabla.
 *  - C8, C9 y C11: la tabla solo da la potencia máxima; se usa esa.
 * Devuelve `null` si el circuito no tiene datos de carga.
 */
export function circuitDesignLoad(
  circuit: Pick<CircuitRow, "code">,
  dwelling: DwellingCircuitsInput,
  circuits: ReadonlyArray<Pick<CircuitRow, "code" | "count">>,
): CircuitDesignLoad | null {
  const base = baseDwellingCircuit(circuit.code);
  const load = DWELLING_CIRCUIT_LOAD[base];
  if (!load) return null;
  if ("maxPowerW" in load) {
    return {
      powerW: load.maxPowerW,
      explanation: `Potencia máxima del circuito en la tabla 1 de la ITC-BT-25: ${formatCompact(load.maxPowerW)} W`,
    };
  }

  // Circuitos del mismo tipo (el básico más sus adicionales)
  const sameType = circuits
    .filter((candidate) => baseDwellingCircuit(candidate.code) === base)
    .reduce((sum, candidate) => sum + candidate.count, 0);
  const pointsByType: Partial<Record<DwellingCircuitCode, number>> = {
    C1: dwelling.lightPoints,
    C2: dwelling.generalSockets,
    C5: dwelling.wetSockets,
  };
  const total = pointsByType[base];
  const points =
    total !== undefined ? pointsPerCircuit(total, sameType) : (DWELLING_CIRCUITS[base].maxPoints ?? 1);
  const powerW = points * load.powerPerOutletW * load.simultaneity * load.utilisation;
  return {
    powerW,
    explanation: `${points} × ${formatCompact(load.powerPerOutletW)} W × ${formatCompact(load.simultaneity)} × ${formatCompact(load.utilisation)} = ${formatCompact(Math.round(powerW))} W (n · Pa · Fs · Fu, ITC-BT-25)`,
  };
}

/** Enlaces de un circuito de la vivienda a E1 y E2, con potencia, automático, circuito y sección puestos. */
export function circuitLinks(
  circuit: CircuitRow,
  dwelling: DwellingCircuitsInput,
  circuits: ReadonlyArray<CircuitRow>,
): { voltageDrop: string; section: string; load: CircuitDesignLoad } | null {
  const load = circuitDesignLoad(circuit, dwelling, circuits);
  if (!load) return null;
  const prefill: LinePrefill = {
    lineType: "singlePhase",
    powerW: load.powerW,
    sectionMm2: circuit.sectionMm2,
    stretch: "dwelling",
    breakerA: circuit.breakerA,
    circuit: circuit.code,
    origin: `Circuito ${circuit.code} · ${circuit.name}`,
  };
  const query = lineToQuery(prefill);
  return {
    voltageDrop: `${VOLTAGE_DROP_PATH}?${query}`,
    // En E2 la sección es lo que se busca: no se pasa
    section: `${CABLE_SECTION_PATH}?${lineToQuery({ ...prefill, sectionMm2: undefined })}`,
    load,
  };
}

// ---------------------------------------------------------------------------
// E4 → E5: equipos marcados en la previsión de una vivienda
// ---------------------------------------------------------------------------

const EQUIPMENT_KEYS = {
  electricHeating: "cal",
  airConditioning: "aa",
  dryer: "sec",
  automation: "dom",
  evCharging: "ve",
} as const;

/**
 * Dirección de E5 con los equipos marcados en la previsión. Las cantidades
 * (superficie, puntos de luz, tomas) la previsión no las pide: se mandan las
 * condiciones marcadas para que E5 avise de qué tiene que revisar.
 */
export function forecastToCircuitsQuery(checklist: GradeChecklist): string {
  const params = new URLSearchParams();
  const equipment = (Object.keys(EQUIPMENT_KEYS) as Array<keyof typeof EQUIPMENT_KEYS>)
    .filter((field) => checklist[field])
    .map((field) => EQUIPMENT_KEYS[field]);
  if (equipment.length > 0) params.set("eq", equipment.join(","));
  const counts = (
    [
      ["largeSurface", "sup"],
      ["manyLightPoints", "luz"],
      ["manyGeneralSockets", "tg"],
      ["manyWetSockets", "tbc"],
    ] as const
  )
    .filter(([field]) => checklist[field])
    .map(([, key]) => key);
  if (counts.length > 0) params.set("revisar", counts.join(","));
  params.set("de", "prevision");
  return params.toString();
}

/** Lo que E5 recibe de la previsión de cargas. */
export interface CircuitsPrefill {
  equipment: Pick<DwellingCircuitsInput, keyof typeof EQUIPMENT_KEYS>;
  /** Cantidades que en la previsión se marcaron como «más de lo normal». */
  review: Array<"sup" | "luz" | "tg" | "tbc">;
}

export function circuitsFromForecastQuery(search: string | URLSearchParams): CircuitsPrefill | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  if (params.get("de") !== "prevision") return null;
  const listed = new Set((params.get("eq") ?? "").split(",").filter(Boolean));
  const equipment = Object.fromEntries(
    (Object.keys(EQUIPMENT_KEYS) as Array<keyof typeof EQUIPMENT_KEYS>).map((field) => [
      field,
      listed.has(EQUIPMENT_KEYS[field]),
    ]),
  ) as CircuitsPrefill["equipment"];
  const allowed = ["sup", "luz", "tg", "tbc"] as const;
  const review = (params.get("revisar") ?? "")
    .split(",")
    .filter((key): key is (typeof allowed)[number] => (allowed as readonly string[]).includes(key));
  return { equipment, review };
}

// ---------------------------------------------------------------------------
// E4 → E1 / E2: derivación individual o línea general de alimentación
// ---------------------------------------------------------------------------

/** Derivación individual de una vivienda con la potencia prevista. */
export function dwellingFeederLinks(powerW: number): { voltageDrop: string; section: string } {
  const query = lineToQuery({
    lineType: "singlePhase",
    powerW,
    stretch: "diConcentrated",
    origin: "Derivación individual de la previsión de cargas",
  });
  return { voltageDrop: `${VOLTAGE_DROP_PATH}?${query}`, section: `${CABLE_SECTION_PATH}?${query}` };
}

/** Derivación individual trifásica de un solo local, oficina o nave. */
export function premisesFeederLinks(powerW: number): { voltageDrop: string; section: string } {
  const query = lineToQuery({
    lineType: "threePhase",
    powerW,
    stretch: "diSingleUser",
    origin: "Derivación individual de la previsión de cargas",
  });
  return { voltageDrop: `${VOLTAGE_DROP_PATH}?${query}`, section: `${CABLE_SECTION_PATH}?${query}` };
}

/** Línea general de alimentación del edificio con la carga total. */
export function buildingFeederLinks(totalW: number): { voltageDrop: string; section: string } {
  const query = lineToQuery({
    lineType: "threePhase",
    powerW: totalW,
    stretch: "lgaConcentrated",
    origin: "Línea general de alimentación de la previsión de cargas",
  });
  return { voltageDrop: `${VOLTAGE_DROP_PATH}?${query}`, section: `${CABLE_SECTION_PATH}?${query}` };
}
