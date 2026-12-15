// E2 · Sección de cable (REBT, ITC-BT-19; intensidades admisibles de su tabla 1).
//
// Pasos del cálculo:
//   1. Intensidad de cálculo Ib a partir de la potencia (o la intensidad dada).
//   2. Sección por intensidad admisible: la menor cuya Iz, corregida por
//      temperatura ambiente y agrupamiento, es mayor o igual que Ib.
//   3. Sección por caída de tensión: la menor que no supera el límite del tramo.
//   4. Se elige la mayor de las dos.
//   5. Protección: el menor calibre normalizado que cumple Ib ≤ In ≤ Iz.
//      Si no cabe ninguno, se sube de sección hasta que quepa.
//   6. Sección mínima del conductor de protección (ITC-BT-18).
//
// Las tablas de intensidades admisibles NO están en el código de cálculo: se
// reciben como dato (`AmpacityData`). La web usa las de
// /lib/normativa/intensidades.ts (tabla 1 de la ITC-BT-19); parte de los tests
// usa unas inventadas.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import type { AmpacityData, AmpacityTable, InstallationMethod, LoadedConductors } from "@/lib/normativa/intensidades";
import {
  NOMINAL_VOLTAGE,
  PROTECTIVE_CONDUCTOR,
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_SECTIONS_MM2,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { calculateVoltageDrop, type VoltageDropInput } from "./caida-tension";
import { LIMIT_TOLERANCE, positiveNumber, powerFactorNumber, SQRT3 } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const stretchKeys = Object.keys(VOLTAGE_DROP_LIMITS) as [InstallationStretch, ...InstallationStretch[]];

export const INSTALLATION_METHODS = ["A1", "A2", "B1", "B2", "C", "D1", "D2", "E", "F", "G"] as const satisfies ReadonlyArray<InstallationMethod>;

export const cableSectionInputSchema = z.object({
  lineType: z.enum(["singlePhase", "threePhase"]),
  /** La carga se da como potencia activa o como intensidad. */
  load: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("power"), powerW: positiveNumber }),
    z.object({ kind: z.literal("current"), currentA: positiveNumber }),
  ]),
  powerFactor: powerFactorNumber,
  /** Longitud de la línea en metros (solo ida). */
  lengthM: positiveNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
  stretch: z.enum(stretchKeys),
  /** Método de instalación de referencia de la norma. */
  method: z.enum(INSTALLATION_METHODS),
  /** Temperatura ambiente en °C. `null` = la de referencia de la tabla (factor 1). */
  ambientC: z.number().finite().nullable(),
  /** Número de circuitos agrupados, contando este (1 = sin agrupamiento). */
  groupedCircuits: z.number().int().min(1),
});

export type CableSectionInput = z.infer<typeof cableSectionInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Qué criterio ha decidido la sección. */
export type GoverningCriterion = "ampacity" | "voltageDrop" | "both" | "protection";

export const GOVERNING_NAMES: Record<GoverningCriterion, string> = {
  ampacity: "Intensidad admisible",
  voltageDrop: "Caída de tensión",
  both: "Los dos criterios coinciden",
  protection: "Protección (Ib ≤ In ≤ Iz)",
};

export interface CableSectionResult extends CalcResult {
  /** Intensidad de cálculo Ib, en amperios. */
  designCurrentA: number;
  /** Conductores cargados que se han considerado (2 en monofásica, 3 en trifásica). */
  loadedConductors: LoadedConductors;
  temperatureFactor: number;
  groupingFactor: number;
  /** Producto de los dos factores de corrección. */
  correctionFactor: number;
  sectionByAmpacityMm2: number;
  sectionByVoltageDropMm2: number;
  /** Sección elegida, en mm² (igual que `value`). */
  sectionMm2: number;
  governing: GoverningCriterion;
  /** Intensidad admisible de la tabla para la sección elegida, en amperios. */
  tableAmpacityA: number;
  /** Intensidad admisible ya corregida (Iz), en amperios. */
  correctedAmpacityA: number;
  /** Calibre del interruptor automático, en amperios. `null` si no hay ninguno normalizado que cumpla. */
  breakerA: number | null;
  /** Sección mínima del conductor de protección, en mm². */
  protectiveConductorMm2: number;
  /** Caída de tensión con la sección elegida, en %. */
  voltageDropPercent: number;
  voltageDropLimitPercent: number;
  /** Tabla de la norma de la que salen las intensidades. */
  tableReference: string;
}

export type CableSectionFailure =
  | "missing-table"
  | "missing-temperature-factor"
  | "missing-grouping-factor"
  | "no-section-by-ampacity"
  | "no-section-by-voltage-drop";

/** El cálculo puede no tener solución (falta una tabla, o ninguna sección vale). */
export type CableSectionOutcome =
  | { ok: true; result: CableSectionResult }
  | { ok: false; code: CableSectionFailure; message: string };

// ---------------------------------------------------------------------------
// Piezas del cálculo
// ---------------------------------------------------------------------------

/** Intensidad de cálculo: la dada, o la que sale de la potencia. */
export function designCurrent(input: Pick<CableSectionInput, "lineType" | "load" | "powerFactor">): number {
  if (input.load.kind === "current") return input.load.currentA;
  const k = input.lineType === "singlePhase" ? 1 : SQRT3;
  return input.load.powerW / (k * NOMINAL_VOLTAGE[input.lineType] * input.powerFactor);
}

/** Sección mínima del conductor de protección según la de fase (ITC-BT-18, tabla 2). */
export function protectiveConductorSection(phaseSectionMm2: number): number {
  if (phaseSectionMm2 <= PROTECTIVE_CONDUCTOR.sameUpToMm2) return phaseSectionMm2;
  if (phaseSectionMm2 <= PROTECTIVE_CONDUCTOR.fixedUpToMm2) return PROTECTIVE_CONDUCTOR.fixedSectionMm2;
  const half = phaseSectionMm2 * PROTECTIVE_CONDUCTOR.ratioAbove;
  // Si la mitad no es una sección normalizada, se toma la normalizada superior más próxima.
  return STANDARD_SECTIONS_MM2.find((section) => section >= half * (1 - LIMIT_TOLERANCE)) ?? half;
}

/** Menor calibre normalizado con Ib ≤ In ≤ Iz, o `null` si no hay ninguno. */
export function selectBreaker(designCurrentA: number, ampacityA: number): number | null {
  const rating = STANDARD_BREAKER_RATINGS_A.find((candidate) => candidate >= designCurrentA * (1 - LIMIT_TOLERANCE));
  if (rating === undefined || rating > ampacityA * (1 + LIMIT_TOLERANCE)) return null;
  return rating;
}

const materialNames = { copper: "cobre", aluminium: "aluminio" } as const;

function findTable(data: AmpacityData, input: CableSectionInput, loadedConductors: LoadedConductors): AmpacityTable | undefined {
  return data.tables.find(
    (table) =>
      table.method === input.method &&
      table.material === input.material &&
      table.insulation === input.insulation &&
      table.loadedConductors === loadedConductors &&
      table.rows.length > 0,
  );
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/**
 * Calcula la sección de un cable.
 * Los datos deben haber pasado antes por `cableSectionInputSchema`.
 * `data` son las tablas de intensidades admisibles y sus factores de corrección.
 */
export function calculateCableSection(input: CableSectionInput, data: AmpacityData): CableSectionOutcome {
  const isSinglePhase = input.lineType === "singlePhase";
  const loadedConductors: LoadedConductors = isSinglePhase ? 2 : 3;
  const voltageV = NOMINAL_VOLTAGE[input.lineType];
  const limit = VOLTAGE_DROP_LIMITS[input.stretch];

  // ----- Tabla y factores de corrección -----
  const table = findTable(data, input, loadedConductors);
  if (!table) {
    const anyForMaterial = data.tables.some((candidate) => candidate.material === input.material && candidate.rows.length > 0);
    return {
      ok: false,
      code: "missing-table",
      message: anyForMaterial
        ? `No hay tabla de intensidades admisibles cargada para el método ${input.method} con ${materialNames[input.material]}, aislamiento ${input.insulation} y ${loadedConductors} conductores cargados.`
        : `No hay intensidades admisibles cargadas para conductores de ${materialNames[input.material]}.`,
    };
  }
  const rows = [...table.rows].sort((a, b) => a.sectionMm2 - b.sectionMm2);

  let temperatureFactor = 1;
  if (input.ambientC !== null) {
    const row = data.temperatureFactors[input.insulation].find((candidate) => candidate.ambientC === input.ambientC);
    if (!row) {
      return {
        ok: false,
        code: "missing-temperature-factor",
        message: `No hay factor de corrección cargado para ${formatCompact(input.ambientC)} °C con aislamiento ${input.insulation}.`,
      };
    }
    temperatureFactor = row.factor;
  }

  let groupingFactor = 1;
  if (input.groupedCircuits > 1) {
    const row = data.groupingFactors.find((candidate) => candidate.circuits === input.groupedCircuits);
    if (!row) {
      return {
        ok: false,
        code: "missing-grouping-factor",
        message: `No hay factor de corrección cargado para ${input.groupedCircuits} circuitos agrupados.`,
      };
    }
    groupingFactor = row.factor;
  }
  const correctionFactor = temperatureFactor * groupingFactor;

  // ----- 1. Intensidad de cálculo -----
  const designCurrentA = designCurrent(input);

  // ----- 2. Sección por intensidad admisible -----
  const ampacityIndex = rows.findIndex((row) => row.ampacityA * correctionFactor >= designCurrentA * (1 - LIMIT_TOLERANCE));
  if (ampacityIndex === -1) {
    const largest = rows[rows.length - 1];
    return {
      ok: false,
      code: "no-section-by-ampacity",
      message: `Ninguna sección de la tabla admite ${formatNumber(designCurrentA, 1)} A: la mayor (${formatCompact(largest.sectionMm2)} mm²) admite ${formatNumber(largest.ampacityA * correctionFactor, 1)} A con los factores de corrección. Reparte la carga en varias líneas o cambia el método de instalación.`,
    };
  }

  // ----- 3. Sección por caída de tensión (misma fórmula que la calculadora E1) -----
  const dropInput = (sectionMm2: number): VoltageDropInput => ({
    lineType: input.lineType,
    load:
      input.load.kind === "power"
        ? { kind: "power", powerW: input.load.powerW }
        : { kind: "current", currentA: input.load.currentA, powerFactor: input.powerFactor },
    lengthM: input.lengthM,
    sectionMm2,
    material: input.material,
    insulation: input.insulation,
    stretch: input.stretch,
  });
  const drops = rows.map((row) => calculateVoltageDrop(dropInput(row.sectionMm2)));
  const dropIndex = drops.findIndex((drop) => drop.compliant);
  if (dropIndex === -1) {
    const largest = rows[rows.length - 1];
    return {
      ok: false,
      code: "no-section-by-voltage-drop",
      message: `Ninguna sección de la tabla cumple el límite de caída de tensión del ${formatCompact(limit.percent)} %: con ${formatCompact(largest.sectionMm2)} mm² queda en el ${formatNumber(drops[drops.length - 1].dropPercent, 2)} %. Revisa la longitud y la carga, o reparte la carga en varias líneas.`,
    };
  }

  // ----- 4. La mayor de las dos -----
  let chosenIndex = Math.max(ampacityIndex, dropIndex);
  let governing: GoverningCriterion =
    ampacityIndex > dropIndex ? "ampacity" : dropIndex > ampacityIndex ? "voltageDrop" : "both";

  // ----- 5. Protección: Ib ≤ In ≤ Iz (si no cabe, se sube de sección) -----
  let breakerA: number | null = null;
  for (let index = chosenIndex; index < rows.length; index += 1) {
    const candidate = selectBreaker(designCurrentA, rows[index].ampacityA * correctionFactor);
    if (candidate !== null) {
      breakerA = candidate;
      if (index > chosenIndex) {
        chosenIndex = index;
        governing = "protection";
      }
      break;
    }
  }

  const chosen = rows[chosenIndex];
  const sectionMm2 = chosen.sectionMm2;
  const tableAmpacityA = chosen.ampacityA;
  const correctedAmpacityA = tableAmpacityA * correctionFactor;
  const chosenDrop = drops[chosenIndex];
  const protectiveConductorMm2 = protectiveConductorSection(sectionMm2);
  const byAmpacity = rows[ampacityIndex];
  const byDrop = rows[dropIndex];

  // ----- Paso a paso -----
  const ib = formatNumber(designCurrentA, 2);
  const mm2 = (value: number) => `${formatCompact(value)} mm²`;
  const steps: CalcStep[] = [];

  if (input.load.kind === "power") {
    steps.push({
      title: `Intensidad de cálculo (${isSinglePhase ? "monofásica" : "trifásica"})`,
      formula: isSinglePhase ? "Ib = P / (U · cos φ)" : "Ib = P / (√3 · U · cos φ)",
      substitution: isSinglePhase
        ? `Ib = ${formatCompact(input.load.powerW, 1)} / (${voltageV} · ${formatCompact(input.powerFactor)})`
        : `Ib = ${formatCompact(input.load.powerW, 1)} / (1,732 · ${voltageV} · ${formatCompact(input.powerFactor)})`,
      result: `${ib} A`,
    });
  } else {
    steps.push({
      title: "Intensidad de cálculo",
      formula: "Ib = intensidad de la carga",
      substitution: "Dato introducido",
      result: `${ib} A`,
    });
  }

  steps.push({
    title: "Factores de corrección",
    formula: "k = k temperatura · k agrupamiento",
    substitution: `k = ${formatCompact(temperatureFactor)} · ${formatCompact(groupingFactor)}`,
    result: formatCompact(correctionFactor, 4),
  });

  steps.push({
    title: `Sección por intensidad admisible (método ${input.method}, ${loadedConductors} conductores cargados)`,
    formula: "Menor sección con Iz = I tabla · k ≥ Ib",
    substitution: `${mm2(byAmpacity.sectionMm2)}: Iz = ${formatCompact(byAmpacity.ampacityA, 1)} · ${formatCompact(correctionFactor, 4)} = ${formatNumber(byAmpacity.ampacityA * correctionFactor, 1)} A ≥ ${ib} A`,
    result: mm2(byAmpacity.sectionMm2),
  });

  steps.push({
    title: `Sección por caída de tensión (límite ${formatCompact(limit.percent)} %, ${limit.reference})`,
    formula: "Menor sección con e (%) ≤ límite",
    substitution: `${mm2(byDrop.sectionMm2)}: e = ${formatNumber(drops[dropIndex].dropPercent, 2)} % ≤ ${formatCompact(limit.percent)} %`,
    result: mm2(byDrop.sectionMm2),
  });

  steps.push({
    title: "Sección por los dos criterios",
    formula: "La mayor de las dos",
    substitution: `máx(${formatCompact(byAmpacity.sectionMm2)}; ${formatCompact(byDrop.sectionMm2)})`,
    result: mm2(rows[Math.max(ampacityIndex, dropIndex)].sectionMm2),
  });

  if (breakerA !== null) {
    steps.push({
      title:
        governing === "protection"
          ? "Protección: se sube de sección para que quepa un calibre normalizado"
          : "Protección: interruptor automático",
      formula: "Ib ≤ In ≤ Iz",
      substitution: `${ib} A ≤ ${breakerA} A ≤ ${formatNumber(correctedAmpacityA, 1)} A (con ${mm2(sectionMm2)})`,
      result: `${breakerA} A`,
    });
  }

  steps.push({
    title: "Conductor de protección (ITC-BT-18)",
    formula: `S ≤ ${PROTECTIVE_CONDUCTOR.sameUpToMm2}: igual · hasta ${PROTECTIVE_CONDUCTOR.fixedUpToMm2}: ${PROTECTIVE_CONDUCTOR.fixedSectionMm2} mm² · mayor: S / 2`,
    substitution: `Fase de ${mm2(sectionMm2)}`,
    result: mm2(protectiveConductorMm2),
  });

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (breakerA === null) {
    const largestBreaker = STANDARD_BREAKER_RATINGS_A[STANDARD_BREAKER_RATINGS_A.length - 1];
    warnings.push({
      code: "no-standard-breaker",
      message:
        designCurrentA > largestBreaker
          ? `La intensidad supera el mayor calibre de la lista (${largestBreaker} A). La protección hay que elegirla aparte, con un interruptor regulable.`
          : "No hay un calibre normalizado que cumpla Ib ≤ In ≤ Iz con ninguna sección de la tabla. La protección hay que estudiarla aparte.",
    });
  }
  if (input.lengthM > 1000) {
    warnings.push({
      code: "length-very-long",
      message: `Una línea de ${formatCompact(input.lengthM)} m es muy larga para baja tensión. Comprueba que la longitud está en metros.`,
    });
  }
  if (input.powerFactor < 0.5) {
    warnings.push({
      code: "power-factor-very-low",
      message: "Un cos φ por debajo de 0,5 es muy bajo. Comprueba el dato de la placa.",
    });
  }
  for (const note of table.notes ?? []) {
    warnings.push({ code: "table-note", message: note });
  }

  return {
    ok: true,
    result: {
      label: "Sección del cable",
      value: sectionMm2,
      unit: "mm²",
      decimals: 1,
      compactValue: true,
      status: "cumple",
      steps,
      warnings,
      normativeVersion: NORMATIVE_VERSION,
      designCurrentA,
      loadedConductors,
      temperatureFactor,
      groupingFactor,
      correctionFactor,
      sectionByAmpacityMm2: byAmpacity.sectionMm2,
      sectionByVoltageDropMm2: byDrop.sectionMm2,
      sectionMm2,
      governing,
      tableAmpacityA,
      correctedAmpacityA,
      breakerA,
      protectiveConductorMm2,
      voltageDropPercent: chosenDrop.dropPercent,
      voltageDropLimitPercent: limit.percent,
      tableReference: table.reference,
    },
  };
}
