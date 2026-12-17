// Casillas del modelo aragonés C0001 (memoria técnica de diseño), medidas
// sobre public/impresos/aragon/c0001-base.pdf: el modelo es un Word y, pasado a
// PDF, no trae casillas. Puntos desde la esquina superior izquierda de cada
// hoja, [x, y, ancho, alto].
//
// Las celdas salen de las líneas del PDF (pdfplumber). Donde el impreso trae la
// unidad dentro de la casilla («kW», «A», «mm² Cu»...), la casilla acaba justo
// antes de la unidad. Las casillas de marcar son los cuadraditos dibujados.

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Cuadradito de marcar: esquina superior izquierda y lado. */
const check = (page: number, x: number, y: number, side: number): FormField => ({ page, x, y, w: side, h: side, kind: "check" });

/** Hoja 1: titular, emplazamiento, características generales y previsión de cargas. */
export const P1 = {
  // Titular
  holderId: box(1, [432.7, 119.2, 133.1, 11.3]),
  holderName: box(1, [170.4, 133.1, 395.4, 11.4]),
  email: box(1, [78.2, 147.1, 247.5, 11.4]),
  phone: box(1, [403.6, 147.1, 162.2, 11.4]),
  // Emplazamiento y denominación
  street: box(1, [113.7, 178.1, 290.0, 11.4]),
  numberFloor: box(1, [439.7, 178.1, 126.1, 11.4]),
  province: box(1, [85.3, 192.1, 134.1, 11.4]),
  town: box(1, [262.5, 192.1, 303.3, 11.4]),
  denomination: box(1, [99.5, 206.1, 304.2, 11.4]),
  postalCode: box(1, [468.1, 206.1, 97.7, 11.4]),
  // Características generales
  use: box(1, [120.8, 257.9, 445.0, 11.4]),
  extendedKw: box(1, [120.8, 271.9, 52.1, 11.4]),
  installedKw: box(1, [305.0, 271.9, 52.2, 11.4]),
  maxAdmissibleKw: box(1, [496.4, 271.9, 51.3, 11.4]),
  voltage: box(1, [78.2, 298.9, 31.4, 11.4]),
  phases: box(1, [120.8, 298.9, 34.8, 11.4]),
  neutral: box(1, [156.2, 298.9, 34.8, 11.4]),
  // Acometida y línea general de alimentación o derivación individual
  serviceSection: box(1, [78.2, 322.9, 41.8, 11.4]),
  serviceMaterial: box(1, [205.8, 322.9, 77.4, 11.4]),
  lineType: box(1, [340.5, 322.9, 84.4, 11.4]),
  lineSection: box(1, [468.1, 322.9, 48.4, 11.4]),
  // Protección magnetotérmica y diferencial
  mainBreakerA: box(1, [184.5, 346.9, 73.3, 11.4]),
  rcdA: box(1, [354.6, 346.9, 59.2, 11.4]),
  sensitivityMa: box(1, [482.2, 346.9, 51.2, 11.4]),
  // Puesta a tierra
  earthOhm: box(1, [127.8, 370.9, 65.9, 11.4]),
  bondSection: box(1, [283.8, 370.9, 54.6, 11.4]),
  mainEarthSection: box(1, [461.0, 370.9, 53.5, 11.4]),
  // Aislamiento (se mide al terminar)
  insulationConductors: box(1, [163.2, 394.9, 80.7, 11.4]),
  insulationEarth: box(1, [453.9, 394.9, 80.6, 11.4]),
  // Previsión de cargas: totales de la tabla de alumbrado y fuerza
  totalLighting: box(1, [227.0, 569.3, 58.2, 11.4]),
  totalPower: box(1, [496.4, 569.3, 57.3, 11.4]),
  totalLoad: box(1, [453.9, 581.3, 98.8, 11.4]),
  // Edificios de viviendas (ITC-BT-10, apartado 3)
  prevA: box(1, [503.5, 639.3, 50.2, 11.4]),
  liftsW: box(1, [92.4, 661.1, 36.9, 11.4]),
  commonLightingW: box(1, [191.6, 661.1, 36.9, 11.4]),
  thermalW: box(1, [297.9, 661.1, 37.0, 11.4]),
  otherServicesW: box(1, [397.2, 661.1, 29.8, 11.4]),
  prevB: box(1, [503.5, 661.3, 50.2, 11.4]),
  premisesSurface: box(1, [120.8, 683.1, 70.6, 11.4]),
  premisesSpecific: box(1, [319.2, 683.1, 61.0, 11.4]),
  prevC: box(1, [503.5, 683.3, 50.2, 11.4]),
  garageSurface: box(1, [120.8, 705.1, 70.6, 11.4]),
  garageSpecific: box(1, [319.2, 705.1, 61.0, 11.4]),
  prevD: box(1, [503.5, 705.3, 50.2, 11.4]),
  totalBuilding: box(1, [453.9, 717.3, 98.8, 11.4]),
  // Pie de la hoja
  installations: box(1, [361.7, 732.2, 53.3, 10.1]),
  budget: box(1, [503.5, 732.2, 52.7, 10.1]),
  // Objeto de la memoria
  workNew: check(1, 167.7, 236.1, 6.7),
  workMajorModification: check(1, 266.9, 236.1, 6.7),
  workExtension: check(1, 394.5, 236.1, 6.7),
  workModification: check(1, 472.5, 236.1, 6.7),
  /** Características específicas 1 a 9, en el orden del impreso. */
  specific: [
    check(1, 41.2, 422.6, 5.6),
    check(1, 41.2, 431.1, 5.6),
    check(1, 319.6, 431.1, 5.6),
    check(1, 41.2, 439.6, 5.6),
    check(1, 319.6, 439.6, 5.6),
    check(1, 41.2, 448.1, 5.6),
    check(1, 319.6, 448.1, 5.6),
    check(1, 41.2, 456.6, 5.6),
    check(1, 319.6, 456.6, 5.6),
  ],
  /** Tabla de alumbrado y fuerza: 6 filas de cada. */
  lighting: [
    { name: box(1, [36.8, 497.1, 189.6, 11.4]), powerW: box(1, [227.0, 497.1, 58.2, 11.4]) },
    { name: box(1, [36.8, 509.1, 189.6, 11.4]), powerW: box(1, [227.0, 509.1, 58.2, 11.4]) },
    { name: box(1, [36.8, 521.1, 189.6, 11.4]), powerW: box(1, [227.0, 521.1, 58.2, 11.4]) },
    { name: box(1, [36.8, 533.1, 189.6, 11.4]), powerW: box(1, [227.0, 533.1, 58.2, 11.4]) },
    { name: box(1, [36.8, 545.1, 189.6, 11.4]), powerW: box(1, [227.0, 545.1, 58.2, 11.4]) },
    { name: box(1, [36.8, 557.1, 189.6, 11.4]), powerW: box(1, [227.0, 557.1, 58.2, 11.7]) },
  ],
  power: [
    { name: box(1, [306.1, 497.1, 189.7, 11.4]), powerW: box(1, [496.4, 497.1, 57.3, 11.4]) },
    { name: box(1, [306.1, 509.1, 189.7, 11.4]), powerW: box(1, [496.4, 509.1, 57.3, 11.4]) },
    { name: box(1, [306.1, 521.1, 189.7, 11.4]), powerW: box(1, [496.4, 521.1, 57.3, 11.4]) },
    { name: box(1, [306.1, 533.1, 189.7, 11.4]), powerW: box(1, [496.4, 533.1, 57.3, 11.4]) },
    { name: box(1, [306.1, 545.1, 189.7, 11.4]), powerW: box(1, [496.4, 545.1, 57.3, 11.4]) },
    { name: box(1, [306.1, 557.1, 189.7, 11.4]), powerW: box(1, [496.4, 557.1, 57.3, 11.7]) },
  ],
  /** Carga de las viviendas: 2 filas (grado, número, superficie y demanda). */
  dwellings: [
    { grade: box(1, [127.8, 615.1, 56.1, 11.4]), count: box(1, [241.2, 615.1, 42.0, 11.4]), surface: box(1, [347.6, 615.1, 42.3, 11.4]), demandW: box(1, [503.5, 615.1, 50.2, 11.4]) },
    { grade: box(1, [127.8, 627.1, 56.1, 11.4]), count: box(1, [241.2, 627.1, 42.0, 11.4]), surface: box(1, [347.6, 627.1, 42.3, 11.4]), demandW: box(1, [503.5, 627.1, 50.2, 11.7]) },
  ],
} as const;

/** Hoja 2: justificación de las líneas, memoria descriptiva, unifilar y quién la hace. */
export const P2 = {
  /** Tabla de justificación: 13 filas. */
  rows: [
    { name: box(2, [28.7, 104.4, 169.5, 10.4]), powerW: box(2, [198.8, 104.4, 49.0, 10.4]), voltageV: box(2, [248.4, 104.4, 42.0, 10.4]), currentA: box(2, [291.0, 104.4, 41.9, 10.4]), lengthM: box(2, [333.5, 104.4, 41.9, 10.4]), section: box(2, [376.0, 104.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 104.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 104.4, 49.0, 10.4]), protectionA: box(2, [524.8, 104.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 115.4, 169.5, 10.4]), powerW: box(2, [198.8, 115.4, 49.0, 10.4]), voltageV: box(2, [248.4, 115.4, 42.0, 10.4]), currentA: box(2, [291.0, 115.4, 41.9, 10.4]), lengthM: box(2, [333.5, 115.4, 41.9, 10.4]), section: box(2, [376.0, 115.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 115.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 115.4, 49.0, 10.4]), protectionA: box(2, [524.8, 115.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 126.4, 169.5, 10.4]), powerW: box(2, [198.8, 126.4, 49.0, 10.4]), voltageV: box(2, [248.4, 126.4, 42.0, 10.4]), currentA: box(2, [291.0, 126.4, 41.9, 10.4]), lengthM: box(2, [333.5, 126.4, 41.9, 10.4]), section: box(2, [376.0, 126.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 126.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 126.4, 49.0, 10.4]), protectionA: box(2, [524.8, 126.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 137.4, 169.5, 10.4]), powerW: box(2, [198.8, 137.4, 49.0, 10.4]), voltageV: box(2, [248.4, 137.4, 42.0, 10.4]), currentA: box(2, [291.0, 137.4, 41.9, 10.4]), lengthM: box(2, [333.5, 137.4, 41.9, 10.4]), section: box(2, [376.0, 137.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 137.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 137.4, 49.0, 10.4]), protectionA: box(2, [524.8, 137.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 148.4, 169.5, 10.4]), powerW: box(2, [198.8, 148.4, 49.0, 10.4]), voltageV: box(2, [248.4, 148.4, 42.0, 10.4]), currentA: box(2, [291.0, 148.4, 41.9, 10.4]), lengthM: box(2, [333.5, 148.4, 41.9, 10.4]), section: box(2, [376.0, 148.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 148.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 148.4, 49.0, 10.4]), protectionA: box(2, [524.8, 148.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 159.4, 169.5, 10.4]), powerW: box(2, [198.8, 159.4, 49.0, 10.4]), voltageV: box(2, [248.4, 159.4, 42.0, 10.4]), currentA: box(2, [291.0, 159.4, 41.9, 10.4]), lengthM: box(2, [333.5, 159.4, 41.9, 10.4]), section: box(2, [376.0, 159.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 159.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 159.4, 49.0, 10.4]), protectionA: box(2, [524.8, 159.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 170.4, 169.5, 10.4]), powerW: box(2, [198.8, 170.4, 49.0, 10.4]), voltageV: box(2, [248.4, 170.4, 42.0, 10.4]), currentA: box(2, [291.0, 170.4, 41.9, 10.4]), lengthM: box(2, [333.5, 170.4, 41.9, 10.4]), section: box(2, [376.0, 170.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 170.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 170.4, 49.0, 10.4]), protectionA: box(2, [524.8, 170.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 181.4, 169.5, 10.4]), powerW: box(2, [198.8, 181.4, 49.0, 10.4]), voltageV: box(2, [248.4, 181.4, 42.0, 10.4]), currentA: box(2, [291.0, 181.4, 41.9, 10.4]), lengthM: box(2, [333.5, 181.4, 41.9, 10.4]), section: box(2, [376.0, 181.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 181.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 181.4, 49.0, 10.4]), protectionA: box(2, [524.8, 181.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 192.4, 169.5, 10.4]), powerW: box(2, [198.8, 192.4, 49.0, 10.4]), voltageV: box(2, [248.4, 192.4, 42.0, 10.4]), currentA: box(2, [291.0, 192.4, 41.9, 10.4]), lengthM: box(2, [333.5, 192.4, 41.9, 10.4]), section: box(2, [376.0, 192.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 192.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 192.4, 49.0, 10.4]), protectionA: box(2, [524.8, 192.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 203.4, 169.5, 10.4]), powerW: box(2, [198.8, 203.4, 49.0, 10.4]), voltageV: box(2, [248.4, 203.4, 42.0, 10.4]), currentA: box(2, [291.0, 203.4, 41.9, 10.4]), lengthM: box(2, [333.5, 203.4, 41.9, 10.4]), section: box(2, [376.0, 203.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 203.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 203.4, 49.0, 10.4]), protectionA: box(2, [524.8, 203.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 214.4, 169.5, 10.4]), powerW: box(2, [198.8, 214.4, 49.0, 10.4]), voltageV: box(2, [248.4, 214.4, 42.0, 10.4]), currentA: box(2, [291.0, 214.4, 41.9, 10.4]), lengthM: box(2, [333.5, 214.4, 41.9, 10.4]), section: box(2, [376.0, 214.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 214.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 214.4, 49.0, 10.4]), protectionA: box(2, [524.8, 214.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 225.4, 169.5, 10.4]), powerW: box(2, [198.8, 225.4, 49.0, 10.4]), voltageV: box(2, [248.4, 225.4, 42.0, 10.4]), currentA: box(2, [291.0, 225.4, 41.9, 10.4]), lengthM: box(2, [333.5, 225.4, 41.9, 10.4]), section: box(2, [376.0, 225.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 225.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 225.4, 49.0, 10.4]), protectionA: box(2, [524.8, 225.4, 49.2, 10.4]) },
    { name: box(2, [28.7, 236.4, 169.5, 10.4]), powerW: box(2, [198.8, 236.4, 49.0, 10.4]), voltageV: box(2, [248.4, 236.4, 42.0, 10.4]), currentA: box(2, [291.0, 236.4, 41.9, 10.4]), lengthM: box(2, [333.5, 236.4, 41.9, 10.4]), section: box(2, [376.0, 236.4, 49.0, 10.4]), ampacityA: box(2, [425.6, 236.4, 49.0, 10.4]), dropPercent: box(2, [475.2, 236.4, 49.0, 10.4]), protectionA: box(2, [524.8, 236.4, 49.2, 10.4]) },
  ],
  moreCalculations: check(2, 33.1, 249.4, 6.7),
  // Memoria descriptiva: dos renglones (el segundo, hasta la casilla de «hojas adicionales»)
  description: [box(2, [30.5, 275.0, 541.0, 11.0]), box(2, [30.5, 286.0, 318.0, 9.5])],
  moreDescription: check(2, 562.9, 286.2, 6.7),
  /** Recuadro del esquema unifilar, debajo de su rótulo. */
  unifilar: box(2, [31.0, 313.0, 540.0, 365.0]),
  moreUnifilar: check(2, 33.1, 680.7, 6.7),
  // Memoria realizada por empresa instaladora o por técnico titulado
  company: box(2, [163.4, 700.0, 268.7, 10.4]),
  companyId: box(2, [503.6, 700.0, 70.4, 10.4]),
  representative: box(2, [163.4, 711.0, 268.7, 10.4]),
  representativeId: box(2, [503.6, 711.0, 70.4, 10.4]),
  companyAddress: box(2, [78.3, 722.0, 495.7, 10.4]),
  byCompany: check(2, 33.1, 691.4, 6.7),
  byTechnician: check(2, 33.1, 734.3, 6.7),
  techName: box(2, [113.8, 742.9, 346.7, 10.4]),
  techId: box(2, [503.6, 742.9, 70.4, 10.4]),
  college: box(2, [113.8, 753.9, 346.7, 10.4]),
  collegiateNumber: box(2, [503.6, 753.9, 70.4, 10.4]),
  techAddress: box(2, [78.3, 764.9, 495.7, 10.4]),
} as const;
