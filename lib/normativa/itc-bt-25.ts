// ITC-BT-25 · Puntos de utilización mínimos de cada estancia de una vivienda.
//
// Tabla 2 del REBT consolidado (BOE-A-2002-18099), redacción en vigor desde el
// 30-06-2015. Comprobada en boe.es el 21-12-2026.
// `roomMinimum` recoge los puntos que cuentan para los circuitos C1 (puntos de
// luz), C2 (tomas de uso general) y C5 (tomas de baño y de cuarto de cocina).
// Aparte van los interruptores y las tomas de los aparatos (C3, C4) y del clima
// (C8, C9), que comprueba el plano dibujado. Las notas de la tabla y su lectura
// se contrastaron el 24-12-2026 con la GUÍA-BT-25 (edición jul-12, revisión 2).

/** Estancias de la tabla 2. */
export type DwellingRoomKind = "hall" | "living" | "bedroom" | "bathroom" | "corridor" | "kitchen" | "terrace" | "garage";

export const DWELLING_ROOM_NAMES: Record<DwellingRoomKind, string> = {
  hall: "Vestíbulo",
  living: "Salón o sala de estar",
  bedroom: "Dormitorio",
  bathroom: "Baño",
  corridor: "Pasillo o distribuidor",
  kitchen: "Cocina",
  terrace: "Terraza o vestidor",
  garage: "Garaje unifamiliar u otros",
};

/** En los pasillos la tabla mide la longitud (m); en el resto, la superficie (m²). */
export function roomMeasuresLength(kind: DwellingRoomKind): boolean {
  return kind === "corridor";
}

export interface RoomMinimum {
  /** Puntos de luz (C1). */
  light: number;
  /** Tomas de uso general de 16 A (C2). */
  general: number;
  /** Tomas de 16 A de baño o de encima del plano de trabajo de la cocina (C5). */
  wet: number;
}

/** Superficie por encima de la cual la tabla pide dos puntos en lugar de uno, en m². */
export const ROOM_TWO_POINTS_ABOVE_M2 = 10;
/** Salón y dormitorios: una toma de uso general por cada tantos m², redondeando hacia arriba. */
export const LIVING_M2_PER_SOCKET = 6;
/** Salón y dormitorios: tomas de uso general como mínimo. */
export const LIVING_MIN_SOCKETS = 3;
/** Pasillos: un punto de luz por cada tantos metros de longitud. */
export const CORRIDOR_M_PER_LIGHT = 5;
/** Pasillos: hasta esta longitud, una toma; por encima, dos. */
export const CORRIDOR_ONE_SOCKET_UP_TO_M = 5;

/**
 * Puntos mínimos de una estancia según la tabla 2. `size` es la superficie en
 * m² o, en pasillos, la longitud en m.
 */
export function roomMinimum(kind: DwellingRoomKind, size: number): RoomMinimum {
  const twoIfLarge = size > ROOM_TWO_POINTS_ABOVE_M2 ? 2 : 1;
  switch (kind) {
    case "hall":
      return { light: 1, general: 1, wet: 0 };
    case "living":
    case "bedroom":
      return { light: twoIfLarge, general: Math.max(LIVING_MIN_SOCKETS, Math.ceil(size / LIVING_M2_PER_SOCKET)), wet: 0 };
    case "bathroom":
      return { light: 1, general: 0, wet: 1 };
    case "corridor":
      return { light: Math.max(1, Math.ceil(size / CORRIDOR_M_PER_LIGHT)), general: size > CORRIDOR_ONE_SOCKET_UP_TO_M ? 2 : 1, wet: 0 };
    case "kitchen":
      // Dos de uso general (extractor y frigorífico) y tres encima del plano de trabajo
      return { light: twoIfLarge, general: 2, wet: 3 };
    case "terrace":
      return { light: twoIfLarge, general: 0, wet: 0 };
    case "garage":
      return { light: twoIfLarge, general: twoIfLarge, wet: 0 };
  }
}

/** Acceso a la vivienda: pulsadores de timbre (no cuentan como punto de utilización del C1). */
export const ENTRANCE_BELLS = 1;

/** Cocina: tomas de 25 A para la cocina y el horno (C3). */
export const KITCHEN_COOKER_SOCKETS = 1;
/**
 * Cocina: tomas para lavadora, lavavajillas y termo (C4). La ubicación es
 * orientativa: la lavadora puede ir en otra dependencia (GUÍA-BT-25, tabla 2).
 */
export const KITCHEN_WASHER_SOCKETS = 3;
/** Cocina: las bases del plano de trabajo van a más de esto del fregadero y de la encimera de cocción, en metros (tabla 2, nota 2). */
export const WORKTOP_SOCKET_CLEARANCE_M = 0.5;

/**
 * Interruptores de una estancia: uno por cada punto de luz, y en los pasillos
 * uno en cada acceso. Conmutadores, cruzamientos y telerruptores cuentan como
 * interruptores (GUÍA-BT-25).
 */
export function switchMinimum(kind: DwellingRoomKind, size: number, accesses: number): number {
  return kind === "corridor" ? Math.max(1, accesses) : roomMinimum(kind, size).light;
}

/** Tomas de calefacción (C8) y de aire acondicionado (C9) de una estancia cuando se prevén. */
export function climateMinimum(kind: DwellingRoomKind, size: number): { heating: number; airConditioning: number } {
  switch (kind) {
    case "living":
      return { heating: size > ROOM_TWO_POINTS_ABOVE_M2 ? 2 : 1, airConditioning: size > ROOM_TWO_POINTS_ABOVE_M2 ? 2 : 1 };
    case "bedroom":
      return { heating: 1, airConditioning: 1 };
    case "bathroom":
    case "corridor":
    case "kitchen":
      return { heating: 1, airConditioning: 0 };
    default:
      return { heating: 0, airConditioning: 0 };
  }
}

/** Estancias en las que no puede ir el cuadro de la vivienda: va junto a la puerta de entrada (ITC-BT-17, apdo. 1.1). */
export const PANEL_FORBIDDEN_ROOMS: ReadonlyArray<DwellingRoomKind> = ["bedroom", "bathroom"];
