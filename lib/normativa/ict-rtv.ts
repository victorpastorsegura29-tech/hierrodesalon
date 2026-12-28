// Red de radiodifusión sonora y televisión de la ICT (de las antenas a las
// tomas) y previsión de la demanda de las redes de los operadores.
//
// Leído el 26/12/2026 en el texto consolidado del RD 346/2011 publicado en el
// BOE (https://boe.es/buscar/act.php?id=BOE-A-2011-5834): Anexo I (apdos. 2, 3
// y 4) y Anexo II (apdos. 2.5 y 3). Comprobado. La redacción que entra en vigor
// el 06/02/2027 (RD 958/2026) se ha comparado el mismo día: estos valores no
// cambian.
//
// Aquí solo hay valores de norma. Las pérdidas de derivadores, distribuidores
// y cable son de catálogo y están en /lib/planos/teleco-catalogo.ts.

/** Conjunto de captación de emisiones terrestres. Anexo I, apdo. 4.2.1. */
export const RTV_CAPTURE = {
  /** Sección mínima del cable que une el mástil con la toma de tierra del edificio, en mm². */
  earthSectionMm2: 25,
  /** Distancia mínima al obstáculo o mástil más próximo, en metros. */
  minObstacleDistanceM: 5,
  /** Distancia mínima a líneas eléctricas: tantas veces la longitud del mástil. */
  powerLineMastLengths: 1.5,
  /** Altura máxima del mástil, en metros. Por encima, torreta. */
  maxMastM: 6,
  /** Velocidad de viento que debe soportar, en km/h, según la altura sobre el suelo. */
  wind: { heightM: 20, belowKmh: 130, aboveKmh: 150 },
} as const;

/** Equipamiento de cabecera. Anexo I, apdo. 4.3. */
export const RTV_HEADEND = {
  /** Diferencia máxima de nivel a la salida entre canales de la misma naturaleza, en dB. */
  maxChannelDifferenceDb: 3,
  /**
   * Con carácter general, las centrales amplificadoras o amplificadores de
   * banda ancha solo se usan si las tomas servidas son menos de estas. Con más
   * se admiten si garantizan menos de 3 dB entre canales de la misma banda.
   */
  broadbandBelowOutlets: 30,
  /** Nivel máximo de trabajo o salida, en dBµV: de 47 a 862 MHz (analógico y digital) y de 950 a 2.150 MHz. */
  maxOutputDbuv: { analog: 120, digital: 113, satellite: 110 },
} as const;

/** Estructura mínima de la red de RTV. Anexo I. */
export const RTV_NETWORK = {
  /** Cables que llegan al PAU de cada usuario con las señales de la cabecera. Apdo. 3.3. */
  cablesPerPau: 2,
  /** Tomas mínimas en una vivienda: una por estancia, sin baños ni trasteros, y al menos estas. Apdo. 3.5.1. */
  minDwellingOutlets: 2,
  /** Banda que la red deja pasar de la cabecera a la toma, en MHz. Apdo. 4.1.2. */
  bandMhz: { min: 5, max: 2150 },
  /**
   * Locales u oficinas sin distribución definida en un edificio destinado sobre
   * todo a ellos: en el registro secundario, capacidad para un PAU por cada
   * tantos m² o fracción. Apdo. 3.5.2.b.ii.
   */
  officeAreaPerPauM2: 100,
} as const;

/** Características de la red entre la cabecera y las tomas. Anexo I, apdo. 4.4. */
export const RTV_NETWORK_QUALITY = {
  /** Pérdida de retorno mínima en cualquier punto, de 47 a 862 MHz, en dB. Apdo. 4.4.1. */
  minReturnLossDb: 6,
  /** Respuesta amplitud/frecuencia en banda de la red, en dB como máximo. Apdo. 4.4.3. */
  maxBandResponseDb: { terrestrial: 16, satellite: 20 },
  /** Desacoplo mínimo entre tomas de distintos usuarios, en dB. Apdo. 4.4.4. */
  minUserDecouplingDb: { from47To300Mhz: 38, from300To862Mhz: 30, satellite: 20 },
} as const;

/**
 * Niveles en toma de usuario de los demás servicios, en dBµV. Anexo I, apdo. 4.5
 * (el de la TDT está en /lib/normativa/ict.ts, RTV_OUTLET_LEVEL_DBUV).
 */
export const RTV_OTHER_OUTLET_LEVELS_DBUV = {
  fmRadio: { min: 40, max: 70 },
  dabRadio: { min: 30, max: 70 },
  satelliteQpsk: { min: 47, max: 77 },
  cable64Qam: { min: 45, max: 70 },
} as const;

/** Calidad mínima de la TDT (COFDM-TV) en toma. Anexo I, apdo. 4.5. */
export const RTV_DTT_OUTLET_QUALITY = {
  /** Relación portadora/ruido, en dB. */
  minCnDb: 25,
  /** MER, en dB: mínimo en toma, y el de la TDT de segunda generación (COFDM-256QAM, DVB-T2). */
  minMerDb: 21,
  minMerDvbT2Db: 22,
  /** Tasa de errores máxima, medida a la entrada del decodificador de Reed-Solomon. */
  maxBer: 9e-5,
} as const;

/**
 * Previsión de la demanda de las redes de los operadores en un edificio de
 * viviendas, cuando hay operadores de servicio. Anexo II, apdos. 3.1 y 3.3.
 * La de fibra óptica está en /lib/normativa/ict-fibra.ts (FIBER_DEMAND).
 */
export const OPERATOR_DEMAND = {
  /** Cables de pares trenzados (4 pares, categoría 6 o superior). Apdos. 3.1.1 y 3.3.1. */
  twistedPair: {
    perDwelling: 1,
    /** Local u oficina con la distribución en planta definida, en un edificio de viviendas. */
    perPremises: 1,
    /** El mismo, en un edificio destinado sobre todo a locales u oficinas. Apdo. 3.1.1.a.iii.1. */
    perPremisesInOfficeBuilding: 2,
    /** Para las estancias o instalaciones comunes, en todo el edificio. */
    common: 2,
    /** Reserva: la demanda se multiplica por este factor. Apdo. 3.3.1.a. */
    spareFactor: 1.2,
    /** Distancia máxima del punto de interconexión al PAU más alejado para usar pares trenzados, en metros. Apdo. 3.1.1. */
    maxLengthM: 100,
  },
  /** Cables coaxiales de banda ancha. Apdos. 3.1.3 y 3.3.3. */
  coax: {
    perDwelling: 1,
    perPremises: 1,
    common: 2,
    /** En estrella hasta estos PAU; con más, en árbol-rama con un derivador en cada registro secundario. */
    starMaxPau: 20,
  },
} as const;

/** Tubo al cuarto de máquinas del ascensor desde el registro principal, en mm de diámetro. Anexo II, apdo. 3.1.5. */
export const LIFT_CONDUIT_MM = 25;

/**
 * Registro principal de pares: los paneles de entrada (de los operadores)
 * tendrán como mínimo tantas veces los pares de los de salida. Anexo II,
 * apdo. 2.5.1.a.i. Con diez PAU o menos, el doble.
 */
export const PAIR_ENTRY_PANEL_FACTOR = { general: 1.5, small: 2, smallMaxPau: 10 } as const;

/** Registro principal óptico: sitio para tantas veces los conectores de salida en la entrada. Anexo II, apdo. 2.5.1.c. */
export const FIBER_ENTRY_PANEL_FACTOR = 2;

/** Salidas del distribuidor de coaxial de banda ancha del PAU. Anexo II, apdo. 2.5.3.c. */
export const TBA_PAU_SPLITTER_OUTPUTS = 2;
