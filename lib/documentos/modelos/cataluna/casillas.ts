// Casillas de los impresos catalanes ELEC-3 y ELEC-2, medidas a mano sobre
// los PDF de public/impresos/cataluna (no son formularios: no traen casillas).
// Puntos desde la esquina superior izquierda de cada hoja.
//
// ELEC-3, hoja 1: las líneas de la tabla salen del PDF (pdfplumber).
// ELEC-3, hoja 2: recuadros del PDF y huecos donde el Word tiene sus campos.
// ELEC-2 (hoja 3 del documento): es un escaneo; las líneas se midieron en la imagen a 144 ppp.

import type { FormField } from "../../pagina";

const box = (page: number, x: number, y: number, w: number, h: number, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });
const check = (page: number, x: number, y: number, w: number, h: number): FormField => ({ page, x, y, w, h, kind: "check" });

/** ELEC-3, hoja 1: tabla de tramos (derivación individual y 12 derivaciones). */
export const ELEC3_TABLE = {
  /** Bordes de las 18 columnas de datos, de izquierda a derecha. */
  columns: [106.9, 142.4, 178.7, 207.1, 235.4, 277.9, 306.3, 348.8, 391.3, 433.9, 476.4, 518.9, 561.4, 610.1, 659.7, 702.3, 737.7, 773.1, 808.6],
  /** Fila «Derivació individual (A — B)». */
  diRow: { top: 164.8, bottom: 183.8 },
  /** Filas «C — D» a «Y — Z», de arriba abajo. */
  rows: [183.8, 212.5, 241.0, 263.1, 284.0, 304.5, 325.3, 353.8, 382.3, 407.9, 436.0, 456.7, 477.2],
  /** Hueco a la derecha de «C — D»... para el nombre del circuito en el expediente. */
  labelCode: { x: 90.5, w: 15.5 },
} as const;

/** Columnas de la tabla, en orden. */
export const ELEC3_COLUMN = {
  simultaneity: 0,
  powerKw: 1,
  cosPhi: 2,
  currentA: 3,
  sectionMm2: 4,
  lengthM: 5,
  momentKwM: 6,
  dropPartial: 7,
  dropTotal: 8,
  cable: 9,
  ratedVoltage: 10,
  withoutConduit: 11,
  conduitEmbedded: 12,
  conduitSurface: 13,
  buried: 14,
  insulationKohm: 15,
  neutralMm2: 16,
  protectiveMm2: 17,
} as const;

/** ELEC-3, hoja 1: recuadro de observaciones (debajo del rótulo «OBSERVACIONS... IP —»). */
export const ELEC3_OBSERVATIONS = box(1, 40, 502, 765, 52, true);

/** ELEC-3, hoja 2: datos de la instalación. */
export const ELEC3_P2 = {
  holder: box(2, 45, 98, 305, 19),
  use: box(2, 414, 77, 265, 52, true),
  street: box(2, 45, 140, 220, 16),
  number: box(2, 267.5, 140, 27, 16),
  floor: box(2, 296, 140, 27, 16),
  door: box(2, 324.5, 140, 26, 16),
  town: box(2, 97, 166, 168, 28),
  postalCode: box(2, 268, 180, 83, 20),
  workNew: check(2, 377.5, 158.5, 20, 20),
  workExtension: check(2, 448.5, 158.5, 20, 20),
  workReform: check(2, 512.3, 158.5, 20, 20),
  distributor: box(2, 119, 203, 230, 43, true),
  building: box(2, 119, 249, 146, 44, true),
  surface: box(2, 269, 266, 35, 17),
  diSection: box(2, 535, 195, 106, 17),
  earthOhm: box(2, 535, 245, 106, 18),
  maxPowerKw: box(2, 449, 274, 68, 19),
  installedKw: box(2, 449, 297, 68, 36),
  voltage: box(2, 647.5, 274, 23, 19),
  mainBreakerA: box(2, 647.5, 297, 23, 36),
  stamp: box(2, 685, 133, 129, 60, true),
  date: box(2, 685, 359, 129, 14),
} as const;

/** ELEC-3, hoja 2: tabla de interruptores diferenciales (3 filas). */
export const ELEC3_RCD = {
  rows: [201.3, 224.5, 247.7, 271.1],
  circuits: { x: 377.5, w: 30.5 },
  count: { x: 409.5, w: 37.5 },
  /** Hasta la «A» impresa. */
  ratedA: { x: 448.5, w: 19.5 },
  /** Hasta los «mA» impresos. */
  sensitivityMa: { x: 480.5, w: 38 },
} as const;

/** ELEC-2: esquema unifilar (una hoja vertical). */
export const ELEC2 = {
  /** Eje de las 12 derivaciones discontinuas, de «C — D» a «Y — Z». */
  circuitX: [80.25, 120.25, 160, 200.25, 240, 280, 319.75, 359.75, 399.5, 439.5, 479.25, 519.25],
  /** Franjas de la izquierda («POTÈNCIA KW», «RECEPTORS»...), de arriba abajo. */
  band: {
    power: { top: 22, bottom: 74 },
    receivers: { top: 78, bottom: 197 },
    sections: { top: 212, bottom: 298 },
    breakers: { top: 307, bottom: 363.5 },
    rcds: { top: 364, bottom: 433.5 },
  },
  /** Principio de las derivaciones (arriba de las letras D, F...) y barra de los PIA. */
  circuitTop: 202,
  breakerBus: 363.5,
  /** Línea general, que baja por el centro hasta el contador. */
  mainX: 299.75,
  /** Caja del interruptor general, caja del ICP y caja de los contadores (arriba y abajo). */
  mainBreakerBox: { top: 466.5, bottom: 500, right: 320 },
  icpBox: { top: 534, bottom: 549 },
  meterTop: 572,
  distributor: box(3, 26, 648, 129, 16),
  serviceSection: box(3, 160, 648, 127, 16),
  voltage: box(3, 322, 638, 98, 26),
  site: box(3, 160, 668, 262, 26, true),
  installer: box(3, 160, 697, 262, 27, true),
  holder: box(3, 160, 727, 262, 26, true),
  stamp: box(3, 427, 668, 152, 60, true),
  date: box(3, 427, 789, 152, 14),
} as const;
