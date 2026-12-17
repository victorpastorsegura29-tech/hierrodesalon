// Casillas de la memoria técnica de diseño de Asturias (BT-03A y BT-03BC),
// medidas sobre public/impresos/asturias/mtd-base.pdf: el modelo es un Word y
// una hoja de cálculo y, pasados a PDF, no traen casillas. Puntos desde la
// esquina superior izquierda de cada hoja, [x, y, ancho, alto].
//
// Las celdas salen de las líneas del PDF (pdfplumber). Las casillas de marcar
// de la hoja 2 son cuadraditos de 12,5 × 9,7 puntos en dos columnas.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Hoja 1 (BT-03A): titular, datos de la instalación y autor de la memoria. */
export const P1 = {
  holderName: box(1, [164.7, 151.4, 377.4, 14.0]),
  holderAddress: box(1, [110.7, 165.4, 431.4, 14.0]),
  holderTown: box(1, [110.7, 179.4, 243.8, 14.0]),
  holderPostalCode: box(1, [453.5, 179.4, 88.6, 14.0]),
  holderProvince: box(1, [110.7, 193.4, 243.8, 14.0]),
  holderPhone: box(1, [453.5, 193.4, 88.6, 14.0]),
  // Datos de la instalación
  address: box(1, [133.4, 263.6, 408.7, 14.0]),
  town: box(1, [133.4, 277.6, 229.1, 14.0]),
  postalCode: box(1, [458.5, 277.6, 83.6, 14.0]),
  municipality: box(1, [133.4, 291.6, 408.7, 14.0]),
  use: box(1, [164.8, 319.6, 287.9, 14.0]),
  surface: box(1, [501.6, 319.6, 40.5, 14.0]),
  maxPower: box(1, [263.7, 347.6, 117.8, 14.0]),
  voltage: box(1, [453.7, 347.6, 88.4, 14.0]),
  backupPower: box(1, [263.7, 361.6, 117.8, 14.0]),
  backupVoltage: box(1, [453.7, 361.6, 88.4, 14.0]),
  workNew: box(1, [110.7, 389.6, 18.0, 14.0]),
  workExtension: box(1, [200.7, 389.6, 18.0, 14.0]),
  workReform: box(1, [278.7, 389.6, 16.5, 14.0]),
  classification: box(1, [506.7, 389.6, 35.4, 14.0]),
  supplies: box(1, [210.7, 417.6, 62.0, 14.0]),
  budget: box(1, [453.7, 417.6, 88.4, 14.0]),
  // Autor de la memoria
  authorName: box(1, [66.0, 501.8, 359.7, 14.0]),
  authorId: box(1, [462.7, 501.8, 79.4, 14.0]),
  authorAddress: box(1, [133.4, 515.8, 408.7, 14.0]),
  authorTown: box(1, [133.4, 529.8, 229.1, 14.0]),
  authorPostalCode: box(1, [458.5, 529.8, 83.6, 14.0]),
  authorProvince: box(1, [133.4, 543.8, 229.1, 14.0]),
  authorPhone: box(1, [458.5, 543.8, 83.6, 14.0]),
  company: box(1, [218.7, 571.8, 323.4, 14.0]),
  companyNumber: box(1, [218.7, 585.8, 54.0, 14.0]),
  basic: box(1, [371.7, 585.8, 18.0, 14.0]),
  specialist: box(1, [371.7, 599.8, 18.0, 14.0]),
  college: box(1, [165.0, 627.8, 377.1, 14.0]),
  collegiateNumber: box(1, [165.0, 641.8, 72.0, 14.0]),
  // «.......... A ...... DE .............. DE 20....»
  signPlace: box(1, [160.4, 692.0, 84.2, 12.0]),
  signDay: box(1, [254.8, 692.0, 26.6, 12.0]),
  signMonth: box(1, [296.9, 692.0, 104.2, 12.0]),
  signYear: box(1, [425.5, 692.0, 12.0, 12.0]),
} as const;

/** Cuadradito de la hoja 2 en la columna de la izquierda o de la derecha, a la altura de su rótulo. */
const option = (column: "left" | "right", labelTop: number): FormField => ({ page: 2, x: column === "left" ? 53.2 : 269.3, y: labelTop - 1.4, w: 12.5, h: 9.7, kind: "check" });

/** Hoja 2 (BT-03A): datos más significativos de la instalación. */
export const P2 = {
  classification: {
    generic: option("left", 95.2),
    publicPremises: option("left", 104.9),
    fireRisk: option("left", 114.6),
    wet: option("left", 124.3),
    specialVoltages: option("left", 134.0),
    generators: option("left", 143.7),
    electricFences: option("left", 153.4),
    lifts: option("left", 163.1),
    other: option("left", 182.5),
    poolsFountains: option("right", 95.2),
    works: option("right", 104.9),
    temporaryFairs: option("right", 114.6),
    dwellings: option("right", 124.3),
    caravans: option("right", 134.0),
  },
  system: {
    overhead: option("left", 229.5),
    underground: option("left", 239.2),
    onWalls: option("left", 248.9),
    surfaceConduit: option("left", 258.6),
    embeddedConduit: option("left", 268.3),
    cavities: option("left", 278.0),
    trays: option("right", 229.5),
    trunking: option("right", 239.2),
    mouldings: option("right", 248.9),
    inStructure: option("right", 258.6),
    busbar: option("right", 268.3),
    other: option("right", 278.0),
  },
  neutral: { tnS: option("left", 334.7), tnC: option("left", 344.4), tnCS: option("left", 354.1), tt: option("right", 334.7), it: option("right", 344.4) },
  direct: { insulation: option("left", 477.2), enclosures: option("left", 486.9), obstacles: option("left", 496.6), distance: option("right", 477.2), rcd: option("right", 486.9) },
  indirect: {
    automaticDisconnection: option("left", 553.3),
    classII: option("left", 563.0),
    nonConducting: option("left", 572.7),
    earthing: option("left", 582.4),
    rcd: option("left", 592.1),
    equipotential: option("right", 553.3),
    separation: option("right", 563.0),
    overcurrent: option("right", 572.7),
    faultVoltage: option("right", 582.4),
  },
  remarks: box(2, [56.2, 706.6, 426.4, 37.0], true),
} as const;

/** Hoja 3 (BT-03BC, 5.1): previsión de cargas de la instalación, 37 filas. */
export const P3 = {
  rows: Array.from({ length: 37 }, (_, index) => {
    const top = 134.5 + index * 16.5;
    return {
      receiver: box(3, [64.6, top, 221.2, 16.5]),
      powerW: box(3, [285.8, top, 80.7, 16.5]),
      units: box(3, [366.5, top, 46.7, 16.5]),
      factor: box(3, [413.2, top, 50.7, 16.5]),
      totalW: box(3, [463.9, top, 65.0, 16.5]),
    };
  }),
  totalW: box(3, [463.9, 745.0, 65.0, 18.7]),
} as const;

/** Bordes de las columnas de la hoja 5 (cálculo de líneas, apaisada). */
const P5_EDGES = [55.7, 294.5, 323.4, 374.7, 410.0, 458.1, 489.5, 522.8, 565.8, 617.2, 648.6, 685.2, 718.5, 752.4, 785.8] as const;
const P5_TOPS = [
  113.5, 125.7, 137.8, 150.0, 162.1, 174.2, 186.4, 198.5, 210.7, 222.8, 235.0, 247.1, 259.3, 271.4, 283.6, 295.7, 307.9, 320.0, 332.1, 344.3, 356.4, 368.6, 380.7,
  392.9, 405.0, 417.2, 429.3, 441.5, 453.6, 465.8, 477.9, 490.0, 502.2, 514.9,
] as const;

/** Una fila del cálculo de líneas: denominación, unidades, potencia, coeficiente, tensión, longitud, cos φ, intensidad, tipo de
 * conductor, conductividad, sección, intensidad máxima, caída en V y caída en %. */
export type LineRow = FormField[];

/** Hoja 5 (BT-03BC, 6): cálculo de líneas, 33 filas. */
export const P5 = {
  rows: P5_TOPS.slice(0, -1).map((top, index): LineRow => P5_EDGES.slice(0, -1).map((x, column) => box(5, [x, top, P5_EDGES[column + 1] - x, P5_TOPS[index + 1] - top]))),
} as const;

/** Hojas 6 y 7 (BT-03BC, 7 y 8): recuadros del esquema unifilar y del croquis. */
export const P6 = { unifilar: box(6, [53.0, 64.2, 489.8, 713.5], true) } as const;
export const P7 = { sketch: box(7, [56.0, 73.6, 483.8, 707.5], true) } as const;
