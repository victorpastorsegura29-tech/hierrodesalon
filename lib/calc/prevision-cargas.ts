// E4 · Previsión de cargas (REBT, ITC-BT-10).
//
// Tres modos:
//   · Vivienda: grado de electrificación (básica o elevada) y potencia mínima a prever.
//   · Edificio de viviendas: carga de las viviendas (potencia media × coeficiente
//     de simultaneidad) + servicios generales + locales y oficinas + garaje +
//     recarga de vehículos (apdo. 5.2, con la simultaneidad de la ITC-BT-52).
//   · Edificio comercial, de oficinas o de concentración de industrias (apdo. 4):
//     potencia por superficie, con un mínimo por local, sin simultaneidad.
//
// Todos los valores normativos salen de /lib/normativa (rebt.ts e itc-bt-52.ts).

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  COMMERCIAL_LOAD,
  DWELLING_SIMULTANEITY_OVER_21,
  DWELLING_SIMULTANEITY_TABLE,
  ELECTRIFICATION_MIN_POWER_W,
  GARAGE_LOAD,
  INDUSTRIAL_LOAD,
  type ElectrificationGrade,
} from "@/lib/normativa/rebt";
import { BUILDING_EV_FORECAST, EV_SIMULTANEITY } from "@/lib/normativa/itc-bt-52";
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
    /** Edificio previsto para tarifa nocturna: las viviendas se suman sin reducción. */
    nightTariff: z.boolean().optional(),
    /** Plazas de aparcamiento construidas con previsión de recarga (0 o sin indicar = no se suma la recarga). */
    evSpaces: countNumber.optional(),
    /** Potencia que suman las estaciones de recarga que se van a instalar, en W (0 o sin indicar = no se sabe). */
    evStationsPowerW: nonNegativeNumber.optional(),
    /** Esquema colectivo con sistema de protección de la línea general de alimentación (SPL). */
    evSpl: z.boolean().optional(),
  })
  .refine(
    (input) =>
      input.basicDwellings + input.highDwellings > 0 ||
      input.commonServicesW > 0 ||
      input.premisesSurfacesM2.length > 0 ||
      input.garageSurfaceM2 > 0 ||
      (input.evSpaces ?? 0) > 0 ||
      (input.evStationsPowerW ?? 0) > 0,
    { message: "Indica al menos una vivienda, un local, un garaje o los servicios generales." },
  );

/** Clase de edificio sin viviendas: comercial o de oficinas, o de concentración de industrias. */
export type WorkplaceKind = "offices" | "industrial";

export const workplaceForecastSchema = z.object({
  mode: z.literal("workplace"),
  kind: z.enum(["offices", "industrial"]),
  /** Superficie de cada local, oficina o nave, sumando sus plantas, en m². */
  surfacesM2: z.array(positiveNumber).min(1, { message: "Indica al menos un local." }).max(200),
  /** Servicios comunes del edificio, en vatios. */
  commonServicesW: nonNegativeNumber,
});

export const loadForecastInputSchema = z.union([dwellingForecastSchema, buildingForecastSchema, workplaceForecastSchema]);

export type DwellingForecastInput = z.infer<typeof dwellingForecastSchema>;
export type BuildingForecastInput = z.infer<typeof buildingForecastSchema>;
export type WorkplaceForecastInput = z.infer<typeof workplaceForecastSchema>;
export type LoadForecastInput = DwellingForecastInput | BuildingForecastInput | WorkplaceForecastInput;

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
  /** Recarga de vehículos que se suma, ya con su simultaneidad, en vatios (0 si no se ha indicado). */
  evLoadW: number;
  /** La recarga que se suma es solo la mínima del 10 % de las plazas: las estaciones pueden pedir más. */
  evIsMinimum: boolean;
  totalW: number;
}

export interface WorkplaceForecastResult extends CalcResult {
  mode: "workplace";
  premises: number;
  premisesLoadW: number;
  commonServicesW: number;
  totalW: number;
}

export type LoadForecastResult = DwellingForecastResult | BuildingForecastResult | WorkplaceForecastResult;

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

/** Carga por superficie con un mínimo por local, y su paso del desglose. */
function surfaceLoad(surfaces: ReadonlyArray<number>, load: { wPerM2: number; minPerPremisesW: number }, title: string): { loadW: number; step: CalcStep } {
  const loadW = surfaces.reduce((sum, surface) => sum + Math.max(surface * load.wPerM2, load.minPerPremisesW), 0);
  return {
    loadW,
    step: {
      title: `${title} (${surfaces.length})`,
      formula: `Por cada local: máx(${load.wPerM2} W/m² · S; ${formatCompact(load.minPerPremisesW)} W)`,
      substitution: surfaces.map((surface) => `máx(${load.wPerM2} · ${formatCompact(surface, 1)}; ${formatCompact(load.minPerPremisesW)})`).join(" + "),
      result: watts(loadW),
    },
  };
}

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
    simultaneity = input.nightTariff ? dwellings : simultaneityCoefficient(dwellings);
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
      formula: input.nightTariff
        ? "Con tarifa nocturna, c = n (sin reducción)"
        : dwellings <= tableSize
          ? "Valor de la tabla según el número de viviendas"
          : `c = ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} + (n − ${tableSize}) · ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)}`,
      substitution:
        input.nightTariff || dwellings <= tableSize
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
  let premisesLoadW = 0;
  if (input.premisesSurfacesM2.length > 0) {
    const premises = surfaceLoad(input.premisesSurfacesM2, COMMERCIAL_LOAD, "Locales comerciales y oficinas");
    premisesLoadW = premises.loadW;
    steps.push(premises.step);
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

  // ----- Recarga de vehículos (ITC-BT-10, apdo. 5.2) -----
  const evSpaces = input.evSpaces ?? 0;
  const evStationsPowerW = input.evStationsPowerW ?? 0;
  const { powerPerSpaceW, shareOfSpaces } = BUILDING_EV_FORECAST;
  const evMinimumW = powerPerSpaceW * shareOfSpaces * evSpaces;
  // El 10 % de las plazas es un mínimo: si las estaciones suman más, cuenta su suma (ITC-BT-52, apdo. 4.1)
  const evPowerW = Math.max(evMinimumW, evStationsPowerW);
  const evIsMinimum = evSpaces > 0 && evMinimumW >= evStationsPowerW;
  const factor = input.evSpl ? EV_SIMULTANEITY.collectiveWithSpl : EV_SIMULTANEITY.collectiveWithoutSpl;
  const evLoadW = evPowerW * factor;
  if (evPowerW > 0) {
    const title = `Recarga de vehículos eléctricos ${input.evSpl ? "con" : "sin"} SPL`;
    if (evIsMinimum) {
      steps.push({
        title: `${title} (ITC-BT-10, apdo. 5.2, e ITC-BT-52, apdo. 4)`,
        formula: `P = ${formatCompact(powerPerSpaceW)} W · ${formatCompact(shareOfSpaces * 100)} % de las plazas · factor de simultaneidad`,
        substitution: `P = ${formatCompact(powerPerSpaceW)} · ${formatCompact(shareOfSpaces)} · ${evSpaces} · ${formatCompact(factor)}`,
        result: watts(evLoadW),
      });
    } else {
      steps.push({
        title: `${title} (ITC-BT-52, apdo. 4.1)`,
        formula:
          evSpaces > 0
            ? `P = la mayor entre el ${formatCompact(shareOfSpaces * 100)} % de las plazas y las estaciones · factor de simultaneidad`
            : "P = potencia de las estaciones · factor de simultaneidad",
        substitution:
          evSpaces > 0
            ? `P = máx(${formatCompact(evMinimumW, 1)}; ${formatCompact(evStationsPowerW, 1)}) · ${formatCompact(factor)}`
            : `P = ${formatCompact(evStationsPowerW, 1)} · ${formatCompact(factor)}`,
        result: watts(evLoadW),
      });
    }
  }

  const totalW = dwellingsLoadW + commonServicesW + premisesLoadW + garageLoadW + evLoadW;
  steps.push({
    title: "Potencia total prevista del edificio",
    formula: `P = viviendas + servicios generales + locales + garaje${evPowerW > 0 ? " + recarga" : ""}`,
    substitution: `P = ${[dwellingsLoadW, commonServicesW, premisesLoadW, garageLoadW, ...(evPowerW > 0 ? [evLoadW] : [])].map((value) => formatCompact(value, 1)).join(" + ")}`,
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
  if (evPowerW === 0) {
    warnings.push({
      code: "ev-charging-not-included",
      message:
        "No incluye la recarga de vehículos eléctricos. Si el edificio es nuevo y tiene aparcamiento, escribe sus plazas para sumarla (ITC-BT-10, apdo. 5.2). Si ya está construido, escribe la potencia de las estaciones (ITC-BT-52, apdo. 4.1).",
    });
  }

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
    evLoadW,
    evIsMinimum,
    totalW,
  };
}

/** Edificio comercial, de oficinas o de concentración de industrias (ITC-BT-10, apdo. 4). */
function calculateWorkplace(input: WorkplaceForecastInput): WorkplaceForecastResult {
  const industrial = input.kind === "industrial";
  const load = industrial ? INDUSTRIAL_LOAD : COMMERCIAL_LOAD;
  const premises = surfaceLoad(input.surfacesM2, load, industrial ? "Naves y locales industriales" : "Locales y oficinas");
  const { commonServicesW } = input;
  const totalW = premises.loadW + commonServicesW;
  const steps: CalcStep[] = [premises.step];
  if (commonServicesW > 0) {
    steps.push({
      title: "Servicios comunes del edificio",
      formula: "Suma de las potencias de los servicios, con simultaneidad 1",
      substitution: "Dato introducido",
      result: watts(commonServicesW),
    });
  }
  steps.push({
    title: "Potencia total prevista",
    formula: "P = locales + servicios comunes, con simultaneidad 1",
    substitution: `P = ${formatCompact(premises.loadW, 1)} + ${formatCompact(commonServicesW, 1)}`,
    result: `${watts(totalW)} = ${formatNumber(totalW / 1000, 2)} kW`,
  });
  return {
    mode: "workplace",
    label: "Potencia mínima a prever",
    value: totalW / 1000,
    unit: "kW",
    decimals: 2,
    status: "informativo",
    steps,
    warnings: [
      {
        code: "workplace-demand-first",
        message:
          "Es el mínimo por superficie. Si la potencia de la maquinaria y los equipos que se van a poner es mayor, manda esa (ITC-BT-10, apdo. 4).",
      },
    ],
    normativeVersion: NORMATIVE_VERSION,
    premises: input.surfacesM2.length,
    premisesLoadW: premises.loadW,
    commonServicesW,
    totalW,
  };
}

/**
 * Previsión de cargas de una vivienda, de un edificio de viviendas o de uno de oficinas o naves.
 * Los datos deben haber pasado antes por `loadForecastInputSchema`.
 */
export function calculateLoadForecast(input: DwellingForecastInput): DwellingForecastResult;
export function calculateLoadForecast(input: BuildingForecastInput): BuildingForecastResult;
export function calculateLoadForecast(input: WorkplaceForecastInput): WorkplaceForecastResult;
export function calculateLoadForecast(input: LoadForecastInput): LoadForecastResult;
export function calculateLoadForecast(input: LoadForecastInput): LoadForecastResult {
  if (input.mode === "dwelling") return calculateDwelling(input);
  return input.mode === "building" ? calculateBuilding(input) : calculateWorkplace(input);
}
