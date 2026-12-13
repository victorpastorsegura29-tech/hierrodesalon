// E3 · Potencia, intensidad y tensión (fórmulas generales de corriente alterna).
//
// Conversor en las tres direcciones: con dos de las tres magnitudes y el
// cos φ calcula la tercera, en monofásico y en trifásico.
//
//   Monofásica:  P = U · I · cos φ
//   Trifásica:   P = √3 · U · I · cos φ      (U = tensión entre fases)
//
// Además devuelve la potencia aparente (S) y la reactiva (Q):
//   S = P / cos φ          Q = S · sen φ = √(S² − P²)

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { positiveNumber, powerFactorNumber, SQRT3 } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const lineType = z.enum(["singlePhase", "threePhase"]);

/** Según lo que se quiere calcular, se piden las otras dos magnitudes. */
export const powerInputSchema = z.discriminatedUnion("solveFor", [
  z.object({
    solveFor: z.literal("power"),
    lineType,
    voltageV: positiveNumber,
    currentA: positiveNumber,
    powerFactor: powerFactorNumber,
  }),
  z.object({
    solveFor: z.literal("current"),
    lineType,
    voltageV: positiveNumber,
    powerW: positiveNumber,
    powerFactor: powerFactorNumber,
  }),
  z.object({
    solveFor: z.literal("voltage"),
    lineType,
    currentA: positiveNumber,
    powerW: positiveNumber,
    powerFactor: powerFactorNumber,
  }),
]);

export type PowerInput = z.infer<typeof powerInputSchema>;
export type PowerUnknown = PowerInput["solveFor"];

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface PowerResult extends CalcResult {
  solveFor: PowerUnknown;
  /** Potencia activa, en vatios. */
  powerW: number;
  /** Intensidad, en amperios. */
  currentA: number;
  /** Tensión, en voltios (entre fases en trifásica). */
  voltageV: number;
  /** Potencia aparente, en voltamperios. */
  apparentVA: number;
  /** Potencia reactiva, en voltamperios reactivos. */
  reactiveVar: number;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/** Umbrales a partir de los cuales se avisa (sin bloquear) de un dato poco habitual. */
const UNUSUAL = {
  /** Límite superior de la baja tensión en corriente alterna (REBT, art. 4.1: hasta 1.000 V; comprobado). */
  lowVoltageMaxV: 1000,
  currentA: 1000,
  powerFactor: 0.5,
  /** Desviación respecto a la tensión nominal a partir de la cual se avisa. */
  voltageDeviation: 0.1,
} as const;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/**
 * Calcula la magnitud que falta (potencia, intensidad o tensión).
 * Los datos deben haber pasado antes por `powerInputSchema`.
 */
export function calculatePower(input: PowerInput): PowerResult {
  const isSinglePhase = input.lineType === "singlePhase";
  const k = isSinglePhase ? 1 : SQRT3;
  const kText = isSinglePhase ? "" : "√3 · ";
  const kNumber = isSinglePhase ? "" : "1,732 · ";
  const cos = input.powerFactor;
  const cosText = formatCompact(cos);
  const lineName = isSinglePhase ? "monofásica" : "trifásica";

  let powerW: number;
  let currentA: number;
  let voltageV: number;
  let mainStep: CalcStep;

  if (input.solveFor === "power") {
    voltageV = input.voltageV;
    currentA = input.currentA;
    powerW = k * voltageV * currentA * cos;
    mainStep = {
      title: `Potencia activa (${lineName})`,
      formula: `P = ${kText}U · I · cos φ`,
      substitution: `P = ${kNumber}${formatCompact(voltageV)} · ${formatCompact(currentA)} · ${cosText}`,
      result: `${formatNumber(powerW, 1)} W`,
    };
  } else if (input.solveFor === "current") {
    voltageV = input.voltageV;
    powerW = input.powerW;
    currentA = powerW / (k * voltageV * cos);
    mainStep = {
      title: `Intensidad (${lineName})`,
      formula: `I = P / (${kText}U · cos φ)`,
      substitution: `I = ${formatCompact(powerW)} / (${kNumber}${formatCompact(voltageV)} · ${cosText})`,
      result: `${formatNumber(currentA, 2)} A`,
    };
  } else {
    currentA = input.currentA;
    powerW = input.powerW;
    voltageV = powerW / (k * currentA * cos);
    mainStep = {
      title: `Tensión (${lineName})`,
      formula: `U = P / (${kText}I · cos φ)`,
      substitution: `U = ${formatCompact(powerW)} / (${kNumber}${formatCompact(currentA)} · ${cosText})`,
      result: `${formatNumber(voltageV, 1)} V`,
    };
  }

  const apparentVA = powerW / cos;
  // Con cos φ = 1 la reactiva es exactamente 0 (se evita un resto por redondeo).
  const reactiveVar = cos === 1 ? 0 : Math.sqrt(Math.max(0, apparentVA ** 2 - powerW ** 2));

  const steps: CalcStep[] = [
    mainStep,
    {
      title: "Potencia aparente",
      formula: "S = P / cos φ",
      substitution: `S = ${formatNumber(powerW, 1)} / ${cosText}`,
      result: `${formatNumber(apparentVA, 1)} VA`,
    },
    {
      title: "Potencia reactiva",
      formula: "Q = √(S² − P²)",
      substitution: `Q = √(${formatNumber(apparentVA, 1)}² − ${formatNumber(powerW, 1)}²)`,
      result: `${formatNumber(reactiveVar, 1)} var`,
    },
  ];

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (voltageV > UNUSUAL.lowVoltageMaxV) {
    warnings.push({
      code: "voltage-above-low-voltage",
      message: `${formatCompact(voltageV, 1)} V queda fuera de la baja tensión (hasta ${formatCompact(UNUSUAL.lowVoltageMaxV)} V en alterna). Revisa los datos.`,
    });
  } else if (input.solveFor === "voltage") {
    const nominal = NOMINAL_VOLTAGE[input.lineType];
    if (Math.abs(voltageV - nominal) / nominal > UNUSUAL.voltageDeviation) {
      warnings.push({
        code: "voltage-not-nominal",
        message: `La tensión que sale no se parece a la nominal de una línea ${lineName} (${nominal} V). Comprueba la potencia, la intensidad y el cos φ.`,
      });
    }
  }
  if (currentA > UNUSUAL.currentA) {
    warnings.push({
      code: "current-very-high",
      message: "Más de 1.000 A es poco habitual en baja tensión. Revisa los datos y la unidad de la potencia (W o kW).",
    });
  }
  if (cos < UNUSUAL.powerFactor) {
    warnings.push({
      code: "power-factor-very-low",
      message: "Un cos φ por debajo de 0,5 es muy bajo. Comprueba el dato de la placa.",
    });
  }

  const main =
    input.solveFor === "power"
      ? { label: "Potencia activa", value: powerW, unit: "W", decimals: 1, compactValue: true }
      : input.solveFor === "current"
        ? { label: "Intensidad", value: currentA, unit: "A", decimals: 2 }
        : { label: "Tensión", value: voltageV, unit: "V", decimals: 1 };

  return {
    ...main,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    solveFor: input.solveFor,
    powerW,
    currentA,
    voltageV,
    apparentVA,
    reactiveVar,
  };
}
