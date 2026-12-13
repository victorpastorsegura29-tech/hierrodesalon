// Valores del Reglamento Electrotécnico para Baja Tensión (RD 842/2002) y sus ITC.
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Todo lo marcado con `// VERIFICAR` viene del documento de partida y hay que
// comprobarlo contra el texto oficial antes de publicar.

/** Tensiones nominales habituales en baja tensión, en voltios. */
export const NOMINAL_VOLTAGE = {
  singlePhase: 230,
  threePhase: 400,
} as const;

export type LineType = keyof typeof NOMINAL_VOLTAGE;

/**
 * Temperatura máxima de servicio del conductor según su aislamiento, en °C.
 * La caída de tensión se calcula con la conductividad a esta temperatura
 * (el caso más desfavorable).
 */
export const INSULATION_MAX_TEMPERATURE = {
  PVC: 70, // VERIFICAR (aislamientos termoplásticos)
  XLPE: 90, // VERIFICAR (aislamientos termoestables: XLPE o EPR)
} as const;

export type Insulation = keyof typeof INSULATION_MAX_TEMPERATURE;

/**
 * Conductividad γ en m/(Ω·mm²) según el material y la temperatura de servicio.
 * Referencia: Guía Técnica de Aplicación del REBT, Anexo 2 (cálculo de caídas de tensión).
 */
export const CONDUCTIVITY = {
  copper: {
    20: 56, // VERIFICAR
    70: 48, // VERIFICAR (temperatura máxima con aislamiento de PVC)
    90: 44, // VERIFICAR (temperatura máxima con aislamiento XLPE o EPR)
  },
  aluminium: {
    20: 35, // VERIFICAR
    70: 30, // VERIFICAR
    90: 28, // VERIFICAR
  },
} as const;

export type ConductorMaterial = keyof typeof CONDUCTIVITY;

/** Tramo de la instalación al que pertenece la línea. */
export type InstallationStretch =
  | "dwelling"
  | "otherLighting"
  | "otherPower"
  | "diMultiple"
  | "diConcentrated"
  | "diSingleUser"
  | "lgaConcentrated"
  | "lgaPartial";

export interface VoltageDropLimit {
  /** Caída de tensión máxima admisible, en % de la tensión nominal. */
  percent: number;
  /** Instrucción técnica de la que sale el límite. */
  reference: string;
  /** Grupo en el desplegable de la calculadora. */
  group: "Instalación interior" | "Derivación individual" | "Línea general de alimentación";
  /** Nombre del tramo en el desplegable. */
  name: string;
  /** Texto corto para el resultado: "Límite en vivienda". */
  shortLabel: string;
}

/**
 * Caída de tensión máxima admisible según el tramo de la instalación.
 *  - Instalaciones interiores: ITC-BT-19, apdo. 2.2.2.
 *  - Derivaciones individuales: ITC-BT-15, apdo. 3.
 *  - Línea general de alimentación: ITC-BT-14, apdo. 3.
 */
export const VOLTAGE_DROP_LIMITS: Record<InstallationStretch, VoltageDropLimit> = {
  dwelling: {
    percent: 3, // VERIFICAR
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Vivienda (cualquier circuito)",
    shortLabel: "Límite en vivienda",
  },
  otherLighting: {
    percent: 3, // VERIFICAR
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Otras instalaciones: alumbrado",
    shortLabel: "Límite en alumbrado",
  },
  otherPower: {
    percent: 5, // VERIFICAR
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Otras instalaciones: demás usos",
    shortLabel: "Límite en fuerza y demás usos",
  },
  diMultiple: {
    percent: 0.5, // VERIFICAR
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Contadores concentrados en más de un lugar",
    shortLabel: "Límite de la derivación individual",
  },
  diConcentrated: {
    percent: 1, // VERIFICAR
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Contadores totalmente concentrados",
    shortLabel: "Límite de la derivación individual",
  },
  diSingleUser: {
    percent: 1.5, // VERIFICAR
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Un único usuario (sin LGA)",
    shortLabel: "Límite de la derivación individual",
  },
  lgaConcentrated: {
    percent: 0.5, // VERIFICAR
    reference: "ITC-BT-14",
    group: "Línea general de alimentación",
    name: "Contadores totalmente concentrados",
    shortLabel: "Límite de la LGA",
  },
  lgaPartial: {
    percent: 1, // VERIFICAR
    reference: "ITC-BT-14",
    group: "Línea general de alimentación",
    name: "Centralizaciones parciales de contadores",
    shortLabel: "Límite de la LGA",
  },
};

/**
 * Secciones nominales normalizadas de conductores, en mm².
 * Referencia: UNE-EN 60228 (conductores de cables aislados).
 * Se usan para proponer la sección mínima que cumple.
 */
export const STANDARD_SECTIONS_MM2 = [
  1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300,
] as const; // VERIFICAR
