// Grado de electrificación de una vivienda (ITC-BT-10 e ITC-BT-25).
// Lo comparten la previsión de cargas (E4) y los circuitos de vivienda (E5).

import { formatCompact } from "@/lib/formato";
import {
  DWELLING_CIRCUITS,
  ELECTRIFICATION_MIN_POWER_W,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  NOMINAL_VOLTAGE,
  type ElectrificationGrade,
} from "@/lib/normativa/rebt";

/** Lista de comprobación: cada condición, por sí sola, obliga a electrificación elevada. */
export interface GradeChecklist {
  /** Superficie útil mayor de 160 m². */
  largeSurface: boolean;
  /** Más puntos de luz de los que admite un circuito C1. */
  manyLightPoints: boolean;
  /** Más tomas de uso general de las que admite un circuito C2. */
  manyGeneralSockets: boolean;
  /** Más tomas de baño y cocina de las que admite un circuito C5. */
  manyWetSockets: boolean;
  electricHeating: boolean;
  airConditioning: boolean;
  dryer: boolean;
  /** Automatización, gestión técnica de la energía y seguridad. */
  automation: boolean;
  /** Recarga de vehículo eléctrico en vivienda unifamiliar (ITC-BT-10, apdo. 2.1.2, e ITC-BT-52). */
  evCharging: boolean;
}

export type GradeCondition = keyof GradeChecklist;

/** Texto de cada condición, con los umbrales que salen del archivo de normativa. */
export const GRADE_CONDITION_LABELS: Record<GradeCondition, string> = {
  largeSurface: `Superficie útil mayor de ${formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m²`,
  manyLightPoints: `Más de ${DWELLING_CIRCUITS.C1.maxPoints} puntos de luz`,
  manyGeneralSockets: `Más de ${DWELLING_CIRCUITS.C2.maxPoints} tomas de uso general`,
  manyWetSockets: `Más de ${DWELLING_CIRCUITS.C5.maxPoints} tomas en baños y cocina`,
  electricHeating: "Calefacción eléctrica",
  airConditioning: "Aire acondicionado",
  dryer: "Secadora independiente",
  automation: "Automatización, gestión de la energía o seguridad",
  evCharging: "Recarga de vehículo eléctrico (vivienda unifamiliar)",
};

export const GRADE_NAMES: Record<ElectrificationGrade, string> = {
  basic: "Básica",
  high: "Elevada",
};

export interface GradeOutcome {
  grade: ElectrificationGrade;
  /** Condiciones que obligan a electrificación elevada (vacío si es básica). */
  reasons: GradeCondition[];
  /** Potencia mínima a prever para ese grado, en vatios. */
  minPowerW: number;
  /** Intensidad que corresponde a esa potencia a 230 V, en amperios. */
  mainBreakerA: number;
}

const CONDITIONS = Object.keys(GRADE_CONDITION_LABELS) as GradeCondition[];

/** Decide el grado de electrificación a partir de la lista de comprobación. */
export function determineGrade(checklist: GradeChecklist): GradeOutcome {
  const reasons = CONDITIONS.filter((condition) => checklist[condition]);
  const grade: ElectrificationGrade = reasons.length > 0 ? "high" : "basic";
  const minPowerW = ELECTRIFICATION_MIN_POWER_W[grade];
  return { grade, reasons, minPowerW, mainBreakerA: minPowerW / NOMINAL_VOLTAGE.singlePhase };
}
