// T5 · Conversor de unidades de señal (fórmulas generales, red de 75 Ω).
//
// Convierte un nivel de señal entre dBµV, dBmV, dBm y mW. Todo pasa por dBµV:
//
//   dBmV = dBµV − 60
//   dBm  = dBµV − (90 + 10 · log10(Z))        con Z = 75 Ω  →  dBm = dBµV − 108,75
//   mW   = 10 ^ (dBm / 10)
//
// De dónde sale el 108,75: P = U² / Z. En decibelios, con U en µV y P en mW:
//   dBm = dBµV − 120 (de µV a V) − 10 · log10(Z) + 30 (de W a mW)

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Constantes de conversión (salen de la definición de cada unidad)
// ---------------------------------------------------------------------------

/** 1 mV = 1.000 µV  →  20 · log10(1.000) = 60 dB. */
export const DBUV_TO_DBMV_OFFSET = 60;

/** Diferencia entre dBµV y dBm sobre la impedancia de la red: 90 + 10 · log10(Z). */
export const DBUV_TO_DBM_OFFSET = 90 + 10 * Math.log10(RTV_IMPEDANCE_OHM);

/**
 * Niveles que se convierten (criterio de la herramienta, no de la norma). Fuera de
 * aquí no hay ninguna señal real: por debajo de -40 dBµV todo es ruido y 200 dBµV
 * son 10.000 V. Casi siempre es un número mal escrito o la unidad equivocada.
 */
export const LEVEL_RANGE_DBUV = { min: -40, max: 200 } as const;

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const SIGNAL_UNITS = ["dBµV", "dBmV", "dBm", "mW"] as const;
export type SignalUnit = (typeof SIGNAL_UNITS)[number];

const signalUnit = z.enum(SIGNAL_UNITS);

function toDbuv(value: number, from: SignalUnit): number {
  switch (from) {
    case "dBµV":
      return value;
    case "dBmV":
      return value + DBUV_TO_DBMV_OFFSET;
    case "dBm":
      return value + DBUV_TO_DBM_OFFSET;
    case "mW":
      return 10 * Math.log10(value) + DBUV_TO_DBM_OFFSET;
  }
}

/** Si el nivel, escrito en su unidad, entra en `LEVEL_RANGE_DBUV`. */
export function isLevelInRange(value: number, from: SignalUnit): boolean {
  const dBuV = toDbuv(value, from);
  return dBuV >= LEVEL_RANGE_DBUV.min && dBuV <= LEVEL_RANGE_DBUV.max;
}

export const signalUnitsInputSchema = z
  .object({
    /** Nivel que se quiere convertir. Los decibelios pueden ser negativos; los mW, no. */
    value: z.number().finite(),
    from: signalUnit,
    to: signalUnit,
  })
  .refine((input) => input.from !== "mW" || input.value > 0, {
    message: "La potencia en mW tiene que ser mayor que cero.",
    path: ["value"],
    abort: true,
  })
  .refine((input) => isLevelInRange(input.value, input.from), {
    message: "Un nivel así no existe en una instalación. Comprueba el número y la unidad.",
    path: ["value"],
  });

export type SignalUnitsInput = z.infer<typeof signalUnitsInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface SignalUnitsResult extends CalcResult {
  dBuV: number;
  dBmV: number;
  dBm: number;
  /** Potencia en milivatios. */
  mW: number;
  /** Tensión eficaz sobre la impedancia de la red, en microvoltios. */
  microvolts: number;
}

/** Una potencia escrita en la unidad que mejor se lee: 1,33 · 10⁻⁵ mW → 13,3 nW. */
export interface ScaledPower {
  value: number;
  unit: "W" | "mW" | "µW" | "nW" | "pW" | "fW";
}

const POWER_SCALES: Array<{ unit: ScaledPower["unit"]; mW: number }> = [
  { unit: "W", mW: 1e3 },
  { unit: "mW", mW: 1 },
  { unit: "µW", mW: 1e-3 },
  { unit: "nW", mW: 1e-6 },
  { unit: "pW", mW: 1e-9 },
  { unit: "fW", mW: 1e-12 },
];

/** Elige el múltiplo con el que la cifra queda entre 1 y 1.000. */
export function scalePower(mW: number): ScaledPower {
  for (const scale of POWER_SCALES) {
    if (mW >= scale.mW) return { value: mW / scale.mW, unit: scale.unit };
  }
  const smallest = POWER_SCALES[POWER_SCALES.length - 1];
  return { value: mW / smallest.mW, unit: smallest.unit };
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/** Fuera de este margen, el nivel es poco habitual en una red de RTV y se avisa. */
const UNUSUAL_DBUV = { min: 0, max: 130 } as const;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

const signed = (value: number, decimals = 2) => (value < 0 ? `(${formatNumber(value, decimals)})` : formatNumber(value, decimals));

/**
 * Convierte un nivel de señal entre unidades.
 * Los datos deben haber pasado antes por `signalUnitsInputSchema`.
 */
export function convertSignalUnits(input: SignalUnitsInput): SignalUnitsResult {
  const { value, from, to } = input;
  const offsetText = formatNumber(DBUV_TO_DBM_OFFSET, 2);

  const dBuV = toDbuv(value, from);
  const dBmV = dBuV - DBUV_TO_DBMV_OFFSET;
  const dBm = dBuV - DBUV_TO_DBM_OFFSET;
  const mW = 10 ** (dBm / 10);
  const microvolts = 10 ** (dBuV / 20);

  // ----- Paso a paso: primero a dBµV y de ahí a la unidad pedida -----
  const steps: CalcStep[] = [];
  if (from === "dBmV") {
    steps.push({
      title: "De dBmV a dBµV",
      formula: "dBµV = dBmV + 60",
      substitution: `dBµV = ${signed(value)} + 60`,
      result: `${formatNumber(dBuV, 2)} dBµV`,
    });
  } else if (from === "dBm") {
    steps.push({
      title: `De dBm a dBµV (sobre ${RTV_IMPEDANCE_OHM} Ω)`,
      formula: "dBµV = dBm + 90 + 10 · log10(Z)",
      substitution: `dBµV = ${signed(value)} + ${offsetText}`,
      result: `${formatNumber(dBuV, 2)} dBµV`,
    });
  } else if (from === "mW") {
    steps.push(
      {
        title: "De mW a dBm",
        formula: "dBm = 10 · log10(P)",
        substitution: `dBm = 10 · log10(${formatCompact(value, 9)})`,
        result: `${formatNumber(dBm, 2)} dBm`,
      },
      {
        title: `De dBm a dBµV (sobre ${RTV_IMPEDANCE_OHM} Ω)`,
        formula: "dBµV = dBm + 90 + 10 · log10(Z)",
        substitution: `dBµV = ${signed(dBm)} + ${offsetText}`,
        result: `${formatNumber(dBuV, 2)} dBµV`,
      },
    );
  }

  if (to === "dBmV" && from !== "dBmV") {
    steps.push({
      title: "De dBµV a dBmV",
      formula: "dBmV = dBµV − 60",
      substitution: `dBmV = ${signed(dBuV)} − 60`,
      result: `${formatNumber(dBmV, 2)} dBmV`,
    });
  }
  if ((to === "dBm" || to === "mW") && from !== "dBm" && from !== "mW") {
    steps.push({
      title: `De dBµV a dBm (sobre ${RTV_IMPEDANCE_OHM} Ω)`,
      formula: "dBm = dBµV − (90 + 10 · log10(Z))",
      substitution: `dBm = ${signed(dBuV)} − ${offsetText}`,
      result: `${formatNumber(dBm, 2)} dBm`,
    });
  }
  const scaled = scalePower(mW);
  if (to === "mW" && from !== "mW") {
    steps.push({
      title: "De dBm a potencia",
      formula: "P (mW) = 10 ^ (dBm / 10)",
      substitution: `P = 10 ^ (${formatNumber(dBm, 2)} / 10)`,
      result: scaled.unit === "mW" ? `${formatNumber(mW, 3)} mW` : `${formatNumber(scaled.value, 3)} ${scaled.unit}`,
    });
  }
  if (steps.length === 0) {
    steps.push({
      title: "Misma unidad de entrada y de salida",
      formula: "Sin conversión",
      substitution: `${formatCompact(value, 6)} ${from}`,
      result: `${formatCompact(value, 6)} ${to}`,
    });
  }

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (dBuV > UNUSUAL_DBUV.max) {
    warnings.push({
      code: "level-very-high",
      message: `${formatNumber(dBuV, 1)} dBµV es un nivel muy alto para una red de RTV. Comprueba el valor y la unidad de partida.`,
    });
  } else if (dBuV < UNUSUAL_DBUV.min) {
    warnings.push({
      code: "level-very-low",
      message: `${formatNumber(dBuV, 1)} dBµV es un nivel muy bajo, por debajo de 1 µV. Comprueba el valor y la unidad de partida.`,
    });
  }

  const main =
    to === "dBµV"
      ? { value: dBuV, unit: "dBµV", decimals: 2 }
      : to === "dBmV"
        ? { value: dBmV, unit: "dBmV", decimals: 2 }
        : to === "dBm"
          ? { value: dBm, unit: "dBm", decimals: 2 }
          : // La potencia se muestra en el múltiplo que mejor se lee (µW, nW...)
            { value: scaled.value, unit: scaled.unit, decimals: 3 };

  return {
    label: to === "mW" ? "Potencia" : `Nivel en ${to}`,
    ...main,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    dBuV,
    dBmV,
    dBm,
    mW,
    microvolts,
  };
}
