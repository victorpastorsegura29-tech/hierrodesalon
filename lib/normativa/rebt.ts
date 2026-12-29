// Valores del Reglamento Electrotécnico para Baja Tensión (RD 842/2002) y sus ITC.
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Comprobado el 13/12/2026 contra el texto de las ITC y de la Guía Técnica de
// Aplicación del Ministerio. Lo que sigue marcado con `// VERIFICAR` no se ha
// podido contrastar con el texto oficial (normas UNE de pago).

/** Tensiones nominales habituales en baja tensión, en voltios. REBT, art. 4.2. */
export const NOMINAL_VOLTAGE = {
  singlePhase: 230,
  threePhase: 400,
} as const;

export type LineType = keyof typeof NOMINAL_VOLTAGE;

/**
 * Temperatura máxima de servicio del conductor según su aislamiento, en °C.
 * La caída de tensión se calcula con la conductividad a esta temperatura
 * (el caso más desfavorable).
 * Guía Técnica de Aplicación del REBT, Anexo 2, apdo. 1.a: 70 °C para
 * aislamientos termoplásticos y 90 °C para termoestables (XLPE o EPR).
 */
export const INSULATION_MAX_TEMPERATURE = {
  PVC: 70,
  XLPE: 90,
} as const;

export type Insulation = keyof typeof INSULATION_MAX_TEMPERATURE;

/**
 * Conductividad γ en m/(Ω·mm²) según el material y la temperatura de servicio.
 * Guía Técnica de Aplicación del REBT, Anexo 2 (cálculo de caídas de tensión), tabla 3.
 */
export const CONDUCTIVITY = {
  copper: {
    20: 56,
    70: 48, // temperatura máxima con aislamiento termoplástico (PVC)
    90: 44, // temperatura máxima con aislamiento termoestable (XLPE o EPR)
  },
  aluminium: {
    20: 35,
    70: 30,
    90: 28,
  },
} as const;

export type ConductorMaterial = keyof typeof CONDUCTIVITY;

/**
 * Reactancia inductiva de los conductores, como parte de su resistencia:
 * X = ratio · R. Guía Técnica de Aplicación del REBT, Anexo 2 (edición de
 * febrero de 2026, revisión 2), tabla 1, leída en industria.gob.es el
 * 23/12/2026: hasta 120 mm² es despreciable; 150 mm², 0,15 R; 185 mm², 0,20 R;
 * 240 mm², 0,25 R. Con ella la caída es ΔU = (R + X · tan φ) · P / U, es
 * decir, la de siempre multiplicada por (1 + ratio · tan φ).
 */
export const CONDUCTOR_REACTANCE = {
  negligibleUpToMm2: 120,
  ratios: [
    { sectionMm2: 150, ratio: 0.15 },
    { sectionMm2: 185, ratio: 0.2 },
    { sectionMm2: 240, ratio: 0.25 },
  ],
  reference: "Guía Técnica del REBT, Anexo 2, tabla 1",
} as const;

/** Tramo de la instalación al que pertenece la línea. */
export type InstallationStretch =
  | "dwelling"
  | "otherLighting"
  | "otherPower"
  | "ownTransformerLighting"
  | "ownTransformerPower"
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
 * Todos comprobados. Los dos de «transformador propio» son para instalaciones
 * industriales que se alimentan directamente en alta tensión con su propio
 * transformador: la instalación interior empieza en la salida del transformador
 * (ITC-BT-19, apdo. 2.2.2; leído en boe.es el 23/12/2026).
 */
export const VOLTAGE_DROP_LIMITS: Record<InstallationStretch, VoltageDropLimit> = {
  dwelling: {
    percent: 3,
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Vivienda (cualquier circuito)",
    shortLabel: "Límite en vivienda",
  },
  otherLighting: {
    percent: 3,
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Otras instalaciones: alumbrado",
    shortLabel: "Límite en alumbrado",
  },
  otherPower: {
    percent: 5,
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Otras instalaciones: demás usos",
    shortLabel: "Límite en fuerza y demás usos",
  },
  ownTransformerLighting: {
    percent: 4.5,
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Industria con transformador propio: alumbrado",
    shortLabel: "Límite en alumbrado con transformador propio",
  },
  ownTransformerPower: {
    percent: 6.5,
    reference: "ITC-BT-19",
    group: "Instalación interior",
    name: "Industria con transformador propio: demás usos",
    shortLabel: "Límite en demás usos con transformador propio",
  },
  diMultiple: {
    percent: 0.5,
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Contadores concentrados en más de un lugar",
    shortLabel: "Límite de la derivación individual",
  },
  diConcentrated: {
    percent: 1,
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Contadores totalmente concentrados",
    shortLabel: "Límite de la derivación individual",
  },
  diSingleUser: {
    percent: 1.5,
    reference: "ITC-BT-15",
    group: "Derivación individual",
    name: "Un único usuario (sin LGA)",
    shortLabel: "Límite de la derivación individual",
  },
  lgaConcentrated: {
    percent: 0.5,
    reference: "ITC-BT-14",
    group: "Línea general de alimentación",
    name: "Contadores totalmente concentrados",
    shortLabel: "Límite de la LGA",
  },
  lgaPartial: {
    percent: 1,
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
 * VERIFICAR: es la serie comercial habitual, pero la UNE es de pago y no se ha
 * podido leer. No es un valor del REBT.
 */
export const STANDARD_SECTIONS_MM2 = [
  1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300,
] as const; // VERIFICAR

// ---------------------------------------------------------------------------
// ITC-BT-10 · Previsión de cargas
// ---------------------------------------------------------------------------

export type ElectrificationGrade = "basic" | "high";

/** Potencia mínima a prever por vivienda según el grado de electrificación, a 230 V. ITC-BT-10, apdo. 2.2. */
export const ELECTRIFICATION_MIN_POWER_W: Record<ElectrificationGrade, number> = {
  basic: 5750,
  high: 9200,
};

/** Superficie útil a partir de la cual la electrificación es elevada, en m². ITC-BT-10, apdo. 2.1.2, e ITC-BT-25, apdo. 2.3.2. */
export const HIGH_ELECTRIFICATION_SURFACE_M2 = 160;

/**
 * Coeficiente de simultaneidad según el número de viviendas.
 * ITC-BT-10, apdo. 3.1, tabla 1. La posición 0 corresponde a 1 vivienda y la 20 a 21 viviendas.
 * Con tarifa nocturna no hay reducción: el coeficiente es el número de viviendas (misma tabla, último párrafo).
 */
export const DWELLING_SIMULTANEITY_TABLE = [
  1, 2, 3, 3.8, 4.6, 5.4, 6.2, 7, 7.8, 8.5, 9.2, 9.9, 10.6, 11.3, 11.9, 12.5, 13.1, 13.7, 14.3, 14.8, 15.3,
] as const;

/** Para más de 21 viviendas: 15,3 + (n − 21) · 0,5. ITC-BT-10, apdo. 3.1, tabla 1. */
export const DWELLING_SIMULTANEITY_OVER_21 = {
  base: 15.3,
  perExtraDwelling: 0.5,
} as const;

/** Locales comerciales y oficinas: 100 W/m² y planta, mínimo 3.450 W por local. ITC-BT-10, apdo. 3.3. */
export const COMMERCIAL_LOAD = {
  wPerM2: 100,
  minPerPremisesW: 3450,
} as const;

/** Edificios de concentración de industrias: 125 W/m² y planta, mínimo 10.350 W por local. ITC-BT-10, apdo. 4.2. */
export const INDUSTRIAL_LOAD = {
  wPerM2: 125,
  minPerPremisesW: 10350,
} as const;

/** Garajes: 10 W/m² y planta con ventilación natural, 20 con forzada, mínimo 3.450 W. ITC-BT-10, apdo. 3.4. */
export const GARAGE_LOAD = {
  naturalVentilationWPerM2: 10,
  forcedVentilationWPerM2: 20,
  minW: 3450,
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
 * Características de los circuitos de una vivienda. ITC-BT-25, apdo. 3, tabla 1 (comprobada).
 * Los circuitos adicionales C6, C7 y C12 repiten las de C1, C2 y C3/C4/C5.
 * Notas de la tabla que conviene recordar: la sección es para 2 conductores y
 * tierra, PVC, bajo tubo empotrado; en C4 cada toma puede ir con 2,5 mm²
 * desde una caja de derivación de 4 mm²; C8 y C9 hasta 5.750 W; C11 hasta 2.300 W.
 * El C13 (recarga de vehículo eléctrico) se rige por la ITC-BT-52 y no está aquí.
 */
export const DWELLING_CIRCUITS: Record<DwellingCircuitCode, DwellingCircuitSpec> = {
  C1: { name: "Iluminación", outlet: "Punto de luz", breakerA: 10, maxPoints: 30, sectionMm2: 1.5, conduitMm: 16 },
  C2: { name: "Tomas de uso general y frigorífico", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 20, sectionMm2: 2.5, conduitMm: 20 },
  C3: { name: "Cocina y horno", outlet: "Base 25 A 2p+T", breakerA: 25, maxPoints: 2, sectionMm2: 6, conduitMm: 25 },
  C4: { name: "Lavadora, lavavajillas y termo eléctrico", outlet: "Base 16 A 2p+T", breakerA: 20, maxPoints: 3, sectionMm2: 4, conduitMm: 20 },
  C5: { name: "Tomas de baño y cuarto de cocina", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 6, sectionMm2: 2.5, conduitMm: 20 },
  C8: { name: "Calefacción eléctrica", outlet: "Según el equipo", breakerA: 25, maxPoints: null, sectionMm2: 6, conduitMm: 25 },
  C9: { name: "Aire acondicionado", outlet: "Según el equipo", breakerA: 25, maxPoints: null, sectionMm2: 6, conduitMm: 25 },
  C10: { name: "Secadora independiente", outlet: "Base 16 A 2p+T", breakerA: 16, maxPoints: 1, sectionMm2: 2.5, conduitMm: 20 },
  C11: { name: "Automatización, gestión de la energía y seguridad", outlet: "Según el sistema", breakerA: 10, maxPoints: null, sectionMm2: 1.5, conduitMm: 16 },
};

/**
 * Equipos cuya previsión obliga a electrificación elevada, y el circuito que
 * les corresponde. ITC-BT-10, apdo. 2.2 e ITC-BT-25, apdo. 2.3.2.
 */
export const HIGH_ELECTRIFICATION_EQUIPMENT = {
  electricHeating: "C8",
  airConditioning: "C9",
  dryer: "C10",
  automation: "C11",
} as const satisfies Record<string, DwellingCircuitCode>;

export type HighElectrificationEquipment = keyof typeof HIGH_ELECTRIFICATION_EQUIPMENT;

/**
 * Circuitos adicionales cuando se supera el máximo de puntos de un circuito
 * básico. ITC-BT-25, apdo. 2.3.2:
 *   C6  = adicional del tipo C1, por cada 30 puntos de luz
 *   C7  = adicional del tipo C2, por cada 20 tomas o si la superficie útil supera 160 m²
 *   C12 = adicional del tipo C5, cuando sus tomas exceden de 6 (también sirve
 *         para adicionales de C3 o C4 si se prevén; la calculadora solo cuenta los de C5)
 */
export const ADDITIONAL_DWELLING_CIRCUITS = {
  C6: "C1",
  C7: "C2",
  C12: "C5",
} as const satisfies Record<string, DwellingCircuitCode>;

/** Cualquier circuito de la vivienda con características en la tabla 1, también los adicionales. */
export type AnyDwellingCircuitCode = DwellingCircuitCode | keyof typeof ADDITIONAL_DWELLING_CIRCUITS;

export const DWELLING_CIRCUIT_CODES = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11", "C12"] as const satisfies ReadonlyArray<AnyDwellingCircuitCode>;

/** Circuito de la tabla 1 del que toma los datos: él mismo o, si es adicional, su tipo (C6 → C1, C7 → C2, C12 → C5). */
export function baseDwellingCircuit(code: AnyDwellingCircuitCode): DwellingCircuitCode {
  return code in ADDITIONAL_DWELLING_CIRCUITS
    ? ADDITIONAL_DWELLING_CIRCUITS[code as keyof typeof ADDITIONAL_DWELLING_CIRCUITS]
    : (code as DwellingCircuitCode);
}

export const dwellingCircuitSpec = (code: AnyDwellingCircuitCode): DwellingCircuitSpec => DWELLING_CIRCUITS[baseDwellingCircuit(code)];

/** Protección diferencial de la vivienda. ITC-BT-25, apdos. 2.1 y 2.3 (uno por cada cinco circuitos instalados). */
export const DWELLING_RCD = {
  /** Un interruptor diferencial, como mínimo, por cada este número de circuitos. */
  circuitsPerRcd: 5,
  /** Sensibilidad máxima, en mA. */
  sensitivityMa: 30,
} as const;

// ---------------------------------------------------------------------------
// Protecciones y conductor de protección (calculadora de sección de cable)
// ---------------------------------------------------------------------------

/**
 * Calibres normalizados de interruptores automáticos (magnetotérmicos), en A.
 * Referencia: UNE-EN 60898.
 * VERIFICAR: son los calibres comerciales habituales; la norma admite alguno
 * más (por ejemplo 13 A). La UNE es de pago y no se ha podido leer.
 */
export const STANDARD_BREAKER_RATINGS_A = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125] as const; // VERIFICAR

/**
 * Calibres habituales de los fusibles de cuchilla gG, en A (los de la caja
 * general de protección).
 * Referencia: UNE-EN 60269.
 * VERIFICAR: es la serie comercial habitual. La UNE es de pago y no se ha
 * podido leer.
 */
export const STANDARD_GG_FUSE_RATINGS_A = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630] as const; // VERIFICAR

/**
 * Protección de un cable contra sobrecargas: Ib ≤ In ≤ Iz y, además,
 * I2 ≤ 1,45 · Iz, donde I2 es la corriente que asegura que actúa la protección.
 * En un magnetotérmico (UNE-EN 60898) I2 = 1,45 · In, y basta con In ≤ Iz. En
 * un fusible gG de 16 A o más es 1,60 · In, así que hace falta algo más de
 * margen: 1,60 · In ≤ 1,45 · Iz.
 * Guía Técnica de Aplicación del REBT, GUÍA-BT-22 (octubre de 2005, revisión
 * 1), apartado 433; leída en industria.gob.es el 23/12/2026.
 */
export const OVERLOAD_PROTECTION = {
  tripLimitFactor: 1.45,
  ggFuseTripFactor: 1.6,
  reference: "GUÍA-BT-22",
} as const;

/**
 * Sección mínima del conductor de protección según la de fase. ITC-BT-18, apdo. 3.4, tabla 2
 * (válida solo si el conductor de protección es del mismo material que los de fase):
 *   S ≤ 16 mm²        →  igual que la de fase
 *   16 < S ≤ 35 mm²   →  16 mm²
 *   S > 35 mm²        →  la mitad de la de fase
 */
export const PROTECTIVE_CONDUCTOR = {
  sameUpToMm2: 16,
  fixedUpToMm2: 35,
  fixedSectionMm2: 16,
  ratioAbove: 0.5,
} as const;

// ---------------------------------------------------------------------------
// ITC-BT-25 · Previsión de carga de cada circuito de una vivienda
// ---------------------------------------------------------------------------

/**
 * Potencia prevista por toma y factores de simultaneidad y de utilización de
 * cada circuito. ITC-BT-25, apdo. 3, tabla 1 (leída en el BOE el 14/12/2026).
 * La intensidad prevista del circuito es I = n · Ia · Fs · Fu.
 * C8, C9 y C11 no tienen potencia por toma: la tabla solo fija su máximo.
 */
export const DWELLING_CIRCUIT_LOAD: Record<
  DwellingCircuitCode,
  { powerPerOutletW: number; simultaneity: number; utilisation: number } | { maxPowerW: number }
> = {
  C1: { powerPerOutletW: 200, simultaneity: 0.75, utilisation: 0.5 },
  C2: { powerPerOutletW: 3450, simultaneity: 0.2, utilisation: 0.25 },
  C3: { powerPerOutletW: 5400, simultaneity: 0.5, utilisation: 0.75 },
  C4: { powerPerOutletW: 3450, simultaneity: 0.66, utilisation: 0.75 },
  C5: { powerPerOutletW: 3450, simultaneity: 0.4, utilisation: 0.5 },
  C8: { maxPowerW: 5750 },
  C9: { maxPowerW: 5750 },
  C10: { powerPerOutletW: 3450, simultaneity: 1, utilisation: 0.75 },
  C11: { maxPowerW: 2300 },
};

/**
 * Intensidad nominal mínima del interruptor general automático de una
 * vivienda, en A. ITC-BT-25, apdo. 2.1 (comprobado).
 */
export const DWELLING_MAIN_BREAKER_MIN_A = 25;

// ---------------------------------------------------------------------------
// ITC-BT-17, 18 y 24 · Cuadro general y protección contra contactos indirectos
// ---------------------------------------------------------------------------

/**
 * Poder de corte mínimo del interruptor general automático, en A.
 * ITC-BT-17, apdo. 1.3 (comprobado): «de 4.500 A como mínimo».
 */
export const MAIN_BREAKER_MIN_BREAKING_CAPACITY_A = 4500;

/**
 * Dónde va el cuadro y cómo es su caja. ITC-BT-17 (comprobado en boe.es,
 * texto consolidado, el 21-12-2026):
 *   - apdo. 1.1: la altura de los dispositivos de mando y protección, medida
 *     desde el suelo, «estará comprendida entre 1,4 y 2 m, para viviendas. En
 *     locales comerciales, la altura mínima será de 1 m».
 *   - apdo. 1.2: los dispositivos van en posición vertical y las envolventes
 *     tienen «un grado de protección mínimo IP 30 según UNE 20.324 e IK07
 *     según UNE-EN 50.102».
 */
export const PANEL_ENCLOSURE = {
  dwellingHeightM: { min: 1.4, max: 2 },
  commercialMinHeightM: 1,
  minIp: "IP30",
  minIk: "IK07",
  reference: "ITC-BT-17, apdos. 1.1 y 1.2",
} as const;

/**
 * Cálculo simplificado de la intensidad de cortocircuito máxima: Icc = 0,8 · U / R.
 * Guía Técnica de Aplicación del REBT, Anexo 3 (Guía-BT-Anexo 3, ed. sep 03,
 * rev. 1; comprobado el 17/12/2026 en industria.gob.es):
 * - la tensión al principio de la instalación del usuario se toma como 0,8 veces
 *   la de suministro, porque no se conoce la impedancia de la red;
 * - U es la tensión fase-neutro (230 V);
 * - R es la resistencia de los conductores desde la CGP hasta el punto
 *   considerado, a 20 °C para obtener el valor máximo. En el ejemplo de la Guía
 *   cada tramo cuenta ida y vuelta (ρ · 2L / S);
 * - ρ a 20 °C ≈ 0,018 Ω·mm²/m el cobre y ≈ 0,029 Ω·mm²/m el aluminio.
 * Solo vale si el centro de transformación está fuera del edificio; si no, hay
 * que contar todas las impedancias.
 */
export const SHORT_CIRCUIT_SIMPLIFIED = {
  voltageFactor: 0.8,
  phaseNeutralV: 230,
  resistivity20: {
    copper: 0.018,
    aluminium: 0.029,
  },
  reference: "Guía Técnica de Aplicación del REBT, Anexo 3",
} as const;

/**
 * Tensión de contacto límite convencional, en V. ITC-BT-24, apdo. 4.1 (50 V
 * en condiciones normales) e ITC-BT-18, apdo. 9 (24 V en local o
 * emplazamiento conductor y 50 V en los demás casos). La GUÍA-BT-24 (jun-2019)
 * concreta los 24 V: locales húmedos o mojados, intemperie, obras y alumbrado
 * exterior. Comprobado.
 * En el esquema TT debe cumplirse RA · Ia ≤ U (ITC-BT-24, apdo. 4.1.2), donde
 * Ia es la corriente diferencial-residual asignada del diferencial.
 */
export const TOUCH_VOLTAGE_LIMIT_V = {
  normal: 50,
  conductive: 24,
} as const;

// ---------------------------------------------------------------------------
// Rotulación del cuadro (etiquetas del cuadro)
// ---------------------------------------------------------------------------

/**
 * Lo que el REBT pide rotular en el cuadro. Comprobado en boe.es (RD 842/2002,
 * texto consolidado) el 15-dic-2026:
 *   - ITC-BT-26, apdo. 5: "El instalador fijará de forma permanente sobre el
 *     cuadro de distribución una placa, impresa con caracteres indelebles, en
 *     la que conste su nombre o marca comercial, fecha en que se realizó la
 *     instalación, así como la intensidad asignada del interruptor general
 *     automático [...]".
 *   - ITC-BT-28, apdo. 4 c) (locales de pública concurrencia): "Cerca de cada
 *     uno de los interruptores del cuadro se colocará una placa indicadora del
 *     circuito al que pertenecen."
 * La ITC-BT-17 no dice nada de rótulos. En viviendas, la etiqueta de cada
 * circuito no es obligatoria, pero es la práctica habitual.
 */
export const PANEL_MARKING = {
  installerPlate: {
    reference: "ITC-BT-26, apdo. 5",
    /** La placa tiene que ser permanente e impresa con caracteres indelebles. */
    indelible: true,
  },
  circuitPlates: {
    reference: "ITC-BT-28, apdo. 4 c)",
    /** Obligatorias en locales de pública concurrencia. */
    mandatoryIn: "pública concurrencia",
  },
} as const;
