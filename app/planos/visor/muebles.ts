// Muebles y aparatos del modelo 3D: de la lista de `mobiliario.ts` a cajas y
// cilindros con su color y su acabado.
//
// Van en tonos apagados, como en una maqueta: lo que manda en el modelo son los
// tubos y los mecanismos. Ninguno lleva lámparas, enchufes ni botones de pared,
// para que no parezca que el plano los trae.
//
// Medidas propias de cada mueble: X a lo ancho, Y desde su base hacia arriba y
// Z hacia donde mira, con el centro de su huella en el origen.

import type { Light } from "@/lib/planos/luz";
import { TV, type FurniturePiece } from "@/lib/planos/mobiliario";
import { Assembly, type InstanceKind, type InstanceLook, type InstanceSet } from "./piezas";

/** De qué está hecha cada parte: brillo, veta, tejido y reflejo los pinta `materiales.ts`. */
export const FINISH = { matt: 0, wood: 1, fabric: 2, metal: 3, gloss: 4, leaf: 5, mirror: 6 } as const;

const TONE = {
  white: "#f3f2ee",
  lacquer: "#e6e4dd",
  kitchen: "#aeb8ae",
  stone: "#dedbd3",
  plinth: "#59605c",
  gap: "#2f3532",
  oak: "#cba97c",
  walnut: "#8d6a4b",
  steel: "#c9ced1",
  steelDark: "#8f979c",
  black: "#1d2227",
  ring: "#59626a",
  ceramic: "#f7f8f7",
  wet: "#dfe6e8",
  linen: "#f0ede6",
  mirror: "#dfe7ea",
  soil: "#4a3d31",
  pot: "#d9d2c5",
  leaf: "#6f8f69",
  leafDark: "#567553",
  tyre: "#2a2e31",
} as const;

/** Telas de cada estancia, para que dos dormitorios no salgan calcados: cuerpo, cojines y manta. */
const FABRICS = [
  { body: "#b9b4a9", cushion: "#cac5ba", accent: "#8a9a97", rug: "#d8d2c5", border: "#b7af9f" },
  { body: "#a3aaab", cushion: "#b7bdbd", accent: "#b99a7c", rug: "#d3d5d1", border: "#a9afac" },
  { body: "#b5a898", cushion: "#c8bcae", accent: "#7f8c93", rug: "#dbd6cc", border: "#b3a794" },
] as const;

/** El mismo color más oscuro: la junta entre dos puertas o dos cajones, que de lejos no puede parecer una raya negra. */
const dim = (color: string, by: number): string => `#${[1, 3, 5].map((at) => Math.round(parseInt(color.slice(at, at + 2), 16) * by).toString(16).padStart(2, "0")).join("")}`;

/** Paredes, planos y luz de alrededor que hacen falta para dibujar una pieza. */
export interface FurnitureSpot {
  /** Sitio de su base en el mundo. */
  x: number;
  y: number;
  z: number;
  floorIndex: number;
  light: Light;
  /** Si a ese lado (−1 o 1 a lo ancho) sigue la estancia; si no, hay una pared. */
  open: (side: -1 | 1) => boolean;
  /** Fregaderos de una encimera: dónde va cada hueco a lo ancho de ella. */
  holes?: number[];
}

type Look = Partial<InstanceLook> & { finish?: number; bevel?: number };

/** Partes de un mueble. La altura de cada una se mide desde abajo. */
class Parts {
  constructor(
    private instances: InstanceSet,
    private piece: FurniturePiece,
    private spot: FurnitureSpot,
    private turn = 0,
    private from: [number, number, number] = [0, 0, 0],
  ) {
    const { facing, room } = piece;
    const rotY = Math.atan2(facing.x, -facing.y);
    const base = new Assembly(instances, spot.x, spot.y, spot.z, rotY, spot.floorIndex, {});
    const [x, y, z] = base.at(...from);
    this.group = new Assembly(instances, x, y, z, rotY + turn, spot.floorIndex, { light: spot.light, room });
  }
  private group: Assembly;

  private part(kind: InstanceKind, x: number, y: number, z: number, w: number, h: number, d: number, color: string, look: Look) {
    const { finish = FINISH.matt, bevel = 0.004, ...rest } = look;
    // En los muebles, el canal es el acabado, el símbolo es la altura sobre el suelo y la opacidad, lo que se estrecha por abajo.
    this.group.put(kind, x, y + h / 2, z, w, h, d, color, { channel: finish, symbol: this.piece.baseM + this.from[1] + y + h / 2, bevel, ...rest });
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, look: Look = {}) {
    this.part("furnitureBox", x, y, z, w, h, d, color, look);
  }
  /** Cilindro (o elipse) de pie, de radios `rx` y `rz`. */
  round(x: number, y: number, z: number, rx: number, h: number, rz: number, color: string, look: Look = {}) {
    this.part("furnitureRound", x, y, z, rx, h, rz, color, look);
  }
  /** Disco que mira hacia delante. `z` es su cara de atrás. */
  face(x: number, y: number, z: number, radius: number, depth: number, color: string, look: Look = {}) {
    this.part("furnitureRound", x, y - depth / 2, z + depth / 2, radius, depth, radius, color, { rotX: Math.PI / 2, ...look });
  }
  glass(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.group.put("furnitureGlass", x, y + h / 2, z, w, h, d, "#dcebef", { opacity: 0.2, bevel: 0.002 });
  }
  /** El mismo mueble girado alrededor de un punto (hojas de una planta, patas en estrella). */
  turned(angle: number, x = 0, y = 0, z = 0): Parts {
    return new Parts(this.instances, this.piece, this.spot, this.turn + angle, [this.from[0] + x, this.from[1] + y, this.from[2] + z]);
  }
  legs(w: number, d: number, h: number, side: number, color: string, look: Look = {}) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.box(x * (w / 2 - side / 2), 0, z * (d / 2 - side / 2), side, h, side, color, look);
  }
  /** Caja con un hueco: bañera, lavabo o fregadero. `wall` es el grueso del borde y `deep`, lo que se hunde. */
  tub(x: number, y: number, z: number, w: number, h: number, d: number, wall: number, deep: number, color: string, inside: string, look: Look = {}) {
    const top = y + h;
    const bevel = Math.min(look.bevel ?? 0.004, wall / 2 - 0.001);
    const edge = { ...look, bevel };
    // Cada lado va de esquina a esquina, y en la esquina un cilindro del mismo grueso los une sin ranuras.
    const [ex, ez] = [w / 2 - wall / 2, d / 2 - wall / 2];
    for (const side of [-1, 1]) {
      this.box(x + side * ex, y, z, wall, h, 2 * (ez + bevel), color, edge);
      this.box(x, y, z + side * ez, 2 * (ex + bevel), h, wall, color, edge);
      for (const end of [-1, 1]) this.round(x + side * ex, y, z + end * ez, wall / 2, h, wall / 2, color, edge);
    }
    this.box(x, y, z, w - 2 * wall + 0.01, h - deep, d - 2 * wall + 0.01, inside, { ...look, bevel: 0 });
    // Desagüe.
    this.round(x, top - deep, z, 0.022, 0.002, 0.022, TONE.steelDark, { finish: FINISH.metal, bevel: 0 });
  }
  /** Grifo de caño: columna, caño hacia delante y maneta. */
  tap(x: number, y: number, z: number, h: number, reach: number) {
    const metal = { finish: FINISH.metal, bevel: 0.004 };
    this.round(x, y, z, 0.013, h, 0.013, TONE.steel, metal);
    this.box(x, y + h - 0.02, z + reach / 2 - 0.01, 0.02, 0.02, reach, TONE.steel, { ...metal, bevel: 0.007 });
    this.box(x, y + h - 0.045, z + reach - 0.022, 0.018, 0.03, 0.018, TONE.steel, { ...metal, bevel: 0.006 });
    this.box(x + 0.03, y + h * 0.45, z, 0.05, 0.012, 0.014, TONE.steel, metal);
  }
}

const { wood, fabric, metal, gloss, leaf } = FINISH;
const each = (count: number, visit: (index: number) => void) => {
  for (let i = 0; i < count; i++) visit(i);
};

// ---------------------------------------------------------------------------
// Cocina y lavadero
// ---------------------------------------------------------------------------

/** Fondo de los módulos: la encimera vuela un poco por delante. */
const FRONT_IN_M = 0.022;
const PLINTH_M = 0.1;
/** Hueco del fregadero en la encimera. */
export const SINK = { width: 0.5, depth: 0.38, z: 0.02, deep: 0.17 };

/** Cuerpo de un módulo con su zócalo metido. `top` es hasta dónde llega. */
function cabinet(p: Parts, w: number, d: number, top: number, color: string) {
  p.box(0, 0, -0.03, w, PLINTH_M, d - 0.1, TONE.plinth, { bevel: 0 });
  p.box(0, PLINTH_M, -FRONT_IN_M, w - 0.001, top - PLINTH_M, d - 2 * FRONT_IN_M, color, { bevel: 0 });
}

/** Puertas o cajones con su junta y su tirador de canto. */
function fronts(p: Parts, w: number, d: number, low: number, top: number, columns: number, rows: number, color: string, look: Look = {}) {
  const z = d / 2 - FRONT_IN_M - 0.011;
  const [cw, ch] = [w / columns, (top - low) / rows];
  p.box(0, low, z - 0.012, w - 0.002, top - low, 0.004, dim(color, 0.6), { bevel: 0 });
  each(columns, (i) =>
    each(rows, (j) => {
      const [x, y] = [(i + 0.5 - columns / 2) * cw, low + j * ch];
      p.box(x, y + 0.0015, z, cw - 0.004, ch - 0.02, 0.02, color, { bevel: 0.0025, ...look });
      p.box(x, y + ch - 0.017, z - 0.004, cw - 0.004, 0.012, 0.014, TONE.steelDark, { finish: metal, bevel: 0.002 });
    }),
  );
}

function worktop(p: Parts, piece: FurniturePiece, spot: FurnitureSpot) {
  const { widthM: w, depthM: d, heightM: h } = piece;
  const look = { bevel: 0.004 };
  const holes = (spot.holes ?? []).slice().sort((one, other) => one - other);
  const [back, front] = [SINK.z - SINK.depth / 2, SINK.z + SINK.depth / 2];
  let at = -w / 2;
  for (const hole of holes) {
    const [from, to] = [Math.max(at, hole - SINK.width / 2), Math.min(w / 2, hole + SINK.width / 2)];
    if (from > at + 0.001) p.box((at + from) / 2, 0, 0, from - at, h, d, TONE.stone, look);
    p.box((from + to) / 2, 0, (-d / 2 + back) / 2, to - from, h, back + d / 2, TONE.stone, { bevel: 0 });
    p.box((from + to) / 2, 0, (front + d / 2) / 2, to - from, h, d / 2 - front, TONE.stone, { bevel: 0 });
    at = to;
  }
  if (w / 2 > at + 0.001) p.box((at + w / 2) / 2, 0, 0, w / 2 - at, h, d, TONE.stone, look);
  // Copete contra la pared.
  p.box(0, h, -d / 2 + 0.008, w, 0.05, 0.016, TONE.stone, { bevel: 0.002 });
}

function cupboard(p: Parts, w: number, d: number, h: number) {
  cabinet(p, w, d, h, TONE.lacquer);
  if (w >= 0.2) fronts(p, w, d, PLINTH_M + 0.005, h - 0.004, Math.max(1, Math.round(w / 0.55)), w >= 0.35 && w <= 0.75 ? 3 : 1, TONE.kitchen);
  else p.box(0, PLINTH_M, d / 2 - FRONT_IN_M - 0.011, w - 0.002, h - PLINTH_M - 0.004, 0.02, TONE.kitchen);
}

function sink(p: Parts, w: number, d: number, h: number) {
  const slab = h - 0.04;
  // El mueble se queda por debajo de la cubeta.
  cabinet(p, w, d, h - SINK.deep - 0.03, TONE.lacquer);
  fronts(p, w, d, PLINTH_M + 0.005, slab - 0.004, 2, 1, TONE.kitchen);
  p.tub(0, h - SINK.deep - 0.012, SINK.z, SINK.width + 0.012, SINK.deep + 0.015, SINK.depth + 0.012, 0.016, SINK.deep, TONE.steel, TONE.steelDark, { finish: metal, bevel: 0.003 });
  p.tap(0, h, SINK.z - SINK.depth / 2 - 0.05, 0.27, 0.17);
}

function hob(p: Parts, w: number, d: number, h: number) {
  const slab = h - 0.04;
  cabinet(p, w, d, slab, TONE.lacquer);
  const z = d / 2 - FRONT_IN_M;
  // Horno: mandos, cristal y tirador, con un cajón debajo.
  p.box(0, PLINTH_M + 0.004, z - 0.011, w - 0.004, 0.14, 0.02, TONE.kitchen, { bevel: 0.0025 });
  p.box(0, 0.262, z - 0.01, w - 0.008, 0.48, 0.024, TONE.black, { finish: gloss, bevel: 0.004 });
  p.box(0, 0.3, z + 0.0025, w - 0.13, 0.3, 0.002, "#2b3238", { finish: gloss, bevel: 0 });
  p.box(0, 0.665, z + 0.026, w - 0.1, 0.018, 0.018, TONE.steel, { finish: metal, bevel: 0.007 });
  for (const side of [-1, 1]) p.box(side * (w / 2 - 0.085), 0.668, z + 0.012, 0.014, 0.012, 0.024, TONE.steel, { finish: metal, bevel: 0.003 });
  p.box(0, 0.746, z - 0.01, w - 0.008, 0.106, 0.024, TONE.steel, { finish: metal, bevel: 0.004 });
  for (const side of [-1, 1]) p.face(side * w * 0.3, 0.8, z + 0.002, 0.021, 0.022, TONE.steelDark, { finish: metal, bevel: 0.004 });
  p.box(0, 0.782, z + 0.0025, 0.12, 0.034, 0.002, TONE.black, { finish: gloss, bevel: 0 });
  // Placa: cristal negro con sus zonas.
  p.box(0, h, 0.005, w - 0.025, 0.007, d - 0.09, TONE.black, { finish: gloss, bevel: 0.002 });
  const zones: Array<[number, number, number]> = [[-0.14, 0.11, 0.09], [0.14, 0.12, 0.075], [-0.14, -0.12, 0.075], [0.14, -0.11, 0.09]];
  for (const [x, back, radius] of zones) {
    p.round(x, h + 0.007, back, radius, 0.0006, radius, TONE.ring, { finish: gloss, bevel: 0 });
    p.round(x, h + 0.0076, back, radius - 0.007, 0.0006, radius - 0.007, "#262c31", { finish: gloss, bevel: 0 });
  }
}

function hood(p: Parts, w: number, d: number, h: number) {
  p.box(0, 0, 0, w, 0.055, d, TONE.steel, { finish: metal, bevel: 0.006 });
  p.box(0, 0.004, d / 2 - 0.004, w - 0.06, 0.03, 0.01, TONE.black, { finish: gloss, bevel: 0.002 });
  p.box(0, 0.055, -d / 2 + 0.15, 0.27, h - 0.055, 0.27, TONE.steel, { finish: metal, bevel: 0.004 });
}

function dishwasher(p: Parts, w: number, d: number, h: number) {
  const slab = Math.min(h, 0.86);
  cabinet(p, w, d, slab, TONE.lacquer);
  const z = d / 2 - FRONT_IN_M;
  p.box(0, PLINTH_M + 0.004, z - 0.011, w - 0.006, slab - PLINTH_M - 0.125, 0.024, TONE.steel, { finish: metal, bevel: 0.005 });
  p.box(0, slab - 0.115, z - 0.011, w - 0.006, 0.109, 0.024, TONE.steel, { finish: metal, bevel: 0.005 });
  p.box(0, slab - 0.075, z + 0.002, w * 0.42, 0.03, 0.002, TONE.black, { finish: gloss, bevel: 0 });
  p.box(0, slab - 0.165, z + 0.02, w - 0.12, 0.016, 0.016, TONE.steelDark, { finish: metal, bevel: 0.006 });
}

function washer(p: Parts, piece: FurniturePiece) {
  const { widthM: w, depthM: d } = piece;
  // Debajo de una encimera no llega hasta arriba.
  const h = piece.loose ? 0.85 : piece.heightM;
  const dryer = piece.kind === "dryer";
  p.box(0, 0.02, -0.008, w - 0.012, h - 0.02, d - 0.05, TONE.white, { bevel: 0.012 });
  for (const x of [-1, 1]) p.round(x * (w / 2 - 0.07), 0, d / 2 - 0.1, 0.02, 0.022, 0.02, TONE.tyre, { bevel: 0 });
  const z = d / 2 - 0.034;
  // Panel de mandos, cajetín y puerta redonda.
  p.box(0, h - 0.125, z - 0.004, w - 0.016, 0.115, 0.014, dryer ? "#dfe2e3" : "#ebecec", { bevel: 0.004 });
  p.box(-w * 0.3, h - 0.105, z + 0.006, 0.15, 0.07, 0.006, TONE.white, { bevel: 0.003 });
  p.face(0.02, h - 0.067, z + 0.008, 0.028, 0.022, TONE.steelDark, { finish: metal, bevel: 0.005 });
  p.box(w * 0.3, h - 0.09, z + 0.008, 0.12, 0.042, 0.003, TONE.black, { finish: gloss, bevel: 0.001 });
  const middle = (h - 0.125) / 2 + 0.03;
  p.face(0, middle, z - 0.006, 0.19, 0.03, dryer ? TONE.lacquer : TONE.steel, { finish: dryer ? FINISH.matt : metal, bevel: 0.012 });
  p.face(0, middle, z + 0.016, 0.142, 0.016, TONE.black, { finish: gloss, bevel: 0.01 });
  p.box(0.176, middle - 0.035, z + 0.022, 0.018, 0.07, 0.014, TONE.steelDark, { finish: metal, bevel: 0.005 });
}

function fridge(p: Parts, w: number, d: number, h: number) {
  p.box(0, 0.03, -0.03, w - 0.006, h - 0.035, d - 0.06, "#b4babd", { finish: metal, bevel: 0.008 });
  p.box(0, 0, -0.03, w - 0.05, 0.035, d - 0.12, TONE.plinth, { bevel: 0 });
  const z = d / 2 - 0.032;
  const split = 0.68;
  p.box(0, 0.045, z, w - 0.008, split - 0.05, 0.055, TONE.steel, { finish: metal, bevel: 0.01 });
  p.box(0, split, z, w - 0.008, h - split - 0.012, 0.055, TONE.steel, { finish: metal, bevel: 0.01 });
  // Tiradores verticales, y la junta entre las dos puertas.
  p.box(0, split - 0.007, z - 0.012, w - 0.02, 0.01, 0.04, dim(TONE.steel, 0.5), { bevel: 0 });
  for (const [low, high] of [[0.38, split - 0.06], [split + 0.06, split + 0.52]]) {
    p.box(-w / 2 + 0.055, low, z + 0.052, 0.018, high - low, 0.018, TONE.steelDark, { finish: metal, bevel: 0.007 });
    for (const y of [low + 0.02, high - 0.035]) p.box(-w / 2 + 0.055, y, z + 0.036, 0.012, 0.014, 0.03, TONE.steelDark, { finish: metal, bevel: 0.003 });
  }
}

function heater(p: Parts, w: number, h: number) {
  const r = w / 2;
  p.round(0, 0.02, 0, r, h - 0.02, r, TONE.white, { bevel: 0.045 });
  p.round(0, 0, 0, r - 0.05, 0.03, r - 0.05, TONE.lacquer, { bevel: 0.01 });
  p.face(0, 0.13, r - 0.012, 0.03, 0.014, TONE.steel, { finish: metal, bevel: 0.004 });
  p.face(0, 0.13, r + 0.001, 0.022, 0.003, TONE.black, { finish: gloss, bevel: 0 });
  // Latiguillos de agua fría y caliente.
  for (const [side, color] of [[-1, "#8fa6b8"], [1, "#b98f80"]] as const) {
    p.round(side * 0.09, -0.16, -0.05, 0.0095, 0.17, 0.0095, TONE.steel, { finish: metal, bevel: 0 });
    p.round(side * 0.09, -0.03, -0.05, 0.015, 0.03, 0.015, color, { bevel: 0.003 });
  }
}

// ---------------------------------------------------------------------------
// Clima
// ---------------------------------------------------------------------------

function split(p: Parts, w: number, d: number, h: number) {
  p.box(0, 0.012, -0.006, w, h - 0.012, d - 0.012, TONE.white, { bevel: 0.032 });
  // Salida de aire por abajo, con su lama entreabierta, y la rejilla de arriba.
  p.box(0, 0.03, d / 2 - 0.032, w - 0.09, 0.032, 0.05, TONE.gap, { bevel: 0.004 });
  p.box(0, 0.022, d / 2 - 0.008, w - 0.1, 0.008, 0.055, TONE.lacquer, { bevel: 0.003, rotX: 0.5 });
  p.box(0, h * 0.36, d / 2 - 0.0125, w - 0.06, 0.003, 0.003, TONE.steelDark, { bevel: 0 });
  each(5, (i) => p.box(0, h - 0.004, -d / 2 + 0.05 + i * 0.02, w - 0.12, 0.004, 0.008, TONE.steelDark, { bevel: 0 }));
}

function radiator(p: Parts, w: number, d: number, h: number) {
  const count = Math.max(3, Math.round(w / 0.08));
  const step = w / count;
  each(count, (i) => p.box((i + 0.5 - count / 2) * step, 0, 0, step - 0.009, h, d - 0.02, TONE.white, { bevel: 0.014 }));
  for (const y of [0.03, h - 0.075]) p.box(0, y, -0.004, w - 0.03, 0.045, d * 0.45, TONE.lacquer, { bevel: 0.01 });
  p.round(w / 2 + 0.018, h - 0.085, 0, 0.016, 0.06, 0.016, TONE.steel, { finish: metal, bevel: 0.004 });
}

// ---------------------------------------------------------------------------
// Baño
// ---------------------------------------------------------------------------

function toilet(p: Parts, w: number, d: number, h: number) {
  const look = { finish: gloss };
  // Cisterna, con su tapa y el pulsador.
  p.box(0, 0.37, -d / 2 + 0.085, w - 0.02, h - 0.4, 0.16, TONE.ceramic, { ...look, bevel: 0.022 });
  p.box(0, h - 0.032, -d / 2 + 0.086, w - 0.005, 0.03, 0.172, TONE.ceramic, { ...look, bevel: 0.01 });
  p.round(0, h - 0.004, -d / 2 + 0.086, 0.026, 0.006, 0.026, TONE.steel, { finish: metal, bevel: 0.002 });
  // Taza: pie que se abre hacia arriba, asiento y tapa.
  const z = d / 2 - 0.255;
  p.box(0, 0, -d / 2 + 0.17, w - 0.16, 0.375, 0.32, TONE.ceramic, { ...look, bevel: 0.03 });
  p.round(0, 0, z, w / 2 - 0.012, 0.385, 0.25, TONE.ceramic, { ...look, bevel: 0.02, opacity: 0.66 });
  p.round(0, 0.385, z - 0.006, w / 2 - 0.006, 0.022, 0.25, TONE.white, { bevel: 0.007 });
  p.round(0, 0.407, z - 0.008, w / 2 - 0.01, 0.02, 0.246, TONE.white, { bevel: 0.009 });
  for (const side of [-1, 1]) p.box(side * 0.07, 0.39, z - 0.225, 0.03, 0.035, 0.035, TONE.steel, { finish: metal, bevel: 0.005 });
}

function basin(p: Parts, w: number, d: number, h: number) {
  // Mueble suspendido con cajones y lavabo de cerámica encima.
  const rim = 0.12;
  const low = 0.34;
  p.box(0, low, -0.012, w - 0.02, h - rim - low, d - 0.05, TONE.oak, { finish: wood, bevel: 0.003 });
  const face = d / 2 - 0.028;
  const rows = 2;
  each(rows, (j) => {
    const ch = (h - rim - low) / rows;
    p.box(0, low + j * ch + 0.003, face, w - 0.024, ch - 0.014, 0.018, TONE.oak, { finish: wood, bevel: 0.003 });
    p.box(0, low + (j + 1) * ch - 0.011, face - 0.004, w - 0.03, 0.01, 0.012, dim(TONE.oak, 0.5), { bevel: 0 });
  });
  p.tub(0, h - rim, 0, w, rim, d, Math.min(0.05, d * 0.12), 0.1, TONE.ceramic, TONE.wet, { finish: gloss, bevel: 0.01 });
  p.tap(0, h - 0.01, -d / 2 + 0.03, 0.16, Math.min(0.13, d * 0.3));
}

function mirror(p: Parts, w: number, d: number, h: number) {
  p.box(0, 0, -0.004, w, h, d - 0.008, TONE.steelDark, { finish: metal, bevel: 0.004 });
  p.box(0, 0.012, d / 2 - 0.008, w - 0.024, h - 0.024, 0.006, TONE.mirror, { finish: FINISH.mirror, bevel: 0.001 });
}

function shower(p: Parts, piece: FurniturePiece, spot: FurnitureSpot) {
  const { widthM: w, depthM: d, heightM: h } = piece;
  p.box(0, 0, 0, w, 0.035, d, TONE.ceramic, { bevel: 0.01 });
  p.box(0, 0.035, 0, w - 0.08, 0.002, d - 0.08, TONE.wet, { bevel: 0 });
  p.round(0, 0.037, -d * 0.22, 0.045, 0.002, 0.045, TONE.steel, { finish: metal, bevel: 0 });
  const sides = ([-1, 1] as const).filter((side) => spot.open(side));
  // Mampara: entera por el lado abierto y media por delante.
  const profile = { finish: metal, bevel: 0.002 };
  for (const side of sides) {
    p.glass(side * (w / 2 - 0.02), 0.045, 0, 0.008, h - 0.05, d - 0.04);
    p.box(side * (w / 2 - 0.02), 0.035, -d / 2 + 0.012, 0.024, h - 0.035, 0.02, TONE.steel, profile);
    p.box(side * (w / 2 - 0.02), h - 0.02, 0, 0.02, 0.02, d - 0.03, TONE.steel, profile);
  }
  const fixed = Math.max(0.3, w - 0.6);
  const from = sides.length === 1 ? sides[0] : 1;
  p.glass(from * (w / 2 - fixed / 2 - 0.01), 0.045, d / 2 - 0.02, fixed, h - 0.05, 0.008);
  p.box(from * (w / 2 - fixed / 2 - 0.01), h - 0.02, d / 2 - 0.02, fixed, 0.02, 0.02, TONE.steel, profile);
  p.box(from * (w / 2 - fixed - 0.01), 0.035, d / 2 - 0.02, 0.016, h - 0.035, 0.02, TONE.steel, profile);
  // Columna de ducha en la pared de atrás: grifo, barra y rociador.
  const x = sides.length === 1 ? -sides[0] * (w / 2 - Math.min(0.4, w / 2)) : 0;
  const back = -d / 2;
  p.box(x, 1.02, back + 0.05, 0.26, 0.04, 0.045, TONE.steel, { finish: metal, bevel: 0.012 });
  p.round(x, 1.05, back + 0.045, 0.011, 1.02, 0.011, TONE.steel, { finish: metal, bevel: 0 });
  p.box(x, 2.06, back + 0.2, 0.02, 0.02, 0.33, TONE.steel, { finish: metal, bevel: 0.006 });
  p.round(x, 2.03, back + 0.34, 0.11, 0.014, 0.11, TONE.steel, { finish: metal, bevel: 0.004 });
}

function bath(p: Parts, piece: FurniturePiece, spot: FurnitureSpot) {
  const { widthM: w, depthM: d, heightM: h } = piece;
  p.tub(0, 0, 0, w, h, d, 0.075, 0.4, TONE.ceramic, TONE.wet, { finish: gloss, bevel: 0.022 });
  const side = spot.open(-1) ? 1 : -1;
  const x = side * (w / 2 - 0.037);
  p.box(x, h, 0, 0.045, 0.05, 0.2, TONE.steel, { finish: metal, bevel: 0.012 });
  p.box(x - side * 0.075, h + 0.012, 0, 0.13, 0.02, 0.035, TONE.steel, { finish: metal, bevel: 0.006 });
  // Toalla doblada en el borde de delante.
  p.box(-side * w * 0.22, h - 0.21, d / 2 + 0.001, 0.34, 0.22, 0.012, TONE.linen, { finish: fabric, bevel: 0.005 });
  p.box(-side * w * 0.22, h - 0.001, d / 2 - 0.036, 0.34, 0.012, 0.085, TONE.linen, { finish: fabric, bevel: 0.005 });
}

// ---------------------------------------------------------------------------
// Dormitorio y estudio
// ---------------------------------------------------------------------------

type Fabrics = (typeof FABRICS)[number];

function bed(p: Parts, w: number, d: number, h: number, cloth: Fabrics, double: boolean) {
  const back = -d / 2;
  // Cabecero tapizado en dos o tres paños.
  const panels = double ? 3 : 2;
  each(panels, (i) => p.box((i + 0.5 - panels / 2) * (w / panels), 0.12, back + 0.04, w / panels - 0.004, h - 0.02, 0.075, cloth.body, { finish: fabric, bevel: 0.022 }));
  // Canapé, colchón, sábana y edredón.
  p.legs(w - 0.12, d - 0.2, 0.08, 0.05, TONE.walnut, { finish: wood });
  p.box(0, 0.07, 0.03, w - 0.03, 0.2, d - 0.08, cloth.body, { finish: fabric, bevel: 0.015 });
  p.box(0, 0.265, 0.035, w - 0.02, 0.24, d - 0.09, TONE.white, { finish: fabric, bevel: 0.05 });
  const cover = d - 0.72;
  p.box(0, 0.33, d / 2 - cover / 2 - 0.002, w - 0.004, 0.225, cover, TONE.linen, { finish: fabric, bevel: 0.055 });
  p.box(0, 0.5, d / 2 - cover - 0.03, w - 0.006, 0.07, 0.24, TONE.white, { finish: fabric, bevel: 0.03 });
  // Manta a los pies.
  p.box(0, 0.335, d / 2 - 0.42, w + 0.004, 0.232, 0.46, cloth.accent, { finish: fabric, bevel: 0.055 });
  // Almohadas apoyadas en el cabecero y un cojín.
  const pillow = double ? (w - 0.14) / 2 : w - 0.22;
  for (const x of double ? [-1, 1] : [0]) {
    p.box(x * (pillow / 2 + 0.015), 0.53, back + 0.29, pillow, 0.13, 0.42, TONE.white, { finish: fabric, bevel: 0.055, rotX: 0.36 });
    if (double) p.box(x * (pillow / 2 + 0.015), 0.56, back + 0.4, pillow * 0.72, 0.11, 0.34, cloth.cushion, { finish: fabric, bevel: 0.05, rotX: 0.62 });
  }
  if (!double) p.box(0, 0.56, back + 0.42, pillow * 0.55, 0.11, 0.33, cloth.accent, { finish: fabric, bevel: 0.05, rotX: 0.62 });
}

function nightstand(p: Parts, w: number, d: number, h: number) {
  p.legs(w - 0.05, d - 0.05, 0.14, 0.028, TONE.walnut, { finish: wood });
  p.box(0, 0.13, 0, w, h - 0.13, d - 0.02, TONE.oak, { finish: wood, bevel: 0.006 });
  const ch = (h - 0.15) / 2;
  each(2, (j) => {
    p.box(0, 0.14 + j * ch, d / 2 - 0.012, w - 0.03, ch - 0.01, 0.016, TONE.lacquer, { bevel: 0.003 });
    p.box(0, 0.14 + j * ch + ch * 0.6, d / 2 + 0.002, 0.09, 0.01, 0.014, TONE.steelDark, { finish: metal, bevel: 0.004 });
  });
  // Un libro.
  p.box(-0.06, h, -0.02, 0.14, 0.022, 0.2, "#8a9a97", { bevel: 0.002 });
  p.box(-0.055, h + 0.022, -0.015, 0.125, 0.018, 0.18, "#b99a7c", { bevel: 0.002 });
}

function wardrobe(p: Parts, w: number, d: number, h: number) {
  p.box(0, 0, -0.02, w - 0.02, 0.07, d - 0.06, TONE.plinth, { bevel: 0 });
  p.box(0, 0.07, -0.012, w, h - 0.07, d - 0.028, TONE.lacquer, { bevel: 0.004 });
  const doors = Math.max(2, Math.round(w / 0.55));
  const cw = (w - 0.02) / doors;
  const z = d / 2 - 0.013;
  p.box(0, 0.085, z - 0.009, w - 0.016, h - 0.1, 0.004, dim(TONE.white, 0.68), { bevel: 0 });
  each(doors, (i) => {
    const x = (i + 0.5 - doors / 2) * cw;
    p.box(x, 0.085, z + 0.002, cw - 0.005, h - 0.1, 0.021, TONE.white, { bevel: 0.004 });
    // Tiradores enfrentados de dos en dos.
    const hand = i % 2 === 0 ? 1 : -1;
    p.box(x + hand * (cw / 2 - 0.045), h * 0.42, z + 0.02, 0.014, 0.36, 0.018, TONE.oak, { finish: wood, bevel: 0.005 });
  });
}

/** Portátil abierto. */
function laptop(p: Parts, x: number, y: number, z: number) {
  p.box(x, y, z, 0.32, 0.014, 0.22, TONE.steelDark, { finish: metal, bevel: 0.004 });
  p.box(x, y + 0.014, z + 0.01, 0.28, 0.001, 0.11, TONE.black, { bevel: 0 });
  p.box(x, y + 0.006, z - 0.142, 0.32, 0.21, 0.01, TONE.steelDark, { finish: metal, bevel: 0.004, rotX: -0.32 });
  p.box(x, y + 0.016, z - 0.1355, 0.295, 0.185, 0.004, TONE.black, { finish: gloss, bevel: 0, rotX: -0.32 });
}

function desk(p: Parts, w: number, d: number, h: number) {
  p.box(0, h - 0.028, 0, w, 0.028, d, TONE.oak, { finish: wood, bevel: 0.005 });
  // Dos caballetes metálicos y una cajonera a un lado.
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - 0.05);
    for (const z of [-1, 1]) p.box(x, 0, z * (d / 2 - 0.05), 0.03, h - 0.028, 0.03, TONE.white, { bevel: 0.004 });
    p.box(x, h - 0.06, 0, 0.03, 0.03, d - 0.08, TONE.white, { bevel: 0.004 });
  }
  p.box(w / 2 - 0.26, 0.12, -0.02, 0.34, h - 0.16, d - 0.14, TONE.lacquer, { bevel: 0.004 });
  each(3, (j) => p.box(w / 2 - 0.26, 0.13 + j * ((h - 0.18) / 3), d / 2 - 0.082, 0.33, (h - 0.18) / 3 - 0.012, 0.016, TONE.white, { bevel: 0.003 }));
  laptop(p, -w * 0.12, h, 0.04);
  p.round(-w * 0.36, h, -d * 0.2, 0.036, 0.09, 0.036, "#b99a7c", { bevel: 0.006 });
}

function officeChair(p: Parts, h: number, cloth: Fabrics) {
  // Base de cinco radios con ruedas, columna, asiento y respaldo.
  each(5, (i) => {
    const arm = p.turned((i / 5) * Math.PI * 2);
    arm.box(0, 0.055, 0.13, 0.036, 0.026, 0.25, TONE.tyre, { bevel: 0.006 });
    arm.round(0, 0, 0.235, 0.022, 0.05, 0.022, TONE.tyre, { bevel: 0.008 });
  });
  p.round(0, 0.07, 0, 0.024, 0.34, 0.024, TONE.steelDark, { finish: metal, bevel: 0 });
  p.box(0, 0.4, 0.01, 0.46, 0.085, 0.45, cloth.accent, { finish: fabric, bevel: 0.032 });
  p.box(0, 0.42, -0.215, 0.07, 0.16, 0.025, TONE.tyre, { bevel: 0.006 });
  p.box(0, 0.54, -0.2, 0.42, h - 0.56, 0.06, cloth.accent, { finish: fabric, bevel: 0.026, rotX: -0.12 });
  for (const side of [-1, 1]) {
    p.box(side * 0.235, 0.44, 0, 0.025, 0.19, 0.03, TONE.tyre, { bevel: 0.006 });
    p.box(side * 0.235, 0.625, 0.01, 0.05, 0.022, 0.24, TONE.tyre, { bevel: 0.008 });
  }
}

// ---------------------------------------------------------------------------
// Salón y comedor
// ---------------------------------------------------------------------------

function sofa(p: Parts, w: number, d: number, h: number, cloth: Fabrics) {
  const arm = 0.16;
  const inner = w - 2 * arm;
  const seats = inner >= 1.75 ? 3 : 2;
  const cw = inner / seats;
  const look = { finish: fabric };
  p.legs(w - 0.1, d - 0.1, 0.1, 0.04, TONE.walnut, { finish: wood });
  p.box(0, 0.09, 0, w - 0.03, 0.2, d - 0.03, cloth.body, { ...look, bevel: 0.03 });
  for (const side of [-1, 1]) p.box(side * (w / 2 - arm / 2), 0.1, 0.005, arm, 0.5, d - 0.02, cloth.body, { ...look, bevel: 0.05 });
  p.box(0, 0.14, -d / 2 + 0.115, w - 0.04, h - 0.19, 0.2, cloth.body, { ...look, bevel: 0.055 });
  each(seats, (i) => {
    const x = (i + 0.5 - seats / 2) * cw;
    p.box(x, 0.27, 0.085, cw - 0.006, 0.17, d - 0.26, cloth.cushion, { ...look, bevel: 0.055 });
    p.box(x, 0.42, -d / 2 + 0.285, cw - 0.012, 0.4, 0.17, cloth.cushion, { ...look, bevel: 0.07, rotX: -0.2 });
  });
  // Dos cojines en las puntas.
  p.box(-inner / 2 + 0.21, 0.45, -d / 2 + 0.42, 0.4, 0.36, 0.13, cloth.accent, { ...look, bevel: 0.06, rotX: -0.36 });
  p.box(inner / 2 - 0.2, 0.45, -d / 2 + 0.42, 0.38, 0.34, 0.12, TONE.linen, { ...look, bevel: 0.055, rotX: -0.4 });
}

function coffeeTable(p: Parts, w: number, d: number, h: number) {
  p.box(0, h - 0.03, 0, w, 0.03, d, TONE.oak, { finish: wood, bevel: 0.007 });
  p.legs(w - 0.08, d - 0.08, h - 0.03, 0.035, TONE.oak, { finish: wood });
  p.box(0, 0.12, 0, w - 0.1, 0.018, d - 0.1, TONE.oak, { finish: wood, bevel: 0.004 });
  // Dos libros y un cuenco.
  p.box(-0.22, h, 0.02, 0.26, 0.022, 0.19, "#8a9a97", { bevel: 0.002 });
  p.box(-0.21, h + 0.022, 0.015, 0.22, 0.018, 0.16, TONE.linen, { bevel: 0.002 });
  p.round(0.22, h, -0.03, 0.095, 0.055, 0.095, TONE.pot, { bevel: 0.01, opacity: 0.55 });
  p.round(0.22, h + 0.0552, -0.03, 0.08, 0.001, 0.08, "#a99f8d", { bevel: 0 });
}

function rug(p: Parts, w: number, d: number, h: number, cloth: Fabrics) {
  p.box(0, 0, 0, w, h * 0.7, d, cloth.border, { finish: fabric, bevel: 0.004 });
  p.box(0, h * 0.35, 0, w - 0.14, h * 0.6, d - 0.14, cloth.rug, { finish: fabric, bevel: 0.002 });
  for (const side of [-1, 1]) p.box(0, h * 0.37, side * (d / 2 - 0.15), w - 0.22, h * 0.63, 0.025, cloth.border, { finish: fabric, bevel: 0.001 });
}

function tvUnit(p: Parts, w: number, d: number, h: number) {
  const top = TV.height;
  p.legs(w - 0.16, d - 0.08, 0.12, 0.032, TONE.walnut, { finish: wood });
  p.box(0, 0.11, 0, w, top - 0.11, d - 0.02, TONE.oak, { finish: wood, bevel: 0.005 });
  const doors = Math.max(2, Math.round(w / 0.5));
  const cw = (w - 0.04) / doors;
  each(doors, (i) => p.box((i + 0.5 - doors / 2) * cw, 0.13, d / 2 - 0.012, cw - 0.006, top - 0.17, 0.018, TONE.lacquer, { bevel: 0.003 }));
  // Televisor sobre su peana.
  const [tw, th] = [TV.screen, h - top - 0.05];
  const z = -d / 2 + 0.13;
  p.box(0, top, z, 0.42, 0.014, 0.2, TONE.black, { bevel: 0.005 });
  p.box(0, top + 0.01, z - 0.012, 0.09, 0.07, 0.03, TONE.black, { bevel: 0.005 });
  p.box(0, top + 0.05, z, tw, th, 0.035, TONE.black, { bevel: 0.006 });
  p.box(0, top + 0.06, z + 0.0165, tw - 0.018, th - 0.02, 0.003, "#2a3239", { finish: gloss, bevel: 0 });
}

function table(p: Parts, w: number, d: number, h: number) {
  p.box(0, h - 0.035, 0, w, 0.035, d, TONE.oak, { finish: wood, bevel: 0.008 });
  p.box(0, h - 0.1, 0, w - 0.18, 0.066, d - 0.18, TONE.oak, { finish: wood, bevel: 0.004 });
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.box(x * (w / 2 - 0.075), 0, z * (d / 2 - 0.075), 0.055, h - 0.034, 0.055, TONE.oak, { finish: wood, bevel: 0.006, opacity: 0.62 });
  // Frutero.
  p.round(0, h, 0, 0.13, 0.06, 0.13, TONE.pot, { bevel: 0.012, opacity: 0.5 });
  const fruit: Array<[number, number, string]> = [[-0.045, 0.02, "#b9914f"], [0.04, 0.035, "#8f9a5c"], [0.02, -0.045, "#b07a4e"]];
  for (const [x, z, color] of fruit) p.round(x, h + 0.035, z, 0.036, 0.066, 0.036, color, { bevel: 0.024 });
}

function chair(p: Parts, w: number, d: number, h: number, cloth: Fabrics) {
  const [seat, leg] = [0.45, 0.03];
  const look = { finish: wood, bevel: 0.005 };
  for (const x of [-1, 1]) {
    p.box(x * (w / 2 - 0.035), 0, d / 2 - 0.045, leg, seat - 0.02, leg, TONE.oak, { ...look, opacity: 0.7 });
    p.box(x * (w / 2 - 0.035), 0, -d / 2 + 0.035, leg, h - 0.02, leg, TONE.oak, look);
  }
  p.box(0, seat - 0.055, 0, w - 0.05, 0.04, d - 0.06, TONE.oak, look);
  p.box(0, seat - 0.018, 0.006, w - 0.045, 0.038, d - 0.05, cloth.cushion, { finish: fabric, bevel: 0.016 });
  p.box(0, h - 0.2, -d / 2 + 0.036, w - 0.02, 0.19, 0.026, TONE.oak, { ...look, bevel: 0.009 });
}

function plant(p: Parts, w: number, h: number) {
  const pot = 0.3;
  const r = Math.min(0.17, w / 2 - 0.02);
  p.round(0, 0, 0, r, pot, r, TONE.pot, { bevel: 0.012, opacity: 0.72 });
  p.round(0, pot - 0.012, 0, r - 0.02, 0.014, r - 0.02, TONE.soil, { bevel: 0 });
  // Tres tallos y hojas en espiral, más grandes y abiertas abajo.
  for (const [angle, lean] of [[0.4, 0.1], [2.6, 0.13], [4.6, 0.08]]) p.turned(angle, 0, pot, 0).box(0, 0, 0.03, 0.014, (h - pot) * 0.72, 0.014, TONE.soil, { bevel: 0.004, rotX: lean });
  const leaves = 17;
  const reach = w / 2;
  each(leaves, (i) => {
    const t = i / (leaves - 1);
    const y = pot + 0.12 + (h - pot - 0.2) * t;
    const long = 0.13 - 0.045 * t;
    const out = Math.min(reach - long * 0.72, 0.05 + 0.06 * (1 - t));
    const tilt = 0.35 + 0.75 * t;
    p.turned(i * 2.399, 0, y, 0).round(0, 0, out, long * 0.42, 0.006, long, i % 3 === 0 ? TONE.leafDark : TONE.leaf, { finish: leaf, bevel: 0.002, rotX: -tilt });
  });
}

// ---------------------------------------------------------------------------
// Resto
// ---------------------------------------------------------------------------

function sideboard(p: Parts, w: number, d: number, h: number) {
  p.legs(w - 0.02, d - 0.02, h - 0.17, 0.03, TONE.oak, { finish: wood });
  p.box(0, h - 0.18, 0, w, 0.18, d - 0.01, TONE.oak, { finish: wood, bevel: 0.005 });
  for (const side of [-1, 1]) {
    p.box(side * w * 0.245, h - 0.16, d / 2 - 0.008, w / 2 - 0.03, 0.13, 0.016, TONE.lacquer, { bevel: 0.003 });
    p.box(side * w * 0.245, h - 0.1, d / 2 + 0.003, 0.09, 0.01, 0.012, TONE.steelDark, { finish: metal, bevel: 0.003 });
  }
  p.box(0, 0.14, 0, w - 0.05, 0.018, d - 0.05, TONE.oak, { finish: wood, bevel: 0.003 });
  // Bandeja para las llaves y un jarrón.
  p.round(-w * 0.28, h, 0.02, 0.09, 0.022, 0.075, TONE.pot, { bevel: 0.006, opacity: 0.85 });
  p.round(w * 0.3, h, -0.01, 0.05, 0.2, 0.05, TONE.ceramic, { finish: gloss, bevel: 0.02, opacity: 0.75 });
}

/** Lomos de los libros y cajas de una estantería. */
const SPINES = ["#8a9a97", "#c9bda8", "#a57f63", "#dcd7cb", "#6f7f8a", "#b99a7c", "#e6e2d8"];

function shelf(p: Parts, piece: FurniturePiece) {
  const { widthM: w, depthM: d, heightM: h } = piece;
  const board = 0.022;
  const look = { finish: wood, bevel: 0.002 };
  for (const side of [-1, 1]) p.box(side * (w / 2 - board / 2), 0, 0, board, h, d, TONE.oak, look);
  p.box(0, 0.02, -d / 2 + 0.006, w - 2 * board, h - 0.03, 0.008, TONE.lacquer, { bevel: 0 });
  const rows = 5;
  const pitch = (h - board - 0.06) / rows;
  each(rows + 1, (j) => p.box(0, 0.06 + j * pitch - (j === rows ? 0 : 0), 0.002, w - 2 * board, board, d - 0.012, TONE.oak, look));
  // Libros en grupos y alguna caja, siempre los mismos en el mismo sitio.
  let pick = Math.abs(Math.round(piece.x * 13 + piece.y * 7));
  const next = (count: number) => (pick = (pick * 31 + 17) % 9973) % count;
  each(rows, (j) => {
    const y = 0.06 + j * pitch + board;
    const free = w - 2 * board - 0.05;
    let x = -free / 2;
    while (x < free / 2 - 0.12) {
      const width = 0.1 + next(8) * 0.02;
      if (x + width > free / 2) break;
      if (next(4) > 0) {
        const tall = pitch * (0.5 + next(4) * 0.09);
        const boxed = next(5) === 0;
        p.box(x + width / 2, y, -0.015, width - 0.004, boxed ? pitch * 0.55 : tall, boxed ? d - 0.08 : d * 0.62, SPINES[next(SPINES.length)], { bevel: boxed ? 0.008 : 0.003 });
      }
      x += width + 0.01;
    }
  });
}

/** Cuña del habitáculo: un cristal inclinado, de su pie a su borde de arriba, con todo lo de detrás relleno. `ahead`: 1 el parabrisas, −1 la luneta. */
function screen(p: Parts, ahead: 1 | -1, foot: [number, number], head: [number, number], w: number, thick: number, color: string, look: Look) {
  const [footZ, footY] = foot;
  const [headZ, headY] = head;
  const lean = Math.atan2(Math.abs(footZ - headZ), headY - footY);
  const long = Math.hypot(footZ - headZ, headY - footY);
  const middle: [number, number] = [(footZ + headZ) / 2 - ahead * Math.cos(lean) * (thick / 2), (footY + headY) / 2 - Math.sin(lean) * (thick / 2)];
  p.box(0, middle[1] - long / 2, middle[0], w, long, thick, color, { ...look, rotX: -ahead * lean });
}

function car(p: Parts, w: number, d: number, h: number) {
  const paint = { finish: gloss };
  const [body, dark, pane] = ["#a9b4ba", "#23282c", "#2f3940"];
  const belt = 0.92;
  // Bajos, carrocería hasta los faros, hombros y capó en caída.
  p.box(0, 0.17, 0, w - 0.18, 0.2, d - 0.5, dark, { bevel: 0.03 });
  p.box(0, 0.24, 0, w - 0.03, 0.42, d - 0.02, body, { ...paint, bevel: 0.1 });
  p.box(0, 0.5, -d * 0.16, w - 0.06, belt - 0.5, d * 0.66, body, { ...paint, bevel: 0.075 });
  p.box(0, 0.53, d * 0.318, w - 0.1, 0.3, d * 0.35, body, { ...paint, bevel: 0.09, rotX: 0.09 });
  // Habitáculo: parabrisas y luneta inclinados, lunas de los lados y techo.
  const cabin = w - 0.3;
  const top = h - 0.035;
  const glazing = { ...paint, bevel: 0.03 };
  screen(p, 1, [d * 0.205, belt - 0.03], [d * 0.03, top], cabin, 0.52, pane, glazing);
  screen(p, -1, [-d * 0.475, belt - 0.03], [-d * 0.375, top], cabin, 0.42, pane, glazing);
  p.box(0, belt - 0.05, -d * 0.17, cabin, top - belt + 0.05, d * 0.4, pane, glazing);
  p.box(0, h - 0.075, -d * 0.172, cabin + 0.01, 0.075, d * 0.43, body, { ...paint, bevel: 0.035 });
  // Montantes de delante y de detrás, y las barras del techo.
  for (const side of [-1, 1]) {
    const x = side * (cabin / 2 + 0.002);
    const post = (footZ: number, headZ: number, thick: number) => {
      const lean = Math.atan2(footZ - headZ, top - belt);
      const long = Math.hypot(footZ - headZ, top - belt);
      // Más corto cuanto más ancho, para que su esquina no asome por encima del techo.
      const cut = long - thick * Math.abs(Math.tan(lean)) * 0.9;
      p.box(x, (belt + top) / 2 - cut / 2, (footZ + headZ) / 2, 0.03, cut, thick, body, { ...paint, bevel: 0.012, rotX: -lean });
    };
    post(d * 0.2 - 0.02, d * 0.025 - 0.02, 0.055);
    post(-d * 0.443, -d * 0.352, 0.17);
    // Junta entre las dos lunas, retrovisor, tiradores y juntas de las puertas.
    p.box(x, belt - 0.02, -d * 0.12, 0.012, top - belt, 0.05, dark, { bevel: 0.003 });
    p.box(side * (w / 2 + 0.015), belt - 0.01, d * 0.135, 0.17, 0.11, 0.08, body, { ...paint, bevel: 0.032 });
    for (const [joint, handle] of [[d * 0.155, null], [-d * 0.12, -d * 0.075], [-d * 0.315, -d * 0.275]] as const) {
      p.box(side * (w / 2 - 0.03), 0.4, joint, 0.004, belt - 0.46, 0.006, dim(body, 0.5), { bevel: 0 });
      if (handle !== null) p.box(side * (w / 2 - 0.028), 0.8, handle, 0.02, 0.022, 0.15, dim(body, 0.8), { finish: metal, bevel: 0.007 });
    }
    for (const z of [d * 0.312, -d * 0.295]) {
      // Paso de rueda, neumático y llanta con sus huecos: miran hacia los lados.
      const wheel = p.turned((side * Math.PI) / 2, 0, 0, z);
      const out = w / 2;
      wheel.face(0, 0.35, out - 0.05, 0.35, 0.038, dark, { bevel: 0.004 });
      wheel.face(0, 0.31, out - 0.2, 0.31, 0.195, TONE.tyre, { bevel: 0.03 });
      wheel.face(0, 0.31, out - 0.03, 0.222, 0.03, TONE.steel, { finish: metal, bevel: 0.01 });
      each(5, (i) => {
        const angle = (i / 5) * Math.PI * 2 + 0.3;
        wheel.face(Math.sin(angle) * 0.135, 0.31 + Math.cos(angle) * 0.135, out - 0.004, 0.05, 0.005, dark, { bevel: 0.001 });
      });
      wheel.face(0, 0.31, out - 0.002, 0.045, 0.008, TONE.steelDark, { finish: metal, bevel: 0.003 });
    }
    // Faros, pilotos y antinieblas.
    p.box(side * (w / 2 - 0.31), 0.6, d / 2 - 0.06, 0.36, 0.08, 0.1, "#eef4f6", { ...paint, bevel: 0.025 });
    p.box(side * (w / 2 - 0.2), 0.7, -d / 2 + 0.075, 0.3, 0.11, 0.09, "#a3564f", { ...paint, bevel: 0.025 });
    p.box(side * (w / 2 - 0.26), 0.36, d / 2 - 0.02, 0.24, 0.06, 0.03, dark, { bevel: 0.012 });
  }
  // Calandra, entrada de aire y las dos matrículas.
  p.box(0, 0.6, d / 2 - 0.03, w - 1.02, 0.075, 0.05, dark, { ...paint, bevel: 0.015 });
  p.box(0, 0.33, d / 2 - 0.02, w - 0.9, 0.13, 0.03, dark, { bevel: 0.02 });
  p.box(0, 0.475, d / 2 - 0.004, 0.5, 0.1, 0.01, TONE.white, { bevel: 0.003 });
  p.box(0, 0.55, -d / 2 + 0.002, 0.5, 0.1, 0.012, TONE.white, { bevel: 0.003 });
}

// ---------------------------------------------------------------------------
// Reparto
// ---------------------------------------------------------------------------

/** Dibuja un mueble o un aparato. */
export function addFurniture(instances: InstanceSet, piece: FurniturePiece, spot: FurnitureSpot) {
  const p = new Parts(instances, piece, spot);
  const { widthM: w, depthM: d, heightM: h } = piece;
  const cloth = FABRICS[piece.room % FABRICS.length];
  switch (piece.kind) {
    case "worktop": return worktop(p, piece, spot);
    case "cupboard": return cupboard(p, w, d, h);
    case "sink": return sink(p, w, d, h);
    case "hob": return hob(p, w, d, h);
    case "hood": return hood(p, w, d, h);
    case "dishwasher": return dishwasher(p, w, d, h);
    case "washer":
    case "dryer": return washer(p, piece);
    case "fridge": return fridge(p, w, d, h);
    case "heater": return heater(p, w, h);
    case "split": return split(p, w, d, h);
    case "radiator": return radiator(p, w, d, h);
    case "toilet": return toilet(p, w, d, h);
    case "basin": return basin(p, w, d, h);
    case "mirror": return mirror(p, w, d, h);
    case "shower": return shower(p, piece, spot);
    case "bath": return bath(p, piece, spot);
    case "doubleBed": return bed(p, w, d, h, cloth, true);
    case "singleBed": return bed(p, w, d, h, cloth, false);
    case "nightstand": return nightstand(p, w, d, h);
    case "wardrobe": return wardrobe(p, w, d, h);
    case "desk": return desk(p, w, d, h);
    case "officeChair": return officeChair(p, h, cloth);
    case "sofa": return sofa(p, w, d, h, cloth);
    case "coffeeTable": return coffeeTable(p, w, d, h);
    case "rug": return rug(p, w, d, h, cloth);
    case "tvUnit": return tvUnit(p, w, d, h);
    case "table": return table(p, w, d, h);
    case "chair": return chair(p, w, d, h, cloth);
    case "plant": return plant(p, w, h);
    case "console": return sideboard(p, w, d, h);
    case "shelf": return shelf(p, piece);
    case "car": return car(p, w, d, h);
  }
}
