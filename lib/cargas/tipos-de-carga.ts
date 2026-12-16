// Tipos de carga con su cos φ típico, para quien no sabe el cos φ.
//
// OJO: estos cos φ NO vienen en el REBT ni en ninguna norma de instalación.
// Son valores orientativos para rellenar el campo cuando no se tiene la placa
// del aparato; el bueno es siempre el de la placa o la ficha del fabricante.
// Por eso viven aquí y no en lib/normativa. Dos de ellos coinciden con un
// mínimo legal, y un test comprueba que siguen coincidiendo:
//  - Fluorescentes y lámparas de descarga: la ITC-BT-44 obliga a compensar
//    cada lámpara hasta 0,9 como mínimo.
//  - LED de red de más de 25 W: el Reglamento (UE) 2019/2020 les exige un
//    factor de desplazamiento de 0,9 como mínimo.
//
// Las reglas de la norma que dependen del tipo de carga (el 1,8 de la
// ITC-BT-44 en lámparas de descarga y el 125 % de la ITC-BT-47 en motores) sí
// son normativas: sus valores están en lib/normativa/receptores.ts.

import { formatCompact } from "@/lib/formato";
import { SQRT3 } from "@/lib/calc/comun";
import type { LineType } from "@/lib/normativa/rebt";
import {
  DISCHARGE_LAMP_MIN_POWER_FACTOR,
  DISCHARGE_LAMP_VA_PER_W,
  LED_MAINS_MIN_DISPLACEMENT_FACTOR,
  MOTOR_CABLE_CURRENT_FACTOR,
} from "@/lib/normativa/receptores";

export type LoadTypeId =
  | "resistive"
  | "incandescent"
  | "ledLarge"
  | "ledSmall"
  | "discharge"
  | "motorSinglePhase"
  | "motorThreePhase"
  | "mixed";

/** Regla de la norma que acompaña a un tipo de carga. */
export type LoadRule = "discharge" | "motor";

export interface LoadType {
  id: LoadTypeId;
  /** Texto del desplegable. Corto: en un móvil estrecho se corta hacia los 28 caracteres. */
  label: string;
  /** cos φ que se escribe en el campo al elegir este tipo. */
  powerFactor: number;
  /** Una frase sobre de dónde sale el valor. Se ve bajo el desplegable. */
  note: string;
  /** Regla de la norma que hay que avisar con este tipo de carga. */
  rule?: LoadRule;
}

/** Tipos de carga en el orden del desplegable. */
export const LOAD_TYPES: Record<LoadTypeId, LoadType> = {
  resistive: {
    id: "resistive",
    label: "Termo, horno, radiador",
    powerFactor: 1,
    note: "Son resistencias y no desfasan la corriente: su cos φ es 1.",
  },
  incandescent: {
    id: "incandescent",
    label: "Halógenas o incandescentes",
    powerFactor: 1,
    note: "El filamento es una resistencia: cos φ 1. Las de 12 V con transformador dan algo menos.",
  },
  ledLarge: {
    id: "ledLarge",
    label: "LED de más de 25 W (paneles)",
    // Coincide con el mínimo legal de más de 25 W (Reglamento (UE) 2019/2020)
    powerFactor: 0.9,
    note: "La ley exige al menos 0,9 a los LED de red de más de 25 W (Reglamento UE 2019/2020). Muchos dan 0,95.",
  },
  ledSmall: {
    id: "ledSmall",
    label: "Bombillas LED de hasta 25 W",
    // El mínimo legal más bajo con límite (de 5 a 10 W). Las fichas de
    // bombillas corrientes suelen dar 0,5 o 0,6: se toma el lado prudente.
    powerFactor: 0.5,
    note: "La ley pide 0,5 de 5 a 10 W, 0,7 de 10 a 25 W y nada por debajo de 5 W (Reglamento UE 2019/2020). Muchas dan 0,5.",
  },
  discharge: {
    id: "discharge",
    label: "Fluorescentes y de descarga",
    powerFactor: DISCHARGE_LAMP_MIN_POWER_FACTOR,
    note: "La ITC-BT-44 obliga a compensar cada lámpara hasta 0,9 como mínimo.",
    rule: "discharge",
  },
  motorSinglePhase: {
    id: "motorSinglePhase",
    label: "Motor monofásico",
    powerFactor: 0.8,
    note: "En bombas, compresores y ventiladores suele estar entre 0,7 y 0,9 a plena carga, y baja si el motor va con poca carga.",
    rule: "motor",
  },
  motorThreePhase: {
    id: "motorThreePhase",
    label: "Motor trifásico",
    powerFactor: 0.85,
    note: "Suele estar entre 0,75 y 0,9 a plena carga (más bajo en motores pequeños), y baja si el motor va con poca carga.",
    rule: "motor",
  },
  mixed: {
    id: "mixed",
    label: "Mezcla: enchufes, vivienda",
    powerFactor: 0.9,
    note: "Valor de cálculo habitual cuando hay un poco de todo. Si casi todo son resistencias, se acerca a 1.",
  },
};

export const LOAD_TYPE_ORDER: ReadonlyArray<LoadTypeId> = [
  "resistive",
  "incandescent",
  "ledLarge",
  "ledSmall",
  "discharge",
  "motorSinglePhase",
  "motorThreePhase",
  "mixed",
];

/**
 * Texto bajo el desplegable: de dónde sale el valor, o cómo usarlo si aún no
 * se ha elegido nada. `powerFactor` es lo que hay escrito en el campo.
 */
export function loadTypeHint(loadType: LoadTypeId | null, powerFactor: number | null): string {
  if (loadType === null) return "Si no sabes el cos φ, elige qué aparato es y se rellena solo.";
  const type = LOAD_TYPES[loadType];
  if (powerFactor !== null && powerFactor !== type.powerFactor) {
    return `Usas tu propio cos φ; el típico de este tipo es ${formatCompact(type.powerFactor)}. Si sale de la placa del aparato, mejor.`;
  }
  return `${type.note} Valor orientativo: el exacto viene en la placa o la ficha del aparato.`;
}

/** Mínimo legal del factor de desplazamiento de un LED de red de esa potencia; `null` si no hay mínimo. */
export function ledMinimumDisplacementFactor(powerW: number): number | null {
  return LED_MAINS_MIN_DISPLACEMENT_FACTOR.find((tier) => powerW <= tier.upToW)?.minimum ?? null;
}

// ---------------------------------------------------------------------------
// Reglas de la norma según el tipo de carga
// ---------------------------------------------------------------------------

/** ITC-BT-44: carga mínima prevista en VA de una línea con lámparas de descarga que suman `lampPowerW` vatios. */
export function dischargeMinimumVA(lampPowerW: number): number {
  return DISCHARGE_LAMP_VA_PER_W * lampPowerW;
}

/**
 * ITC-BT-44: intensidad que corresponde a esa carga mínima, I = 1,8 · P / U en
 * monofásica y 1,8 · P / (√3 · U) en trifásica (U entre fases).
 */
export function dischargeMinimumCurrent(lampPowerW: number, lineType: LineType, voltageV: number): number {
  const k = lineType === "singlePhase" ? 1 : SQRT3;
  return dischargeMinimumVA(lampPowerW) / (k * voltageV);
}

/** ITC-BT-44, al revés: lo que pueden sumar como mucho las lámparas de descarga en una línea calculada para `powerW`. */
export function dischargeMaxLampPower(powerW: number): number {
  return powerW / DISCHARGE_LAMP_VA_PER_W;
}

/** ITC-BT-47: intensidad para elegir el cable de un solo motor (125 % de la de plena carga). */
export function motorCableCurrent(fullLoadCurrentA: number): number {
  return MOTOR_CABLE_CURRENT_FACTOR * fullLoadCurrentA;
}
