// Casillas del impreso de Castilla-La Mancha (memoria técnica de diseño),
// medidas sobre public/impresos/castilla-la-mancha/mtd-base.pdf: el impreso es
// un Word y, pasado a PDF, no trae casillas. Puntos desde la esquina superior
// izquierda de cada hoja, [x, y, ancho, alto].
//
// Las celdas salen de las líneas del PDF (pdfplumber). Donde el impreso trae la
// unidad dentro de la casilla («V», «W», «A», «mm² Cu»...), la casilla acaba
// justo antes de la unidad. Las tablas de las hojas 3 y 4 se arman con las
// líneas de sus filas y columnas.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Cuadradito de marcar: esquina superior izquierda y lado. */
const check = (page: number, x: number, y: number, side: number): FormField => ({ page, x, y, w: side, h: side, kind: "check" });

/** Hoja 1: titular, datos de la instalación, enlace, protecciones, tierra y quién suscribe. */
export const P1 = {
  holderName: box(1, [71.3, 157.7, 322.4, 20.0]),
  holderId: box(1, [393.7, 157.7, 127.6, 20.0]),
  town: box(1, [71.3, 189.7, 123.9, 20.0]),
  street: box(1, [195.2, 189.7, 198.5, 20.0]),
  number: box(1, [393.7, 189.7, 70.9, 20.0]),
  floor: box(1, [464.6, 189.7, 56.7, 20.0]),
  // Datos de la instalación (la unidad viene impresa a la derecha de cada casilla)
  voltage: box(1, [71.3, 256.1, 44.0, 19.9]),
  plannedW: box(1, [131.5, 256.1, 37.5, 19.9]),
  icpA: box(1, [223.6, 256.1, 31.5, 19.9]),
  earthOhm: box(1, [301.5, 256.1, 30.0, 19.9]),
  distributor: box(1, [386.6, 256.1, 134.7, 19.9]),
  workCode: box(1, [71.3, 292.0, 67.2, 18.0]),
  use: box(1, [138.5, 292.0, 219.7, 18.0]),
  surface: box(1, [358.2, 292.0, 31.0, 18.0]),
  capacity: box(1, [436.2, 292.0, 21.0, 18.0]),
  // Acometida (según la empresa suministradora)
  connectionPoint: box(1, [71.3, 346.0, 166.5, 14.0]),
  serviceType: box(1, [237.8, 346.0, 99.2, 14.0]),
  serviceSection: box(1, [337.0, 346.0, 31.0, 14.0]),
  serviceMaterial: box(1, [422.1, 346.0, 99.2, 14.0]),
  // CGP o caja de seguridad
  cgpType: box(1, [71.3, 392.9, 166.5, 18.0]),
  cgpBaseA: box(1, [237.8, 392.9, 60.0, 18.0]),
  cgpFuseA: box(1, [379.5, 392.9, 64.0, 18.0]),
  // Línea general de alimentación o derivación individual («mm² Cu» impreso)
  lineType: box(1, [71.3, 449.2, 166.5, 14.0]),
  lineSection: box(1, [237.8, 449.2, 122.0, 14.0]),
  // Módulo de medida
  meterType: box(1, [71.3, 499.1, 166.5, 14.0]),
  meterPlace: box(1, [237.8, 499.1, 283.5, 14.0]),
  // Protecciones: «In= ... A», «In= ... A» e «If= ... mA»
  mainBreakerA: box(1, [146.0, 549.1, 25.0, 17.0]),
  rcdA: box(1, [302.0, 549.1, 21.0, 17.0]),
  rcdMa: box(1, [442.0, 549.1, 20.0, 17.0]),
  // Puesta a tierra («S= ... mm² Cu»)
  electrodes: box(1, [71.3, 602.0, 132.8, 16.0]),
  earthType: box(1, [204.1, 602.0, 132.9, 16.0]),
  bondSection: box(1, [366.0, 602.0, 17.5, 16.0]),
  mainEarthSection: box(1, [458.5, 602.0, 17.0, 16.0]),
  // Quién suscribe
  byInstaller: check(1, 113.1, 625.9, 7.8),
  byTechnician: check(1, 282.9, 625.9, 7.9),
  signerName: box(1, [71.5, 634.4, 332.6, 13.8]),
  signerId: box(1, [404.1, 634.4, 117.1, 13.8]),
  company: box(1, [71.5, 657.5, 332.6, 13.8]),
  companyRegistration: box(1, [404.1, 657.5, 117.1, 13.8]),
  /** Bajo «Fecha y firma del personal instalador/técnico competente»: lugar y fecha. */
  signDate: box(1, [77.5, 693.0, 250.0, 11.0]),
} as const;

/** Hoja 2: relación de receptores, memoria descriptiva y croquis de trazado. */
export const P2 = {
  receivers: box(2, [42.3, 45.3, 511.4, 110.0], true),
  description: box(2, [42.3, 191.3, 511.4, 145.5], true),
  layout: box(2, [42.3, 364.2, 511.4, 392.3], true),
} as const;

/** Columnas de una tabla: bordes de izquierda a derecha. */
function columns(page: number, edges: readonly number[], top: number, bottom: number): FormField[] {
  return edges.slice(0, -1).map((x, index) => box(page, [x, top, edges[index + 1] - x, bottom - top]));
}

/** Hoja 3 (apaisada): derivaciones individuales, resumen de cálculo de las instalaciones de enlace. */
const P3_EDGES = [179.3, 223.7, 268.0, 312.3, 356.7, 401.0, 445.3, 489.7, 534.1, 578.4, 622.7, 667.1, 711.4, 755.7, 800.1] as const;
const P3_ROW = 11.6;

export interface LinkRow {
  /** Potencia de cálculo (kW), tensión (V), intensidad (A), conductores por sección, material, aislamiento (kV), tipo de instalación,
   * longitud (m), c.d.t. máxima (%), potencia máxima admisible (kW), potencia instalada (kW), fusible (A), IGA (A) y diferencial (A). */
  cells: FormField[];
  /** Casilla para el tipo o el nombre, si la fila la tiene. */
  label?: FormField;
}

function linkRow(top: number, label?: Rect): LinkRow {
  return { cells: columns(3, P3_EDGES, top, top + P3_ROW), ...(label ? { label: box(3, label) } : {}) };
}

const sixRows = (first: number, label: (top: number) => Rect) => Array.from({ length: 6 }, (_, index) => linkRow(first + index * P3_ROW, label(first + index * P3_ROW)));

export const P3 = {
  service: linkRow(135.9),
  lga: [linkRow(147.5), linkRow(159.1)],
  /** Derivación tipo de viviendas de electrificación básica y elevada: seis filas cada una, con su tipo delante. */
  basic: sixRows(170.7, (top) => [138.7, top, 40.6, P3_ROW]),
  high: sixRows(240.3, (top) => [138.7, top, 40.6, P3_ROW]),
  services: [linkRow(309.9, [138.7, 309.9, 40.6, P3_ROW]), linkRow(321.5, [138.7, 321.5, 40.6, P3_ROW])],
  garage: [linkRow(333.1, [138.7, 333.1, 40.6, P3_ROW]), linkRow(344.7, [138.7, 344.7, 40.6, P3_ROW])],
  /** Locales comerciales y oficinas: seis filas «TIPO» con su nombre delante. */
  premises: sixRows(356.3, (top) => [138.7, top, 40.6, P3_ROW]),
  /** Otras instalaciones: seis filas con el nombre delante. */
  other: sixRows(425.9, (top) => [81.9, top, 97.4, P3_ROW]),
} as const;

/** Hoja 4: circuitos internos, resumen de cálculo. */
const P4_EDGES = [192.9, 224.2, 255.3, 286.5, 317.8, 348.9, 380.1, 411.4, 442.5, 473.7, 505.0, 536.1, 570.2] as const;

export interface CircuitRow {
  /** Potencia de cálculo (kW), tensión (V), intensidad (A), conductores por sección, material, aislamiento (kV), tipo de instalación,
   * longitud (m), c.d.t. máxima (%), potencia máxima admisible (kW), potencia instalada (kW) y fusible o PIA (A). */
  cells: FormField[];
}

const circuitRows = (tops: readonly number[], bottom: number): CircuitRow[] => tops.map((top, index) => ({ cells: columns(4, P4_EDGES, top, index + 1 < tops.length ? tops[index + 1] : bottom) }));

/** Filas de la hoja 4, de arriba abajo (una fila por cada línea horizontal de la tabla). */
const P4_TOPS = [
  132.2, 143.6, 154.9, 166.3, 177.6, 189.0, 200.3, 211.7, 223.0, 234.4, 245.7, 257.1, 268.4, 279.8, 291.1, 302.5, 313.8, 325.2, 336.5, 347.9, 359.2, 370.6,
  381.9, 393.3, 404.6, 416.0, 427.3, 438.7, 450.0, 461.4, 472.7, 484.1, 495.4, 506.8, 518.1, 529.5, 540.8, 552.2, 563.5, 574.9, 586.9, 598.9, 610.9, 622.9,
  634.9, 646.9, 666.9, 678.9, 690.9, 702.9, 714.9, 726.9, 738.9, 750.9,
] as const;
const ALL_ROWS = circuitRows(P4_TOPS, 762.9);

/** Celda «Tipo vivienda» de cada bloque de circuitos. */
const typeCell = (first: number, count: number) => box(4, [72.9, P4_TOPS[first], 48.0, P4_TOPS[first + count] - P4_TOPS[first]]);

export const P4 = {
  /** Tres viviendas tipo de electrificación básica (C1 a C5) y dos de elevada (C1 a C12). */
  basic: [0, 5, 10].map((first) => ({ type: typeCell(first, 5), rows: ALL_ROWS.slice(first, first + 5) })),
  high: [15, 27].map((first) => ({ type: typeCell(first, 12), rows: ALL_ROWS.slice(first, first + 12) })),
  /** Servicios generales: ascensores, aparatos elevadores, centrales de calor y frío, grupos de presión, alumbrado de portal, de
   * escalera y de espacios comunes, piscinas, red interna de comunicaciones y otros. */
  services: ALL_ROWS.slice(39, 49),
  /** Instalaciones industriales: «Circuito 1» a «Circuito 5». */
  industrial: ALL_ROWS.slice(49, 54),
} as const;

/** Hoja 6 (solo alumbrado exterior): tipo y uso del alumbrado y relación de luminarias. */
const P6_TOP = 237.8;
const P6_ROW = 15;
export const P6 = {
  type: box(6, [169.2, 118.9, 387.3, 15.0]),
  use: box(6, [169.2, 133.9, 387.3, 15.0]),
  rows: Array.from({ length: 34 }, (_, index) => {
    const top = P6_TOP + index * P6_ROW;
    return { units: box(6, [46.2, top, 56.7, P6_ROW]), description: box(6, [102.9, top, 354.4, P6_ROW]), kw: box(6, [457.3, top, 99.2, P6_ROW]) };
  }),
  totalKw: box(6, [457.3, 747.8, 99.2, 15.0]),
} as const;

/** Recuadro del esquema unifilar (hoja 5). */
export const P5 = { unifilar: box(5, [42.8, 143.7, 522.8, 626.1], true) } as const;
