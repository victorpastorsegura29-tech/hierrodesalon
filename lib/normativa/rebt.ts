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

// ---------------------------------------------------------------------------
// ITC-BT-10 · Previsión de cargas
// ---------------------------------------------------------------------------

export type ElectrificationGrade = "basic" | "high";

/** Potencia mínima a prever por vivienda según el grado de electrificación, a 230 V. ITC-BT-10, apdo. 2. */
export const ELECTRIFICATION_MIN_POWER_W: Record<ElectrificationGrade, number> = {
  basic: 5750, // VERIFICAR
  high: 9200, // VERIFICAR
};

/** Superficie útil a partir de la cual la electrificación es elevada, en m². ITC-BT-10 e ITC-BT-25. */
export const HIGH_ELECTRIFICATION_SURFACE_M2 = 160; // VERIFICAR

/**
 * Coeficiente de simultaneidad según el número de viviendas.
 * ITC-BT-10, tabla 1. La posición 0 corresponde a 1 vivienda y la 20 a 21 viviendas.
 */
export const DWELLING_SIMULTANEITY_TABLE = [
  1, 2, 3, 3.8, 4.6, 5.4, 6.2, 7, 7.8, 8.5, 9.2, 9.9, 10.6, 11.3, 11.9, 12.5, 13.1, 13.7, 14.3, 14.8, 15.3,
] as const; // VERIFICAR

/** Para más de 21 viviendas: 15,3 + (n − 21) · 0,5. ITC-BT-10, tabla 1. */
export const DWELLING_SIMULTANEITY_OVER_21 = {
  base: 15.3, // VERIFICAR
  perExtraDwelling: 0.5, // VERIFICAR
} as const;

/** Locales comerciales y oficinas. ITC-BT-10, apdo. 3.3. */
export const COMMERCIAL_LOAD = {
  wPerM2: 100, // VERIFICAR
  minPerPremisesW: 3450, // VERIFICAR
} as const;

/** Garajes. ITC-BT-10, apdo. 3.4. */
export const GARAGE_LOAD = {
  naturalVentilationWPerM2: 10, // VERIFICAR
  forcedVentilationWPerM2: 20, // VERIFICAR
  minW: 3450, // VERIFICAR
} as const;

// ---------------------------------------------------------------------------
// ITC-BT-25 · Circuitos interiores de viviendas
// ---------------------------------------------------------------------------

export type DwellingCircuitCode = "C1" | "C2" | "C3" | "C4" | "C5" | "C8" | "C9" | "C10" | "C11";

export interface DwellingCircuitSpec {
  name: string;
  /** Tipo de toma. */
  outlet: string;
  /** Calibre del interruptor automático, en A. */
  breakerA: number;
  /** Número máximo de puntos de utilización o tomas por circuito (`null` = no se limita). */
  maxPoints: number | null;
  /** Sección mínima del conductor, en mm². */
  sectionMm2: number;
  /** Diámetro del tubo o conducto, en mm. */
  conduitMm: number;
}

/**
 * Características de los circuitos de una vivienda. ITC-BT-25, tabla 1.
 * Los circuitos adicionales C6, C7 y C12 repiten las de C1, C2 y C3/C4/C5.
 */
export const DWELLING_CIRCUITS: Record<DwellingCircuitCode, DwellingCircuitSpec> = {
  C1: { name: "Iluminación", outlet: "Punto de luz", breakerA: 10, maxPoints: 30, sectionMm2: 1.5, conduitMm: 16 }, // VERIFICAR
  C2: { name: "Tomas de uso general y frigorífico", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 20, sectionMm2: 2.5, conduitMm: 20 }, // VERIFICAR
  C3: { name: "Cocina y horno", outlet: "Base 25 A 2p+T", breakerA: 25, maxPoints: 2, sectionMm2: 6, conduitMm: 25 }, // VERIFICAR
  C4: { name: "Lavadora, lavavajillas y termo eléctrico", outlet: "Base 16 A 2p+T", breakerA: 20, maxPoints: 3, sectionMm2: 4, conduitMm: 20 }, // VERIFICAR
  C5: { name: "Tomas de baño y cuarto de cocina", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 6, sectionMm2: 2.5, conduitMm: 20 }, // VERIFICAR
  C8: { name: "Calefacción eléctrica", outlet: "Según el equipo", breakerA: 25, maxPoints: null, sectionMm2: 6, conduitMm: 25 }, // VERIFICAR
  C9: { name: "Aire acondicionado", outlet: "Según el equipo", breakerA: 25, maxPoints: null, sectionMm2: 6, conduitMm: 25 }, // VERIFICAR
  C10: { name: "Secadora independiente", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 1, sectionMm2: 2.5, conduitMm: 20 }, // VERIFICAR
  C11: { name: "Automatización, gestión de la energía y seguridad", outlet: "Según el sistema", breakerA: 10, maxPoints: null, sectionMm2: 1.5, conduitMm: 16 }, // VERIFICAR
};

/**
 * Equipos cuya previsión obliga a electrificación elevada, y el circuito que
 * les corresponde. ITC-BT-10, apdo. 2.2 e ITC-BT-25, apdo. 2.3.2.
 */
export const HIGH_ELECTRIFICATION_EQUIPMENT = {
  electricHeating: "C8", // VERIFICAR
  airConditioning: "C9", // VERIFICAR
  dryer: "C10", // VERIFICAR
  automation: "C11", // VERIFICAR
} as const satisfies Record<string, DwellingCircuitCode>;

export type HighElectrificationEquipment = keyof typeof HIGH_ELECTRIFICATION_EQUIPMENT;

/**
 * Circuitos adicionales cuando se supera el máximo de puntos de un circuito
 * básico. ITC-BT-25, apdo. 2.3.2:
 *   C6  = adicional del tipo C1, por cada 30 puntos de luz
 *   C7  = adicional del tipo C2, por cada 20 tomas o si la superficie útil supera 160 m²
 *   C12 = adicional del tipo C5, cuando sus tomas exceden de 6
 */
export const ADDITIONAL_DWELLING_CIRCUITS = {
  C6: "C1", // VERIFICAR
  C7: "C2", // VERIFICAR
  C12: "C5", // VERIFICAR
} as const satisfies Record<string, DwellingCircuitCode>;

/** Protección diferencial de la vivienda. ITC-BT-25, apdo. 2.1. */
export const DWELLING_RCD = {
  /** Un interruptor diferencial, como mínimo, por cada este número de circuitos. */
  circuitsPerRcd: 5, // VERIFICAR
  /** Sensibilidad máxima, en mA. */
  sensitivityMa: 30, // VERIFICAR
} as const;

// ---------------------------------------------------------------------------
// Protecciones y conductor de protección (calculadora de sección de cable)
// ---------------------------------------------------------------------------

/**
 * Calibres normalizados de interruptores automáticos (magnetotérmicos), en A.
 * Referencia: UNE-EN 60898.
 */
export const STANDARD_BREAKER_RATINGS_A = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125] as const; // VERIFICAR

/**
 * Sección mínima del conductor de protección según la de fase. ITC-BT-18, tabla 2:
 *   S ≤ 16 mm²        →  igual que la de fase
 *   16 < S ≤ 35 mm²   →  16 mm²
 *   S > 35 mm²        →  la mitad de la de fase
 */
export const PROTECTIVE_CONDUCTOR = {
  sameUpToMm2: 16, // VERIFICAR
  fixedUpToMm2: 35, // VERIFICAR
  fixedSectionMm2: 16, // VERIFICAR
  ratioAbove: 0.5, // VERIFICAR
} as const;
