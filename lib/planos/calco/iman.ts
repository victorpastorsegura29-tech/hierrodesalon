// Imán de las paredes: al trazar sobre la foto de un plano, cada lado se pega a
// la línea que tiene cerca. Una pared se ve, desde dentro de la estancia, como
// el paso de claro a oscuro a lo largo de casi todo el lado; se busca dónde está
// ese paso, con más finura que el dedo.

import type { DrawnUnderlay } from "../dibujo/modelo";
import type { Gray } from "./imagen";

export interface Magnet {
  /**
   * Cara de la pared que hay cerca de `at` en la foto, en metros del plano, o
   * `null` si no se ve ninguna. `axis`: "x" para una pared vertical. `from` y
   * `to`: por dónde va, a lo largo. `inside`: hacia dónde queda la estancia.
   */
  near(axis: "x" | "y", at: number, from: number, to: number, inside: 1 | -1, reach: number): number | null;
}

/** Diferencia de claridad que ya no es ruido del papel ni de la cámara. */
const NOISE = 9;
/** Una línea muy negra no vale más que una bien marcada: cuenta más que sea larga. */
const STRONG = 100;
/** Lo que tiene que marcarse la línea, de media en todo el lado: una a lápiz en la mitad del lado ya llega. */
const MIN_MARK = 26;
/** Muestras a lo largo del lado: de sobra, y se calcula en cada movimiento del dedo. */
const SAMPLES = 260;
/** Se deja fuera la punta de cada lado, donde está la pared de la esquina. */
const CORNER_SHARE = 0.08;
/** Grueso de muro más grande que se espera: con dos líneas, vale la de dentro. */
const WALL_M = 0.42;
/** Parecido que tienen que tener las dos líneas de un muro. */
const TWIN = 0.62;

export function magnetOf(gray: Gray, underlay: Pick<DrawnUnderlay, "x" | "y" | "width" | "metersPerPixel">): Magnet {
  const metres = (underlay.metersPerPixel * underlay.width) / gray.width;
  return {
    near(axis, at, from, to, inside, reach) {
      const [origin, along] = axis === "x" ? [underlay.x, underlay.y] : [underlay.y, underlay.x];
      const found = nearestFace(gray, axis, (at - origin) / metres, (from - along) / metres, (to - along) / metres, inside, reach / metres, WALL_M / metres);
      return found === null ? null : origin + found * metres;
    },
  };
}

/** Lo mismo, en puntos de la imagen. La posición es la del borde entre dos puntos: 12 es la raya entre el 11 y el 12. */
function nearestFace(gray: Gray, axis: "x" | "y", at: number, from: number, to: number, inside: 1 | -1, reach: number, wall: number): number | null {
  const [across, along] = axis === "x" ? [gray.width, gray.height] : [gray.height, gray.width];
  const [step, next] = axis === "x" ? [1, gray.width] : [gray.width, 1];
  const trim = (to - from) * CORNER_SHARE;
  const [start, end] = [Math.max(0, Math.ceil(from + trim)), Math.min(along - 1, Math.floor(to - trim))];
  const [first, last] = [Math.max(1, Math.floor(at - reach) - 2), Math.min(across - 1, Math.ceil(at + reach) + 2)];
  if (end - start < 6 || last - first < 4) return null;

  const stride = Math.max(1, Math.floor((end - start) / SAMPLES));
  const marks = new Float32Array(last - first + 1);
  let count = 0;
  for (let line = start; line <= end; line += stride) {
    count++;
    let index = line * next + first * step;
    for (let position = first; position <= last; position++, index += step) {
      const rise = (gray.data[index] - gray.data[index - step]) * inside;
      if (rise > NOISE) marks[position - first] += Math.min(rise, STRONG);
    }
  }
  // Una línea algo torcida o borrosa se reparte entre puntos vecinos: se suman.
  const mark = (position: number): number => {
    const index = position - first;
    return ((marks[index - 1] ?? 0) + (marks[index] ?? 0) + (marks[index + 1] ?? 0)) / count;
  };
  const peaks: Array<{ position: number; mark: number }> = [];
  for (let position = first + 1; position < last; position++) {
    const here = mark(position);
    if (here >= MIN_MARK && here >= mark(position - 1) && here > mark(position + 1)) peaks.push({ position, mark: here });
  }
  const close = peaks.filter((peak) => Math.abs(peak.position - at) <= reach);
  if (close.length === 0) return null;
  const worth = (peak: { position: number; mark: number }): number => peak.mark * (1 - (0.45 * Math.abs(peak.position - at)) / reach);
  const best = close.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  // La otra cara del mismo muro, si queda hacia dentro.
  const twins = peaks.filter((peak) => (peak.position - best.position) * inside > 0 && Math.abs(peak.position - best.position) <= wall && Math.abs(peak.position - at) <= reach && peak.mark >= best.mark * TWIN);
  const chosen = twins.reduce((a, b) => ((b.position - a.position) * inside > 0 ? b : a), best);

  // El sitio exacto, entre puntos.
  let [sum, total] = [0, 0];
  for (let position = chosen.position - 2; position <= chosen.position + 2; position++) {
    const value = marks[position - first] ?? 0;
    sum += value * position;
    total += value;
  }
  return total > 0 ? sum / total : chosen.position;
}
