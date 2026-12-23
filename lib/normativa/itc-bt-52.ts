// Valores de la ITC-BT-52 (infraestructura para la recarga de vehículos
// eléctricos) y del apartado 5 de la ITC-BT-10 que la acompaña.
//
// Comprobado el 15/12/2026 en el texto consolidado del REBT en boe.es
// (BOE-A-2002-18099, bloque ITC-BT-52, redacción en vigor desde el 16/06/2022;
// la ITC la añadió el RD 1053/2014, BOE-A-2014-13681). Cada valor lleva al lado
// el apartado de donde sale. Lo que es criterio de la herramienta y no de la
// norma está dicho expresamente en su comentario.

/** Alimentación del circuito de recarga. */
export type EvSupply = "singlePhase" | "threePhase";

/** Un escalón de potencia normalizado: magnetotérmico en el origen del circuito y potencia instalada. */
export interface EvPowerStep {
  supply: EvSupply;
  /** Intensidad asignada del interruptor automático en el origen del circuito, en A. */
  breakerA: number;
  /** Potencia instalada, en W (230 V · I en monofásico, √3 · 400 V · I en trifásico). */
  powerW: number;
  /** Número máximo de estaciones de recarga por circuito (con estaciones de 3.680 W). */
  maxStations: number;
}

/**
 * Potencias instaladas normalizadas del circuito C13 de una vivienda unifamiliar.
 * ITC-BT-52, apdo. 3.1, tabla 1. En monofásico, 1 estación por circuito; en
 * trifásico, "de 1 a N" estaciones.
 */
export const DWELLING_EV_STEPS: readonly EvPowerStep[] = [
  { supply: "singlePhase", breakerA: 10, powerW: 2300, maxStations: 1 },
  { supply: "singlePhase", breakerA: 16, powerW: 3680, maxStations: 1 },
  { supply: "singlePhase", breakerA: 20, powerW: 4600, maxStations: 1 },
  { supply: "singlePhase", breakerA: 32, powerW: 7360, maxStations: 1 },
  { supply: "singlePhase", breakerA: 40, powerW: 9200, maxStations: 1 },
  { supply: "threePhase", breakerA: 16, powerW: 11085, maxStations: 3 },
  { supply: "threePhase", breakerA: 20, powerW: 13856, maxStations: 4 },
  { supply: "threePhase", breakerA: 32, powerW: 22170, maxStations: 6 },
  { supply: "threePhase", breakerA: 40, powerW: 27713, maxStations: 8 },
];

/**
 * Potencias instaladas normalizadas de los circuitos de recarga colectivos
 * trifásicos (esquemas 1a, 1b y 4b). ITC-BT-52, apdo. 5, tabla 2.
 */
export const COLLECTIVE_EV_STEPS: readonly EvPowerStep[] = [
  { supply: "threePhase", breakerA: 16, powerW: 11085, maxStations: 3 },
  { supply: "threePhase", breakerA: 32, powerW: 22170, maxStations: 6 },
  { supply: "threePhase", breakerA: 50, powerW: 34641, maxStations: 9 },
  { supply: "threePhase", breakerA: 63, powerW: 43647, maxStations: 12 },
];

/**
 * Potencia de la estación con la que están calculados los máximos de estaciones
 * de las tablas 1 y 2, en W (estaciones monofásicas de 16 A). ITC-BT-52, apdos. 3.1 y 5.
 * Con otra potencia por estación, el proyectista amplía o reduce ese número.
 */
export const REFERENCE_STATION_POWER_W = 3680;

/** Interruptor automático del circuito de esa estación (ITC-BT-52, apdo. 3.1, tabla 1: monofásica de 3.680 W), en A. */
export const REFERENCE_STATION_BREAKER_A =
  DWELLING_EV_STEPS.find((step) => step.supply === "singlePhase" && step.powerW === REFERENCE_STATION_POWER_W)?.breakerA ?? 16;

/** Potencia instalada máxima de un C13 monofásico, en W (evita desequilibrios). ITC-BT-52, apdo. 3.1. */
export const SINGLE_PHASE_C13_MAX_W = 9200;

/**
 * Factor de simultaneidad de la recarga con el resto de la instalación.
 * ITC-BT-52, apdos. 4.1 (esquema colectivo con o sin SPL), 4.2 (esquemas
 * individuales 2, 3a y 3b) y 4.3 (esquemas 4a y 4b).
 */
export const EV_SIMULTANEITY = {
  collectiveWithSpl: 0.3,
  collectiveWithoutSpl: 1,
  individual: 1,
  additionalCircuit: 1,
} as const;

/**
 * Previsión de cargas de la recarga en garajes de edificios en propiedad
 * horizontal: 3.680 W por el 10 % de las plazas construidas. ITC-BT-10, apdo. 5.2.
 * La norma no dice si el 10 % se redondea a un número entero de plazas: la
 * herramienta usa el valor exacto (criterio propio, como hacen los proyectos
 * publicados que se han consultado).
 */
export const BUILDING_EV_FORECAST = {
  powerPerSpaceW: 3680,
  shareOfSpaces: 0.1,
} as const;

/**
 * Módulos de reserva en la centralización de contadores: el 20 % de las plazas
 * no asociadas a una vivienda y, aunque todas lo estén, como mínimo uno.
 * ITC-BT-52, apdo. 3.2.b. (Redondeo hacia arriba: criterio propio, la norma
 * dice "al menos".)
 */
export const RESERVE_MODULES = {
  shareOfUnassignedSpaces: 0.2,
  minimum: 1,
} as const;

/** Caída de tensión máxima desde el origen del circuito hasta el punto de recarga, en %. ITC-BT-52, apdo. 5. */
export const EV_MAX_VOLTAGE_DROP_PERCENT = 5;

/**
 * Sección mínima del conductor, en mm². ITC-BT-52, apdo. 5: cobre 2,5 mm²;
 * aluminio 4 mm², y solo fuera de viviendas y de aparcamientos colectivos en
 * edificios de viviendas.
 */
export const EV_MIN_SECTION_MM2 = {
  copper: 2.5,
  aluminium: 4,
} as const;

/**
 * Punto de conexión. ITC-BT-52, apdo. 5.4:
 * más de 3,7 kW y hasta 22 kW, al menos bases o conectores tipo 2;
 * más de 22 kW, al menos conectores tipo 2. Hasta 3,7 kW monofásico en
 * vivienda unifamiliar o garaje de viviendas, cualquiera de la tabla 3
 * (incluida la base doméstica UNE 20315 con automático de 10 A, o de 16 A si
 * el fabricante de la base lo garantiza para recargas diarias de 8 h).
 */
export const CONNECTOR_RULES = {
  anyTable3UpToW: 3700,
  type2BaseOrConnectorUpToW: 22000,
  domesticSocketBreakerA: 10,
  domesticSocketBreakerWithGuaranteeA: 16,
} as const;

/** Altura de las tomas y conectores, en cm. ITC-BT-52, apdo. 5.4. */
export const CONNECTOR_HEIGHT_CM = {
  min: 60,
  publicMax: 120,
  accessibleMin: 80,
  accessibleMax: 120,
  accessibleCornerDistance: 35,
} as const;

/** Protección diferencial de cada punto de conexión: máximo 30 mA, clase A. ITC-BT-52, apdo. 6.1. */
export const EV_RCD = {
  sensitivityMa: 30,
  type: "A",
} as const;

/** Curva del magnetotérmico de los circuitos de recarga. ITC-BT-52, apdo. 6.3. */
export const EV_BREAKER_CURVE = "C";

/** Iluminancia horizontal mínima a nivel de suelo en la zona de recarga, en lux. ITC-BT-52, apdo. 5. */
export const EV_MIN_ILLUMINANCE_LUX = {
  outdoor: 20,
  indoor: 50,
} as const;

/** Más estaciones que estas en una instalación: el proyectista estudia filtros de armónicos. ITC-BT-52, apdo. 5. */
export const HARMONICS_STUDY_ABOVE_STATIONS = 5;

/**
 * Grados de protección de estaciones de recarga y cuadros. ITC-BT-52, apdo. 6.2:
 * interior IP4X (o IPXXD) e IPX4; exterior IP5X e IPX4, cuerpo IK10;
 * envolventes en zonas con riesgo de impacto, IK08.
 */
export const EV_PROTECTION_DEGREES = {
  indoor: "IP4X (o IPXXD) e IPX4",
  outdoor: "IP5X e IPX4, cuerpo IK10",
  enclosureImpact: "IK08",
} as const;
