// ITC-BT-25 · Puntos de utilización mínimos de cada estancia de una vivienda.
//
// Tabla 2 del REBT consolidado (BOE-A-2002-18099), redacción en vigor desde el
// 30-06-2015. Comprobada en boe.es el 21-12-2026.
// Solo se recogen los puntos que cuentan para los circuitos C1 (puntos de luz),
// C2 (tomas de uso general) y C5 (tomas de baño y de cuarto de cocina). Las
// tomas de C3, C4, C8, C9 y C10 dependen de los aparatos y no de la superficie.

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
