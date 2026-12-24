// Encajar lo que se arrastra: al mover una estancia o estirar una pared, se pega
// a las de al lado dejando el grosor del tabique, y se alinea con las que ya hay
// para que las fachadas y los pasillos queden rectos.

import { boxesMeet, boxOf, cross, dot, EPS, growBox, place, sub, toMm, type Line, type Vec } from "./geometria";
import { wallBetween, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "./modelo";
import { edgesOf, onEdge, type Edge } from "./paredes";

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

/** El mejor par de ajustes en dos direcciones distintas, sumados. */
function combine(fits: Fit[], reach: number): SnapResult {
  if (fits.length === 0) return { shift: { x: 0, y: 0 }, guides: [] };
  const sorted = [...fits].sort((a, b) => weight(a, reach) - weight(b, reach));
  const first = sorted[0];
  const second = sorted.find((fit) => Math.abs(cross(fit.n, first.n)) > 0.2);
  if (!second) return { shift: { x: first.n.x * first.by, y: first.n.y * first.by }, guides: [first.guide] };
  // Desplazamiento que cumple los dos a la vez.
  const determinant = cross(first.n, second.n);
  const shift = {
    x: (first.by * second.n.y - second.by * first.n.y) / determinant,
    y: (first.n.x * second.by - second.n.x * first.by) / determinant,
  };
  return { shift, guides: [first.guide, second.guide] };
}

/** Lo que hay que correr una estancia (ya desplazada `shift`) para que encaje con las demás. */
export function snapRoom(drawing: PlanDrawing, room: DrawnRoom, shift: Vec, reach: number): SnapResult {
  const others = drawing.rooms.filter((other) => other.id !== room.id);
  const moved: DrawnRoom = { ...room, vertices: room.vertices.map((vertex) => ({ ...vertex, x: vertex.x + shift.x, y: vertex.y + shift.y })) };
  const box = growBox(boxOf(moved.vertices), ALIGN_REACH_M);
  const near = others.filter((other) => boxesMeet(box, boxOf(other.vertices)));
  const result = combine(
    edgesOf(moved).flatMap((edge) => fitsOf(drawing, room.kind, edge, near, reach)),
    reach,
  );
  return { shift: { x: toMm(shift.x + result.shift.x), y: toMm(shift.y + result.shift.y) }, guides: result.guides };
}

/** Cuánto hay que mover una pared (de los `by` metros hacia fuera que se piden) para que encaje. */
export function snapEdge(drawing: PlanDrawing, edge: Edge, by: number, reach: number): { by: number; guides: Line[] } {
  const moved: Edge = { ...edge, a: onEdge(edge, 0, -by), b: onEdge(edge, edge.length, -by) };
  const others = drawing.rooms.filter((room) => room.id !== edge.room.id);
  const fits = fitsOf(drawing, edge.room.kind, moved, others, reach).sort((a, b) => weight(a, reach) - weight(b, reach),
  );
  // También con las otras paredes de la misma estancia: así un quiebro se deshace solo.
  for (const own of edgesOf(edge.room)) {
    if (own.id === edge.id || Math.abs(cross(own.u, edge.u)) > 0.002 || dot(own.u, edge.u) < 0) continue;
    const away = -dot(sub(own.a, moved.a), edge.n);
    if (Math.abs(away) <= reach) fits.unshift({ n: edge.n, by: -away, guide: { a: own.a, b: own.b }, kind: "wall", apart: 0 });
  }
  const best = fits[0];
  return best ? { by: toMm(by - best.by), guides: [best.guide] } : { by: roundStep(by, edge), guides: [] };
}

/** Sin nada con lo que encajar, la medida de las paredes vecinas va de 5 en 5 cm. */
const STEP_M = 0.05;

function roundStep(by: number, edge: Edge): number {
  // Se redondea la profundidad de la estancia, no el movimiento: queda 3,45 y no 3,43 + 0,05.
  const depth = depthBehind(edge);
  if (depth === null) return toMm(Math.round(by / STEP_M) * STEP_M);
  return toMm(Math.round((depth + by) / STEP_M) * STEP_M - depth);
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
  return { point: { x: toMm(inX ? x : Math.round(x / STEP_M) * STEP_M), y: toMm(inY ? y : Math.round(y / STEP_M) * STEP_M) }, guides };
}

/** Encaja un rectángulo que se está dibujando con el dedo: el lado que se mueve y el de partida. */
export function snapCorner(drawing: PlanDrawing, kind: DrawnRoomKind, corner: Vec, opposite: Vec | null, reach: number): SnapPoint {
  const guides: Line[] = [];
  const out = { ...corner };
  for (const axis of ["x", "y"] as const) {
    let best: { by: number; guide: Line; cost: number } | null = null;
    // Hacia dónde queda la estancia nueva respecto a esta esquina (sin saberlo, se prueban los dos lados).
    const inward = opposite ? Math.sign(opposite[axis] - corner[axis]) || 1 : 0;
    for (const room of drawing.rooms) {
      for (const edge of edgesOf(room)) {
        const across = axis === "x" ? Math.abs(edge.u.x) : Math.abs(edge.u.y);
        if (across > 0.002) continue;
        const at = edge.a[axis];
        // La estancia existente queda al lado de su normal: al otro lado, dejando el tabique, va la nueva.
        const side = -Math.sign(axis === "x" ? edge.n.x : edge.n.y);
        const wall = wallBetween(drawing, kind, room.kind);
        const options = [
          { value: at + side * wall, ok: inward === 0 || inward === side, cost: 0 },
          { value: at, ok: inward === 0 || inward === -side, cost: reach * 0.25 },
        ];
        for (const option of options) {
          const by = option.value - corner[axis];
          const cost = Math.abs(by) + option.cost;
          if (option.ok && Math.abs(by) <= reach && (!best || cost < best.cost)) best = { by, guide: { a: edge.a, b: edge.b }, cost };
        }
      }
    }
    if (best) {
      out[axis] = corner[axis] + best.by;
      guides.push(best.guide);
    } else if (opposite) {
      const size = Math.round(Math.abs(corner[axis] - opposite[axis]) / STEP_M) * STEP_M;
      out[axis] = opposite[axis] + Math.sign(corner[axis] - opposite[axis]) * size;
    } else out[axis] = Math.round(corner[axis] / STEP_M) * STEP_M;
  }
  return { point: { x: toMm(out.x), y: toMm(out.y) }, guides };
}
