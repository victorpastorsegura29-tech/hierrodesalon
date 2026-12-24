// Casillas del impreso de Murcia (Memoria técnica de diseño IEBT, junio de
// 2021), medidas sobre public/impresos/murcia/mtd-base.pdf: el impreso es un
// Word y, pasado a PDF, no trae casillas. Puntos desde la esquina superior
// izquierda de cada hoja, [x, y, ancho, alto]; la hoja 8 es apaisada.
//
// Los renglones de puntos salen de las palabras de puntos del PDF y las
// celdas, de sus rayas (pdfplumber). Las columnas del esquema unifilar (hoja
// 7), cuyas líneas de trazos no son rayas del PDF, se midieron sobre la
// imagen de la hoja.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, size = 8, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size, multiline });

/** Renglón de puntos: la casilla es la palabra de puntos, un poco más alta para que la letra apoye en ellos. */
const dots = (page: number, x: number, y: number, w: number, h: number, size = 8): FormField => box(page, [x, y - 1, w, h + 1], size);

/** Cuadradito de marcar. */
const check = (page: number, x: number, y: number, side: number): FormField => ({ page, x, y, w: side, h: side, kind: "check" });

/** Celda de una tabla entre dos rayas verticales. */
const cell = (page: number, x0: number, x1: number, y: number, h: number, size = 7): FormField => box(page, [x0 + 0.8, y + 0.5, x1 - x0 - 1.6, h - 1], size);

/** Hoja 1: titular, redactor, características, datos técnicos, enlace y previsión de cargas en viviendas. */
export const P1 = {
  // Datos identificativos del titular (letra grande del impreso)
  holderName: dots(1, 66.1, 137.9, 272.6, 10, 9),
  holderId: dots(1, 370.2, 137.9, 137.1, 10, 9),
  holderStreet: dots(1, 72.7, 149.4, 201.9, 10, 9),
  holderNumber: dots(1, 293.8, 149.4, 42.5, 10, 9),
  holderLocality: dots(1, 384.0, 149.4, 124.9, 10, 9),
  holderMunicipality: dots(1, 75.0, 160.9, 147.5, 10, 9),
  holderProvince: dots(1, 268.4, 160.9, 142.7, 10, 9),
  holderPostalCode: dots(1, 436.2, 160.9, 72.5, 10, 9),
  holderPhone: dots(1, 69.4, 172.5, 102.7, 10, 9),
  holderEmail: dots(1, 254.5, 172.5, 254.8, 10, 9),

  // Redactor: instalador habilitado (empresa y persona) o técnico titulado
  byInstaller: check(1, 29.2, 205.3, 5.8),
  company: dots(1, 147.3, 216.6, 230.0, 8, 7),
  companyId: dots(1, 420.2, 216.6, 96.2, 8, 7),
  companyCategory: dots(1, 63.5, 230.2, 46.1, 8, 7),
  companyRegistration: dots(1, 242.8, 230.2, 68.2, 8, 7),
  companyStreet: dots(1, 88.8, 242.5, 304.0, 8, 7),
  companyNumber: dots(1, 473.5, 242.5, 47.9, 8, 7),
  companyLocality: dots(1, 64.3, 253.1, 83.9, 8, 7),
  companyMunicipality: dots(1, 218.7, 253.1, 88.1, 8, 7),
  companyPhone: dots(1, 475.2, 253.1, 70.0, 8, 7),
  installerName: dots(1, 131.9, 263.7, 230.2, 8, 7),
  installerId: dots(1, 420.2, 263.7, 98.1, 8, 7),
  installerCategory: dots(1, 63.5, 274.1, 48.0, 8, 7),
  byTechnician: check(1, 29.2, 285.8, 5.8),
  college: dots(1, 347.3, 297.1, 92.0, 8, 7),
  collegiateNumber: dots(1, 505.7, 297.1, 30.0, 8, 7),
  technicianName: dots(1, 58.4, 299.1, 224.2, 8, 7),

  // Características: grupo de clasificación, clase de obra y emplazamiento
  groupDwellings: check(1, 35.6, 359.3, 6.2),
  groupIndustrial: check(1, 35.6, 371.6, 6.2),
  workNew: check(1, 29.2, 381.9, 8.0),
  workExtension: check(1, 107.7, 381.9, 8.0),
  workModification: check(1, 174.9, 381.9, 8.0),
  siteStreet: dots(1, 96.0, 394.2, 382.2, 10, 9),
  siteNumber: dots(1, 497.3, 394.2, 62.3, 10, 9),
  siteLocality: dots(1, 73.3, 405.8, 195.2, 10, 9),
  siteMunicipality: dots(1, 317.8, 405.8, 155.0, 10, 9),
  sitePostalCode: dots(1, 497.8, 405.8, 62.5, 10, 9),
  activity: dots(1, 128.3, 417.2, 432.6, 10, 9),

  // Datos técnicos
  voltage230: check(1, 92.2, 455.9, 8.0),
  voltage400: check(1, 164.2, 455.9, 8.0),
  /** Potencia total instalada o prevista: la celda hasta el «kW» impreso. */
  powerKw: box(1, [359.5, 453.3, 44, 13], 8),
  bt04Group: dots(1, 310.9, 474.6, 28.0, 8, 7),
  bt04Type: dots(1, 213.0, 490.2, 194.0, 8, 7),
  // Locales de pública concurrencia (ITC-BT-28)
  publicSurface: dots(1, 503.2, 470.9, 36.0, 8, 7),
  publicOccupancy: dots(1, 518.4, 490.2, 29.9, 8, 7),

  // Caja general de protección (dato de la distribuidora): primera fila
  cgpNumber: cell(1, 25.3, 78.3, 529.8, 9.9),
  cgpScheme: cell(1, 78.3, 159.3, 529.8, 9.9),
  cgpRatedA: cell(1, 159.3, 195.3, 529.8, 9.9),
  // Línea general de alimentación: primera fila
  lgaCable: cell(1, 196.0, 258.3, 529.8, 9.9),
  lgaSection: cell(1, 258.3, 321.3, 529.8, 9.9),
  lgaLength: cell(1, 321.3, 375.3, 529.8, 9.9),
  lgaType: cell(1, 375.3, 420.3, 529.8, 9.9),
  // Puesta a tierra: resistencia (hasta el Ω), línea de enlace y línea principal (hasta el «mm²»)
  earthOhm: box(1, [512, 520.2, 50, 9.1], 7),
  bondSection: box(1, [512, 530.3, 23, 9.0], 7),
  mainEarthSection: box(1, [512, 540.2, 23, 9.0], 7),
  // Contadores
  metersCentralised: box(1, [277.8, 550.5, 24.7, 19.5], 8),
  meterIndividual: check(1, 401.6, 554.7, 11),

  // Relación de cargas por vivienda (C.G.P. n.º 1, primera fila) y previsión
  dwellingId: cell(1, 33.8, 78.4, 631.3, 10),
  dwellingGrade: cell(1, 78.4, 105.4, 631.3, 10),
  dwellingSurface: cell(1, 105.4, 132.4, 631.3, 10),
  dwellingKw: cell(1, 132.4, 159.4, 631.3, 10),
  dwellingsSumKw: box(1, [477, 688, 66, 9], 8),
  forecastCgp: cell(1, 87.3, 159.3, 733.8, 9.5),
  forecastDwellings: cell(1, 159.3, 276.3, 733.8, 9.5),
  forecastMeanKw: cell(1, 276.3, 393.3, 733.8, 9.5),
  forecastFactor: cell(1, 393.3, 456.5, 733.8, 9.5),
  forecastKw: box(1, [462.5, 734.4, 76, 9], 7),
  /** (A) Potencia total prevista en viviendas. */
  dwellingsKw: box(1, [459, 764, 84, 9], 8),
} as const;

/** Fila de la tabla de servicios generales o de receptores: celda de la potencia y, si la tiene, renglón del nombre. */
interface LoadRow {
  power: FormField;
  label?: FormField;
}

const servicePower = (column: number, y: number): FormField => {
  const [x0, x1] = ([[150.9, 204.4], [331.0, 384.4], [500.4, 564.5]] as const)[column];
  return cell(2, x0, x1, y, 10, 7.5);
};
const receiverPower = (column: number, y: number): FormField => {
  const [x0, x1] = ([[150.9, 204.4], [330.9, 384.4], [501.9, 564.5]] as const)[column];
  return cell(2, x0, x1, y, 10, 7.5);
};

/** Hoja 2: previsión de cargas de servicios generales, locales e industrias, generadores y breve descripción. */
export const P2 = {
  services: {
    stairLighting: { power: servicePower(0, 62.5) },
    outdoorLighting: { power: servicePower(0, 72.6) },
    pumps: { power: servicePower(0, 82.6) },
    lifts: { power: servicePower(1, 62.5) },
    garages: { power: servicePower(1, 72.6) },
    doors: { power: servicePower(1, 82.6) },
    others: { power: servicePower(2, 72.6), label: box(2, [396.5, 72.8, 101, 9.5], 7) },
  } satisfies Record<string, LoadRow>,
  /** (B) Potencia total prevista en servicios generales. */
  servicesKw: box(2, [459, 99, 84, 9], 8),
  // Oficinas y locales comerciales: primera fila (superficie, potencia específica y total)
  premisesM2: box(2, [88.5, 129, 23, 9], 7),
  premisesWm2: box(2, [178.5, 129, 15, 9], 7),
  premisesKw: box(2, [250.5, 129, 21, 9], 7),
  /** (C) Potencia total prevista en oficinas y locales. */
  premisesTotalKw: box(2, [459, 165, 84, 9], 8),
  /** (A+B+C) Potencia total prevista para el edificio. */
  buildingKw: box(2, [459, 182, 84, 13], 9),
  receivers: {
    lighting: { power: receiverPower(0, 243.0) },
    outdoorLighting: { power: receiverPower(0, 253.1) },
    hvac: { power: receiverPower(0, 263.1) },
    refrigeration: { power: receiverPower(0, 273.0) },
    lifts: { power: receiverPower(1, 243.0) },
    pressure: { power: receiverPower(1, 253.1) },
    garages: { power: receiverPower(1, 263.1) },
    doors: { power: receiverPower(1, 273.0) },
    signs: { power: receiverPower(2, 243.0) },
    pumps: { power: receiverPower(2, 253.1) },
    others: { power: receiverPower(2, 263.1), label: box(2, [426.4, 263.6, 74, 9], 7) },
  } satisfies Record<string, LoadRow>,
  installedKw: box(2, [225, 289.4, 49, 13], 9),
  finalInstallations: box(2, [521.5, 289.4, 21.5, 13], 9),
  generatorText: dots(2, 203.3, 330.7, 230.1, 8, 7),
  generatorKw: box(2, [503, 327.8, 34.5, 11.4], 8),
  /** Renglones de la breve descripción: la y de cada raya de puntos (43), de x 37,6 a 548,7. */
  descriptionLines: [
    378.3, 388.4, 398.4, 408.6, 418.7, 428.8, 438.9, 449.0, 459.1, 469.3, 479.3, 489.4, 499.5, 509.6, 519.7, 529.9, 540.0, 550.0, 560.1, 570.2, 580.3, 590.5,
    600.6, 610.7, 620.7, 630.8, 640.9, 651.1, 661.2, 671.3, 681.3, 691.4, 701.5, 711.7, 721.8, 731.9, 741.9, 752.0, 762.1, 772.3, 782.4, 792.5, 802.6,
  ],
  descriptionLeft: 39,
  descriptionRight: 547,
} as const;

/** Hoja 3 (alumbrado exterior): relación de luminarias, 4 filas de tipo y potencia. */
export const P3 = {
  luminaires: [136.7, 148.7, 160.7, 172.7].map((y) => ({ type: cell(3, 37.4, 258.4, y, 12, 8), powerW: cell(3, 258.9, 348.4, y, 12, 8) })),
} as const;

/** Hoja 4: lugar y fecha, quién firma. */
export const P4 = {
  place: dots(4, 160.1, 383.5, 93.9, 8, 7.5),
  day: dots(4, 261.9, 383.5, 34.0, 8, 7.5),
  month: dots(4, 311.9, 383.5, 94.3, 8, 7.5),
  year: dots(4, 418.1, 383.5, 32.0, 8, 7.5),
  byTechnician: check(4, 104.3, 397.3, 7.2),
  byInstaller: check(4, 110.8, 408.3, 7.2),
  signedBy: dots(4, 98.8, 447.5, 145.9, 8, 7.5),
} as const;

/** Hoja 6 (anexo II): plano en planta con los receptores, entre su título y su nota. */
export const P6 = { plan: box(6, [30, 126, 530, 590], 9, true) } as const;

/** x de las 12 columnas del esquema unifilar: casillas de potencia y receptor (18,1 de ancho). */
const UNIFILAR_BOX_X = [126.0, 154.2, 185.1, 219.4, 249.6, 280.9, 313.8, 348.4, 384.1, 420.0, 454.3, 483.4] as const;
/** x de la línea de trazos de cada circuito (la de puntos va 3,5 a su derecha). */
const UNIFILAR_LINE_X = [134.6, 163.1, 194.1, 228.2, 258.6, 290.2, 322.9, 357.2, 393.2, 429.0, 463.3, 492.6] as const;

/** Hoja 7 (anexo III): esquema unifilar de 12 circuitos, de C-D a Y-Z. */
export const P7 = {
  number: dots(7, 166.0, 120.5, 42.0, 12, 9),
  correspondsTo: dots(7, 346.3, 120.5, 158, 12, 8),
  columns: UNIFILAR_BOX_X.map((x, index) => ({
    powerKw: box(7, [x + 0.6, 160.4, 16.9, 29], 6.5),
    /** Casilla alta del receptor: el texto va en vertical. */
    receiver: { x: x + 0.6, top: 214.4, bottom: 277.0, width: 16.9 },
    /** Hueco a la derecha de la línea, entre las letras de arriba y las de abajo: la sección va en vertical. */
    section: { x: UNIFILAR_LINE_X[index] + 6, top: 297, bottom: 382 },
    /** Hueco de la línea en la franja del PIA: el calibre va centrado en la línea. */
    breaker: { x: UNIFILAR_LINE_X[index] + 1.8, y: 438 },
  })),
  /** Tres casillas de diferenciales (izquierda, centro, derecha) y la del interruptor general. */
  rcds: [box(7, [152.2, 489.6, 77.2, 20], 7, true), box(7, [281.8, 489.6, 77.2, 20], 7, true), box(7, [404.2, 489.6, 77.2, 20], 7, true)],
  mainBreaker: box(7, [263.7, 518.4, 111.6, 20], 8),
  /** Línea de enlace con tierra: renglones verticales de la sección y del material. */
  bondSection: { x: 535, top: 459, bottom: 538 },
  bondMaterial: { x: 548.2, top: 466, bottom: 576 },
} as const;

const P8_COLUMNS = {
  factor: [111.3, 146.5],
  powerKw: [147.3, 182.5],
  lengthM: [183.3, 227.5],
  currentA: [228.3, 263.6],
  sectionMm2: [264.3, 308.6],
  dropPartial: [309.3, 353.6],
  dropTotal: [354.3, 380.6],
  cable: [381.3, 416.6],
  insulation: [417.3, 461.6],
  noConduit: [462.3, 506.6],
  flushConduit: [507.3, 551.6],
  surfaceConduit: [552.3, 596.6],
  buriedDepth: [597.3, 650.6],
  neutralMm2: [651.3, 695.6],
  protectiveMm2: [696.3, 795.8],
} as const;

export type CalcRow = Record<keyof typeof P8_COLUMNS, FormField>;

const calcRow = (y: number, h: number): CalcRow =>
  Object.fromEntries(Object.entries(P8_COLUMNS).map(([key, [x0, x1]]) => [key, cell(8, x0, x1, y, h, 7)])) as CalcRow;

/** Hoja 8 (anexo IV, apaisada): cálculos por tramos, la LGA, la derivación individual y 12 circuitos. */
export const P8 = {
  unifilarNumber: dots(8, 629.1, 66.0, 34.0, 11, 9),
  lga: calcRow(239.8, 21.5),
  di: calcRow(261.3, 21.4),
  circuits: [282.7, 296.1, 309.5, 322.9, 336.3, 349.8, 363.1, 376.5, 390.0, 403.3, 416.7, 430.2].map((y) => calcRow(y, 13.3)),
} as const;
