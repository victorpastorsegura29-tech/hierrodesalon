// Valores del Reglamento de ICT (RD 346/2011) y de su desarrollo (Orden ITC/1644/2011).
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Comprobado el 13/12/2026 contra el BOE: RD 346/2011 (texto consolidado) y
// Orden ITC/1644/2011 (BOE núm. 143, de 16/06/2011). Lo que solo se ha podido
// contrastar con fuentes secundarias sigue marcado con `// VERIFICAR`.

/** Impedancia característica de la red de RTV, en ohmios. RD 346/2011, Anexo I, apdos. 4.3 y 4.4.1. */
export const RTV_IMPEDANCE_OHM = 75;

/**
 * Nivel de señal admisible en toma de usuario, en dBµV, para la televisión
 * digital terrestre (COFDM-TV). RD 346/2011, Anexo I, apdo. 4.5.
 */
export const RTV_OUTLET_LEVEL_DBUV = {
  min: 47, // Comprobado: tabla del apdo. 4.5 (47-862 MHz)
  max: 70, // Comprobado: tabla del apdo. 4.5
} as const;

/**
 * Frecuencias de cálculo por defecto para la banda de TDT, en MHz: la más
 * baja y la más alta de la banda. El usuario puede cambiarlas.
 *  - 470 MHz: inicio de la banda de TDT, RD 346/2011, Anexo I, apdo. 4.1.6
 *    (que la define como 470-862 MHz).
 *  - 694 MHz: desde el segundo dividendo digital (RD 391/2019 y RD 392/2019)
 *    la banda 694-790 MHz ya no se usa para televisión, así que la TDT acaba
 *    en 694 MHz. El texto de la ICT no se ha actualizado y sigue diciendo 862.
 */
export const RTV_DEFAULT_FREQUENCIES_MHZ = {
  low: 470,
  high: 694,
} as const;

// ---------------------------------------------------------------------------
// Registros de toma mínimos en viviendas, locales y oficinas
// ---------------------------------------------------------------------------

/**
 * Registros de toma mínimos en VIVIENDAS. Las estancias se cuentan sin baños
 * ni trasteros.
 *
 * Fuente: Orden ITC/1644/2011, Anexo II, apdo. 1.2.E.f (lista de lo que se
 * comprueba en la ICT), que recoge la regla del Anexo III del RD 346/2011:
 *   a) En cada una de las dos estancias principales: 2 registros para tomas de
 *      cables de pares trenzados (se admite un registro con una base de acceso
 *      terminal de 2 tomas), 1 registro para toma de coaxial de servicios de
 *      TBA y 1 registro para toma de coaxial de servicios de RTV.
 *   b) En el resto de las estancias: 1 registro para pares trenzados y
 *      1 registro para coaxial de RTV.
 *   c) En la cercanía del PAU: 1 registro para toma configurable.
 * Y el RD 346/2011, Anexo I, apdo. 3.5.1: tomas de RTV, una por estancia,
 * excluidos baños y trasteros, con un mínimo de dos.
 */
export const DWELLING_OUTLET_RULES = {
  /** Estancias que el reglamento llama "principales". */
  mainRooms: 2,
  /** Por cada estancia principal. */
  perMainRoom: { twistedPair: 2, tba: 1, rtv: 1 },
  /** Por cada una del resto de estancias. */
  perOtherRoom: { twistedPair: 1, tba: 0, rtv: 1 },
  /** Mínimo de tomas de RTV en la vivienda. */
  rtvMinimum: 2,
  /** Registros de toma configurables junto al PAU. */
  configurableNearPau: 1,
} as const;

/**
 * Registros de toma mínimos en LOCALES y OFICINAS.
 *  - Con la distribución en planta definida: un mínimo de tres registros, uno
 *    para cada tipo de cable (pares trenzados, coaxial de TBA y coaxial de RTV).
 *  - Sin la distribución definida: no se instalan registros de toma; los pone
 *    la propiedad cuando defina la distribución.
 * VERIFICAR: regla del Anexo III del RD 346/2011 contrastada solo con fuentes
 * secundarias (guías de fabricantes y proyectos tipo); el texto del BOE no se
 * ha podido leer completo.
 */
export const PREMISES_OUTLET_RULES = {
  withLayout: { twistedPair: 1, tba: 1, rtv: 1 }, // VERIFICAR
  withoutLayout: { twistedPair: 0, tba: 0, rtv: 0 }, // VERIFICAR
} as const;
