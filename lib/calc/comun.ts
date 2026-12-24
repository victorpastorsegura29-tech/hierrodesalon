// Piezas comunes a varias calculadoras: validaciones básicas, constantes y reactancia.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { CONDUCTOR_REACTANCE } from "@/lib/normativa/rebt";
import type { CalcStep } from "./tipos";

/** Número mayor que cero. */
export const positiveNumber = z.number().positive().finite();

/** Número mayor o igual que cero. */
export const nonNegativeNumber = z.number().min(0).finite();

/** Número entero mayor o igual que cero (unidades que se cuentan: tomas, viviendas...). */
export const countNumber = z.number().int().min(0).finite();

/** Factor de potencia: mayor que 0 y como máximo 1. */
export const powerFactorNumber = z.number().gt(0).lte(1);

export const SQRT3 = Math.sqrt(3);

/** Tolerancia para que una comparación justa en el límite no falle por redondeos internos. */
export const LIMIT_TOLERANCE = 1e-9;

// ---------------------------------------------------------------------------
// Reactancia en la caída de tensión
// ---------------------------------------------------------------------------

/**
 * Reactancia del conductor como parte de su resistencia (X / R). Hasta 120 mm²
 * es despreciable. Entre dos filas de la tabla se toma la siguiente, que es la
 * más desfavorable. Por encima de 240 mm² la tabla no sigue: como la reactancia
 * casi no depende de la sección y la resistencia sí, se mantiene la X de 240 mm²
 * (criterio de la herramienta).
 */
export function reactanceRatio(sectionMm2: number): number {
  if (sectionMm2 <= CONDUCTOR_REACTANCE.negligibleUpToMm2) return 0;
  const row = CONDUCTOR_REACTANCE.ratios.find((candidate) => sectionMm2 <= candidate.sectionMm2);
  if (row) return row.ratio;
  const last = CONDUCTOR_REACTANCE.ratios[CONDUCTOR_REACTANCE.ratios.length - 1];
  return (last.ratio * sectionMm2) / last.sectionMm2;
}

/**
 * Lo que aumenta la caída de tensión por la reactancia: 1 + (X / R) · tan φ.
 * Vale 1 hasta 120 mm² y siempre que el cos φ sea 1.
 */
export function reactanceFactor(sectionMm2: number, powerFactor: number): number {
  const ratio = reactanceRatio(sectionMm2);
  if (ratio === 0 || powerFactor >= 1) return 1;
  return 1 + ratio * (Math.sqrt(1 - powerFactor * powerFactor) / powerFactor);
}

/** Paso que explica cuánto sube la caída por la reactancia. */
export function reactanceStep(sectionMm2: number, powerFactor: number): CalcStep {
  const ratio = reactanceRatio(sectionMm2);
  const tangent = Math.sqrt(1 - powerFactor * powerFactor) / powerFactor;
  return {
    title: `Reactancia del cable (${CONDUCTOR_REACTANCE.reference})`,
    formula: "kx = 1 + (X / R) · tan φ",
    substitution: `kx = 1 + ${formatCompact(ratio, 3)} · ${formatNumber(tangent, 4)}`,
    result: formatNumber(reactanceFactor(sectionMm2, powerFactor), 4),
  };
}
