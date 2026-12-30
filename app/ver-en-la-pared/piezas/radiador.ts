// Emisor térmico: el radiador eléctrico de aluminio que se cuelga en la pared,
// con sus elementos y, a la derecha, la tapa con el mando.
//
// Medidas habituales (elementos de 80 mm, 57 cm de alto y 10 de fondo con el
// soporte), sin copiar ningún modelo. En milímetros, con el centro de la espalda
// en el origen.

import type { CameraMesh } from "@/lib/pared/usdz";
import { SKIN } from "./acabados";
import { digits } from "./cifras";
import { fillet, polygon, rounded, Shape, slab, type Pair } from "./formas";
import { MeshCollector } from "./mallas";

/** Ancho de cada elemento, de la tapa del mando y de la del otro lado. */
const ELEMENT = 80;
const CONTROL = 84;
const END = 22;
export const RADIATOR = { height: 572, depth: 101 } as const;
/** Lo que lo separan de la pared los soportes. */
const BACK = 26;
const FRONT = RADIATOR.depth;
const HALF = RADIATOR.height / 2;

export const radiatorWidth = (elements: number) => elements * ELEMENT + CONTROL + END;

/** Elemento visto de lado, en (alto, fondo): arriba se inclina, y por ahí sale el aire caliente. */
const ELEMENT_SIDE = fillet(
  [
    [-HALF, BACK + 6, 6],
    [HALF - 6, BACK + 6, 5],
    [HALF - 2, BACK + 24, 7],
    [HALF - 46, FRONT, 26],
    [-HALF, FRONT, 9],
  ],
  5,
);
/** Las tapas de los lados, un poco más altas y con los cantos más vivos. */
const COVER_SIDE = fillet(
  [
    [-HALF, BACK, 5],
    [HALF, BACK, 5],
    [HALF, FRONT - 26, 26],
    [HALF - 30, FRONT + 1.5, 26],
    [-HALF, FRONT + 1.5, 9],
  ],
  6,
);

/** Un trozo macizo de `x0` a `x1` con ese perfil de lado, con los dos cantos redondeados. */
function block(side: readonly Pair[], x0: number, x1: number, round: number): Shape {
  const outline = polygon(side);
  const [middle, half] = [(x0 + x1) / 2, (x1 - x0) / 2];
  return new Shape()
    .sweep(outline, [[0, 0], ...rounded([0, half - round], [round, half], "up", 5)])
    .cap(outline(round), half)
    .toSide()
    .mirror()
    .shift(middle, 0);
}

/** `elements`: de 4 a 14, según la potencia. */
export function radiatorMeshes(elements: number): Promise<CameraMesh[]> {
  const out = new MeshCollector();
  const width = radiatorWidth(elements);
  const left = -width / 2;
  const first = left + END;
  /** Por debajo y contra la pared llega menos luz. */
  const shade = (_x: number, y: number, z: number) => Math.min(1, 0.5 + (z - BACK) / 60) * (y < -HALF + 4 ? 0.8 : 1);

  const gap = 1.1;
  const aluminium = { ...SKIN.white, rough: 0.5 };
  for (let at = 0; at < elements; at++) {
    const x0 = first + at * ELEMENT;
    const [a, b] = [x0 + gap, x0 + ELEMENT - gap];
    out.shape(block(ELEMENT_SIDE, a, b, 7), aluminium, {
      // Entre elemento y elemento, casi negro
      shade: (x, y, z) => shade(x, y, z) * (0.42 + 0.58 * Math.min(1, Math.min(x - a, b - x) / 5)),
    });
    // La salida de aire: dos ranuras en lo inclinado de arriba
    const middle = (a + b) / 2;
    for (const y of [-9, 9]) out.shape(new Shape().cap(slab(ELEMENT - 26, 8.5, 4, {}, 4)(0), 0).shift(0, y).turn("x", -60.5).shift(middle, HALF - 21, FRONT - 28.6), SKIN.hole);
  }
  // Relleno oscuro, para que por las juntas no se vea la pared
  const half = (elements * ELEMENT) / 2;
  out.shape(new Shape().sweep(polygon(ELEMENT_SIDE), [[9, -half], [9, half]]).toSide().shift(first + half, 0), SKIN.dark);

  // Tapas: la de la izquierda y la del mando
  out.shape(block(COVER_SIDE, left, first - gap / 2, 5), SKIN.white, { shade });
  const [c0, c1] = [first + elements * ELEMENT + gap / 2, width / 2];
  out.shape(block(COVER_SIDE, c0, c1, 5), SKIN.white, { shade });

  // El mando: pantalla con la temperatura y tres teclas
  const middle = (c0 + c1) / 2;
  const face = FRONT + 1.5;
  const put = (shape: Shape) => shape.shift(middle, HALF - 98);
  out.shape(put(new Shape().solid(slab(56, 88, 7, {}, 6), face - 0.5, face + 1.1, 0.8)), SKIN.black);
  out.shape(put(new Shape().cap(slab(46, 34, 3, { y: 20 }, 4)(0), face + 1.16)), { color: "#a9c7c4", rough: 0.7, glow: 0.55 });
  out.shape(put(digits("21.0°", 15).shift(0, 20, face + 1.24)), SKIN.dark);
  for (const [x, up] of [
    [-16, -1],
    [16, 1],
  ] as const) {
    out.shape(put(new Shape().solid(slab(13, 13, 6.4, { x, y: -13 }, 6), face + 1, face + 2, 0.5)), { color: "#3a3d3f", rough: 0.6 });
    out.shape(put(new Shape().triangle([x - 3 * up, -13 - up * 1.8, face + 2.06], [x + 3 * up, -13 - up * 1.8, face + 2.06], [x, -13 + up * 2.6, face + 2.06])), SKIN.ceramic);
  }
  out.shape(put(new Shape().solid(slab(22, 9, 4.4, { y: -32 }, 6), face + 1, face + 2, 0.5)), { color: "#3a3d3f", rough: 0.6 });

  // Los soportes, que asoman por detrás: dos arriba y dos abajo
  for (const x of [first + ELEMENT * 0.5, first + (elements - 0.5) * ELEMENT]) for (const y of [-HALF + 90, HALF - 110]) out.shape(new Shape().solid(slab(34, 44, 3, { x, y }), 0, BACK + 7, 1), SKIN.zinc);
  return out.done();
}
