// Ladrillos de las piezas del visor: listas de números que crecen, copias de una
// misma pieza (con su sitio, tamaño, color, luz y canto) y mallas sueltas. Lo
// usan datos.ts, obra.ts, mecanismos.ts y muebles.ts, dentro del trabajador.
//
// Aquí no se usa three.js ni el DOM: solo cuentas.

import type { Light } from "@/lib/planos/luz";

/** Pieza que se puede juntar con las de otras plantas en una sola llamada de dibujo. */
export interface MeshChunk {
  /** Número de vértices. */
  count: number;
  attributes: Record<string, Float32Array>;
  /** Índices de los triángulos (o `null` si son líneas sueltas). */
  index: Uint32Array | null;
}

/** Copias de una misma pieza (caja, cilindro...) con su posición, giro y tamaño. */
export interface InstanceChunk {
  count: number;
  /** 16 números por copia (matriz por columnas). */
  matrices: Float32Array;
  /** Color de cada copia, en espacio lineal. */
  colors: Float32Array;
  /**
   * Canal de cada copia: índice en la lista de canales del trozo, número de
   * hoja en la carpintería, −1 si no tiene, −2 si es de obra (y sigue al tema)
   * o −3 si es de obra con color propio. En los muebles, su acabado (`FINISH`).
   */
  channels: Float32Array;
  floors: Float32Array;
  /** Opacidad de cada copia (1 = maciza). En los muebles, lo ancho que es por abajo respecto a por arriba. */
  opacity: Float32Array;
  /** Símbolo del mecanismo al que pertenece cada copia (su número en `SYMBOL_KEYS`), o −1 si no es de un mecanismo. En los muebles, altura de su centro sobre el suelo. */
  symbols: Float32Array;
  /** 4 números por copia: luz de día y de lámparas donde está (0–1), estancia de la que recibe la luz y canto matado en metros. */
  lights: Float32Array;
  /** Ancho de cada copia en metros, si van de la más ancha a la más fina (ver `widestFirst`). */
  widths?: Float32Array;
}

/** Tipos de copias: cada uno es una sola llamada de dibujo para todo el edificio. */
export type InstanceKind = "litBox" | "litCylinder" | "socketFace" | "unlitBox" | "lampDome" | "glassBox" | "joinery" | FurnitureInstance;

/** Copias de los muebles: van aparte (se piden después y se pueden quitar). `Soft` son las cajas mullidas, que de lejos aún enseñan su canto. Ver `muebles.ts`. */
export type FurnitureInstance = "furnitureBox" | "furnitureSoft" | "furnitureRound" | "furnitureGlass";

/** De qué está hecha cada parte de un mueble: brillo, veta, tejido y reflejo los pinta `materiales.ts`. */
export const FINISH = { matt: 0, wood: 1, fabric: 2, metal: 3, gloss: 4, leaf: 5, mirror: 6 } as const;

/** Estancias que caben en una fila de la tabla de lámparas. */
export const ROOM_TABLE_WIDTH = 256;

/** Columna de una estancia en la tabla de lámparas (0 = ninguna). */
export const roomSlot = (roomId: number): number => (roomId <= 0 ? 0 : ((roomId - 1) % (ROOM_TABLE_WIDTH - 1)) + 1);

/** Color #rrggbb a valores lineales (como los usa three.js para la luz). */
export function linearRgb(hex: string): [number, number, number] {
  const known = parsed.get(hex);
  if (known) return known;
  const value = Number.parseInt(hex.replace("#", ""), 16);
  const channel = (byte: number) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const result: [number, number, number] = [channel((value >> 16) & 255), channel((value >> 8) & 255), channel(value & 255)];
  parsed.set(hex, result);
  return result;
}
const parsed = new Map<string, [number, number, number]>();

/** Lista de números que crece sin copiar a cada paso. */
export class Floats {
  array: Float32Array;
  length = 0;
  constructor(capacity = 1024) {
    this.array = new Float32Array(capacity);
  }
  push(...values: number[]) {
    if (this.length + values.length > this.array.length) {
      const next = new Float32Array(Math.max(this.array.length * 2, this.length + values.length));
      next.set(this.array.subarray(0, this.length));
      this.array = next;
    }
    for (const value of values) this.array[this.length++] = value;
  }
  done(): Float32Array {
    return this.array.slice(0, this.length);
  }
}

export class Indices {
  array = new Uint32Array(1024);
  length = 0;
  push(...values: number[]) {
    if (this.length + values.length > this.array.length) {
      const next = new Uint32Array(Math.max(this.array.length * 2, this.length + values.length));
      next.set(this.array.subarray(0, this.length));
      this.array = next;
    }
    for (const value of values) this.array[this.length++] = value;
  }
  done(): Uint32Array {
    return this.array.slice(0, this.length);
  }
}

/** Matriz de una copia: sitio (t), giro alrededor de Y (del grupo) y de X (de la pieza) y tamaño (s). */
function compose(target: Floats, tx: number, ty: number, tz: number, rotY: number, rotX: number, sx: number, sy: number, sz: number) {
  const cy = Math.cos(rotY);
  const sY = Math.sin(rotY);
  const cx = Math.cos(rotX);
  const sX = Math.sin(rotX);
  // R = Ry · Rx; columnas de R multiplicadas por la escala.
  const r00 = cy;
  const r01 = sY * sX;
  const r02 = sY * cx;
  const r10 = 0;
  const r11 = cx;
  const r12 = -sX;
  const r20 = -sY;
  const r21 = cy * sX;
  const r22 = cy * cx;
  target.push(r00 * sx, r10 * sx, r20 * sx, 0, r01 * sy, r11 * sy, r21 * sy, 0, r02 * sz, r12 * sz, r22 * sz, 0, tx, ty, tz, 1);
}

/** Cómo es una copia, además de su sitio y su tamaño. */
export interface InstanceLook {
  color: string;
  channel?: number;
  opacity?: number;
  symbol?: number;
  /** Luz del sitio y estancia de la que la recibe. */
  light?: Light;
  room?: number;
  /** Canto matado, en metros. */
  bevel?: number;
  rotX?: number;
}

const NEUTRAL_LIGHT: Light = { day: 0.6, lamp: 0 };

/** Juego de copias en construcción. */
export class Instances {
  matrices = new Floats(16 * 64);
  colors = new Floats(3 * 64);
  channels = new Floats(64);
  floors = new Floats(64);
  opacity = new Floats(64);
  symbols = new Floats(64);
  lights = new Floats(4 * 64);
  count = 0;
  add(tx: number, ty: number, tz: number, rotY: number, sx: number, sy: number, sz: number, floor: number, look: InstanceLook) {
    const light = look.light ?? NEUTRAL_LIGHT;
    compose(this.matrices, tx, ty, tz, rotY, look.rotX ?? 0, sx, sy, sz);
    this.colors.push(...linearRgb(look.color));
    this.channels.push(look.channel ?? -1);
    this.floors.push(floor);
    this.opacity.push(look.opacity ?? 1);
    this.symbols.push(look.symbol ?? -1);
    this.lights.push(light.day, light.lamp, roomSlot(look.room ?? 0), look.bevel ?? 0);
    this.count++;
  }
  done(): InstanceChunk {
    return {
      count: this.count,
      matrices: this.matrices.done(),
      colors: this.colors.done(),
      channels: this.channels.done(),
      floors: this.floors.done(),
      opacity: this.opacity.done(),
      symbols: this.symbols.done(),
      lights: this.lights.done(),
    };
  }
}

/**
 * Las mismas copias, de la más ancha a la más fina: de lejos basta con dibujar
 * las primeras. El ancho es el segundo de sus tres lados: un tirador de un palmo
 * es tan ancho como su grueso. `sides`, lo que mide la pieza sin estirar.
 */
export function widestFirst(chunk: InstanceChunk, sides: readonly [number, number, number]): InstanceChunk {
  const { count, matrices } = chunk;
  const widths = Array.from({ length: count }, (_, i) => {
    const lengths = sides.map((side, axis) => side * Math.hypot(matrices[i * 16 + axis * 4], matrices[i * 16 + axis * 4 + 1], matrices[i * 16 + axis * 4 + 2]));
    return lengths.sort((a, b) => b - a)[1];
  });
  const order = widths.map((_, i) => i).sort((a, b) => widths[b] - widths[a] || a - b);
  const sorted = (from: Float32Array) => {
    const size = from.length / count;
    const to = new Float32Array(from.length);
    order.forEach((old, i) => to.set(from.subarray(old * size, (old + 1) * size), i * size));
    return to;
  };
  return {
    count,
    matrices: sorted(matrices),
    colors: sorted(chunk.colors),
    channels: sorted(chunk.channels),
    floors: sorted(chunk.floors),
    opacity: sorted(chunk.opacity),
    symbols: sorted(chunk.symbols),
    lights: sorted(chunk.lights),
    widths: Float32Array.from(order, (i) => widths[i]),
  };
}

export class InstanceSet {
  private sets = new Map<InstanceKind, Instances>();
  of(kind: InstanceKind): Instances {
    let set = this.sets.get(kind);
    if (!set) {
      set = new Instances();
      this.sets.set(kind, set);
    }
    return set;
  }
  /** Copias que hay ahora de cada tipo. */
  counts(): Map<InstanceKind, number> {
    return new Map([...this.sets].map(([kind, set]) => [kind, set.count]));
  }
  done(): Partial<Record<InstanceKind, InstanceChunk>> {
    const result: Partial<Record<InstanceKind, InstanceChunk>> = {};
    for (const [kind, set] of this.sets) if (set.count > 0) result[kind] = set.done();
    return result;
  }
}

/**
 * Grupo de piezas que van juntas (una puerta, un enchufe, un sofá): se colocan
 * en medidas propias, con X a lo ancho, Y hacia arriba y Z hacia delante, y el
 * grupo pone su sitio, su giro, su luz y su planta.
 */
export class Assembly {
  private cos: number;
  private sin: number;
  constructor(
    private instances: InstanceSet,
    private x: number,
    private y: number,
    private z: number,
    readonly rotY: number,
    private floor: number,
    private common: Omit<InstanceLook, "color">,
  ) {
    this.cos = Math.cos(rotY);
    this.sin = Math.sin(rotY);
  }
  /** Punto del grupo en el mundo. */
  at(x: number, y: number, z: number): [number, number, number] {
    return [this.x + x * this.cos + z * this.sin, this.y + y, this.z - x * this.sin + z * this.cos];
  }
  /** Pieza de tamaño w × h × d con el centro en (x, y, z). */
  put(kind: InstanceKind, x: number, y: number, z: number, w: number, h: number, d: number, color: string, look: Partial<InstanceLook> = {}) {
    this.instances.of(kind).add(...this.at(x, y, z), this.rotY, w, h, d, this.floor, { ...this.common, color, ...look });
  }
  /** Disco pegado a un plano que mira hacia delante. */
  disc(kind: InstanceKind, x: number, y: number, z: number, radius: number, depth: number, color: string, look: Partial<InstanceLook> = {}) {
    this.put(kind, x, y, z, radius, depth, radius, color, { rotX: Math.PI / 2, ...look });
  }
}
