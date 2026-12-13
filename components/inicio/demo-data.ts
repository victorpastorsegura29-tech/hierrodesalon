// Datos de la demostración de la portada y del informe de ejemplo:
// una línea monofásica de vivienda, con cable de cobre y aislamiento de PVC.
//
// La fórmula es la de la calculadora E1 (Caída de tensión). Cuando exista
// /lib/calc/caida-tension.ts (fase 2), este archivo usará esa función.

import { CONDUCTIVITY, NOMINAL_VOLTAGE, VOLTAGE_DROP_LIMIT_PERCENT } from "@/lib/normativa/rebt";

const powerW = 3000;
const lengthM = 25;
const sectionMm2 = 2.5;
const voltageV = NOMINAL_VOLTAGE.singlePhase;
const conductivity = CONDUCTIVITY.copper[70];

/** e = 2 · L · P / (γ · S · U) */
const dropV = (2 * lengthM * powerW) / (conductivity * sectionMm2 * voltageV);
const dropPercent = (100 * dropV) / voltageV;

export const demo = {
  powerW,
  lengthM,
  sectionMm2,
  voltageV,
  conductivity,
  dropV,
  dropPercent,
  limitPercent: VOLTAGE_DROP_LIMIT_PERCENT.dwellingInterior,
  norm: "REBT · ITC-BT-19",
} as const;
