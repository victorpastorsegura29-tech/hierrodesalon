// Sección mínima que pide el reglamento según el tramo de la instalación.
// No sale de ningún cálculo: es un mínimo fijo, aunque la intensidad y la caída
// de tensión permitan menos.

import { formatCompact } from "@/lib/formato";
import { INDIVIDUAL_LINE, LGA_MIN_SECTION_MM2 } from "@/lib/normativa/edificios";
import type { InstallationMethod } from "@/lib/normativa/intensidades";
import { BT07_MIN_SECTION_MM2 } from "@/lib/normativa/itc-bt-07";
import { DWELLING_CIRCUIT_CODES, dwellingCircuitSpec, type AnyDwellingCircuitCode, type ConductorMaterial, type InstallationStretch } from "@/lib/normativa/rebt";
import type { CalcStep, CalcWarning } from "./tipos";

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

/** El mayor mínimo de la tabla 1 de la ITC-BT-25: con esta sección vale cualquier circuito de la vivienda. */
const LARGEST_CIRCUIT_MINIMUM_MM2 = Math.max(...DWELLING_CIRCUIT_CODES.map((code) => dwellingCircuitSpec(code).sectionMm2));

/** «2,5 mm² no vale para C3, C4, C8 y C9»: la lista más corta de las dos. */
function circuitsForSection(sectionMm2: number): string {
  const valid = DWELLING_CIRCUIT_CODES.filter((code) => dwellingCircuitSpec(code).sectionMm2 <= sectionMm2);
  const invalid = DWELLING_CIRCUIT_CODES.filter((code) => !valid.includes(code));
  const list = (codes: string[]) => `${codes.slice(0, -1).join(", ")} y ${codes[codes.length - 1]}`;
  // El C12 cuenta como adicional de C5, pero también puede serlo de C3 o de C4 (ITC-BT-25, apdo. 2.3.2)
  const c12Types = (["C3", "C4"] as const).filter((code) => invalid.includes(code));
  const c12 = valid.includes("C12") && c12Types.length > 0 ? `, ni para un C12 adicional de ${c12Types.join(" o ")}` : "";
  return `${formatCompact(sectionMm2)} mm² ${invalid.length <= valid.length ? `no vale para ${list(invalid)}${c12}` : `solo vale para ${list(valid)}`}`;
}

/** Lo que falta por comprobar cuando no se sabe qué circuito es (`CalcResult.pending`). */
export const CIRCUIT_MINIMUM_PENDING = "el mínimo del circuito";

/** `true` si esa sección no vale para todos los circuitos de una vivienda y no se ha dicho cuál es: no se puede decir que cumple. */
export function circuitMinimumUnchecked(stretch: InstallationStretch, sectionMm2: number, circuit?: AnyDwellingCircuitCode): boolean {
  return stretch === "dwelling" && circuit === undefined && sectionMm2 < LARGEST_CIRCUIT_MINIMUM_MM2;
}

/** Avisos de lo que no se sabe del circuito: cuál es o, en un C12, de qué tipo es adicional. */
export function circuitMinimumWarnings(stretch: InstallationStretch, sectionMm2: number, circuit?: AnyDwellingCircuitCode): CalcWarning[] {
  if (circuitMinimumUnchecked(stretch, sectionMm2, circuit)) {
    return [
      {
        code: "circuit-minimum-unchecked",
        message: `Falta comprobar la sección mínima del circuito (ITC-BT-25, tabla 1): ${circuitsForSection(sectionMm2)}. Elige qué circuito es.`,
      },
    ];
  }
  if (stretch === "dwelling" && circuit === "C12" && sectionMm2 < LARGEST_CIRCUIT_MINIMUM_MM2) {
    return [
      {
        code: "circuit-c12-type",
        message: "El C12 se ha contado como adicional de C5. Si lo es de un C3 o un C4, elige ese: su sección mínima es mayor (ITC-BT-25, tabla 1).",
      },
    ];
  }
  return [];
}

export interface CircuitBreakerCheck {
  /** Automático del circuito en la tabla 1 de la ITC-BT-25, en A. */
  maximumA: number;
  exceeded: boolean;
  step: CalcStep;
  /** Vacío si no lo pasa. */
  warnings: CalcWarning[];
}

/**
 * Comprueba el automático contra el del circuito (ITC-BT-25, apdo. 3, tabla 1),
 * igual que la memoria. `null` si no es una vivienda o no se sabe qué circuito es.
 */
export function checkCircuitBreaker(stretch: InstallationStretch, circuit: AnyDwellingCircuitCode | undefined, breakerA: number): CircuitBreakerCheck | null {
  if (stretch !== "dwelling" || circuit === undefined) return null;
  const maximumA = dwellingCircuitSpec(circuit).breakerA;
  const exceeded = breakerA > maximumA;
  const actual = formatCompact(breakerA, 1);
  const c12 = circuit === "C12" ? " Se ha contado como adicional de C5. Si lo es de un C3 o un C4, elige ese: el suyo es mayor." : "";
  return {
    maximumA,
    exceeded,
    step: {
      title: `Automático del ${circuit} (ITC-BT-25, tabla 1)`,
      formula: "In ≤ In del circuito",
      substitution: `${actual} A ${exceeded ? ">" : "≤"} ${maximumA} A`,
      result: exceeded ? "NO CUMPLE" : "CUMPLE",
    },
    warnings: exceeded
      ? [
          {
            code: "circuit-breaker-maximum",
            message: `Un circuito ${circuit} lleva un automático de ${maximumA} A como máximo (ITC-BT-25, tabla 1): con ${actual} A no cumple.${c12}`,
          },
        ]
      : [],
  };
}
