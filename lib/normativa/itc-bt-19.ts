// ITC-BT-19 · Instalaciones interiores o receptoras. Prescripciones generales.
//
// Valores leídos el 14/12/2026 en el texto consolidado del REBT publicado en
// el BOE (https://boe.es/buscar/act.php?id=BOE-A-2002-18099). La tabla 1 está
// publicada como imagen dentro del propio BOE, así que no depende de ninguna
// norma UNE de pago: se ha copiado celda a celda y repasado con la imagen
// ampliada.

/** Formas de instalar los conductores que distingue la tabla 1 (sus filas). */
export type Bt19Method = "A" | "A2" | "B" | "B2" | "C" | "E" | "F" | "G";

/** Aislamiento: termoplástico (PVC, 70 °C) o termoestable (XLPE o EPR, 90 °C). */
export type Bt19Insulation = "PVC" | "XLPE";

/** Conductores cargados: 2 en un circuito monofásico y 3 en uno trifásico. */
export type Bt19LoadedConductors = 2 | 3;

/** Descripción de cada fila de la tabla 1, con sus mismas palabras. */
export const BT19_METHODS: Record<Bt19Method, { name: string; short: string }> = {
  A: { name: "Conductores aislados en tubos empotrados en paredes aislantes", short: "Tubo en pared aislante" },
  A2: { name: "Cables multiconductores en tubos empotrados en paredes aislantes", short: "Manguera en tubo, pared aislante" },
  B: {
    name: "Conductores aislados en tubos en montaje superficial o empotrados en obra",
    short: "Tubo empotrado en obra o en superficie",
  },
  B2: {
    name: "Cables multiconductores en tubos en montaje superficial o empotrados en obra",
    short: "Manguera en tubo, empotrado o en superficie",
  },
  C: { name: "Cables multiconductores directamente sobre la pared", short: "Manguera sobre la pared" },
  E: { name: "Cables multiconductores al aire libre, a no menos de 0,3 D de la pared", short: "Manguera al aire o en bandeja perforada" },
  F: { name: "Cables unipolares en contacto mutuo, a no menos de D de la pared", short: "Unipolares en contacto, al aire" },
  G: { name: "Cables unipolares separados como mínimo D", short: "Unipolares separados, al aire" },
};

/**
 * Notas de la tabla 1:
 *  1) a partir de 25 mm² de sección;
 *  2) incluye canales para instalaciones (canaletas) y conductos de sección no circular;
 *  3) o en bandeja no perforada;
 *  4) o en bandeja perforada;
 *  5) D es el diámetro del cable.
 * Las canaletas se calculan, por tanto, con las filas B y B2.
 */
export const BT19_TABLE_NOTES = {
  minSectionForSingleCoreInAirMm2: 25,
} as const;

/**
 * Columna de la tabla 1 (de la 1 a la 11) que corresponde a cada forma de
 * instalación, aislamiento y número de conductores cargados. `null` = la
 * tabla no recoge esa combinación.
 * ITC-BT-19, apdo. 2.2.3, tabla 1 (comprobada).
 */
export const BT19_COLUMN: Record<Bt19Method, Record<Bt19Insulation, Record<Bt19LoadedConductors, number | null>>> = {
  A: { PVC: { 3: 2, 2: 3 }, XLPE: { 3: 5, 2: 6 } },
  A2: { PVC: { 3: 1, 2: 2 }, XLPE: { 3: 4, 2: 5 } },
  B: { PVC: { 3: 4, 2: 5 }, XLPE: { 3: 8, 2: 9 } },
  B2: { PVC: { 3: 3, 2: 4 }, XLPE: { 3: 6, 2: 8 } },
  C: { PVC: { 3: 5, 2: 6 }, XLPE: { 3: 8, 2: 9 } },
  E: { PVC: { 3: 6, 2: 8 }, XLPE: { 3: 9, 2: 10 } },
  // Cables unipolares al aire: la tabla solo da el caso de tres conductores
  F: { PVC: { 3: 7, 2: null }, XLPE: { 3: 10, 2: null } },
  G: { PVC: { 3: 9, 2: null }, XLPE: { 3: 11, 2: null } },
};

/**
 * Intensidades admisibles en amperios, al aire a 40 °C, para conductores de
 * COBRE. Cada fila es una sección (mm²) y cada posición una columna de la
 * tabla, de la 1 a la 11. `null` = casilla vacía en la tabla.
 * ITC-BT-19, apdo. 2.2.3, tabla 1 (comprobada). La tabla no da valores para
 * el aluminio: en ese caso la intensidad admisible la escribe el usuario.
 */
export const BT19_AMPACITY_COPPER_A: ReadonlyArray<{ sectionMm2: number; columns: ReadonlyArray<number | null> }> = [
  { sectionMm2: 1.5, columns: [11, 11.5, 13, 13.5, 15, 16, null, 18, 21, 24, null] },
  { sectionMm2: 2.5, columns: [15, 16, 17.5, 18.5, 21, 22, null, 25, 29, 33, null] },
  { sectionMm2: 4, columns: [20, 21, 23, 24, 27, 30, null, 34, 38, 45, null] },
  { sectionMm2: 6, columns: [25, 27, 30, 32, 36, 37, null, 44, 49, 57, null] },
  { sectionMm2: 10, columns: [34, 37, 40, 44, 50, 52, null, 60, 68, 76, null] },
  { sectionMm2: 16, columns: [45, 49, 54, 59, 66, 70, null, 80, 91, 105, null] },
  { sectionMm2: 25, columns: [59, 64, 70, 77, 84, 88, 96, 106, 116, 123, 166] },
  { sectionMm2: 35, columns: [null, 77, 86, 96, 104, 110, 119, 131, 144, 154, 206] },
  { sectionMm2: 50, columns: [null, 94, 103, 117, 125, 133, 145, 159, 175, 188, 250] },
  { sectionMm2: 70, columns: [null, null, null, 149, 160, 171, 188, 202, 224, 244, 321] },
  { sectionMm2: 95, columns: [null, null, null, 180, 194, 207, 230, 245, 271, 296, 391] },
  { sectionMm2: 120, columns: [null, null, null, 208, 225, 240, 267, 284, 314, 348, 455] },
  { sectionMm2: 150, columns: [null, null, null, 236, 260, 278, 310, 338, 363, 404, 525] },
  { sectionMm2: 185, columns: [null, null, null, 268, 297, 317, 354, 386, 415, 464, 601] },
  { sectionMm2: 240, columns: [null, null, null, 315, 350, 374, 419, 455, 490, 552, 711] },
  { sectionMm2: 300, columns: [null, null, null, 360, 404, 423, 484, 524, 565, 640, 821] },
];

/** Temperatura del aire para la que vale la tabla 1, en °C. */
export const BT19_AMBIENT_TEMPERATURE_C = 40;

/**
 * Intensidad admisible de la tabla 1 para un conductor de cobre, o `null` si
 * la tabla no tiene esa combinación (sección no normalizada, casilla vacía o
 * cables unipolares al aire por debajo de 25 mm²).
 */
export function bt19Ampacity(
  method: Bt19Method,
  insulation: Bt19Insulation,
  loadedConductors: Bt19LoadedConductors,
  sectionMm2: number,
): number | null {
  const column = BT19_COLUMN[method][insulation][loadedConductors];
  if (column === null) return null;
  if ((method === "F" || method === "G") && sectionMm2 < BT19_TABLE_NOTES.minSectionForSingleCoreInAirMm2) return null;
  const row = BT19_AMPACITY_COPPER_A.find((candidate) => candidate.sectionMm2 === sectionMm2);
  return row?.columns[column - 1] ?? null;
}

/**
 * Resistencia de aislamiento mínima según la tensión nominal de la
 * instalación. ITC-BT-19, apdo. 2.9, tabla 3 (comprobada).
 */
export const BT19_INSULATION_RESISTANCE = [
  { name: "Muy baja tensión de seguridad (MBTS) o de protección (MBTP)", testVoltageV: 250, minMegaohm: 0.25 },
  { name: "Inferior o igual a 500 V, excepto el caso anterior", testVoltageV: 500, minMegaohm: 0.5 },
  { name: "Superior a 500 V", testVoltageV: 1000, minMegaohm: 1 },
] as const;

/** La que corresponde a una instalación normal de 230/400 V. */
export const BT19_INSULATION_MIN_MEGAOHM_LV = BT19_INSULATION_RESISTANCE[1].minMegaohm;
