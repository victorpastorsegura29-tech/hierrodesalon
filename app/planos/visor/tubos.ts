// Tubos y conductores de una planta, en listas de números para la tarjeta
// gráfica. El grueso lo pone el material en cada punto (de lejos un tubo no
// baja de unos píxeles y un conductor no se dibuja); aquí van su eje, sus codos
// y cuánto camino hay desde el cuadro hasta cada sitio del tubo.
//
// Ese camino solo sirve para el dibujo: el pulso que recorre un circuito al
// elegirlo y los anillos del corrugado. Los metros que se enseñan en la página
// salen de la medición, no de aquí.

import { Floats, Indices, type MeshChunk } from "./piezas";

/** Tramo recto de tubo en el mundo, con la planta de cada punta. */
export interface TubeSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  channel: number;
  floorA: number;
  floorB: number;
  /** Punto al que lleva (−1 si a ninguno). */
  pointId: number;
  /** Ver `PART_CODE`. */
  part: number;
}

export const PART_CODE = { riser: 0, route: 1, drop: 2, link: 3 } as const;

/** Tramo con los metros de tubo que hay desde el cuadro hasta cada una de sus puntas. */
export interface FlowSegment extends TubeSegment {
  flowA: number;
  flowB: number;
}

// ----- Criterios de dibujo -----

/** Tramos de tubo de como mucho un metro (el grosor mínimo se calcula en cada anillo). */
const TUBE_PIECE_M = 1;
const CONDUIT_SIDES = 12;
/** Codos: una esfera algo más basta que el tubo (solo se ve el cuarto de fuera). */
const JOINT_SIDES = 8;
/** De lejos (unos pocos píxeles de grueso) basta un tubo de seis caras sin trozos y un octaedro en los codos. */
const FAR_CONDUIT_SIDES = 6;
const WIRE_SIDES = 8;
const WIRE_JOINT_SIDES = 6;
/** Dos puntas más cerca que esto son la misma (el dibujo une los tubos con 2 mm de margen). */
const TOUCH_M = 0.004;

// ---------------------------------------------------------------------------
// Camino desde el cuadro
// ---------------------------------------------------------------------------

interface FlowNode {
  x: number;
  y: number;
  z: number;
  flow: number;
  links: Array<{ to: number; length: number }>;
}

/**
 * Metros de tubo desde el cuadro hasta cada sitio de cada circuito, por el
 * camino más corto. Un tramo del que sale otro por el medio se parte ahí, para
 * que el pulso avance siempre alejándose del cuadro.
 *
 * Se empieza por la subida que sale de un cuadro. En una planta sin cuadro, por
 * el montante que llega de la otra; si no hay ninguno, por el primer tramo.
 */
export function withFlow(segments: readonly TubeSegment[]): FlowSegment[] {
  const byChannel = new Map<number, TubeSegment[]>();
  for (const segment of segments) {
    const list = byChannel.get(segment.channel);
    if (list) list.push(segment);
    else byChannel.set(segment.channel, [segment]);
  }
  const result: FlowSegment[] = [];
  for (const list of byChannel.values()) result.push(...flowOfChannel(list));
  return result;
}

function flowOfChannel(segments: TubeSegment[]): FlowSegment[] {
  const nodes: FlowNode[] = [];
  const nodeAt = (x: number, y: number, z: number): number => {
    const found = nodes.findIndex((node) => Math.abs(node.x - x) < TOUCH_M && Math.abs(node.y - y) < TOUCH_M && Math.abs(node.z - z) < TOUCH_M);
    if (found >= 0) return found;
    return nodes.push({ x, y, z, flow: Infinity, links: [] }) - 1;
  };
  const ends = segments.map((s) => [nodeAt(s.ax, s.ay, s.az), nodeAt(s.bx, s.by, s.bz)] as const);

  // Cada tramo, partido en los nudos que le caen en medio.
  const pieces: Array<{ segment: TubeSegment; stops: Array<{ node: number; t: number }> }> = segments.map((segment, index) => {
    const [from, to] = ends[index];
    const dx = segment.bx - segment.ax;
    const dy = segment.by - segment.ay;
    const dz = segment.bz - segment.az;
    const length = Math.hypot(dx, dy, dz);
    const stops = [{ node: from, t: 0 }];
    // Un montante de una planta a otra no se parte: cada punta sube con la suya.
    if (length > 1e-6 && segment.floorA === segment.floorB) {
      nodes.forEach((node, id) => {
        if (id === from || id === to) return;
        const t = ((node.x - segment.ax) * dx + (node.y - segment.ay) * dy + (node.z - segment.az) * dz) / (length * length);
        if (t * length <= TOUCH_M || (1 - t) * length <= TOUCH_M) return;
        if (Math.hypot(segment.ax + dx * t - node.x, segment.ay + dy * t - node.y, segment.az + dz * t - node.z) <= TOUCH_M) stops.push({ node: id, t });
      });
      stops.sort((p, q) => p.t - q.t);
    }
    stops.push({ node: to, t: 1 });
    for (let i = 1; i < stops.length; i++) {
      const piece = (stops[i].t - stops[i - 1].t) * length;
      nodes[stops[i - 1].node].links.push({ to: stops[i].node, length: piece });
      nodes[stops[i].node].links.push({ to: stops[i - 1].node, length: piece });
    }
    return { segment, stops };
  });

  const start = (source: number) => {
    if (nodes[source].flow < Infinity) return;
    nodes[source].flow = 0;
    const pending = [source];
    while (pending.length > 0) {
      // Son pocas decenas de nudos: no hace falta un montículo.
      let next = 0;
      for (let i = 1; i < pending.length; i++) if (nodes[pending[i]].flow < nodes[pending[next]].flow) next = i;
      const [id] = pending.splice(next, 1);
      for (const link of nodes[id].links) {
        const flow = nodes[id].flow + link.length;
        if (flow >= nodes[link.to].flow - 1e-9) continue;
        nodes[link.to].flow = flow;
        if (!pending.includes(link.to)) pending.push(link.to);
      }
    }
  };
  segments.forEach((segment, index) => {
    if (segment.part === PART_CODE.riser && segment.pointId >= 0) start(ends[index][0]);
  });
  segments.forEach((segment, index) => {
    if (segment.part === PART_CODE.riser && segment.pointId < 0) start(ends[index][1]);
  });
  segments.forEach((_, index) => start(ends[index][0]));

  return pieces.flatMap(({ segment, stops }) =>
    stops.slice(1).map((stop, i): FlowSegment => {
      const before = stops[i];
      const at = (t: number) => [segment.ax + (segment.bx - segment.ax) * t, segment.ay + (segment.by - segment.ay) * t, segment.az + (segment.bz - segment.az) * t];
      const [ax, ay, az] = at(before.t);
      const [bx, by, bz] = at(stop.t);
      return { ...segment, ax, ay, az, bx, by, bz, flowA: nodes[before.node].flow, flowB: nodes[stop.node].flow };
    }),
  );
}

// ---------------------------------------------------------------------------
// Mallas
// ---------------------------------------------------------------------------

/** Anillos de tubos y de conductores (el radio lo pone el material), con codos esféricos. */
class TubeBuilder {
  positions = new Floats(8192);
  normals = new Floats(8192);
  axes = new Floats(8192);
  alongs = new Floats(4096);
  channels = new Floats(4096);
  floors = new Floats(4096);
  wires = new Floats(4096);
  index = new Indices();
  vertex = 0;
  /** `pieces`: partir los tramos largos en trozos de un metro (de cerca hace falta para el grosor mínimo). */
  constructor(
    private conduit: boolean,
    private pieces = conduit,
  ) {}

  private push(cx: number, cy: number, cz: number, nx: number, ny: number, nz: number, axis: readonly [number, number, number], along: number, channel: number, floors: number, wire: number) {
    this.positions.push(cx, cy, cz);
    this.normals.push(nx, ny, nz);
    if (this.conduit) {
      this.axes.push(axis[0], axis[1], axis[2]);
      this.alongs.push(along);
    } else this.wires.push(wire);
    this.channels.push(channel);
    this.floors.push(floors);
    this.vertex++;
  }

  /** Un tramo recto (en trozos de como mucho un metro si es un tubo). */
  segment(s: FlowSegment, sides: number, offset: readonly [number, number, number], role: number) {
    let dx = s.bx - s.ax;
    let dy = s.by - s.ay;
    let dz = s.bz - s.az;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return;
    dx /= length;
    dy /= length;
    dz /= length;
    // Dos direcciones perpendiculares al tubo, con side × up = eje.
    let sx: number;
    let sy: number;
    let sz: number;
    if (Math.abs(dy) > 0.99) {
      sx = 1;
      sy = 0;
      sz = 0;
    } else {
      // (0, 1, 0) × eje, normalizado y con el signo cambiado.
      sx = -dz;
      sy = 0;
      sz = dx;
      const n = Math.hypot(sx, sz);
      sx = -sx / n;
      sz = -sz / n;
    }
    const ux = dy * sz - dz * sy;
    const uy = dz * sx - dx * sz;
    const uz = dx * sy - dy * sx;
    const pieces = this.pieces ? Math.max(1, Math.ceil(length / TUBE_PIECE_M)) : 1;
    const first = this.vertex;
    for (let step = 0; step <= pieces; step++) {
      const t = step / pieces;
      // Cada extremo es de su planta (los montantes van de una a otra).
      const floors = (t < 0.5 ? s.floorA : s.floorB) + 1024 * (t < 0.5 ? s.floorB : s.floorA);
      const cx = s.ax + (s.bx - s.ax) * t + offset[0];
      const cy = s.ay + (s.by - s.ay) * t + offset[1];
      const cz = s.az + (s.bz - s.az) * t + offset[2];
      for (let i = 0; i <= sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const c = Math.cos(angle);
        const n = Math.sin(angle);
        this.push(cx, cy, cz, sx * c + ux * n, sy * c + uy * n, sz * c + uz * n, [dx, dy, dz], s.flowA + (s.flowB - s.flowA) * t, s.channel, floors, role + (i / sides) / 1.01);
      }
    }
    const ring = sides + 1;
    for (let step = 0; step < pieces; step++) {
      for (let i = 0; i < sides; i++) {
        const a0 = first + step * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        this.index.push(a0, a1, b0, a1, b1, b0);
      }
    }
  }

  /** Codo o punta: una esfera del mismo radio. */
  joint(at: Joint, sides: number, offset: readonly [number, number, number], role: number) {
    const rings = Math.max(3, Math.floor(sides / 2));
    const first = this.vertex;
    for (let j = 0; j <= rings; j++) {
      const latitude = (j / rings - 0.5) * Math.PI;
      for (let i = 0; i <= sides; i++) {
        const longitude = (i / sides) * Math.PI * 2;
        this.push(at.x + offset[0], at.y + offset[1], at.z + offset[2], Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude), NO_AXIS, at.flow, at.channel, at.floors, role + (i / sides) / 1.01);
      }
    }
    const ring = sides + 1;
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < sides; i++) {
        const a0 = first + j * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        this.index.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }

  /** Codo de lejos: un octaedro (seis vértices), que a unos pocos píxeles se ve redondo. */
  lowJoint(at: Joint) {
    const first = this.vertex;
    const directions: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [nx, ny, nz] of directions) this.push(at.x, at.y, at.z, nx, ny, nz, NO_AXIS, at.flow, at.channel, at.floors, 0);
    // Caras con la normal hacia fuera (orden antihorario visto desde fuera).
    const faces: Array<[number, number, number]> = [
      [0, 2, 4],
      [2, 1, 4],
      [1, 3, 4],
      [3, 0, 4],
      [2, 0, 5],
      [1, 2, 5],
      [3, 1, 5],
      [0, 3, 5],
    ];
    for (const [a, b, c] of faces) this.index.push(first + a, first + b, first + c);
  }

  done(): MeshChunk {
    const attributes: Record<string, Float32Array> = { position: this.positions.done(), normal: this.normals.done(), aChannel: this.channels.done(), aFloors: this.floors.done() };
    if (this.conduit) {
      attributes.aAxis = this.axes.done();
      attributes.aAlong = this.alongs.done();
    } else attributes.aWire = this.wires.done();
    return { count: this.vertex, attributes, index: this.index.done() };
  }
}

/** Los codos no llevan anillos: no tienen eje. */
const NO_AXIS = [0, 0, 0] as const;
const CENTRED = [0, 0, 0] as const;

/**
 * Sitio de cada conductor dentro del tubo, en el mundo: repartidos en altura y
 * en planta a la vez, para que se vean separados en un tramo horizontal y en
 * una bajada.
 */
export function conductorOffsets(wireRadiusM: number): Array<[number, number, number]> {
  const rise = 2.1 * wireRadiusM;
  const spread = 1.25 * wireRadiusM;
  return [0, 1, 2].map((index) => {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6;
    return [Math.cos(angle) * spread, (1 - index) * rise, Math.sin(angle) * spread];
  });
}

interface Joint {
  x: number;
  y: number;
  z: number;
  flow: number;
  channel: number;
  floors: number;
}

/** Puntas de los tramos donde hace falta codo: las que no siguen recto. */
function jointsOf(segments: FlowSegment[]): Joint[] {
  const ends = new Map<string, Joint & { directions: Array<[number, number, number]> }>();
  for (const s of segments) {
    const length = Math.hypot(s.bx - s.ax, s.by - s.ay, s.bz - s.az);
    if (length < 1e-6) continue;
    const direction: [number, number, number] = [(s.bx - s.ax) / length, (s.by - s.ay) / length, (s.bz - s.az) / length];
    for (const [x, y, z, flow, floor, other] of [
      [s.ax, s.ay, s.az, s.flowA, s.floorA, s.floorB],
      [s.bx, s.by, s.bz, s.flowB, s.floorB, s.floorA],
    ]) {
      const key = `${s.channel}|${Math.round(x * 1e4)}|${Math.round(y * 1e4)}|${Math.round(z * 1e4)}`;
      let end = ends.get(key);
      if (!end) {
        end = { x, y, z, flow, channel: s.channel, floors: floor + 1024 * other, directions: [] };
        ends.set(key, end);
      }
      end.directions.push(direction);
    }
  }
  const result: Joint[] = [];
  for (const end of ends.values()) {
    // Dos tramos en línea no necesitan codo.
    if (end.directions.length === 2) {
      const [a, b] = end.directions;
      if (Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) > 0.999) continue;
    }
    result.push(end);
  }
  return result;
}

/** Tubos de cerca, tubos de lejos y conductores (solo en los circuitos que los llevan dibujados). */
export function buildTubes(segments: readonly TubeSegment[], wireRadiusOf: (channel: number) => number): { conduits: MeshChunk; conduitsFar: MeshChunk; wires: MeshChunk } {
  const conduits = new TubeBuilder(true);
  const far = new TubeBuilder(true, false);
  const wires = new TubeBuilder(false);
  const parts = withFlow(segments);
  const joints = jointsOf(parts);
  for (const s of parts) {
    conduits.segment(s, CONDUIT_SIDES, CENTRED, 0);
    far.segment(s, FAR_CONDUIT_SIDES, CENTRED, 0);
  }
  for (const joint of joints) {
    conduits.joint(joint, JOINT_SIDES, CENTRED, 0);
    far.lowJoint(joint);
  }
  for (const s of parts) {
    const radius = wireRadiusOf(s.channel);
    if (radius > 0) conductorOffsets(radius).forEach((offset, role) => wires.segment(s, WIRE_SIDES, offset, role));
  }
  for (const joint of joints) {
    const radius = wireRadiusOf(joint.channel);
    if (radius > 0) conductorOffsets(radius).forEach((offset, role) => wires.joint(joint, WIRE_JOINT_SIDES, offset, role));
  }
  return { conduits: conduits.done(), conduitsFar: far.done(), wires: wires.done() };
}
