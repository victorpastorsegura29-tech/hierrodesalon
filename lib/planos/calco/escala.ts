// Escala del plano que se calca: de una o dos medidas conocidas, o de la escala
// que pone en el cajetín si es un PDF.

import type { Vec } from "../dibujo/geometria";

/** Una medida señalada sobre la imagen, en puntos, y lo que mide en la realidad, en metros. */
export interface KnownLength {
  a: Vec;
  b: Vec;
  metres: number;
}

/** Metros que mide un punto de la imagen, a lo ancho y a lo alto. */
export interface PixelSize {
  x: number;
  y: number;
}

/** Lo que pueden diferir las dos direcciones: más es que alguna medida está mal. */
const MAX_STRETCH = 1.3;
/** Una medida cuenta para un sentido si va sobre todo en él. */
const LEAN = 1.5;

export const pixelsOf = ({ a, b }: Pick<KnownLength, "a" | "b">): number => Math.hypot(b.x - a.x, b.y - a.y);

export function metresOf({ a, b }: Pick<KnownLength, "a" | "b">, size: PixelSize): number {
  return Math.hypot((b.x - a.x) * size.x, (b.y - a.y) * size.y);
}

/** Con una sola medida, los puntos son cuadrados. */
export function sizeFromOne(known: KnownLength): PixelSize | null {
  const pixels = pixelsOf(known);
  if (!(pixels > 1) || !(known.metres > 0)) return null;
  return { x: known.metres / pixels, y: known.metres / pixels };
}

/**
 * Con dos medidas en sentidos distintos se corrige lo que la foto haya quedado
 * estirada. `null`: las dos no cuadran entre sí.
 */
export function sizeFromTwo(first: KnownLength, second: KnownLength): PixelSize | null {
  const terms = ({ a, b, metres }: KnownLength) => ({ x: (b.x - a.x) ** 2, y: (b.y - a.y) ** 2, m: metres * metres });
  const [p, q] = [terms(first), terms(second)];
  if (!(first.metres > 0 && second.metres > 0) || pixelsOf(first) <= 1 || pixelsOf(second) <= 1) return null;
  if (!crossed(first, second)) return null;
  const determinant = p.x * q.y - q.x * p.y;
  const [x, y] = [(p.m * q.y - q.m * p.y) / determinant, (p.x * q.m - q.x * p.m) / determinant];
  if (!(x > 0 && y > 0)) return null;
  const size = { x: Math.sqrt(x), y: Math.sqrt(y) };
  const stretch = size.y / size.x;
  return stretch <= MAX_STRETCH && stretch >= 1 / MAX_STRETCH ? size : null;
}

/** `true` si una va a lo ancho y la otra a lo alto: solo así sirven las dos. */
export function crossed(first: Pick<KnownLength, "a" | "b">, second: Pick<KnownLength, "a" | "b">): boolean {
  const way = ({ a, b }: Pick<KnownLength, "a" | "b">): "wide" | "tall" | null => {
    const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
    return dx > dy * LEAN ? "wide" : dy > dx * LEAN ? "tall" : null;
  };
  const [one, two] = [way(first), way(second)];
  return one !== null && two !== null && one !== two;
}

/** Puntos de PDF en un metro de papel: 72 por pulgada. */
const POINTS_PER_METRE = 72 / 0.0254;

/** Escalas que se ven en los planos de vivienda. */
export const PLAN_SCALES = [20, 25, 50, 75, 100, 125, 200] as const;

/** Con la escala del cajetín, sabiendo cuántos puntos de la imagen hay en cada punto del PDF. */
export function sizeFromScale(scale: number, pixelsPerPoint: number): PixelSize {
  const metres = scale / (POINTS_PER_METRE * pixelsPerPoint);
  return { x: metres, y: metres };
}

/** Lo que puede medir una vivienda o un local entero, en metros: fuera de esto, la medida está mal puesta. */
const PLAN_SIDE = [1.5, 400] as const;

/** `null` si la imagen entera tiene un tamaño creíble; si no, qué pasa. */
export function sizeProblem(size: PixelSize, width: number, height: number): string | null {
  const side = Math.max(width * size.x, height * size.y);
  if (side < PLAN_SIDE[0]) return "Con esa medida el plano entero no llega a metro y medio. ¿Está en metros?";
  if (side > PLAN_SIDE[1]) return "Con esa medida el plano entero pasa de 400 m. ¿Está en metros?";
  return null;
}
