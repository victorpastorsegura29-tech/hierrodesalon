// E5 · Circuitos mínimos de una vivienda (REBT, ITC-BT-25).
//
// A partir de la superficie, del número de puntos de luz y de tomas, y de
// los equipos previstos, devuelve la tabla de circuitos (C1 a C12) con su
// magnetotérmico, sección y número máximo de puntos, el grado de
// electrificación y los diferenciales necesarios.
//
// Todas las características de los circuitos salen de /lib/normativa/rebt.ts.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  ADDITIONAL_DWELLING_CIRCUITS,
  DWELLING_CIRCUITS,
  DWELLING_RCD,
  HIGH_ELECTRIFICATION_EQUIPMENT,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  type DwellingCircuitCode,
  type DwellingCircuitSpec,
  type ElectrificationGrade,
  type HighElectrificationEquipment,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { countNumber, positiveNumber } from "./comun";
import { determineGrade, GRADE_CONDITION_LABELS, GRADE_NAMES, type GradeCondition } from "./grado-electrificacion";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const dwellingCircuitsInputSchema = z.object({
  /** Superficie útil de la vivienda, en m². */
  surfaceM2: positiveNumber,
  /** Puntos de luz previstos (circuito C1). */
  lightPoints: countNumber,
  /** Tomas de corriente de uso general, incluido el frigorífico (circuito C2). */
  generalSockets: countNumber,
  /** Tomas de corriente de los baños y del cuarto de cocina (circuito C5). */
  wetSockets: countNumber,
  electricHeating: z.boolean(),
  airConditioning: z.boolean(),
  dryer: z.boolean(),
  automation: z.boolean(),
  /** Recarga de vehículo eléctrico en vivienda unifamiliar: circuito C13 (ITC-BT-52). */
  evCharging: z.boolean(),
});

export type DwellingCircuitsInput = z.infer<typeof dwellingCircuitsInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export type CircuitCode = DwellingCircuitCode | keyof typeof ADDITIONAL_DWELLING_CIRCUITS;

export interface CircuitRow extends DwellingCircuitSpec {
  code: CircuitCode;
  /** Número de circuitos de este tipo. */
  count: number;
  /** Por qué hace falta (solo en los circuitos que no son los cinco básicos). */
  reason?: string;
}

export interface DwellingCircuitsResult extends CalcResult {
  circuits: CircuitRow[];
  /** Número total de circuitos (igual que `value`). */
  totalCircuits: number;
  grade: ElectrificationGrade;
  gradeName: string;
  reasons: GradeCondition[];
  /** Potencia mínima a prever según el grado, en vatios. */
  minPowerW: number;
  /** Intensidad que corresponde a esa potencia a 230 V, en amperios. */
  mainBreakerA: number;
  /** Número mínimo de interruptores diferenciales. */
  rcdCount: number;
  rcdSensitivityMa: number;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/** Umbrales a partir de los cuales se avisa (sin bloquear) de un dato poco habitual. */
const UNUSUAL = { minSurfaceM2: 15, maxSurfaceM2: 1000, maxPoints: 300 } as const;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Circuitos adicionales necesarios cuando `points` supera el máximo por circuito. */
function extraCircuits(points: number, maxPerCircuit: number): number {
  return Math.max(0, Math.ceil(points / maxPerCircuit) - 1);
}

const equipmentReasons: Record<HighElectrificationEquipment, string> = {
  electricHeating: "Hay previsión de calefacción eléctrica",
  airConditioning: "Hay previsión de aire acondicionado",
  dryer: "Hay previsión de secadora independiente",
  automation: "Hay previsión de automatización, gestión de la energía o seguridad",
};

/**
 * Calcula los circuitos mínimos de una vivienda.
 * Los datos deben haber pasado antes por `dwellingCircuitsInputSchema`.
 */
export function calculateDwellingCircuits(input: DwellingCircuitsInput): DwellingCircuitsResult {
  const { surfaceM2, lightPoints, generalSockets, wetSockets } = input;

  // Los máximos de C1, C2 y C5 siempre están definidos en la tabla de normativa.
  const maxLight = DWELLING_CIRCUITS.C1.maxPoints ?? Infinity;
  const maxGeneral = DWELLING_CIRCUITS.C2.maxPoints ?? Infinity;
  const maxWet = DWELLING_CIRCUITS.C5.maxPoints ?? Infinity;
  const largeSurface = surfaceM2 > HIGH_ELECTRIFICATION_SURFACE_M2;

  const c6 = extraCircuits(lightPoints, maxLight);
  const c7 = Math.max(extraCircuits(generalSockets, maxGeneral), largeSurface ? 1 : 0);
  const c12 = extraCircuits(wetSockets, maxWet);

  const outcome = determineGrade({
    largeSurface,
    manyLightPoints: lightPoints > maxLight,
    manyGeneralSockets: generalSockets > maxGeneral,
    manyWetSockets: wetSockets > maxWet,
    electricHeating: input.electricHeating,
    airConditioning: input.airConditioning,
    dryer: input.dryer,
    automation: input.automation,
    evCharging: input.evCharging,
  });

  // ----- Tabla de circuitos -----
  const circuits: CircuitRow[] = (["C1", "C2", "C3", "C4", "C5"] as const).map((code) => ({
    code,
    count: 1,
    ...DWELLING_CIRCUITS[code],
  }));

  if (c6 > 0) {
    circuits.push({
      code: "C6",
      count: c6,
      ...DWELLING_CIRCUITS[ADDITIONAL_DWELLING_CIRCUITS.C6],
      name: "Iluminación adicional (tipo C1)",
      reason: `${lightPoints} puntos de luz: más de ${maxLight}`,
    });
  }
  if (c7 > 0) {
    const bySockets = generalSockets > maxGeneral;
    circuits.push({
      code: "C7",
      count: c7,
      ...DWELLING_CIRCUITS[ADDITIONAL_DWELLING_CIRCUITS.C7],
      name: "Tomas de uso general adicionales (tipo C2)",
      reason: bySockets
        ? `${generalSockets} tomas de uso general: más de ${maxGeneral}`
        : `Superficie útil mayor de ${formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m²`,
    });
  }
  for (const equipment of Object.keys(HIGH_ELECTRIFICATION_EQUIPMENT) as HighElectrificationEquipment[]) {
    if (!input[equipment]) continue;
    const code = HIGH_ELECTRIFICATION_EQUIPMENT[equipment];
    circuits.push({ code, count: 1, ...DWELLING_CIRCUITS[code], reason: equipmentReasons[equipment] });
  }
  if (c12 > 0) {
    circuits.push({
      code: "C12",
      count: c12,
      ...DWELLING_CIRCUITS[ADDITIONAL_DWELLING_CIRCUITS.C12],
      name: "Tomas de baño y cocina adicionales (tipo C5)",
      reason: `${wetSockets} tomas en baños y cocina: más de ${maxWet}`,
    });
  }

  const totalCircuits = circuits.reduce((sum, circuit) => sum + circuit.count, 0);
  const rcdCount = Math.max(1, Math.ceil(totalCircuits / DWELLING_RCD.circuitsPerRcd));
  const gradeName = GRADE_NAMES[outcome.grade];

  // ----- Paso a paso -----
  const steps: CalcStep[] = [
    {
      title: "Circuitos básicos, obligatorios en toda vivienda",
      formula: "C1 + C2 + C3 + C4 + C5",
      substitution: "Uno de cada tipo",
      result: "5 circuitos",
    },
  ];
  if (c6 > 0) {
    steps.push({
      title: "C6 · circuitos adicionales de iluminación",
      formula: `C6 = ⌈puntos de luz / ${maxLight}⌉ − 1`,
      substitution: `C6 = ⌈${lightPoints} / ${maxLight}⌉ − 1`,
      result: `${c6}`,
    });
  }
  if (c7 > 0) {
    steps.push({
      title: "C7 · circuitos adicionales de tomas de uso general",
      formula: `C7 = ⌈tomas / ${maxGeneral}⌉ − 1, y al menos 1 si la superficie supera ${formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m²`,
      substitution: `C7 = máx(⌈${generalSockets} / ${maxGeneral}⌉ − 1; ${largeSurface ? 1 : 0})`,
      result: `${c7}`,
    });
  }
  if (c12 > 0) {
    steps.push({
      title: "C12 · circuitos adicionales de tomas de baño y cocina",
      formula: `C12 = ⌈tomas / ${maxWet}⌉ − 1`,
      substitution: `C12 = ⌈${wetSockets} / ${maxWet}⌉ − 1`,
      result: `${c12}`,
    });
  }
  steps.push(
    {
      title: "Número total de circuitos",
      formula: "Suma de todos los circuitos",
      substitution: circuits.map((circuit) => (circuit.count > 1 ? `${circuit.count} × ${circuit.code}` : circuit.code)).join(" + "),
      result: `${totalCircuits} circuitos`,
    },
    {
      title: "Grado de electrificación",
      formula: "Elevada si hay algún circuito además de los cinco básicos; si no, básica",
      substitution:
        outcome.reasons.length > 0
          ? outcome.reasons.map((reason) => GRADE_CONDITION_LABELS[reason]).join(" · ")
          : "Solo los cinco circuitos básicos",
      result: `${gradeName.toUpperCase()} · mínimo ${formatCompact(outcome.minPowerW)} W`,
    },
    {
      title: "Interruptores diferenciales",
      formula: `Uno, como mínimo, por cada ${DWELLING_RCD.circuitsPerRcd} circuitos`,
      substitution: `⌈${totalCircuits} / ${DWELLING_RCD.circuitsPerRcd}⌉`,
      result: `${rcdCount} de ${DWELLING_RCD.sensitivityMa} mA`,
    },
  );

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (surfaceM2 < UNUSUAL.minSurfaceM2 || surfaceM2 > UNUSUAL.maxSurfaceM2) {
    warnings.push({
      code: "surface-unusual",
      message: `Una vivienda de ${formatNumber(surfaceM2, 0)} m² es poco habitual. Comprueba la superficie útil.`,
    });
  }
  if (lightPoints === 0 || generalSockets === 0) {
    warnings.push({
      code: "no-points",
      message: "Has puesto 0 puntos de luz o 0 tomas de uso general. Los circuitos C1 y C2 son obligatorios igualmente.",
    });
  }
  if (input.evCharging) {
    warnings.push({
      code: "c13-not-included",
      message:
        "La recarga del vehículo eléctrico necesita además el circuito C13, con su propio interruptor diferencial. Sus características (potencia, base e interruptor automático) salen de la ITC-BT-52: calcúlalo con la calculadora de recarga de vehículo eléctrico.",
    });
  }
  if (lightPoints > UNUSUAL.maxPoints || generalSockets > UNUSUAL.maxPoints || wetSockets > UNUSUAL.maxPoints) {
    warnings.push({
      code: "points-very-many",
      message: "Más de 300 puntos de un mismo tipo es muy poco habitual en una vivienda. Revisa el dato.",
    });
  }

  return {
    label: "Circuitos necesarios",
    value: totalCircuits,
    unit: totalCircuits === 1 ? "circuito" : "circuitos",
    decimals: 0,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    circuits,
    totalCircuits,
    grade: outcome.grade,
    gradeName,
    reasons: outcome.reasons,
    minPowerW: outcome.minPowerW,
    mainBreakerA: outcome.mainBreakerA,
    rcdCount,
    rcdSensitivityMa: DWELLING_RCD.sensitivityMa,
  };
}
