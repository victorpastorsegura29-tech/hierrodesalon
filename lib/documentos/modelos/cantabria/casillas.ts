// Casillas del impreso de Cantabria (Mod. MTD-BT, Anexo II), medidas sobre
// public/impresos/cantabria/mtd-base.pdf: el impreso es un Word y, pasado a
// PDF, no trae casillas. Puntos desde la esquina superior izquierda de cada
// hoja, [x, y, ancho, alto].
//
// Las celdas salen de las rayas del PDF (pdfplumber). Donde la celda trae su
// rótulo delante («Tensión (V):»), la casilla empieza justo después del
// rótulo. En las filas con los rótulos encima, la casilla es la celda de
// debajo.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Casilla que sigue al rótulo dentro de la misma celda: desde `from` (fin del rótulo) hasta `to` (fin de la celda). */
const after = (page: number, from: number, to: number, y: number, h: number): FormField => box(page, [from + 3, y, to - from - 5, h]);

/** Cuadradito de marcar (6,7 puntos de lado). */
const check = (page: number, x: number, y: number): FormField => ({ page, x, y, w: 6.7, h: 6.7, kind: "check" });

/** Fila de dirección («Tipo de vía, Nombre de la vía, N.º, Piso, Puerta, Otros, Código postal, Localidad»). */
function addressRow(page: number, y: number, h: number, columns: readonly number[]) {
  const [streetType, street, number, floor, door, other, postalCode, locality] = columns.slice(0, 8).map((x, index) => box(page, [x, y, columns[index + 1] - x, h]));
  return { streetType, street, number, floor, door, other, postalCode, locality };
}

const ADDRESS_COLUMNS = [42.6, 92.1, 240.7, 276.3, 311.7, 347.5, 383.3, 445.6, 552.7] as const;
const AUTHOR_COLUMNS = [42.6, 92.1, 240.7, 276.3, 311.7, 347.5, 389.7, 445.6, 552.7] as const;

/** Hoja 1: titular, emplazamiento, características técnicas y autor de la memoria. */
export const P1 = {
  // 1.- Titular
  holderId: box(1, [42.6, 219.6, 127.4, 17.0]),
  holderName: box(1, [170.0, 219.6, 382.7, 17.0]),
  holderAddress: addressRow(1, 248.0, 17.0, ADDRESS_COLUMNS),
  holderMunicipality: box(1, [42.6, 276.3, 106.4, 17.2]),
  holderProvince: box(1, [148.9, 276.3, 127.3, 17.2]),
  holderPhone: box(1, [276.3, 276.3, 71.2, 17.2]),
  holderEmail: box(1, [418.1, 276.3, 134.6, 17.2]),
  // 2.- Identificación, emplazamiento y uso
  cupsCheck: check(1, 47.8, 326.1),
  cups: after(1, 82.5, 285.3, 321.0, 16.8),
  siteAddress: addressRow(1, 349.1, 17.0, ADDRESS_COLUMNS),
  siteMunicipality: box(1, [42.6, 377.5, 233.7, 17.0]),
  siteProvince: box(1, [276.3, 377.5, 148.7, 17.0]),
  cadastralRef: box(1, [425.0, 377.5, 127.7, 17.0]),
  use: box(1, [42.6, 405.8, 382.4, 16.8]),
  surface: box(1, [425.0, 405.8, 127.7, 16.8]),
  fireRisk: check(1, 47.8, 439.3),
  wet: check(1, 149.6, 439.3),
  publicPremises: check(1, 251.4, 439.3),
  works: check(1, 353.3, 439.3),
  temporary: check(1, 455.1, 439.3),
  otherCheck: check(1, 47.8, 456.3),
  other: after(1, 125.6, 552.7, 451.2, 17.2),
  // 3.- Características técnicas
  voltage: after(1, 89.6, 212.3, 495.8, 16.8),
  mainBreakerA: after(1, 300.2, 383.3, 495.8, 16.8),
  maxAdmissibleW: after(1, 500.6, 552.7, 495.8, 16.8),
  serviceType: after(1, 461.7, 552.7, 512.6, 16.8),
  mainRcdA: after(1, 98.1, 297.3, 540.8, 17.0),
  mainRcdMa: after(1, 366.0, 552.7, 540.8, 17.0),
  diCable: after(1, 118.0, 212.3, 569.0, 17.0),
  diSection: after(1, 270.1, 383.3, 569.0, 17.0),
  copper: check(1, 443.4, 574.4),
  aluminium: check(1, 485.1, 574.4),
  meterType: after(1, 63.9, 297.3, 597.5, 17.0),
  meterPlace: after(1, 341.9, 552.7, 597.5, 17.0),
  earthType: after(1, 69.5, 141.6, 625.8, 17.5),
  earthResistance: after(1, 202.4, 255.0, 625.8, 17.5),
  bondSection: after(1, 360.7, 389.7, 625.8, 17.5),
  protectiveSection: after(1, 516.3, 552.7, 625.8, 17.5),
  // 4.- Autor de la memoria
  byInstaller: check(1, 47.2, 676.8),
  byTechnician: check(1, 308.1, 676.8),
  authorId: box(1, [42.6, 699.8, 106.4, 16.2]),
  authorName: box(1, [148.9, 699.8, 403.7, 16.2]),
  authorAddress: addressRow(1, 727.4, 17.0, AUTHOR_COLUMNS),
  authorMunicipality: box(1, [42.6, 755.7, 106.4, 17.2]),
  authorProvince: box(1, [148.9, 755.7, 127.3, 17.2]),
  authorPhone: box(1, [276.3, 755.7, 107.0, 17.2]),
  authorEmail: box(1, [383.3, 755.7, 169.4, 17.2]),
} as const;

/** Columnas del cuadro resumen de cálculos (hoja 2), de izquierda a derecha. */
const CALC_COLUMNS = [42.5, 70.9, 99.2, 184.2, 219.6, 248.0, 276.4, 318.1, 353.5, 389.0, 424.6, 459.9, 495.3, 524.4, 552.8] as const;
const CALC_ROWS = [529.8, 547.1, 564.1, 581.1, 598.1, 615.1, 632.1, 649.3] as const;

/** Fila del cuadro resumen: circuito, longitud, receptores, potencia, Ic, tensión, conductor, Imáx, caída en V y %, sección, PIA y diferencial. */
export interface CalcRow {
  code: FormField;
  lengthM: FormField;
  receivers: FormField;
  powerW: FormField;
  currentA: FormField;
  voltageV: FormField;
  conductor: FormField;
  ampacityA: FormField;
  dropV: FormField;
  dropPercent: FormField;
  sectionMm2: FormField;
  breakerA: FormField;
  rcdA: FormField;
  rcdMa: FormField;
}

/** Hoja 2: datos del instalador o del técnico, previsión de cargas, cuadro resumen y observaciones. */
export const P2 = {
  // El «instaladora:» que sigue al rótulo de arriba queda tapado en el impreso: la celda está libre entera
  company: box(2, [42.6, 72.5, 116.8, 16.8], true),
  companyRegistration: box(2, [159.6, 72.5, 137.8, 16.8]),
  installerCard: box(2, [297.4, 72.5, 127.2, 16.8]),
  installerCategory: box(2, [424.6, 72.5, 128.3, 16.8]),
  techDegree: box(2, [42.5, 115.0, 212.3, 17.2]),
  collegiateNumber: box(2, [254.8, 115.0, 106.5, 17.2]),
  college: box(2, [361.3, 115.0, 191.5, 17.2]),
  // 5.1 Edificios de viviendas
  basic: check(2, 153.1, 187.1),
  elevated: check(2, 207.3, 187.1),
  dwellings: box(2, [254.8, 187.3, 98.7, 15.7]),
  dwellingSurface: box(2, [353.5, 187.3, 110.6, 15.7]),
  dwellingDemandW: box(2, [464.1, 187.3, 88.7, 15.7]),
  dwellingsW: box(2, [184.2, 203.0, 368.6, 17.2]),
  // 5.2 Servicios generales
  liftsW: box(2, [127.0, 244.0, 70.9, 16.8]),
  stairLightingW: box(2, [297.4, 244.0, 77.7, 16.8]),
  garageWm2: box(2, [481.4, 244.0, 71.4, 16.8]),
  otherServicesW: box(2, [127.0, 260.8, 70.9, 15.3]),
  garageM2: box(2, [297.4, 260.8, 77.7, 15.3]),
  servicesTotalW: box(2, [481.4, 260.8, 71.4, 15.3]),
  servicesW: box(2, [219.6, 276.1, 333.2, 15.5]),
  // 5.3 Locales comerciales y oficinas
  premisesM2: box(2, [141.2, 320.0, 92.1, 16.8]),
  premisesWm2: box(2, [375.1, 320.0, 177.7, 16.8]),
  premisesW: box(2, [261.7, 336.8, 291.1, 15.4]),
  // 5.4 Totales
  totalW: box(2, [219.6, 380.7, 333.2, 15.2]),
  // 6.- Cuadro resumen de cálculos eléctricos (7 filas)
  table: CALC_ROWS.slice(0, 7).map((y, row): CalcRow => {
    const cell = (column: number) => box(2, [CALC_COLUMNS[column], y, CALC_COLUMNS[column + 1] - CALC_COLUMNS[column], CALC_ROWS[row + 1] - y]);
    return {
      code: cell(0),
      lengthM: cell(1),
      receivers: cell(2),
      powerW: cell(3),
      currentA: cell(4),
      voltageV: cell(5),
      conductor: cell(6),
      ampacityA: cell(7),
      dropV: cell(8),
      dropPercent: cell(9),
      sectionMm2: cell(10),
      breakerA: cell(11),
      rcdA: cell(12),
      rcdMa: cell(13),
    };
  }),
  // 7.- Observaciones
  remarks: box(2, [42.5, 677.7, 510.3, 99.5], true),
} as const;

/** Hoja 3: documentación adjunta y firma («En ..... a .... de ...... de ....», «Fdo.: .....»). */
export const P3 = {
  unifilarAnnex: check(3, 47.2, 126.6),
  earthAnnex: check(3, 47.2, 168.3),
  sketchAnnex: check(3, 47.2, 186.7),
  place: box(3, [276.6, 267.5, 95.3, 13.0]),
  day: box(3, [381.1, 267.5, 26.6, 13.0]),
  month: box(3, [421.1, 267.5, 73.1, 13.0]),
  year: box(3, [507.8, 267.5, 35.5, 13.0]),
  signedBy: box(3, [314.2, 303.5, 199.4, 13.0]),
} as const;
