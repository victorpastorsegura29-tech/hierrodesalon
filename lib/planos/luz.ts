// Luz del modelo 3D: cuánta claridad entra por las ventanas y cuánta dan los
// puntos de luz en cada sitio de la planta.
//
// Es un dibujo, no un cálculo de iluminación: no da luxes ni vale para una
// memoria. Sirve para que cada estancia se vea como es, con su luz de día, sus
// rincones y sus lámparas. Se calcula una vez por planta, en el trabajador, con
// cuentas directas (sin azar), y el visor solo mira el resultado.
//
// Cómo se hace:
//  1. Cada ventana es una fila de franjas verticales que alumbran la estancia;
//     lo que llega a un punto se suma con la fórmula exacta de una franja, y las
//     paredes tapan lo que no se ve desde ella.
//  2. Cada punto de luz alumbra hacia abajo desde el techo, también con sombra.
//  3. La luz rebota: cada estancia guarda la que le entra, y por las puertas y
//     los pasos pasa de una a otra. Un pasillo sin ventanas recibe así la de las
//     habitaciones.
//  4. El resultado se reparte entre 0 y 1 según la media de la planta, para que
//     se lea igual de bien un piso con mucha ventana que uno con poca.

import type { PlanAnalysis } from "./analizar";
import type { Opening } from "./carpinteria";
import type { PlanScene } from "./escena";

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Parte de la luz que devuelven paredes, suelo y techo. */
const REFLECTANCE = 0.62;
/** Claridad que sube del suelo de la calle, comparada con la del cielo. */
const GROUND_SHARE = 0.4;
/** Ancho aproximado de cada franja de una ventana o de una puerta. */
const STRIP_M = 0.3;
/** Paso con el que se mira si una pared tapa la luz. */
const RAY_STEP_M = 0.05;
/** Más cerca que esto de una franja, la luz ya no crece (evita manchas quemadas). */
const NEAR_M = 0.18;
/** Cuánto alumbra una lámpara de lado respecto a hacia abajo. */
const LAMP_SIDE = 0.25;
/** Lo que se ve por una puerta abierta es más claro que la media de esa estancia (suele verse la ventana). */
const DOOR_GAIN = 1.5;
/** Separación entre una lámpara y el techo. */
const LAMP_DROP_M = 0.07;
/** Media caja en la que se mira cuánta pared rodea un punto (rincones). */
const CORNER_REACH_M = 0.3;
/** Cuánto entra en cada estancia el paso suave de la luz de una puerta a otra. */
const DOOR_BLEND_M = 0.35;
/** A partir de qué parte de su rectángulo una estancia se da por rectangular (nada tapa la luz dentro). */
const BOX_ROOM_SHARE = 0.965;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Imagen de la luz de una planta. */
export interface LightMap {
  width: number;
  height: number;
  /** Lado de cada casilla, en metros. */
  texel: number;
  /** Esquina de la casilla (0, 0) en el plano. */
  originX: number;
  originY: number;
  /** RGBA por casilla: suelo de día, suelo con lámparas, techo de día, techo con lámparas (0–255). */
  data: Uint8Array;
}

/** Luz en un punto, de 0 (nada) a 1 (toda): de día y con las lámparas encendidas. */
export interface Light {
  day: number;
  lamp: number;
}

/** Luz de lo que no está en ninguna estancia: la calle. */
const OUTDOORS: Light = { day: 0.72, lamp: 0 };

interface Strip {
  x: number;
  y: number;
  /** Hacia la estancia a la que alumbra. */
  nx: number;
  ny: number;
  from: number;
  to: number;
  /** Claridad por ancho de la franja, hacia abajo y hacia arriba. */
  down: number;
  up: number;
}

/** Franja de una puerta o de un paso: su claridad es la de la estancia que se ve al otro lado. */
interface DoorStrip extends Strip {
  other: number;
  widthM: number;
}

interface Lamp {
  x: number;
  y: number;
  h: number;
  power: number;
}

interface RoomState {
  id: number;
  /** Superficie de paredes, suelo y techo. */
  surfaceM2: number;
  areaM2: number;
  box: boolean;
  windows: Strip[];
  doors: DoorStrip[];
  lamps: Lamp[];
  /** Luz que entra directamente (de día y de las lámparas). */
  dayFlux: number;
  lampFlux: number;
  /** Huecos por los que pasa luz a otras estancias. */
  links: Array<{ room: number; areaM2: number }>;
  /** Luz que rebota dentro. */
  dayBounce: number;
  lampBounce: number;
}

/** Integral de 1 / (d² + h²)² respecto a h. */
const inner = (h: number, d: number): number => h / (2 * d * d * (d * d + h * h)) + Math.atan(h / d) / (2 * d * d * d);

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

export class LightBake {
  private rooms = new Map<number, RoomState>();
  private ceilingM: number;
  /** Suma acumulada de lo que no es suelo de paso (para mirar los rincones sin recorrer celdas). */
  private solidSum: Int32Array;
  /** Luz con la que una superficie queda a media claridad. */
  private dayMid = 0;
  private lampMid = 1;

  constructor(
    private analysis: Pick<PlanAnalysis, "floor" | "rooms">,
    private scene: Pick<PlanScene, "ceilingM" | "threshold" | "faces" | "points">,
    private openings: Opening[],
  ) {
    this.ceilingM = scene.ceilingM;
    const { grid, roomIds } = analysis.floor;
    this.solidSum = new Int32Array((grid.nx + 1) * (grid.ny + 1));
    const width = grid.nx + 1;
    for (let iy = 0; iy < grid.ny; iy++) {
      let row = 0;
      for (let ix = 0; ix < grid.nx; ix++) {
        const cell = iy * grid.nx + ix;
        if (roomIds[cell] === 0 && scene.threshold[cell] === 0) row++;
        this.solidSum[(iy + 1) * width + ix + 1] = this.solidSum[iy * width + ix + 1] + row;
      }
    }
    this.prepareRooms(openings);
    this.bounce();
    this.expose();
  }

  private prepareRooms(openings: Opening[]) {
    const { analysis, scene } = this;
    for (const room of analysis.rooms) {
      const box = (room.max.x - room.min.x) * (room.max.y - room.min.y);
      this.rooms.set(room.id, {
        id: room.id,
        surfaceM2: 2 * room.areaM2 + 4 * Math.sqrt(room.areaM2) * 1.1 * this.ceilingM,
        areaM2: room.areaM2,
        box: box > 0 && room.areaM2 / box >= BOX_ROOM_SHARE,
        windows: [],
        doors: [],
        lamps: [],
        dayFlux: 0,
        lampFlux: 0,
        links: [],
        dayBounce: 0,
        lampBounce: 0,
      });
    }
    for (const opening of openings) {
      const count = Math.max(2, Math.min(8, Math.round(opening.widthM / STRIP_M)));
      const inset = opening.thicknessM / 2 + 0.03;
      const tall = opening.topM - opening.sillM;
      const strips = (sign: number): Strip[] =>
        Array.from({ length: count }, (_, i) => {
          const t = (i + 0.5) / count;
          return {
            x: opening.a.x + (opening.b.x - opening.a.x) * t + opening.normal.x * inset * sign,
            y: opening.a.y + (opening.b.y - opening.a.y) * t + opening.normal.y * inset * sign,
            nx: opening.normal.x * sign,
            ny: opening.normal.y * sign,
            from: opening.sillM,
            to: opening.topM,
            down: opening.widthM / count,
            up: (GROUND_SHARE * opening.widthM) / count,
          };
        });
      if (opening.kind === "window" || opening.kind === "balcony") {
        const room = this.rooms.get(opening.rooms[0]);
        if (!room) continue;
        room.windows.push(...strips(1));
        room.dayFlux += Math.PI * opening.widthM * tall * 0.8;
        continue;
      }
      // Puertas y pasos entre dos estancias: cada una alumbra a la otra.
      const [front, back] = [this.rooms.get(opening.rooms[0]), this.rooms.get(opening.rooms[1])];
      if (!front || !back || front === back) continue;
      const areaM2 = opening.widthM * tall;
      front.links.push({ room: back.id, areaM2 });
      back.links.push({ room: front.id, areaM2 });
      // La claridad se pone después, cuando se sabe cuánta luz hay al otro lado.
      const seen = (sign: number, other: RoomState): DoorStrip[] => strips(sign).map((strip) => ({ ...strip, down: 0, up: 0, other: other.id, widthM: opening.widthM / count }));
      front.doors.push(...seen(1, back));
      back.doors.push(...seen(-1, front));
    }
    const { grid, roomIds } = analysis.floor;
    for (const point of scene.points) {
      if (point.kind !== "light") continue;
      const ix = Math.floor((point.position.x - grid.originX) / grid.cell);
      const iy = Math.floor((point.position.y - grid.originY) / grid.cell);
      if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) continue;
      const room = this.rooms.get(roomIds[iy * grid.nx + ix]);
      if (!room) continue;
      room.lamps.push({ x: point.position.x, y: point.position.y, h: point.position.h - LAMP_DROP_M, power: 1 });
    }
    for (const room of this.rooms.values()) {
      // Las lámparas de una estancia grande alumbran más: así ninguna queda a oscuras por tener una sola.
      const each = room.lamps.length === 0 ? 0 : Math.max(0.7, Math.min(3, Math.sqrt(room.areaM2 / (room.lamps.length * 10))));
      for (const lamp of room.lamps) lamp.power = each;
      room.lampFlux = room.lamps.length * each * 2 * Math.PI * (LAMP_SIDE + (1 - LAMP_SIDE) / 2);
    }
  }

  /** Reparte la luz que rebota entre las estancias que se comunican. */
  private bounce() {
    for (let pass = 0; pass < 24; pass++) {
      for (const room of this.rooms.values()) {
        let open = 0;
        let day = room.dayFlux;
        let lamp = room.lampFlux;
        for (const link of room.links) {
          const other = this.rooms.get(link.room)!;
          open += link.areaM2;
          day += link.areaM2 * other.dayBounce;
          lamp += link.areaM2 * other.lampBounce;
        }
        const closed = Math.max(0.2 * room.surfaceM2, room.surfaceM2 - open);
        const keep = room.surfaceM2 - REFLECTANCE * closed;
        room.dayBounce = (REFLECTANCE * day) / keep;
        room.lampBounce = (REFLECTANCE * lamp) / keep;
      }
    }
    // Lo que se ve al otro lado de una puerta: sus paredes, más claras cuanta más luz les llega.
    for (const room of this.rooms.values()) {
      for (const strip of room.doors) {
        strip.down = ((this.rooms.get(strip.other)!.dayBounce * DOOR_GAIN) / Math.PI) * strip.widthM;
        strip.up = strip.down;
      }
    }
  }

  /** Luz con la que se queda a media claridad: la media de la planta, sin que mande una sola estancia. */
  private expose() {
    let area = 0;
    let day = 0;
    let lit = 0;
    let lamp = 0;
    let brightest = 0;
    for (const room of this.analysis.rooms) {
      const state = this.rooms.get(room.id)!;
      const spots = [room.center, { x: (room.center.x + room.min.x) / 2, y: (room.center.y + room.min.y) / 2 }, { x: (room.center.x + room.max.x) / 2, y: (room.center.y + room.max.y) / 2 }];
      let roomDay = 0;
      let roomLamp = 0;
      for (const spot of spots) {
        const raw = this.rawFloor(state, spot.x, spot.y);
        roomDay += raw.day / spots.length;
        roomLamp += raw.lamp / spots.length;
      }
      area += room.areaM2;
      day += roomDay * room.areaM2;
      brightest = Math.max(brightest, roomDay);
      if (state.lamps.length > 0) {
        lit += room.areaM2;
        lamp += roomLamp * room.areaM2;
      }
    }
    this.dayMid = area > 0 ? Math.max(day / area, brightest * 0.3) : 0;
    this.lampMid = lit > 0 ? lamp / lit : 1;
  }

  // ----- Luz sin ajustar -----

  /** ¿Se ve un punto de la estancia desde otro sin que lo tape una pared? */
  private clear(room: RoomState, x0: number, y0: number, x1: number, y1: number): boolean {
    if (room.box) return true;
    const { grid, roomIds } = this.analysis.floor;
    const { threshold } = this.scene;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.floor(length / RAY_STEP_M);
    const dx = (x1 - x0) / Math.max(1, steps) / grid.cell;
    const dy = (y1 - y0) / Math.max(1, steps) / grid.cell;
    let px = (x0 - grid.originX) / grid.cell;
    let py = (y0 - grid.originY) / grid.cell;
    for (let i = 1; i < steps; i++) {
      px += dx;
      py += dy;
      const ix = px | 0;
      const iy = py | 0;
      if (ix < 0 || iy < 0 || ix >= grid.nx || iy >= grid.ny) return false;
      const cell = iy * grid.nx + ix;
      if (roomIds[cell] !== room.id && threshold[cell] !== 1) return false;
    }
    return true;
  }

  private rawFloor(room: RoomState, x: number, y: number): Light {
    let day = room.dayBounce;
    let lamp = room.lampBounce;
    for (const strip of room.windows) day += this.stripDown(room, strip, x, y);
    for (const strip of room.doors) day += this.stripDown(room, strip, x, y);
    for (const source of room.lamps) {
      const d2 = (source.x - x) ** 2 + (source.y - y) ** 2;
      const r2 = d2 + source.h * source.h;
      const cos = source.h / Math.sqrt(r2);
      if (this.clear(room, x, y, source.x, source.y)) lamp += (source.power * (LAMP_SIDE + (1 - LAMP_SIDE) * cos) * cos) / r2;
    }
    return { day, lamp };
  }

  /** Lo que da una franja en el suelo (o en cualquier plano que mire hacia arriba). */
  private stripDown(room: RoomState, strip: Strip, x: number, y: number): number {
    const q = (x - strip.x) * strip.nx + (y - strip.y) * strip.ny;
    if (q <= 0) return 0;
    const d2 = Math.max(NEAR_M * NEAR_M, (x - strip.x) ** 2 + (y - strip.y) ** 2);
    if (!this.clear(room, x, y, strip.x, strip.y)) return 0;
    return ((strip.down * q) / 2) * (1 / (d2 + strip.from * strip.from) - 1 / (d2 + strip.to * strip.to));
  }

  private rawCeiling(room: RoomState, x: number, y: number): Light {
    const H = this.ceilingM;
    let day = room.dayBounce;
    let lamp = room.lampBounce;
    for (const list of [room.windows, room.doors]) {
      for (const strip of list) {
        const q = (x - strip.x) * strip.nx + (y - strip.y) * strip.ny;
        if (q <= 0) continue;
        const d2 = Math.max(NEAR_M * NEAR_M, (x - strip.x) ** 2 + (y - strip.y) ** 2);
        if (!this.clear(room, x, y, strip.x, strip.y)) continue;
        day += ((strip.up * q) / 2) * (1 / (d2 + (H - strip.to) ** 2) - 1 / (d2 + (H - strip.from) ** 2));
      }
    }
    // Alrededor de cada lámpara el techo queda más claro.
    for (const source of room.lamps) {
      const d2 = (source.x - x) ** 2 + (source.y - y) ** 2;
      if (d2 < 6 && this.clear(room, x, y, source.x, source.y)) lamp += (source.power * 0.05) / (d2 + 0.09);
    }
    return { day, lamp };
  }

  /** Luz en una columna de una pared: varias alturas a la vez, que ven lo mismo en planta. */
  private rawWall(room: RoomState, x: number, y: number, heights: readonly number[], nx: number, ny: number): Light[] {
    const result = heights.map(() => ({ day: room.dayBounce, lamp: room.lampBounce }));
    for (const list of [room.windows, room.doors]) {
      for (const strip of list) {
        const q = (x - strip.x) * strip.nx + (y - strip.y) * strip.ny;
        const p = (strip.x - x) * nx + (strip.y - y) * ny;
        if (q <= 0 || p <= 0) continue;
        const d = Math.max(NEAR_M, Math.hypot(x - strip.x, y - strip.y));
        if (!this.clear(room, x, y, strip.x, strip.y)) continue;
        heights.forEach((h, i) => {
          // Lo que queda más alto que el punto le da luz del cielo; lo que queda más bajo, de la calle.
          const above = strip.to > h ? inner(strip.to - h, d) - inner(Math.max(0, strip.from - h), d) : 0;
          const below = strip.from < h ? inner(Math.min(0, strip.to - h), d) - inner(strip.from - h, d) : 0;
          result[i].day += q * p * (strip.down * above + strip.up * below);
        });
      }
    }
    for (const source of room.lamps) {
      const p = (source.x - x) * nx + (source.y - y) * ny;
      if (p <= 0 || !this.clear(room, x, y, source.x, source.y)) continue;
      heights.forEach((h, i) => {
        const drop = source.h - h;
        const r2 = Math.max(0.05, (source.x - x) ** 2 + (source.y - y) ** 2 + drop * drop);
        const r = Math.sqrt(r2);
        result[i].lamp += (source.power * (LAMP_SIDE + (1 - LAMP_SIDE) * Math.max(0, drop / r)) * (p / r)) / r2;
      });
    }
    return result;
  }

  /** De la luz sin ajustar a la de dibujo: la mitad de la escala es la media de la planta. */
  private tone(raw: Light): Light {
    return {
      day: this.dayMid <= 1e-6 ? 0.55 : raw.day / (raw.day + this.dayMid),
      lamp: raw.lamp / (raw.lamp + this.lampMid),
    };
  }

  // ----- Luz de dibujo -----

  /** ¿Hay alguna ventana en la planta? Sin ellas, el día es igual en todas partes. */
  get hasDaylight(): boolean {
    return this.dayMid > 1e-6;
  }

  /** Luz en una pared que mira hacia su estancia, a varias alturas de un mismo sitio. */
  wall(roomId: number, x: number, y: number, heights: readonly number[], nx: number, ny: number): Light[] {
    const room = this.rooms.get(roomId);
    if (!room) return heights.map(() => ({ ...OUTDOORS }));
    return this.rawWall(room, x, y, heights, nx, ny).map((raw) => this.tone(raw));
  }

  /** Luz a media altura en un sitio de una estancia (muebles, puertas y mecanismos). */
  around(roomId: number, x: number, y: number, h: number): Light {
    const room = this.rooms.get(roomId);
    if (!room) return { ...OUTDOORS };
    const low = this.tone(this.rawFloor(room, x, y));
    const high = this.tone(this.rawCeiling(room, x, y));
    const share = Math.min(1, Math.max(0, h / this.ceilingM)) * 0.6;
    return { day: low.day + (high.day - low.day) * share, lamp: low.lamp + (Math.max(high.lamp, low.lamp) - low.lamp) * share };
  }

  /** Cuánto oscurece un rincón (0 = pared lisa, 1 = rincón cerrado) a unos centímetros de una pared. */
  corner(x: number, y: number): number {
    const { grid } = this.analysis.floor;
    const width = grid.nx + 1;
    const cell = (value: number, origin: number, count: number) => Math.max(0, Math.min(count, Math.round((value - origin) / grid.cell)));
    const x0 = cell(x - CORNER_REACH_M, grid.originX, grid.nx);
    const x1 = cell(x + CORNER_REACH_M, grid.originX, grid.nx);
    const y0 = cell(y - CORNER_REACH_M, grid.originY, grid.ny);
    const y1 = cell(y + CORNER_REACH_M, grid.originY, grid.ny);
    const area = (x1 - x0) * (y1 - y0);
    if (area <= 0) return 0;
    const sum = this.solidSum;
    const solid = (sum[y1 * width + x1] - sum[y0 * width + x1] - sum[y1 * width + x0] + sum[y0 * width + x0]) / area;
    return Math.min(1, Math.max(0, (solid - 0.4) / 0.24));
  }

  /** Imagen de la luz del suelo y del techo, con casillas de `texel` metros. */
  map(texel: number): LightMap {
    const { grid, roomIds } = this.analysis.floor;
    const width = Math.max(2, Math.ceil((grid.nx * grid.cell) / texel));
    const height = Math.max(2, Math.ceil((grid.ny * grid.cell) / texel));
    const size = width * height;
    const owner = new Int16Array(size);
    const values = new Float32Array(size * 4);
    for (let iy = 0; iy < height; iy++) {
      for (let ix = 0; ix < width; ix++) {
        const x = grid.originX + (ix + 0.5) * texel;
        const y = grid.originY + (iy + 0.5) * texel;
        const cx = Math.floor((x - grid.originX) / grid.cell);
        const cy = Math.floor((y - grid.originY) / grid.cell);
        if (cx >= grid.nx || cy >= grid.ny) continue;
        const room = this.rooms.get(roomIds[cy * grid.nx + cx]);
        if (!room) continue;
        const index = iy * width + ix;
        const low = this.tone(this.rawFloor(room, x, y));
        const high = this.tone(this.rawCeiling(room, x, y));
        owner[index] = room.id;
        values[index * 4] = low.day;
        values[index * 4 + 1] = low.lamp;
        values[index * 4 + 2] = high.day;
        values[index * 4 + 3] = high.lamp;
      }
    }
    const smooth = this.smooth(values, owner, width, height);
    this.spread(smooth, owner, width, height, 3);
    this.blendDoors(smooth, width, height, texel);
    const data = new Uint8Array(size * 4);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, Math.max(0, smooth[i])) * 255);
    return { width, height, texel, originX: grid.originX, originY: grid.originY, data };
  }

  /** Suaviza el borde de las sombras sin mezclar estancias. */
  private smooth(values: Float32Array, owner: Int16Array, width: number, height: number): Float32Array {
    const result = new Float32Array(values.length);
    for (let iy = 0; iy < height; iy++) {
      for (let ix = 0; ix < width; ix++) {
        const index = iy * width + ix;
        const room = owner[index];
        if (room === 0) continue;
        let weight = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = ix + dx;
            const y = iy + dy;
            if (x < 0 || y < 0 || x >= width || y >= height || owner[y * width + x] !== room) continue;
            const w = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
            weight += w;
            for (let k = 0; k < 4; k++) result[index * 4 + k] += values[(y * width + x) * 4 + k] * w;
          }
        }
        for (let k = 0; k < 4; k++) result[index * 4 + k] /= weight;
      }
    }
    return result;
  }

  /**
   * Por una puerta o un paso la luz del suelo cambia poco a poco de una estancia
   * a otra: sin esto se vería una raya en medio del hueco.
   */
  private blendDoors(values: Float32Array, width: number, height: number, texel: number) {
    const { grid } = this.analysis.floor;
    const source = Float32Array.from(values);
    const sample = (x: number, y: number, k: number): number => {
      const px = Math.min(width - 1.001, Math.max(0, (x - grid.originX) / texel - 0.5));
      const py = Math.min(height - 1.001, Math.max(0, (y - grid.originY) / texel - 0.5));
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const at = (ix: number, iy: number) => source[(iy * width + ix) * 4 + k];
      const low = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * (px - x0);
      const high = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * (px - x0);
      return low + (high - low) * (py - y0);
    };
    for (const opening of this.openings) {
      if (!opening.rooms[0] || !opening.rooms[1] || opening.rooms[0] === opening.rooms[1]) continue;
      const { a, b, normal, widthM } = opening;
      const ux = (b.x - a.x) / widthM;
      const uy = (b.y - a.y) / widthM;
      const reach = opening.thicknessM / 2 + DOOR_BLEND_M;
      const cell = (value: number, origin: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor((value - origin) / texel)));
      for (let iy = cell(Math.min(a.y, b.y) - reach, grid.originY, height); iy <= cell(Math.max(a.y, b.y) + reach, grid.originY, height); iy++) {
        for (let ix = cell(Math.min(a.x, b.x) - reach, grid.originX, width); ix <= cell(Math.max(a.x, b.x) + reach, grid.originX, width); ix++) {
          const x = grid.originX + (ix + 0.5) * texel;
          const y = grid.originY + (iy + 0.5) * texel;
          const along = (x - a.x) * ux + (y - a.y) * uy;
          const across = (x - a.x) * normal.x + (y - a.y) * normal.y;
          if (along < -texel || along > widthM + texel || Math.abs(across) >= reach) continue;
          const t = (across + reach) / (2 * reach);
          const share = t * t * (3 - 2 * t);
          const middle = Math.min(widthM - texel / 2, Math.max(texel / 2, along));
          for (let k = 0; k < 4; k++) {
            const [front, back] = [1, -1].map((side) => sample(a.x + ux * middle + normal.x * reach * side, a.y + uy * middle + normal.y * reach * side, k));
            values[(iy * width + ix) * 4 + k] = back + (front - back) * share;
          }
        }
      }
    }
  }

  /** Alarga la luz de cada estancia por debajo de sus paredes: si no, el borde del suelo saldría oscuro. */
  private spread(values: Float32Array, owner: Int16Array, width: number, height: number, passes: number) {
    let edge = owner;
    for (let pass = 0; pass < passes; pass++) {
      const next = Int16Array.from(edge);
      for (let iy = 0; iy < height; iy++) {
        for (let ix = 0; ix < width; ix++) {
          const index = iy * width + ix;
          if (edge[index] !== 0) continue;
          let count = 0;
          const sum = [0, 0, 0, 0];
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const x = ix + dx;
            const y = iy + dy;
            if (x < 0 || y < 0 || x >= width || y >= height || edge[y * width + x] === 0) continue;
            count++;
            for (let k = 0; k < 4; k++) sum[k] += values[(y * width + x) * 4 + k];
            next[index] = edge[y * width + x];
          }
          if (count > 0) for (let k = 0; k < 4; k++) values[index * 4 + k] = sum[k] / count;
        }
      }
      edge = next;
    }
  }
}
