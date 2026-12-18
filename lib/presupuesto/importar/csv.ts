// Leer un CSV (o texto separado por tabuladores) de una tarifa. Excel en
// español los guarda con punto y coma; otros programas, con coma o tabulador.
// Se respetan las comillas (un campo puede llevar el separador o saltos de
// línea dentro, y "" es una comilla).

const SEPARATORS = [";", ",", "\t", "|"] as const;

/** Separador más probable: el que aparece el mismo número de veces (y más de cero) en más líneas del principio. */
export function guessSeparator(text: string): string {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "").slice(0, 30);
  let best: string = ";";
  let bestScore = -1;
  for (const separator of SEPARATORS) {
    const counts = lines.map((line) => countOutsideQuotes(line, separator));
    const frequent = mode(counts.filter((count) => count > 0));
    if (frequent === null) continue;
    const score = counts.filter((count) => count === frequent).length * 10 + frequent;
    if (score > bestScore) {
      bestScore = score;
      best = separator;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, separator: string): number {
  let count = 0;
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === separator && !quoted) count += 1;
  }
  return count;
}

function mode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

/** Filas y celdas de un CSV. Las filas vacías se quitan. */
export function parseCsv(text: string, separator = guessSeparator(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows.map((cells) => cells.map((value) => value.trim()));
}
