// Casillas de la memoria técnica de diseño de La Rioja (Mod. BT-21 rev.6),
// medidas sobre public/impresos/la-rioja/mtd-base.pdf: el impreso es un Word
// y, pasado a PDF, no trae campos. Puntos desde la esquina superior izquierda
// de la hoja. Cada casilla es la parte en blanco de su celda, debajo o a la
// derecha del rótulo.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];
const box = (page: number, [x, y, w, h]: Rect, size = 8, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size, multiline });
const check = (page: number, x: number, y: number, side = 6.7): FormField => ({ page, x, y, w: side, h: side, kind: "check" });
/** Botón redondo (radio) de los esquemas de recarga: se marca con una cruz en el cuadrado que lo encierra. */
const radio = (x: number): FormField => check(2, x - 3.6, 676.1 - 3.6, 7.2);

/** Una fila de la tabla «Tipo de instalación»: su casilla de la columna «USO». */
const usageCell = (top: number, bottom: number): FormField => box(1, [449, top + 1, 117, bottom - top - 2], 7.5);

/** Fila de la tabla de receptores (hoja 1): receptor, potencia en kW, n.º y referencia de otra legislación. */
export interface ReceiverRow {
  receiver: FormField;
  powerKw: FormField;
  number: FormField;
  reference: FormField;
}
const RECEIVER_TOPS = [577.1, 591.2, 605.4, 619.5, 633.7, 647.8, 662.0, 676.1, 690.3, 704.4] as const;
const receiverRow = (top: number): ReceiverRow => ({
  receiver: box(1, [33, top + 1, 331, 12.2], 8),
  powerKw: box(1, [367, top + 1, 51, 12.2], 8),
  number: box(1, [421, top + 1, 43, 12.2], 8),
  reference: box(1, [466, top + 1, 99, 12.2], 7.5),
});

export const P1 = {
  // Titular
  holderId: box(1, [55, 112.5, 77, 16.5]),
  holderName: box(1, [135, 112.5, 246, 16.5]),
  holderTown: box(1, [384, 112.5, 180, 16.5]),
  holderStreet: box(1, [55, 138, 326, 16.5]),
  holderNumber: box(1, [384, 138, 113, 16.5]),
  holderPostalCode: box(1, [500, 138, 64, 16.5]),
  // Instalador (o técnico) que redacta la memoria
  installerId: box(1, [55, 171, 77, 16.5]),
  installerName: box(1, [135, 171, 429, 16.5]),
  installerCapacity: box(1, [55, 196.5, 242, 21.5]),
  installerRegistration: box(1, [300.5, 196.5, 264, 21.5]),
  // Instalación
  siteTown: box(1, [55, 234, 442, 17]),
  sitePostalCode: box(1, [500.5, 234, 64, 17]),
  siteStreet: box(1, [55, 259.5, 326, 17]),
  siteNumber: box(1, [384, 259.5, 180, 17]),
  // Tipo de instalación: columna «USO» de cada fila, y cuadraditos de las filas dobles
  use: {
    industry: usageCell(304.8, 319.7),
    humid: usageCell(319.7, 338.3),
    wet: usageCell(338.3, 353.3),
    generators: usageCell(353.3, 371.8),
    temporary: usageCell(371.8, 390.4),
    building: usageCell(390.4, 408.9),
    detached: usageCell(408.9, 423.9),
    garageNatural: usageCell(423.9, 438.9),
    outdoorLighting: usageCell(438.9, 453.9),
    pool: usageCell(453.9, 468.9),
    fountain: usageCell(468.9, 483.9),
    evCharging: usageCell(483.9, 498.9),
    evOutdoor: usageCell(498.9, 513.9),
    other: usageCell(513.9, 529.0),
  },
  humidCheck: check(1, 30.7, 321.0),
  pumpsCheck: check(1, 30.7, 330.2),
  generatorsCheck: check(1, 30.7, 354.6),
  heatingCheck: check(1, 30.7, 363.7),
  worksCheck: check(1, 30.7, 373.1),
  openAirCheck: check(1, 30.7, 382.3),
  // Receptores (10 filas)
  receivers: RECEIVER_TOPS.map(receiverRow),
} as const;

export const P2 = {
  // Memoria descriptiva: cada dato a la derecha de su rótulo
  // Las de varias líneas se escriben desde arriba (valign «top»), en el renglón del rótulo
  object: box(2, [64, 95.1, 499, 24], 8.5, true),
  itcs: box(2, [117, 120.5, 446, 13], 8.5),
  materials: box(2, [259, 134, 304, 12], 8.5),
  overloads: box(2, [172, 191, 391, 12.5], 8.5),
  directContacts: box(2, [132, 204, 431, 13], 8.5),
  indirectContacts: box(2, [141, 218.5, 422, 13], 8.5),
  maxAdmissible: box(2, [227, 240, 150, 12.5], 8.5),
  installed: box(2, [244, 254, 150, 12], 8.5),
  dwellings: box(2, [323, 285, 240, 12.5], 8.5),
  // Garajes
  garageNatural: check(2, 30.7, 328.0),
  garageForced: check(2, 30.7, 337.2),
  others: box(2, [58, 458, 505, 26], 8, true),
  // Cálculos justificativos
  lga: box(2, [174, 506.5, 389, 12], 8),
  di: box(2, [152, 522, 411, 12], 8),
  secondary: box(2, [128, 536, 435, 12], 8),
  protection: box(2, [237, 550.5, 326, 12], 8),
  earth: box(2, [125, 564.5, 438, 12], 8),
  attachTables: check(2, 102.7, 585.0),
  attachFormulas: check(2, 102.7, 595.3),
  attachResults: check(2, 102.7, 604.7),
  // Recarga del vehículo eléctrico: esquemas 1 a 4 (apdo. 3 de la ITC-BT-52) y sus variantes
  evScheme: {
    "1": check(2, 66.1, 654.5, 7.3),
    "2": check(2, 174.0, 654.5, 7.3),
    "3": check(2, 282.0, 654.5, 7.3),
    "4": check(2, 389.9, 654.5, 7.3),
  },
  evVariant: {
    "1a": radio(69.7),
    "1b": radio(92.9),
    "1c": radio(115.5),
    "3a": radio(285.7),
    "3b": radio(313.9),
    "4a": radio(393.7),
    "4b": radio(416.5),
  },
  // En ... a ... de ... de ...
  place: box(2, [258, 729.5, 81, 12], 8.5),
  day: box(2, [346, 729.5, 39, 12], 8.5),
  month: box(2, [396.5, 729.5, 41.5, 12], 8.5),
  year: box(2, [449.5, 729.5, 40, 12], 8.5),
  signedBy: box(2, [245, 778, 250, 12], 8),
} as const;

/** Hoja 3: recuadro del croquis del trazado (debajo de su nota). */
export const P3 = {
  layout: box(3, [33, 108, 524, 40], 9, true),
} as const;

/** El recuadro de la hoja 3 entero, para cuando lleva el dibujo: su nota va dentro, con él. */
export const SKETCH_BOX = box(3, [31, 106, 528, 682], 9, true);

/** Hoja 4: recuadro del esquema unifilar (debajo de su nota). */
export const P4 = {
  unifilar: { x: 31.1, y: 140, w: 534.7, h: 624.3 },
} as const;
