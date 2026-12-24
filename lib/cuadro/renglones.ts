// Rótulos pequeños en varios renglones: cuánto ocupa un texto en el esquema del
// cuadro y por dónde partirlo para que quepa debajo de su salida. El texto de
// un SVG no salta de renglón solo, y medirlo en el navegador obligaría a
// dibujar dos veces.

/** Ancho de cada letra de Archivo (peso 500, al 85 %) con cuerpo 11, en px. Medido en la propia web. */
const WIDTHS: ReadonlyArray<readonly [letters: string, width: number]> = [
  [" ", 1.9],
  ["ijlí'", 2.4],
  ["IÍ.,ft;:!", 3],
  ["r/-·²", 3.3],
  ["º()\"", 3.9],
  ["–vyzs", 4.9],
  ["ckxç1J«»L7", 5.3],
  ["abdeghnñopquáéóúü0234568F9?", 5.6],
  ["T+Z", 6.2],
  ["VSEÉPYXAÁKB", 6.6],
  ["&RUÚÜCDNÑHw", 7.1],
  ["OÓQG", 7.5],
  ["mM…", 8.4],
  ["W%—", 9.3],
];
const WIDTH_OF = new Map(WIDTHS.flatMap(([letters, width]) => [...letters].map((letter) => [letter, width] as const)));

/** Ancho aproximado de un renglón, en px. */
export const captionWidth = (text: string): number => [...text].reduce((sum, letter) => sum + (WIDTH_OF.get(letter) ?? 6.6), 0);

const VOWEL = /[aeiouáéíóúü]/i;
/** Parejas de consonantes que no se separan. */
const PAIR = /^(?:[pbcgf][lr]|[dt]r|ch|ll|rr)$/i;

/** Sílabas de una palabra según las reglas del español (dos vocales seguidas no se separan nunca). */
export function syllables(word: string): string[] {
  const letters = [...word];
  const cuts: number[] = [];
  let vowel = -1;
  letters.forEach((letter, index) => {
    if (!VOWEL.test(letter)) return;
    const between = index - vowel - 1;
    if (vowel >= 0 && between > 0) {
      const joined = between > 1 && PAIR.test(letters[index - 2] + letters[index - 1]);
      cuts.push(index - (joined ? 2 : 1));
    }
    vowel = index;
  });
  const out: string[] = [];
  let from = 0;
  for (const cut of cuts) {
    out.push(letters.slice(from, cut).join(""));
    from = cut;
  }
  return [...out, letters.slice(from).join("")];
}

/** Trozos en los que se puede partir una palabra: nunca se deja menos de tres letras a un lado del guion. */
function pieces(word: string): string[] {
  const out: string[] = [];
  let left = "";
  for (const part of syllables(word)) {
    left += part;
    if (left.length >= 3) {
      out.push(left);
      left = "";
    }
  }
  if (left) {
    if (out.length) out[out.length - 1] += left;
    else out.push(left);
  }
  return out;
}

/** Lo que se puede estrechar un renglón sin que se note y lo que se admite antes de cortar el texto. */
const SQUEEZE = 1.08;
const HARD_SQUEEZE = 1.14;
/** Aire con el rótulo de al lado, en px: con menos, se prefiere un renglón más. */
const AIR = 4;

/** Trozo de una palabra; `starts` si es el primero. */
interface Part {
  part: string;
  starts: boolean;
}

/** Renglón con los trozos de `from` a `to`, con guion si se queda a mitad de una palabra. */
function lineOf(parts: readonly Part[], from: number, to: number): string {
  let line = "";
  for (let index = from; index < to; index++) line += (index > from && parts[index].starts ? " " : "") + parts[index].part;
  return to < parts.length && !parts[to].starts ? `${line}-` : line;
}

/** Los renglones que mejor quedan sin estrechar ninguno más de `squeeze`, o `null` si no cabe entero en `maxLines`. */
function bestLines(parts: readonly Part[], width: number, maxLines: number, squeeze: number): string[] | null {
  // best[n][to]: lo mejor que se puede hacer con los `to` primeros trozos en n renglones
  const best: Array<Array<{ cost: number; from: number } | null>> = [[{ cost: 0, from: 0 }, ...parts.map(() => null)]];
  for (let count = 1; count <= maxLines; count++) {
    best[count] = [null];
    for (let to = 1; to <= parts.length; to++) {
      let found: { cost: number; from: number } | null = null;
      for (let from = to - 1; from >= 0; from--) {
        const before = best[count - 1][from];
        const line = lineOf(parts, from, to);
        const wide = captionWidth(line);
        // Un trozo suelto que no cabe se deja: peor sería no ponerlo
        if (wide > width * squeeze && from < to - 1) break;
        if (!before) continue;
        const slack = Math.max(0, width - wide) / width;
        const last = to === parts.length;
        // Mejor sin guiones, sin apretar la letra y sin dejar un «de» colgando
        const hanging = !last && /(?:^|\s)[^\s]{1,2}$/.test(line);
        const tight = wide > width * squeeze ? 50 : wide > width ? 1.6 : wide > width - AIR ? 1.2 : 0;
        const cost = before.cost + 1 + (last ? 0 : slack * slack) + (line.endsWith("-") ? 4 : 0) + (hanging ? 1.5 : 0) + tight;
        if (!found || cost < found.cost) found = { cost, from };
      }
      best[count][to] = found;
    }
  }
  const ends = best.map((row, count) => ({ count, cost: count > 0 ? (row[parts.length]?.cost ?? Infinity) : Infinity }));
  const chosen = ends.reduce((a, b) => (b.cost < a.cost ? b : a));
  if (chosen.cost === Infinity) return null;
  const lines: string[] = [];
  for (let { count } = chosen, to = parts.length; count > 0; count--) {
    const { from } = best[count][to]!;
    lines.unshift(lineOf(parts, from, to));
    to = from;
  }
  return lines;
}

/**
 * Parte un rótulo en los renglones que quepan en `width`, con guiones solo si
 * hacen falta. Lo que no cabe en `maxLines` acaba en puntos suspensivos.
 */
export function wrapCaption(text: string, width: number, maxLines: number): string[] {
  const parts = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => pieces(word).map((part, index): Part => ({ part, starts: index === 0 })));
  if (parts.length === 0) return [];
  const whole = bestLines(parts, width, maxLines, SQUEEZE) ?? bestLines(parts, width, maxLines, HARD_SQUEEZE);
  if (whole) return whole;
  // No cabe entero: los renglones se llenan y el último se corta
  const lines: string[] = [];
  for (let from = 0; lines.length < maxLines; ) {
    let to = from + 1;
    while (to < parts.length && captionWidth(lineOf(parts, from, to + 1)) <= width) to++;
    lines.push(lineOf(parts, from, to));
    from = to;
  }
  let end = lines[maxLines - 1].replace(/-$/, "");
  while (end.length > 1 && captionWidth(`${end}…`) > width) end = end.slice(0, -1).trimEnd();
  lines[maxLines - 1] = `${end}…`;
  return lines;
}
