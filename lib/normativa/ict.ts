// Valores del Reglamento de ICT (RD 346/2011) y de su desarrollo (Orden ITC/1644/2011).
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// TODOS los valores de este archivo están pendientes de comprobar contra el
// texto oficial: van marcados con `// VERIFICAR`. Donde la regla no estaba
// clara se ha dejado `null` a propósito, en lugar de inventarla.

/** Impedancia característica de la red de RTV, en ohmios. */
export const RTV_IMPEDANCE_OHM = 75;

/**
 * Nivel de señal admisible en toma de usuario, en dBµV, para la televisión
 * digital terrestre (COFDM-TV). RD 346/2011, Anexo I, apdo. 4.5.
 */
export const RTV_OUTLET_LEVEL_DBUV = {
  min: 47, // VERIFICAR
  max: 70, // VERIFICAR
} as const;

/**
 * Frecuencias de cálculo por defecto para la banda de TDT, en MHz: la más
 * baja y la más alta de la banda. El usuario puede cambiarlas.
 */
export const RTV_DEFAULT_FREQUENCIES_MHZ = {
  low: 470, // VERIFICAR
  high: 694, // VERIFICAR
} as const;

// ---------------------------------------------------------------------------
// Tomas y registros mínimos por vivienda, local u oficina
// ---------------------------------------------------------------------------

/** Regla del tipo "una toma por cada N estancias o fracción, con un mínimo". */
export interface OutletRule {
  /** Estancias por cada toma (1 = una toma por estancia). */
  roomsPerOutlet: number;
  /** Número mínimo de tomas. */
  minimum: number;
}

/**
 * Mínimos en VIVIENDAS. Las estancias se cuentan sin baños ni trasteros.
 * RD 346/2011, Anexo I (RTV) y Anexo II (pares trenzados, coaxial y fibra).
 */
export const DWELLING_OUTLET_RULES = {
  /** Tomas de RTV: una por estancia, mínimo dos. */
  rtv: { roomsPerOutlet: 1, minimum: 2 } as OutletRule, // VERIFICAR
  /** Registros de toma de cable de pares trenzados: uno por estancia, mínimo dos. */
  twistedPairRegisters: { roomsPerOutlet: 1, minimum: 2 } as OutletRule, // VERIFICAR
  /** De esos registros, cuántos llevan base doble (dos conectores RJ45). */
  twistedPairDoubleRegisters: 2, // VERIFICAR
  /** Tomas de cable coaxial (banda ancha): una por cada dos estancias o fracción, mínimo dos. */
  coaxial: { roomsPerOutlet: 2, minimum: 2 } as OutletRule, // VERIFICAR
  /** Registros de terminación de red (donde se alojan los PAU) por vivienda. */
  networkTerminationRegisters: 1, // VERIFICAR
  /** Registros de toma configurables (sin asignar) junto al registro de terminación de red. */
  spareRegistersNearTermination: null as number | null, // VERIFICAR: no se ha cargado; pendiente de confirmar si aplica
} as const;

/**
 * Mínimos en LOCALES y OFICINAS.
 * PENDIENTE: la regla depende de si la distribución interior está definida y
 * de la superficie. No se ha cargado para no inventarla: mientras alguna de
 * las tres sea `null`, la calculadora avisa de que la regla está pendiente.
 * Si la regla real va por superficie, habrá que ampliar el cálculo.
 */
export const PREMISES_OUTLET_RULES: {
  rtv: OutletRule | null;
  twistedPairRegisters: OutletRule | null;
  coaxial: OutletRule | null;
} = {
  rtv: null, // VERIFICAR
  twistedPairRegisters: null, // VERIFICAR
  coaxial: null, // VERIFICAR
};
