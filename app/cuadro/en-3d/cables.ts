// Malla de los cables: cada uno, un tubo que sigue su recorrido, con su puntera
// en las bornas. Los conductores que esperan en la boca de cada tubo, con la
// punta pelada, van en la misma malla y se esconden al conectarlos.

import * as THREE from "three";
import type { Point3, Route3D } from "@/lib/cuadro/encaminado";
import { MM, type Scene3D, type Terminal3D } from "@/lib/cuadro/escena3d";
import { tracePath } from "@/lib/cuadro/recorrido3d";
import { WIRE_ORDER } from "./materiales";
import { TUBE_Z, UNIT } from "./piezas";
import type { WireColor } from "@/lib/cuadro/aparatos";

/** Lo que entra el cable en la borna, y lo que se ve de la puntera. */
const INSIDE = 5;
const COLLAR = 5.5;
/** Cobre a la vista en la punta de los conductores que esperan. */
const BARE = 6;

/** Lo mismo, en unidades del dibujo y medido desde la punta del cable. */
export const TIP_LENGTH = { ferrule: (INSIDE + COLLAR) * UNIT, bare: BARE * UNIT } as const;

type Tip = "collar" | "bare" | "none";

export interface Strand {
  points: Point3[];
  radius: number;
  color: WireColor;
  /** Cómo acaba por cada punta. */
  start: Tip;
  end: Tip;
}

/** Puntos con los que un cable sigue más allá de la borna: dentro del aparato o tubo adentro. */
function beyond(scene: Scene3D, terminal: Terminal3D, [x, y, z]: Point3): Point3[] {
  if (terminal.kind === "outlet") {
    const outlet = scene.outlets.find((item) => terminal.id.startsWith(`${item.id}.`));
    const center = outlet?.x ?? x;
    return [
      [center + (x - center) * 0.86, MM.tubeMouth + 3, z + (TUBE_Z - z) * 0.25],
      [center + (x - center) * 0.8, 1, z + (TUBE_Z - z) * 0.35],
    ];
  }
  if (terminal.kind === "arrival") return [[x, scene.box.top - 8, z + (TUBE_Z - z) * 0.3], [x, scene.box.top + 4, z + (TUBE_Z - z) * 0.3]];
  return [[x, y - terminal.dir * INSIDE, z]];
}

/** Cable puesto, de punta a punta. */
export function strandOf(scene: Scene3D, wire: { a: string; b: string; color: WireColor }, route: Route3D, stepsPerBend: number): Strand {
  const [a, b] = [scene.terminals[wire.a], scene.terminals[wire.b]];
  const points = tracePath(route, stepsPerBend);
  const tip = (terminal: Terminal3D): Tip => (terminal.kind === "device" || terminal.kind === "bar" ? "collar" : "none");
  return { points: [...beyond(scene, a, points[0]).reverse(), ...points, ...beyond(scene, b, points[points.length - 1])], radius: route.radius, color: wire.color, start: tip(a), end: tip(b) };
}

/** Conductor que espera en su tubo: sale de la boca y acaba en una punta pelada. */
export function waitingStrand(scene: Scene3D, terminal: Terminal3D, radius: number): Strand {
  const color: WireColor = terminal.role === "N" ? "N" : terminal.role === "PE" ? "PE" : "L";
  const [x, y, z] = terminal.mouth;
  const inside = beyond(scene, terminal, terminal.mouth).reverse();
  return { points: [...inside, [x, y - terminal.dir * 6, z], [x, y + terminal.dir * 1.5, z]], radius, color, start: "none", end: "bare" };
}

const sub = (a: Point3, b: Point3): Point3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Point3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Point3): Point3 => {
  const size = length(a) || 1;
  return [a[0] / size, a[1] / size, a[2] / size];
};

interface Ring {
  at: Point3;
  along: number;
  radius: number;
}

/** Anillos del tubo: los puntos del recorrido y los escalones de las punteras. */
function ringsOf(strand: Strand): { rings: Ring[]; total: number } {
  const { points, radius } = strand;
  const along = [0];
  for (let index = 1; index < points.length; index++) along.push(along[index - 1] + length(sub(points[index], points[index - 1])));
  const total = along[along.length - 1];
  const at = (distance: number): Point3 => {
    let index = 1;
    while (index < points.length - 1 && along[index] < distance) index++;
    const span = along[index] - along[index - 1] || 1;
    const t = Math.min(1, Math.max(0, (distance - along[index - 1]) / span));
    return [0, 1, 2].map((axis) => points[index - 1][axis] + (points[index][axis] - points[index - 1][axis]) * t) as unknown as Point3;
  };
  const thick = radius + 0.32;
  const thin = radius * 0.6;
  /** Radio por el lado de la punta hasta `reach` y, desde ahí, el del cable. */
  const steps: Array<{ along: number; before: number; after: number }> = [];
  if (strand.start === "collar") steps.push({ along: INSIDE + COLLAR, before: thick, after: radius });
  if (strand.end === "collar") steps.push({ along: total - INSIDE - COLLAR, before: radius, after: thick });
  if (strand.end === "bare") steps.push({ along: total - BARE, before: radius, after: thin });
  const radiusAt = (distance: number) => {
    let value = strand.start === "collar" ? thick : radius;
    for (const step of steps) if (distance > step.along) value = step.after;
    return value;
  };
  const rings: Ring[] = points.map((point, index) => ({ at: point, along: along[index], radius: radiusAt(along[index]) }));
  for (const step of steps) rings.push({ at: at(step.along), along: step.along, radius: step.before }, { at: at(step.along), along: step.along + 1e-3, radius: step.after });
  rings.sort((a, b) => a.along - b.along);
  return { rings, total };
}

export interface WireMesh {
  geometry: THREE.BufferGeometry;
  /** Fila de abajo de la textura de datos: color, largo, radio y puntas de cada cable. */
  looks: Float32Array;
}

/** Puntas en un número: 1 y 2, puntera al principio y al final; 4, cobre pelado al final. */
const tipsOf = (strand: Strand) => (strand.start === "collar" ? 1 : 0) + (strand.end === "collar" ? 2 : 0) + (strand.end === "bare" ? 4 : 0);

export function buildWires(strands: readonly Strand[], sides: number): WireMesh {
  const prepared = strands.map((strand) => ({ strand, ...ringsOf(strand) }));
  const ringCount = prepared.reduce((sum, item) => sum + item.rings.length, 0);
  const bandCount = prepared.reduce((sum, item) => sum + item.rings.length - 1, 0);
  const columns = sides + 1;
  const vertices = ringCount * columns + prepared.length * 2;
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const alongs = new Float32Array(vertices * 2);
  const owners = new Float32Array(vertices);
  const index = new Uint32Array((bandCount * sides * 2 + prepared.length * sides * 2) * 3);
  const looks = new Float32Array(strands.length * 4);
  const spokes = Array.from({ length: columns }, (_, column) => [Math.cos((column / sides) * Math.PI * 2), Math.sin((column / sides) * Math.PI * 2)] as const);
  let vertex = 0;
  let face = 0;
  const put = (point: Point3, normal: Point3, along: number, around: number, owner: number) => {
    positions.set([point[0] * UNIT, point[1] * UNIT, point[2] * UNIT], vertex * 3);
    normals.set(normal, vertex * 3);
    alongs[vertex * 2] = along * UNIT;
    alongs[vertex * 2 + 1] = around;
    owners[vertex] = owner;
    return vertex++;
  };
  prepared.forEach(({ strand, rings, total }, owner) => {
    looks.set([WIRE_ORDER.indexOf(strand.color), total * UNIT, strand.radius * UNIT, tipsOf(strand)], owner * 4);
    const directions = rings.map((ring, at) => {
      // La dirección en un anillo, entre el tramo de antes y el de después
      let before = at - 1;
      while (before >= 0 && length(sub(ring.at, rings[before].at)) < 0.02) before--;
      let after = at + 1;
      while (after < rings.length && length(sub(rings[after].at, ring.at)) < 0.02) after++;
      const inward = before >= 0 ? unit(sub(ring.at, rings[before].at)) : null;
      const outward = after < rings.length ? unit(sub(rings[after].at, ring.at)) : null;
      if (inward && outward) return unit([inward[0] + outward[0], inward[1] + outward[1], inward[2] + outward[2]]);
      return inward ?? outward ?? ([0, 1, 0] as Point3);
    });
    // El marco se lleva de un anillo al siguiente sin que el tubo se retuerza
    let side = unit(cross(directions[0], Math.abs(directions[0][2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    const first = vertex;
    rings.forEach((ring, at) => {
      const direction = directions[at];
      const other = unit(cross(direction, side));
      side = unit(cross(other, direction));
      spokes.forEach(([cos, sin], column) => {
        const normal: Point3 = [side[0] * cos + other[0] * sin, side[1] * cos + other[1] * sin, side[2] * cos + other[2] * sin];
        put([ring.at[0] + normal[0] * ring.radius, ring.at[1] + normal[1] * ring.radius, ring.at[2] + normal[2] * ring.radius], normal, ring.along, column / sides, owner);
      });
      if (at === 0) return;
      for (let column = 0; column < sides; column++) {
        const [a, b] = [first + (at - 1) * columns + column, first + at * columns + column];
        index.set([a, a + 1, b + 1, a, b + 1, b], face * 3);
        face += 2;
      }
    });
    // Las puntas, cerradas
    for (const end of [0, rings.length - 1]) {
      const sign = end === 0 ? -1 : 1;
      const direction = directions[end];
      const center = put(rings[end].at, [direction[0] * sign, direction[1] * sign, direction[2] * sign], rings[end].along, 0, owner);
      for (let column = 0; column < sides; column++) {
        const from = first + end * columns + column;
        index.set(sign < 0 ? [center, from + 1, from] : [center, from, from + 1], face * 3);
        face++;
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("aAlong", new THREE.BufferAttribute(alongs, 2));
  geometry.setAttribute("aWire", new THREE.BufferAttribute(owners, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry, looks };
}
