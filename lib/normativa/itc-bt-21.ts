// ITC-BT-21 · Tubos y canales protectoras.
//
// Diámetro exterior mínimo del tubo según el número de conductores y su
// sección. Leído el 14/12/2026 en el texto consolidado del REBT del BOE
// (https://boe.es/buscar/act.php?id=BOE-A-2002-18099). Comprobado.

/** Dónde va el tubo. Cada caso tiene su propia tabla en la ITC-BT-21. */
export type ConduitMounting = "surface" | "embedded" | "buried";

export interface ConduitTable {
  /** Tabla de la ITC-BT-21 de la que salen los valores. */
  reference: string;
  name: string;
  /** Número de conductores de cada columna. En la tabla 9 la primera vale para 6 o menos. */
  conductorCounts: ReadonlyArray<number>;
  /** Diámetro exterior en mm por sección; `null` = la tabla no lo da. */
  rows: ReadonlyArray<{ sectionMm2: number; diametersMm: ReadonlyArray<number | null> }>;
  /**
   * Para más conductores de los que recoge la tabla, o de secciones
   * distintas: la sección interior del tubo debe ser, como mínimo, este
   * número de veces la sección ocupada por los conductores.
   */
  fillRatioBeyondTable: number;
}

export const CONDUIT_TABLES: Record<ConduitMounting, ConduitTable> = {
  // Tubos en canalizaciones fijas en superficie. Apdo. 1.2.1, tabla 2.
  surface: {
    reference: "ITC-BT-21, tabla 2",
    name: "Tubo en superficie",
    conductorCounts: [1, 2, 3, 4, 5],
    rows: [
      { sectionMm2: 1.5, diametersMm: [12, 12, 16, 16, 16] },
      { sectionMm2: 2.5, diametersMm: [12, 12, 16, 16, 20] },
      { sectionMm2: 4, diametersMm: [12, 16, 20, 20, 20] },
      { sectionMm2: 6, diametersMm: [12, 16, 20, 20, 25] },
      { sectionMm2: 10, diametersMm: [16, 20, 25, 32, 32] },
      { sectionMm2: 16, diametersMm: [16, 25, 32, 32, 32] },
      { sectionMm2: 25, diametersMm: [20, 32, 32, 40, 40] },
      { sectionMm2: 35, diametersMm: [25, 32, 40, 40, 50] },
      { sectionMm2: 50, diametersMm: [25, 40, 50, 50, 50] },
      { sectionMm2: 70, diametersMm: [32, 40, 50, 63, 63] },
      { sectionMm2: 95, diametersMm: [32, 50, 63, 63, 75] },
      { sectionMm2: 120, diametersMm: [40, 50, 63, 75, 75] },
      { sectionMm2: 150, diametersMm: [40, 63, 75, 75, null] },
      { sectionMm2: 185, diametersMm: [50, 63, 75, null, null] },
      { sectionMm2: 240, diametersMm: [50, 75, null, null, null] },
    ],
    fillRatioBeyondTable: 2.5,
  },
  // Tubos en canalizaciones empotradas. Apdo. 1.2.2, tabla 5.
  embedded: {
    reference: "ITC-BT-21, tabla 5",
    name: "Tubo empotrado",
    conductorCounts: [1, 2, 3, 4, 5],
    rows: [
      { sectionMm2: 1.5, diametersMm: [12, 12, 16, 16, 20] },
      { sectionMm2: 2.5, diametersMm: [12, 16, 20, 20, 20] },
      { sectionMm2: 4, diametersMm: [12, 16, 20, 20, 25] },
      { sectionMm2: 6, diametersMm: [12, 16, 25, 25, 25] },
      { sectionMm2: 10, diametersMm: [16, 25, 25, 32, 32] },
      { sectionMm2: 16, diametersMm: [20, 25, 32, 32, 40] },
      { sectionMm2: 25, diametersMm: [25, 32, 40, 40, 50] },
      { sectionMm2: 35, diametersMm: [25, 40, 40, 50, 50] },
      { sectionMm2: 50, diametersMm: [32, 40, 50, 50, 63] },
      { sectionMm2: 70, diametersMm: [32, 50, 63, 63, 63] },
      { sectionMm2: 95, diametersMm: [40, 50, 63, 75, 75] },
      { sectionMm2: 120, diametersMm: [40, 63, 75, 75, null] },
      { sectionMm2: 150, diametersMm: [50, 63, 75, null, null] },
      { sectionMm2: 185, diametersMm: [50, 75, null, null, null] },
      { sectionMm2: 240, diametersMm: [63, 75, null, null, null] },
    ],
    fillRatioBeyondTable: 3,
  },
  // Tubos en canalizaciones enterradas. Apdo. 1.2.4, tabla 9.
  buried: {
    reference: "ITC-BT-21, tabla 9",
    name: "Tubo enterrado",
    conductorCounts: [6, 7, 8, 9, 10],
    rows: [
      { sectionMm2: 1.5, diametersMm: [25, 32, 32, 32, 32] },
      { sectionMm2: 2.5, diametersMm: [32, 32, 40, 40, 40] },
      { sectionMm2: 4, diametersMm: [40, 40, 40, 40, 50] },
      { sectionMm2: 6, diametersMm: [50, 50, 50, 63, 63] },
      { sectionMm2: 10, diametersMm: [63, 63, 63, 75, 75] },
      { sectionMm2: 16, diametersMm: [63, 75, 75, 75, 90] },
      { sectionMm2: 25, diametersMm: [90, 90, 90, 110, 110] },
      { sectionMm2: 35, diametersMm: [90, 110, 110, 110, 125] },
      { sectionMm2: 50, diametersMm: [110, 110, 125, 125, 140] },
      { sectionMm2: 70, diametersMm: [125, 125, 140, 160, 160] },
      { sectionMm2: 95, diametersMm: [140, 140, 160, 160, 180] },
      { sectionMm2: 120, diametersMm: [160, 160, 180, 180, 200] },
      { sectionMm2: 150, diametersMm: [180, 180, 200, 200, 225] },
      { sectionMm2: 185, diametersMm: [180, 200, 225, 225, 250] },
      { sectionMm2: 240, diametersMm: [225, 225, 250, 250, null] },
    ],
    fillRatioBeyondTable: 4,
  },
};

/**
 * Para que los cables entren y salgan: metros como máximo entre registros en
 * tramos rectos y curvas en ángulo entre dos registros seguidos. ITC-BT-21,
 * apdo. 2.1 (leído en boe.es el 25/12/2026). Comprobado.
 */
export const CONDUIT_REGISTERS = { maxStraightM: 15, maxBends: 3, reference: "ITC-BT-21, apdo. 2.1" } as const;

/**
 * Diámetro exterior mínimo del tubo, en mm, para `conductors` conductores
 * unipolares de la misma sección. Devuelve `null` si la tabla no recoge ese
 * caso (sección no normalizada o demasiados conductores).
 */
export function minimumConduitDiameter(mounting: ConduitMounting, sectionMm2: number, conductors: number): number | null {
  const table = CONDUIT_TABLES[mounting];
  const row = table.rows.find((candidate) => candidate.sectionMm2 === sectionMm2);
  if (!row || conductors < 1) return null;
  // En la tabla de tubos enterrados la primera columna vale para 6 conductores o menos
  const index = table.conductorCounts.findIndex((count) => conductors <= count);
  if (index < 0) return null;
  if (mounting !== "buried" && table.conductorCounts[index] !== conductors) return null;
  return row.diametersMm[index] ?? null;
}
