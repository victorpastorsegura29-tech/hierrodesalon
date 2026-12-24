// Puertas, ventanas y pasos de un plano dibujado: dónde caben en cada pared,
// qué comunican y cómo se dibujan (el corte del muro, la hoja y su barrido).

import { clamp, distance, dot, EPS, place, spanLength, sub, subtractSpans, toMm, type Line, type Span, type Vec } from "./geometria";
import { OPENING_KINDS, ROOM_KINDS, roomById, type DrawnOpening, type DrawnOpeningKind, type DrawnRoom, type PlanDrawing } from "./modelo";
import { backingAt, backingsOf, edgeById, edgesOf, onEdge, projectSpan, type Backing, type Edge } from "./paredes";

/** Lo menos que queda de muro entre un hueco y la esquina, en metros (criterio: el cerco y la jamba). */
export const JAMB_M = 0.05;
/** Donde se ofrece la puerta junto a una esquina: la mocheta corriente. */
export const CORNER_M = 0.1;
/** Lo menos que queda entre dos huecos de la misma pared. */
const BETWEEN_M = 0.1;

export const isOpenAir = (room: DrawnRoom): boolean => ROOM_KINDS[room.kind].open === true;

export const spanOf = (opening: Pick<DrawnOpening, "at" | "width">): Span => ({ from: opening.at - opening.width / 2, to: opening.at + opening.width / 2 });

/** Un hueco puesto en su sitio: las dos caras del muro que corta y lo que hay a cada lado. */
export interface PlacedOpening {
  opening: DrawnOpening;
  room: DrawnRoom;
  edge: Edge;
  span: Span;
  thickness: number;
  /** La estancia del otro lado, o `null` si da fuera. */
  other: DrawnRoom | null;
  /** Cara de la estancia en la que va y cara de enfrente, en el sentido de la pared. */
  inner: Line;
  outer: Line;
}

const placedCache = new WeakMap<DrawnOpening, { rooms: ReadonlyArray<DrawnRoom>; outer: number; placed: PlacedOpening | null }>();

/** Coloca un hueco en el muro; `null` si donde está no hay un muro igual de punta a punta (pisa una esquina, por ejemplo). */
export function placeOf(drawing: PlanDrawing, opening: DrawnOpening): PlacedOpening | null {
  const known = placedCache.get(opening);
  if (known && known.rooms === drawing.rooms && known.outer === drawing.walls.outer) return known.placed;
  const room = roomById(drawing, opening.roomId);
  const edge = room && edgeById(room, opening.edge);
  let placed: PlacedOpening | null = null;
  if (room && edge) {
    const span = spanOf(opening);
    const backing = backingAt(drawing, edge, span);
    if (backing) {
      const { thickness } = backing;
      placed = {
        opening,
        room,
        edge,
        span,
        thickness,
        other: backing.other?.room ?? null,
        inner: { a: onEdge(edge, span.from), b: onEdge(edge, span.to) },
        outer: { a: onEdge(edge, span.from, -thickness), b: onEdge(edge, span.to, -thickness) },
      };
    }
  }
  placedCache.set(opening, { rooms: drawing.rooms, outer: drawing.walls.outer, placed });
  return placed;
}

export const placedOpenings = (drawing: PlanDrawing): PlacedOpening[] => drawing.openings.map((opening) => placeOf(drawing, opening)).filter((placed) => placed !== null);

/** Un hueco visto desde una de sus dos paredes. */
export interface EdgeOpening {
  opening: DrawnOpening;
  /** Trozo de esta pared que ocupa. */
  span: Span;
  /** `null` si se ha quedado sin muro. */
  placed: PlacedOpening | null;
  /** Estancia del otro lado, o `null` si da fuera. */
  other: DrawnRoom | null;
}

/** Huecos de una pared, también los que se pusieron desde la estancia de al lado. */
export function openingsOn(drawing: PlanDrawing, edge: Edge): EdgeOpening[] {
  const found: EdgeOpening[] = [];
  for (const opening of drawing.openings) {
    if (opening.roomId === edge.room.id) {
      if (opening.edge !== edge.id) continue;
      const placed = placeOf(drawing, opening);
      found.push({ opening, span: spanOf(opening), placed, other: placed?.other ?? null });
      continue;
    }
    const placed = placeOf(drawing, opening);
    if (placed?.other?.id !== edge.room.id) continue;
    const back = backingAt(drawing, placed.edge, placed.span)?.other;
    if (back?.id === edge.id) found.push({ opening, span: projectSpan(placed.edge, placed.span, back), placed, other: placed.room });
  }
  return found;
}

/** Trozos de una pared que ya ocupa algún hueco. */
const takenSpans = (drawing: PlanDrawing, edge: Edge, except?: string): Span[] =>
  openingsOn(drawing, edge)
    .filter(({ opening }) => opening.id !== except)
    .map(({ span }) => span);

/** Un trozo de pared en el que cabe un hueco, con lo que tiene detrás. */
export interface FreeSpan extends Span {
  backing: Backing;
}

/** `true` si ese tipo de hueco tiene sentido con lo que hay detrás del muro. */
function suits(kind: DrawnOpeningKind, edge: Edge, backing: Backing): boolean {
  const outside = backing.other === null || isOpenAir(backing.other.room) !== isOpenAir(edge.room);
  if (OPENING_KINDS[kind].outside) return outside;
  if (kind === "open") return backing.other !== null;
  return true;
}

/** Sitios libres de una pared para un tipo de hueco, de principio a fin. */
export function freeSpans(drawing: PlanDrawing, edge: Edge, kind: DrawnOpeningKind, except?: string): FreeSpan[] {
  const taken = takenSpans(drawing, edge, except).map((span) => ({ from: span.from - BETWEEN_M, to: span.to + BETWEEN_M }));
  const margin = kind === "open" ? 0 : JAMB_M;
  return backingsOf(drawing, edge)
    .filter((backing) => suits(kind, edge, backing))
    .flatMap((backing) => {
      const whole = { from: backing.from + margin, to: backing.to - margin };
      return spanLength(whole) > EPS ? subtractSpans(whole, taken).map((span) => ({ ...span, backing })) : [];
    });
}

/** Dónde queda un hueco de ese ancho lo más cerca posible de `at`, y con qué ancho si hay que encogerlo. */
export function fitOpening(drawing: PlanDrawing, edge: Edge, kind: DrawnOpeningKind, at: number, width: number, except?: string, reach = 0): { at: number; width: number } | null {
  const spec = OPENING_KINDS[kind];
  let best: { at: number; width: number; cost: number } | null = null;
  for (const span of freeSpans(drawing, edge, kind, except)) {
    const room = spanLength(span);
    if (room < spec.min - EPS) continue;
    const fitted = Math.min(width, Math.floor((room + EPS) * 100) / 100);
    const low = span.from + fitted / 2;
    const high = span.to - fitted / 2;
    let spot = clamp(at, low, high);
    if (reach > 0) {
      // Se deja caer en los sitios con sentido: a 10 cm de la esquina o en el centro de la pared.
      const corner = CORNER_M - JAMB_M;
      const marks = [(span.backing.from + span.backing.to) / 2];
      if (span.from - span.backing.from < JAMB_M + EPS) marks.push(low + corner);
      if (span.backing.to - span.to < JAMB_M + EPS) marks.push(high - corner);
      const mark = marks.filter((value) => value >= low - EPS && value <= high + EPS && Math.abs(value - spot) <= reach).sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))[0];
      spot = mark ?? clamp(Math.round(spot * 100) / 100, low, high);
    }
    const cost = Math.abs(spot - at) + (width - fitted) * 2;
    if (!best || cost < best.cost) best = { at: spot, width: fitted, cost };
  }
  return best ? { at: toMm(best.at), width: toMm(best.width) } : null;
}

/** Lado de la bisagra que deja la hoja abierta contra la pared más cercana. */
export const hingeFor = (edge: Edge, at: number): "start" | "end" => (at <= edge.length / 2 ? "start" : "end");

/** Pone un hueco en una pared, cerca de `at`. `null` si no cabe o ahí no tiene sentido. */
export function addOpening(drawing: PlanDrawing, kind: DrawnOpeningKind, edge: Edge, at: number, options: { width?: number; reach?: number } = {}): { drawing: PlanDrawing; opening: DrawnOpening } | null {
  const spec = OPENING_KINDS[kind];
  let spot: { at: number; width: number } | null;
  if (kind === "open") {
    // Sin tabique: se quita todo lo que comparten las dos estancias en ese sitio.
    const span = freeSpans(drawing, edge, kind)
      .filter((item) => spanLength(item) >= spec.min)
      .sort((a, b) => Math.abs(clamp(at, a.from, a.to) - at) - Math.abs(clamp(at, b.from, b.to) - at))[0];
    spot = span ? { at: toMm((span.from + span.to) / 2), width: toMm(spanLength(span)) } : null;
  } else spot = fitOpening(drawing, edge, kind, at, options.width ?? spec.width, undefined, options.reach);
  if (!spot) return null;
  const opening: DrawnOpening = {
    id: `h${drawing.seq}`,
    kind,
    roomId: edge.room.id,
    edge: edge.id,
    ...spot,
    ...(spec.leaf ? { hinge: hingeFor(edge, spot.at), swing: "in" as const } : {}),
  };
  return { drawing: { ...drawing, openings: [...drawing.openings, opening], seq: drawing.seq + 1 }, opening };
}

export function changeOpening(drawing: PlanDrawing, id: string, change: Partial<Omit<DrawnOpening, "id">>): PlanDrawing {
  return { ...drawing, openings: drawing.openings.map((opening) => (opening.id === id ? { ...opening, ...change } : opening)) };
}

export const removeOpening = (drawing: PlanDrawing, id: string): PlanDrawing => ({ ...drawing, openings: drawing.openings.filter((opening) => opening.id !== id) });

/** Cambia el ancho sin salirse de su sitio; `null` si no cabe. */
export function resizeOpening(drawing: PlanDrawing, id: string, width: number): PlanDrawing | null {
  const opening = drawing.openings.find((item) => item.id === id);
  const room = opening && roomById(drawing, opening.roomId);
  const edge = room && edgeById(room, opening.edge);
  if (!opening || !edge) return null;
  const spec = OPENING_KINDS[opening.kind];
  const spot = fitOpening(drawing, edge, opening.kind, opening.at, clamp(width, spec.min, spec.max), id);
  return spot ? changeOpening(drawing, id, spot) : null;
}

/** Cambia de tipo conservando el sitio (y el ancho, si el tipo nuevo lo admite). */
export function setOpeningKind(drawing: PlanDrawing, id: string, kind: DrawnOpeningKind): PlanDrawing | null {
  const opening = drawing.openings.find((item) => item.id === id);
  const room = opening && roomById(drawing, opening.roomId);
  const edge = room && edgeById(room, opening.edge);
  if (!opening || !edge) return null;
  const spec = OPENING_KINDS[kind];
  const without = removeOpening(drawing, id);
  const width = kind === "open" ? undefined : opening.width >= spec.min && opening.width <= spec.max && opening.kind !== "open" ? opening.width : spec.width;
  const added = addOpening(without, kind, edge, opening.at, { width });
  if (!added) return null;
  // Conserva su nombre, para que siga elegido, y la mano que tenía.
  const kept: DrawnOpening = { ...added.opening, id, ...(spec.leaf ? { hinge: opening.hinge ?? added.opening.hinge, swing: opening.swing ?? added.opening.swing } : {}) };
  return { ...drawing, openings: drawing.openings.map((item) => (item.id === id ? kept : item)) };
}

/** Pared más cercana a un punto (por cualquiera de sus dos caras) a menos de `reach` metros. */
export function edgeNear(drawing: PlanDrawing, p: Vec, reach: number, accept: (edge: Edge) => boolean = () => true): { edge: Edge; at: number; distance: number } | null {
  let best: { edge: Edge; at: number; distance: number } | null = null;
  for (const room of drawing.rooms) {
    for (const edge of edgesOf(room)) {
      if (!accept(edge)) continue;
      const along = dot(sub(p, edge.a), edge.u);
      const at = clamp(along, 0, edge.length);
      const gap = distance(p, onEdge(edge, at));
      if (gap <= reach && (!best || gap < best.distance - 1e-6)) best = { edge, at, distance: gap };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Hojas y barridos
// ---------------------------------------------------------------------------

/** Hoja de una puerta abierta a 90°, con el arco que barre. */
export interface Leaf {
  /** Eje de giro y punta de la hoja abierta. */
  hinge: Vec;
  tip: Vec;
  /** Dónde cierra. */
  latch: Vec;
  radius: number;
}

export function leavesOf(placed: PlacedOpening): Leaf[] {
  const { opening, edge, span, thickness } = placed;
  const count = OPENING_KINDS[opening.kind].leaf;
  if (!count) return [];
  const inward = opening.swing !== "out";
  const across = inward ? 0 : -thickness;
  const reach = inward ? 1 : -1;
  const leaf = (hingeAt: number, latchAt: number): Leaf => {
    const radius = Math.abs(latchAt - hingeAt);
    const hinge = onEdge(edge, hingeAt, across);
    return { hinge, tip: place(hinge, edge.n, reach * radius), latch: onEdge(edge, latchAt, across), radius };
  };
  if (count === 2) {
    const centre = (span.from + span.to) / 2;
    return [leaf(span.from, centre), leaf(span.to, centre)];
  }
  return opening.hinge === "end" ? [leaf(span.to, span.from)] : [leaf(span.from, span.to)];
}

/** Las dos estancias que comunica un hueco (la segunda, `null` si da fuera). */
export const sidesOf = (placed: PlacedOpening): [DrawnRoom, DrawnRoom | null] => [placed.room, placed.other];
