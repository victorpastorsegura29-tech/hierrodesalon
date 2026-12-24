// Texto en un lienzo: recortarlo o partirlo en renglones para que quepa.

/** Texto recortado con puntos suspensivos para que quepa. */
export function clipText(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) return text;
  let end = text.length;
  while (end > 1 && measure(`${text.slice(0, end).trimEnd()}…`) > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Parte un texto en como mucho `rows` renglones de `width`; lo que no cabe acaba en puntos suspensivos. */
export function wrapText(text: string, width: number, rows: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  let rest = text.trim().split(/\s+/);
  while (rest.length > 0 && lines.length < rows) {
    let count = 1;
    while (count < rest.length && measure(rest.slice(0, count + 1).join(" ")) <= width) count++;
    const last = lines.length === rows - 1;
    lines.push(clipText((last ? rest : rest.slice(0, count)).join(" "), width, measure));
    rest = rest.slice(count);
  }
  return lines;
}
