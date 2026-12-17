// Casillas del impreso gallego de la memoria técnica de diseño, copiadas de
// las del formulario de la Xunta (ver origen.ts) antes de quitarlas. Puntos
// desde la esquina superior izquierda de cada hoja, [x, y, ancho, alto].

import type { FormField } from "../../pagina";

type Rect = readonly [number, number, number, number];

const box = (page: number, [x, y, w, h]: Rect, multiline = false): FormField => ({ page, x, y, w, h, kind: "text", size: 8, multiline });

/** Filas de una tabla: misma x y ancho, y la y de cada fila. */
const rows = <K extends string>(page: number, ys: readonly number[], h: number, columns: Record<K, readonly [number, number]>): Array<Record<K, FormField>> =>
  ys.map((y) => {
    const row = {} as Record<K, FormField>;
    for (const key of Object.keys(columns) as K[]) {
      const [x, w] = columns[key];
      row[key] = box(page, [x, y, w, h]);
    }
    return row;
  });

/** Hoja 1: titular, localización e instalador; edificios; características de los circuitos; firma. */
export const P1 = {
  holderName: box(1, [37.6, 132.6, 430.0, 15.6]),
  holderId: box(1, [475.5, 132.6, 81.5, 15.6]),
  siteAddress: box(1, [37.5, 161.6, 172.0, 15.6]),
  siteProvince: box(1, [216.9, 161.6, 138.2, 15.6]),
  siteTown: box(1, [362.1, 161.6, 194.9, 15.6]),
  installerName: box(1, [37.5, 190.6, 430.0, 15.6]),
  installerId: box(1, [475.5, 190.6, 81.5, 15.6]),
  company: box(1, [37.5, 219.7, 430.0, 15.6]),
  companyId: box(1, [475.5, 219.7, 81.5, 15.6]),
  /** Edificios: vivendas, locais comerciais, usos comúns, garaxe y total. */
  buildings: rows(1, [287.7, 306.1, 324.5, 342.9, 361.4], 15.6, {
    unitPowerW: [161.6, 96.4],
    count: [260.8, 96.4],
    surface: [360.0, 96.4],
    totalPowerW: [459.2, 96.4],
  }),
  /** Características de los circuitos: 10 filas. */
  circuits: rows(1, [440.2, 458.6, 477.0, 495.5, 513.9, 532.3, 550.7, 569.2, 587.6, 606.0], 15.6, {
    name: [38.3, 110.6],
    number: [151.7, 39.7],
    voltage: [194.2, 39.7],
    section: [236.7, 62.4],
    conduit: [301.9, 39.7],
    breaker: [344.4, 56.7],
    receivers: [403.9, 151.7],
  }),
  place: box(1, [37.6, 720.7, 154.4, 15.6]),
  day: box(1, [210.4, 720.7, 30.4, 15.6]),
  month: box(1, [261.5, 720.7, 78.6, 15.6]),
  year: box(1, [360.7, 720.7, 43.2, 15.6]),
} as const;

/** Hoja 2: cuadro resumen del cálculo (7 filas fijas) y plano de emplazamiento. */
export const P2 = {
  /** Acometida, LGA, derivación individual, línea secundaria y derivación más desfavorables en alumbrado y en fuerza. */
  summary: rows(2, [125.4, 143.9, 162.3, 180.7, 199.1, 217.6, 236.0], 15.6, {
    lengthM: [223.9, 39.7],
    insulation: [266.5, 48.2],
    mounting: [317.5, 62.4],
    currentA: [382.7, 42.5],
    section: [428.0, 36.9],
    dropV: [467.7, 42.5],
    dropPercent: [513.1, 42.5],
  }),
  location: box(2, [37.6, 278.5, 519.4, 547.1], true),
} as const;

/** Hojas 3 a 5: memoria, esquema unifilar y croquis del trazado, con sus observaciones. */
export const P3 = { memory: box(3, [37.6, 95.0, 519.4, 733.5], true) } as const;
export const P4 = { unifilar: box(4, [37.6, 106.3, 519.4, 526.5], true), notes: box(4, [37.6, 646.3, 519.4, 183.5], true) } as const;
export const P5 = { layout: box(5, [37.6, 95.0, 519.4, 537.9], true), notes: box(5, [37.6, 646.3, 519.4, 183.5], true) } as const;
