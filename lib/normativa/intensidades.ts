// Intensidades admisibles (UNE-HD 60364-5-52) y factores de corrección.
//
// La norma UNE es de pago y sus tablas NO se incluyen: este archivo deja la
// estructura preparada y vacía para que el titular cargue los valores a partir
// de su documentación. Lo usará la calculadora E2 (Sección de cable).
//
// VERIFICAR: todo el contenido de este archivo está pendiente de rellenar.

/** Métodos de instalación de referencia de la norma. */
export type InstallationMethod = "A1" | "A2" | "B1" | "B2" | "C" | "D1" | "D2" | "E" | "F";

/**
 * Descripción corta de cada método, para el desplegable de la calculadora.
 * VERIFICAR: comprobar las descripciones con la tabla de métodos de la norma.
 */
export const INSTALLATION_METHOD_NAMES: Record<InstallationMethod, string> = {
  A1: "Conductores aislados en tubo, en pared aislante", // VERIFICAR
  A2: "Cable multiconductor en tubo, en pared aislante", // VERIFICAR
  B1: "Conductores aislados en tubo, sobre pared o empotrado en obra", // VERIFICAR
  B2: "Cable multiconductor en tubo, sobre pared o empotrado en obra", // VERIFICAR
  C: "Cable fijado directamente sobre la pared", // VERIFICAR
  D1: "Cable en conducto enterrado", // VERIFICAR
  D2: "Cable enterrado directamente", // VERIFICAR
  E: "Cable multiconductor al aire libre o en bandeja perforada", // VERIFICAR
  F: "Cables unipolares en contacto, al aire libre o en bandeja perforada", // VERIFICAR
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
  /** Tabla de la norma de la que salen los valores (p. ej. "Tabla B.52.2"). */
  reference: string;
  rows: AmpacityRow[];
}

/** Tablas de intensidades admisibles. PENDIENTE: las rellena el titular. */
export const AMPACITY_TABLES: AmpacityTable[] = [
  // Ejemplo de la forma que tendrá cada tabla (sin valores reales):
  // {
  //   method: "B1",
  //   material: "copper",
  //   insulation: "PVC",
  //   loadedConductors: 2,
  //   reference: "UNE-HD 60364-5-52, tabla ...",
  //   rows: [
  //     { sectionMm2: 1.5, ampacityA: 0 },
  //     { sectionMm2: 2.5, ampacityA: 0 },
  //   ],
  // },
];

/** Factor de corrección por temperatura ambiente distinta de la de referencia. */
export interface TemperatureFactorRow {
  ambientC: number;
  factor: number;
}

/** PENDIENTE: factores por temperatura ambiente, por aislamiento. */
export const TEMPERATURE_FACTORS: Record<Insulation, TemperatureFactorRow[]> = {
  PVC: [],
  XLPE: [],
};

/** Factor de corrección por agrupamiento de circuitos. */
export interface GroupingFactorRow {
  circuits: number;
  factor: number;
}

/** PENDIENTE: factores por número de circuitos agrupados. */
export const GROUPING_FACTORS: GroupingFactorRow[] = [];

/** Todo lo que necesita la calculadora de sección de cable, en un solo objeto. */
export interface AmpacityData {
  tables: AmpacityTable[];
  temperatureFactors: Record<Insulation, TemperatureFactorRow[]>;
  groupingFactors: GroupingFactorRow[];
}

/** Los datos reales de este archivo (vacíos hasta que el titular los cargue). */
export const NORMATIVE_AMPACITY_DATA: AmpacityData = {
  tables: AMPACITY_TABLES,
  temperatureFactors: TEMPERATURE_FACTORS,
  groupingFactors: GROUPING_FACTORS,
};
