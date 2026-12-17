// Casillas del modelo andaluz de la memoria técnica de diseño, medidas sobre
// public/impresos/andalucia/mtd-base.pdf (no es un formulario: no las trae).
// Puntos desde la esquina superior izquierda de cada hoja, [x, y, ancho, alto].
//
// Las celdas salen de las líneas del PDF (pdfplumber): cada casilla es el
// hueco de su celda que deja libre el rótulo impreso, a su derecha o debajo.
// Las casillas de marcar salen de la posición del cuadradito «□», que es una
// letra: su lado es 0,464 veces el cuerpo de la letra.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Cuadradito «□» a partir de la letra: esquina izquierda, parte de arriba y cuerpo. */
const glyph = (page: number, x0: number, top: number, size: number): FormField => ({
  page,
  x: x0 + 0.077 * size,
  y: top + 0.522 * size,
  w: 0.464 * size,
  h: 0.464 * size,
  kind: "check",
});

/** Hoja 1: A titular, B emplazamiento, C quién firma, D categoría del instalador. */
export const P1 = {
  holderName: box(1, [147.0, 196.9, 290.1, 15.6]),
  holderId: box(1, [468.8, 196.9, 62.3, 15.6]),
  holderAddress: box(1, [140.2, 214.1, 296.9, 18.5]),
  holderPostalCode: box(1, [449.7, 214.1, 81.5, 18.5]),
  holderTown: box(1, [93.9, 234.2, 162.3, 18.3]),
  holderProvince: box(1, [257.9, 240.7, 41.9, 11.9]),
  holderPhone: box(1, [326.7, 234.2, 49.0, 18.3]),
  holderEmail: box(1, [425.2, 234.2, 106.0, 18.3]),
  representative: box(1, [126.5, 254.2, 310.7, 19.0]),
  representativeId: box(1, [468.8, 254.2, 62.3, 19.0]),
  siteAddress: box(1, [106.1, 293.4, 202.4, 16.1]),
  siteNumber: box(1, [310.2, 299.9, 20.7, 9.7]),
  siteBlock: box(1, [332.6, 299.9, 31.1, 9.7]),
  sitePortal: box(1, [365.4, 299.9, 20.7, 9.7]),
  siteStair: box(1, [387.8, 299.9, 32.7, 9.7]),
  siteFloor: box(1, [422.2, 299.9, 14.9, 9.7]),
  siteDoor: box(1, [459.0, 293.4, 72.2, 16.1]),
  siteTown: box(1, [93.9, 311.2, 173.1, 16.0]),
  siteProvince: box(1, [293.8, 311.2, 92.4, 16.0]),
  sitePostalCode: box(1, [423.4, 311.2, 107.7, 16.0]),
  installationType: box(1, [145.5, 328.9, 121.4, 14.7]),
  use: box(1, [320.9, 328.9, 107.1, 14.7]),
  /** A la izquierda del rótulo «SUPERFICIE (m²):», que va pegado a la derecha. */
  surface: box(1, [431.0, 328.9, 45.0, 14.7]),
  workNew: glyph(1, 136.6, 344.2, 11.33),
  workExtension: glyph(1, 222.7, 344.2, 11.33),
  workModification: glyph(1, 303.0, 344.2, 11.33),
  byInstaller: glyph(1, 69.4, 380.4, 12.95),
  installerName: box(1, [149.1, 397.0, 159.5, 17.7]),
  installerId: box(1, [340.6, 397.0, 190.5, 17.7]),
  company: box(1, [180.3, 416.1, 128.3, 15.5]),
  companyId: box(1, [340.6, 416.1, 190.6, 15.5]),
  byTechnician: glyph(1, 69.4, 431.9, 12.95),
  technicianName: box(1, [141.1, 448.5, 167.7, 16.0]),
  technicianId: box(1, [340.6, 448.5, 190.5, 16.0]),
  technicianAddress: box(1, [131.4, 466.0, 256.4, 15.1]),
  technicianNumber: box(1, [411.0, 466.0, 120.2, 15.1]),
  technicianTown: box(1, [93.1, 482.6, 215.4, 15.3]),
  technicianPostalCode: box(1, [322.1, 482.6, 90.6, 15.3]),
  technicianPhone: box(1, [438.9, 482.6, 92.2, 15.3]),
  college: box(1, [104.4, 499.3, 249.4, 13.3]),
  collegiateNumber: box(1, [394.0, 499.3, 137.2, 13.3]),
  /** «En ____ a __ de ____ de ____». */
  place: box(1, [100.0, 530.0, 184.0, 8.6]),
  day: box(1, [291.0, 530.0, 32.0, 8.6]),
  month: box(1, [334.0, 530.0, 80.0, 8.6]),
  year: box(1, [425.0, 530.0, 45.0, 8.6]),
  basic: glyph(1, 113.1, 623.5, 11.33),
  specialist: glyph(1, 291.7, 623.5, 11.33),
  /** Modalidades M1 a M9 del especialista. */
  modalities: [145.2, 179.6, 215.8, 248.5, 282.9, 317.3, 351.7, 386.2, 420.6].map((x0) => glyph(1, x0, 643.8, 12.95)),
} as const;

/** Hoja 2: E.1 a E.6. */
export const P2 = {
  cgpOverhead: glyph(2, 67.4, 139.4, 12.93),
  cgpUnderground: glyph(2, 130.0, 139.4, 12.93),
  cgpSurface: glyph(2, 206.0, 139.4, 12.93),
  cgpNiche: glyph(2, 280.1, 139.4, 12.93),
  /** Hasta la «A» impresa. */
  cgpRatedA: box(2, [340.9, 141.8, 77.0, 15.2]),
  cgpFuseA: box(2, [467.0, 141.8, 45.0, 15.2]),
  /** Líneas de puntos de la LGA. */
  lgaInsulationLevel: box(2, [106.0, 176.0, 116.0, 9.0]),
  lgaConductorMaterial: box(2, [261.5, 176.0, 116.0, 9.0]),
  lgaInsulationMaterial: box(2, [121.0, 186.0, 121.0, 9.0]),
  lgaSection: box(2, [323.5, 186.0, 54.0, 9.0]),
  lgaPowerKw: box(2, [381.4, 176.7, 139.8, 22.5]),
  /** Contadores: las celdas no tienen cuadradito; se marca con una X a la derecha del rótulo. */
  metersIndividual: box(2, [100.0, 214.0, 27.0, 20.0]),
  metersConcentrated: box(2, [170.0, 214.0, 26.0, 20.0]),
  metersInRoom: box(2, [213.0, 214.0, 23.0, 20.0]),
  metersInCabinet: box(2, [264.0, 214.0, 18.0, 20.0]),
  metersTotal: box(2, [325.0, 214.0, 36.0, 20.0]),
  metersMainSwitch: box(2, [402.0, 214.0, 23.0, 20.0]),
  metersMainSwitchA: box(2, [455.0, 214.0, 40.0, 20.0]),
  /** E.4: recuadro de las derivaciones individuales, debajo de su explicación. */
  individualLines: box(2, [67.0, 266.0, 452.0, 178.0], true),
  earthElectrode: box(2, [65.7, 465.1, 102.0, 19.0], true),
  earthConductor: box(2, [229.0, 463.0, 133.0, 9.0]),
  earthSection: box(2, [229.0, 472.5, 133.0, 9.0]),
  /** Hasta la «Ω» impresa. */
  earthOhm: box(2, [440.0, 467.0, 56.0, 17.0]),
  special: {
    humid: glyph(2, 170.5, 505.6, 12.93),
    wet: glyph(2, 170.5, 518.9, 12.93),
    highTemperature: glyph(2, 170.5, 536.4, 12.93),
    lowTemperature: glyph(2, 170.5, 559.9, 12.93),
    corrosion: glyph(2, 168.6, 585.6, 12.93),
    dusty: glyph(2, 168.6, 611.0, 12.93),
    batteries: glyph(2, 168.6, 636.7, 12.93),
    electricService: glyph(2, 168.6, 668.5, 12.93),
  },
  /** Cada recuadro de descripción sirve para dos tipos de local. */
  specialText: [
    box(2, [180.8, 506.6, 340.3, 25.5], true),
    box(2, [180.8, 533.9, 340.3, 44.9], true),
    box(2, [180.8, 580.7, 340.3, 48.9], true),
    box(2, [180.8, 631.5, 340.4, 61.0], true),
  ],
} as const;

const E7_TOPS = [115.6, 137.4, 166.6, 186.1, 213.5, 232.0, 261.6, 288.3, 311.1, 334.3, 357.2, 371.1, 400.5];
const E7_ROWS: ReadonlyArray<readonly [number, number]> = [
  [119.5, 13.3], [140.7, 13.6], [162.2, 20.1], [190.1, 12.1], [210.2, 17.9], [236.0, 12.1], [255.9, 22.5],
  [286.3, 14.9], [309.2, 15.2], [332.3, 15.0], [355.3, 14.8], [377.9, 12.7], [398.5, 20.1],
];
const F_ROWS: ReadonlyArray<readonly [number, number]> = [
  [445.4, 16.2], [463.1, 15.5], [480.0, 16.8], [498.3, 13.7], [513.5, 15.1], [530.1, 14.4], [545.5, 16.3], [563.2, 15.5], [580.2, 14.9], [596.5, 13.7],
];

/** Hoja 3: E.7 otras instalaciones, F receptores y G.1 instalaciones de enlace. */
export const P3 = {
  /** E.7, en el orden del impreso (el mismo que OTHER_ORDER). */
  others: E7_ROWS.map(([y, h], index) => ({
    check: glyph(3, index === 0 ? 193.3 : 193.9, E7_TOPS[index], 11.3),
    description: box(3, [208.0, y, 205.0, h], true),
    powerKw: box(3, [414.4, y, 109.9, h]),
  })),
  /** Alumbrado exterior: n.º de luminarias, lámpara y soporte en casillas aparte. */
  outdoorLuminaires: box(3, [208.0, 119.5, 56.2, 13.3]),
  outdoorLamp: box(3, [265.6, 119.5, 89.7, 13.3]),
  outdoorSupport: box(3, [356.8, 119.5, 56.2, 13.3]),
  receivers: F_ROWS.map(([y, h]) => ({
    code: box(3, [64.8, y, 44.8, h]),
    name: box(3, [111.0, y, 302.0, h]),
    powerKw: box(3, [414.4, y, 109.9, h]),
  })),
  /** G.1: potencia, longitud, material y sección, intensidad admisible y caída. */
  lga: [206.4, 275.2, 332.4, 401.2, 452.6].map((x, index) => box(3, [x, 670.3, [67.3, 55.8, 67.3, 50.0, 71.8][index], 16.3])),
  di: [206.4, 275.2, 332.4, 401.2, 452.6].map((x, index) => box(3, [x, 688.0, [67.3, 55.8, 67.3, 50.0, 71.8][index], 16.7])),
} as const;

/** Hoja 4: G.2 (dos filas), H esquema unifilar e I plano de emplazamiento. */
export const P4 = {
  /** Nombre, potencia, longitud, protección, material y sección, intensidad admisible y caída. */
  interior: [
    [135.2, 16.0],
    [152.7, 17.4],
  ].map(([y, h]) =>
    [
      [75.0, 135.4],
      [211.8, 44.1],
      [257.4, 33.0],
      [291.8, 50.8],
      [344.0, 62.8],
      [408.3, 49.2],
      [458.9, 57.6],
    ].map(([x, w]) => box(4, [x, y, w, h])),
  ),
  /** Recuadro del unifilar, debajo de las dos notas impresas. */
  unifilar: box(4, [75.0, 237.0, 441.6, 110.0]),
  location: box(4, [75.0, 367.3, 441.6, 156.1], true),
} as const;
