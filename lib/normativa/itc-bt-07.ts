// ITC-BT-07 · Redes subterráneas para distribución en baja tensión.
//
// Valores leídos el 23/12/2026 en el texto consolidado del REBT publicado en el
// BOE (https://boe.es/buscar/act.php?id=BOE-A-2002-18099), donde estas tablas
// vienen como texto. La ITC-BT-20, apdo. 2.2.3, manda las canalizaciones
// interiores enterradas a esta instrucción; la ITC-BT-14 y la ITC-BT-15 hacen lo
// mismo con la LGA y las derivaciones individuales enterradas.

/** Cómo es el cable enterrado: cables unipolares en contacto o un solo cable multiconductor. */
export type BuriedCable = "singleCore" | "multiCore";

export type Bt07Insulation = "XLPE" | "PVC";

/** Condiciones tipo de las tablas 4 y 5. ITC-BT-07, apdo. 3.1.2.1. */
export const BT07_REFERENCE = {
  groundC: 25,
  resistivityKmW: 1,
  depthM: 0.7,
} as const;

/** Sección mínima de los conductores de una línea subterránea, en mm². ITC-BT-07, apdo. 1. */
export const BT07_MIN_SECTION_MM2 = { copper: 6, aluminium: 16 } as const;

/** Orden de las columnas de `BT07_AMPACITY_A`. */
export const BT07_COLUMNS: Record<BuriedCable, Record<Bt07Insulation, number>> = {
  singleCore: { XLPE: 0, PVC: 1 },
  multiCore: { XLPE: 2, PVC: 3 },
};

/**
 * Intensidad máxima admisible en amperios de cables 0,6/1 kV directamente
 * enterrados, en servicio permanente, con tres conductores cargados: terna de
 * unipolares (XLPE, PVC) y cable tripolar o tetrapolar (XLPE, PVC).
 * ITC-BT-07, tablas 4 (aluminio) y 5 (cobre). La tabla da también el EPR, entre
 * un 1 y un 7 % por debajo del XLPE.
 */
export const BT07_AMPACITY_A: Record<"copper" | "aluminium", ReadonlyArray<{ sectionMm2: number; columns: readonly [number, number, number | null, number | null] }>> = {
  copper: [
    { sectionMm2: 6, columns: [72, 63, 66, 56] },
    { sectionMm2: 10, columns: [96, 85, 88, 75] },
    { sectionMm2: 16, columns: [125, 110, 115, 97] },
    { sectionMm2: 25, columns: [160, 140, 150, 125] },
    { sectionMm2: 35, columns: [190, 170, 180, 150] },
    { sectionMm2: 50, columns: [230, 200, 215, 180] },
    { sectionMm2: 70, columns: [280, 245, 260, 220] },
    { sectionMm2: 95, columns: [335, 290, 310, 265] },
    { sectionMm2: 120, columns: [380, 335, 355, 305] },
    { sectionMm2: 150, columns: [425, 370, 400, 340] },
    { sectionMm2: 185, columns: [480, 420, 450, 385] },
    { sectionMm2: 240, columns: [550, 485, 520, 445] },
    { sectionMm2: 300, columns: [620, 550, 590, 505] },
    { sectionMm2: 400, columns: [705, 615, 665, 570] },
    { sectionMm2: 500, columns: [790, 685, null, null] },
    { sectionMm2: 630, columns: [885, 770, null, null] },
  ],
  aluminium: [
    { sectionMm2: 16, columns: [97, 86, 90, 76] },
    { sectionMm2: 25, columns: [125, 110, 115, 98] },
    { sectionMm2: 35, columns: [150, 130, 140, 120] },
    { sectionMm2: 50, columns: [180, 155, 165, 140] },
    { sectionMm2: 70, columns: [220, 190, 205, 170] },
    { sectionMm2: 95, columns: [260, 225, 240, 210] },
    { sectionMm2: 120, columns: [295, 260, 275, 235] },
    { sectionMm2: 150, columns: [330, 290, 310, 265] },
    { sectionMm2: 185, columns: [375, 325, 350, 300] },
    { sectionMm2: 240, columns: [430, 380, 405, 350] },
    { sectionMm2: 300, columns: [485, 430, 460, 395] },
    { sectionMm2: 400, columns: [550, 480, 520, 445] },
    { sectionMm2: 500, columns: [615, 525, null, null] },
    { sectionMm2: 630, columns: [690, 600, null, null] },
  ],
};

/**
 * Dos cables unipolares, o un cable bipolar: la intensidad de la columna de la
 * terna, o del cable tripolar, multiplicada por 1,225. ITC-BT-07, notas 2 y 3
 * de las tablas 4 y 5.
 */
export const BT07_TWO_LOADED_FACTOR = 1.225;

/**
 * Factor de corrección según la temperatura del terreno, para una temperatura
 * máxima de servicio de 90 °C (XLPE) y de 70 °C (PVC). ITC-BT-07, tabla 6.
 */
export const BT07_GROUND_TEMPERATURE_FACTORS: Record<Bt07Insulation, ReadonlyArray<{ ambientC: number; factor: number }>> = {
  XLPE: [
    { ambientC: 10, factor: 1.11 },
    { ambientC: 15, factor: 1.07 },
    { ambientC: 20, factor: 1.04 },
    { ambientC: 25, factor: 1 },
    { ambientC: 30, factor: 0.96 },
    { ambientC: 35, factor: 0.92 },
    { ambientC: 40, factor: 0.88 },
    { ambientC: 45, factor: 0.83 },
    { ambientC: 50, factor: 0.78 },
  ],
  PVC: [
    { ambientC: 10, factor: 1.15 },
    { ambientC: 15, factor: 1.11 },
    { ambientC: 20, factor: 1.05 },
    { ambientC: 25, factor: 1 },
    { ambientC: 30, factor: 0.94 },
    { ambientC: 35, factor: 0.88 },
    { ambientC: 40, factor: 0.82 },
    { ambientC: 45, factor: 0.75 },
    { ambientC: 50, factor: 0.67 },
  ],
};

/**
 * Factor de corrección según la resistividad térmica del terreno, en K·m/W.
 * ITC-BT-07, tabla 7.
 */
export const BT07_RESISTIVITY_FACTORS: Record<BuriedCable, ReadonlyArray<{ kmW: number; factor: number }>> = {
  singleCore: [
    { kmW: 0.8, factor: 1.09 },
    { kmW: 0.85, factor: 1.06 },
    { kmW: 0.9, factor: 1.04 },
    { kmW: 1, factor: 1 },
    { kmW: 1.1, factor: 0.96 },
    { kmW: 1.2, factor: 0.93 },
    { kmW: 1.4, factor: 0.87 },
    { kmW: 1.65, factor: 0.81 },
    { kmW: 2, factor: 0.75 },
    { kmW: 2.5, factor: 0.68 },
    { kmW: 2.8, factor: 0.66 },
  ],
  multiCore: [
    { kmW: 0.8, factor: 1.07 },
    { kmW: 0.85, factor: 1.05 },
    { kmW: 0.9, factor: 1.03 },
    { kmW: 1, factor: 1 },
    { kmW: 1.1, factor: 0.97 },
    { kmW: 1.2, factor: 0.94 },
    { kmW: 1.4, factor: 0.89 },
    { kmW: 1.65, factor: 0.84 },
    { kmW: 2, factor: 0.78 },
    { kmW: 2.5, factor: 0.71 },
    { kmW: 2.8, factor: 0.69 },
  ],
};

/**
 * Factor de corrección por cables o ternas agrupados en la misma zanja, según
 * la separación entre ellos. ITC-BT-07, tabla 8.
 */
export const BT07_GROUPING_COUNTS = [2, 3, 4, 5, 6, 8, 10, 12] as const;
export const BT07_GROUPING_FACTORS: ReadonlyArray<{ separationM: number; factors: readonly number[] }> = [
  { separationM: 0, factors: [0.8, 0.7, 0.64, 0.6, 0.56, 0.53, 0.5, 0.47] },
  { separationM: 0.07, factors: [0.85, 0.75, 0.68, 0.64, 0.6, 0.56, 0.53, 0.5] },
  { separationM: 0.1, factors: [0.85, 0.76, 0.69, 0.65, 0.62, 0.58, 0.55, 0.53] },
  { separationM: 0.15, factors: [0.87, 0.77, 0.72, 0.68, 0.66, 0.62, 0.59, 0.57] },
  { separationM: 0.2, factors: [0.88, 0.79, 0.74, 0.7, 0.68, 0.64, 0.62, 0.6] },
  { separationM: 0.25, factors: [0.89, 0.8, 0.76, 0.72, 0.7, 0.66, 0.64, 0.62] },
];

/** Factor de corrección según la profundidad de la zanja, en metros. ITC-BT-07, tabla 9. */
export const BT07_DEPTH_FACTORS: ReadonlyArray<{ depthM: number; factor: number }> = [
  { depthM: 0.4, factor: 1.03 },
  { depthM: 0.5, factor: 1.02 },
  { depthM: 0.6, factor: 1.01 },
  { depthM: 0.7, factor: 1 },
  { depthM: 0.8, factor: 0.99 },
  { depthM: 0.9, factor: 0.98 },
  { depthM: 1, factor: 0.97 },
  { depthM: 1.2, factor: 0.95 },
];

/**
 * Factor de corrección para una temperatura ambiente distinta de 40 °C en
 * cables al aire, con 90 °C (XLPE) y 70 °C (PVC) de temperatura máxima de
 * servicio. ITC-BT-07, tabla 13.
 */
export const BT07_AIR_TEMPERATURE_FACTORS: Record<Bt07Insulation, ReadonlyArray<{ ambientC: number; factor: number }>> = {
  XLPE: [
    { ambientC: 10, factor: 1.27 },
    { ambientC: 15, factor: 1.22 },
    { ambientC: 20, factor: 1.18 },
    { ambientC: 25, factor: 1.14 },
    { ambientC: 30, factor: 1.1 },
    { ambientC: 35, factor: 1.05 },
    { ambientC: 40, factor: 1 },
    { ambientC: 45, factor: 0.95 },
    { ambientC: 50, factor: 0.9 },
    { ambientC: 55, factor: 0.84 },
    { ambientC: 60, factor: 0.77 },
  ],
  PVC: [
    { ambientC: 10, factor: 1.41 },
    { ambientC: 15, factor: 1.35 },
    { ambientC: 20, factor: 1.29 },
    { ambientC: 25, factor: 1.22 },
    { ambientC: 30, factor: 1.15 },
    { ambientC: 35, factor: 1.08 },
    { ambientC: 40, factor: 1 },
    { ambientC: 45, factor: 0.91 },
    { ambientC: 50, factor: 0.81 },
    { ambientC: 55, factor: 0.71 },
    { ambientC: 60, factor: 0.58 },
  ],
};
