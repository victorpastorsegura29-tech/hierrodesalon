// Encajar lo que se arrastra: al mover una estancia o estirar una pared, se pega
// a las de al lado dejando el grosor del tabique, y se alinea con las que ya hay
// para que las fachadas y los pasillos queden rectos.

import type { Magnet } from "../calco/iman";
import { add, boxesMeet, boxOf, cross, dot, EPS, growBox, length, overlapDepth, place, sub, toMm, type Box, type Line, type Vec } from "./geometria";
import { wallBetween, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "./modelo";
import { areTouching, edgesOf, onEdge, OVERLAP_SLACK_M, type Edge } from "./paredes";

/** Un ajuste posible: moverse `by` metros en la dirección `n` deja lo arrastrado encajado. */
interface Fit {
  n: Vec;
  by: number;
  /** Línea que se enseña mientras encaja. */
  guide: Line;
  /** Pegarse a un tabique pesa más que alinearse con una pared lejana. */
  kind: "wall" | "align";
  /** Lo lejos que queda la pared con la que se alinea, a lo largo. */
  apart: number;
}

export interface SnapResult {
  /** Lo que hay que desplazar lo arrastrado. */
  shift: Vec;
  /** Líneas con las que ha encajado, para enseñarlas. */
  guides: Line[];
}

/** Un punto encajado (una esquina), con sus líneas. */
export interface SnapPoint {
  point: Vec;
  guides: Line[];
}

/** Hasta dónde llega el alineado con una pared que no está justo al lado, en metros. */
const ALIGN_REACH_M = 12;
/** Una estancia que se lleva un poco encima de otra se pone a su lado: como mucho se corre esto, en metros, y nunca más de media estancia. */
const PUSH_M = 1.5;

/** Lo que se solapan (o lo que les falta para solaparse, en negativo) dos paredes paralelas, a lo largo. */
function sharedAlong(edge: Pick<Edge, "a" | "u" | "length">, other: Edge): number {
  const ends = [dot(sub(other.a, edge.a), edge.u), dot(sub(other.b, edge.a), edge.u)].sort((a, b) => a - b);
  return Math.min(ends[1], edge.length) - Math.max(ends[0], 0);
}

/** Ajustes de una pared con las de las demás estancias, a menos de `reach` metros. */
function fitsOf(drawing: PlanDrawing, kind: DrawnRoomKind, edge: Edge, others: ReadonlyArray<DrawnRoom>, reach: number): Fit[] {
  const fits: Fit[] = [];
  for (const room of others) {
    for (const other of edgesOf(room)) {
      if (Math.abs(cross(edge.u, other.u)) > 0.002) continue;
      const shared = sharedAlong(edge, other);
      // Hacia fuera de la estancia (−n): dónde está la otra pared.
      const away = -dot(sub(other.a, edge.a), edge.n);
      const facing = dot(edge.u, other.u) < 0;
      const span = (): Line => {
        const all = [0, edge.length, dot(sub(other.a, edge.a), edge.u), dot(sub(other.b, edge.a), edge.u)];
        const at = facing ? 0 : -away;
        return { a: place(edge.a, edge.u, Math.min(...all), edge.n, at), b: place(edge.a, edge.u, Math.max(...all), edge.n, at) };
      };
      if (facing && shared > -0.3) {
        const wall = wallBetween(drawing, kind, room.kind);
        const by = away - wall;
        if (Math.abs(by) <= reach) fits.push({ n: edge.n, by: -by, guide: { a: onEdge(other, 0), b: onEdge(other, other.length) }, kind: "wall", apart: 0 });
      } else if (!facing && shared > -ALIGN_REACH_M) {
        if (Math.abs(away) <= reach) fits.push({ n: edge.n, by: -away, guide: span(), kind: "align", apart: Math.max(0, -shared) });
      }
    }
  }
  return fits;
}

const weight = (fit: Fit, reach: number): number => Math.abs(fit.by) + (fit.kind === "align" ? reach * 0.25 : 0) + fit.apart * reach * 0.02;

/** Dos ajustes que se pueden cumplir a la vez: van en direcciones distintas. */
const areApart = (a: Fit, b: Fit): boolean => Math.abs(cross(a.n, b.n)) > 0.2;

/** Desplazamiento que cumple un ajuste, o dos a la vez. */
function shiftOf([first, second]: ReadonlyArray<Fit>): Vec {
  if (!first) return { x: 0, y: 0 };
  if (!second) return { x: first.n.x * first.by, y: first.n.y * first.by };
  const determinant = cross(first.n, second.n);
  return {
    x: (first.by * second.n.y - second.by * first.n.y) / determinant,
    y: (first.n.x * second.by - second.n.x * first.by) / determinant,
  };
}

/** El mejor ajuste y, si lo hay, el mejor en otra dirección. */
function bestFits(fits: ReadonlyArray<Fit>, reach: number): Fit[] {
  const [first, ...rest] = [...fits].sort((a, b) => weight(a, reach) - weight(b, reach));
  if (!first) return [];
  const second = rest.find((fit) => areApart(fit, first));
  return second ? [first, second] : [first];
}

const movedBy = (room: DrawnRoom, by: Vec): DrawnRoom => ({ ...room, vertices: room.vertices.map((vertex) => ({ ...vertex, x: vertex.x + by.x, y: vertex.y + by.y })) });

/** Estancias a las que pisa una, o a las que se arrima tanto que no queda tabique. */
export const crowdedBy = (room: DrawnRoom, others: ReadonlyArray<DrawnRoom>): DrawnRoom[] => others.filter((other) => overlapDepth(room.vertices, other.vertices) > OVERLAP_SLACK_M || areTouching(room, other));

/** Cómo sacar de encima de las demás a una estancia que las pisa un poco: lo que menos la mueva. Vacío si no las pisa, o si está tan encima que será a propósito. */
function pushOut(drawing: PlanDrawing, room: DrawnRoom, others: ReadonlyArray<DrawnRoom>): Fit[] {
  if (crowdedBy(room, others).length === 0) return [];
  const box = boxOf(room.vertices);
  const ways: Fit[] = [];
  for (const other of others) {
    const wall = wallBetween(drawing, room.kind, other.kind);
    for (const edge of edgesOf(room)) {
      const half = (Math.abs(edge.n.x) * (box.maxX - box.minX) + Math.abs(edge.n.y) * (box.maxY - box.minY)) / 2;
      for (const face of edgesOf(other)) {
        if (dot(edge.u, face.u) > -0.999 || sharedAlong(edge, face) < EPS) continue;
        const inside = dot(sub(face.a, edge.a), edge.n);
        if (inside > -wall + EPS && inside <= Math.min(PUSH_M, half)) ways.push({ n: edge.n, by: inside + wall, guide: { a: face.a, b: face.b }, kind: "wall", apart: 0 });
      }
    }
  }
  const pairs = ways.flatMap((first, index) => ways.slice(index + 1).flatMap((second) => (areApart(first, second) ? [[first, second]] : [])));
  const tries = [...ways.map((way) => [way]), ...pairs].sort((a, b) => length(shiftOf(a)) - length(shiftOf(b)));
  return tries.find((fits) => crowdedBy(movedBy(room, shiftOf(fits)), others).length === 0) ?? [];
}

/** Lo que hay que correr una estancia (ya desplazada `shift`) para que encaje con las demás. */
export function snapRoom(drawing: PlanDrawing, room: DrawnRoom, shift: Vec, reach: number): SnapResult {
  const moved = movedBy(room, shift);
  const box = growBox(boxOf(moved.vertices), ALIGN_REACH_M);
  const near = drawing.rooms.filter((other) => other.id !== room.id && boxesMeet(box, boxOf(other.vertices)));
  const fits = bestFits(
    edgesOf(moved).flatMap((edge) => fitsOf(drawing, room.kind, edge, near, reach)),
    reach,
  );
  const fitted = add(shift, shiftOf(fits));
  const out = pushOut(drawing, movedBy(room, fitted), near);
  const total = add(fitted, shiftOf(out));
  // Al sacarla de encima de otra, lo que ya encajaba en la otra dirección sigue encajando.
  const guides = [...out, ...fits.filter((fit) => out.every((way) => Math.abs(dot(way.n, fit.n)) < 0.05))].map((fit) => fit.guide);
  return { shift: { x: toMm(total.x), y: toMm(total.y) }, guides };
}

/** Lo que se busca en el plano calcado, en metros: con el plano muy lejos o muy cerca, ni media habitación ni nada. */
const PHOTO_REACH_M = [0.12, 0.45] as const;
/** Con una pared del plano calcado debajo, la estancia de al lado solo manda si cae casi en el mismo sitio. */
const BESIDE_PHOTO_M = 0.09;
/** Las medidas que salen del plano calcado van al centímetro. */
const PHOTO_STEP_M = 0.01;

const photoReach = (reach: number): number => Math.min(PHOTO_REACH_M[1], Math.max(PHOTO_REACH_M[0], reach));
const roundTo = (value: number, step: number): number => Math.round(value / step) * step;

/** Lo que hay que sacar una pared recta (hacia fuera de su estancia) para dejarla en la del plano calcado. */
function outToPhoto(edge: Edge, magnet: Magnet, reach: number): number | null {
  const axis = Math.abs(edge.u.x) < 0.002 ? "x" : Math.abs(edge.u.y) < 0.002 ? "y" : null;
  if (!axis) return null;
  const along = axis === "x" ? "y" : "x";
  const [from, to] = [edge.a[along], edge.b[along]].sort((a, b) => a - b);
  const inside = edge.n[axis] > 0 ? 1 : -1;
  const found = magnet.near(axis, edge.a[axis], from, to, inside, photoReach(reach));
  return found === null ? null : -(found - edge.a[axis]) * inside;
}

/** Cuánto hay que mover una pared (de los `wanted` metros hacia fuera que se piden) para que encaje. */
export function snapEdge(drawing: PlanDrawing, edge: Edge, wanted: number, reach: number, photo: { magnet: Magnet; reach: number } | null = null): { by: number; guides: Line[] } {
  const at = (by: number): Edge => ({ ...edge, a: onEdge(edge, 0, -by), b: onEdge(edge, edge.length, -by) });
  const out = photo ? outToPhoto(at(wanted), photo.magnet, photo.reach) : null;
  const by = wanted + (out ?? 0);
  const moved = at(by);
  if (out !== null) reach = BESIDE_PHOTO_M;
  const others = drawing.rooms.filter((room) => room.id !== edge.room.id);
  const fits = fitsOf(drawing, edge.room.kind, moved, others, reach).sort((a, b) => weight(a, reach) - weight(b, reach));
  // También con las otras paredes de la misma estancia: así un quiebro se deshace solo.
  for (const own of edgesOf(edge.room)) {
    if (own.id === edge.id || Math.abs(cross(own.u, edge.u)) > 0.002 || dot(own.u, edge.u) < 0) continue;
    const away = -dot(sub(own.a, moved.a), edge.n);
    if (Math.abs(away) <= reach) fits.unshift({ n: edge.n, by: -away, guide: { a: own.a, b: own.b }, kind: "wall", apart: 0 });
  }
  const best = fits[0];
  if (best) return { by: toMm(by - best.by), guides: [best.guide] };
  return out === null ? { by: roundStep(by, edge, STEP_M), guides: [] } : { by: roundStep(by, edge, PHOTO_STEP_M), guides: [{ a: moved.a, b: moved.b }] };
}

/** Sin nada con lo que encajar, la medida de las paredes vecinas va de 5 en 5 cm. */
const STEP_M = 0.05;

function roundStep(by: number, edge: Edge, step: number): number {
  // Se redondea la profundidad de la estancia, no el movimiento: queda 3,45 y no 3,43 + 0,05.
  const depth = depthBehind(edge);
  return toMm(depth === null ? roundTo(by, step) : roundTo(depth + by, step) - depth);
}

/** Distancia de una pared a la de enfrente, dentro de su estancia. */
export function depthBehind(edge: Edge): number | null {
  let best: number | null = null;
  for (const other of edgesOf(edge.room)) {
    if (other.id === edge.id || dot(other.u, edge.u) > -0.999 || sharedAlong(edge, other) < EPS) continue;
    const depth = dot(sub(other.a, edge.a), edge.n);
    if (depth > EPS && (best === null || depth < best)) best = depth;
  }
  return best;
}

/** Encaja la esquina que se arrastra: a escuadra con las dos de al lado, o alineada con otra esquina del plano. */
export function snapVertex(room: DrawnRoom, vertexId: string, to: Vec, reach: number): SnapPoint {
  const index = room.vertices.findIndex((vertex) => vertex.id === vertexId);
  if (index < 0) return { point: to, guides: [] };
  const count = room.vertices.length;
  const neighbours = [room.vertices[(index + count - 1) % count], room.vertices[(index + 1) % count]];
  let { x, y } = to;
  const guides: Line[] = [];
  const nearest = (value: number, options: Array<{ value: number; from: Vec }>) => options.filter((option) => Math.abs(option.value - value) <= reach).sort((a, b) => Math.abs(a.value - value) - Math.abs(b.value - value))[0];
  const inX = nearest(to.x, neighbours.map((point) => ({ value: point.x, from: point })));
  const inY = nearest(to.y, neighbours.map((point) => ({ value: point.y, from: point })));
  if (inX) x = inX.value;
  if (inY) y = inY.value;
  if (inX) guides.push({ a: inX.from, b: { x, y } });
  if (inY) guides.push({ a: inY.from, b: { x, y } });
  return { point: { x: toMm(inX ? x : roundTo(x, STEP_M)), y: toMm(inY ? y : roundTo(y, STEP_M)) }, guides };
}

/** Sitio en el que un lado nuevo queda pegado a una estancia que ya está, o en línea con ella. `inside`: hacia dónde queda la suya. */
function besideRooms(drawing: PlanDrawing, kind: DrawnRoomKind, axis: "x" | "y", at: number, inside: 1 | -1, reach: number): { value: number; guide: Line } | null {
  let best: { value: number; guide: Line; cost: number } | null = null;
  for (const room of drawing.rooms) {
    for (const edge of edgesOf(room)) {
      if (Math.abs(edge.u[axis]) > 0.002) continue;
      // La estancia que ya está queda al lado de su normal: al otro lado, dejando el tabique, va la nueva.
      const beyond = edge.n[axis] > 0 ? -1 : 1;
      const value = edge.a[axis] + (inside === beyond ? beyond * wallBetween(drawing, kind, room.kind) : 0);
      const cost = Math.abs(value - at) + (inside === beyond ? 0 : reach * 0.25);
      if (Math.abs(value - at) <= reach && (!best || cost < best.cost)) best = { value, guide: { a: edge.a, b: edge.b }, cost };
    }
  }
  return best;
}

/** Encaja el rectángulo que se dibuja de esquina a esquina: cada lado, con el plano calcado, con las estancias que ya hay o de 5 en 5 cm. */
export function snapBox(drawing: PlanDrawing, kind: DrawnRoomKind, start: Vec, end: Vec, reach: number, photo: { magnet: Magnet; reach: number } | null = null): { box: Box; guides: Line[] } {
  const guides: Line[] = [];
  const traced: Array<{ axis: "x" | "y"; value: number }> = [];
  const spanOf = (axis: "x" | "y"): [number, number] => {
    const along = axis === "x" ? "y" : "x";
    const [from, to] = [start[along], end[along]].sort((a, b) => a - b);
    const side = (at: number, inside: 1 | -1, origin: number | null): number => {
      const face = photo?.magnet.near(axis, at, from, to, inside, photoReach(photo.reach)) ?? null;
      const beside = besideRooms(drawing, kind, axis, face ?? at, inside, face === null ? reach : BESIDE_PHOTO_M);
      if (beside) guides.push(beside.guide);
      else if (face !== null) traced.push({ axis, value: face });
      if (beside) return beside.value;
      const step = face === null ? STEP_M : PHOTO_STEP_M;
      // Se redondea lo que mide la estancia, no dónde cae.
      return origin === null ? roundTo(face ?? at, step) : origin + roundTo((face ?? at) - origin, step);
    };
    const inside = end[axis] >= start[axis] ? 1 : -1;
    const first = side(start[axis], inside, null);
    const second = side(end[axis], inside === 1 ? -1 : 1, first);
    return [Math.min(first, second), Math.max(first, second)];
  };
  const [x, y] = [spanOf("x"), spanOf("y")];
  const box = { minX: toMm(x[0]), minY: toMm(y[0]), maxX: toMm(x[1]), maxY: toMm(y[1]) };
  for (const { axis, value } of traced) guides.push(axis === "x" ? { a: { x: value, y: box.minY }, b: { x: value, y: box.maxY } } : { a: { x: box.minX, y: value }, b: { x: box.maxX, y: value } });
  return { box, guides };
}
