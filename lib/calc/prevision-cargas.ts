// E4 · Previsión de cargas (REBT, ITC-BT-10).
//
// Dos modos:
//   · Vivienda: grado de electrificación (básica o elevada) y potencia mínima a prever.
//   · Edificio: carga de las viviendas (potencia media × coeficiente de
//     simultaneidad) + servicios generales + locales y oficinas + garaje.
//
// Todos los valores normativos salen de /lib/normativa/rebt.ts.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  COMMERCIAL_LOAD,
  DWELLING_SIMULTANEITY_OVER_21,
  DWELLING_SIMULTANEITY_TABLE,
  ELECTRIFICATION_MIN_POWER_W,
  GARAGE_LOAD,
  type ElectrificationGrade,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { countNumber, nonNegativeNumber, positiveNumber } from "./comun";
import { determineGrade, GRADE_CONDITION_LABELS, GRADE_NAMES, type GradeCondition } from "./grado-electrificacion";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const checklistSchema = z.object({
  largeSurface: z.boolean(),
  manyLightPoints: z.boolean(),
  manyGeneralSockets: z.boolean(),
  manyWetSockets: z.boolean(),
  electricHeating: z.boolean(),
  airConditioning: z.boolean(),
  dryer: z.boolean(),
  automation: z.boolean(),
  evCharging: z.boolean(),
});

export const dwellingForecastSchema = z.object({
  mode: z.literal("dwelling"),
  checklist: checklistSchema,
  /** Potencia que quiere prever el promotor, si es mayor que la mínima. `null` = la mínima. */
  plannedPowerW: positiveNumber.nullable(),
});

export const buildingForecastSchema = z
  .object({
    mode: z.literal("building"),
    /** Número de viviendas de cada grado. */
    basicDwellings: countNumber,
    highDwellings: countNumber,
    /** Potencia prevista por vivienda de cada grado, en vatios. */
    basicPowerW: positiveNumber,
    highPowerW: positiveNumber,
    /** Servicios generales (ascensores, alumbrado de zonas comunes, grupos de presión...), en vatios. */
    commonServicesW: nonNegativeNumber,
    /** Superficie de cada local comercial u oficina, en m². */
    premisesSurfacesM2: z.array(positiveNumber).max(200),
    /** Superficie del garaje en m² (0 = sin garaje) y tipo de ventilación. */
    garageSurfaceM2: nonNegativeNumber,
    garageVentilation: z.enum(["natural", "forced"]),
  })
  .refine(
    (input) =>
      input.basicDwellings + input.highDwellings > 0 ||
      input.commonServicesW > 0 ||
      input.premisesSurfacesM2.length > 0 ||
      input.garageSurfaceM2 > 0,
    { message: "Indica al menos una vivienda, un local, un garaje o los servicios generales." },
  );

export const loadForecastInputSchema = z.union([dwellingForecastSchema, buildingForecastSchema]);

export type DwellingForecastInput = z.infer<typeof dwellingForecastSchema>;
export type BuildingForecastInput = z.infer<typeof buildingForecastSchema>;
export type LoadForecastInput = DwellingForecastInput | BuildingForecastInput;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface DwellingForecastResult extends CalcResult {
  mode: "dwelling";
  grade: ElectrificationGrade;
  gradeName: string;
  /** Condiciones marcadas que obligan a electrificación elevada. */
  reasons: GradeCondition[];
  /** Potencia mínima del grado, en vatios. */
  minPowerW: number;
  /** Potencia a prever, en vatios (la mínima o la del promotor si es mayor). */
  powerW: number;
  /** Intensidad que corresponde a la potencia prevista a 230 V, en amperios. */
  currentA: number;
}

export interface BuildingForecastResult extends CalcResult {
  mode: "building";
  dwellings: number;
  /** Potencia media por vivienda, en vatios (0 si no hay viviendas). */
  meanDwellingPowerW: number;
  /** Coeficiente de simultaneidad aplicado (0 si no hay viviendas). */
  simultaneity: number;
  dwellingsLoadW: number;
  commonServicesW: number;
  premisesLoadW: number;
  garageLoadW: number;
  totalW: number;
}

export type LoadForecastResult = DwellingForecastResult | BuildingForecastResult;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Coeficiente de simultaneidad para `dwellings` viviendas (ITC-BT-10, tabla 1). */
export function simultaneityCoefficient(dwellings: number): number {
  if (dwellings <= 0) return 0;
  if (dwellings <= DWELLING_SIMULTANEITY_TABLE.length) return DWELLING_SIMULTANEITY_TABLE[dwellings - 1];
  const extra = dwellings - DWELLING_SIMULTANEITY_TABLE.length;
  return DWELLING_SIMULTANEITY_OVER_21.base + extra * DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling;
}

const watts = (value: number) => `${formatCompact(value, 1)} W`;

function calculateDwelling(input: DwellingForecastInput): DwellingForecastResult {
  const outcome = determineGrade(input.checklist);
  const gradeName = GRADE_NAMES[outcome.grade];
  const planned = input.plannedPowerW;
  const powerW = planned !== null && planned > outcome.minPowerW ? planned : outcome.minPowerW;
  const voltage = outcome.minPowerW / outcome.mainBreakerA;
  const currentA = powerW / voltage;

  const steps: CalcStep[] = [
    {
      title: "Grado de electrificación",
      formula: "Elevada si se cumple alguna condición de la lista; si no, básica",
      substitution:
        outcome.reasons.length > 0
          ? outcome.reasons.map((reason) => GRADE_CONDITION_LABELS[reason]).join(" · ")
          : "Ninguna condición marcada",
      result: gradeName.toUpperCase(),
    },
    {
      title: `Potencia mínima para electrificación ${gradeName.toLowerCase()} (ITC-BT-10)`,
      formula: "Potencia mínima según el grado",
      substitution: `Electrificación ${gradeName.toLowerCase()}`,
      result: watts(outcome.minPowerW),
    },
  ];
  if (planned !== null) {
    steps.push({
      title: "Potencia a prever",
      formula: "La mayor entre la mínima y la que prevé el promotor",
      substitution: `máx(${formatCompact(outcome.minPowerW)}; ${formatCompact(planned, 1)})`,
      result: watts(powerW),
    });
  }
  steps.push({
    title: "Intensidad que corresponde a esa potencia",
    formula: "I = P / U",
    substitution: `I = ${formatCompact(powerW, 1)} / ${formatCompact(voltage)}`,
    result: `${formatNumber(currentA, 1)} A`,
  });

  const warnings: CalcWarning[] = [];
  if (planned !== null && planned < outcome.minPowerW) {
    warnings.push({
      code: "planned-below-minimum",
      message: `La potencia indicada (${watts(planned)}) es menor que la mínima para electrificación ${gradeName.toLowerCase()}. Se toma la mínima: ${watts(outcome.minPowerW)}.`,
    });
  }

  return {
    mode: "dwelling",
    label: "Potencia a prever",
    value: powerW,
    unit: "W",
    decimals: 1,
    compactValue: true,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    grade: outcome.grade,
    gradeName,
    reasons: outcome.reasons,
    minPowerW: outcome.minPowerW,
    powerW,
    currentA,
  };
}

function calculateBuilding(input: BuildingForecastInput): BuildingForecastResult {
  const dwellings = input.basicDwellings + input.highDwellings;
  const steps: CalcStep[] = [];

  // ----- Viviendas -----
  let meanDwellingPowerW = 0;
  let simultaneity = 0;
  let dwellingsLoadW = 0;
  if (dwellings > 0) {
    meanDwellingPowerW = (input.basicDwellings * input.basicPowerW + input.highDwellings * input.highPowerW) / dwellings;
    simultaneity = simultaneityCoefficient(dwellings);
    dwellingsLoadW = meanDwellingPowerW * simultaneity;

    steps.push({
      title: "Potencia media por vivienda",
      formula: "Pm = (n básica · P básica + n elevada · P elevada) / n",
      substitution: `Pm = (${input.basicDwellings} · ${formatCompact(input.basicPowerW, 1)} + ${input.highDwellings} · ${formatCompact(input.highPowerW, 1)}) / ${dwellings}`,
      result: watts(meanDwellingPowerW),
    });
    const tableSize = DWELLING_SIMULTANEITY_TABLE.length;
    steps.push({
      title: `Coeficiente de simultaneidad para ${dwellings} ${dwellings === 1 ? "vivienda" : "viviendas"} (ITC-BT-10, tabla 1)`,
      formula:
        dwellings <= tableSize
          ? "Valor de la tabla según el número de viviendas"
          : `c = ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} + (n − ${tableSize}) · ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)}`,
      substitution:
        dwellings <= tableSize
          ? `n = ${dwellings}`
          : `c = ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} + (${dwellings} − ${tableSize}) · ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)}`,
      result: formatCompact(simultaneity),
    });
    steps.push({
      title: "Carga del conjunto de viviendas",
      formula: "Pv = Pm · c",
      substitution: `Pv = ${formatCompact(meanDwellingPowerW, 1)} · ${formatCompact(simultaneity)}`,
      result: watts(dwellingsLoadW),
    });
  }

  // ----- Servicios generales (simultaneidad 1) -----
  const commonServicesW = input.commonServicesW;
  if (commonServicesW > 0) {
    steps.push({
      title: "Servicios generales",
      formula: "Suma de las potencias de los servicios, con simultaneidad 1",
      substitution: "Dato introducido",
      result: watts(commonServicesW),
    });
  }

  // ----- Locales comerciales y oficinas -----
  const premisesLoads = input.premisesSurfacesM2.map((surface) =>
    Math.max(surface * COMMERCIAL_LOAD.wPerM2, COMMERCIAL_LOAD.minPerPremisesW),
  );
  const premisesLoadW = premisesLoads.reduce((sum, load) => sum + load, 0);
  if (premisesLoads.length > 0) {
    steps.push({
      title: `Locales comerciales y oficinas (${premisesLoads.length})`,
      formula: `Por cada local: máx(${COMMERCIAL_LOAD.wPerM2} W/m² · S; ${formatCompact(COMMERCIAL_LOAD.minPerPremisesW)} W)`,
      substitution: input.premisesSurfacesM2
        .map((surface) => `máx(${COMMERCIAL_LOAD.wPerM2} · ${formatCompact(surface, 1)}; ${formatCompact(COMMERCIAL_LOAD.minPerPremisesW)})`)
        .join(" + "),
      result: watts(premisesLoadW),
    });
  }

  // ----- Garaje -----
  let garageLoadW = 0;
  if (input.garageSurfaceM2 > 0) {
    const ratio =
      input.garageVentilation === "forced" ? GARAGE_LOAD.forcedVentilationWPerM2 : GARAGE_LOAD.naturalVentilationWPerM2;
    garageLoadW = Math.max(input.garageSurfaceM2 * ratio, GARAGE_LOAD.minW);
    steps.push({
      title: `Garaje con ventilación ${input.garageVentilation === "forced" ? "forzada" : "natural"}`,
      formula: `máx(${ratio} W/m² · S; ${formatCompact(GARAGE_LOAD.minW)} W)`,
      substitution: `máx(${ratio} · ${formatCompact(input.garageSurfaceM2, 1)}; ${formatCompact(GARAGE_LOAD.minW)})`,
      result: watts(garageLoadW),
    });
  }

  const totalW = dwellingsLoadW + commonServicesW + premisesLoadW + garageLoadW;
  steps.push({
    title: "Potencia total prevista del edificio",
    formula: "P = viviendas + servicios generales + locales + garaje",
    substitution: `P = ${formatCompact(dwellingsLoadW, 1)} + ${formatCompact(commonServicesW, 1)} + ${formatCompact(premisesLoadW, 1)} + ${formatCompact(garageLoadW, 1)}`,
    result: `${watts(totalW)} = ${formatNumber(totalW / 1000, 2)} kW`,
  });

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (input.basicDwellings > 0 && input.basicPowerW < ELECTRIFICATION_MIN_POWER_W.basic) {
    warnings.push({
      code: "basic-power-below-minimum",
      message: `La potencia por vivienda de electrificación básica es menor que la mínima (${watts(ELECTRIFICATION_MIN_POWER_W.basic)}). El cálculo se hace con el valor que has escrito.`,
    });
  }
  if (input.highDwellings > 0 && input.highPowerW < ELECTRIFICATION_MIN_POWER_W.high) {
    warnings.push({
      code: "high-power-below-minimum",
      message: `La potencia por vivienda de electrificación elevada es menor que la mínima (${watts(ELECTRIFICATION_MIN_POWER_W.high)}). El cálculo se hace con el valor que has escrito.`,
    });
  }
  if (dwellings > 500) {
    warnings.push({
      code: "dwellings-very-many",
      message: "Más de 500 viviendas en un mismo edificio es muy poco habitual. Revisa el dato.",
    });
  }
  warnings.push({
    code: "ev-charging-not-included",
    message:
      "No incluye la previsión para la recarga de vehículos eléctricos (ITC-BT-52). Si el edificio la necesita, súmala con la calculadora de recarga de vehículo eléctrico.",
  });

  return {
    mode: "building",
    label: "Potencia total prevista",
    value: totalW / 1000,
    unit: "kW",
    decimals: 2,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    dwellings,
    meanDwellingPowerW,
    simultaneity,
    dwellingsLoadW,
    commonServicesW,
    premisesLoadW,
    garageLoadW,
    totalW,
  };
}

/**
 * Previsión de cargas de una vivienda o de un edificio.
 * Los datos deben haber pasado antes por `loadForecastInputSchema`.
 */
export function calculateLoadForecast(input: DwellingForecastInput): DwellingForecastResult;
export function calculateLoadForecast(input: BuildingForecastInput): BuildingForecastResult;
export function calculateLoadForecast(input: LoadForecastInput): LoadForecastResult;
export function calculateLoadForecast(input: LoadForecastInput): LoadForecastResult {
  return input.mode === "dwelling" ? calculateDwelling(input) : calculateBuilding(input);
}
