// Redondeo de importes a céntimos, el mismo para partidas, IVA, precios que
// salen de una compra y márgenes.

/**
 * Redondea a céntimos, con el medio céntimo hacia arriba. Los decimales de un
 * ordenador no son exactos (22,50 € · 21 % le da 4,72499999…, no 4,725), así
 * que antes se quita ese resto: si no, el IVA salía a 4,72 € en vez de 4,73 €.
 */
export function roundCents(value: number): number {
  return Math.round(Number((value * 100).toPrecision(13))) / 100;
}

/**
 * Decimales con los que enseñar un número para que cantidad por precio dé el
 * importe que sale al lado: 0,345 € no puede salir «0,35». Como poco `min`, y
 * hasta `max` si los tiene.
 */
export function shownDecimals(value: number, min = 2, max = 4): number {
  for (let decimals = min; decimals < max; decimals += 1) if (Math.abs(Number(value.toFixed(decimals)) - value) < 1e-9) return decimals;
  return max;
}
