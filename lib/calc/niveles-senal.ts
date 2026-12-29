// T1 · Niveles de señal en tomas de la red de RTV (ICT, RD 346/2011).
//
// La red se describe planta a planta, empezando por la más cercana a la
// cabecera. En cada planta hay un derivador en la red de distribución, un
// tramo de cable hasta el PAU de la vivienda y, desde el PAU, la red interior
// en estrella hasta las tomas.
//
//   Nivel en toma = nivel de cabecera − suma de atenuaciones del camino
//
//   Camino hasta una toma de la planta k:
//     · otras pérdidas a la salida de la cabecera (mezclador, distribuidor...)
//     · cable: tramos de la red de distribución hasta la planta k
//              + derivador → PAU + PAU → toma, por la atenuación a cada frecuencia
//     · pérdida de paso de los derivadores de las plantas anteriores
//     · pérdida de derivación del derivador de la planta k
//     · pérdida del PAU y su distribuidor, y pérdida de la toma
//
// Se calcula a dos frecuencias (la más baja y la más alta de la banda) y, en
// cada planta, para la toma más cercana y la más lejana al PAU. El rango
// admisible en toma sale de /lib/normativa/ict.ts.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { RTV_HEADEND } from "@/lib/normativa/ict-rtv";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { LIMIT_TOLERANCE, nonNegativeNumber, positiveNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const floorSchema = z
  .object({
    /** Nombre de la planta: "Planta 3". */
    name: z.string().trim().min(1).max(40),
    /** Cable de la red de distribución desde el elemento anterior hasta el derivador de esta planta, en m. */
    trunkLengthM: nonNegativeNumber,
    /** Pérdida de derivación del derivador, en dB. */
    tapLossDb: nonNegativeNumber,
    /** Pérdida de paso (inserción) del derivador hacia las plantas siguientes, en dB. */
    throughLossDb: nonNegativeNumber,
    /** Cable desde el derivador hasta el PAU de la vivienda, en m. */
    dropLengthM: nonNegativeNumber,
    /** Pérdida del PAU y de su distribuidor, en dB. */
    pauLossDb: nonNegativeNumber,
    /** Cable desde el PAU hasta la toma más cercana, en m. */
    nearestOutletM: nonNegativeNumber,
    /** Cable desde el PAU hasta la toma más lejana, en m. */
    farthestOutletM: nonNegativeNumber,
    /** Pérdida de la toma, en dB. */
    outletLossDb: nonNegativeNumber,
  })
  .refine((floor) => floor.farthestOutletM >= floor.nearestOutletM, {
    message: "La toma más lejana no puede estar más cerca que la más cercana.",
    path: ["farthestOutletM"],
  });

export const MAX_FLOORS = 40;

export const signalLevelsInputSchema = z
  .object({
    /** Nivel de salida de la cabecera a cada frecuencia, en dBµV. */
    headLevelLowDbuv: z.number().finite(),
    headLevelHighDbuv: z.number().finite(),
    /** Frecuencias de cálculo, en MHz: la más baja y la más alta de la banda. */
    lowFrequencyMhz: positiveNumber,
    highFrequencyMhz: positiveNumber,
    /** Atenuación del cable a cada frecuencia, en dB por cada 100 m. */
    cableLossLowDbPer100m: nonNegativeNumber,
    cableLossHighDbPer100m: nonNegativeNumber,
    /** Otras pérdidas entre la cabecera y el primer derivador (mezclador, distribuidor...), en dB. */
    extraLossDb: nonNegativeNumber,
    /** Plantas, de la más cercana a la cabecera a la más lejana. */
    floors: z.array(floorSchema).min(1).max(MAX_FLOORS),
  })
  .refine((input) => input.highFrequencyMhz > input.lowFrequencyMhz, {
    message: "La frecuencia alta tiene que ser mayor que la baja.",
    path: ["highFrequencyMhz"],
  });

export type FloorInput = z.infer<typeof floorSchema>;
export type SignalLevelsInput = z.infer<typeof signalLevelsInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export type OutletPosition = "nearest" | "farthest";
export type FrequencyBand = "low" | "high";

/** Desglose de las atenuaciones del camino hasta una toma, a una frecuencia. */
export interface PathLoss {
  cableLengthM: number;
  cableLossDb: number;
  throughLossDb: number;
  tapLossDb: number;
  pauLossDb: number;
  outletLossDb: number;
  extraLossDb: number;
  totalDb: number;
}

export interface OutletLevel {
  floorIndex: number;
  floorName: string;
  position: OutletPosition;
  /** Nivel a la frecuencia baja y a la alta, en dBµV. */
  lowDbuv: number;
  highDbuv: number;
  status: ComplianceStatus;
}

/** Una toma concreta a una frecuencia concreta (para señalar la mejor y la peor). */
export interface ExtremeOutlet {
  floorIndex: number;
  floorName: string;
  position: OutletPosition;
  band: FrequencyBand;
  levelDbuv: number;
}

/** Propuesta de ajuste de la red. */
export type Adjustment =
  /** Todas las tomas están dentro del rango. Márgenes hasta cada extremo, en dB. */
  | { kind: "none"; marginToMinDb: number; marginToMaxDb: number }
  /** Se arregla subiendo o bajando la salida de la cabecera entre `minShiftDb` y `maxShiftDb`. */
  | { kind: "shift"; minShiftDb: number; maxShiftDb: number; suggestedShiftDb: number }
  /** La diferencia entre tomas no cabe en el rango: hay que cambiar derivadores. */
  | { kind: "rebalance"; excessDb: number }
  /** Para que lleguen todas, la cabecera tendría que pasar `excessDb` de su nivel máximo: hay que cambiar derivadores. */
  | { kind: "headMax"; excessDb: number };

export interface SignalLevelsResult extends CalcResult {
  /** Dos filas por planta: la toma más cercana al PAU y la más lejana. */
  outlets: OutletLevel[];
  /** Toma con menos nivel (más desfavorable) y con más nivel (más favorable). */
  worst: ExtremeOutlet;
  best: ExtremeOutlet;
  /** Diferencia entre la toma más favorable y la más desfavorable, en dB. */
  spreadDb: number;
  /** Rango admisible en toma, en dBµV. */
  range: { min: number; max: number };
  adjustment: Adjustment;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/** Con menos de este margen hasta un extremo del rango, la toma se marca en ámbar ("al límite"). */
export const NEAR_EDGE_DB = 1;

/** Desde esta frecuencia, en MHz, la salida de la cabecera es de la banda de satélite (FI). */
const SATELLITE_FROM_MHZ = 950;

/** Nivel máximo de salida de la cabecera a una frecuencia, en dBµV, con señales digitales (Anexo I, apdo. 4.3). */
export function maxHeadLevelDbuv(frequencyMhz: number): number {
  return frequencyMhz >= SATELLITE_FROM_MHZ ? RTV_HEADEND.maxOutputDbuv.satellite : RTV_HEADEND.maxOutputDbuv.digital;
}

/** El ajuste de cabecera que se propone se redondea a este paso, en dB. */
const SHIFT_STEP_DB = 0.5;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Atenuaciones del camino hasta una toma de la planta `floorIndex`, a una frecuencia. */
export function pathLoss(input: SignalLevelsInput, floorIndex: number, position: OutletPosition, band: FrequencyBand): PathLoss {
  const floor = input.floors[floorIndex];
  const previous = input.floors.slice(0, floorIndex);
  const cableLossPer100m = band === "low" ? input.cableLossLowDbPer100m : input.cableLossHighDbPer100m;

  const trunkM = input.floors.slice(0, floorIndex + 1).reduce((sum, item) => sum + item.trunkLengthM, 0);
  const outletM = position === "nearest" ? floor.nearestOutletM : floor.farthestOutletM;
  const cableLengthM = trunkM + floor.dropLengthM + outletM;
  const cableLossDb = (cableLengthM * cableLossPer100m) / 100;
  const throughLossDb = previous.reduce((sum, item) => sum + item.throughLossDb, 0);

  const totalDb =
    input.extraLossDb + cableLossDb + throughLossDb + floor.tapLossDb + floor.pauLossDb + floor.outletLossDb;

  return {
    cableLengthM,
    cableLossDb,
    throughLossDb,
    tapLossDb: floor.tapLossDb,
    pauLossDb: floor.pauLossDb,
    outletLossDb: floor.outletLossDb,
    extraLossDb: input.extraLossDb,
    totalDb,
  };
}

function levelStatus(levels: number[], range: { min: number; max: number }): ComplianceStatus {
  const lowest = Math.min(...levels);
  const highest = Math.max(...levels);
  if (lowest < range.min - LIMIT_TOLERANCE || highest > range.max + LIMIT_TOLERANCE) return "no-cumple";
  if (lowest < range.min + NEAR_EDGE_DB || highest > range.max - NEAR_EDGE_DB) return "limite";
  return "cumple";
}

const positionNames: Record<OutletPosition, string> = { nearest: "toma más cercana", farthest: "toma más lejana" };
const signedDb = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatCompact(Math.abs(value), 1)} dB`;

/**
 * Calcula el nivel de señal en las tomas de la red.
 * Los datos deben haber pasado antes por `signalLevelsInputSchema`.
 */
export function calculateSignalLevels(input: SignalLevelsInput): SignalLevelsResult {
  const range = { min: RTV_OUTLET_LEVEL_DBUV.min, max: RTV_OUTLET_LEVEL_DBUV.max };
  const headLevel = { low: input.headLevelLowDbuv, high: input.headLevelHighDbuv };

  const outlets: OutletLevel[] = [];
  /** Cada toma a cada frecuencia, para buscar la mejor y la peor. */
  const candidates: ExtremeOutlet[] = [];

  input.floors.forEach((floor, floorIndex) => {
    for (const position of ["nearest", "farthest"] as const) {
      const lowDbuv = headLevel.low - pathLoss(input, floorIndex, position, "low").totalDb;
      const highDbuv = headLevel.high - pathLoss(input, floorIndex, position, "high").totalDb;
      outlets.push({
        floorIndex,
        floorName: floor.name,
        position,
        lowDbuv,
        highDbuv,
        status: levelStatus([lowDbuv, highDbuv], range),
      });
      candidates.push(
        { floorIndex, floorName: floor.name, position, band: "low", levelDbuv: lowDbuv },
        { floorIndex, floorName: floor.name, position, band: "high", levelDbuv: highDbuv },
      );
    }
  });

  // El esquema garantiza al menos una planta, así que siempre hay mejor y peor toma.
  // A igualdad de nivel se queda la primera que aparece (la más cercana a la cabecera).
  const worstOutlet = candidates.reduce((worst, item) => (item.levelDbuv < worst.levelDbuv ? item : worst));
  const bestOutlet = candidates.reduce((best, item) => (item.levelDbuv > best.levelDbuv ? item : best));
  const spreadDb = bestOutlet.levelDbuv - worstOutlet.levelDbuv;
  const status = levelStatus([worstOutlet.levelDbuv, bestOutlet.levelDbuv], range);

  // ----- Propuesta de ajuste -----
  const minShiftDb = range.min - worstOutlet.levelDbuv; // lo que hay que subir para que la peor llegue al mínimo
  const maxOutletShiftDb = range.max - bestOutlet.levelDbuv; // lo que se puede subir sin que la mejor pase del máximo
  // ...y sin que la salida de la cabecera pase del suyo
  const headRoomDb = Math.min(maxHeadLevelDbuv(input.lowFrequencyMhz) - headLevel.low, maxHeadLevelDbuv(input.highFrequencyMhz) - headLevel.high);
  const maxShiftDb = Math.min(maxOutletShiftDb, headRoomDb);
  let adjustment: Adjustment;
  if (status !== "no-cumple") {
    adjustment = { kind: "none", marginToMinDb: -minShiftDb, marginToMaxDb: maxOutletShiftDb };
  } else if (minShiftDb <= maxShiftDb + LIMIT_TOLERANCE) {
    // Se propone dejar las tomas centradas en el rango, redondeando a pasos de 0,5 dB.
    const centered = (minShiftDb + maxShiftDb) / 2;
    const rounded = Math.round(centered / SHIFT_STEP_DB) * SHIFT_STEP_DB;
    const suggestedShiftDb = Math.min(Math.max(rounded, minShiftDb), maxShiftDb);
    adjustment = { kind: "shift", minShiftDb, maxShiftDb, suggestedShiftDb };
  } else if (minShiftDb <= maxOutletShiftDb + LIMIT_TOLERANCE) {
    adjustment = { kind: "headMax", excessDb: minShiftDb - headRoomDb };
  } else {
    adjustment = { kind: "rebalance", excessDb: spreadDb - (range.max - range.min) };
  }

  // ----- Paso a paso: el camino completo de la toma más desfavorable y el de la más favorable -----
  const frequencyOf = (band: FrequencyBand) => (band === "low" ? input.lowFrequencyMhz : input.highFrequencyMhz);
  const cableLossOf = (band: FrequencyBand) => (band === "low" ? input.cableLossLowDbPer100m : input.cableLossHighDbPer100m);
  const describe = (outlet: ExtremeOutlet) =>
    `${outlet.floorName}, ${positionNames[outlet.position]}, a ${formatCompact(frequencyOf(outlet.band))} MHz`;

  const steps: CalcStep[] = [];
  for (const [title, outlet] of [["Toma más desfavorable", worstOutlet], ["Toma más favorable", bestOutlet]] as const) {
    const loss = pathLoss(input, outlet.floorIndex, outlet.position, outlet.band);
    steps.push(
      {
        title: `${title}: ${describe(outlet)}. Atenuación del cable`,
        formula: "A cable = metros de cable · atenuación / 100",
        substitution: `A cable = ${formatCompact(loss.cableLengthM, 1)} · ${formatCompact(cableLossOf(outlet.band))} / 100`,
        result: `${formatNumber(loss.cableLossDb, 2)} dB`,
      },
      {
        title: `${title}: suma de atenuaciones del camino`,
        formula: "A = cable + pasos anteriores + derivación + PAU + toma + otras",
        substitution: `A = ${formatNumber(loss.cableLossDb, 2)} + ${formatCompact(loss.throughLossDb)} + ${formatCompact(loss.tapLossDb)} + ${formatCompact(loss.pauLossDb)} + ${formatCompact(loss.outletLossDb)} + ${formatCompact(loss.extraLossDb)}`,
        result: `${formatNumber(loss.totalDb, 2)} dB`,
      },
      {
        title: `${title}: nivel en la toma`,
        formula: "Nivel = nivel de cabecera − A",
        substitution: `Nivel = ${formatCompact(headLevel[outlet.band], 1)} − ${formatNumber(loss.totalDb, 2)}`,
        result: `${formatNumber(outlet.levelDbuv, 2)} dBµV`,
      },
    );
  }
  steps.push({
    title: "Comparación con el rango admisible en toma (RD 346/2011)",
    formula: `${range.min} dBµV ≤ nivel ≤ ${range.max} dBµV en todas las tomas`,
    substitution: `Niveles entre ${formatNumber(worstOutlet.levelDbuv, 1)} y ${formatNumber(bestOutlet.levelDbuv, 1)} dBµV`,
    result: status === "no-cumple" ? "NO CUMPLE" : "CUMPLE",
  });
  if (adjustment.kind === "shift") {
    steps.push({
      title: "Ajuste de la salida de la cabecera",
      formula: `${range.min} − nivel mínimo ≤ ajuste ≤ ${range.max} − nivel máximo`,
      substitution: `${signedDb(adjustment.minShiftDb)} ≤ ajuste ≤ ${signedDb(adjustment.maxShiftDb)}`,
      result: signedDb(adjustment.suggestedShiftDb),
    });
  }

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (Math.max(headLevel.low, headLevel.high) > 125 || Math.min(headLevel.low, headLevel.high) < 60) {
    warnings.push({
      code: "head-level-unusual",
      message: "El nivel de salida de la cabecera es poco habitual. Comprueba que está en dBµV.",
    });
  }
  if (headRoomDb < -LIMIT_TOLERANCE) {
    const { digital, satellite } = RTV_HEADEND.maxOutputDbuv;
    warnings.push({
      code: "head-level-above-max",
      message: `La salida de la cabecera pasa del máximo del reglamento: ${digital} dBµV con señales digitales hasta 862 MHz y ${satellite} dBµV en satélite (RD 346/2011, Anexo I, apdo. 4.3). Baja el nivel y, si entonces no llega a alguna toma, cambia derivadores.`,
    });
  }
  if (input.cableLossHighDbPer100m < input.cableLossLowDbPer100m) {
    warnings.push({
      code: "cable-loss-inverted",
      message: "El cable atenúa más a la frecuencia alta que a la baja. Revisa si los dos valores están cambiados.",
    });
  }
  if (Math.max(input.cableLossLowDbPer100m, input.cableLossHighDbPer100m) > 60) {
    warnings.push({
      code: "cable-loss-very-high",
      message: "Más de 60 dB por cada 100 m es una atenuación muy alta para un cable coaxial en esta banda. Revisa el dato del catálogo.",
    });
  }
  if (input.floors.some((floor, index) => index < input.floors.length - 1 && floor.throughLossDb === 0)) {
    warnings.push({
      code: "through-loss-zero",
      message: "Hay un derivador intermedio con pérdida de paso 0 dB. Todo derivador con salida hacia otras plantas tiene alguna pérdida de paso.",
    });
  }

  return {
    label: "Toma más desfavorable",
    value: worstOutlet.levelDbuv,
    unit: "dBµV",
    decimals: 1,
    status,
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    outlets,
    worst: worstOutlet,
    best: bestOutlet,
    spreadDb,
    range,
    adjustment,
  };
}
