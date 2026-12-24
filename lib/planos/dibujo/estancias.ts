// Cambiar las estancias de un plano dibujado: añadir, mover, estirar una pared,
// poner una medida exacta, quitar una esquina... Cada operación devuelve un
// dibujo nuevo (el anterior no se toca: así se puede deshacer) y lleva consigo
// las puertas, ventanas y mecanismos que iban en esas paredes.

import {
  add,
  areaOf,
  boxOf,
  clamp,
  cross,
  crossingOf,
  distance,
  dot,
  EPS,
  insidePolygon,
  innerPoint,
  inscribedSquare,
  isSimple,
  nearestOn,
  overlapDepth,
  place,
  scale,
  signedArea,
  sub,
  toMm,
  unit,
  type Vec,
} from "./geometria";
import {
  MAX_SHARED_WALL_M,
  ROOM_KINDS,
  freeRoomName,
  roomById,
  wallBetween,
  type DrawnOpening,
  type DrawnPoint,
  type DrawnRoom,
  type DrawnRoomKind,
  type DrawnVertex,
  type PlanDrawing,
} from "./modelo";
import { areParallel, edgeById, edgesOf, onEdge, type Edge } from "./paredes";

/** Ningún lado de una estancia baja de esto, en metros. */
export const MIN_SIDE_M = 0.05;
/** Ni ninguna estancia de esto de ancho a ancho. */
export const MIN_ROOM_M = 0.4;

// ---------------------------------------------------------------------------
// Crear
// ---------------------------------------------------------------------------

/** Centro del papel en blanco: ahí sale la primera estancia. Es el del salón de medida corriente con su esquina en el origen. */
export const SHEET_CENTRE: Vec = { x: ROOM_KINDS.living.size[0] / 2, y: ROOM_KINDS.living.size[1] / 2 };

/** Rectángulo de `width` × `height` con su esquina de arriba a la izquierda en (x, y). */
export function rectangleOutline(x: number, y: number, width: number, height: number): Vec[] {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

const withIds = (points: ReadonlyArray<Vec>, seq: number): DrawnVertex[] => points.map((point, index) => ({ id: `v${seq + index}`, x: toMm(point.x), y: toMm(point.y) }));

/** Añade una estancia con ese contorno (en cualquier sentido). */
export function addRoom(drawing: PlanDrawing, kind: DrawnRoomKind, outline: ReadonlyArray<Vec>, name = freeRoomName(drawing, kind)): { drawing: PlanDrawing; room: DrawnRoom } {
  const points = signedArea(outline) < 0 ? [...outline].reverse() : outline;
  const room: DrawnRoom = { id: `r${drawing.seq}`, kind, name, vertices: withIds(points, drawing.seq + 1) };
  return { drawing: { ...drawing, rooms: [...drawing.rooms, room], seq: drawing.seq + 1 + points.length }, room };
}

/** Lo que vale un metro de tabique compartido frente a un metro más de plano. */
const SHARED_WEIGHT = 0.5;
/** Lo que tiene que tocar a la de al lado para que quepa una puerta, en metros. */
const TOUCH_M = 0.8;

/**
 * El mejor sitio para una estancia de ese tamaño: pegada a la elegida (o a la
 * última) con el muro en medio, donde el plano quede más recogido y toque a más
 * estancias, para no dejar huecos entre ellas. Si no cabe en ninguno, a la
 * derecha de todo. `score`: cuanto menos, mejor.
 */
function bestSpot(drawing: PlanDrawing, kind: DrawnRoomKind, width: number, height: number, nextTo?: string): Vec & { score: number } {
  if (drawing.rooms.length === 0) {
    // La primera, en el centro del papel; si se calca una imagen, en el de la imagen.
    const { underlay } = drawing;
    const centre = underlay ? { x: underlay.x + (underlay.width * underlay.metersPerPixel) / 2, y: underlay.y + (underlay.height * underlay.metersPerPixel) / 2 } : SHEET_CENTRE;
    return { x: toMm(centre.x - width / 2), y: toMm(centre.y - height / 2), score: 0 };
  }
  const items = drawing.rooms.map((room) => ({ room, box: boxOf(room.vertices), wall: wallBetween(drawing, kind, room.kind) }));
  const chosen = items.find((item) => item.room.id === nextTo);
  const order = [...(chosen ? [chosen] : []), ...[...items].reverse().filter((item) => item !== chosen)];
  const free = ({ x, y }: Vec): boolean => {
    const outline = rectangleOutline(x, y, width, height);
    return items.every(({ room, wall }) => {
      const gap = wall - 0.002;
      const grown = rectangleOutline(x - gap, y - gap, width + 2 * gap, height + 2 * gap);
      return overlapDepth(grown, room.vertices) < EPS && overlapDepth(outline, room.vertices) < EPS;
    });
  };
  const all = boxOf(drawing.rooms.flatMap((room) => room.vertices));
  const spread = ({ x, y }: Vec): number => {
    const sides = [Math.max(all.maxX, x + width) - Math.min(all.minX, x), Math.max(all.maxY, y + height) - Math.min(all.minY, y)];
    return Math.max(...sides) + Math.min(...sides) * 0.35;
  };
  const near = (p: number, q: number): boolean => Math.abs(p - q) < 0.005;
  const overlap = (p: number, q: number, from: number, long: number): number => Math.max(0, Math.min(Math.max(p, q), from + long) - Math.max(Math.min(p, q), from));
  /** Metros de tabique a medias con las que ya hay. */
  const shared = ({ x, y }: Vec): number => {
    let total = 0;
    for (const { room, wall } of items) {
      room.vertices.forEach((a, index) => {
        const b = room.vertices[(index + 1) % room.vertices.length];
        if (near(a.x, b.x) && (near(a.x, x + width + wall) || near(a.x, x - wall))) total += overlap(a.y, b.y, y, height);
        else if (near(a.y, b.y) && (near(a.y, y + height + wall) || near(a.y, y - wall))) total += overlap(a.x, b.x, x, width);
      });
    }
    return total;
  };
  for (const { box, wall } of order) {
    // A la derecha, abajo, a la izquierda y arriba; a ras de la elegida o pegada también a otra que haya por ese lado.
    const along = (axis: "x" | "y", long: number): number[] => {
      const [min, max] = axis === "x" ? [box.minX, box.maxX] : [box.minY, box.maxY];
      const least = Math.min(TOUCH_M, long, max - min);
      const beside = items.flatMap((item) => (item.box === box ? [] : axis === "x" ? [item.box.maxX + item.wall, item.box.minX - item.wall - long] : [item.box.maxY + item.wall, item.box.minY - item.wall - long]));
      return [min, max - long, ...beside].filter((at) => Math.min(at + long, max) - Math.max(at, min) >= least - EPS);
    };
    const spots: Vec[] = [
      ...along("y", height).map((y) => ({ x: box.maxX + wall, y })),
      ...along("x", width).map((x) => ({ x, y: box.maxY + wall })),
      ...along("y", height).map((y) => ({ x: box.minX - wall - width, y })),
      ...along("x", width).map((x) => ({ x, y: box.minY - wall - height })),
    ];
    // Entre sitios igual de buenos, el primero de la lista: sin redondear lo decidirían los decimales que arrastra la cuenta.
    const ranked = spots.map((spot) => ({ ...spot, score: toMm(spread(spot) - SHARED_WEIGHT * shared(spot)) })).sort((a, b) => a.score - b.score);
    const best = ranked.find(free);
    if (best) return { x: toMm(best.x), y: toMm(best.y), score: best.score };
  }
  return { x: toMm(all.maxX + drawing.walls.inner), y: toMm(all.minY), score: Infinity };
}

/** Sitio para una estancia de ese tamaño, pegada a la elegida (o a la última). */
export function placeForRoom(drawing: PlanDrawing, kind: DrawnRoomKind, width: number, height: number, nextTo?: string): Vec {
  const { x, y } = bestSpot(drawing, kind, width, height, nextTo);
  return { x, y };
}

/** Contorno de una estancia nueva con su medida corriente, en su mejor sitio. Un pasillo se pone a lo largo o a lo ancho, como toque a más estancias. */
export function outlineForNew(drawing: PlanDrawing, kind: DrawnRoomKind, nextTo?: string): Vec[] {
  const [width, height] = ROOM_KINDS[kind].size;
  const upright = bestSpot(drawing, kind, width, height, nextTo);
  const lying = kind === "corridor" ? bestSpot(drawing, kind, height, width, nextTo) : null;
  return lying && lying.score < upright.score ? rectangleOutline(lying.x, lying.y, height, width) : rectangleOutline(upright.x, upright.y, width, height);
}

// ---------------------------------------------------------------------------
// Llevarse puertas y mecanismos
// ---------------------------------------------------------------------------

/** Pared de la estancia nueva en la que cae algo que estaba en una pared de la de antes. */
function edgeFor(before: Edge, spot: Vec, after: DrawnRoom): { edge: Edge; at: number } | null {
  const same = edgeById(after, before.id);
  const along = (edge: Edge): number => dot(sub(spot, edge.a), edge.u);
  const fits = (edge: Edge): boolean => along(edge) >= -EPS && along(edge) <= edge.length + EPS;
  if (same && dot(same.u, before.u) > 0.5 && fits(same)) return { edge: same, at: along(same) };
  // La pared se ha partido o se ha juntado con otra: la más cercana que mire hacia el mismo lado.
  let best: { edge: Edge; at: number; distance: number } | null = null;
  for (const edge of edgesOf(after)) {
    if (dot(edge.u, before.u) < 0.5) continue;
    const near = nearestOn(spot, edge.a, edge.b);
    if (!best || near.distance < best.distance) best = { edge, at: near.along, distance: near.distance };
  }
  if (same && (!best || dot(same.u, before.u) > 0.5)) {
    const at = clamp(along(same), 0, same.length);
    if (!best || distance(onEdge(same, at), spot) <= best.distance + EPS) return { edge: same, at };
  }
  return best;
}

/**
 * Lleva las puertas, ventanas y mecanismos de una estancia a su forma nueva:
 * cada uno se queda en su sitio de la pared, medido en el plano. `shift` es lo
 * que se ha movido la estancia entera.
 */
function carry(drawing: PlanDrawing, before: DrawnRoom, after: DrawnRoom, shift: Vec = { x: 0, y: 0 }): Pick<PlanDrawing, "openings" | "points"> {
  const moved = shift.x !== 0 || shift.y !== 0;
  const openings = drawing.openings.map((opening): DrawnOpening => {
    if (opening.roomId !== before.id) return opening;
    const edge = edgeById(before, opening.edge);
    if (!edge) return opening;
    const found = edgeFor(edge, add(onEdge(edge, opening.at), shift), after);
    if (!found) return opening;
    const width = Math.min(opening.width, Math.max(0.3, found.edge.length));
    const at = toMm(clamp(found.at, width / 2, Math.max(width / 2, found.edge.length - width / 2)));
    return found.edge.id === opening.edge && at === opening.at && width === opening.width ? opening : { ...opening, edge: found.edge.id, at, width };
  });
  const [from, to] = [boxOf(before.vertices), boxOf(after.vertices)];
  const stretch = (value: number, a0: number, a1: number, b0: number, b1: number): number => (a1 - a0 < EPS ? b0 : b0 + ((value - a0) / (a1 - a0)) * (b1 - b0));
  const points = drawing.points.map((point): DrawnPoint => {
    if (point.roomId !== before.id) return point;
    if (point.edge !== undefined && point.at !== undefined) {
      const edge = edgeById(before, point.edge);
      const found = edge && edgeFor(edge, add(onEdge(edge, point.at), shift), after);
      if (!found) return point;
      const at = toMm(clamp(found.at, 0, found.edge.length));
      return found.edge.id === point.edge && at === point.at ? point : { ...point, edge: found.edge.id, at };
    }
    if (point.x === undefined || point.y === undefined) return point;
    if (moved) return { ...point, x: toMm(point.x + shift.x), y: toMm(point.y + shift.y) };
    // Los de techo guardan su sitio en proporción (el del centro sigue en el centro).
    const next = { x: stretch(point.x, from.minX, from.maxX, to.minX, to.maxX), y: stretch(point.y, from.minY, from.maxY, to.minY, to.maxY) };
    const inside = insidePolygon(after.vertices, next) ? next : innerPoint(after.vertices);
    const [x, y] = [toMm(inside.x), toMm(inside.y)];
    return x === point.x && y === point.y ? point : { ...point, x, y };
  });
  return { openings, points };
}

/** Cambia el contorno de una estancia llevándose lo que tenía puesto. */
export function reshape(drawing: PlanDrawing, roomId: string, vertices: ReadonlyArray<DrawnVertex>, shift?: Vec): PlanDrawing {
  const before = roomById(drawing, roomId);
  if (!before) return drawing;
  const rounded = vertices.map((vertex) => ({ id: vertex.id, x: toMm(vertex.x), y: toMm(vertex.y) }));
  if (rounded.length === before.vertices.length && rounded.every((vertex, index) => vertex.id === before.vertices[index].id && vertex.x === before.vertices[index].x && vertex.y === before.vertices[index].y)) return drawing;
  const after: DrawnRoom = { ...before, vertices: rounded };
  return { ...drawing, ...carry(drawing, before, after, shift), rooms: drawing.rooms.map((room) => (room.id === roomId ? after : room)) };
}

/** `true` si un contorno vale como estancia: sin cruces, con lados y anchura suficientes y bien orientado. */
export function isValidOutline(vertices: ReadonlyArray<Vec>): boolean {
  if (vertices.length < 3 || signedArea(vertices) < MIN_ROOM_M * MIN_ROOM_M) return false;
  for (let i = 0; i < vertices.length; i++) if (distance(vertices[i], vertices[(i + 1) % vertices.length]) < MIN_SIDE_M - EPS) return false;
  if (!isSimple(vertices)) return false;
  return inscribedSquare(vertices) >= MIN_ROOM_M - 0.01;
}

/** Quita los vértices que sobran: los repetidos y los que quedan en mitad de una pared recta. */
function tidy(vertices: DrawnVertex[]): DrawnVertex[] {
  let list = vertices;
  for (let changed = true; changed && list.length > 3; ) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      const before = list[(i + list.length - 1) % list.length];
      const here = list[i];
      const after = list[(i + 1) % list.length];
      if (distance(here, after) < MIN_SIDE_M / 2) {
        // Dos esquinas juntas: se queda el nombre de la pared larga, que es la que lleva las puertas.
        list = list.filter((vertex) => vertex !== here);
        changed = true;
        break;
      }
      if (Math.abs(cross(unit(sub(here, before)), unit(sub(after, here)))) < 1e-4 && dot(sub(here, before), sub(after, here)) > 0) {
        list = list.filter((vertex) => vertex !== here);
        changed = true;
        break;
      }
    }
  }
  return list;
}

// ---------------------------------------------------------------------------
// Mover una pared
// ---------------------------------------------------------------------------

/**
 * Mueve una pared en paralelo: `by` metros hacia fuera de la estancia (negativo,
 * hacia dentro). Las paredes de los lados se alargan o se acortan; si una de
 * ellas sigue en la misma línea, se dobla la esquina con una pared nueva (así
 * se saca un entrante de una pared partida). Devuelve `null` si no cabe.
 */
export function moveEdge(drawing: PlanDrawing, roomId: string, edgeId: string, by: number): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  if (!room) return null;
  const vertices = pushEdge(room, edgeId, by, drawing.seq);
  if (!vertices) return null;
  const cleaned = tidy(vertices.list);
  if (!isValidOutline(cleaned)) return null;
  return { ...reshape(drawing, roomId, cleaned), seq: vertices.seq };
}

function pushEdge(room: DrawnRoom, edgeId: string, by: number, seq: number): { list: DrawnVertex[]; seq: number } | null {
  const edges = edgesOf(room);
  const edge = edges.find((item) => item.id === edgeId);
  if (!edge) return null;
  const count = edges.length;
  const before = edges[(edge.index + count - 1) % count];
  const after = edges[(edge.index + 1) % count];
  const a = onEdge(edge, 0, -by);
  const list = room.vertices.map((vertex) => ({ ...vertex }));
  const start = list[edge.index];
  const end = list[(edge.index + 1) % count];
  let next = seq;
  const inserted: Array<{ at: DrawnVertex; where: "before" | "after"; vertex: DrawnVertex }> = [];
  // Principio de la pared.
  const slideStart = areParallel(before, edge) ? null : crossingOf(before.a, before.u, a, edge.u);
  if (slideStart) [start.x, start.y] = [slideStart.x, slideStart.y];
  else {
    // La de antes sigue recta: su final se queda y esta pared arranca de una esquina nueva.
    inserted.push({ at: start, where: "before", vertex: { id: `v${next++}`, x: start.x, y: start.y } });
    [start.x, start.y] = [a.x, a.y];
  }
  // Final de la pared.
  const slideEnd = areParallel(after, edge) ? null : crossingOf(after.a, after.u, a, edge.u);
  if (slideEnd) [end.x, end.y] = [slideEnd.x, slideEnd.y];
  else {
    const moved = onEdge(edge, edge.length, -by);
    inserted.push({ at: end, where: "before", vertex: { id: `v${next++}`, x: moved.x, y: moved.y } });
  }
  const result: DrawnVertex[] = [];
  for (const vertex of list) {
    for (const item of inserted) if (item.at === vertex && item.where === "before") result.push(item.vertex);
    result.push(vertex);
  }
  // La pared movida tiene que seguir yendo en su dirección (si no, se ha dado la vuelta).
  const movedStart = result.findIndex((vertex) => vertex.id === edgeId);
  const movedEnd = result[(movedStart + 1) % result.length];
  if (dot(sub(movedEnd, result[movedStart]), edge.u) < MIN_SIDE_M - EPS) return null;
  return { list: result, seq: next };
}

/** Hasta dónde se puede mover una pared: el máximo de `by` que sigue dando una estancia válida, en su sentido. */
export function pushLimit(drawing: PlanDrawing, roomId: string, edgeId: string, by: number): PlanDrawing | null {
  const direct = moveEdge(drawing, roomId, edgeId, by);
  if (direct) return direct;
  let [low, high] = [0, by];
  let best: PlanDrawing | null = null;
  for (let pass = 0; pass < 14; pass++) {
    const half = (low + high) / 2;
    const trial = moveEdge(drawing, roomId, edgeId, half);
    if (trial) [low, best] = [half, trial];
    else high = half;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Medidas exactas
// ---------------------------------------------------------------------------

/** Paredes de otras estancias pegadas a esta pared (con un muro en medio). */
export function hasNeighbour(drawing: PlanDrawing, edge: Edge): boolean {
  return drawing.rooms.some(
    (room) =>
      room.id !== edge.room.id &&
      edgesOf(room).some((other) => {
        if (dot(other.u, edge.u) > -0.99) return false;
        const gap = -dot(sub(other.a, edge.a), edge.n);
        if (gap < -EPS || gap > MAX_SHARED_WALL_M) return false;
        const ends = [dot(sub(other.a, edge.a), edge.u), dot(sub(other.b, edge.a), edge.u)].sort((a, b) => a - b);
        return Math.min(ends[1], edge.length) - Math.max(ends[0], 0) > 0.05;
      }),
  );
}

/**
 * Pone una pared a una longitud exacta moviendo la pared de uno de sus lados.
 * Se mueve la que está suelta; si las dos lo están (o ninguna), la del final.
 * Con `keep` se elige cuál se queda en su sitio.
 */
export function setEdgeLength(drawing: PlanDrawing, roomId: string, edgeId: string, wanted: number, keep?: "start" | "end"): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  const edge = room && edgeById(room, edgeId);
  if (!room || !edge || !(wanted >= MIN_SIDE_M)) return null;
  const edges = edgesOf(room);
  const before = edges[(edge.index + edges.length - 1) % edges.length];
  const after = edges[(edge.index + 1) % edges.length];
  const change = wanted - edge.length;
  if (Math.abs(change) < EPS) return drawing;
  /** Cuánto hay que empujar una pared vecina para que esta cambie `change`. */
  const viaEnd = (): PlanDrawing | null => {
    const lean = -dot(edge.u, after.n);
    return Math.abs(lean) < 0.05 ? null : moveEdge(drawing, roomId, after.id, change * lean);
  };
  const viaStart = (): PlanDrawing | null => {
    const lean = dot(edge.u, before.n);
    return Math.abs(lean) < 0.05 ? null : moveEdge(drawing, roomId, before.id, change * lean);
  };
  const moveEnd = keep ? keep === "start" : !hasNeighbour(drawing, after) || hasNeighbour(drawing, before);
  return moveEnd ? (viaEnd() ?? viaStart()) : (viaStart() ?? viaEnd());
}

// ---------------------------------------------------------------------------
// Mover, girar, duplicar y borrar
// ---------------------------------------------------------------------------

export function moveRoom(drawing: PlanDrawing, roomId: string, shift: Vec): PlanDrawing {
  const room = roomById(drawing, roomId);
  const by = { x: toMm(shift.x), y: toMm(shift.y) };
  if (!room || (by.x === 0 && by.y === 0)) return drawing;
  return reshape(
    drawing,
    roomId,
    room.vertices.map((vertex) => ({ ...vertex, x: vertex.x + by.x, y: vertex.y + by.y })),
    by,
  );
}

/** Mueve el plano entero. */
export function moveAll(drawing: PlanDrawing, shift: Vec): PlanDrawing {
  return {
    ...drawing,
    rooms: drawing.rooms.map((room) => ({ ...room, vertices: room.vertices.map((vertex) => ({ ...vertex, x: toMm(vertex.x + shift.x), y: toMm(vertex.y + shift.y) })) })),
    points: drawing.points.map((point) => (point.x === undefined || point.y === undefined ? point : { ...point, x: toMm(point.x + shift.x), y: toMm(point.y + shift.y) })),
    ...(drawing.underlay ? { underlay: { ...drawing.underlay, x: drawing.underlay.x + shift.x, y: drawing.underlay.y + shift.y } } : {}),
  };
}

/** Gira la estancia un cuarto de vuelta sobre su esquina de arriba a la izquierda, con todo lo que tiene. */
export function rotateRoom(drawing: PlanDrawing, roomId: string): PlanDrawing {
  const room = roomById(drawing, roomId);
  if (!room) return drawing;
  const box = boxOf(room.vertices);
  const height = box.maxY - box.minY;
  // (x, y) → (alto − y, x), con la esquina en su sitio: un cuarto de vuelta en el sentido de las agujas del reloj.
  const turn = (point: Vec): Vec => ({ x: toMm(box.minX + height - (point.y - box.minY)), y: toMm(box.minY + (point.x - box.minX)) });
  const vertices = room.vertices.map((vertex) => ({ ...vertex, ...turn(vertex) }));
  return {
    ...drawing,
    rooms: drawing.rooms.map((item) => (item.id === roomId ? { ...item, vertices } : item)),
    // Lo de las paredes gira con ellas (cada una conserva su nombre y su largo).
    points: drawing.points.map((point) => (point.roomId === roomId && point.x !== undefined && point.y !== undefined ? { ...point, ...turn({ x: point.x, y: point.y }) } : point)),
  };
}

/** Le da la vuelta a la estancia como en un espejo, de izquierda a derecha, con todo lo que tiene. */
export function mirrorRoom(drawing: PlanDrawing, roomId: string): PlanDrawing {
  const room = roomById(drawing, roomId);
  if (!room) return drawing;
  const box = boxOf(room.vertices);
  const flip = (x: number): number => toMm(box.minX + box.maxX - x);
  const edges = new Map(edgesOf(room).map((edge) => [edge.id, edge]));
  // Al darle la vuelta, los vértices se recorren al revés: la pared que iba de A a B va ahora de B a A y toma el nombre de A.
  const reversed = [...room.vertices].reverse();
  const vertices = reversed.map((vertex, index) => ({ id: reversed[(index + 1) % reversed.length].id, x: flip(vertex.x), y: vertex.y }));
  const other = (side: "start" | "end" | undefined) => (side === undefined ? undefined : side === "start" ? "end" : "start");
  return {
    ...drawing,
    rooms: drawing.rooms.map((item) => (item.id === roomId ? { ...item, vertices } : item)),
    openings: drawing.openings.map((opening) => {
      const edge = opening.roomId === roomId ? edges.get(opening.edge) : undefined;
      return edge ? { ...opening, at: toMm(edge.length - opening.at), ...(opening.hinge ? { hinge: other(opening.hinge) } : {}) } : opening;
    }),
    points: drawing.points.map((point) => {
      if (point.roomId !== roomId) return point;
      const edge = point.edge === undefined ? undefined : edges.get(point.edge);
      if (edge && point.at !== undefined) return { ...point, at: toMm(edge.length - point.at) };
      return point.x === undefined ? point : { ...point, x: flip(point.x) };
    }),
  };
}

export function removeRoom(drawing: PlanDrawing, roomId: string): PlanDrawing {
  return {
    ...drawing,
    rooms: drawing.rooms.filter((room) => room.id !== roomId),
    openings: drawing.openings.filter((opening) => opening.roomId !== roomId),
    points: drawing.points.filter((point) => point.roomId !== roomId),
  };
}

/** Copia una estancia con sus mecanismos (sin puertas: casi nunca van en el mismo sitio) y la deja al lado. */
export function duplicateRoom(drawing: PlanDrawing, roomId: string): { drawing: PlanDrawing; room: DrawnRoom } | null {
  const room = roomById(drawing, roomId);
  if (!room) return null;
  const box = boxOf(room.vertices);
  const spot = placeForRoom(drawing, room.kind, box.maxX - box.minX, box.maxY - box.minY, roomId);
  const shift = { x: spot.x - box.minX, y: spot.y - box.minY };
  const added = addRoom(
    drawing,
    room.kind,
    room.vertices.map((vertex) => add(vertex, shift)),
  );
  const rename = new Map(room.vertices.map((vertex, index) => [vertex.id, added.room.vertices[index].id]));
  let seq = added.drawing.seq;
  const copies = drawing.points
    .filter((point) => point.roomId === roomId)
    .map((point): DrawnPoint => ({
      ...point,
      id: `p${seq++}`,
      roomId: added.room.id,
      ...(point.edge !== undefined ? { edge: rename.get(point.edge) } : {}),
      ...(point.x !== undefined && point.y !== undefined ? { x: toMm(point.x + shift.x), y: toMm(point.y + shift.y) } : {}),
    }));
  return { drawing: { ...added.drawing, points: [...added.drawing.points, ...copies], seq }, room: added.room };
}

/** Cambia el tipo; si el nombre era el que puso la herramienta, cambia con él. */
export function setRoomKind(drawing: PlanDrawing, roomId: string, kind: DrawnRoomKind): PlanDrawing {
  const room = roomById(drawing, roomId);
  if (!room || room.kind === kind) return drawing;
  const standard = new RegExp(`^${ROOM_KINDS[room.kind].name}( \\d+)?$`, "i").test(room.name.trim());
  const rest = { ...drawing, rooms: drawing.rooms.filter((item) => item.id !== roomId) };
  const name = standard || room.name.trim() === "" ? freeRoomName(rest, kind) : room.name;
  return { ...drawing, rooms: drawing.rooms.map((item) => (item.id === roomId ? { ...item, kind, name } : item)) };
}

export function renameRoom(drawing: PlanDrawing, roomId: string, name: string): PlanDrawing {
  return { ...drawing, rooms: drawing.rooms.map((room) => (room.id === roomId ? { ...room, name } : room)) };
}

// ---------------------------------------------------------------------------
// Formas que no son un rectángulo
// ---------------------------------------------------------------------------

/** Parte una pared en dos por un punto. Devuelve también el nombre de la segunda mitad. */
export function splitEdge(drawing: PlanDrawing, roomId: string, edgeId: string, at: number): { drawing: PlanDrawing; second: string } | null {
  const room = roomById(drawing, roomId);
  const edge = room && edgeById(room, edgeId);
  if (!room || !edge || at < MIN_SIDE_M || at > edge.length - MIN_SIDE_M) return null;
  const spot = onEdge(edge, at);
  const second = `v${drawing.seq}`;
  const vertices = [...room.vertices];
  vertices.splice(edge.index + 1, 0, { id: second, x: toMm(spot.x), y: toMm(spot.y) });
  return { drawing: { ...reshape(drawing, roomId, vertices), seq: drawing.seq + 1 }, second };
}

/** Quita una esquina en ángulo recto: deja la estancia en L. `along` y `back` son los lados del trozo que se quita. */
export function notchCorner(drawing: PlanDrawing, roomId: string, vertexId: string, along: number, back: number): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  if (!room) return null;
  const edges = edgesOf(room);
  const next = edges.find((edge) => edge.id === vertexId);
  if (!next) return null;
  const before = edges[(next.index + edges.length - 1) % edges.length];
  if (along > next.length - MIN_SIDE_M || back > before.length - MIN_SIDE_M || along < MIN_SIDE_M || back < MIN_SIDE_M) return null;
  // Antes: ... → esquina → ... Ahora: ... → fin de la de antes → rincón → principio de la siguiente → ...
  const first = place(next.a, before.u, -back);
  const third = place(next.a, next.u, along);
  const inner = add(first, scale(next.u, along));
  const vertices: DrawnVertex[] = [];
  for (const vertex of room.vertices) {
    if (vertex.id !== vertexId) {
      vertices.push(vertex);
      continue;
    }
    // La pared que sigue conserva su nombre, para no perder sus puertas.
    vertices.push({ id: `v${drawing.seq}`, ...first }, { id: `v${drawing.seq + 1}`, ...inner }, { id: vertexId, ...third });
  }
  if (!isValidOutline(vertices)) return null;
  return { ...reshape(drawing, roomId, vertices), seq: drawing.seq + 2 };
}

/**
 * Saca un resalte en una pared: hacia dentro (`depth` > 0) es un pilar; hacia
 * fuera (`depth` < 0), un hueco para un armario. Centrado en `at`.
 */
export function bumpEdge(drawing: PlanDrawing, roomId: string, edgeId: string, at: number, width: number, depth: number): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  const edge = room && edgeById(room, edgeId);
  if (!room || !edge || Math.abs(depth) < MIN_SIDE_M || width < MIN_SIDE_M) return null;
  let from = clamp(at - width / 2, 0, edge.length - width);
  let to = from + width;
  if (width > edge.length - MIN_SIDE_M) return null;
  // Pegado a la esquina: el pilar de rincón se queda con ella, sin dejar una rendija.
  const tight = 0.1;
  const atStart = from < tight;
  const atEnd = to > edge.length - tight;
  if (atStart && atEnd) return null;
  if (atStart) from = 0;
  if (atEnd) to = edge.length;
  const s = drawing.seq;
  const vertices: DrawnVertex[] = [];
  for (const vertex of room.vertices) {
    if (vertex.id !== edgeId) {
      vertices.push(vertex);
      continue;
    }
    if (atStart) vertices.push({ id: `v${s}`, ...onEdge(edge, 0, depth) }, { id: `v${s + 1}`, ...onEdge(edge, to, depth) }, { id: edgeId, ...onEdge(edge, to) });
    else {
      vertices.push(vertex, { id: `v${s}`, ...onEdge(edge, from) }, { id: `v${s + 1}`, ...onEdge(edge, from, depth) });
      if (atEnd) continue;
      vertices.push({ id: `v${s + 2}`, ...onEdge(edge, to, depth) }, { id: `v${s + 3}`, ...onEdge(edge, to) });
    }
  }
  const shaped = atEnd && !atStart ? endBump(vertices, edge, depth) : vertices;
  // Pegado al principio, la esquina de antes se corre hacia dentro con el pilar: la pared anterior se acorta sola.
  if (!isValidOutline(shaped)) return null;
  return { ...reshape(drawing, roomId, shaped), seq: s + 4 };
}

/** Pilar pegado al final de la pared: la esquina del final se corre hacia dentro con él. */
function endBump(vertices: DrawnVertex[], edge: Edge, depth: number): DrawnVertex[] {
  const endId = edgesOf(edge.room)[(edge.index + 1) % edgesOf(edge.room).length].id;
  return vertices.map((vertex) => (vertex.id === endId ? { ...vertex, ...onEdge(edge, edge.length, depth) } : vertex));
}

/** Lleva una esquina a otro sitio: para las paredes que no van a escuadra. */
export function moveVertex(drawing: PlanDrawing, roomId: string, vertexId: string, to: Vec): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  if (!room) return null;
  const vertices = room.vertices.map((vertex) => (vertex.id === vertexId ? { ...vertex, x: toMm(to.x), y: toMm(to.y) } : vertex));
  return isValidOutline(vertices) ? reshape(drawing, roomId, vertices) : null;
}

/** Quita una esquina: las dos paredes que llegaban a ella pasan a ser una recta. */
export function removeVertex(drawing: PlanDrawing, roomId: string, vertexId: string): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  if (!room || room.vertices.length <= 3) return null;
  const vertices = room.vertices.filter((vertex) => vertex.id !== vertexId);
  return isValidOutline(vertices) ? reshape(drawing, roomId, vertices) : null;
}

/** Vuelve a poner la estancia como un rectángulo: el que la contiene. */
export function squareRoom(drawing: PlanDrawing, roomId: string): PlanDrawing | null {
  const room = roomById(drawing, roomId);
  if (!room) return null;
  const box = boxOf(room.vertices);
  const corners = rectangleOutline(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  // Cada esquina hereda el nombre del vértice más cercano, para que las puertas sigan en su pared.
  const left = [...room.vertices];
  let seq = drawing.seq;
  const vertices = corners.map((corner) => {
    if (left.length === 0) return { id: `v${seq++}`, ...corner };
    const nearest = left.reduce((best, vertex) => (distance(vertex, corner) < distance(best, corner) ? vertex : best));
    left.splice(left.indexOf(nearest), 1);
    return { id: nearest.id, ...corner };
  });
  return isValidOutline(vertices) ? { ...reshape(drawing, roomId, vertices), seq } : null;
}

export const isRectangle = (room: DrawnRoom): boolean => room.vertices.length === 4 && edgesOf(room).every((edge, index, all) => Math.abs(dot(edge.u, all[(index + 1) % 4].u)) < 1e-3);

/** Superficie útil de la estancia, en m². */
export const roomArea = (room: DrawnRoom): number => areaOf(room.vertices);

/** Largo y ancho de la caja que contiene la estancia, en metros. */
export function roomSize(room: DrawnRoom): { width: number; height: number } {
  const box = boxOf(room.vertices);
  return { width: box.maxX - box.minX, height: box.maxY - box.minY };
}
