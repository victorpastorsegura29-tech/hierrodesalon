// Las piezas del cuadro en 3D como mallas: la caja con su tapa y su puerta, el
// carril, los aparatos, los tornillos, las palancas, la pletina y los tubos.
//
// Las medidas llegan en milímetros (las de `lib/cuadro/escena3d.ts`) y aquí se
// pasan a unidades del dibujo (1 unidad = 100 mm). Cada vértice lleva su color,
// cómo refleja la luz y cuánta le tapan las piezas de al lado, así que casi
// todo el cuadro se dibuja de una vez.

import * as THREE from "three";
import { DEVICES } from "@/lib/cuadro/aparatos";
import { MM, PLANE, type Device3D, type Outlet3D, type Scene3D } from "@/lib/cuadro/escena3d";

/** Milímetros a unidades del dibujo. */
export const UNIT = 0.01;

type Pair = readonly [number, number];
type Triple = readonly [number, number, number];

/** Cómo es una superficie: color (hexadecimal), lo mate que es y si es de metal. */
export interface Finish {
  color: string;
  rough: number;
  metal: number;
}

const finish = (color: string, rough: number, metal = 0): Finish => ({ color, rough, metal });

export const FINISH = {
  box: finish("#f4f5f1", 0.42),
  boxInside: finish("#dcdfd8", 0.7),
  cover: finish("#f7f8f5", 0.38),
  blank: finish("#eceee9", 0.45),
  rail: finish("#d3d7d2", 0.4, 0.75),
  slot: finish("#4a504c", 0.8),
  device: finish("#f1f2ee", 0.36),
  deviceDark: finish("#c9cdc7", 0.42),
  collar: finish("#d6d9d3", 0.5),
  recess: finish("#23282a", 0.85),
  screw: finish("#c9cecb", 0.28, 1),
  lever: finish("#1d2220", 0.3),
  trip: finish("#e07a10", 0.34),
  test: finish("#dfe7f0", 0.4),
  ink: finish("#15191a", 0.5),
  brass: finish("#e2bd62", 0.32, 0.8),
  feet: finish("#2f8a50", 0.5),
  tube: finish("#8f9792", 0.6),
  tubeDark: finish("#3a403c", 0.8),
  plate: finish("#f6f7f3", 0.35),
  copper: finish("#d08a54", 0.26, 1),
  ferrule: finish("#e4e7e2", 0.5),
  knob: finish("#e9ebe6", 0.4),
  /** Piloto, bombilla o cerco apagados. */
  lamp: finish("#dfe2dc", 0.22),
} as const;

/** Marcos: qué ejes del cuadro son el ancho, el alto y el fondo de una pieza extruida. */
const FRAMES = {
  /** Se extruye hacia quien mira. */
  z: (u: number, v: number, w: number): Triple => [u, v, w],
  /** Se extruye a lo ancho; el perfil va en (y, z). */
  x: (u: number, v: number, w: number): Triple => [w, u, v],
  /** Se extruye a lo alto; el perfil va en (z, x). */
  y: (u: number, v: number, w: number): Triple => [v, w, u],
} as const;

/** Rectángulo de esquinas redondeadas, en el sentido contrario a las agujas del reloj. */
export function roundedRect(x0: number, y0: number, x1: number, y1: number, radius: number, steps = 4): Pair[] {
  const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2);
  if (r <= 0.01) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const out: Pair[] = [];
  for (const [cx, cy, from] of [
    [x1 - r, y0 + r, -Math.PI / 2],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, Math.PI / 2],
    [x0 + r, y0 + r, Math.PI],
  ] as const)
    for (let step = 0; step <= steps; step++) {
      const angle = from + (step / steps) * (Math.PI / 2);
      const point: Pair = [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
      // Cuando el lado recto no mide nada, dos esquinas acaban en el mismo punto
      const last = out[out.length - 1];
      if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-6) out.push(point);
    }
  const [first, last] = [out[0], out[out.length - 1]];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) out.pop();
  return out;
}

export function circle(cx: number, cy: number, radius: number, steps: number, from = 0): Pair[] {
  return Array.from({ length: steps }, (_, index) => {
    const angle = from + (index / steps) * Math.PI * 2;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)] as const;
  });
}

interface ExtrudeOptions {
  /** Agujeros, cada uno en el mismo sentido que el contorno. */
  holes?: ReadonlyArray<readonly Pair[]>;
  /** Canto matado al principio y al final. */
  bevel0?: number;
  bevel1?: number;
  /** Sin tapa al principio o al final (no se va a ver). */
  open0?: boolean;
  open1?: boolean;
  /** Luz que le tapan las piezas de al lado: 1, ninguna. */
  shade?: number | ((point: Triple) => number);
}

/** Junta piezas en una sola malla. */
export class Mesher {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private surfaces: number[] = [];
  private index: number[] = [];
  private tint: Triple = [1, 1, 1];
  private surface: Triple = [0.5, 0, 1];
  private shade: number | ((point: Triple) => number) = 1;
  /** La marca de una pieza repetida: conserva su color aunque la pieza se pinte de otro. */
  private own = 0;

  paint(finishing: Finish, shade: number | ((point: Triple) => number) = 1, own = false): this {
    this.own = own ? 255 : 0;
    const color = new THREE.Color(finishing.color).convertLinearToSRGB();
    this.tint = [color.r, color.g, color.b];
    this.surface = [finishing.rough, finishing.metal, 1];
    this.shade = shade;
    return this;
  }

  /** Vértices que lleva. */
  get count(): number {
    return this.positions.length / 3;
  }

  vertex(point: Triple, normal: Triple): number {
    const shade = typeof this.shade === "number" ? this.shade : this.shade(point);
    this.positions.push(point[0] * UNIT, point[1] * UNIT, point[2] * UNIT);
    this.normals.push(...normal);
    this.colors.push(this.tint[0] * 255, this.tint[1] * 255, this.tint[2] * 255);
    this.surfaces.push(this.surface[0] * 255, this.surface[1] * 255, shade * 255, this.own);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c);
  }

  quad(points: readonly [Triple, Triple, Triple, Triple], normal: Triple) {
    const [a, b, c, d] = points.map((point) => this.vertex(point, normal));
    this.index.push(a, b, c, a, c, d);
  }

  /** Extruye un contorno (en sentido contrario a las agujas del reloj) entre dos cotas. */
  extrude(axis: keyof typeof FRAMES, outline: readonly Pair[], w0: number, w1: number, options: ExtrudeOptions = {}): this {
    const frame = FRAMES[axis];
    const { bevel0 = 0, bevel1 = 0 } = options;
    if (options.shade !== undefined) this.shade = options.shade;
    const loops = [outline, ...(options.holes ?? []).map((hole) => [...hole].reverse())];
    const inset = (loop: readonly Pair[], amount: number): Pair[] =>
      amount === 0
        ? [...loop]
        : loop.map((point, at) => {
            const [n1, n2] = [leftOf(loop[(at + loop.length - 1) % loop.length], point), leftOf(point, loop[(at + 1) % loop.length])];
            const scale = amount / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
            return [point[0] + (n1[0] + n2[0]) * scale, point[1] + (n1[1] + n2[1]) * scale] as const;
          });

    for (const loop of loops) {
      const count = loop.length;
      const edge = loop.map((point, at) => {
        const left = leftOf(point, loop[(at + 1) % count]);
        return [-left[0], -left[1]] as const;
      });
      // Entre dos caras casi seguidas (un arco) la normal se reparte; en una esquina, cada cara la suya
      const normalAt = (at: number, side: number): Pair => {
        const mine = edge[side];
        const other = edge[side === at ? (at + count - 1) % count : at];
        if (mine[0] * other[0] + mine[1] * other[1] < 0.7) return mine;
        const [x, y] = [mine[0] + other[0], mine[1] + other[1]];
        const length = Math.hypot(x, y) || 1;
        return [x / length, y / length];
      };
      const rings: Array<{ loop: readonly Pair[]; w: number; tilt0: number; tilt1: number }> = [];
      const [near0, near1] = [inset(loop, bevel0), inset(loop, bevel1)];
      if (bevel0 > 0) rings.push({ loop: near0, w: w0, tilt0: -0.7, tilt1: -0.7 });
      rings.push({ loop, w: w0 + bevel0, tilt0: bevel0 > 0 ? -0.7 : 0, tilt1: 0 });
      rings.push({ loop, w: w1 - bevel1, tilt0: 0, tilt1: bevel1 > 0 ? 0.7 : 0 });
      if (bevel1 > 0) rings.push({ loop: near1, w: w1, tilt0: 0.7, tilt1: 0.7 });
      for (let ring = 0; ring + 1 < rings.length; ring++) {
        const [low, high] = [rings[ring], rings[ring + 1]];
        const tilt = ring === 0 && bevel0 > 0 ? -0.7 : ring === rings.length - 2 && bevel1 > 0 ? 0.7 : 0;
        for (let at = 0; at < count; at++) {
          const next = (at + 1) % count;
          const corner = (loopPoint: Pair, w: number, vertexAt: number) => {
            const [nu, nv] = normalAt(vertexAt, at);
            const flat = Math.sqrt(1 - tilt * tilt);
            return this.vertex(frame(loopPoint[0], loopPoint[1], w), frame(nu * flat, nv * flat, tilt));
          };
          const a = corner(low.loop[at], low.w, at);
          const b = corner(low.loop[next], low.w, next);
          const c = corner(high.loop[next], high.w, next);
          const d = corner(high.loop[at], high.w, at);
          this.index.push(a, b, c, a, c, d);
        }
      }
    }
    for (const end of [0, 1] as const) {
      if (end === 0 ? options.open0 : options.open1) continue;
      const amount = end === 0 ? bevel0 : bevel1;
      const w = end === 0 ? w0 : w1;
      const [contour, ...holes] = loops.map((loop) => inset(loop, amount));
      this.cap(frame, contour, holes, w, end === 0 ? -1 : 1);
    }
    return this;
  }

  /** Cara plana de un contorno con sus agujeros. */
  private cap(frame: (u: number, v: number, w: number) => Triple, contour: readonly Pair[], holes: ReadonlyArray<readonly Pair[]>, w: number, facing: 1 | -1) {
    const vectors = (loop: readonly Pair[]) => loop.map(([x, y]) => new THREE.Vector2(x, y));
    const faces = THREE.ShapeUtils.triangulateShape(vectors(contour), holes.map(vectors));
    const normal = frame(0, 0, facing);
    const ids = [...contour, ...holes.flat()].map(([u, v]) => this.vertex(frame(u, v, w), normal));
    for (const [a, b, c] of faces) {
      if (facing > 0) this.index.push(ids[a], ids[b], ids[c]);
      else this.index.push(ids[a], ids[c], ids[b]);
    }
  }

  /** Caja recta con los cantos matados. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, { radius = 0.6, bevel = 0.5, back = 0, open0 = true }: { radius?: number; bevel?: number; back?: number; open0?: boolean } = {}): this {
    return this.extrude("z", roundedRect(x0, y0, x1, y1, radius, 2), z0, z1, { bevel0: back, bevel1: bevel, open0 });
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("aColor", new THREE.Uint8BufferAttribute(this.colors.map(clampByte), 3, true));
    geometry.setAttribute("aSurface", new THREE.Uint8BufferAttribute(this.surfaces.map(clampByte), 4, true));
    geometry.setIndex(this.index);
    return geometry;
  }
}

const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

/** Normal a la izquierda de un tramo: hacia dentro de la pieza. */
function leftOf(from: Pair, to: Pair): Pair {
  const [x, y] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(x, y) || 1;
  return [-y / length, x / length];
}

// ---------------------------------------------------------------------------
// Aparatos
// ---------------------------------------------------------------------------

/** Perfil de lado de un aparato modular, en (y, z): bornas atrás y el frontal, de 45 mm, asomando. */
function deviceProfile(): Pair[] {
  const half = MM.deviceHeight / 2;
  const { shoulder, nose } = MM;
  const window = MM.window / 2;
  return [
    [-half, 16],
    [half, 16],
    [half, shoulder - 1.6],
    [half - 1.6, shoulder],
    [window + 1.6, shoulder],
    [window - 0.7, nose - 1.4],
    [window - 2.1, nose],
    [-window + 2.1, nose],
    [-window + 0.7, nose - 1.4],
    [-window - 1.6, shoulder],
    [-half + 1.6, shoulder],
    [-half, shoulder - 1.6],
  ];
}

/** Aparatos que son dos polos juntos: llevan junta en medio. */
const isPair = (item: Device3D) => item.modules === 2 && (item.device.kind === "iga" || item.device.kind === "pia");

/** Entradas de cable de un aparato: oscuras, en la cara de arriba y en la de abajo. */
function wireMouths(mesher: Mesher, scene: Scene3D, item: Device3D) {
  const spec = DEVICES[item.device.kind];
  mesher.paint(FINISH.recess);
  for (const [list, dir] of [
    [spec.top, 1],
    [spec.bottom, -1],
  ] as const)
    for (const terminal of list) {
      const [x, y, z] = scene.terminals[`${item.device.id}.${terminal.key}`].mouth;
      const at = y + dir * 0.06;
      const [w, d] = [3.5, 4.6];
      const points: [Triple, Triple, Triple, Triple] = [
        [x - w, at, z - d],
        [x + w, at, z - d],
        [x + w, at, z + d],
        [x - w, at, z + d],
      ];
      mesher.quad(dir > 0 ? [points[3], points[2], points[1], points[0]] : points, [0, dir, 0]);
    }
}

function addDevice(mesher: Mesher, scene: Scene3D, item: Device3D) {
  const profile = deviceProfile().map(([y, z]) => [item.y + y, z] as const);
  // La luz llega peor al escalón entre las bornas y el frontal
  const shade = ([, y, z]: Triple) => {
    const from = Math.abs(y - item.y) - MM.window / 2;
    const step = z >= MM.shoulder - 0.1 && z < MM.shoulder + 0.1 && from < 4 ? 0.72 : 1;
    return step * (z < 20 ? 0.55 : 1);
  };
  mesher.paint(FINISH.device, shade);
  const parts = isPair(item) ? 2 : 1;
  const width = (item.x1 - item.x0) / parts;
  for (let part = 0; part < parts; part++) {
    const x0 = item.x0 + part * width;
    mesher.extrude("x", profile, x0 + 0.22, x0 + width - 0.22, { bevel0: 0.45, bevel1: 0.45 });
  }
  wireMouths(mesher, scene, item);
}

/** Hueco oscuro del frontal por el que asoma la palanca. `lift`: lo que sobresale, para que quede por encima de los rótulos. */
function leverSlot(mesher: Mesher, x: number, y: number, width: number, height: number, lift = 0.08) {
  mesher.paint(FINISH.recess);
  mesher.extrude("z", roundedRect(x - width / 2, y - height / 2, x + width / 2, y + height / 2, 1.4, 3), MM.nose - 0.4, MM.nose + lift, { open0: true });
}

export interface LeverSpot {
  device: Device3D;
  /** Centro del eje de giro. */
  x: number;
  y: number;
  shape: "single" | "double" | "small";
}

export interface ButtonSpot {
  device: Device3D;
  x: number;
  y: number;
}

/** Piloto o ruleta de los aparatos de mando. */
export interface LampSpot {
  device: Device3D;
  x: number;
  y: number;
}

export interface Controls {
  levers: LeverSpot[];
  tests: ButtonSpot[];
  pilots: LampSpot[];
  dials: ButtonSpot[];
}

/** Altura de la palanca respecto al centro del aparato. */
export const LEVER_Y = -4.6;
/** Giro de la palanca: subida, bajada y a medias cuando ha saltado. */
export const LEVER = { up: -0.55, down: 0.6, tripped: 0.2 } as const;
/** Eje de la palanca, algo por detrás del frontal. */
export const LEVER_AXIS_Z = MM.nose - 4;

/** Qué se mueve o se enciende en el frontal de cada aparato. */
export function controlsOf(scene: Scene3D): Controls {
  const out: Controls = { levers: [], tests: [], pilots: [], dials: [] };
  for (const item of scene.devices) {
    const x = (item.x0 + item.x1) / 2;
    const quarter = (item.x1 - item.x0) / 4;
    const { kind } = item.device;
    if (kind === "iga" || (kind === "pia" && item.modules === 2)) out.levers.push({ device: item, x, y: item.y + LEVER_Y, shape: "double" });
    else if (kind === "pia") out.levers.push({ device: item, x, y: item.y + LEVER_Y, shape: "single" });
    else if (kind === "id") {
      out.levers.push({ device: item, x: x - quarter + 0.6, y: item.y + LEVER_Y, shape: "single" });
      out.tests.push({ device: item, x: x + quarter - 0.4, y: item.y - 12.6 });
    } else if (kind === "tele") {
      out.levers.push({ device: item, x, y: item.y + LEVER_Y, shape: "small" });
      out.pilots.push({ device: item, x, y: item.y - 16.5 });
    } else if (kind === "mint") {
      out.dials.push({ device: item, x, y: item.y - 4 });
      out.pilots.push({ device: item, x, y: item.y - 16.5 });
    } else out.pilots.push({ device: item, x, y: item.y - 14.5 });
  }
  return out;
}

/** Palanca con la punta hacia quien mira, girando sobre el eje x en el origen. */
export function leverGeometry(shape: LeverSpot["shape"]): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint({ ...FINISH.lever, color: "#ffffff" });
  const paddle = (x0: number, x1: number, length: number, base: number, tip: number) => {
    const profile: Pair[] = [
      [-base, -3],
      [base, -3],
      [base, 3],
      [tip + 0.35, length - 1.4],
      [tip - 0.7, length],
      [-tip + 0.7, length],
      [-tip - 0.35, length - 1.4],
      [-base, 3],
    ];
    mesher.extrude("x", profile, x0, x1, { bevel0: 0.55, bevel1: 0.55 });
    // Estrías para el dedo
    for (const at of [-0.9, 0.9]) mesher.extrude("x", [[at - 0.25, length - 0.3], [at + 0.25, length - 0.3], [at + 0.25, length + 0.28], [at - 0.25, length + 0.28]], x0 + 1.2, x1 - 1.2);
  };
  /** I en la cara de abajo, que es la que se ve con la palanca subida, y O en la de arriba. */
  const marks = (x: number, length: number, base: number, tip: number, size: number) => {
    /** Medio grueso de la palanca a cada altura. */
    const half = (z: number) => base + ((tip + 0.35 - base) * (z - 3)) / (length - 4.4);
    const middle = length * 0.56;
    const [from, to] = [middle - size, middle + size];
    mesher.paint({ color: "#ffffff", rough: 0.5, metal: 0 }, 1, true);
    mesher.extrude("x", [[-half(from) - 0.12, from], [-half(from) + 0.3, from], [-half(to) + 0.3, to], [-half(to) - 0.12, to]], x - 0.45, x + 0.45);
    const ring = (radius: number) => circle(middle, x, radius, 18);
    mesher.extrude("y", ring(size * 0.92), half(middle) - 0.4, half(middle) + 0.24, { holes: [ring(size * 0.92 - 0.75)] });
  };
  if (shape === "double") {
    paddle(-13.4, -4.6, 15, 3.4, 2.3);
    paddle(4.6, 13.4, 15, 3.4, 2.3);
    // Barra que une los dos polos
    mesher.extrude("x", [[-2.1, 9.8], [2.1, 9.8], [2.1, 13.6], [-2.1, 13.6]], -4.8, 4.8, { bevel0: 0, bevel1: 0 });
    for (const x of [-9, 9]) marks(x, 15, 3.4, 2.3, 2.3);
  } else if (shape === "single") {
    paddle(-4.5, 4.5, 15, 3.4, 2.3);
    marks(0, 15, 3.4, 2.3, 2.3);
  } else {
    paddle(-3, 3, 10.5, 2.4, 1.7);
    marks(0, 10.5, 2.4, 1.7, 1.5);
  }
  return mesher.geometry();
}

/** Botón de prueba con su T en relieve. */
export function testGeometry(): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint(FINISH.ink).box(-5, 5, -5, 5, -1, 0.3, { radius: 1.6, bevel: 0.2 });
  mesher.paint(FINISH.test).box(-4.2, 4.2, -4.2, 4.2, 0, 3, { radius: 1.2, bevel: 0.7 });
  mesher.paint(FINISH.ink);
  mesher.box(-2.4, 2.4, 1.3, 2.5, 2.8, 3.25, { radius: 0.1, bevel: 0 });
  mesher.box(-0.65, 0.65, -2.5, 1.4, 2.8, 3.25, { radius: 0.1, bevel: 0 });
  return mesher.geometry();
}

/** Ruleta del automático de escalera. */
export function dialGeometry(): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint(FINISH.knob).extrude("z", circle(0, 0, 5.6, 28), 0, 3.6, { bevel1: 0.7, open0: true });
  mesher.paint(FINISH.ink).box(-0.6, 0.6, 0.6, 5, 3.4, 3.95, { radius: 0.3, bevel: 0 });
  return mesher.geometry();
}

/** Casquete de media esfera, algo aplastado: pilotos y bombillas. */
function dome(mesher: Mesher, radius: number, height: number, z0: number, steps: number) {
  const rings = Math.max(3, Math.round(steps / 4));
  const ids: number[][] = [];
  for (let ring = 0; ring <= rings; ring++) {
    const angle = (ring / rings) * (Math.PI / 2);
    const [flat, up] = [Math.cos(angle), Math.sin(angle)];
    ids.push(
      Array.from({ length: steps + 1 }, (_, step) => {
        const turn = (step / steps) * Math.PI * 2;
        const [x, y] = [Math.cos(turn), Math.sin(turn)];
        const tilt = Math.hypot(flat / radius, up / height);
        return mesher.vertex([x * flat * radius, y * flat * radius, z0 + up * height], [(x * flat) / radius / tilt, (y * flat) / radius / tilt, up / height / tilt]);
      }),
    );
  }
  for (let ring = 0; ring < rings; ring++)
    for (let step = 0; step < steps; step++) {
      mesher.triangle(ids[ring][step], ids[ring][step + 1], ids[ring + 1][step + 1]);
      mesher.triangle(ids[ring][step], ids[ring + 1][step + 1], ids[ring + 1][step]);
    }
}

/** Piloto de los aparatos de mando. */
export function pilotGeometry(): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint(FINISH.lamp);
  dome(mesher, 2.1, 1.5, 0, 16);
  return mesher.geometry();
}

/** Lo que se enciende en la placa de cada circuito: la bombilla o el cerco del enchufe. */
export function loadGeometry(shape: "light" | "socket"): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint(FINISH.lamp);
  if (shape === "light") dome(mesher, 4.7, 5.6, 1.2, 24);
  else mesher.extrude("z", circle(0, 0, 7.1, 30), 0.05, 0.95, { holes: [circle(0, 0, 6.25, 30)], bevel1: 0.25, open0: true });
  return mesher.geometry();
}

/** Tecla del pulsador, que se hunde al tocarla. */
export function pushGeometry(): THREE.BufferGeometry {
  const mesher = new Mesher();
  mesher.paint(FINISH.plate).extrude("z", circle(0, 0, 5.3, 26), -1.6, 2.2, { bevel1: 0.6, open0: true });
  mesher.paint(FINISH.ink);
  // Dibujo de campana o timbre: un punto y un arco bastan para saber que se pulsa
  mesher.extrude("z", circle(0, 0, 1, 14), 2, 2.42, { open0: true });
  return mesher.geometry();
}

/** Tornillo de una borna con su collar. `aPart`: 0 collar, 1 fondo, 2 cabeza y 3 ranura (lo colorea el sombreador). */
export function screwGeometry(): THREE.BufferGeometry {
  const mesher = new Mesher();
  const parts: number[] = [];
  let done = 0;
  const mark = (part: number) => {
    const total = mesher.count;
    while (done < total) {
      parts.push(part);
      done++;
    }
  };
  mesher.paint(FINISH.collar).extrude("z", circle(0, 0, 4.02, 24), -0.5, 1.1, { holes: [circle(0, 0, 3.35, 24)], bevel1: 0.22, open0: true });
  mark(0);
  mesher.paint(FINISH.recess).extrude("z", circle(0, 0, 3.4, 24), -0.3, 0.06, { open0: true });
  mark(1);
  mesher.paint(FINISH.screw).extrude("z", circle(0, 0, 2.62, 22), 0, 0.72, { bevel1: 0.3, open0: true });
  mark(2);
  mesher.paint(FINISH.ink);
  mesher.box(-1.85, 1.85, -0.36, 0.36, 0.6, 0.76, { radius: 0.05, bevel: 0 });
  mesher.box(-0.36, 0.36, -1.85, 1.85, 0.6, 0.765, { radius: 0.05, bevel: 0 });
  mark(3);
  const geometry = mesher.geometry();
  geometry.setAttribute("aPart", new THREE.Float32BufferAttribute(parts, 1));
  return geometry;
}

// ---------------------------------------------------------------------------
// Caja, carril, pletina y tubos
// ---------------------------------------------------------------------------

/** Lo que sobresale la caja de sus paredes interiores. */
const SHELL = { radius: 9, inner: 6.5 } as const;
/** Largo de los tubos por fuera de la caja. */
export const TUBE = { radius: 7.7, below: 20, arrivalRadius: 15, above: 96 } as const;
/** Placa de cada circuito, debajo de la caja: su centro y su tamaño. */
export const PLATE = { y: -31, half: 8.1, depth: 5 } as const;

/** Tubo corrugado a lo alto, entre dos alturas. */
function corrugated(mesher: Mesher, x: number, z: number, radius: number, y0: number, y1: number, steps: number, pitch = 3) {
  const rings = Math.max(2, Math.round((y1 - y0) / pitch));
  const height = (y1 - y0) / rings;
  for (let ring = 0; ring < rings; ring++) {
    const from = y0 + ring * height;
    // Cada anilla sube y baja: se ve estriado sin más vértices que los justos
    const profile: Array<readonly [y: number, r: number]> = [
      [from, radius * 0.93],
      [from + height * 0.3, radius],
      [from + height * 0.7, radius],
      [from + height, radius * 0.93],
    ];
    for (let part = 0; part + 1 < profile.length; part++) {
      const [ya, ra] = profile[part];
      const [yb, rb] = profile[part + 1];
      const tilt = (ra - rb) / (yb - ya);
      const flat = 1 / Math.hypot(1, tilt);
      for (let step = 0; step < steps; step++) {
        const angles = [step, step + 1].map((at) => (at / steps) * Math.PI * 2);
        const normal = (angle: number): Triple => [Math.sin(angle) * flat, tilt * flat, Math.cos(angle) * flat];
        const at = (angle: number, y: number, r: number): Triple => [x + Math.sin(angle) * r, y, z + Math.cos(angle) * r];
        const ids = [mesher.vertex(at(angles[0], ya, ra), normal(angles[0])), mesher.vertex(at(angles[1], ya, ra), normal(angles[1])), mesher.vertex(at(angles[1], yb, rb), normal(angles[1])), mesher.vertex(at(angles[0], yb, rb), normal(angles[0]))];
        mesher.triangle(ids[0], ids[1], ids[2]);
        mesher.triangle(ids[0], ids[2], ids[3]);
      }
    }
  }
}

/** Fondo de un tubo visto por la boca. */
function tubeMouth(mesher: Mesher, x: number, z: number, radius: number, y: number, up: 1 | -1, steps: number) {
  mesher.paint(FINISH.tubeDark);
  mesher.extrude("y", circle(z, x, radius * 0.86, steps), up > 0 ? y - 1 : y + 0.1, up > 0 ? y - 0.1 : y + 1, { open0: up > 0, open1: up < 0 });
}

function addBox(mesher: Mesher, scene: Scene3D) {
  const { box } = scene;
  const { wall } = MM;
  const outer = roundedRect(box.left - wall, box.bottom - wall, box.right + wall, box.top + wall, SHELL.radius, 6);
  const inner = roundedRect(box.left, box.bottom, box.right, box.top, SHELL.inner, 6);
  // Por dentro llega menos luz cuanto más al fondo
  const inside = ([x, y, z]: Triple) => {
    const deep = 1 - z / MM.cover;
    const edge = Math.min(x - box.left, box.right - x, y - box.bottom, box.top - y);
    return edge > -0.6 && z < MM.cover - 1 ? 1 - 0.42 * deep : 1;
  };
  mesher.paint(FINISH.box).extrude("z", outer, 0.4, MM.cover - 0.6, { holes: [inner], bevel0: 0, bevel1: 1, open0: true, shade: inside });
}

/** Fondo de la caja: una rejilla de puntos, para que la sombra de los cantos se vea suave. */
function addBack(mesher: Mesher, scene: Scene3D) {
  const { box } = scene;
  const near = 34;
  const shade = ([x, y]: Triple) => {
    const edge = Math.min(x - box.left, box.right - x, y - box.bottom, box.top - y);
    return 0.52 + 0.33 * Math.min(1, Math.max(0, edge) / near);
  };
  mesher.paint(FINISH.boxInside, shade);
  const cuts = (from: number, to: number) => [from, from + near * 0.35, from + near, to - near, to - near * 0.35, to];
  const xs = cuts(box.left, box.right);
  const ys = cuts(box.bottom, box.top);
  for (let i = 0; i + 1 < xs.length; i++)
    for (let j = 0; j + 1 < ys.length; j++)
      mesher.quad(
        [
          [xs[i], ys[j], MM.wall],
          [xs[i + 1], ys[j], MM.wall],
          [xs[i + 1], ys[j + 1], MM.wall],
          [xs[i], ys[j + 1], MM.wall],
        ],
        [0, 0, 1],
      );
}

function addRails(mesher: Mesher, scene: Scene3D) {
  const half = MM.railHeight / 2;
  for (const row of scene.rows) {
    const x0 = row.x0 - 7;
    const x1 = row.x1 + 7;
    // Perfil omega de 35 mm: fondo y dos alas
    const profile: Pair[] = [
      [-13.5, 9.6],
      [13.5, 9.6],
      [13.5, 16.8],
      [half, 16.8],
      [half, 18],
      [12.2, 18],
      [12.2, 10.9],
      [-12.2, 10.9],
      [-12.2, 18],
      [-half, 18],
      [-half, 16.8],
      [-13.5, 16.8],
    ];
    mesher.paint(FINISH.rail).extrude("x", profile.map(([y, z]) => [row.y + y, z] as const), x0, x1, { shade: 0.96 });
    mesher.paint(FINISH.slot);
    for (let x = x0 + 8; x + 12 < x1; x += 25) mesher.extrude("z", roundedRect(x, row.y - 3, x + 14, row.y + 3, 3, 4), 10.4, 11, { open0: true });
  }
}

function addBar(mesher: Mesher, scene: Scene3D) {
  const { bar, terminals } = scene;
  mesher.paint(FINISH.brass, 0.92).box(bar.x0, bar.x1, bar.bottom, bar.top, bar.back, bar.front, { radius: 0.5, bevel: 0.7 });
  // Soportes aislantes
  const feet = bar.x1 - bar.x0 > 60 ? [bar.x0 + 3, bar.x1 - 3] : [(bar.x0 + bar.x1) / 2];
  for (const x of feet) {
    mesher.paint(FINISH.feet, 0.85).box(x - 5, x + 5, bar.bottom - 3, bar.top + 3, MM.wall, bar.back, { radius: 1.2, bevel: 0.8 });
    mesher.paint(FINISH.feet).box(x - 3.4, x + 3.4, bar.bottom - 1.6, bar.top + 1.6, bar.back, bar.front + 0.9, { radius: 1, bevel: 0.6 });
  }
  // Agujeros por los que entran los cables, por debajo
  mesher.paint(FINISH.recess);
  for (const terminal of Object.values(terminals)) {
    if (terminal.kind !== "bar") continue;
    const [x, y, z] = terminal.mouth;
    mesher.extrude("y", circle(z, x, 2.7, 14), y - 0.1, y + 0.2, { open1: true });
  }
}

/** z del centro de los tubos: caben los tres conductores. */
export const TUBE_Z = (PLANE.up + PLANE.earth) / 2;

function addTubes(mesher: Mesher, scene: Scene3D, steps: number) {
  const { box, arrival } = scene;
  for (const outlet of scene.outlets) {
    mesher.paint(FINISH.tube);
    corrugated(mesher, outlet.x, TUBE_Z, TUBE.radius, MM.wall - 2, MM.tubeMouth, steps, 2.6);
    // El borde de la boca y el fondo
    mesher.extrude("y", circle(TUBE_Z, outlet.x, TUBE.radius * 0.96, steps), MM.tubeMouth - 0.6, MM.tubeMouth, { holes: [circle(TUBE_Z, outlet.x, TUBE.radius * 0.8, steps)], open0: true });
    tubeMouth(mesher, outlet.x, TUBE_Z, TUBE.radius, MM.tubeMouth - 1.4, 1, steps);
    mesher.paint(FINISH.tube);
    corrugated(mesher, outlet.x, TUBE_Z, TUBE.radius, -MM.wall - TUBE.below, -MM.wall, steps);
  }
  const top = box.top + MM.wall;
  mesher.paint(FINISH.tube);
  corrugated(mesher, arrival.x, TUBE_Z, TUBE.arrivalRadius, top, top + TUBE.above, steps + 8, 4);
  corrugated(mesher, arrival.x, TUBE_Z, TUBE.arrivalRadius, box.top - 9, box.top, steps + 8, 4);
  mesher.extrude("y", circle(TUBE_Z, arrival.x, TUBE.arrivalRadius * 0.96, steps + 8), box.top - 9, box.top - 8.4, { holes: [circle(TUBE_Z, arrival.x, TUBE.arrivalRadius * 0.82, steps + 8)], open1: true });
  tubeMouth(mesher, arrival.x, TUBE_Z, TUBE.arrivalRadius, box.top - 7.4, -1, steps + 8);
}

/** Lo que hay al final del tubo: una lámpara, un enchufe o un pulsador. */
export type LoadShape = "light" | "socket" | "push";
export const loadShape = (outlet: Outlet3D): LoadShape => (outlet.kind === "push" ? "push" : outlet.kind === "lamp" || outlet.circuit?.icon === "light" ? "light" : "socket");

function addPlates(mesher: Mesher, scene: Scene3D) {
  const { half, y, depth } = PLATE;
  for (const outlet of scene.outlets) {
    const { x } = outlet;
    const shape = loadShape(outlet);
    const z = TUBE_Z - depth / 2;
    if (shape === "light") {
      mesher.paint(FINISH.plate).extrude("z", circle(x, y, half, 28), z, z + depth, { bevel0: 0.8, bevel1: 1.1 });
      mesher.paint(FINISH.deviceDark).extrude("z", circle(x, y, 5.6, 24), z + depth, z + depth + 1.4, { bevel1: 0.4, open0: true });
      continue;
    }
    mesher.paint(FINISH.plate).extrude("z", roundedRect(x - half, y - half, x + half, y + half, 2.4, 4), z, z + depth, { bevel0: 0.8, bevel1: 1.1 });
    if (shape === "socket") {
      // Base de enchufe: cerco, fondo hundido, alvéolos y las dos patillas de tierra
      mesher.paint(FINISH.plate).extrude("z", circle(x, y, 6.2, 28), z + depth, z + depth + 1.5, { holes: [circle(x, y, 5.3, 28)], bevel1: 0.35, open0: true });
      mesher.paint(FINISH.deviceDark, 0.86).extrude("z", circle(x, y, 5.35, 28), z + depth, z + depth + 0.12, { open0: true });
      mesher.paint(FINISH.recess);
      for (const side of [-1, 1]) mesher.extrude("z", circle(x + side * 2.3, y, 0.95, 12), z + depth, z + depth + 0.24, { open0: true });
      mesher.paint(FINISH.screw);
      for (const side of [-1, 1]) mesher.box(x - 0.8, x + 0.8, y + side * 4.6 - 0.75, y + side * 4.6 + 0.75, z + depth, z + depth + 1, { radius: 0.2, bevel: 0.2 });
    } else mesher.paint(FINISH.deviceDark).extrude("z", circle(x, y, 6.1, 28), z + depth, z + depth + 0.5, { open0: true });
  }
}

/** Todo lo que no se mueve, menos los tornillos y los cables. */
export function buildBody(scene: Scene3D, steps: number): THREE.BufferGeometry {
  const mesher = new Mesher();
  addBack(mesher, scene);
  addBox(mesher, scene);
  addRails(mesher, scene);
  addBar(mesher, scene);
  addTubes(mesher, scene, steps);
  addPlates(mesher, scene);
  for (const item of scene.devices) addDevice(mesher, scene, item);
  for (const { x, y, shape } of controlsOf(scene).levers) leverSlot(mesher, x, y, shape === "double" ? 29 : shape === "single" ? 10.6 : 7.4, shape === "small" ? 14 : 19);
  return mesher.geometry();
}

/** La caja, sin nada dentro. */
export function buildCase(scene: Scene3D): THREE.BufferGeometry {
  const mesher = new Mesher();
  addBox(mesher, scene);
  return mesher.geometry();
}

/**
 * Lo que asoma por las ventanas de la tapa: el frontal de cada aparato, con el
 * hueco de su palanca. Con la tapa puesta se ve igual que el cuadro entero y es
 * mucho más ligero (es el que se ve con la cámara).
 */
export function buildFronts(scene: Scene3D): THREE.BufferGeometry {
  const mesher = new Mesher();
  const half = MM.window / 2;
  const from = MM.shoulder;
  // Por la rendija de cada ventana se ve oscuro, no la pared
  mesher.paint(FINISH.recess);
  for (const row of scene.rows) mesher.extrude("z", roundedRect(row.x0 - 2, row.y - half - 2, row.x1 + 2, row.y + half + 2, 1, 2), from, from + 1, { open0: true });
  for (const item of scene.devices) {
    const nose: Pair[] = [
      [-half - 0.2, from + 0.5],
      [half + 0.2, from + 0.5],
      [half - 0.7, MM.nose - 1.4],
      [half - 2.1, MM.nose],
      [-half + 2.1, MM.nose],
      [-half + 0.7, MM.nose - 1.4],
    ];
    const parts = isPair(item) ? 2 : 1;
    const width = (item.x1 - item.x0) / parts;
    mesher.paint(FINISH.device);
    for (let part = 0; part < parts; part++) {
      const x0 = item.x0 + part * width;
      mesher.extrude("x", nose.map(([y, z]) => [item.y + y, z] as const), x0 + 0.22, x0 + width - 0.22, { bevel0: 0.45, bevel1: 0.45 });
    }
  }
  for (const { x, y, shape } of controlsOf(scene).levers) leverSlot(mesher, x, y, shape === "double" ? 29 : shape === "single" ? 10.6 : 7.4, shape === "small" ? 14 : 19, 0.3);
  return mesher.geometry();
}

/** Ancho del cerco que rodea cada fila en la tapa. */
export const RIM = 5;

/** Tapa con sus ventanas: donde no hay aparatos, tapa ciega. */
export function buildCover(scene: Scene3D): THREE.BufferGeometry {
  const { box } = scene;
  const { wall, cover } = MM;
  const mesher = new Mesher();
  const half = MM.window / 2 + 0.6;
  const windows = scene.rows.flatMap((row) => {
    // Un hueco por cada tramo seguido de aparatos
    const spans: Array<[number, number]> = [];
    for (const item of scene.devices.filter((device) => device.y === row.y)) {
      const last = spans[spans.length - 1];
      if (last && item.x0 - last[1] < 0.1) last[1] = item.x1;
      else spans.push([item.x0, item.x1]);
    }
    return spans.map(([x0, x1]) => roundedRect(x0 - 0.4, row.y - half, x1 + 0.4, row.y + half, 1, 2));
  });
  const outer = roundedRect(box.left - wall, box.bottom - wall, box.right + wall, box.top + wall, SHELL.radius, 6);
  mesher.paint(FINISH.cover).extrude("z", outer, cover, cover + 3.4, { holes: windows, bevel0: 0, bevel1: 0.9 });
  // Cerco en relieve alrededor de cada fila de ventanas
  for (const row of scene.rows) mesher.extrude("z", roundedRect(row.x0 - RIM, row.y - half - RIM, row.x1 + RIM, row.y + half + RIM, 3.4, 5), cover + 3.2, cover + 5, { holes: [roundedRect(row.x0 - 1.4, row.y - half - 1.4, row.x1 + 1.4, row.y + half + 1.4, 1.4, 4)], bevel1: 0.8, open0: true });
  // Tapas ciegas, una por módulo
  mesher.paint(FINISH.blank);
  for (const row of scene.rows)
    for (const [x0, x1] of row.free) {
      const count = Math.round((x1 - x0) / MM.module);
      for (let at = 0; at < count; at++) mesher.box(x0 + at * MM.module + 0.35, x0 + (at + 1) * MM.module - 0.35, row.y - half + 1, row.y + half - 1, cover + 3, cover + 4.3, { radius: 0.8, bevel: 0.5 });
    }
  // Tornillos de la tapa
  for (const x of [box.left + 9, box.right - 9])
    for (const y of [box.bottom + 9, box.top - 9]) {
      mesher.paint(FINISH.deviceDark).extrude("z", circle(x, y, 4, 20), cover + 3.2, cover + 4.4, { bevel1: 0.5, open0: true });
      mesher.paint(FINISH.ink).box(x - 2.6, x + 2.6, y - 0.4, y + 0.4, cover + 4.2, cover + 4.5, { radius: 0.1, bevel: 0 });
    }
  return mesher.geometry();
}

/** Puerta: el marco, macizo. El cristal ahumado va aparte. La bisagra queda en x = 0. */
export function buildDoor(scene: Scene3D): { frame: THREE.BufferGeometry; glass: THREE.BufferGeometry; hinge: number } {
  const { box } = scene;
  const { wall, cover, door } = MM;
  const hinge = box.left - wall;
  const [x0, x1] = [0.4, box.right + wall - hinge - 0.4];
  const [y0, y1] = [box.bottom - wall + 0.4, box.top + wall - 0.4];
  const outer = roundedRect(x0, y0, x1, y1, SHELL.radius, 6);
  const rim = 11;
  const inner = roundedRect(x0 + rim, y0 + rim, x1 - rim, y1 - rim, 4, 4);
  const from = cover + 3.9;
  const frame = new Mesher();
  frame.paint(FINISH.box).extrude("z", outer, from, door, { holes: [inner], bevel0: 0.4, bevel1: 1.6 });
  // Tirador
  const middle = (y0 + y1) / 2;
  frame.paint(FINISH.deviceDark).box(x1 - 8.4, x1 - 2.8, middle - 15, middle + 15, door - 0.6, door + 2.6, { radius: 2, bevel: 0.9 });
  const glass = new Mesher();
  glass.paint(finish("#2c3634", 0.12)).extrude("z", roundedRect(x0 + rim - 1, y0 + rim - 1, x1 - rim + 1, y1 - rim + 1, 4, 4), door - 5, door - 2.6);
  return { frame: frame.geometry(), glass: glass.geometry(), hinge };
}
