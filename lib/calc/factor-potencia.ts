// E7 · Corrección del factor de potencia (batería de condensadores).
//
//   Qc = P · (tan φ1 − tan φ2)
//   Con la factura:  tan φ1 = energía reactiva / energía activa,  P = energía activa / horas
//
// La batería se redondea a escalones hacia arriba, siempre que la red no quede
// capacitiva (ITC-BT-43, apdo. 2.7). Los precios de la energía reactiva y el
// 33 % que no se cobra salen de /lib/normativa/reactiva.ts.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { CAPACITOR_RULES, COMPENSATION_REFERENCE, REACTIVE_BILLING } from "@/lib/normativa/reactiva";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { LIMIT_TOLERANCE, nonNegativeNumber, positiveNumber, powerFactorNumber, SQRT3 } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

/** Frecuencia de la red, en hercios. */
const FREQUENCY_HZ = 50;

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const compensationInputSchema = z.object({
  lineType: z.enum(["singlePhase", "threePhase"]),
  load: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("power"), powerW: positiveNumber, powerFactor: powerFactorNumber }),
    /** Consumos de un mes de la factura, con las horas en que funciona la instalación. */
    z.object({ kind: z.literal("bill"), activeKwh: positiveNumber, reactiveKvarh: nonNegativeNumber, hours: positiveNumber.max(744) }),
  ]),
  targetPowerFactor: powerFactorNumber,
  /** Tamaño del escalón de la batería, en kvar. */
  stepKvar: positiveNumber,
});

export type CompensationInput = z.infer<typeof compensationInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface ReactiveBill {
  /** Energía reactiva que se cobra al mes: lo que pasa del 33 % de la activa, en kVArh. */
  excessKvarh: number;
  /** Recargo al mes antes de impuestos, en euros. */
  cost: number;
}

export interface CompensationResult extends CalcResult {
  powerW: number;
  /** cos φ de partida. */
  powerFactor: number;
  /** Potencia reactiva que hay que compensar, en kvar (igual que `value`). */
  neededKvar: number;
  /** Batería recomendada, en kvar, y número de escalones. 0 si no hace falta o si el escalón es demasiado grande. */
  bankKvar: number;
  bankSteps: number;
  /** cos φ con la batería recomendada. */
  finalPowerFactor: number;
  currentBeforeA: number;
  currentAfterA: number;
  /** Intensidad nominal de la batería, en amperios. */
  bankCurrentA: number;
  /** Intensidad que debe soportar su aparamenta (ITC-BT-48). */
  switchgearA: { min: number; max: number };
  /** Capacidad: total en monofásica y por fase, en triángulo, en trifásica (µF). */
  capacitanceUf: number;
  /** Recargo por reactiva antes y después. `null` si no se ha metido la factura. */
  bill: { before: ReactiveBill; after: ReactiveBill } | null;
}

// ---------------------------------------------------------------------------
// Piezas del cálculo
// ---------------------------------------------------------------------------

const tangent = (cos: number) => Math.sqrt(1 - cos * cos) / cos;
const round2 = (value: number) => Math.round(value * 100 + LIMIT_TOLERANCE) / 100;

/** Recargo por energía reactiva de un mes (peajes de la CNMC). El cos φ se redondea a dos decimales. */
export function reactiveBill(activeKwh: number, reactiveKvarh: number): ReactiveBill {
  const excessKvarh = Math.max(0, reactiveKvarh - REACTIVE_BILLING.freeRatio * activeKwh);
  const cos = round2(activeKwh / Math.hypot(activeKwh, reactiveKvarh));
  const price = REACTIVE_BILLING.prices.find((row) => cos >= row.minPowerFactor)!.eurPerKvarh;
  return { excessKvarh, cost: excessKvarh * price };
}

/** Escalones que hacen falta sin que la red quede capacitiva: hacia arriba y, si se pasa, uno menos. */
function bankSteps(neededKvar: number, reactiveKvar: number, stepKvar: number): number {
  const up = Math.ceil((neededKvar / stepKvar) * (1 - LIMIT_TOLERANCE));
  return up * stepKvar <= reactiveKvar * (1 + LIMIT_TOLERANCE) ? up : up - 1;
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/**
 * Batería de condensadores para llegar al cos φ pedido. Los datos deben haber
 * pasado antes por `compensationInputSchema`.
 */
export function calculateCompensation(input: CompensationInput): CompensationResult {
  const { load, lineType, targetPowerFactor, stepKvar } = input;
  const isBill = load.kind === "bill";
  const powerKw = isBill ? load.activeKwh / load.hours : load.powerW / 1000;
  const tan1 = isBill ? load.reactiveKvarh / load.activeKwh : tangent(load.powerFactor);
  const powerFactor = isBill ? 1 / Math.sqrt(1 + tan1 * tan1) : load.powerFactor;
  const tan2 = tangent(targetPowerFactor);
  const reactiveKvar = powerKw * tan1;
  const neededKvar = Math.max(0, powerKw * (tan1 - tan2));
  const needed = neededKvar > LIMIT_TOLERANCE * Math.max(1, powerKw);

  const steps = needed ? bankSteps(neededKvar, reactiveKvar, stepKvar) : 0;
  const bankKvar = steps * stepKvar;
  const finalReactiveKvar = Math.max(0, reactiveKvar - bankKvar);
  const apparentAfter = Math.hypot(powerKw, finalReactiveKvar);
  const finalPowerFactor = powerKw / apparentAfter;

  const voltageV = NOMINAL_VOLTAGE[lineType];
  const k = lineType === "singlePhase" ? 1 : SQRT3;
  const amps = (kva: number) => (1000 * kva) / (k * voltageV);
  const currentBeforeA = amps(Math.hypot(powerKw, reactiveKvar));
  const currentAfterA = amps(apparentAfter);
  const bankCurrentA = amps(bankKvar);
  const { switchgearFactor } = CAPACITOR_RULES;
  const omega = 2 * Math.PI * FREQUENCY_HZ;
  const branches = lineType === "singlePhase" ? 1 : 3;
  const capacitanceUf = (bankKvar * 1000 * 1e6) / (branches * omega * voltageV * voltageV);

  const bill = isBill
    ? {
        before: reactiveBill(load.activeKwh, load.reactiveKvarh),
        after: reactiveBill(load.activeKwh, Math.max(0, load.reactiveKvarh - bankKvar * load.hours)),
      }
    : null;

  // ----- Paso a paso -----
  const kw = formatCompact(powerKw, 2);
  const calcSteps: CalcStep[] = [];
  if (isBill) {
    calcSteps.push(
      {
        title: "Factor de potencia de la factura",
        formula: "tan φ1 = energía reactiva / energía activa",
        substitution: `tan φ1 = ${formatCompact(load.reactiveKvarh)} / ${formatCompact(load.activeKwh)} = ${formatNumber(tan1, 3)}`,
        result: `cos φ1 = ${formatNumber(powerFactor, 2)}`,
      },
      {
        title: "Potencia media",
        formula: "P = energía activa / horas",
        substitution: `P = ${formatCompact(load.activeKwh)} / ${formatCompact(load.hours)}`,
        result: `${kw} kW`,
      },
    );
  }
  calcSteps.push({
    title: "Tangentes de φ",
    formula: "tan φ = √(1 − cos² φ) / cos φ",
    substitution: `cos φ1 = ${formatCompact(powerFactor, 3)} y cos φ2 = ${formatCompact(targetPowerFactor, 3)}`,
    result: `${formatNumber(tan1, 3)} y ${formatNumber(tan2, 3)}`,
  });
  calcSteps.push({
    title: "Potencia reactiva que hay que compensar",
    formula: "Qc = P · (tan φ1 − tan φ2)",
    substitution: `Qc = ${kw} · (${formatNumber(tan1, 3)} − ${formatNumber(tan2, 3)})`,
    result: needed ? `${formatNumber(neededKvar, 2)} kvar` : "No hace falta",
  });
  if (steps > 0) {
    calcSteps.push(
      {
        title: "Batería, en escalones",
        formula: "Escalones enteros, sin que la red quede capacitiva",
        substitution: `${steps} × ${formatCompact(stepKvar)} kvar`,
        result: `${formatCompact(bankKvar, 2)} kvar`,
      },
      {
        title: "Factor de potencia con la batería",
        formula: "cos φ = P / √(P² + (Q − Qbat)²)",
        substitution: `cos φ = ${kw} / √(${kw}² + (${formatCompact(reactiveKvar, 2)} − ${formatCompact(bankKvar, 2)})²)`,
        result: formatNumber(finalPowerFactor, 3),
      },
      {
        title: "Intensidad en la línea, antes y después",
        formula: lineType === "singlePhase" ? "I = P / (U · cos φ)" : "I = P / (√3 · U · cos φ)",
        substitution: `U = ${voltageV} V`,
        result: `${formatNumber(currentBeforeA, 1)} A → ${formatNumber(currentAfterA, 1)} A`,
      },
      {
        title: `Aparamenta de la batería (${CAPACITOR_RULES.reference})`,
        formula: `De ${formatCompact(switchgearFactor.min)} a ${formatCompact(switchgearFactor.max)} veces su intensidad nominal`,
        substitution: `In = ${formatNumber(bankCurrentA, 1)} A`,
        result: `${formatNumber(switchgearFactor.min * bankCurrentA, 1)} a ${formatNumber(switchgearFactor.max * bankCurrentA, 1)} A`,
      },
    );
  }
  if (bill) {
    calcSteps.push({
      title: `Reactiva que se cobra (${REACTIVE_BILLING.ruleReference})`,
      formula: "Reactiva − 33 % de la activa",
      substitution: `${formatCompact(isBill ? load.reactiveKvarh : 0)} − 0,33 · ${formatCompact(isBill ? load.activeKwh : 0)}`,
      result: `${formatNumber(bill.before.excessKvarh, 0)} kVArh al mes`,
    });
  }

  // ----- Avisos -----
  const warnings: CalcWarning[] = [];
  if (needed && steps === 0) {
    warnings.push({
      code: "step-too-big",
      message: `Un solo escalón de ${formatCompact(stepKvar)} kvar ya dejaría la red capacitiva, y el reglamento no lo permite (${COMPENSATION_REFERENCE}). Elige escalones más pequeños.`,
    });
  } else if (needed && finalPowerFactor < targetPowerFactor * (1 - LIMIT_TOLERANCE)) {
    warnings.push({
      code: "below-target",
      message: `Con escalones de ${formatCompact(stepKvar)} kvar se queda en cos φ ${formatNumber(finalPowerFactor, 2)}: uno más dejaría la red capacitiva (${COMPENSATION_REFERENCE}). Con escalones más pequeños te acercas más.`,
    });
  }
  if (powerFactor < 0.3) {
    warnings.push({ code: "power-factor-low", message: "Un cos φ tan bajo es raro. Comprueba el dato." });
  }

  return {
    label: "Reactiva que compensar",
    value: neededKvar,
    unit: "kvar",
    decimals: neededKvar >= 100 ? 0 : neededKvar >= 10 ? 1 : 2,
    status: "informativo",
    steps: calcSteps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    powerW: powerKw * 1000,
    powerFactor,
    neededKvar,
    bankKvar,
    bankSteps: steps,
    finalPowerFactor,
    currentBeforeA,
    currentAfterA,
    bankCurrentA,
    switchgearA: { min: switchgearFactor.min * bankCurrentA, max: switchgearFactor.max * bankCurrentA },
    capacitanceUf,
    bill,
  };
}
