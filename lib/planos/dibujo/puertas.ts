// Puertas y ventanas de partida: une con una puerta las estancias que se han
// quedado sin paso y les pone una ventana a las que dan a la calle. Las que ya
// hay no se tocan. Dónde van es de criterio: están para moverlas.

import { distance, spanLength, type Vec } from "./geometria";
import { CORNER_M, freeSpans, isOpenAir, JAMB_M, leavesOf, openingsOn, placeOf, addOpening, type FreeSpan, type Leaf } from "./huecos";
import { OPENING_KINDS, roomById, type DrawnOpeningKind, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "./modelo";
import { edgesOf, type Edge } from "./paredes";

/** Por qué estancia se entra mejor a otra: primero el pasillo, y nunca por un baño si hay otra cosa. */
const WAY_IN: Record<DrawnRoomKind, number> = {
  corridor: 10,
  hall: 9,
  living: 6,
  kitchen: 3,
  study: 2.5,
  bedroom: 2,
  dressing: 1.5,
  other: 1.5,
  laundry: 1,
  storage: 1,
  garage: 1,
  patio: 0.5,
  terrace: 0.5,
  toilet: -4,
  bathroom: -4,
};
/** A una terraza o un patio se sale por el salón mejor que por el pasillo. */
const WAY_OUT: Partial<Record<DrawnRoomKind, number>> = { living: 9, kitchen: 6, bedroom: 5, corridor: 4, hall: 3 };
/** Dónde puede estar la entrada de la vivienda. */
const ENTRY: Partial<Record<DrawnRoomKind, number>> = { hall: 10, corridor: 8, living: 6, kitchen: 3, patio: 2, other: 1.5, garage: 1 };

const DOOR_WIDTH: Partial<Record<DrawnRoomKind, number>> = { bathroom: 0.7, toilet: 0.7, storage: 0.7, laundry: 0.7, dressing: 0.7 };
/** Ventana de cada estancia, en metros; las demás no llevan. */
const WINDOW_WIDTH: Partial<Record<DrawnRoomKind, number>> = { living: 1.8, bedroom: 1.2, study: 1.2, kitchen: 1, bathroom: 0.6, toilet: 0.6 };

/** Grupos de estancias que se comunican a pie. */
function linksOf(drawing: PlanDrawing): Map<string, string> {
  const group = new Map(drawing.rooms.map((room) => [room.id, room.id]));
  for (const opening of drawing.openings) {
    if (!OPENING_KINDS[opening.kind].passable) continue;
    const placed = placeOf(drawing, opening);
    if (placed?.other) join(group, placed.room.id, placed.other.id);
  }
  return group;
}

function join(group: Map<string, string>, a: string, b: string) {
  const [from, to] = [group.get(b), group.get(a)!];
  for (const [id, value] of group) if (value === from) group.set(id, to);
}

const entranceRoomOf = (drawing: PlanDrawing): DrawnRoom | null => {
  for (const wanted of ["entrance", "door", "double"] as const) {
    for (const opening of drawing.openings) {
      const placed = opening.kind === wanted ? placeOf(drawing, opening) : null;
      if (placed && placed.other === null) return placed.room;
    }
  }
  return null;
};

/** Barridos de las puertas que ya hay, para que dos hojas no se den. */
const leavesIn = (drawing: PlanDrawing): Leaf[] =>
  drawing.openings.flatMap((opening) => {
    const placed = placeOf(drawing, opening);
    return placed ? leavesOf(placed) : [];
  });

const centreOf = (leaf: Leaf): Vec => ({ x: (leaf.tip.x + leaf.latch.x) / 2, y: (leaf.tip.y + leaf.latch.y) / 2 });

/**
 * Pone un hueco en un trozo libre, pegado a la esquina que mejor quede: la hoja
 * abierta contra la pared y sin dar con la de otra puerta.
 */
function putAtCorner(drawing: PlanDrawing, kind: DrawnOpeningKind, edge: Edge, span: FreeSpan, width: number): PlanDrawing | null {
  const size = Math.min(width, spanLength(span));
  if (size < OPENING_KINDS[kind].min - 0.001) return null;
  const leaves = leavesIn(drawing);
  const tries = [span.from + size / 2 + (CORNER_M - JAMB_M), span.to - size / 2 - (CORNER_M - JAMB_M)].flatMap((at) => {
    const added = addOpening(drawing, kind, edge, Math.min(Math.max(at, span.from + size / 2), span.to - size / 2), { width: size });
    if (!added) return [];
    const placed = placeOf(added.drawing, added.opening);
    const own = placed ? leavesOf(placed) : [];
    const hits = own.some((leaf) => leaves.some((other) => distance(centreOf(leaf), centreOf(other)) < (leaf.radius + other.radius) * 0.7));
    const corner = Math.min(added.opening.at, edge.length - added.opening.at);
    return [{ drawing: added.drawing, cost: (hits ? 5 : 0) + corner }];
  });
  tries.sort((a, b) => a.cost - b.cost);
  return tries[0]?.drawing ?? null;
}

/** El trozo libre más ancho de las paredes de una estancia que cumple una condición. */
function widest(drawing: PlanDrawing, room: DrawnRoom, kind: DrawnOpeningKind, accept: (span: FreeSpan) => boolean): { edge: Edge; span: FreeSpan } | null {
  let best: { edge: Edge; span: FreeSpan } | null = null;
  for (const edge of edgesOf(room)) {
    for (const span of freeSpans(drawing, edge, kind)) if (accept(span) && (!best || spanLength(span) > spanLength(best.span) + 0.001)) best = { edge, span };
  }
  return best;
}

/** Puerta de entrada, si no hay ninguna. */
function placeEntrance(drawing: PlanDrawing): PlanDrawing {
  if (entranceRoomOf(drawing)) return drawing;
  const { min, width } = OPENING_KINDS.entrance;
  const options = drawing.rooms
    .filter((room) => ENTRY[room.kind] !== undefined)
    .sort((a, b) => ENTRY[b.kind]! - ENTRY[a.kind]!)
    .flatMap((room) => {
      const found = widest(drawing, room, "entrance", (span) => span.backing.other === null && spanLength(span) >= min);
      return found ? [found] : [];
    });
  return options.length > 0 ? (putAtCorner(drawing, "entrance", options[0].edge, options[0].span, width) ?? drawing) : drawing;
}

/** Qué se pone entre dos estancias y con qué ancho. */
function wayBetween(room: DrawnRoom, other: DrawnRoom, span: FreeSpan): { kind: DrawnOpeningKind; width: number } {
  if (isOpenAir(room) !== isOpenAir(other)) return { kind: "balcony", width: Math.min(1.6, Math.max(0.8, spanLength(span) - 0.4)) };
  if (isOpenAir(room)) return { kind: "passage", width: 0.9 };
  const pair = [room.kind, other.kind];
  // El recibidor y el pasillo suelen ser el mismo paso.
  if (pair.includes("hall") && pair.includes("corridor")) return spanLength(span) <= 1.8 ? { kind: "open", width: spanLength(span) } : { kind: "passage", width: 0.9 };
  return { kind: "door", width: Math.min(DOOR_WIDTH[room.kind] ?? 0.8, DOOR_WIDTH[other.kind] ?? 0.8) };
}

/** Une con puertas las estancias a las que no se puede llegar desde la entrada. */
export function placeDoors(drawing: PlanDrawing): PlanDrawing {
  let next = placeEntrance(drawing);
  if (next.rooms.length === 0) return next;
  const start = entranceRoomOf(next) ?? [...next.rooms].sort((a, b) => WAY_IN[b.kind] - WAY_IN[a.kind])[0];
  const group = linksOf(next);
  for (;;) {
    const reached = (id: string): boolean => group.get(id) === group.get(start.id);
    let best: { room: DrawnRoom; other: DrawnRoom; edge: Edge; span: FreeSpan; value: number } | null = null;
    for (const room of next.rooms) {
      if (reached(room.id)) continue;
      for (const edge of edgesOf(room)) {
        for (const span of freeSpans(next, edge, "passage")) {
          const other = span.backing.other?.room;
          if (!other || !reached(other.id) || spanLength(span) < 0.6) continue;
          const table = isOpenAir(room) ? (WAY_OUT[other.kind] ?? 1) : WAY_IN[other.kind];
          // El lavadero, por la cocina; el vestidor, por el dormitorio.
          const pair = (room.kind === "laundry" && other.kind === "kitchen") || (room.kind === "dressing" && other.kind === "bedroom") ? 9 : 0;
          const value = table + pair + Math.min(spanLength(span), 1.2) + (WAY_IN[room.kind] > 5 ? 20 : 0);
          if (!best || value > best.value) best = { room, other, edge, span, value };
        }
      }
    }
    if (!best) return next;
    const { room, other, edge, span } = best;
    const { kind, width } = wayBetween(room, other, span);
    const placed = kind === "door" ? putAtCorner(next, kind, edge, span, width) : (addOpening(next, kind, edge, (span.from + span.to) / 2, { width })?.drawing ?? putAtCorner(next, "door", edge, span, 0.8));
    // Si al final no cabe, se da por unida para no insistir: el repaso avisará de que no tiene puerta.
    if (placed) next = placed;
    join(group, other.id, room.id);
  }
}

/** Una ventana en cada estancia que da a la calle y no tiene ninguna. */
export function placeWindows(drawing: PlanDrawing): PlanDrawing {
  let next = drawing;
  for (const { id } of drawing.rooms) {
    const room = roomById(next, id)!;
    const wanted = WINDOW_WIDTH[room.kind];
    if (wanted === undefined) continue;
    const lit = edgesOf(room).some((edge) => openingsOn(next, edge).some(({ opening }) => opening.kind === "window" || opening.kind === "balcony"));
    if (lit) continue;
    const found = widest(next, room, "window", (span) => spanLength(span) >= OPENING_KINDS.window.min);
    if (!found) continue;
    const { edge, span } = found;
    // En el centro de la pared si está libre; si no, en el del trozo que queda.
    const centre = edge.length / 2 > span.from + 0.4 && edge.length / 2 < span.to - 0.4 ? edge.length / 2 : (span.from + span.to) / 2;
    next = addOpening(next, "window", edge, centre, { width: Math.min(wanted, Math.max(OPENING_KINDS.window.min, spanLength(span) - 0.2)) })?.drawing ?? next;
  }
  return next;
}

/** Estancias a las que no se llega desde la entrada (o desde la primera, si no la hay). */
export function unreachable(drawing: PlanDrawing): DrawnRoom[] {
  if (drawing.rooms.length <= 1) return [];
  const group = linksOf(drawing);
  const start = entranceRoomOf(drawing);
  if (start) return drawing.rooms.filter((room) => group.get(room.id) !== group.get(start.id));
  // Sin entrada, las que no llegan al grupo más grande.
  const sizes = new Map<string, number>();
  for (const value of group.values()) sizes.set(value, (sizes.get(value) ?? 0) + 1);
  const main = [...sizes].sort((a, b) => b[1] - a[1])[0][0];
  return drawing.rooms.filter((room) => group.get(room.id) !== main);
}

export const hasEntrance = (drawing: PlanDrawing): boolean => entranceRoomOf(drawing) !== null;

