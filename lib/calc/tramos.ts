// Sección mínima que pide el reglamento según el tramo de la instalación.
// No sale de ningún cálculo: es un mínimo fijo, aunque la intensidad y la caída
// de tensión permitan menos.

import { INDIVIDUAL_LINE, LGA_MIN_SECTION_MM2 } from "@/lib/normativa/edificios";
import type { ConductorMaterial, InstallationStretch } from "@/lib/normativa/rebt";

export interface StretchMinimum {
  sectionMm2: number;
  /** Instrucción de la que sale: "ITC-BT-15". */
  reference: string;
  /** Nombre del tramo dentro de una frase: "una derivación individual". */
  subject: string;
}

export const isIndividualLine = (stretch: InstallationStretch): boolean => stretch.startsWith("di");
export const isGeneralLine = (stretch: InstallationStretch): boolean => stretch.startsWith("lga");

/**
 * Sección mínima del tramo: 6 mm² en una derivación individual (ITC-BT-15,
 * apdo. 3) y 10 mm² de cobre o 16 mm² de aluminio en la línea general de
 * alimentación (ITC-BT-14, apdo. 3). `null` en la instalación interior.
 */
export function stretchMinimum(stretch: InstallationStretch, material: ConductorMaterial): StretchMinimum | null {
  if (isIndividualLine(stretch)) {
    return { sectionMm2: INDIVIDUAL_LINE.minSectionMm2, reference: "ITC-BT-15", subject: "una derivación individual" };
  }
  if (isGeneralLine(stretch)) {
    return { sectionMm2: LGA_MIN_SECTION_MM2[material], reference: "ITC-BT-14", subject: "una línea general de alimentación" };
  }
  return null;
}
