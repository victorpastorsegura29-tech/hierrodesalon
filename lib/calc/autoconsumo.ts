// E9 · Autoconsumo fotovoltaico y baterías (RD 244/2019, RD 1699/2011, ITC-BT-40).
//
// Dos funciones puras:
//  1. `calculateSelfConsumption`: energía de un año con un "día medio":
//     cuánto se autoconsume directamente, cuánto da la batería, cuánto sobra y
//     cuánto se sigue comprando; ahorro y retorno si se dan los precios.
//  2. `calculateInverterConnection`: la línea del inversor según la ITC-BT-40
//     (125 % de la intensidad y caída ≤ 1,5 %) y qué trámites le tocan según
//     la potencia y la modalidad.
//
// Modelo de energía (día medio, todo en kWh/día):
//   Producción         e = P_pico · Y / 365
//   Consumo de día     c_d = C · f / 365         Consumo de noche  c_n = C · (1 − f) / 365
//   Autoconsumo directo  a = min(e, c_d)        Sobrante  s = e − a
//   Carga de batería   q = min(s, Cap · DoD, c_n / η)
//   Descarga útil      b = q · η                Excedente final  x = s − q
//   Compra a la red    g = c_d + c_n − a − b
// Es una estimación: el día medio no ve las estaciones ni los días nublados,
// así que el autoconsumo sale algo optimista. Se avisa siempre.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  ACCESS_PERMIT_EXEMPT_MAX_KW,
  ACCESS_PERMIT_REFERENCE,
  ANTI_EXPORT_REFERENCE,
  COMPENSATION_MAX_KW,
  COMPENSATION_REFERENCE,
  DEDICATED_CIRCUIT,
  GENERATOR_CABLE,
  INSTALLED_POWER_REFERENCE,
  LV_INTERCONNECTION_MAX_KVA,
  LV_INTERCONNECTION_REFERENCE,
  MAX_PHASE_IMBALANCE_KW,
  PROJECT_REFERENCE,
  PROJECT_REQUIRED_ABOVE_KW,
  REGISTRY_EX_OFFICIO_BELOW_KW,
  REGISTRY_REFERENCE,
  SPECIALIST_INSTALLER_FROM_KW,
  SPECIALIST_INSTALLER_REFERENCE,
  STORAGE_REFERENCE,
  THREE_PHASE_REFERENCE,
  THREE_PHASE_REQUIRED_ABOVE_KW,
} from "@/lib/normativa/autoconsumo";
import {
  CONDUCTIVITY,
  INSULATION_MAX_TEMPERATURE,
  NOMINAL_VOLTAGE,
  STANDARD_SECTIONS_MM2,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { cableCapacity, cableCurrentVerdict, minimumSectionInConduit } from "./intensidad-cable";
import { LIMIT_TOLERANCE, SQRT3, nonNegativeNumber, positiveNumber, powerFactorNumber, reactanceFactor, reactanceStep } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";

const DAYS_PER_YEAR = 365;
const MONTHS_PER_YEAR = 12;

/** Modalidad de autoconsumo (RD 244/2019, art. 4). */
export const SELF_CONSUMPTION_MODES = {
  noSurplus: "Sin excedentes",
  compensation: "Con compensación de excedentes",
  surplusSale: "Con venta de excedentes",
} as const;

export type SelfConsumptionMode = keyof typeof SELF_CONSUMPTION_MODES;

const modeKeys = Object.keys(SELF_CONSUMPTION_MODES) as [SelfConsumptionMode, ...SelfConsumptionMode[]];

const percentNumber = z.number().min(0).max(100).finite();
const ratioPercentNumber = z.number().gt(0).max(100).finite();

// ===========================================================================
// 1. Energía, batería y ahorro
// ===========================================================================

export const selfConsumptionInputSchema = z.object({
  /** Consumo eléctrico de un año, en kWh (sale de las facturas). */
  annualConsumptionKWh: positiveNumber,
  /** Parte del consumo que se hace con sol, en %. */
  daytimeSharePercent: percentNumber,
  /** Potencia pico de los paneles, en kWp. */
  pvPeakKWp: positiveNumber,
  /** Producción específica del lugar, en kWh por kWp y año (PVGIS). */
  specificYieldKWhPerKWp: positiveNumber,
  mode: z.enum(modeKeys),
  /** Capacidad nominal de la batería, en kWh. 0 = sin batería. */
  batteryCapacityKWh: nonNegativeNumber,
  /** Profundidad de descarga admisible, en % de la capacidad nominal. */
  batteryDepthOfDischargePercent: ratioPercentNumber,
  /** Rendimiento de ida y vuelta (carga + descarga), en %. */
  batteryEfficiencyPercent: ratioPercentNumber,
  /** Precio de la energía comprada (término de energía, con peajes y cargos), en €/kWh. */
  energyPriceEurKWh: nonNegativeNumber.nullable(),
  /** Precio al que se valoran los excedentes, en €/kWh. */
  surplusPriceEurKWh: nonNegativeNumber.nullable(),
  /** Coste de los paneles e inversor instalados, sin batería, en €. */
  pvCostEur: nonNegativeNumber.nullable(),
  /** Coste de la batería instalada, en €. */
  batteryCostEur: nonNegativeNumber.nullable(),
});

export type SelfConsumptionInput = z.infer<typeof selfConsumptionInputSchema>;

/** Balance de un año en un escenario (con o sin batería). Todo en kWh/año salvo los €. */
export interface EnergyScenario {
  productionKWh: number;
  /** Autoconsumo directo, en el mismo momento en que se produce. */
  directKWh: number;
  /** Energía que da la batería por la noche. */
  fromBatteryKWh: number;
  /** Lo que sobra después de la batería (se compensa, se vende o se pierde). */
  surplusKWh: number;
  /** Lo que se sigue comprando a la red. */
  gridKWh: number;
  /** Parte de la producción que se aprovecha en casa, en %. */
  selfConsumptionRatePercent: number;
  /** Parte del consumo que cubre la instalación, en %. */
  selfSufficiencyPercent: number;
  /** Ahorro en la compra de energía, en €/año (null sin precio de la energía). */
  energySavingEur: number | null;
  /** Valor de los excedentes, en €/año, ya con el tope de la compensación. */
  surplusValueEur: number | null;
  /** Ahorro total, en €/año. */
  totalSavingEur: number | null;
}

export interface SelfConsumptionResult extends CalcResult {
  withoutBattery: EnergyScenario;
  /** Igual que `withoutBattery` si la capacidad de la batería es 0. */
  withBattery: EnergyScenario;
  hasBattery: boolean;
  /** Potencia pico que cubriría justo el consumo de día, en kWp. */
  pvForDaytimeKWp: number;
  /** Capacidad nominal de batería que absorbe el sobrante del día medio sin pasarse del consumo de noche, en kWh. */
  recommendedBatteryKWh: number;
  /** Años para recuperar la inversión total (null si faltan precios o no hay ahorro). */
  paybackYears: number | null;
  /** Años para recuperar solo la batería con el ahorro que añade. */
  batteryPaybackYears: number | null;
  /** `true` si el tope mensual de la compensación recorta el valor de los excedentes. */
  compensationCapped: boolean;
}

/** Criterios de la herramienta (no normativos) para avisar de datos poco habituales. */
const UNUSUAL = {
  minYield: 600,
  maxYield: 2200,
  maxConsumptionKWh: 1_000_000,
  oversizeRatio: 1.5,
} as const;

interface ScenarioMath {
  scenario: EnergyScenario;
  /** Valores del día medio, para el paso a paso. */
  daily: { production: number; day: number; night: number; direct: number; spare: number; charge: number; discharge: number; surplus: number; grid: number };
  capped: boolean;
}

function scenario(input: SelfConsumptionInput, batteryKWh: number): ScenarioMath {
  const consumption = input.annualConsumptionKWh;
  const share = input.daytimeSharePercent / 100;
  const eta = input.batteryEfficiencyPercent / 100;
  const dod = input.batteryDepthOfDischargePercent / 100;

  const production = (input.pvPeakKWp * input.specificYieldKWhPerKWp) / DAYS_PER_YEAR;
  const day = (consumption * share) / DAYS_PER_YEAR;
  const night = (consumption * (1 - share)) / DAYS_PER_YEAR;
  const direct = Math.min(production, day);
  const spare = production - direct;
  const charge = Math.min(spare, batteryKWh * dod, night / eta);
  const discharge = charge * eta;
  const surplus = spare - charge;
  const grid = Math.max(0, day + night - direct - discharge);

  const yearly = (value: number) => value * DAYS_PER_YEAR;
  const productionKWh = yearly(production);
  const directKWh = yearly(direct);
  const fromBatteryKWh = yearly(discharge);
  const surplusKWh = yearly(surplus);
  const gridKWh = yearly(grid);

  const price = input.energyPriceEurKWh;
  const surplusPrice = input.surplusPriceEurKWh;
  let energySavingEur: number | null = null;
  let surplusValueEur: number | null = null;
  let capped = false;
  if (price !== null) {
    energySavingEur = (directKWh + fromBatteryKWh) * price;
    if (input.mode === "noSurplus") {
      surplusValueEur = 0;
    } else if (surplusPrice !== null) {
      const raw = surplusKWh * surplusPrice;
      if (input.mode === "compensation") {
        // Tope del art. 14.3, mes a mes; con el día medio todos los meses son iguales.
        const monthlyCap = (gridKWh / MONTHS_PER_YEAR) * price;
        const monthlyValue = raw / MONTHS_PER_YEAR;
        capped = monthlyValue > monthlyCap * (1 + LIMIT_TOLERANCE);
        surplusValueEur = Math.min(monthlyValue, monthlyCap) * MONTHS_PER_YEAR;
      } else {
        surplusValueEur = raw;
      }
    }
  }
  const totalSavingEur =
    energySavingEur === null ? null : energySavingEur + (surplusValueEur ?? 0);

  return {
    scenario: {
      productionKWh,
      directKWh,
      fromBatteryKWh,
      surplusKWh,
      gridKWh,
      selfConsumptionRatePercent: productionKWh > 0 ? (100 * (directKWh + fromBatteryKWh)) / productionKWh : 0,
      selfSufficiencyPercent: (100 * (directKWh + fromBatteryKWh)) / consumption,
      energySavingEur,
      surplusValueEur,
      totalSavingEur,
    },
    daily: { production, day, night, direct, spare, charge, discharge, surplus, grid },
    capped,
  };
}

const kwh = (value: number, decimals = 2) => `${formatNumber(value, decimals)} kWh`;
const eur = (value: number) => `${formatNumber(value, 0)} €`;

/**
 * Estima el autoconsumo de un año, con y sin batería.
 * Los datos deben haber pasado antes por `selfConsumptionInputSchema`.
 */
export function calculateSelfConsumption(input: SelfConsumptionInput): SelfConsumptionResult {
  const base = scenario(input, 0);
  const hasBattery = input.batteryCapacityKWh > 0;
  const battery = hasBattery ? scenario(input, input.batteryCapacityKWh) : base;
  const eta = input.batteryEfficiencyPercent / 100;
  const dod = input.batteryDepthOfDischargePercent / 100;

  const pvForDaytimeKWp = (input.annualConsumptionKWh * (input.daytimeSharePercent / 100)) / input.specificYieldKWhPerKWp;
  const recommendedUsable = Math.min(base.daily.spare, base.daily.night / eta);
  const recommendedBatteryKWh = recommendedUsable / dod;

  // Retorno de la inversión (sin subvenciones, sin subida de precios ni pérdida de rendimiento).
  // Con batería hace falta también su coste: sin él, el retorno saldría mejor de lo que es.
  const batteryCost = hasBattery ? input.batteryCostEur : 0;
  const totalCost = input.pvCostEur === null || batteryCost === null ? null : input.pvCostEur + batteryCost;
  const saving = battery.scenario.totalSavingEur;
  const paybackYears = totalCost !== null && saving !== null && saving > 0 ? totalCost / saving : null;
  let batteryPaybackYears: number | null = null;
  if (hasBattery && input.batteryCostEur !== null && saving !== null && base.scenario.totalSavingEur !== null) {
    const extra = saving - base.scenario.totalSavingEur;
    batteryPaybackYears = extra > 0 ? input.batteryCostEur / extra : null;
  }

  // ----- Paso a paso (día medio) -----
  const d = battery.daily;
  const P = formatCompact(input.pvPeakKWp);
  const Y = formatCompact(input.specificYieldKWhPerKWp);
  const C = formatCompact(input.annualConsumptionKWh);
  const f = formatCompact(input.daytimeSharePercent / 100);
  const steps: CalcStep[] = [
    {
      title: "Producción de un día medio",
      formula: "e = P_pico · Y / 365",
      substitution: `e = ${P} · ${Y} / 365`,
      result: kwh(d.production),
    },
    {
      title: "Consumo de un día medio, con sol y sin sol",
      formula: "c_día = C · f / 365 ;  c_noche = C · (1 − f) / 365",
      substitution: `c_día = ${C} · ${f} / 365 ;  c_noche = ${C} · ${formatCompact(1 - input.daytimeSharePercent / 100)} / 365`,
      result: `${kwh(d.day)} ; ${kwh(d.night)}`,
    },
    {
      title: "Autoconsumo directo (lo que se gasta mientras se produce)",
      formula: "a = mín(e, c_día)",
      substitution: `a = mín(${formatNumber(d.production, 2)} ; ${formatNumber(d.day, 2)})`,
      result: kwh(d.direct),
    },
    {
      title: "Sobrante del día",
      formula: "s = e − a",
      substitution: `s = ${formatNumber(d.production, 2)} − ${formatNumber(d.direct, 2)}`,
      result: kwh(d.spare),
    },
  ];
  if (hasBattery) {
    const usable = input.batteryCapacityKWh * dod;
    steps.push(
      {
        title: "Carga de la batería (lo que sobra, hasta su capacidad útil y lo que se gasta de noche)",
        formula: "q = mín(s, Cap · DoD, c_noche / η)",
        substitution: `q = mín(${formatNumber(d.spare, 2)} ; ${formatCompact(input.batteryCapacityKWh)} · ${formatCompact(dod)} = ${formatNumber(usable, 2)} ; ${formatNumber(d.night, 2)} / ${formatCompact(eta)})`,
        result: kwh(d.charge),
      },
      {
        title: "Energía que da la batería por la noche",
        formula: "b = q · η",
        substitution: `b = ${formatNumber(d.charge, 2)} · ${formatCompact(eta)}`,
        result: kwh(d.discharge),
      },
    );
  }
  steps.push(
    {
      title: input.mode === "noSurplus" ? "Energía que se pierde (el antivertido la recorta)" : "Excedente que se vierte a la red",
      formula: hasBattery ? "x = s − q" : "x = s",
      substitution: hasBattery ? `x = ${formatNumber(d.spare, 2)} − ${formatNumber(d.charge, 2)}` : `x = ${formatNumber(d.spare, 2)}`,
      result: kwh(d.surplus),
    },
    {
      title: "Energía que se sigue comprando a la red",
      formula: hasBattery ? "g = c_día + c_noche − a − b" : "g = c_día + c_noche − a",
      substitution: hasBattery
        ? `g = ${formatNumber(d.day, 2)} + ${formatNumber(d.night, 2)} − ${formatNumber(d.direct, 2)} − ${formatNumber(d.discharge, 2)}`
        : `g = ${formatNumber(d.day, 2)} + ${formatNumber(d.night, 2)} − ${formatNumber(d.direct, 2)}`,
      result: kwh(d.grid),
    },
    {
      title: "Cobertura: parte del consumo que pone la instalación",
      formula: hasBattery ? "100 · (a + b) / (c_día + c_noche)" : "100 · a / (c_día + c_noche)",
      substitution: `100 · ${formatNumber(d.direct + d.discharge, 2)} / ${formatNumber(d.day + d.night, 2)}`,
      result: `${formatNumber(battery.scenario.selfSufficiencyPercent, 1)} %`,
    },
  );
  const s = battery.scenario;
  if (s.energySavingEur !== null && input.energyPriceEurKWh !== null) {
    steps.push({
      title: "Ahorro en la compra de energía en un año",
      formula: "(a + b) · 365 · precio",
      substitution: `${formatNumber(s.directKWh + s.fromBatteryKWh, 0)} kWh · ${formatCompact(input.energyPriceEurKWh, 4)} €/kWh`,
      result: eur(s.energySavingEur),
    });
    if (input.mode !== "noSurplus" && s.surplusValueEur !== null && input.surplusPriceEurKWh !== null) {
      steps.push({
        title:
          input.mode === "compensation"
            ? `Compensación de excedentes, con el tope mensual (${COMPENSATION_REFERENCE})`
            : "Venta de excedentes",
        formula:
          input.mode === "compensation" ? "12 · mín(x_mes · precio_exc, g_mes · precio)" : "x · 365 · precio_exc",
        substitution:
          input.mode === "compensation"
            ? `12 · mín(${formatNumber(s.surplusKWh / MONTHS_PER_YEAR, 1)} · ${formatCompact(input.surplusPriceEurKWh, 4)} ; ${formatNumber(s.gridKWh / MONTHS_PER_YEAR, 1)} · ${formatCompact(input.energyPriceEurKWh, 4)})`
            : `${formatNumber(s.surplusKWh, 0)} kWh · ${formatCompact(input.surplusPriceEurKWh, 4)} €/kWh`,
        result: eur(s.surplusValueEur),
      });
    }
    if (paybackYears !== null && totalCost !== null && s.totalSavingEur !== null) {
      steps.push({
        title: "Años para recuperar la inversión (retorno simple)",
        formula: "inversión / ahorro anual",
        substitution: `${formatNumber(totalCost, 0)} € / ${formatNumber(s.totalSavingEur, 0)} €`,
        result: `${formatNumber(paybackYears, 1)} años`,
      });
    }
  }

  // ----- Avisos -----
  const warnings: CalcWarning[] = [
    {
      code: "average-day-model",
      message:
        "Estimación con un día medio del año: no tiene en cuenta el invierno ni los días nublados, así que el autoconsumo real suele salir algo menor. Para afinar, usa la curva de consumo horaria de la distribuidora.",
    },
  ];
  if (input.specificYieldKWhPerKWp < UNUSUAL.minYield || input.specificYieldKWhPerKWp > UNUSUAL.maxYield) {
    warnings.push({
      code: "yield-unusual",
      message: `${Y} kWh/kWp al año es poco habitual en España. Compruébalo en PVGIS con la ubicación, la inclinación y la orientación reales.`,
    });
  }
  if (input.daytimeSharePercent === 0 || input.daytimeSharePercent === 100) {
    warnings.push({
      code: "daytime-share-extreme",
      message: "Casi nadie gasta el 0 % o el 100 % con sol: siempre hay neveras, standby o alumbrado. Revisa el reparto.",
    });
  }
  if (input.mode === "noSurplus" && s.surplusKWh > 0.05 * s.productionKWh) {
    warnings.push({
      code: "curtailed-energy",
      message: `Sin excedentes, el antivertido recorta unos ${formatNumber(s.surplusKWh, 0)} kWh al año que no se aprovechan. Valora menos paneles, una batería o la modalidad con compensación.`,
    });
  }
  if (battery.capped) {
    warnings.push({
      code: "compensation-capped",
      message:
        "La compensación no puede pasar del valor de la energía comprada en el mes (RD 244/2019, art. 14.3): parte de los excedentes no se paga. La instalación está sobredimensionada para compensar.",
    });
  }
  if (saving !== null && input.pvCostEur !== null && batteryCost === null) {
    warnings.push({
      code: "battery-cost-missing",
      message: "Falta el coste de la batería. Sin él no se calcula el retorno de la inversión, porque saldría mejor de lo que es.",
    });
  }
  if (saving !== null && input.mode !== "noSurplus" && input.surplusPriceEurKWh === null && s.surplusKWh > 0) {
    warnings.push({
      code: "surplus-price-missing",
      message: "El ahorro no cuenta los excedentes: escribe a qué precio te los pagan para sumarlos.",
    });
  }
  if (input.mode === "compensation" && input.pvPeakKWp > COMPENSATION_MAX_KW) {
    warnings.push({
      code: "compensation-power",
      message: `La compensación solo vale hasta ${COMPENSATION_MAX_KW} kW de producción (${COMPENSATION_REFERENCE}). Cuenta la potencia del inversor, no la de los paneles.`,
    });
  }
  if (input.mode === "surplusSale") {
    warnings.push({
      code: "surplus-sale-taxes",
      message:
        "Vendiendo excedentes, el titular pasa a ser productor: hay que darse de alta como tal y la venta tiene impuestos y peajes que este cálculo no descuenta.",
    });
  }
  if (input.pvPeakKWp > UNUSUAL.oversizeRatio * pvForDaytimeKWp && input.mode !== "surplusSale") {
    warnings.push({
      code: "pv-oversized",
      message: `Con ${formatNumber(pvForDaytimeKWp, 2)} kWp ya cubrirías el consumo de día; lo que pases de ahí solo sirve para la batería o para excedentes.`,
    });
  }
  if (hasBattery && input.batteryCapacityKWh > recommendedBatteryKWh * 1.25 && recommendedBatteryKWh > 0) {
    warnings.push({
      code: "battery-oversized",
      message: `En un día medio la batería no se llega a llenar o no se vacía: con unos ${formatNumber(recommendedBatteryKWh, 1)} kWh nominales tendrías el mismo resultado.`,
    });
  }
  if (hasBattery && base.daily.spare <= 0) {
    warnings.push({
      code: "battery-no-surplus",
      message: "En un día medio no sobra energía de los paneles: la batería casi no tendría con qué cargarse.",
    });
  }
  if (input.annualConsumptionKWh > UNUSUAL.maxConsumptionKWh) {
    warnings.push({
      code: "consumption-very-high",
      message: "Más de 1.000.000 kWh al año es mucho. Comprueba que el consumo está en kWh y no en Wh.",
    });
  }

  return {
    label: "Consumo cubierto con energía propia",
    value: s.selfSufficiencyPercent,
    unit: "%",
    decimals: 1,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    withoutBattery: base.scenario,
    withBattery: s,
    hasBattery,
    pvForDaytimeKWp,
    recommendedBatteryKWh,
    paybackYears,
    batteryPaybackYears,
    compensationCapped: battery.capped,
  };
}

// ===========================================================================
// 2. Conexión del inversor y trámites
// ===========================================================================

export const inverterConnectionInputSchema = z.object({
  /** Potencia máxima del inversor (o suma de inversores), en kW. */
  inverterPowerKW: positiveNumber,
  /** Conexión del inversor. */
  lineType: z.enum(["singlePhase", "threePhase"]),
  /** Suministro de la vivienda o local. */
  supplyType: z.enum(["singlePhase", "threePhase"]),
  powerFactor: powerFactorNumber,
  /** Longitud de la línea del inversor al punto de conexión (solo ida), en m. */
  lengthM: positiveNumber,
  sectionMm2: positiveNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
  mode: z.enum(modeKeys),
  /** Suelo urbanizado con las dotaciones y servicios urbanísticos (art. 7.1.b.ii). */
  urbanLand: z.boolean(),
});

export type InverterConnectionInput = z.infer<typeof inverterConnectionInputSchema>;

/** Una fila de la tabla "qué le aplica". */
export interface RequirementCheck {
  key: string;
  topic: string;
  /** Respuesta corta: "Exenta", "Sí", "Memoria técnica de diseño"... */
  verdict: string;
  /** Explicación de una o dos frases. */
  detail: string;
  reference: string;
  /** "fail" = así no se puede hacer; "todo" = hay que hacer algo; "ok" = no hace falta. */
  tone: "ok" | "todo" | "fail";
}

export interface InverterConnectionResult extends CalcResult {
  /** Intensidad máxima del inversor, en A. */
  maxCurrentA: number;
  /** Intensidad mínima para la que se dimensiona el cable (125 %), en A. */
  designCurrentA: number;
  dropV: number;
  dropPercent: number;
  voltageV: number;
  /** La menor sección normalizada que cumple la caída (null si ninguna cumple). */
  minimumSectionMm2: number | null;
  /**
   * La menor sección normalizada que cumple la caída y además aguanta la
   * intensidad en tubo (null si ninguna, o con aluminio, que no tiene tabla).
   */
  suggestedSectionMm2: number | null;
  checks: RequirementCheck[];
}

function inverterDrop(input: InverterConnectionInput, sectionMm2: number, gamma: number, voltageV: number): number {
  const factor = input.lineType === "singlePhase" ? 2 : 1;
  // Por encima de 120 mm² cuenta también la reactancia del cable
  return (reactanceFactor(sectionMm2, input.powerFactor) * factor * input.lengthM * input.inverterPowerKW * 1000) / (gamma * sectionMm2 * voltageV);
}

/**
 * Comprueba la línea del inversor (ITC-BT-40, apdo. 5) y resume los trámites
 * que le corresponden. Los datos deben haber pasado antes por
 * `inverterConnectionInputSchema`.
 */
export function calculateInverterConnection(input: InverterConnectionInput): InverterConnectionResult {
  const { inverterPowerKW: P, lineType, supplyType, powerFactor, lengthM, sectionMm2, material, insulation, mode } = input;
  const voltageV = NOMINAL_VOLTAGE[lineType];
  const temperatureC = INSULATION_MAX_TEMPERATURE[insulation];
  const gamma = CONDUCTIVITY[material][temperatureC];
  const limit = GENERATOR_CABLE.maxVoltageDropPercent;

  const powerW = P * 1000;
  const maxCurrentA = lineType === "singlePhase" ? powerW / (voltageV * powerFactor) : powerW / (SQRT3 * voltageV * powerFactor);
  const designCurrentA = maxCurrentA * GENERATOR_CABLE.currentFactor;
  const dropV = inverterDrop(input, sectionMm2, gamma, voltageV);
  const dropPercent = (100 * dropV) / voltageV;
  const dropOk = dropPercent <= limit * (1 + LIMIT_TOLERANCE);

  let minimumSectionMm2: number | null = null;
  for (const candidate of STANDARD_SECTIONS_MM2) {
    const percent = (100 * inverterDrop(input, candidate, gamma, voltageV)) / voltageV;
    if (percent <= limit * (1 + LIMIT_TOLERANCE)) {
      minimumSectionMm2 = candidate;
      break;
    }
  }

  const loaded = lineType === "singlePhase" ? 2 : 3;
  const capacity = cableCapacity(material, insulation, loaded, sectionMm2);
  const ampacity = cableCurrentVerdict(designCurrentA, capacity);
  const conduitSectionMm2 = material === "copper" ? minimumSectionInConduit(designCurrentA, insulation, loaded) : null;
  const suggestedSectionMm2 =
    minimumSectionMm2 !== null && conduitSectionMm2 !== null ? Math.max(minimumSectionMm2, conduitSectionMm2) : null;

  // ----- Qué le aplica -----
  const withSurplus = mode !== "noSurplus";
  const kw = (value: number) => `${formatCompact(value)} kW`;
  const checks: RequirementCheck[] = [];

  const needsThreePhase = P > THREE_PHASE_REQUIRED_ABOVE_KW;
  const threePhaseSupply = supplyType === "threePhase";
  /** Un inversor trifásico no se puede conectar a un suministro monofásico. */
  const missingPhases = lineType === "threePhase" && !threePhaseSupply;
  checks.push({
    key: "phases",
    topic: "Conexión trifásica",
    verdict: missingPhases
      ? "Falta suministro trifásico"
      : lineType === "threePhase"
        ? "Trifásica: correcto"
        : needsThreePhase || threePhaseSupply
          ? "Tiene que ser trifásica"
          : "Monofásica permitida",
    detail: missingPhases
      ? "El inversor es trifásico y el suministro, monofásico: así no se puede conectar. Cambia el inversor o pide el suministro trifásico."
      : needsThreePhase
        ? `Más de ${kw(THREE_PHASE_REQUIRED_ABOVE_KW)}: conexión trifásica con un desequilibrio entre fases menor de ${kw(MAX_PHASE_IMBALANCE_KW)}.`
        : threePhaseSupply
          ? "Si el consumo es trifásico, la generación conectada en la red interior también tiene que serlo."
          : `Hasta ${kw(THREE_PHASE_REQUIRED_ABOVE_KW)} con suministro monofásico se puede conectar en monofásica.`,
    reference: THREE_PHASE_REFERENCE,
    tone: missingPhases || (lineType === "singlePhase" && (needsThreePhase || threePhaseSupply)) ? "fail" : "ok",
  });

  if (withSurplus && P / powerFactor > LV_INTERCONNECTION_MAX_KVA) {
    checks.push({
      key: "lv-limit",
      topic: "Conexión en baja tensión",
      verdict: "Supera el máximo",
      detail: `Con excedentes, los generadores conectados a una red de baja tensión no pueden pasar de ${LV_INTERCONNECTION_MAX_KVA} kVA en total ni de la mitad de la capacidad de la salida del centro de transformación.`,
      reference: LV_INTERCONNECTION_REFERENCE,
      tone: "fail",
    });
  }

  if (!withSurplus) {
    checks.push({
      key: "anti-export",
      topic: "Sistema antivertido",
      verdict: "Obligatorio",
      detail: "Tiene que impedir en todo momento verter a la red y cumplir los ensayos del anexo I de la ITC-BT-40, con su documentación entregada junto al certificado.",
      reference: ANTI_EXPORT_REFERENCE,
      tone: "todo",
    });
  }

  const dedicated = withSurplus || powerW / powerFactor > DEDICATED_CIRCUIT.noSurplusAboveVA * (1 + LIMIT_TOLERANCE);
  const rcd = `diferencial tipo ${DEDICATED_CIRCUIT.rcdType}, de ${DEDICATED_CIRCUIT.dwellingSensitivityMa} mA en viviendas, en zonas residenciales o análogas y si está al alcance del público`;
  checks.push({
    key: "dedicated-circuit",
    topic: "Circuito y diferencial",
    verdict: dedicated ? "Circuito dedicado" : "Puede compartir circuito",
    detail: dedicated
      ? `Si se conecta a la instalación interior, va por un circuito independiente, solo para el inversor, desde un cuadro con ${rcd}.`
      : `Sin excedentes y hasta ${DEDICATED_CIRCUIT.noSurplusAboveVA} VA no se exige circuito propio. El cuadro lleva ${rcd}. En viviendas, sin circuito dedicado ni transformador de aislamiento, la fuga a tierra del generador no puede pasar de ${DEDICATED_CIRCUIT.maxLeakageWithoutCircuitMa} mA.`,
    reference: DEDICATED_CIRCUIT.reference,
    tone: "todo",
  });

  const permitExempt = !withSurplus || (P <= ACCESS_PERMIT_EXEMPT_MAX_KW && input.urbanLand);
  checks.push({
    key: "access-permit",
    topic: "Permisos de acceso y conexión (de la generación)",
    verdict: permitExempt ? "Exenta" : "Hay que pedirlos",
    detail: !withSurplus
      ? "Sin excedentes, la generación está exenta siempre."
      : permitExempt
        ? `Con excedentes, exenta por ser de ${kw(ACCESS_PERMIT_EXEMPT_MAX_KW)} o menos y estar en suelo urbanizado con dotaciones y servicios.`
        : `Con excedentes, solo se libran las de ${kw(ACCESS_PERMIT_EXEMPT_MAX_KW)} o menos en suelo urbanizado. Se piden a la distribuidora.`,
    reference: ACCESS_PERMIT_REFERENCE,
    tone: permitExempt ? "ok" : "todo",
  });

  if (mode === "compensation") {
    const ok = P <= COMPENSATION_MAX_KW;
    checks.push({
      key: "compensation",
      topic: "Compensación de excedentes",
      verdict: ok ? "Se puede acoger" : "No se puede acoger",
      detail: ok
        ? `Hasta ${kw(COMPENSATION_MAX_KW)}, renovable, con contrato de compensación y sin régimen retributivo. Se descuenta en la factura cada mes, como mucho hasta el valor de la energía comprada.`
        : `La potencia total de producción pasa de ${kw(COMPENSATION_MAX_KW)}.`,
      reference: COMPENSATION_REFERENCE,
      tone: ok ? "todo" : "fail",
    });
  }

  const projectNeeded = P > PROJECT_REQUIRED_ABOVE_KW;
  checks.push({
    key: "project",
    topic: "Documentación técnica",
    verdict: projectNeeded ? "Proyecto" : "Memoria técnica de diseño",
    detail: projectNeeded
      ? `Generadores de más de ${kw(PROJECT_REQUIRED_ABOVE_KW)}: proyecto firmado por técnico titulado competente.`
      : `Generadores de hasta ${kw(PROJECT_REQUIRED_ABOVE_KW)}: basta la memoria técnica de diseño de la empresa instaladora.`,
    reference: PROJECT_REFERENCE,
    tone: "todo",
  });

  const specialist = P >= SPECIALIST_INSTALLER_FROM_KW;
  checks.push({
    key: "installer",
    topic: "Empresa instaladora",
    verdict: specialist ? "Categoría especialista" : "Categoría básica",
    detail: specialist
      ? `Instalaciones generadoras de ${kw(SPECIALIST_INSTALLER_FROM_KW)} o más.`
      : `Por debajo de ${kw(SPECIALIST_INSTALLER_FROM_KW)} basta la categoría básica.`,
    reference: SPECIALIST_INSTALLER_REFERENCE,
    tone: specialist ? "todo" : "ok",
  });

  const exOfficio = P < REGISTRY_EX_OFFICIO_BELOW_KW;
  checks.push({
    key: "registry",
    topic: "Registro de autoconsumo",
    verdict: exOfficio ? "De oficio" : "Hay que tramitarlo",
    detail: exOfficio
      ? "En baja tensión y por debajo de 100 kW, la comunidad autónoma lo inscribe con el certificado de instalación: no hay que pedirlo aparte."
      : "Con 100 kW o más no se inscribe de oficio: hay que tramitar la inscripción ante el órgano competente.",
    reference: REGISTRY_REFERENCE,
    tone: exOfficio ? "ok" : "todo",
  });

  checks.push({
    key: "storage",
    topic: "Baterías",
    verdict: "Permitidas",
    detail: "Con las protecciones de la normativa de seguridad industrial y compartiendo el equipo de medida con la generación o con el consumo.",
    reference: STORAGE_REFERENCE,
    tone: "ok",
  });

  const anyFail = checks.some((check) => check.tone === "fail");
  const cableOk = ampacity !== "too-small" && ampacity !== "not-in-conduit";
  let status: ComplianceStatus = dropOk && !anyFail && cableOk ? "cumple" : "no-cumple";
  if (status === "cumple" && dropPercent >= limit * 0.95) status = "limite";
  // Sin tabla para ese cable no se puede decir que cumple
  if (status !== "no-cumple" && ampacity === "unknown") status = "informativo";

  // ----- Paso a paso -----
  const isSingle = lineType === "singlePhase";
  const Ptext = formatCompact(powerW);
  const gammaText = formatCompact(gamma);
  const inductive = reactanceFactor(sectionMm2, powerFactor);
  const kxFormula = inductive !== 1 ? "kx · " : "";
  const kxValue = inductive !== 1 ? `${formatNumber(inductive, 4)} · ` : "";
  const steps: CalcStep[] = [
    {
      title: "Intensidad máxima del inversor",
      formula: isSingle ? "I = P / (U · cos φ)" : "I = P / (√3 · U · cos φ)",
      substitution: isSingle
        ? `I = ${Ptext} / (${voltageV} · ${formatCompact(powerFactor)})`
        : `I = ${Ptext} / (1,732 · ${voltageV} · ${formatCompact(powerFactor)})`,
      result: `${formatNumber(maxCurrentA, 2)} A`,
    },
    {
      title: `Intensidad para dimensionar el cable (${GENERATOR_CABLE.reference})`,
      formula: "I_cable ≥ 1,25 · I",
      substitution: `I_cable ≥ 1,25 · ${formatNumber(maxCurrentA, 2)}`,
      result: `${formatNumber(designCurrentA, 2)} A`,
    },
    ...(inductive !== 1 ? [reactanceStep(sectionMm2, powerFactor)] : []),
    {
      title: `Caída de tensión con la intensidad nominal (γ = ${gammaText} a ${temperatureC} °C)`,
      formula: isSingle ? `e = ${kxFormula}2 · L · P / (γ · S · U)` : `e = ${kxFormula}L · P / (γ · S · U)`,
      substitution: isSingle
        ? `e = ${kxValue}2 · ${formatCompact(lengthM)} · ${Ptext} / (${gammaText} · ${formatCompact(sectionMm2)} · ${voltageV})`
        : `e = ${kxValue}${formatCompact(lengthM)} · ${Ptext} / (${gammaText} · ${formatCompact(sectionMm2)} · ${voltageV})`,
      result: `${formatNumber(dropV, 3)} V = ${formatNumber(dropPercent, 2)} %`,
    },
    {
      title: `Comparación con el límite (${GENERATOR_CABLE.reference})`,
      formula: "e (%) ≤ 1,5 %",
      substitution: `${formatNumber(dropPercent, 2)} % ${dropOk ? "≤" : ">"} ${formatCompact(limit)} %`,
      result: dropOk ? "CUMPLE" : "NO CUMPLE",
    },
  ];
  if (minimumSectionMm2 !== null) {
    steps.push({
      title: "Sección normalizada mínima por caída de tensión",
      formula: "Primera sección con e (%) ≤ 1,5 %",
      substitution: `S = ${formatCompact(minimumSectionMm2)} mm²`,
      result: `${formatCompact(minimumSectionMm2)} mm²`,
    });
  }

  const conduitText = capacity.conduitA !== null ? `en tubo admite ${formatCompact(capacity.conduitA)} A` : null;
  steps.push({
    title: "Intensidad que admite el cable (ITC-BT-19, tabla 1)",
    formula: "I_cable ≤ I admisible",
    substitution:
      ampacity === "too-small"
        ? `${formatNumber(designCurrentA, 1)} A > ${formatCompact(capacity.maxA!)} A, lo máximo de las tablas`
        : conduitText
          ? `${formatNumber(designCurrentA, 1)} A ${ampacity === "ok" ? "≤" : ">"} ${formatCompact(capacity.conduitA!)} A en tubo`
          : "Sin tabla para este cable",
    result: ampacity === "ok" ? "CUMPLE" : ampacity === "unknown" ? "POR COMPROBAR" : "NO CUMPLE",
  });

  // ----- Avisos -----
  const useInstead = conduitSectionMm2 !== null ? ` En tubo hacen falta ${formatCompact(conduitSectionMm2)} mm².` : "";
  const warnings: CalcWarning[] = [
    {
      code: "check-ampacity",
      message:
        ampacity === "too-small"
          ? `El cable no aguanta: tiene que admitir ${formatNumber(designCurrentA, 1)} A y con esa sección llega como mucho a ${formatCompact(capacity.maxA!)} A.${useInstead}`
          : ampacity === "ok"
            ? `El cable aguanta los ${formatNumber(designCurrentA, 1)} A que pide la norma: ${conduitText}. Si va en una pared aislante, junto a otros circuitos o con más de 40 °C, admite menos: compruébalo en la calculadora de sección de cable. Mira también que la protección lo cubre.`
            : conduitText
              ? `El cable tiene que admitir ${formatNumber(designCurrentA, 1)} A y ${conduitText}.${useInstead} Si no va en tubo (enterrado, en bandeja o sobre la pared), puede que sí valga: compruébalo en la calculadora de sección de cable.`
              : `Comprueba que el cable admite ${formatNumber(designCurrentA, 1)} A según cómo va instalado: el reglamento no da la intensidad de este cable al aire.`,
    },
    {
      code: "installed-power-is-inverter",
      message: `La potencia instalada es la del inversor, no la de los paneles (${INSTALLED_POWER_REFERENCE}).`,
    },
  ];
  if (!dropOk && minimumSectionMm2 === null) {
    warnings.push({
      code: "no-standard-section-complies",
      message: "Ninguna sección normalizada cumple el 1,5 %. Acerca el inversor al punto de conexión o reparte la potencia.",
    });
  }
  if (anyFail) {
    warnings.push({
      code: "requirement-fails",
      message: "Hay algún requisito que no se cumple: mira la tabla de lo que aplica.",
    });
  }

  return {
    label: "Caída de tensión de la línea del inversor",
    value: dropPercent,
    unit: "%",
    decimals: 2,
    status,
    limit: { value: limit, unit: "%", label: "Límite del generador", reference: GENERATOR_CABLE.reference },
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    maxCurrentA,
    designCurrentA,
    dropV,
    dropPercent,
    voltageV,
    minimumSectionMm2,
    suggestedSectionMm2,
    checks,
  };
}
