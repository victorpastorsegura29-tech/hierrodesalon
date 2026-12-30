// Números de pantalla, de siete rayas: los del aire acondicionado, el
// termostato o el radiador.

import { Shape, slab } from "./formas";

/** Qué rayas enciende cada cifra: arriba, arriba derecha, abajo derecha, abajo, abajo izquierda, arriba izquierda y la del medio. */
const LIT: Record<string, string> = { "0": "1111110", "1": "0110000", "2": "1101101", "3": "1111001", "4": "0110011", "5": "1011011", "6": "1011111", "7": "1110000", "8": "1111111", "9": "1111011" };

/** Un número centrado en el origen, a ras de z = 0. Admite el punto decimal y «°» al final. */
export function digits(text: string, height: number): Shape {
  const width = height * 0.52;
  const stroke = height * 0.12;
  const gap = height * 0.22;
  const shape = new Shape();
  const bar = (x: number, y: number, w: number, h: number) => shape.cap(slab(w, h, stroke * 0.35, { x, y }, 2)(0), 0);
  let left = 0;
  for (const letter of text) {
    if (letter === ".") {
      bar(left - gap + stroke * 0.95, -height / 2 + stroke / 2, stroke, stroke);
      left += stroke * 0.9;
      continue;
    }
    if (letter === "°") {
      const side = height * 0.2;
      shape.cap(slab(side, side, side / 2, { x: left + side / 2, y: height / 2 - side / 2 }, 5)(0), 0, { holes: [slab(side, side, side / 2, { x: left + side / 2, y: height / 2 - side / 2 }, 5)(stroke * 0.55)] });
      left += side + gap;
      continue;
    }
    const lit = LIT[letter];
    if (!lit) throw new RangeError(`Sin dibujo para «${letter}»`);
    const [x, top] = [left + width / 2, height / 2 - stroke / 2];
    const long = height / 2 - stroke * 1.12;
    const side = width / 2 - stroke / 2;
    const at = (height - stroke) / 4;
    const bars = [
      [x, top, width - stroke * 1.35, stroke],
      [x + side, at, stroke, long],
      [x + side, -at, stroke, long],
      [x, -top, width - stroke * 1.35, stroke],
      [x - side, -at, stroke, long],
      [x - side, at, stroke, long],
      [x, 0, width - stroke * 1.35, stroke],
    ] as const;
    bars.forEach((spot, order) => {
      if (lit[order] === "1") bar(spot[0], spot[1], spot[2], spot[3]);
    });
    left += width + gap;
  }
  return shape.shift(-(left - gap) / 2, 0);
}
