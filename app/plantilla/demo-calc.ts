// Cálculo de MUESTRA para enseñar la plantilla de calculadora (fase 1).
// No es una de las calculadoras del producto: se borrará cuando la primera
// calculadora real (E1, caída de tensión) use la plantilla.
//
// Sigue la misma forma que tendrán todas: función pura que recibe datos y
// devuelve resultado + pasos + avisos.

import type { CalcResult, CalcWarning, ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";

export type LineType = "singlePhase" | "threePhase";

export interface DemoInput {
  lineType: LineType;
  /** Intensidad en amperios. */
  currentA: number;
  /** Factor de potencia, entre 0 y 1. */
  powerFactor: number;
  /** Potencia máxima disponible en kW (hace de "límite" en la muestra). */
  availablePowerKw: number;
}

/** Margen por debajo del límite que se considera "al límite" (solo en la muestra). */
const NEAR_LIMIT_RATIO = 0.95;

export function calculateDemoPower(input: DemoInput): CalcResult | null {
  const { lineType, currentA, powerFactor, availablePowerKw } = input;
  if (!(currentA > 0) || !(powerFactor > 0 && powerFactor <= 1) || !(availablePowerKw > 0)) return null;

  const voltage = NOMINAL_VOLTAGE[lineType];
  const isThreePhase = lineType === "threePhase";
  const powerW = (isThreePhase ? Math.sqrt(3) : 1) * voltage * currentA * powerFactor;
  const powerKw = powerW / 1000;

  let status: ComplianceStatus = "cumple";
  if (powerKw > availablePowerKw) status = "no-cumple";
  else if (powerKw >= availablePowerKw * NEAR_LIMIT_RATIO) status = "limite";

  const warnings: CalcWarning[] = [];
  if (currentA > 1000) {
    warnings.push({
      code: "current-very-high",
      message: "Más de 1.000 A es poco habitual en baja tensión. Revisa la intensidad.",
    });
  }
  if (powerFactor < 0.5) {
    warnings.push({
      code: "power-factor-very-low",
      message: "Un cos φ por debajo de 0,5 es muy bajo. Comprueba el dato de la placa.",
    });
  }

  const cos = formatCompact(powerFactor);
  const amps = formatCompact(currentA);

  return {
    label: "Potencia activa",
    value: powerKw,
    unit: "kW",
    decimals: 2,
    status,
    limit: {
      value: availablePowerKw,
      unit: "kW",
      label: "Potencia disponible",
      reference: "dato de la muestra",
    },
    steps: [
      {
        title: isThreePhase ? "Potencia activa en trifásica" : "Potencia activa en monofásica",
        formula: isThreePhase ? "P = √3 · U · I · cos φ" : "P = U · I · cos φ",
        substitution: isThreePhase ? `P = 1,732 · ${voltage} · ${amps} · ${cos}` : `P = ${voltage} · ${amps} · ${cos}`,
        result: `${formatNumber(powerW, 0)} W`,
      },
      {
        title: "Paso a kilovatios",
        formula: "P (kW) = P (W) / 1.000",
        substitution: `P = ${formatNumber(powerW, 0)} / 1.000`,
        result: `${formatNumber(powerKw, 2)} kW`,
      },
    ],
    warnings,
    normativeVersion: NORMATIVE_VERSION,
  };
}
