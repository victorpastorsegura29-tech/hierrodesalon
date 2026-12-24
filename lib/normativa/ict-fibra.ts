// Red de fibra óptica de la ICT, y valores orientativos de un enlace de fibra.
//
// Leído el 23/12/2026 en el texto consolidado del RD 346/2011 publicado en el
// BOE (https://boe.es/buscar/act.php?id=BOE-A-2011-5834), Anexo II en la
// redacción de la Orden ECE/983/2019. Comprobado, salvo lo que está en
// FIBER_TYPICAL, que no sale de ninguna norma que se haya leído.

/**
 * Atenuación de la red de distribución y dispersión, de las regletas de salida
 * del RITI a los conectores de la roseta del PAU, a 1310, 1490 y 1550 nm.
 * Anexo II, apdo. 6.6.2: nunca más de 2 dB y se recomienda no pasar de 1,55 dB.
 */
export const BUILDING_FIBER_ATTENUATION = {
  maxDb: 2,
  recommendedDb: 1.55,
  wavelengthsNm: [1310, 1490, 1550],
  reference: "RD 346/2011, Anexo II, apdo. 6.6.2",
} as const;

/** Atenuación de una conexión aleatoria de conectores SC/APC, en dB. Anexo II, apdo. 5.2.4.d. */
export const SC_APC_CONNECTION_DB = { mean: 0.3, max: 0.6 } as const;

/** Radio de curvatura mínimo de la fibra, en milímetros. Anexo II, apdos. 5.2.4.b (caja de segregación) y 5.2.4.c (roseta). */
export const FIBER_MIN_BEND_MM = { segregationBox: 15, outlet: 20 } as const;

/** Previsión de fibras. Anexo II, apdos. 3.1.4 y 3.3.4. */
export const FIBER_DEMAND = {
  /** Cada acometida óptica lleva dos fibras. */
  fibersPerDrop: 2,
  dropsPerDwelling: 1,
  /** Locales y oficinas en un edificio de viviendas. Sin distribución en planta, una acometida cada 33 m² o fracción. */
  premises: { drops: 1, undefinedAreaM2: 33, undefinedDrops: 1 },
  /** Los mismos, en un edificio destinado sobre todo a locales u oficinas. Anexo II, apdo. 3.1.4.a.iii. */
  officeBuilding: { drops: 2, undefinedAreaM2: 100, undefinedDrops: 2 },
  /** Acometidas para las estancias o instalaciones comunes, en todo el edificio. */
  commonDrops: 2,
  /** Reserva: la demanda se multiplica por 1,2. */
  spareFactor: 1.2,
  /** El cable multifibra es, de preferencia, de hasta 48 fibras. Anexo II, apdo. 5.1.1.d. */
  preferredMaxFibers: 48,
  /** Hasta estos PAU se puede ir con cables de acometida de dos fibras directos desde el recinto. Apdos. 3.3.4 y 4.4. */
  directDropsMaxPau: { flats: 20, houses: 15 },
} as const;

/**
 * Valores de partida de los campos, para cambiarlos por los de la ficha del
 * fabricante. VERIFICAR: son los habituales de catálogo, no valores de norma.
 *  - Fibra monomodo cableada: 0,40 dB/km a 1310 nm y 0,30 dB/km a 1550 nm
 *    (máximos de catálogo de cables G.657.A2; a 1490 nm se toma el de 1310).
 *  - Empalme por fusión: 0,1 dB.
 *  - Exceso de un divisor sobre la pérdida ideal, 10 · log N: 0,5 dB por nivel.
 *  - Equipos GPON de clase B+: receptor de −27 a −8 dBm.
 */
export const FIBER_TYPICAL = {
  attenuationDbPerKm: { 1310: 0.4, 1490: 0.4, 1550: 0.3 },
  spliceDb: 0.1,
  splitterExcessDbPerLevel: 0.5,
  transmitterDbm: 3,
  receiverDbm: { sensitivity: -27, overload: -8 },
  marginDb: 3,
} as const;
