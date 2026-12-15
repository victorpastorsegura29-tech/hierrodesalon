// Intensidades admisibles que usa la calculadora E2 (Sección de cable).
//
// Fuente: tabla 1 de la ITC-BT-19 del REBT, publicada en el BOE (cobre, aire a
// 40 °C, un solo circuito). Decisión del titular (15/12/2026): la calculadora
// usa esta tabla tal cual. Los valores viven en /lib/normativa/itc-bt-19.ts,
// cotejados casilla a casilla con la imagen del BOE el 14 y el 15/12/2026; este
// archivo solo los ordena como los necesita la calculadora.
//
// Lo que la tabla 1 no trae (aluminio, cables enterrados, otras temperaturas y
// circuitos agrupados) la ITC-BT-19 lo manda a la norma UNE, hoy la
// UNE-HD 60364-5-52:2022, que es de pago. Por eso los factores de corrección
// siguen vacíos: si algún día se cargan, la calculadora los ofrece sola.

import {
  BT19_AMBIENT_TEMPERATURE_C,
  BT19_AMPACITY_COPPER_A,
  BT19_COLUMN,
  BT19_TABLE_NOTES,
  bt19Ampacity,
  type Bt19Method,
} from "@/lib/normativa/itc-bt-19";

/**
 * Métodos de instalación con el nombre que les da la norma UNE. La tabla 1 de
 * la ITC-BT-19 llama "A" al A1 y "B" al B1; el resto se llaman igual.
 */
export type InstallationMethod = "A1" | "A2" | "B1" | "B2" | "C" | "D1" | "D2" | "E" | "F" | "G";

/**
 * Descripción corta de cada método, para el desplegable de la calculadora.
 * De A1 a G, comprobadas con las filas de la tabla 1 de la ITC-BT-19 y sus
 * notas 2, 3 y 4 (canales, bandeja no perforada y bandeja perforada).
 */
export const INSTALLATION_METHOD_NAMES: Record<InstallationMethod, string> = {
  A1: "Conductores aislados en tubo empotrado en pared aislante",
  A2: "Cable multiconductor en tubo empotrado en pared aislante",
  B1: "Conductores aislados en tubo, en superficie o empotrado en obra (o en canal)",
  B2: "Cable multiconductor en tubo, en superficie o empotrado en obra (o en canal)",
  C: "Cable multiconductor sobre la pared o en bandeja no perforada",
  D1: "Cable en conducto enterrado", // VERIFICAR: no está en la tabla 1 de la ITC-BT-19 (solo en la UNE)
  D2: "Cable enterrado directamente", // VERIFICAR: no está en la tabla 1 de la ITC-BT-19 (solo en la UNE)
  E: "Cable multiconductor al aire libre o en bandeja perforada",
  F: "Cables unipolares en contacto, al aire libre o en bandeja perforada",
  G: "Cables unipolares separados al aire libre",
};

export type ConductorMaterial = "copper" | "aluminium";

/** Aislamiento y temperatura máxima de servicio del conductor. */
export type Insulation = "PVC" | "XLPE";

/** Número de conductores cargados del circuito (2 = monofásico, 3 = trifásico). */
export type LoadedConductors = 2 | 3;

/** Una fila de la tabla: sección en mm² e intensidad admisible en amperios. */
export interface AmpacityRow {
  sectionMm2: number;
  ampacityA: number;
}

/** Clave de cada tabla: método + material + aislamiento + conductores cargados. */
export interface AmpacityTable {
  method: InstallationMethod;
  material: ConductorMaterial;
  insulation: Insulation;
  loadedConductors: LoadedConductors;
  /** De dónde salen los valores (p. ej. "ITC-BT-19, tabla 1, columna 5"). */
  reference: string;
  rows: AmpacityRow[];
  /** Avisos propios de la tabla, que la calculadora enseña con el resultado. */
  notes?: string[];
}

/** Factor de corrección por temperatura ambiente distinta de la de referencia. */
export interface TemperatureFactorRow {
  ambientC: number;
  factor: number;
}

/** Factor de corrección por agrupamiento de circuitos. */
export interface GroupingFactorRow {
  circuits: number;
  factor: number;
}

/** Todo lo que necesita la calculadora de sección de cable, en un solo objeto. */
export interface AmpacityData {
  tables: AmpacityTable[];
  /** Temperatura del aire para la que valen las tablas, en °C (si se sabe). */
  referenceAmbientC?: number;
  temperatureFactors: Record<Insulation, TemperatureFactorRow[]>;
  groupingFactors: GroupingFactorRow[];
}

/** Nombre UNE de cada fila de la tabla 1 de la ITC-BT-19. */
const BT19_TO_METHOD: Record<Bt19Method, InstallationMethod> = {
  A: "A1",
  A2: "A2",
  B: "B1",
  B2: "B2",
  C: "C",
  E: "E",
  F: "F",
  G: "G",
};

const SINGLE_CORE_IN_AIR_NOTE = `La tabla 1 de la ITC-BT-19 solo da cables unipolares al aire a partir de ${BT19_TABLE_NOTES.minSectionForSingleCoreInAirMm2} mm²: por debajo hay que consultar la UNE-HD 60364-5-52.`;

/** Pasa la tabla 1 de la ITC-BT-19 a una tabla por método, aislamiento y conductores cargados. */
function tablesFromItcBt19(): AmpacityTable[] {
  const tables: AmpacityTable[] = [];
  for (const bt19Method of Object.keys(BT19_COLUMN) as Bt19Method[]) {
    for (const insulation of ["PVC", "XLPE"] as const) {
      for (const loadedConductors of [2, 3] as const) {
        const column = BT19_COLUMN[bt19Method][insulation][loadedConductors];
        if (column === null) continue;
        const rows = BT19_AMPACITY_COPPER_A.flatMap((row) => {
          const ampacityA = bt19Ampacity(bt19Method, insulation, loadedConductors, row.sectionMm2);
          return ampacityA === null ? [] : [{ sectionMm2: row.sectionMm2, ampacityA }];
        });
        tables.push({
          method: BT19_TO_METHOD[bt19Method],
          material: "copper",
          insulation,
          loadedConductors,
          reference: `ITC-BT-19, tabla 1, columna ${column} (cobre, ${BT19_AMBIENT_TEMPERATURE_C} °C)`,
          rows,
          notes: bt19Method === "F" || bt19Method === "G" ? [SINGLE_CORE_IN_AIR_NOTE] : undefined,
        });
      }
    }
  }
  return tables;
}

/** Tablas de intensidades admisibles: las de la tabla 1 de la ITC-BT-19 (solo cobre). */
export const AMPACITY_TABLES: AmpacityTable[] = tablesFromItcBt19();

/**
 * Factores por temperatura ambiente. VACÍOS: la ITC-BT-19 los manda a la
 * UNE-HD 60364-5-52 (de pago). Sin ellos la calculadora trabaja a 40 °C.
 */
export const TEMPERATURE_FACTORS: Record<Insulation, TemperatureFactorRow[]> = {
  PVC: [],
  XLPE: [],
};

/**
 * Factores por circuitos agrupados. VACÍOS: la ITC-BT-19 los manda a la
 * UNE-HD 60364-5-52 (de pago). Sin ellos la calculadora supone un solo circuito.
 */
export const GROUPING_FACTORS: GroupingFactorRow[] = [];

/** Los datos que usa la web. */
export const NORMATIVE_AMPACITY_DATA: AmpacityData = {
  tables: AMPACITY_TABLES,
  referenceAmbientC: BT19_AMBIENT_TEMPERATURE_C,
  temperatureFactors: TEMPERATURE_FACTORS,
  groupingFactors: GROUPING_FACTORS,
};

/** Frase para la web: qué cubre la tabla y adónde manda la ITC para lo demás. */
export const AMPACITY_SCOPE_NOTE =
  "Intensidades de la tabla 1 de la ITC-BT-19: cobre, aire a 40 °C y un solo circuito. Para aluminio, cables enterrados, otras temperaturas o varios circuitos juntos, la ITC-BT-19 remite a la norma UNE-HD 60364-5-52.";
