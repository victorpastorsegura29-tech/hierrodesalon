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
