// Casillas de la memoria técnica de Melilla (ID 0321-08), medidas sobre el
// dibujo del impreso, y los valores de sus listas desplegables.

import type { FormField } from "../../pagina";
import type { Dossier, Line, WorkKind } from "../../tipos";
import { KIND_NAMES } from "../hojas";
import { checkCell, textCell, type Rect } from "../impreso";

const cells = (page: number) => (rect: Rect) => textCell(page, rect);

/** Celdas seguidas de una fila: de borde a borde de columna. */
function rowCells(page: number, edges: readonly number[], y: number, h: number): FormField[] {
  return edges.slice(0, -1).map((x, index) => textCell(page, [x + 0.5, y, edges[index + 1] - x - 1, h]));
}

const one = cells(1);
/** Hoja 1: titular, emplazamiento, características y quien firma. */
export const P1 = {
  holderName: one([36, 158, 434, 11]),
  holderId: one([473, 158, 86, 11]),
  holder: { type: one([36, 179.5, 53, 10.5]), street: one([91, 179.5, 317, 10.5]), number: one([410, 179.5, 27, 10.5]), floor: one([439, 179.5, 27, 10.5]), door: one([496, 179.5, 27, 10.5]) },
  holderTown: one([36, 199.5, 125, 10.5]),
  holderPhone: one([163, 199.5, 175, 10.5]),
  holderEmail: one([340, 199.5, 219, 10.5]),
  site: { type: one([36, 236, 51, 11]), street: one([89, 236, 319, 11]), number: one([410, 236, 27, 11]), floor: one([439, 236, 27, 11]), door: one([496, 236, 27, 11]) },
  cadastral: one([140, 250, 126, 13]),
  postalCode: one([526, 250, 33, 13]),
  installationType: one([127, 284.5, 154, 11]),
  use: { ...one([283, 295, 188, 20]), multiline: true },
  surface: one([473, 295, 86, 12]),
  reason: one([194, 318.5, 362, 11]),
  solar: one([362, 332.5, 196, 11]),
  solarKw: one([261, 346.5, 23, 11]),
  solarCups: one([454, 346.5, 104, 11]),
  connectionType: one([113, 360.5, 75, 11]),
  cgpType: one([133, 375.5, 74, 11]),
  cgpMounting: one([252, 375.5, 72, 11]),
  cgpRated: one([380, 375.5, 23, 11]),
  cgpFuse: one([500, 375.5, 23, 11]),
  lgaSection: one([89, 403, 73, 12]),
  lgaMaterial: one([164, 403, 73, 12]),
  mainSwitch: one([281, 405, 44, 11]),
  derivations: one([532, 405, 27, 11]),
  metersType: { ...one([113, 419, 146, 18]), multiline: true },
  metersPlace: { ...one([310, 419, 127, 18]), multiline: true },
  supplies230: one([494, 417.5, 12, 11]),
  supplies400: one([494, 428.5, 12, 10]),
  electrode: one([113, 446, 49, 12]),
  earthSection: one([294, 446, 25, 12]),
  protectiveSection: one([493, 446, 24, 12]),
  byInstaller: checkCell(1, [74, 487.1, 10.2, 10.1]),
  byDesigner: checkCell(1, [77.1, 587.6, 10.2, 10.1]),
  installerName: one([36, 511, 288, 10.5]),
  installerId: one([468, 511, 91, 10.5]),
  company: one([36, 532, 288, 10.5]),
  registration: one([326, 532, 140, 10.5]),
  companyId: one([468, 532, 91, 10.5]),
  companyAddress: one([36, 553, 288, 10.5]),
  companyTown: one([326, 553, 111, 10.5]),
  companyPhone: one([468, 553, 91, 10.5]),
  basic: checkCell(1, [41.8, 571.9, 6.7, 6.7]),
  specialist: checkCell(1, [181.9, 571.9, 6.7, 6.7]),
  designerName: one([36, 609, 253, 10]),
  college: one([234, 629, 104, 10]),
  collegiateNumber: one([340, 629, 77, 10]),
} as const;

const two = cells(2);
/** Filas de viviendas de la hoja 2: interruptor general y potencia que trae impresos. */
const DWELLING_ROWS = [
  { mainBreakerA: 25, kw: 5.75, grade: "basic", y: 186 },
  { mainBreakerA: 32, kw: 7.36, grade: "basic", y: 197 },
  { mainBreakerA: 40, kw: 9.2, grade: "high", y: 208.5 },
  { mainBreakerA: 50, kw: 11.5, grade: "high", y: 220 },
  { mainBreakerA: 63, kw: 14.49, grade: "high", y: 231 },
] as const;

/** Hoja 2: previsión de cargas. */
export const P2 = {
  dwellings: DWELLING_ROWS.map((row) => ({ ...row, count: two([277, row.y, 50, 11]), totalKw: two([329, row.y, 45, 11]) })),
  /** Fila trifásica: el interruptor y la potencia se escriben. */
  threePhase: { mainBreakerA: two([150, 242.5, 36, 11]), kw: two([188, 242.5, 88, 11]), count: two([277, 242.5, 50, 11]), totalKw: two([329, 242.5, 45, 11]) },
  factor: two([376, 219, 72, 12]),
  dwellingsKw: two([450, 226, 117, 12]),
  dwellingsTotal: two([450, 265.5, 117, 11.5]),
  /** Ascensores, térmicas, ventilación, grupos de presión, alumbrado, piscinas, telecomunicaciones, máxima admisible y total. */
  services: rowCells(2, [54, 106, 162, 226, 283, 339, 396, 446, 500, 568], 327.5, 11),
  servicesTotal: two([501, 352.5, 66, 11]),
  /** Identificación, ventilación, W/m², superficie, máxima admisible y total. */
  garage: rowCells(2, [54, 134, 191, 304, 410, 495, 568], 406.5, 10),
  garageTotal: two([496, 460, 71, 11.5]),
  /** Tipo, W/m², número, superficie, potencia unitaria y total. */
  premises: rowCells(2, [54, 168, 288, 357, 420, 472, 568], 530.5, 10),
  premisesTotal: two([473, 595, 94, 11.5]),
  /** Denominación, ITC (el «ITC-BT-» viene impreso), alumbrado, fuerza, otros y suma. */
  others: { name: two([55, 710.5, 189, 9.5]), itc: two([293, 710.5, 30, 9.5]), lighting: two([325, 710.5, 58, 9.5]), power: two([385, 710.5, 45, 9.5]), other: two([432, 710.5, 39, 9.5]), sum: two([473, 710.5, 94, 9.5]) },
  othersTotal: two([473, 761, 94, 13]),
} as const;

const three = cells(3);
/** Las tres secciones, a los lados de las dos barras impresas. */
const triple = (left: number, first: number, second: number, right: number, y: number) => [three([left, y, first - left - 0.2, 11]), three([first + 1.3, y, second - first - 0.3, 11]), three([second + 2.5, y, right - second - 3, 11])];

/** Hoja 3: memoria descriptiva y resumen de datos técnicos. */
export const P3 = {
  description: { x: 56, y: 133, w: 470, h: 98 },
  lga: {
    powerKw: three([72, 311, 46, 11]),
    maxKw: three([120, 311, 55, 11]),
    phase: three([177, 311, 40, 11]),
    neutral: three([220.5, 311, 40, 11]),
    material: three([262, 311, 48, 11]),
    conduit: three([312, 311, 57, 11]),
    length: three([371, 311, 60, 11]),
    drop: three([433, 311, 54, 11]),
    protection: three([489, 311, 69, 11]),
  },
  di: {
    type: three([43.5, 380, 89, 11]),
    count: three([134, 380, 47, 11]),
    powerKw: three([183, 380, 48, 11]),
    maxKw: three([233, 380, 41, 11]),
    voltage: three([276, 380, 34, 11]),
    sections: triple(320, 347, 357.5, 388, 380),
    conduit: three([390, 380, 55, 11]),
    insulation: three([447, 380, 54, 11]),
    protection: three([503, 380, 55, 11]),
  },
  assignment: { property: three([43.5, 486.5, 75, 11]), sections: triple(130, 158.8, 169.3, 204, 486.5), length: three([206, 486.5, 40, 11]), drop: three([248, 486.5, 48, 11]) },
  /** Seis filas; los demás diferenciales de la misma instalación van en las siguientes. */
  devices: [657, 668, 679.3, 690.7, 702, 713.3].map((y) => ({
    type: three([43.5, y, 111, 11]),
    count: three([156, y, 55, 11]),
    poles: three([222, y, 29.5, 11]),
    ratedA: three([255.2, y, 10.3, 11]),
    breakingKa: three([275, y, 30, 11]),
    rcdPoles: three([330, y, 47.5, 11]),
    rcdRatedA: three([381.2, y, 10.3, 11]),
    rcdMa: three([401, y, 40, 11]),
    surgeType: three([454, y, 41, 11]),
    surgeKv: three([497, y, 61, 11]),
  })),
} as const;

/** Tablas de circuitos de las hojas 4 a 7: bordes de las columnas, altura de la fila y dónde caen el guion y la «x» impresos. */
export interface CircuitTable {
  page: number;
  top: number;
  pitch: number;
  rows: number;
  type: readonly [x: number, w: number];
  /** Nombre del circuito en las filas sin nombre impreso. */
  name: readonly [x: number, w: number];
  edges: readonly number[];
  dash: number;
  times: readonly [left: number, right: number];
}

const SHIFT_5 = -7.1;
const EDGES_4 = [275.7, 304.1, 325.3, 353.6, 389.1, 410.4, 445.8, 467.1, 495.4, 523.8, 552.1] as const;

/** Hoja 4 · Viviendas. */
export const DWELLINGS: CircuitTable = { page: 4, top: 164.1, pitch: 9.955, rows: 60, type: [56.5, 84], name: [161, 114], edges: EDGES_4, dash: 290.3, times: [365.5, 369.7] };
/** Hoja 5 · Vivienda de electrificación elevada con más de 30 circuitos. */
export const LARGE_DWELLING: CircuitTable = { page: 5, top: 166.2, pitch: 9.954, rows: 61, type: [49.5, 84], name: [154, 114], edges: EDGES_4.map((x) => x + SHIFT_5), dash: 283.2, times: [358.4, 362.6] };
/** Hoja 6 · Servicios comunes, garajes, locales e industrias. */
export const PREMISES: CircuitTable = { page: 6, top: 166.2, pitch: 9.708, rows: 61, type: [36, 81], name: [134, 111], edges: [245.1, 273.4, 301.8, 330.1, 358.5, 386.9, 424.6, 452.9, 481.3, 509.6, 545], dash: 259.7, times: [338.4, 342.6] };
/** Hoja 7 · Otras instalaciones que no necesitan proyecto. */
export const OTHERS: CircuitTable = { page: 7, top: 167.2, pitch: 9.711, rows: 45, type: [43, 81], name: [141, 111], edges: [252.2, 280.5, 308.9, 337.2, 365.6, 394, 431.7, 457.7, 488.4, 516.7, 552.1], dash: 266.8, times: [345.6, 349.8] };

/** Bloques de una vivienda en las hojas 4 y 5: primera fila, filas y dónde van las viviendas idénticas y la potencia. */
export interface DwellingBlock {
  table: CircuitTable;
  first: number;
  rows: number;
  count: FormField;
  power: FormField;
}
export const BLOCKS: Record<"basic" | "high" | "highLong" | "large" | "largeThreePhase", DwellingBlock> = {
  basic: { table: DWELLINGS, first: 0, rows: 7, count: textCell(4, [118, 184, 22, 10]), power: textCell(4, [57, 203.5, 83, 10]) },
  high: { table: DWELLINGS, first: 14, rows: 16, count: textCell(4, [118, 368, 22, 10]), power: textCell(4, [57, 387.5, 83, 10]) },
  highLong: { table: DWELLINGS, first: 30, rows: 30, count: textCell(4, [118, 602, 22, 10]), power: textCell(4, [57, 621.5, 83, 10]) },
  large: { table: LARGE_DWELLING, first: 0, rows: 61, count: textCell(5, [111, 445, 22, 10]), power: textCell(5, [50, 464.5, 83, 10]) },
  largeThreePhase: { table: LARGE_DWELLING, first: 0, rows: 61, count: textCell(5, [111, 445, 22, 10]), power: textCell(5, [50, 484.5, 83, 10]) },
};

/** Hoja 7 · Documentación que se adjunta. */
export const P7 = {
  unifilar: checkCell(7, [55.1, 672.2, 9, 9]),
  sketch: checkCell(7, [55.1, 689.6, 9, 9]),
  other: checkCell(7, [55.1, 707, 9, 9]),
  otherText: textCell(7, [97, 706, 190, 12]),
} as const;

/** «Tipo de instalación» con los valores de su lista. */
export function installationType(dossier: Dossier): string {
  switch (dossier.kind) {
    case "detachedDwelling":
      return "VIVIENDA UNIFAMILIAR";
    case "dwelling":
      return "VIVIENDA EN BLOQUE";
    case "commonServices":
      return "EDIFICIO DE VIVIENDAS";
    case "premises":
    case "publicPremises":
      return "LOCAL COMERCIAL";
    case "temporaryWorks":
      return "OBRA";
    default:
      return `OTROS (${dossier.kind === "garageForced" || dossier.kind === "garageNatural" ? "Garaje" : KIND_NAMES[dossier.kind]})`;
  }
}

/** «Realizada por motivo de» con los valores de su lista. */
export function workReason(work: WorkKind): string {
  return { new: "NUEVA INSTALACIÓN", extension: "AMPLIACIÓN INSTALACIÓN EXISTENTE", modification: "MODIFICACIÓN INSTALACIÓN EXISTENTE" }[work];
}

export function materialOption(line: Pick<Line, "material">): string {
  return line.material === "copper" ? "COBRE" : "ALUMINIO";
}

/** Lo que sigue al «ES0134» que traen impreso las casillas del CUPS; vacío si el CUPS no empieza así. */
export function cupsTail(cups: string): string {
  const clean = cups.replace(/\s+/g, "").toUpperCase();
  return clean.startsWith("ES0134") ? clean.slice(6) : "";
}
