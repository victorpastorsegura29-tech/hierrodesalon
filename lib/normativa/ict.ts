// Valores del Reglamento de ICT (RD 346/2011) y de su desarrollo (Orden ITC/1644/2011).
// Regla del proyecto: los valores normativos viven aquí, con su referencia al
// lado, y nunca escritos dentro de la lógica de cálculo.
//
// Comprobado el 13 y 14/12/2026 contra el BOE: RD 346/2011 (texto consolidado),
// Orden ITC/1644/2011 (BOE núm. 143, de 16/06/2011) y Orden ECE/983/2019
// (BOE núm. 238, de 03/10/2019), que modifica los anexos II y III. Lo que solo se ha podido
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
 * Fuente: RD 346/2011, Anexo III, apdo. 5.13.a, en la redacción de la Orden
 * ECE/983/2019 (y lista de comprobación de la Orden ITC/1644/2011, Anexo II,
 * apdo. 1.2.E):
 *   a) En cada una de las dos estancias principales: 2 registros para tomas de
 *      cables de pares trenzados, 1 registro para toma de coaxial de servicios
 *      de TBA y 1 registro para toma de coaxial de servicios de RTV.
 *      En una de ellas, preferiblemente el salón, 1 registro para toma de fibra.
 *   b) En el resto de las estancias: 1 registro para pares trenzados y
 *      1 registro para coaxial de RTV.
 *   c) En la cercanía del PAU: 1 registro para toma configurable.
 * Anexo II, apdo. 3.5.1.a (misma Orden): los registros de pares llevan base de
 * acceso terminal (BAT) de dos tomas; en el salón, al menos dos, y una de
 * ellas a menos de 50 cm de la toma de fibra.
 * Anexo I, apdo. 3.5.1: tomas de RTV, una por estancia, mínimo dos.
 */
export const DWELLING_OUTLET_RULES = {
  /** Estancias que el reglamento llama "principales". */
  mainRooms: 2,
  /** Por cada estancia principal. */
  perMainRoom: { twistedPair: 2, tba: 1, rtv: 1 },
  /** Por cada una del resto de estancias. */
  perOtherRoom: { twistedPair: 1, tba: 0, rtv: 1 },
  /** Registros para toma de fibra óptica en la vivienda (en una estancia principal). */
  fiber: 1,
  /** Mínimo de tomas de RTV en la vivienda. */
  rtvMinimum: 2,
  /** Registros de toma configurables junto al PAU. */
  configurableNearPau: 1,
} as const;

/**
 * Registros de toma mínimos en LOCALES y OFICINAS.
 *  - Con la distribución en planta definida: un registro de pares trenzados
 *    (con BAT de dos tomas) por cada estancia, excluidos baños y trasteros
 *    (RD 346/2011, Anexo II, apdo. 3.5.1.b, redacción de la Orden ECE/983/2019).
 *    Coaxial de TBA y de RTV: uno de cada.
 *  - Sin la distribución definida: no se instala red interior de usuario; la
 *    diseña la propiedad cuando defina la distribución (apdo. 3.5.1.c).
 */
export const PREMISES_OUTLET_RULES = {
  withLayout: {
    twistedPairPerRoom: 1,
    /** VERIFICAR: uno de cada tipo de coaxial; solo contrastado con fuentes secundarias. */
    tba: 1, // VERIFICAR
    rtv: 1, // VERIFICAR
  },
} as const;

// ---------------------------------------------------------------------------
// Canalizaciones (para medir sobre plano)
// ---------------------------------------------------------------------------

/**
 * Canalización interior de usuario y canalización secundaria.
 * VERIFICAR: el anexo de canalizaciones del RD 346/2011 no se ha podido leer en
 * el BOE (la copia consolidada se corta antes) y la Orden ECE/983/2019 no
 * cambia estos apartados. Los valores salen de un documento técnico sobre la
 * ICT de 2011 (dimensionado de la red de dispersión y de la red interior de
 * usuario, IES Politécnico de Vigo). Un proyecto de ICT anterior a 2011 da
 * otros valores (4 tubos de 25 mm y 3 tubos de 20 mm), así que hay que
 * comprobarlos con el texto oficial antes de darlos por buenos.
 */
export const USER_CANALIZATION = {
  /** Red interior en estrella desde el registro de terminación de red, con tubos independientes. */
  topology: "star",
  /** Diámetro exterior mínimo de los tubos de la canalización interior de usuario, en mm. */
  minConduitMm: 20, // VERIFICAR
  /** Espacios independientes como mínimo (uno por red). */
  minSpaces: 3, // VERIFICAR
  /** Distancia máxima de un registro de toma a una base de enchufe, en metros. */
  socketMaxDistanceM: 0.5, // VERIFICAR
  /** Altura de las envolventes (registro de terminación de red...) sobre el suelo, en metros. */
  enclosureHeightM: { min: 0.2, max: 2.3 }, // VERIFICAR
} as const;

export const SECONDARY_CANALIZATION = {
  /** Tubos que entran en cada vivienda desde el registro de paso, y su diámetro exterior en mm. */
  dwellingConduits: 3, // VERIFICAR
  dwellingConduitMm: 25, // VERIFICAR
  /** Un registro de paso como mínimo cada tantos metros de canalización secundaria. */
  passRegisterEveryM: 15, // VERIFICAR
} as const;
