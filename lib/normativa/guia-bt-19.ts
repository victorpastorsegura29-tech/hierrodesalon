// Guía Técnica de Aplicación del REBT, GUÍA-BT-19 (edición de febrero de 2009,
// revisión 2): cables enterrados bajo tubo y factores por circuitos agrupados.
//
// La guía la publica el Ministerio de Industria, es gratuita y reproduce tablas
// de la norma UNE 20460-5-523:2004, a la que remite la ITC-BT-19. Leída el
// 23/12/2026 en industria.gob.es y cotejada con la imagen de sus páginas 11 a 14.

/** Condiciones de la tabla D. */
export const GUIDE_BURIED_CONDUIT_REFERENCE = {
  groundC: 25,
  resistivityKmW: 1.5,
  depthM: 0.7,
} as const;

/**
 * Tabla D: intensidad admisible en amperios de cables de 0,6/1 kV con
 * aislamiento XLPE enterrados bajo tubo. Por orden: tres conductores cargados
 * en cobre y aluminio, y dos conductores cargados en cobre y aluminio. Vale
 * igual para cables unipolares que para un solo cable multiconductor.
 */
export const GUIDE_BURIED_CONDUIT_AMPACITY_A: ReadonlyArray<{
  sectionMm2: number;
  three: { copper: number; aluminium: number | null };
  two: { copper: number; aluminium: number | null };
}> = [
  { sectionMm2: 1.5, three: { copper: 23, aluminium: null }, two: { copper: 27, aluminium: null } },
  { sectionMm2: 2.5, three: { copper: 30, aluminium: 23 }, two: { copper: 36, aluminium: 27 } },
  { sectionMm2: 4, three: { copper: 39, aluminium: 30 }, two: { copper: 46, aluminium: 36 } },
  { sectionMm2: 6, three: { copper: 48, aluminium: 37 }, two: { copper: 58, aluminium: 44 } },
  { sectionMm2: 10, three: { copper: 64, aluminium: 49 }, two: { copper: 77, aluminium: 58 } },
  { sectionMm2: 16, three: { copper: 82, aluminium: 62 }, two: { copper: 100, aluminium: 77 } },
  { sectionMm2: 25, three: { copper: 105, aluminium: 82 }, two: { copper: 130, aluminium: 98 } },
  { sectionMm2: 35, three: { copper: 130, aluminium: 98 }, two: { copper: 155, aluminium: 120 } },
  { sectionMm2: 50, three: { copper: 155, aluminium: 115 }, two: { copper: 183, aluminium: 139 } },
  { sectionMm2: 70, three: { copper: 190, aluminium: 145 }, two: { copper: 225, aluminium: 170 } },
  { sectionMm2: 95, three: { copper: 225, aluminium: 175 }, two: { copper: 265, aluminium: 205 } },
  { sectionMm2: 120, three: { copper: 260, aluminium: 200 }, two: { copper: 305, aluminium: 230 } },
  { sectionMm2: 150, three: { copper: 300, aluminium: 230 }, two: { copper: 340, aluminium: 265 } },
  { sectionMm2: 185, three: { copper: 335, aluminium: 260 }, two: { copper: 385, aluminium: 295 } },
  { sectionMm2: 240, three: { copper: 400, aluminium: 305 }, two: { copper: 440, aluminium: 340 } },
  { sectionMm2: 300, three: { copper: 455, aluminium: 350 }, two: { copper: 500, aluminium: 385 } },
  { sectionMm2: 400, three: { copper: 530, aluminium: 405 }, two: { copper: 570, aluminium: 445 } },
  { sectionMm2: 500, three: { copper: 610, aluminium: 465 }, two: { copper: 660, aluminium: 510 } },
  { sectionMm2: 630, three: { copper: 710, aluminium: 530 }, two: { copper: 735, aluminium: 575 } },
];

/**
 * Tabla E: factores por varios circuitos o cables multiconductores juntos
 * (tabla A.52-3 de la UNE 20460-5-523:2004), para grupos cargados por igual.
 * Las disposiciones 2 a 5 no bajan más a partir de 9 circuitos. No se aplican
 * si los circuitos van juntos menos de 2 m (salida de un cuadro) ni si se
 * separan más del doble de su diámetro (nota 2).
 */
export const GUIDE_GROUPING_FACTORS = {
  embedded: {
    name: "En el mismo tubo, canal o empotrados juntos",
    counts: [1, 2, 3, 4, 6, 9, 12, 16, 20],
    factors: [1, 0.8, 0.7, 0.7, 0.55, 0.5, 0.45, 0.4, 0.4],
  },
  surface: {
    name: "En una capa sobre la pared, el suelo o una bandeja sin perforar",
    counts: [1, 2, 3, 4, 6, 9],
    factors: [1, 0.85, 0.8, 0.75, 0.7, 0.7],
  },
  ceiling: {
    name: "En una capa fijada bajo el techo",
    counts: [1, 2, 3, 4, 6, 9],
    factors: [0.95, 0.8, 0.7, 0.7, 0.65, 0.6],
  },
  perforatedTray: {
    name: "En una capa en bandeja perforada",
    counts: [1, 2, 3, 4, 6, 9],
    factors: [1, 0.9, 0.8, 0.75, 0.75, 0.7],
  },
  ladder: {
    name: "En una capa en bandeja de escalera o con abrazaderas",
    counts: [1, 2, 3, 4, 6, 9],
    factors: [1, 0.85, 0.8, 0.8, 0.8, 0.8],
  },
} as const;

/** A partir de esta longitud en común hay que contar los demás circuitos, en metros (tabla E). */
export const GUIDE_GROUPING_MIN_LENGTH_M = 2;

/**
 * Tabla H: factores por varios tubos enterrados con un circuito cada uno
 * (tabla 52 E3 A de la UNE 20460-5-523:2004), según la distancia entre tubos.
 */
export const GUIDE_BURIED_CONDUIT_GROUPING = {
  counts: [2, 3, 4, 5, 6],
  distances: [
    { distanceM: 0, factors: [0.85, 0.75, 0.7, 0.65, 0.6] },
    { distanceM: 0.25, factors: [0.9, 0.85, 0.8, 0.8, 0.8] },
    { distanceM: 0.5, factors: [0.95, 0.9, 0.85, 0.85, 0.8] },
    { distanceM: 1, factors: [0.95, 0.95, 0.9, 0.9, 0.9] },
  ],
} as const;

/** Tabla C: resistividad térmica del terreno según su naturaleza y su humedad, en K·m/W. */
export const GUIDE_SOIL_RESISTIVITY: ReadonlyArray<{ kmW: number; name: string }> = [
  { kmW: 0.4, name: "Inundado" },
  { kmW: 0.5, name: "Muy húmedo" },
  { kmW: 0.7, name: "Húmedo" },
  { kmW: 0.85, name: "Poco húmedo" },
  { kmW: 1, name: "Seco" },
  { kmW: 1.2, name: "Arcilloso muy seco" },
  { kmW: 1.5, name: "Arenoso muy seco" },
  { kmW: 2, name: "De piedra arenisca" },
  { kmW: 2.5, name: "De piedra caliza" },
  { kmW: 3, name: "De piedra granítica" },
];
