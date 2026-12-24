// Las paredes de un plano dibujado: qué hay detrás de cada una (otra estancia o
// la calle), por dónde va el contorno de fuera y dónde cabe un hueco.
//
// Los muros no se dibujan: son lo que queda entre las estancias y una banda
// alrededor de ellas. Aquí se calcula ese macizo una vez por cada reparto de
// estancias y se consulta desde las puertas, el DXF y la lámina.

import {
  boxesMeet,
  boxOf,
  cross,
  crossingOf,
  distance,
  dot,
  EPS,
  growBox,
  insidePolygon,
  inwardOf,
  length,
  place,
  scale,
  signedArea,
  sub,
  subtractSpans,
  unit,
  type Box,
  type Line,
  type Span,
  type Vec,
} from "./geometria";
import { MAX_SHARED_WALL_M, MIN_SHARED_WALL_M, outerWallOf, type DrawnRoom, type PlanDrawing } from "./modelo";

// ---------------------------------------------------------------------------
// Paredes de una estancia
// ---------------------------------------------------------------------------

/** Una pared de una estancia, vista desde dentro. */
export interface Edge {
  room: DrawnRoom;
  index: number;
  /** El vértice en el que empieza le da nombre. */
  id: string;
  a: Vec;
  b: Vec;
  /** Dirección, de `a` a `b`, y normal hacia dentro de la estancia. */
  u: Vec;
  n: Vec;
  length: number;
}

const edgeCache = new WeakMap<DrawnRoom, Edge[]>();

export function edgesOf(room: DrawnRoom): Edge[] {
  const known = edgeCache.get(room);
  if (known) return known;
  const count = room.vertices.length;
  const edges = room.vertices.map((start, index): Edge => {
    const end = room.vertices[(index + 1) % count];
    const u = unit(sub(end, start));
    return { room, index, id: start.id, a: { x: start.x, y: start.y }, b: { x: end.x, y: end.y }, u, n: inwardOf(u), length: distance(start, end) };
  });
  edgeCache.set(room, edges);
  return edges;
}

export const edgeById = (room: DrawnRoom, id: string): Edge | undefined => edgesOf(room).find((edge) => edge.id === id);

/** Punto de una pared a `along` metros de su principio y a `inside` metros hacia dentro. */
export const onEdge = (edge: Edge, along: number, inside = 0): Vec => place(edge.a, edge.u, along, edge.n, inside);

/** Dos paredes van en la misma dirección o en la contraria (hasta 0,6°). */
export const areParallel = (a: Pick<Edge, "u">, b: Pick<Edge, "u">): boolean => Math.abs(cross(a.u, b.u)) < 0.01;

/** Lo que pueden pisarse dos estancias sin que cuente: es redondeo. */
export const OVERLAP_SLACK_M = 0.005;

/** Dos estancias con paredes pegadas, sin sitio para un tabique. */
export function areTouching(first: DrawnRoom, second: DrawnRoom): boolean {
  for (const edge of edgesOf(first)) {
    for (const other of edgesOf(second)) {
      if (dot(edge.u, other.u) > -0.999) continue;
      const gap = -dot(sub(other.a, edge.a), edge.n);
      if (gap < -OVERLAP_SLACK_M || gap >= MIN_SHARED_WALL_M) continue;
      const ends = [dot(sub(other.a, edge.a), edge.u), dot(sub(other.b, edge.a), edge.u)].sort((a, b) => a - b);
      if (Math.min(ends[1], edge.length) - Math.max(ends[0], 0) > 0.05) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Contorno de fuera
// ---------------------------------------------------------------------------

interface Shape {
  points: Vec[];
  box: Box;
  /** Lados que pueden dar a la calle. Los demás quedan siempre dentro del macizo y no se miran. */
  rims: Line[];
}

const shapeOf = (points: Vec[], rims: Line[] = []): Shape => ({ points, box: boxOf(points), rims });

/** Pico máximo de una esquina en punta, en veces el grosor del muro. */
const MITER_LIMIT = 3;

/** Las piezas del macizo de una estancia: ella misma, la banda de cada pared y los rincones de sus esquinas. */
function solidShapes(room: DrawnRoom, thickness: number): Shape[] {
  const edges = edgesOf(room);
  const shapes = [shapeOf(room.vertices.map(({ x, y }) => ({ x, y })))];
  /** La esquina entre una pared y la siguiente sale hacia fuera. */
  const convex = edges.map((edge, index) => cross(edge.u, edges[(index + 1) % edges.length].u) > 1e-6);
  edges.forEach((edge, index) => {
    const outA = onEdge(edge, 0, -thickness);
    const outB = onEdge(edge, edge.length, -thickness);
    // Las cabezas de la banda solo asoman en los rincones hacia dentro; en los demás las tapa la esquina.
    const rims: Line[] = [{ a: outB, b: outA }];
    if (!convex[index]) rims.push({ a: edge.b, b: outB });
    if (!convex[(index + edges.length - 1) % edges.length]) rims.push({ a: outA, b: edge.a });
    shapes.push(shapeOf([edge.a, edge.b, outB, outA], rims));
    if (!convex[index]) return;
    const next = edges[(index + 1) % edges.length];
    const outNext = onEdge(next, 0, -thickness);
    const tip = crossingOf(outB, edge.u, outNext, next.u);
    if (tip && distance(tip, edge.b) <= MITER_LIMIT * thickness) shapes.push(shapeOf([edge.b, outNext, tip, outB], [{ a: outNext, b: tip }, { a: tip, b: outB }]));
    else shapes.push(shapeOf([edge.b, outNext, outB], [{ a: outNext, b: outB }]));
  });
  return shapes;
}

/** Un lazo cerrado del contorno. */
export interface OutlineLoop {
  points: Vec[];
  /** `true` si rodea un hueco sin dibujar que queda entre estancias (un patinillo). */
  hole: boolean;
}

/** A cuánto se mira de cada lado de una línea para saber si es borde del macizo. */
const SIDE_M = 0.0004;

/**
 * Contorno del macizo de todas las estancias con sus muros. Se parten todas las
 * líneas por donde se cruzan y se quedan los trozos que tienen macizo a un solo
 * lado. Sin librerías y sin casos especiales: da igual que dos bandas
 * coincidan, se toquen o se pisen.
 */
function traceOutline(shapes: Shape[]): OutlineLoop[] {
  const lines: Array<Line & { box: Box }> = [];
  for (const { rims } of shapes) for (const { a, b } of rims) if (distance(a, b) > EPS) lines.push({ a, b, box: growBox(boxOf([a, b]), EPS) });
  // Por orden de izquierda a derecha: al llegar a una que empieza más allá, las demás tampoco tocan.
  lines.sort((a, b) => a.box.minX - b.box.minX);
  const solidAt = (p: Vec): boolean => shapes.some((shape) => p.x >= shape.box.minX && p.x <= shape.box.maxX && p.y >= shape.box.minY && p.y <= shape.box.maxY && insidePolygon(shape.points, p));

  const pieces = new Map<string, Line>();
  const key = (p: Vec): string => `${Math.round(p.x * 1000)}:${Math.round(p.y * 1000)}`;
  for (const line of lines) {
    const size = distance(line.a, line.b);
    const u = scale(sub(line.b, line.a), 1 / size);
    const cuts = [0, size];
    for (const other of lines) {
      if (other.box.minX > line.box.maxX) break;
      if (other === line || !boxesMeet(line.box, other.box)) continue;
      const v = sub(other.b, other.a);
      const denominator = cross(u, v);
      if (Math.abs(denominator) < 1e-6 * length(v)) {
        // En la misma dirección: si van una encima de otra, se corta donde empieza y acaba la otra.
        if (Math.abs(cross(u, sub(other.a, line.a))) > EPS) continue;
        for (const end of [other.a, other.b]) cuts.push(dot(sub(end, line.a), u));
        continue;
      }
      const t = cross(sub(other.a, line.a), v) / denominator;
      const s = cross(sub(other.a, line.a), u) / denominator;
      const slack = EPS / length(v);
      if (s > -slack && s < 1 + slack) cuts.push(t);
    }
    const marks = cuts.filter((cut) => cut >= 0 && cut <= size).sort((a, b) => a - b);
    let from = marks[0];
    for (const to of marks.slice(1)) {
      if (to - from <= EPS) continue;
      const centre = place(line.a, u, (from + to) / 2);
      const n = inwardOf(u);
      const left = solidAt(place(centre, n, SIDE_M));
      const right = solidAt(place(centre, n, -SIDE_M));
      if (left !== right) {
        // Con el macizo a la izquierda de la marcha (la normal «hacia dentro»).
        const [a, b] = left ? [place(line.a, u, from), place(line.a, u, to)] : [place(line.a, u, to), place(line.a, u, from)];
        pieces.set(`${key(a)}>${key(b)}`, { a, b });
      }
      from = to;
    }
  }
  return chainLoops([...pieces.values()], key);
}

/** Encadena los trozos en lazos cerrados y junta los que siguen en línea recta. */
function chainLoops(pieces: Line[], key: (p: Vec) => string): OutlineLoop[] {
  const starts = new Map<string, number[]>();
  pieces.forEach((piece, index) => {
    const at = key(piece.a);
    const list = starts.get(at);
    if (list) list.push(index);
    else starts.set(at, [index]);
  });
  const used = new Array<boolean>(pieces.length).fill(false);
  const loops: OutlineLoop[] = [];
  for (let first = 0; first < pieces.length; first++) {
    if (used[first]) continue;
    const points: Vec[] = [];
    let current = first;
    let closed = false;
    for (let guard = 0; guard <= pieces.length; guard++) {
      used[current] = true;
      points.push(pieces[current].a);
      const end = key(pieces[current].b);
      if (end === key(pieces[first].a)) {
        closed = true;
        break;
      }
      const options = (starts.get(end) ?? []).filter((index) => !used[index]);
      if (options.length === 0) break;
      // Donde se tocan dos lazos por una esquina se gira lo más posible hacia fuera, para no mezclarlos.
      const u = unit(sub(pieces[current].b, pieces[current].a));
      const turn = (index: number): number => {
        const v = unit(sub(pieces[index].b, pieces[index].a));
        return Math.atan2(cross(u, v), dot(u, v));
      };
      current = options.reduce((best, index) => (turn(index) < turn(best) ? index : best));
    }
    if (!closed || points.length < 3) continue;
    const corners = points.filter((point, index) => {
      const before = points[(index + points.length - 1) % points.length];
      const after = points[(index + 1) % points.length];
      return Math.abs(cross(unit(sub(point, before)), unit(sub(after, point)))) > 1e-4;
    });
    if (corners.length >= 3) loops.push({ points: corners, hole: signedArea(corners) < 0 });
  }
  return loops;
}

const outlineCache = new WeakMap<ReadonlyArray<DrawnRoom>, { outer: number; loops: OutlineLoop[] }>();

/** Contorno de fuera de la planta (y de los patinillos que queden dentro). */
export function outlineOf(drawing: PlanDrawing): OutlineLoop[] {
  const known = outlineCache.get(drawing.rooms);
  if (known && known.outer === drawing.walls.outer) return known.loops;
  const loops = traceOutline(drawing.rooms.flatMap((room) => solidShapes(room, outerWallOf(drawing, room))));
  outlineCache.set(drawing.rooms, { outer: drawing.walls.outer, loops });
  return loops;
}

// ---------------------------------------------------------------------------
// Qué hay detrás de una pared
// ---------------------------------------------------------------------------

/** Trozo de una pared con lo que tiene detrás. */
export interface Backing extends Span {
  /** Grosor del muro en ese trozo, en metros. */
  thickness: number;
  /** Pared de la estancia de al lado, o `null` si da fuera. */
  other: Edge | null;
}

const backingCache = new WeakMap<ReadonlyArray<DrawnRoom>, Map<string, Backing[]>>();

/** Los trozos de una pared en los que el muro tiene un grosor claro, con lo que hay al otro lado. */
export function backingsOf(drawing: PlanDrawing, edge: Edge): Backing[] {
  const loops = outlineOf(drawing);
  let cache = backingCache.get(drawing.rooms);
  if (!cache) backingCache.set(drawing.rooms, (cache = new Map()));
  const name = `${edge.room.id}/${edge.id}/${drawing.walls.outer}`;
  const known = cache.get(name);
  if (known) return known;

  /** Candidatos: líneas paralelas a la pared, por detrás de ella y mirándola. */
  const candidates: Array<Span & { thickness: number; other: Edge | null }> = [];
  const consider = (a: Vec, b: Vec, other: Edge | null, least: number) => {
    const u = unit(sub(b, a));
    if (Math.abs(cross(edge.u, u)) > 0.01) return;
    const thickness = -dot(sub(a, edge.a), edge.n);
    const second = -dot(sub(b, edge.a), edge.n);
    if (Math.abs(thickness - second) > 0.01) return;
    if (thickness < least || thickness > MAX_SHARED_WALL_M + EPS) return;
    const ends = [dot(sub(a, edge.a), edge.u), dot(sub(b, edge.a), edge.u)].sort((p, q) => p - q);
    const from = Math.max(0, ends[0]);
    const to = Math.min(edge.length, ends[1]);
    if (to - from > EPS) candidates.push({ from, to, thickness: (thickness + second) / 2, other });
  };
  for (const room of drawing.rooms) {
    if (room.id === edge.room.id) continue;
    for (const other of edgesOf(room)) if (dot(other.u, edge.u) < 0) consider(other.a, other.b, other, MIN_SHARED_WALL_M);
  }
  // El contorno lleva el macizo a su izquierda: el borde de fuera de esta pared va en su misma dirección.
  for (const loop of loops) {
    for (let i = 0; i < loop.points.length; i++) {
      const a = loop.points[i];
      const b = loop.points[(i + 1) % loop.points.length];
      if (dot(sub(b, a), edge.u) > 0) consider(a, b, null, MIN_SHARED_WALL_M);
    }
  }
  // En cada trozo manda lo primero que se encuentra al salir.
  const marks = [...new Set(candidates.flatMap((item) => [item.from, item.to]))].sort((a, b) => a - b);
  const backings: Backing[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const [from, to] = [marks[i], marks[i + 1]];
    if (to - from <= EPS) continue;
    const centre = (from + to) / 2;
    const over = candidates.filter((item) => item.from < centre && item.to > centre);
    if (over.length === 0) continue;
    const nearest = over.reduce((best, item) => (item.thickness < best.thickness ? item : best));
    const last = backings[backings.length - 1];
    if (last && Math.abs(last.to - from) <= 2 * EPS && last.other === nearest.other && Math.abs(last.thickness - nearest.thickness) < 0.002) last.to = to;
    else backings.push({ from, to, thickness: nearest.thickness, other: nearest.other });
  }
  cache.set(name, backings);
  return backings;
}

/** Trozos de la pared que dan a la calle, a un patinillo o a una estancia al aire libre. */
export function outsideSpans(drawing: PlanDrawing, edge: Edge, isOpenAir: (room: DrawnRoom) => boolean): Backing[] {
  return backingsOf(drawing, edge).filter((item) => item.other === null || isOpenAir(item.other.room));
}

/** Lo que se puede salir un hueco de su trozo de muro por el redondeo al milímetro. */
const FIT_M = 0.002;

/** Lo que hay detrás de un trozo de pared, si es lo mismo de punta a punta. */
export function backingAt(drawing: PlanDrawing, edge: Edge, span: Span): Backing | null {
  return backingsOf(drawing, edge).find((item) => item.from <= span.from + FIT_M && item.to >= span.to - FIT_M) ?? null;
}

/** El mismo trozo, medido desde el principio de la pared de enfrente (que va en sentido contrario). */
export function projectSpan(edge: Edge, span: Span, other: Edge): Span {
  const ends = [span.from, span.to].map((along) => dot(sub(onEdge(edge, along), other.a), other.u)).sort((a, b) => a - b);
  return { from: ends[0], to: ends[1] };
}

export { subtractSpans };
