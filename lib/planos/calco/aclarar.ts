// Aclarar la foto de un papel: se quitan las sombras y el tono de la luz, para
// que el plano quede en negro sobre blanco y se calque bien.

import type { Picture } from "./imagen";

/** Lado de los cuadros en los que se mira lo claro que es el papel, en puntos. */
const CELL = 24;
/** Parte de los puntos de un cuadro que están por debajo del blanco del papel (el resto son líneas y letras). */
const PAPER_SHARE = 0.85;
/** Por debajo de esto no es papel blanco (una copia en azul, una pantalla en negro): se deja como está. */
const DARK_PAPER = 85;
/** Por encima de esto en todas partes ya está limpio: un escaneo, una captura o un PDF. */
const CLEAN_PAPER = 246;
/** De lo que queda, lo que pasa a blanco y a negro del todo. */
const [WHITE, BLACK] = [0.93, 0.22];

/** Aclara la imagen sin crear otra. Devuelve `false` si no hacía falta o no es papel. */
export function whiten(picture: Picture): boolean {
  const { width, height, data } = picture;
  const [columns, rows] = [Math.max(2, Math.ceil(width / CELL)), Math.max(2, Math.ceil(height / CELL))];
  const paper = [0, 1, 2].map(() => new Float32Array(columns * rows));
  const histogram = [0, 1, 2].map(() => new Uint32Array(256));
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [left, right] = [Math.floor((column * width) / columns), Math.floor(((column + 1) * width) / columns)];
      const [top, bottom] = [Math.floor((row * height) / rows), Math.floor(((row + 1) * height) / rows)];
      histogram.forEach((channel) => channel.fill(0));
      let count = 0;
      // Uno de cada dos puntos sobra para saber cómo es el papel.
      for (let y = top; y < bottom; y += 2) {
        for (let x = left; x < right; x += 2) {
          const at = (y * width + x) * 4;
          for (let channel = 0; channel < 3; channel++) histogram[channel][data[at + channel]]++;
          count++;
        }
      }
      for (let channel = 0; channel < 3; channel++) {
        let [value, below] = [0, 0];
        while (value < 255 && (below += histogram[channel][value]) < count * PAPER_SHARE) value++;
        paper[channel][row * columns + column] = value;
      }
    }
  }
  const middle = (list: Float32Array): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const usual = paper.map(middle);
  if (Math.max(...usual) < DARK_PAPER) return false;
  if (paper.every((channel) => channel.every((value) => value >= CLEAN_PAPER))) return false;
  const soft = paper.map((channel, index) => smooth(channel, columns, rows, usual[index]));

  for (let y = 0; y < height; y++) {
    const fromTop = Math.min(rows - 1.001, Math.max(0, ((y + 0.5) * rows) / height - 0.5));
    const row = Math.floor(fromTop);
    const down = fromTop - row;
    for (let x = 0, at = y * width * 4; x < width; x++, at += 4) {
      const fromLeft = Math.min(columns - 1.001, Math.max(0, ((x + 0.5) * columns) / width - 0.5));
      const column = Math.floor(fromLeft);
      const across = fromLeft - column;
      const cell = row * columns + column;
      for (let channel = 0; channel < 3; channel++) {
        const map = soft[channel];
        const white = (map[cell] * (1 - across) + map[cell + 1] * across) * (1 - down) + (map[cell + columns] * (1 - across) + map[cell + columns + 1] * across) * down;
        data[at + channel] = ((data[at + channel] / white - BLACK) / (WHITE - BLACK)) * 255;
      }
    }
  }
  return true;
}

/** Un cuadro que cae en una mancha negra (un muro relleno) no es papel: toma el valor de los de alrededor. */
function smooth(paper: Float32Array, columns: number, rows: number, usual: number): Float32Array {
  let map = paper.map((value) => Math.max(value, 1));
  // Primero, el más claro de alrededor; después, la media, para que no se noten los cuadros.
  const around = (merge: (values: number[]) => number): void => {
    const next = new Float32Array(map.length);
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const values: number[] = [];
        for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) for (let x = Math.max(0, column - 1); x <= Math.min(columns - 1, column + 1); x++) values.push(map[y * columns + x]);
        next[row * columns + column] = merge(values);
      }
    }
    map = next;
  };
  around((values) => Math.max(...values));
  around((values) => values.reduce((sum, value) => sum + value, 0) / values.length);
  around((values) => values.reduce((sum, value) => sum + value, 0) / values.length);
  return map.map((value) => Math.max(value, usual * 0.35));
}
