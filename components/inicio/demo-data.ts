// Datos de la demostración de la portada y del informe de ejemplo:
// una línea monofásica de vivienda, con cable de cobre y aislamiento de PVC.
// El resultado sale de la misma función que usa la calculadora real.

import { calculateVoltageDrop } from "@/lib/calc/caida-tension";

const powerW = 3000;
const lengthM = 25;
const sectionMm2 = 2.5;

const result = calculateVoltageDrop({
  lineType: "singlePhase",
  load: { kind: "power", powerW },
  lengthM,
  sectionMm2,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
});

export const demo = {
  powerW,
  lengthM,
  sectionMm2,
  voltageV: result.voltageV,
  conductivity: result.conductivity,
  dropV: result.dropV,
  dropPercent: result.dropPercent,
  limitPercent: result.limit?.value ?? 0,
  norm: "REBT · ITC-BT-19",
} as const;
