// Cómo se cuelga el modelo de la realidad: del suelo, al pie de un mecanismo, o
// de la hoja impresa, pegada en la pared donde va ese mecanismo.
//
// Las dos formas parten de la misma terna: hacia la derecha de quien mira la
// pared, hacia arriba y hacia fuera de la pared. En el suelo, quien se pone de
// frente a la pared tiene el modelo ya casi girado: los visores lo dejan
// mirando hacia quien sujeta el móvil.

import sheet from "./hoja.json";
import type { Placer } from "../visor/datos";
import { rightOf, type CameraSpot } from "./referencias";

export type Mount = "floor" | "sheet";

/** Dónde se pega la hoja: con su centro en el sitio del mecanismo o, si ya está puesto, pegada a él por arriba (o por abajo, si no cabe). */
export type SheetPlace = "centre" | "beside";

/**
 * Hoja impresa: un A4 en vertical con el dibujo que busca la cámara. Las
 * medidas están en `hoja.json`, de donde también salen el PDF y la imagen
 * (`scripts/camara/hoja.cjs`).
 */
export const SHEET = { widthM: sheet.widthMm / 1000, heightM: sheet.heightMm / 1000 };

/** Del centro del dibujo a los bordes de arriba y de abajo del papel. */
const SHEET_ABOVE_M = (sheet.topMm + sheet.heightMm / 2) / 1000;
const SHEET_BELOW_M = sheet.paperHeightMm / 1000 - SHEET_ABOVE_M;

/** Medio alto de lo que ocupa cada mecanismo en la pared, con un poco de holgura. */
export function halfHeightM(symbol: CameraSpot["symbol"]): number {
  if (symbol === "panel") return 0.22;
  if (symbol === "ev") return 0.17;
  return 0.05;
}

export interface SheetSpot {
  /** Altura del centro del dibujo sobre el suelo. */
  heightM: number;
  /** Respecto al mecanismo. */
  side: "centre" | "above" | "below";
}

/** Dónde queda la hoja para un mecanismo, sin pasar del techo. */
export function sheetSpot(spot: Pick<CameraSpot, "symbol" | "heightM">, place: SheetPlace, ceilingM: number): SheetSpot {
  if (place === "centre") return { heightM: spot.heightM, side: "centre" };
  const above = spot.heightM + halfHeightM(spot.symbol) + SHEET_BELOW_M;
  if (above + SHEET_ABOVE_M <= ceilingM) return { heightM: above, side: "above" };
  return { heightM: spot.heightM - halfHeightM(spot.symbol) - SHEET_ABOVE_M, side: "below" };
}

export type Vec3 = readonly [number, number, number];

/** Paso del mundo del modelo a los ejes de la hoja o del suelo. */
export interface LocalFrame {
  /** Punto del mundo que queda en el origen. */
  origin: Vec3;
  /** Ejes X, Y y Z del sitio, en el mundo. */
  axes: readonly [Vec3, Vec3, Vec3];
}

/** `sheetHeightM`: altura del centro del dibujo si se coloca con la hoja; sin ella, el modelo va en el suelo. */
export function frameOf(spot: Pick<CameraSpot, "at" | "facing">, floor: Placer, sheetHeightM: number | null): LocalFrame {
  const right = rightOf(spot.facing);
  const x: Vec3 = [right.x, 0, -right.y];
  const out: Vec3 = [spot.facing.x, 0, -spot.facing.y];
  const origin: Vec3 = [floor.x(spot.at.x), floor.y(sheetHeightM ?? 0), floor.z(spot.at.y)];
  // La hoja: la Y sale del papel y la Z baja por él.
  return { origin, axes: sheetHeightM === null ? [x, [0, 1, 0], out] : [x, out, [0, -1, 0]] };
}

/** Pasa una lista de puntos (o de direcciones, sin mover el origen) a los ejes del sitio. */
export function toLocal(values: Float32Array, { origin, axes }: LocalFrame, directions = false): Float32Array {
  const result = new Float32Array(values.length);
  const [ox, oy, oz] = directions ? [0, 0, 0] : origin;
  for (let i = 0; i < values.length; i += 3) {
    const x = values[i] - ox;
    const y = values[i + 1] - oy;
    const z = values[i + 2] - oz;
    for (let axis = 0; axis < 3; axis++) result[i + axis] = x * axes[axis][0] + y * axes[axis][1] + z * axes[axis][2];
  }
  return result;
}
