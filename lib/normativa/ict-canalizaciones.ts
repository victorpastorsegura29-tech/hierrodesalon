// Canalizaciones, registros y recintos de la ICT.
//
// Leído el 23/12/2026 en el texto consolidado del RD 346/2011 publicado en el
// BOE (https://boe.es/buscar/act.php?id=BOE-A-2011-5834), Anexo III en la
// redacción de la Orden ECE/983/2019. Comprobado.
//
// En todo el Anexo III, un «PAU» es una vivienda, un local, una oficina o una
// estancia común (nota 1 del anexo). Medidas en milímetros.

/** Medidas interiores mínimas: alto × ancho × fondo, salvo que se diga otra cosa. */
export type Size = readonly [number, number, number];

interface Row {
  /** La fila vale hasta este número de PAU, incluido. */
  upToPau: number;
}

const INF = Number.POSITIVE_INFINITY;

/** Arqueta de entrada (largo × ancho × fondo). Anexo III, apdo. 5.1. */
export const ENTRY_CHAMBER: ReadonlyArray<Row & { size: Size }> = [
  { upToPau: 20, size: [400, 400, 600] },
  { upToPau: 100, size: [600, 600, 800] },
  { upToPau: INF, size: [800, 700, 820] },
];

/** Canalización externa: tubos de 63 mm de diámetro exterior. Anexo III, apdo. 5.2. */
export const EXTERNAL_CONDUIT = {
  diameterMm: 63,
  rows: [
    { upToPau: 4, service: 2, spare: 1 },
    { upToPau: 20, service: 2, spare: 2 },
    { upToPau: 40, service: 3, spare: 2 },
    { upToPau: INF, service: 4, spare: 2 },
  ] as ReadonlyArray<Row & { service: number; spare: number }>,
  /** Arquetas de paso: cada 50 m y en los cambios de dirección. */
  passChamber: { size: [400, 400, 400] as Size, everyM: 50 },
} as const;

/** Canalización de enlace. Anexo III, apdos. 5.4.1 (inferior) y 5.4.2 (superior). */
export const LINK_CONDUIT = {
  /** Entrada inferior: los mismos tubos que la externa, de 40 a 63 mm y ocupados al 50 % como mucho. */
  lower: {
    diameterMm: { min: 40, max: 63 },
    maxOccupancy: 0.5,
    register: [450, 450, 120] as Size,
    chamber: [400, 400, 400] as Size,
    /** Un registro cada tantos metros, según el montaje. */
    everyM: { embedded: 30, surface: 50, buried: 50 },
  },
  /** Entrada superior, desde las antenas: dos tubos de 40 mm, o canal de 3.000 mm² con dos compartimentos. */
  upper: { conduits: 2, diameterMm: 40, trunkingMm2: 3000, register: [360, 360, 120] as Size },
} as const;

/** Recintos inferior (RITI) y superior (RITS), cada uno. Anexo III, apdo. 5.5.1. */
export const TELECOM_ROOMS: ReadonlyArray<Row & { size: Size }> = [
  { upToPau: 20, size: [2000, 1000, 500] },
  { upToPau: 45, size: [2000, 1500, 500] },
  { upToPau: 74, size: [2300, 2000, 1000] },
  { upToPau: INF, size: [2300, 2000, 2000] },
];

/** Recinto único (RITU). Anexo III, apdo. 5.5.1; hasta 5 PAU depende de si hay zonas comunes. */
export const SINGLE_ROOM = {
  smallWithoutCommonAreas: { upToPau: 5, size: [1000, 500, 300] as Size },
  rows: [
    { upToPau: 5, size: [1000, 1000, 500] },
    { upToPau: 16, size: [2000, 1000, 500] },
    { upToPau: 30, size: [2000, 1500, 1000] },
    { upToPau: INF, size: [2000, 2000, 1500] },
  ] as ReadonlyArray<Row & { size: Size }>,
  /** En pisos: hasta tres alturas y planta baja, y 16 PAU. En unifamiliares, siempre. Anexo III, apdo. 4.5.3.i. */
  flats: { maxFloors: 4, maxPau: 16 },
} as const;

/** Recinto único ampliado (RITU-A): lo que no entra en el RITU, hasta 30 PAU. Anexo III, apdos. 4.5.3.ii y 5.5.1. */
export const EXTENDED_SINGLE_ROOM: ReadonlyArray<Row & { size: Size }> = [
  { upToPau: 20, size: [2000, 2000, 500] },
  { upToPau: 30, size: [2000, 3000, 500] },
];

/** Hasta cuántos PAU los recintos pueden ser armarios modulares (RITM). Anexo III, apdo. 4.5.4. */
export const MODULAR_ROOM_MAX_PAU = { flats: 45, houses: 20 } as const;

/** Canalización principal: tubos de 50 mm de diámetro exterior. Anexo III, apdos. 5.7 y 5.7.1. */
export const MAIN_CONDUIT = {
  diameterMm: 50,
  maxOccupancy: 0.5,
  rows: [
    { upToPau: 10, rtv: 1, pairs: 1, coax: 1, fiber: 1, spare: 1 },
    { upToPau: 20, rtv: 1, pairs: 1, coax: 2, fiber: 1, spare: 1 },
    { upToPau: 30, rtv: 1, pairs: 2, coax: 1, fiber: 1, spare: 2 },
  ] as ReadonlyArray<Row & { rtv: number; pairs: number; coax: number; fiber: number; spare: number }>,
  /** Más de 30 PAU: cálculo específico en el proyecto, con esta capacidad mínima. */
  specific: { rtv: 1, pauPerPairsConduit: 20, coax: 1, fiber: 1, pauPerSpareConduit: 15, minSpare: 3 },
  /** Usuarios por planta a partir de los cuales conviene otra vertical. */
  maxPauPerFloor: 8,
} as const;

/** Registros secundarios (alto × ancho × fondo). Anexo III, apdo. 5.8. */
export const SECONDARY_REGISTER = {
  small: [450, 450, 150] as Size,
  medium: [500, 700, 150] as Size,
  large: [550, 1000, 150] as Size,
  chamber: [400, 400, 400] as Size,
  /** El pequeño vale con estos usuarios por planta y hasta este total, o con estos otros y hasta estas plantas. */
  smallLimits: { perFloor: 3, total: 20, orPerFloor: 4, orFloors: 5 },
  mediumMaxPau: 30,
  /** Además, uno en cada tramo de tantos metros de canalización principal. */
  everyM: 30,
} as const;

/** PAU que atiende como mucho cada tubo de la canalización secundaria en su tramo común. Anexo III, apdo. 5.9. */
export const SECONDARY_CONDUIT_CAPACITY = [
  { diameterMm: 25, pairsFiberIndoor: 3, pairsFiberOutdoor: 2, tba: 2, rtv: 2 },
  { diameterMm: 32, pairsFiberIndoor: 6, pairsFiberOutdoor: 4, tba: 6, rtv: 6 },
  { diameterMm: 40, pairsFiberIndoor: 8, pairsFiberOutdoor: 6, tba: 8, rtv: 8 },
] as const;

/**
 * Registro de paso tipo A en la derivación: se puede quitar con menos de seis
 * viviendas por planta (o en unifamiliares) y como mucho 15 m. Anexo III, apdo. 5.9.
 */
export const BRANCH_REGISTER_WAIVER = { lessThanPerFloor: 6, maxDistanceM: 15 } as const;

/** Registros de paso (alto × ancho × fondo). Anexo III, apdo. 5.10. */
export const PASS_REGISTERS = {
  a: [360, 360, 120] as Size,
  b: [100, 100, 40] as Size,
  c: [100, 160, 40] as Size,
} as const;

/** Registro de terminación de red, con dos bases de enchufe. Anexo III, apdo. 5.11. */
export const TERMINATION_REGISTER = {
  vertical: [500, 600, 80] as Size,
  pair: [500, 300, 80] as Size,
  horizontal: [300, 400, 300] as Size,
  sockets: 2,
} as const;

/**
 * Lo demás que pide el Anexo III, apdo. 5.11, al registro de terminación de red
 * (leído en boe.es el 25/12/2026, texto consolidado):
 *  - opción 4: la RTV puede ir aparte, en su propia envolvente comunicada con la
 *    otra, con una base de enchufe;
 *  - hueco libre en el panel del fondo para los equipos del operador, con el
 *    equipamiento en vertical;
 *  - rejilla de ventilación si va a llevar equipos activos, para el calor estimado.
 */
export const TERMINATION_REGISTER_DETAILS = {
  separateRtv: { size: [200, 300, 60] as Size, sockets: 1 },
  freePanelMm: [300, 500],
  activeEquipmentHeatW: 25,
} as const;

/** Alimentación eléctrica de los recintos. Anexo III, apdo. 5.5.5. */
export const TELECOM_ROOM_SUPPLY = {
  /** Del cuadro de servicios generales a cada recinto: 2 × 6 mm² + T en tubo de 32 mm. */
  sectionMm2: 6,
  conduitMm: 32,
  /** De la centralización de contadores: dos tubos al inferior (o único) y uno al superior. */
  meterConduits: { lower: 2, upper: 1 },
} as const;
