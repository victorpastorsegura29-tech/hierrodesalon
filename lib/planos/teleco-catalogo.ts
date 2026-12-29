// Valores de catálogo de la red de RTV: lo que pierde cada pieza.
//
// NADA de esto es de norma. Son valores habituales de catálogos genéricos para
// la banda de la TDT, los mismos de partida que la calculadora de niveles de
// señal (T1). Sirven para predimensionar; el instalador los cambia por los de
// la ficha de su material en los ajustes de la herramienta.
//
// VERIFICAR: orientativos. Las fichas de los fabricantes no se pueden abrir
// desde el entorno donde se escribió esto.
//  - Derivadores de 2 y 4 salidas: valores habituales de catálogo.
//  - Derivadores de 6 y 8 salidas: estimados con la pérdida ideal del reparto
//    más el exceso que tienen los de 4 salidas del mismo tipo.
//  - PAU con distribuidor: 7,5 dB con 4 salidas (el valor de partida de T1);
//    5 y 6 salidas, de catálogo; 8 salidas, estimado.

/** Derivador de la red de distribución: salidas, pérdida de derivación y pérdida de paso, en dB. */
export interface TapModel {
  outputs: number;
  tapDb: number;
  throughDb: number;
}

/** Salidas con las que se fabrican los derivadores. */
export const TAP_OUTPUTS = [2, 4, 6, 8] as const;

export const TAP_CATALOG: ReadonlyArray<TapModel> = [
  { outputs: 2, tapDb: 12, throughDb: 2.4 },
  { outputs: 2, tapDb: 16, throughDb: 1.5 },
  { outputs: 2, tapDb: 20, throughDb: 1 },
  { outputs: 2, tapDb: 24, throughDb: 0.8 },
  { outputs: 4, tapDb: 12, throughDb: 4.1 },
  { outputs: 4, tapDb: 16, throughDb: 2.2 },
  { outputs: 4, tapDb: 20, throughDb: 1.2 },
  { outputs: 4, tapDb: 24, throughDb: 0.8 },
  { outputs: 6, tapDb: 16, throughDb: 2.4 },
  { outputs: 6, tapDb: 20, throughDb: 1.3 },
  { outputs: 6, tapDb: 24, throughDb: 0.8 },
  { outputs: 8, tapDb: 16, throughDb: 2.7 },
  { outputs: 8, tapDb: 20, throughDb: 1.4 },
  { outputs: 8, tapDb: 24, throughDb: 0.9 },
];

/** Salidas con las que se fabrican los PAU con distribuidor (1 = PAU sin reparto). */
export const DISTRIBUTOR_OUTPUTS = [1, 2, 3, 4, 5, 6, 8] as const;

/** Pérdida del PAU con su distribuidor según sus salidas, en dB. */
export const PAU_DISTRIBUTOR_LOSS_DB: Readonly<Record<number, number>> = {
  1: 1,
  2: 4.5,
  3: 7,
  4: 7.5,
  5: 11,
  6: 13,
  8: 14.5,
};

/** Valores de partida de los ajustes de la red de RTV. */
export const RTV_CATALOG_DEFAULTS = {
  /** Atenuación del cable coaxial a la frecuencia más baja y más alta de la TDT, en dB cada 100 m. */
  cableDbPer100m: { low: 12, high: 15 },
  /** Pérdida de la toma de usuario, en dB. */
  outletDb: 1,
  /** Pérdida de un repartidor de dos salidas (cuando la cabecera alimenta plantas por encima y por debajo), en dB. */
  splitter2Db: 4,
} as const;

/** Tamaño comercial más pequeño que da al menos `needed` salidas, o `null` si no hay ninguno tan grande. */
export function commercialSize(sizes: ReadonlyArray<number>, needed: number): number | null {
  return sizes.find((size) => size >= needed) ?? null;
}

/** Derivadores del catálogo con ese número de salidas, de más a menos pérdida de derivación. */
export function tapsWithOutputs(catalog: ReadonlyArray<TapModel>, outputs: number): TapModel[] {
  return catalog.filter((tap) => tap.outputs === outputs).sort((a, b) => b.tapDb - a.tapDb);
}

/**
 * Pérdida del PAU con distribuidor de `outputs` salidas. Si el tamaño no está
 * en la tabla, se estima: el reparto ideal (10 · log n) más el exceso del
 * tamaño de tabla más cercano.
 */
export function pauLossDb(table: Readonly<Record<number, number>>, outputs: number): number {
  const known = table[outputs];
  if (known !== undefined) return known;
  const sizes = Object.keys(table)
    .map(Number)
    .filter((size) => size > 1)
    .sort((a, b) => Math.abs(a - outputs) - Math.abs(b - outputs));
  if (sizes.length === 0 || outputs <= 1) return 0;
  const nearest = sizes[0];
  const excess = table[nearest] - 10 * Math.log10(nearest);
  return Math.round((10 * Math.log10(outputs) + excess) * 10) / 10;
}
