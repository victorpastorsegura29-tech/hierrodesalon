// Mecanismos de empotrar para verlos con la cámara: enchufes, la base de la
// cocina, interruptores y tomas, uno o varios en el mismo marco.
//
// Las medidas son las habituales de los mecanismos de caja universal (71 mm de
// centro a centro), sin copiar ninguna serie ni marca. En milímetros, con el
// centro del marco en el origen y la espalda en la pared.

import type { CameraMesh } from "@/lib/pared/usdz";
import type { FinishKey, MechanismKind } from "@/lib/pared/catalogo";
import { FINISH_SKINS, SKIN, type Skin } from "./acabados";
import { disc, polygon, rounded, Shape, slab, type Outline, type Pair } from "./formas";
import { MeshCollector } from "./mallas";

/** De centro a centro de dos mecanismos juntos. */
const PITCH = 71;
/** Hueco del marco para cada mecanismo y borde alrededor. */
const WINDOW = 55;
const BORDER = 14.5;
/** Lo que salen de la pared el marco y la tapa de cada mecanismo. */
const FRAME_FRONT = 9.4;
const COVER_FRONT = 10.8;
/** Rendija entre el marco y la tapa. */
const GAP = 0.5;
/** Fondo de los huecos: casi en la pared. */
const FLOOR = 0.7;

/** Ancho y alto del marco, para saber cuánto ocupa. */
export const frameSize = (count: number) => ({ width: WINDOW + BORDER * 2 + PITCH * (count - 1), height: WINDOW + BORDER * 2 });
const centreOf = (at: number, count: number) => (at - (count - 1) / 2) * PITCH;

/** Marco de uno o varios huecos: por delante y, aparte, las paredes de los huecos, a las que casi no llega luz. */
function frame(count: number): { front: Shape; walls: Shape } {
  const { width, height } = frameSize(count);
  const outer = slab(width, height, 5);
  const round = 2.8;
  const holes = Array.from({ length: count }, (_, at) => slab(WINDOW, WINDOW, 1.8, { x: centreOf(at, count) }));
  const front = new Shape().sweep(outer, [[0.7, 0], [0, 0.8], ...rounded([0, FRAME_FRONT - round], [round, FRAME_FRONT], "up", 5)]);
  front.cap(outer(round), FRAME_FRONT, { holes: holes.map((hole) => hole(-0.6)) });
  const walls = new Shape();
  for (const hole of holes) walls.sweep(hole, [...rounded([-0.6, FRAME_FRONT], [0, FRAME_FRONT - 0.6], "in", 2), [0, FRAME_FRONT - 2.5], [0, 1.2]]);
  return { front, walls };
}

/** Tapa de un mecanismo, con los agujeros que lleve. */
function cover(put: Put, key: Skin, holes: readonly Outline[] = [], bite = 0.7) {
  const side = WINDOW - GAP * 2;
  const outer = slab(side, side, 1.6);
  const round = 1.1;
  const shape = new Shape().sweep(outer, [[0, 1.6], [0, FRAME_FRONT - 1.6], ...rounded([0, COVER_FRONT - round], [round, COVER_FRONT], "up", 3)]);
  put(shape.cap(outer(round), COVER_FRONT, { holes: holes.map((hole) => hole(-bite)) }), key, { shade: inGap });
}

/** Paredes de un hueco, del borde matado al fondo. */
const well = (outline: Outline, floor: number, bite = 0.7) => new Shape().sweep(outline, [...rounded([-bite, COVER_FRONT], [0, COVER_FRONT - bite], "in", 3), [0, (COVER_FRONT + floor) / 2], [0, floor]]);

/** En un hueco llega menos luz cuanto más hondo. */
const deeper = (from: number, floor: number, least: number) => (_x: number, _y: number, z: number) => 1 - (1 - least) * Math.min(1, Math.max(0, (from - z) / (from - floor)));

/** En la rendija entre la tapa y el marco no entra luz. */
const inGap = (_x: number, _y: number, z: number) => 0.3 + 0.7 * Math.min(1, Math.max(0, (z - FRAME_FRONT + 1.4) / 1.6));

type Put = (shape: Shape, skin: Skin, look?: Parameters<MeshCollector["shape"]>[2]) => void;

/** Radio del hueco redondo de un enchufe y las dos muescas de los lados, que guían la clavija. */
const ROUND = 20.2;
const NOTCH = { half: 4.2, reach: 22.8 };

function socketOutline(): Outline {
  const edge = Math.asin(NOTCH.half / ROUND);
  const arc = (from: number, to: number, steps = 26): Pair[] =>
    Array.from({ length: steps + 1 }, (_, step) => {
      const angle = from + ((to - from) * step) / steps;
      return [Math.cos(angle) * ROUND, Math.sin(angle) * ROUND];
    });
  return polygon([[NOTCH.reach, -NOTCH.half], [NOTCH.reach, NOTCH.half], ...arc(edge, Math.PI - edge), [-NOTCH.reach, NOTCH.half], [-NOTCH.reach, -NOTCH.half], ...arc(Math.PI + edge, Math.PI * 2 - edge)]);
}

/** Base de 16 A con toma de tierra lateral: la de toda la vida. */
function socket(put: Put, key: Skin) {
  const outline = socketOutline();
  cover(put, key, [outline]);
  put(well(outline, FLOOR), key, { shade: deeper(COVER_FRONT - 1, FLOOR, 0.42) });
  // Fondo: más oscuro junto a las paredes. Las muescas, aparte.
  const rim = ROUND + 0.2;
  put(new Shape().lathe([[rim, FLOOR], [15.5, FLOOR], [9, FLOOR], [0, FLOOR]]), key, { shade: (x, y) => 0.42 + 0.3 * Math.min(1, Math.max(0, rim - Math.hypot(x, y)) / 11) });
  put(new Shape().cap([[-NOTCH.reach, -NOTCH.half], [-ROUND + 1, -NOTCH.half], [-ROUND + 1, NOTCH.half], [-NOTCH.reach, NOTCH.half]], FLOOR - 0.05).mirror(), key, { shade: () => 0.42 });
  // Alvéolos, con su embocadura
  for (const x of [-9.5, 9.5]) {
    put(new Shape().lathe([[3.7, FLOOR + 0.02], [3.4, FLOOR + 0.25], [2.8, FLOOR + 0.1]], { x }, 24), key, { shade: () => 0.62 });
    put(new Shape().cap(disc(2.85, { x }, 24)(0), FLOOR + 0.12), SKIN.hole);
  }
  // Tornillo del centro
  put(new Shape().lathe([[3.3, FLOOR], [3.3, FLOOR + 0.9], [2.9, FLOOR + 1.25], [0, FLOOR + 1.35]], {}, 24), SKIN.zinc);
  put(new Shape().solid(slab(4.4, 0.8, 0.2, {}, 1), FLOOR + 1.2, FLOOR + 1.42, 0).add(new Shape().solid(slab(0.8, 4.4, 0.2, {}, 1), FLOOR + 1.2, FLOOR + 1.42, 0)), SKIN.dark);
  // Contactos de tierra: dos flejes, arriba y abajo, que salen de su ranura hacia el centro
  const strip = slab(5.4, 9.6, 0.4, {}, 6);
  const clip = new Shape().sweep(strip, [[0, -0.4], [0, 0.2], [0.25, 0.45]]).cap(strip(0.25), 0.45);
  const wall = ROUND - 0.3;
  for (const up of [1, -1] as const) {
    put(new Shape().quad([-3.4 * up, up * wall, FLOOR], [3.4 * up, up * wall, FLOOR], [3.4 * up, up * wall, 9.7], [-3.4 * up, up * wall, 9.7]), SKIN.hole);
    const bend = new Shape().add(clip).map(([x, y, z]) => {
      const share = (y + 4.8) / 9.6;
      const belly = Math.sin(Math.min(1, share * 1.06) * Math.PI) ** 0.8 * 3.9;
      return [up * x, up * (wall - 0.2 - belly - z), FLOOR + 0.3 + share * 8.9] as const;
    });
    put(bend, SKIN.steel, { crease: 60 });
  }
}

/** Base de 25 A de la cocina: tres clavijas planas en fila y el hueco con dos guías arriba. */
function cooker(put: Put, key: Skin) {
  // El hueco se abre hacia abajo, por donde sale el cable de la clavija.
  const outline = polygon([...slab(46, 33, 6, { y: 1.5 }, 5)(0)]);
  cover(put, key, [outline]);
  put(well(outline, FLOOR), key, { shade: deeper(COVER_FRONT - 1, FLOOR, 0.44) });
  put(
    new Shape().sweep(outline, [[0, FLOOR], [5, FLOOR], [11, FLOOR]]).cap(outline(11), FLOOR),
    key,
    { shade: (x, y) => 0.44 + 0.3 * Math.min(1, Math.max(0, Math.min(23 - Math.abs(x), 16.5 - Math.abs(y - 1.5))) / 11) },
  );
  for (const x of [-7, 7]) put(new Shape().solid(slab(4, 9.5, 1.4, { x, y: 13.6 }, 3), FLOOR, COVER_FRONT - 1.6, 0.6), key);
  for (const x of [-14, 0, 14]) {
    put(new Shape().sweep(slab(5.2, 10.6, 0.9, { x, y: -3.4 }, 2), [[0, FLOOR], [0.35, FLOOR + 0.5], [0.9, FLOOR + 0.3]]), key, { shade: () => 0.72 });
    put(new Shape().cap(slab(3.5, 8.9, 0.4, { x, y: -3.4 }, 2)(0), FLOOR + 0.32), SKIN.hole);
  }
}

/** Tecla de interruptor, basculada como cuando está encendida. `share`: parte del ancho que ocupa. */
function rocker(x: number, width: number, tilt: number): Shape {
  const side = WINDOW - GAP * 2;
  return new Shape().solid(slab(width, side, 1.4, { x }), 1.6, COVER_FRONT + 0.5, 1.2, 4).turn("x", tilt, [0, 0, COVER_FRONT - 5]);
}

/** Boca de coaxial: el hueco, el cuerpo metálico y el vivo. `pin`: macho (televisión) o hembra roscada (satélite). */
function coaxial(put: Put, x: number, y: number, pin: boolean) {
  const at = { x, y };
  put(new Shape().cap(disc(7.4, at, 30)(0), FLOOR), SKIN.hole);
  const top = COVER_FRONT - (pin ? 1.4 : 0.2);
  put(new Shape().lathe([[4.9, FLOOR], [4.9, top - 0.4], [4.5, top], [4, top], [4, FLOOR + 3]], at, 30), SKIN.steel);
  if (pin) put(new Shape().lathe([[1.1, FLOOR + 2], [1.1, top - 1.6], [0, top - 0.6]], at, 14), SKIN.steel);
  else {
    // La rosca, y el aislante blanco con su agujero
    for (let turn = 0; turn < 5; turn++) put(new Shape().lathe([[4.88, 3 + turn * 1.5], [5.25, 3.4 + turn * 1.5], [4.88, 3.8 + turn * 1.5]], at, 30), SKIN.steel, { crease: 70 });
    put(new Shape().lathe([[4.05, top - 0.8], [0.7, top - 0.8]], at, 24), SKIN.ceramic);
    put(new Shape().cap(disc(0.75, at, 12)(0), top - 0.85), SKIN.hole);
  }
}

function coaxialPlate(put: Put, key: Skin, spots: ReadonlyArray<{ x: number; pin: boolean }>) {
  const holes = spots.map(({ x }) => disc(7.4, { x, y: -1 }, 40));
  cover(put, key, holes);
  for (const hole of holes) put(well(hole, FLOOR), key, { shade: deeper(COVER_FRONT - 1, FLOOR, 0.35) });
  for (const { x, pin } of spots) coaxial(put, x, -1, pin);
}

/** Dos conectores RJ45, cada uno en su ventana. */
function data(put: Put, key: Skin) {
  const windows = [-12.4, 12.4].map((x) => slab(18.6, 19.6, 0.9, { x, y: -1.5 }, 3));
  cover(put, key, windows, 0.5);
  const inner = COVER_FRONT - 2.4;
  [-12.4, 12.4].forEach((x, at) => {
    put(well(windows[at], inner, 0.5), key, { shade: deeper(COVER_FRONT, inner, 0.7) });
    // Frente del conector con su boca: el hueco del cable y, debajo, el de la pestaña
    const y = -0.6;
    const mouth = polygon([[x - 6, y + 4.4], [x - 6, y - 2.6], [x - 3.2, y - 2.6], [x - 3.2, y - 4.5], [x - 1.7, y - 4.5], [x - 1.7, y - 6], [x + 1.7, y - 6], [x + 1.7, y - 4.5], [x + 3.2, y - 4.5], [x + 3.2, y - 2.6], [x + 6, y - 2.6], [x + 6, y + 4.4]]);
    put(new Shape().cap(windows[at](0), inner, { holes: [mouth(0)] }), key, { shade: () => 0.86 });
    put(new Shape().sweep(mouth, [[0, inner], [0, FLOOR]]), SKIN.dark);
    put(new Shape().cap(mouth(0), FLOOR + 0.1), SKIN.hole);
    // Los ocho contactos, en el lado de arriba
    const pins = new Shape();
    for (let pin = 0; pin < 8; pin++) {
      const left = x + (pin - 3.5) * 1.02 - 0.24;
      pins.quad([left, y + 4.3, inner - 0.8], [left, y + 1.6, inner - 5.4], [left + 0.48, y + 1.6, inner - 5.4], [left + 0.48, y + 4.3, inner - 0.8]);
    }
    put(pins, SKIN.gold);
    // Portaetiquetas, encima
    put(new Shape().solid(slab(15, 4.6, 0.6, { x, y: 15.4 }, 2), COVER_FRONT - 0.2, COVER_FRONT + 0.4, 0.3, 2), key);
  });
}

/** Adaptador de fibra SC/APC: verde, como el de la roseta de casa. */
function fibre(put: Put, key: Skin) {
  const [w, h] = [13.4, 10];
  const window = slab(w + 1, h + 1, 0.6, { y: -2 }, 2);
  cover(put, key, [window], 0.5);
  put(well(window, FLOOR, 0.5), key, { shade: deeper(COVER_FRONT, FLOOR, 0.4) });
  put(new Shape().cap(window(0), FLOOR), SKIN.hole);
  const body = slab(w, h, 0.7, { y: -2 }, 2);
  const mouth = slab(9.2, 7.6, 0.3, { y: -2 }, 1);
  const top = COVER_FRONT + 2.2;
  put(new Shape().sweep(body, [[0, FLOOR], ...rounded([0, top - 0.5], [0.5, top], "up", 2)]).cap(body(0.5), top, { holes: [mouth(0)] }).sweep(mouth, [[0, top], [0, 2]]), SKIN.fibre);
  put(new Shape().cap(mouth(0), 2.1), SKIN.hole);
  put(new Shape().lathe([[1.9, 2], [1.9, top - 2.4], [1.45, top - 2], [1.2, top - 2], [1.2, 4]], { y: -2 }, 20), SKIN.ceramic);
}

const DRAW: Record<MechanismKind, (put: Put, key: Skin) => void> = {
  socket,
  cooker,
  switch: (put, key) => put(rocker(0, WINDOW - GAP * 2, 2.4), key, { shade: inGap }),
  doubleSwitch: (put, key) => {
    const width = (WINDOW - GAP * 3) / 2;
    for (const side of [-1, 1]) put(rocker((side * (width + GAP)) / 2, width, side * 2.4), key, { shade: inGap });
  },
  tv: (put, key) => coaxialPlate(put, key, [{ x: -13.5, pin: true }, { x: 13.5, pin: false }]),
  coax: (put, key) => coaxialPlate(put, key, [{ x: 0, pin: false }]),
  data,
  fibre,
};

/** Un marco con sus mecanismos, de izquierda a derecha. */
export function mechanismMeshes(kinds: readonly MechanismKind[], finish: FinishKey): Promise<CameraMesh[]> {
  const out = new MeshCollector();
  const { plate, key } = FINISH_SKINS[finish];
  const { front, walls } = frame(kinds.length);
  out.shape(front, plate).shape(walls, plate, { shade: (_x, _y, z) => 0.22 + 0.78 * Math.min(1, Math.max(0, (z - FRAME_FRONT + 2) / 2)) });
  kinds.forEach((kind, at) => {
    const x = centreOf(at, kinds.length);
    // Por la rendija se ve el soporte de detrás. Pasa de largo por debajo del marco: mirando de lado se vería la pared.
    out.shape(new Shape().cap(slab(WINDOW + 5, WINDOW + 5, 1.8, { x })(0), FLOOR - 0.2), SKIN.dark);
    DRAW[kind]((shape, skin, { shade, ...look } = {}) => out.shape(shape.shift(x, 0), skin, { ...look, ...(shade ? { shade: (px, py, pz) => shade(px - x, py, pz) } : {}) }), key);
  });
  return out.done();
}
