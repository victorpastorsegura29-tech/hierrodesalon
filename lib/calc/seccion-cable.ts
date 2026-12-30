// E2 · Sección de cable (REBT, ITC-BT-19 y, si va enterrado, ITC-BT-07).
//
// Pasos del cálculo:
//   1. Intensidad de cálculo Ib a partir de la potencia (o la intensidad dada).
//      Con lámparas de descarga, 1,8 veces su potencia (ITC-BT-44). Para elegir
//      el cable de un motor, el 125 % de su intensidad (ITC-BT-47).
//   2. Sección por intensidad admisible: la menor cuya Iz, corregida por
//      temperatura, agrupamiento y terreno, es mayor o igual que esa intensidad.
//   3. Sección por caída de tensión: la menor que no supera el límite del tramo.
//      En una vivienda, la caída se calcula con la intensidad nominal del
//      automático y no con la de la carga (ITC-BT-25, apdo. 3).
//   4. Mínimo fijo del tramo: ITC-BT-14 en la LGA e ITC-BT-15 en la derivación
//      individual.
//   5. Se elige la mayor de las tres.
//   6. Protección: el menor calibre normalizado que cumple Ib ≤ In ≤ Iz (en la
//      LGA, un fusible, con 1,60 · In ≤ 1,45 · Iz). Si no cabe, se sube de sección.
//   7. Sección mínima del conductor de protección (ITC-BT-18) y, en la LGA, del
//      neutro y del tubo (ITC-BT-14, tabla 1).
//
// Las tablas de intensidades admisibles NO están en el código de cálculo: se
// reciben como dato (`AmpacityData`). La web usa las de
// /lib/normativa/intensidades.ts; parte de los tests usa unas inventadas.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { generalLineRow, INDIVIDUAL_LINE, LGA_TABLE } from "@/lib/normativa/edificios";
import {
  conditionsFor,
  type AmpacityData,
  type AmpacityTable,
  type BuriedCable,
  type InstallationMethod,
  type LoadedConductors,
} from "@/lib/normativa/intensidades";
import { BT07_MIN_SECTION_MM2 } from "@/lib/normativa/itc-bt-07";
import { DISCHARGE_LAMP_VA_PER_W, MOTOR_CABLE_CURRENT_FACTOR } from "@/lib/normativa/receptores";
import {
  DWELLING_CIRCUIT_CODES,
  dwellingCircuitSpec,
  NOMINAL_VOLTAGE,
  OVERLOAD_PROTECTION,
  PROTECTIVE_CONDUCTOR,
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_GG_FUSE_RATINGS_A,
  STANDARD_SECTIONS_MM2,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { breakerBelowLoadWarning, breakerForCurrent, calculateVoltageDrop, type VoltageDropInput } from "./caida-tension";
import { LIMIT_TOLERANCE, positiveNumber, powerFactorNumber, SQRT3 } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";
import { isGeneralLine, isIndividualLine, stretchAllowsMaterial, stretchAllowsMethod, stretchMinimum } from "./tramos";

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
  /** Temperatura del aire o del terreno en °C. `null` = la de referencia de la tabla (factor 1). */
  ambientC: z.number().finite().nullable(),
  /** Número de circuitos agrupados, contando este (1 = sin agrupamiento). */
  groupedCircuits: z.number().int().min(1),
  /** Cómo van juntos los circuitos (`GroupingArrangement.id`). Sin él, la primera disposición del método. */
  arrangement: z.string().max(24).optional(),
  /** Regla de la norma según la carga: motor (125 % para el cable) o lámparas de descarga (1,8 veces su potencia). */
  loadRule: z.enum(["motor", "discharge"]).optional(),
  /**
   * Automático ya decidido, en A. Solo cuenta en una vivienda, donde la caída se
   * calcula con él (ITC-BT-25, apdo. 3). Sin este dato, el que toca por la carga.
   */
  breakerA: positiveNumber.optional(),
  /** Qué circuito de la vivienda es: fija su sección mínima (ITC-BT-25, tabla 1). Solo cuenta en una vivienda. */
  circuit: z.enum(DWELLING_CIRCUIT_CODES).optional(),
  /** Enterrado directamente (D2): unipolares en contacto o un cable multiconductor. */
  buriedCable: z.enum(["singleCore", "multiCore"]).optional(),
  /** Enterrado directamente (D2): resistividad térmica del terreno, en K·m/W. Sin ella, la de la tabla. */
  soilResistivityKmW: positiveNumber.optional(),
  /** Enterrado directamente (D2): profundidad, en metros. Sin ella, la de la tabla. */
  depthM: positiveNumber.optional(),
});

export type CableSectionInput = z.infer<typeof cableSectionInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Qué criterio ha decidido la sección. */
export type GoverningCriterion = "ampacity" | "voltageDrop" | "both" | "protection" | "stretchMinimum";

export const GOVERNING_NAMES: Record<GoverningCriterion, string> = {
  ampacity: "Intensidad admisible",
  voltageDrop: "Caída de tensión",
  both: "Los dos criterios coinciden",
  protection: "Protección (Ib ≤ In ≤ Iz)",
  stretchMinimum: "Sección mínima del tramo",
};

/** Un factor de corrección aplicado, con su procedencia. */
export interface CorrectionFactor {
  kind: "temperature" | "grouping" | "soil" | "depth";
  /** Símbolo en el paso a paso: "k temperatura". */
  symbol: string;
  value: number;
  reference: string;
}

/** Sección del neutro y tubo de una línea general de alimentación. */
export interface GeneralLineExtras {
  neutralMm2: number;
  conduitMm: number;
}

export interface CableSectionResult extends CalcResult {
  /** Intensidad de cálculo Ib, en amperios. */
  designCurrentA: number;
  /** Intensidad con la que se elige el cable: Ib, o el 125 % en un motor (ITC-BT-47). */
  cableCurrentA: number;
  /** Conductores cargados que se han considerado (2 en monofásica, 3 en trifásica). */
  loadedConductors: LoadedConductors;
  temperatureFactor: number;
  groupingFactor: number;
  /** Producto de todos los factores de corrección. */
  correctionFactor: number;
  /** Los factores aplicados, uno a uno. */
  corrections: CorrectionFactor[];
  sectionByAmpacityMm2: number;
  sectionByVoltageDropMm2: number;
  /** Sección mínima fija del tramo (ITC-BT-14 y 15), o `null` en la instalación interior. */
  stretchMinimumMm2: number | null;
  /** Sección elegida, en mm² (igual que `value`). */
  sectionMm2: number;
  governing: GoverningCriterion;
  /** Intensidad admisible de la tabla para la sección elegida, en amperios. */
  tableAmpacityA: number;
  /** Intensidad admisible ya corregida (Iz), en amperios. */
  correctedAmpacityA: number;
  /** Calibre del interruptor automático, en amperios. `null` si no hay ninguno normalizado que cumpla o si la línea lleva fusibles. */
  breakerA: number | null;
  /** Calibre de los fusibles de la CGP, en una LGA. `null` en las demás líneas o si no hay ninguno que cumpla. */
  fuseA: number | null;
  /** Sección mínima del conductor de protección, en mm². */
  protectiveConductorMm2: number;
  /** Neutro y tubo de la LGA (ITC-BT-14, tabla 1). `null` en las demás líneas o si la sección pasa de la tabla. */
  generalLine: GeneralLineExtras | null;
  /** Caída de tensión con la sección elegida, en %. */
  voltageDropPercent: number;
  voltageDropLimitPercent: number;
  /** Automático con el que se ha calculado la caída (vivienda), en A; `null` si se ha calculado con la carga. */
  dropBreakerA: number | null;
  /** Tabla de la norma de la que salen las intensidades. */
  tableReference: string;
}

export type CableSectionFailure =
  | "missing-table"
  | "not-allowed"
  | "missing-temperature-factor"
  | "missing-grouping-factor"
  | "missing-ground-factor"
  | "no-section-by-ampacity"
  | "no-section-by-voltage-drop";

/** El cálculo puede no tener solución (falta una tabla, o ninguna sección vale). */
export type CableSectionOutcome =
  | { ok: true; result: CableSectionResult }
  | { ok: false; code: CableSectionFailure; message: string };

// ---------------------------------------------------------------------------
// Piezas del cálculo
// ---------------------------------------------------------------------------

/**
 * Intensidad de cálculo: la dada, o la que sale de la potencia. Con lámparas de
 * descarga se cuentan 1,8 VA por cada vatio (ITC-BT-44), así que el cos φ ya no
 * entra. Si se da la intensidad, se usa tal cual.
 */
export function designCurrent(input: Pick<CableSectionInput, "lineType" | "load" | "powerFactor" | "loadRule">): number {
  if (input.load.kind === "current") return input.load.currentA;
  const k = input.lineType === "singlePhase" ? 1 : SQRT3;
  if (input.loadRule === "discharge") return (DISCHARGE_LAMP_VA_PER_W * input.load.powerW) / (k * NOMINAL_VOLTAGE[input.lineType]);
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
  const rating = breakerForCurrent(designCurrentA);
  return rating !== null && rating <= ampacityA * (1 + LIMIT_TOLERANCE) ? rating : null;
}

/** Menor calibre de fusible gG con Ib ≤ In y 1,60 · In ≤ 1,45 · Iz, o `null` si no hay ninguno. */
export function selectFuse(designCurrentA: number, ampacityA: number): number | null {
  const rating = STANDARD_GG_FUSE_RATINGS_A.find((candidate) => candidate >= designCurrentA * (1 - LIMIT_TOLERANCE));
  if (rating === undefined) return null;
  const { tripLimitFactor, ggFuseTripFactor } = OVERLOAD_PROTECTION;
  return ggFuseTripFactor * rating <= tripLimitFactor * ampacityA * (1 + LIMIT_TOLERANCE) ? rating : null;
}

const materialNames = { copper: "cobre", aluminium: "aluminio" } as const;

function findTable(data: AmpacityData, input: CableSectionInput, loadedConductors: LoadedConductors): AmpacityTable | undefined {
  const cable: BuriedCable = input.buriedCable ?? "singleCore";
  return data.tables.find(
    (table) =>
      table.method === input.method &&
      (table.cable === undefined || table.cable === cable) &&
      table.material === input.material &&
      table.insulation === input.insulation &&
      table.loadedConductors === loadedConductors &&
      table.rows.length > 0,
  );
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** El mayor mínimo de la tabla 1 de la ITC-BT-25: con esta sección vale cualquier circuito de la vivienda. */
const LARGEST_CIRCUIT_MINIMUM_MM2 = Math.max(...DWELLING_CIRCUIT_CODES.map((code) => dwellingCircuitSpec(code).sectionMm2));

/** «2,5 mm² no vale para C3, C4, C8 y C9»: la lista más corta de las dos. */
function circuitsForSection(sectionMm2: number): string {
  const valid = DWELLING_CIRCUIT_CODES.filter((code) => dwellingCircuitSpec(code).sectionMm2 <= sectionMm2);
  const invalid = DWELLING_CIRCUIT_CODES.filter((code) => !valid.includes(code));
  const list = (codes: string[]) => `${codes.slice(0, -1).join(", ")} y ${codes[codes.length - 1]}`;
  // El C12 cuenta como adicional de C5, pero también puede serlo de C3 o de C4 (ITC-BT-25, apdo. 2.3.2)
  const c12Types = (["C3", "C4"] as const).filter((code) => invalid.includes(code));
  const c12 = valid.includes("C12") && c12Types.length > 0 ? `, ni para un C12 adicional de ${c12Types.join(" o ")}` : "";
  return `${formatCompact(sectionMm2)} mm² ${invalid.length <= valid.length ? `no vale para ${list(invalid)}${c12}` : `solo vale para ${list(valid)}`}`;
}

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

  // ----- Lo que el reglamento admite en el tramo -----
  if (!stretchAllowsMaterial(input.stretch, input.material)) {
    return { ok: false, code: "not-allowed", message: "En una vivienda los conductores son de cobre (ITC-BT-25 e ITC-BT-26)." };
  }
  if (!stretchAllowsMethod(input.stretch, input.method)) {
    const [subject, reference] = isGeneralLine(input.stretch) ? ["La línea general de alimentación", "ITC-BT-14"] : ["La derivación individual", "ITC-BT-15"];
    return {
      ok: false,
      code: "not-allowed",
      message: `${subject} no puede ir con el método ${input.method}: el reglamento la pide en tubo, en canal o en conducto de obra, y en tubo si va enterrada (${reference}).`,
    };
  }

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

  const conditions = conditionsFor(data, input.method);
  const corrections: CorrectionFactor[] = [];

  let temperatureFactor = 1;
  if (input.ambientC !== null && input.ambientC !== conditions?.referenceC) {
    const row = conditions?.temperatureFactors[input.insulation].find((candidate) => candidate.ambientC === input.ambientC);
    if (!row) {
      return {
        ok: false,
        code: "missing-temperature-factor",
        message: `No hay factor de corrección cargado para ${formatCompact(input.ambientC)} °C con aislamiento ${input.insulation}.`,
      };
    }
    temperatureFactor = row.factor;
  }
  corrections.push({ kind: "temperature", symbol: "k temperatura", value: temperatureFactor, reference: conditions?.temperatureReference ?? table.reference });

  // Agrupamiento: la fila de la tabla con ese número de circuitos o, si no está, la siguiente (más desfavorable)
  const arrangement = conditions?.groupings.find((candidate) => candidate.id === input.arrangement) ?? conditions?.groupings[0];
  let groupingFactor = 1;
  if (arrangement) {
    const row =
      arrangement.rows.find((candidate) => candidate.circuits >= input.groupedCircuits) ??
      (arrangement.openEnded ? arrangement.rows[arrangement.rows.length - 1] : undefined);
    // Un circuito solo no lleva factor, salvo que la tabla dé uno para él (cables bajo el techo: 0,95)
    if (input.groupedCircuits > 1 || row?.circuits === 1) groupingFactor = row?.factor ?? Number.NaN;
  } else if (input.groupedCircuits > 1) {
    groupingFactor = Number.NaN;
  }
  if (Number.isNaN(groupingFactor)) {
    return {
      ok: false,
      code: "missing-grouping-factor",
      message: `No hay factor de corrección cargado para ${input.groupedCircuits} circuitos agrupados.`,
    };
  }
  corrections.push({ kind: "grouping", symbol: "k agrupamiento", value: groupingFactor, reference: arrangement?.reference ?? table.reference });

  // Terreno: solo los cables enterrados directamente
  if (conditions?.resistivity && conditions.depth) {
    const cable: BuriedCable = input.buriedCable ?? "singleCore";
    const soil = conditions.resistivity.factors[cable].find((row) => row.kmW === (input.soilResistivityKmW ?? conditions.resistivity!.referenceKmW));
    const depth = conditions.depth.factors.find((row) => row.depthM === (input.depthM ?? conditions.depth!.referenceM));
    if (!soil || !depth) {
      return {
        ok: false,
        code: "missing-ground-factor",
        message: "No hay factor de corrección cargado para ese terreno o esa profundidad.",
      };
    }
    corrections.push({ kind: "soil", symbol: "k terreno", value: soil.factor, reference: conditions.resistivity.reference });
    corrections.push({ kind: "depth", symbol: "k profundidad", value: depth.factor, reference: conditions.depth.reference });
  }
  const correctionFactor = corrections.reduce((product, factor) => product * factor.value, 1);

  // ----- 1. Intensidad de cálculo -----
  const loadCurrentA = designCurrent(input);
  // En una vivienda se puede dar el automático (el del circuito en la ITC-BT-25): por la línea no pasa más que su calibre
  const isDwelling = input.stretch === "dwelling";
  const givenBreakerA = isDwelling ? (input.breakerA ?? null) : null;
  const limitedByBreaker = givenBreakerA !== null && loadCurrentA > givenBreakerA * (1 + LIMIT_TOLERANCE);
  const designCurrentA = limitedByBreaker ? givenBreakerA : loadCurrentA;
  // ...y la caída se calcula con la intensidad del automático, no con la de la carga (ITC-BT-25, apdo. 3)
  const dropBreakerA = isDwelling ? (givenBreakerA ?? breakerForCurrent(designCurrentA)) : null;
  // Los conductores de un solo motor se eligen para el 125 % de su intensidad (ITC-BT-47)
  const isMotor = input.loadRule === "motor";
  const cableCurrentA = isMotor ? MOTOR_CABLE_CURRENT_FACTOR * loadCurrentA : designCurrentA;

  // ----- 2. Sección por intensidad admisible -----
  const ampacityIndex = rows.findIndex((row) => row.ampacityA * correctionFactor >= cableCurrentA * (1 - LIMIT_TOLERANCE));
  if (ampacityIndex === -1) {
    const largest = rows[rows.length - 1];
    return {
      ok: false,
      code: "no-section-by-ampacity",
      message: `Ninguna sección de la tabla admite ${formatNumber(cableCurrentA, 1)} A: la mayor (${formatCompact(largest.sectionMm2)} mm²) admite ${formatNumber(largest.ampacityA * correctionFactor, 1)} A con los factores de corrección. Reparte la carga en varias líneas o cambia el método de instalación.`,
    };
  }

  // ----- 3. Sección por caída de tensión (misma fórmula que la calculadora E1) -----
  const dropInput = (sectionMm2: number): VoltageDropInput => ({
    lineType: input.lineType,
    load:
      input.load.kind === "power"
        ? input.loadRule === "discharge"
          ? // Con lámparas de descarga, la caída también con 1,8 veces su potencia
            { kind: "power", powerW: DISCHARGE_LAMP_VA_PER_W * input.load.powerW, powerFactor: 1 }
          : { kind: "power", powerW: input.load.powerW, powerFactor: input.powerFactor }
        : { kind: "current", currentA: input.load.currentA, powerFactor: input.powerFactor },
    lengthM: input.lengthM,
    sectionMm2,
    material: input.material,
    insulation: input.insulation,
    stretch: input.stretch,
    breakerA: dropBreakerA ?? undefined,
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

  // ----- 4 y 5. Mínimo del tramo y la mayor de las tres -----
  const buried = conditions?.medium === "ground";
  const minimum = stretchMinimum(input.stretch, input.material, buried, input.circuit);
  const minimumIndex = minimum ? rows.findIndex((row) => row.sectionMm2 >= minimum.sectionMm2) : 0;
  let chosenIndex = Math.max(ampacityIndex, dropIndex, minimumIndex);
  let governing: GoverningCriterion =
    minimumIndex > Math.max(ampacityIndex, dropIndex)
      ? "stretchMinimum"
      : ampacityIndex > dropIndex
        ? "ampacity"
        : dropIndex > ampacityIndex
          ? "voltageDrop"
          : "both";

  // ----- 6. Protección (si no cabe ningún calibre, se sube de sección) -----
  const withFuses = isGeneralLine(input.stretch);
  const byCriteria = rows[chosenIndex];
  let ratedA: number | null = null;
  for (let index = chosenIndex; index < rows.length; index += 1) {
    const ampacityA = rows[index].ampacityA * correctionFactor;
    const candidate = withFuses
      ? selectFuse(designCurrentA, ampacityA)
      : givenBreakerA !== null
        ? givenBreakerA <= ampacityA * (1 + LIMIT_TOLERANCE)
          ? givenBreakerA
          : null
        : selectBreaker(designCurrentA, ampacityA);
    if (candidate !== null) {
      ratedA = candidate;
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
  const lgaRow = withFuses ? generalLineRow(sectionMm2, input.material) : undefined;
  const generalLine: GeneralLineExtras | null = lgaRow ? { neutralMm2: lgaRow.neutralMm2, conduitMm: lgaRow.conduitMm } : null;

  // ----- Paso a paso -----
  const ib = formatNumber(designCurrentA, 2);
  const mm2 = (value: number) => `${formatCompact(value)} mm²`;
  const steps: CalcStep[] = [];

  if (input.load.kind === "power") {
    steps.push({
      title: `Intensidad de cálculo (${isSinglePhase ? "monofásica" : "trifásica"})`,
      ...(input.loadRule === "discharge"
        ? {
            formula: isSinglePhase ? "Ib = 1,8 · P / U (ITC-BT-44)" : "Ib = 1,8 · P / (√3 · U) (ITC-BT-44)",
            substitution: isSinglePhase
              ? `Ib = 1,8 · ${formatCompact(input.load.powerW, 1)} / ${voltageV}`
              : `Ib = 1,8 · ${formatCompact(input.load.powerW, 1)} / (1,732 · ${voltageV})`,
          }
        : {
            formula: isSinglePhase ? "Ib = P / (U · cos φ)" : "Ib = P / (√3 · U · cos φ)",
            substitution: isSinglePhase
              ? `Ib = ${formatCompact(input.load.powerW, 1)} / (${voltageV} · ${formatCompact(input.powerFactor)})`
              : `Ib = ${formatCompact(input.load.powerW, 1)} / (1,732 · ${voltageV} · ${formatCompact(input.powerFactor)})`,
          }),
      result: `${formatNumber(loadCurrentA, 2)} A`,
    });
  } else {
    steps.push({
      title: "Intensidad de cálculo",
      formula: "Ib = intensidad de la carga",
      substitution: "Dato introducido",
      result: `${formatNumber(loadCurrentA, 2)} A`,
    });
  }
  if (limitedByBreaker) {
    steps.push({
      title: "Intensidad del circuito: la limita su automático",
      formula: "Ib = In, porque la carga pasa de In",
      substitution: `${formatNumber(loadCurrentA, 2)} A > ${ib} A`,
      result: `${ib} A`,
    });
  }

  const cableText = formatNumber(cableCurrentA, 2);
  if (isMotor) {
    steps.push({
      title: "Intensidad para elegir el cable de un motor (ITC-BT-47)",
      formula: "I cable = 1,25 · Ib",
      substitution: `I cable = ${formatCompact(MOTOR_CABLE_CURRENT_FACTOR)} · ${formatNumber(loadCurrentA, 2)}`,
      result: `${cableText} A`,
    });
  }

  const usedReferences = [...new Set(corrections.filter((factor) => factor.value !== 1).map((factor) => factor.reference))];
  steps.push({
    title: usedReferences.length > 0 ? `Factores de corrección (${usedReferences.join("; ")})` : "Factores de corrección",
    formula: `k = ${corrections.map((factor) => factor.symbol).join(" · ")}`,
    substitution: `k = ${corrections.map((factor) => formatCompact(factor.value)).join(" · ")}`,
    result: formatCompact(correctionFactor, 4),
  });

  steps.push({
    title: `Sección por intensidad admisible (método ${input.method}, ${loadedConductors} conductores cargados)`,
    formula: isMotor ? "Menor sección con Iz = I tabla · k ≥ I cable" : "Menor sección con Iz = I tabla · k ≥ Ib",
    substitution: `${mm2(byAmpacity.sectionMm2)}: Iz = ${formatCompact(byAmpacity.ampacityA, 1)} · ${formatCompact(correctionFactor, 4)} = ${formatNumber(byAmpacity.ampacityA * correctionFactor, 1)} A ≥ ${cableText} A`,
    result: mm2(byAmpacity.sectionMm2),
  });

  steps.push({
    title: `Sección por caída de tensión (límite ${formatCompact(limit.percent)} %, ${limit.reference})`,
    formula:
      dropBreakerA === null
        ? "Menor sección con e (%) ≤ límite"
        : `Menor sección con e (%) ≤ límite, con los ${formatCompact(dropBreakerA)} A del automático (ITC-BT-25, apdo. 3)`,
    substitution: `${mm2(byDrop.sectionMm2)}: e = ${formatNumber(drops[dropIndex].dropPercent, 2)} % ≤ ${formatCompact(limit.percent)} %`,
    result: mm2(byDrop.sectionMm2),
  });

  if (minimum) {
    steps.push({
      title: `Sección mínima de ${minimum.subject} (${minimum.reference})`,
      formula: "Mínimo fijo, aunque la intensidad y la caída permitan menos",
      substitution: `S ≥ ${mm2(minimum.sectionMm2)} en ${materialNames[input.material]}`,
      result: mm2(rows[minimumIndex].sectionMm2),
    });
  }

  steps.push({
    title: minimum ? "Sección por los tres criterios" : "Sección por los dos criterios",
    formula: minimum ? "La mayor de las tres" : "La mayor de las dos",
    substitution: `máx(${[byAmpacity.sectionMm2, byDrop.sectionMm2, ...(minimum ? [rows[minimumIndex].sectionMm2] : [])].map((value) => formatCompact(value)).join("; ")})`,
    result: mm2(byCriteria.sectionMm2),
  });

  if (ratedA !== null) {
    const device = withFuses ? "fusibles gG de la CGP" : "interruptor automático";
    const { tripLimitFactor, ggFuseTripFactor, reference } = OVERLOAD_PROTECTION;
    steps.push({
      title:
        governing === "protection"
          ? "Protección: se sube de sección para que quepa un calibre normalizado"
          : `Protección: ${device}`,
      formula: withFuses ? `Ib ≤ In y ${formatNumber(ggFuseTripFactor, 2)} · In ≤ ${formatCompact(tripLimitFactor)} · Iz (${reference})` : "Ib ≤ In ≤ Iz",
      substitution: withFuses
        ? `${ib} A ≤ ${ratedA} A y ${formatNumber(ggFuseTripFactor * ratedA, 0)} A ≤ ${formatNumber(tripLimitFactor * correctedAmpacityA, 1)} A (con ${mm2(sectionMm2)})`
        : `${ib} A ≤ ${ratedA} A ≤ ${formatNumber(correctedAmpacityA, 1)} A (con ${mm2(sectionMm2)})`,
      result: `${ratedA} A`,
    });
  }

  if (withFuses) {
    // En la tabla 1 van fases, neutro y tubo; el conductor de protección se avisa aparte cuando hay contadores por plantas
    if (generalLine) {
      steps.push({
        title: "Neutro y tubo de la LGA (ITC-BT-14, tabla 1)",
        formula: "Según la sección de fase",
        substitution: `Fase de ${mm2(sectionMm2)}`,
        result: `Neutro de ${mm2(generalLine.neutralMm2)} y tubo de ${generalLine.conduitMm} mm`,
      });
    }
  } else {
    steps.push({
      title: "Conductor de protección (ITC-BT-18)",
      formula: `S ≤ ${PROTECTIVE_CONDUCTOR.sameUpToMm2}: igual · hasta ${PROTECTIVE_CONDUCTOR.fixedUpToMm2}: ${PROTECTIVE_CONDUCTOR.fixedSectionMm2} mm² · mayor: S / 2`,
      substitution: `Fase de ${mm2(sectionMm2)}`,
      result: mm2(protectiveConductorMm2),
    });
  }

  // ----- Avisos (no bloquean el cálculo) -----
  const isLighting = input.stretch === "otherLighting" || input.stretch === "ownTransformerLighting";
  const warnings: CalcWarning[] = [];
  if (limitedByBreaker) warnings.push(breakerBelowLoadWarning(givenBreakerA, loadCurrentA));
  if (withFuses && isSinglePhase) {
    warnings.push({
      code: "general-line-single-phase",
      message: "La línea general de alimentación es siempre trifásica (Guía Técnica del Ministerio, Anexo 2). Elige «Trifásica», salvo que sea una instalación antigua.",
    });
  }
  if (withFuses && !generalLine) {
    warnings.push({
      code: "general-line-beyond-table",
      message: `La tabla 1 de la ITC-BT-14 llega hasta ${LGA_TABLE[LGA_TABLE.length - 1].phaseMm2} mm²: el neutro y el tubo de esta LGA hay que justificarlos aparte.`,
    });
  }
  if (input.stretch === "lgaPartial") {
    warnings.push({
      code: "general-line-protective-conductor",
      message: `Con los contadores repartidos por plantas, la línea general lleva también el conductor de protección, en la misma canalización, desde la primera centralización hasta las siguientes: ${formatCompact(protectiveConductorMm2)} mm² como mínimo (ITC-BT-14, apdo. 1, y su guía técnica; ITC-BT-18).`,
    });
  }
  if (isIndividualLine(input.stretch)) {
    warnings.push({
      code: "individual-line-extras",
      message: `La derivación individual lleva además el hilo de mando de ${formatCompact(INDIVIDUAL_LINE.controlWireMm2)} mm² de color ${INDIVIDUAL_LINE.controlWireColor}, y el tubo mide ${INDIVIDUAL_LINE.minConduitMm} mm de diámetro exterior como mínimo (ITC-BT-15).`,
    });
  }
  const buriedMinimumMm2 = BT07_MIN_SECTION_MM2[input.material];
  if (buried && !isIndividualLine(input.stretch) && !isGeneralLine(input.stretch) && sectionMm2 < buriedMinimumMm2) {
    warnings.push({
      code: "buried-minimum",
      message:
        `Para las líneas enterradas, la ITC-BT-07 pide ${formatCompact(buriedMinimumMm2)} mm² como mínimo en ${materialNames[input.material]}, y la ITC-BT-20 remite a ella en las instalaciones interiores: pon al menos esa sección.` +
        (isLighting ? " En alumbrado exterior es obligatorio: 6 mm² y conductores de cobre (ITC-BT-09)." : ""),
    });
  } else if (buried && isLighting && input.material === "aluminium") {
    warnings.push({ code: "outdoor-lighting-copper", message: "Si es alumbrado exterior, los conductores son de cobre (ITC-BT-09)." });
  }
  if (isMotor && ratedA !== null) {
    warnings.push({
      code: "motor-protection",
      message: isSinglePhase
        ? "Un motor pide protección contra cortocircuitos y sobrecargas (ITC-BT-47): añade un guardamotor o un relé térmico regulado a su intensidad."
        : "Un motor trifásico pide protección contra sobrecargas en todas sus fases y contra la falta de una fase (ITC-BT-47): añade un guardamotor o un relé térmico regulado a su intensidad.",
    });
  }
  if (ratedA === null && withFuses) {
    warnings.push({
      code: "no-standard-breaker",
      message: "No hay un fusible normalizado que proteja esta línea con ninguna sección de la tabla. Reparte la carga en varias líneas.",
    });
  } else if (ratedA === null) {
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
  // Sin saber qué circuito es, su mínimo no se puede comprobar: no se puede decir que cumple
  const circuitUnchecked = isDwelling && input.circuit === undefined && sectionMm2 < LARGEST_CIRCUIT_MINIMUM_MM2;
  if (circuitUnchecked) {
    warnings.unshift({
      code: "circuit-minimum-unchecked",
      message: `Falta comprobar la sección mínima del circuito (ITC-BT-25, tabla 1): ${circuitsForSection(sectionMm2)}. Elige qué circuito es.`,
    });
  }
  if (isDwelling && input.circuit === "C12" && sectionMm2 < LARGEST_CIRCUIT_MINIMUM_MM2) {
    warnings.unshift({
      code: "circuit-c12-type",
      message: "El C12 se ha contado como adicional de C5. Si lo es de un C3 o un C4, elige ese: su sección mínima es mayor (ITC-BT-25, tabla 1).",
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
      status: circuitUnchecked ? "informativo" : "cumple",
      ...(circuitUnchecked ? { pending: "el mínimo del circuito" } : {}),
      steps,
      warnings,
      normativeVersion: NORMATIVE_VERSION,
      designCurrentA,
      cableCurrentA,
      loadedConductors,
      temperatureFactor,
      groupingFactor,
      correctionFactor,
      corrections,
      sectionByAmpacityMm2: byAmpacity.sectionMm2,
      sectionByVoltageDropMm2: byDrop.sectionMm2,
      stretchMinimumMm2: minimum?.sectionMm2 ?? null,
      sectionMm2,
      governing,
      tableAmpacityA,
      correctedAmpacityA,
      breakerA: withFuses ? null : ratedA,
      fuseA: withFuses ? ratedA : null,
      protectiveConductorMm2,
      generalLine,
      voltageDropPercent: chosenDrop.dropPercent,
      voltageDropLimitPercent: limit.percent,
      dropBreakerA,
      tableReference: table.reference,
    },
  };
}
