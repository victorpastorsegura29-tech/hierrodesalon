// Sección mínima que pide el reglamento según el tramo de la instalación.
// No sale de ningún cálculo: es un mínimo fijo, aunque la intensidad y la caída
// de tensión permitan menos.

import { INDIVIDUAL_LINE, LGA_MIN_SECTION_MM2 } from "@/lib/normativa/edificios";
import type { InstallationMethod } from "@/lib/normativa/intensidades";
import { BT07_MIN_SECTION_MM2 } from "@/lib/normativa/itc-bt-07";
import { dwellingCircuitSpec, type AnyDwellingCircuitCode, type ConductorMaterial, type InstallationStretch } from "@/lib/normativa/rebt";

export interface StretchMinimum {
  sectionMm2: number;
  /** Instrucción de la que sale: "ITC-BT-15". */
  reference: string;
  /** Nombre del tramo dentro de una frase: "una derivación individual". */
  subject: string;
}

export const isIndividualLine = (stretch: InstallationStretch): boolean => stretch.startsWith("di");
export const isGeneralLine = (stretch: InstallationStretch): boolean => stretch.startsWith("lga");

/** Montajes de la ITC-BT-14 y la ITC-BT-15 (apdo. 1): en tubo empotrado, en superficie o enterrado, en canal o en conducto de obra. */
const GENERAL_LINE_METHODS: ReadonlyArray<InstallationMethod> = ["A1", "B1", "D1"]; // con conductores unipolares (ITC-BT-14, apdo. 3)
const INDIVIDUAL_LINE_METHODS: ReadonlyArray<InstallationMethod> = ["A1", "A2", "B1", "B2", "D1"]; // admite multiconductores (ITC-BT-15, apdo. 3)

/**
 * `true` si el reglamento recoge ese montaje en el tramo. La línea general y la
 * derivación individual no pueden ir al aire, sobre la pared, en bandeja ni
 * enterradas sin tubo. En la instalación interior valen todos.
 */
export function stretchAllowsMethod(stretch: InstallationStretch, method: InstallationMethod): boolean {
  if (isGeneralLine(stretch)) return GENERAL_LINE_METHODS.includes(method);
  if (isIndividualLine(stretch)) return INDIVIDUAL_LINE_METHODS.includes(method);
  return true;
}

/** En una vivienda, los conductores son de cobre (ITC-BT-25, apdo. 3, e ITC-BT-26, apdo. 6.1.1). */
export function stretchAllowsMaterial(stretch: InstallationStretch, material: ConductorMaterial): boolean {
  return stretch !== "dwelling" || material === "copper";
}

/**
 * Sección mínima del tramo: 6 mm² en una derivación individual (ITC-BT-15,
 * apdo. 3) y 10 mm² de cobre o 16 mm² de aluminio en la línea general de
 * alimentación (ITC-BT-14, apdo. 3). En una vivienda, la del circuito, si se
 * sabe cuál es (ITC-BT-25, apdo. 3, tabla 1). `null` en el resto de la
 * instalación interior.
 *
 * La derivación individual de aluminio enterrada bajo tubo sube a 16 mm²: la
 * ITC-BT-15 remite a la ITC-BT-07 y no dice de qué material son sus 6 mm². Es
 * una interpretación, la más segura de las dos.
 */
export function stretchMinimum(
  stretch: InstallationStretch,
  material: ConductorMaterial,
  buried = false,
  circuit?: AnyDwellingCircuitCode,
): StretchMinimum | null {
  if (stretch === "dwelling" && circuit) {
    return { sectionMm2: dwellingCircuitSpec(circuit).sectionMm2, reference: "ITC-BT-25", subject: `un circuito ${circuit}` };
  }
  if (isIndividualLine(stretch)) {
    if (buried && material === "aluminium") {
      return { sectionMm2: BT07_MIN_SECTION_MM2.aluminium, reference: "ITC-BT-07", subject: "una línea enterrada de aluminio" };
    }
    return { sectionMm2: INDIVIDUAL_LINE.minSectionMm2, reference: "ITC-BT-15", subject: "una derivación individual" };
  }
  if (isGeneralLine(stretch)) {
    return { sectionMm2: LGA_MIN_SECTION_MM2[material], reference: "ITC-BT-14", subject: "una línea general de alimentación" };
  }
  return null;
}
