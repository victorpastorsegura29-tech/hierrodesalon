// Qué se toca y qué pasa al arrastrarlo. Todo se mide en píxeles de pantalla:
// un dedo es igual de gordo con el plano lejos que cerca.

import { boxOf, distance, dot, growBox, insidePolygon, nearestOn, sub, type Box, type Line, type Vec } from "@/lib/planos/dibujo/geometria";
import type { Magnet } from "@/lib/planos/calco/iman";
import { snapBox, snapEdge, snapRoom, snapVertex } from "@/lib/planos/dibujo/encajar";
import { addRoom, MIN_ROOM_M, moveRoom, moveVertex, pushLimit, rectangleOutline } from "@/lib/planos/dibujo/estancias";
import { addOpening, changeOpening, edgeNear, fitOpening, freeSpans, placeOf, placedOpenings } from "@/lib/planos/dibujo/huecos";
import { isBlank } from "@/lib/planos/dibujo/guardar";
import { outerWallOf, ROOM_KINDS, roomById, type DrawnOpeningKind, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgeById, edgesOf, type Edge } from "@/lib/planos/dibujo/paredes";
import { addPoint, dropPoint, movePoint, roomUnder, spotOf } from "@/lib/planos/dibujo/puntos";
import type { Fixture, Selection, Step, Tool } from "./estado";
import { toScreen, toWorld, type View } from "./vista";

export type Target =
  /** Medida de una pared: se toca para escribirla. */
  | { type: "chip"; edgeId: string }
  /** Pared de la estancia elegida: al arrastrarla se estira. */
  | { type: "wall"; roomId: string; edgeId: string }
  | { type: "vertex"; roomId: string; vertexId: string }
  | { type: "room"; id: string }
  | { type: "opening"; id: string }
  | { type: "point"; id: string }
  /** Con una estancia por dibujar en la mano, o sin ninguna puesta, todo el lienzo es papel. */
  | { type: "draw"; kind: DrawnRoomKind }
  /** Una puerta o un mecanismo que se está poniendo: va en la pared o en la estancia que tenga más cerca. */
  | { type: "put"; fixture: Fixture }
  /** La imagen que se calca, cuando se está moviendo. */
  | { type: "underlay" }
  | { type: "empty" };

export interface Scene {
  drawing: PlanDrawing;
  view: View;
  step: Step;
  selection: Selection;
  tool: Tool | null;
  /** Paredes del plano que se calca, si hay uno a la vista. */
  magnet: Magnet | null;
  /** El plano se ve entero: no hace falta desplazarlo, así que el dedo coge la estancia que toca. */
  whole: boolean;
}

/** Por la que se empieza en un papel en blanco. */
export const FIRST_KIND: DrawnRoomKind = "living";

/** Radio con el que se acierta, en píxeles. */
const REACH_PX = { touch: 24, mouse: 11 };
/** Lo que encaja al arrastrar, en píxeles. */
const SNAP_PX = { touch: 11, mouse: 8 };
/** Con las paredes, el dedo entra menos hacia dentro (ahí se mueve la estancia) que hacia fuera. */
const WALL_INSIDE_PX = { touch: 13, mouse: 7 };
/** Y en una estancia que se ve pequeña, menos aún: siempre queda sitio en medio para cogerla. */
const WALL_INSIDE_SHARE = 0.2;

const input = (touch: boolean): "touch" | "mouse" => (touch ? "touch" : "mouse");

export const reachOf = (view: View, touch: boolean): number => REACH_PX[input(touch)] / view.k;

/** Pared de una estancia que queda bajo el dedo. */
export function wallUnder(room: DrawnRoom, view: View, at: Vec, touch: boolean): { edge: Edge; at: number } | null {
  const p = toWorld(view, at);
  const box = boxOf(room.vertices);
  let best: { edge: Edge; at: number; gap: number } | null = null;
  for (const edge of edgesOf(room)) {
    const near = nearestOn(p, edge.a, edge.b);
    const inside = dot(sub(p, edge.a), edge.n) > 0;
    const gap = near.distance * view.k;
    const deep = (Math.abs(edge.n.x) * (box.maxX - box.minX) + Math.abs(edge.n.y) * (box.maxY - box.minY)) * view.k;
    const reach = inside ? Math.min(WALL_INSIDE_PX[input(touch)], deep * WALL_INSIDE_SHARE) : REACH_PX[input(touch)];
    if (gap <= reach && (!best || gap < best.gap)) best = { edge, at: near.along, gap };
  }
  return best;
}

/** Esquina de una estancia que queda bajo el dedo. */
export function vertexUnder(room: DrawnRoom, view: View, at: Vec, reachPx: number): string | null {
  const p = toWorld(view, at);
  const near = room.vertices.map((vertex) => ({ id: vertex.id, gap: distance(vertex, p) * view.k })).sort((a, b) => a.gap - b.gap)[0];
  return near && near.gap <= reachPx ? near.id : null;
}

function openingUnder({ drawing, view }: Scene, at: Vec, reachPx: number): string | null {
  const p = toWorld(view, at);
  let best: { id: string; gap: number } | null = null;
  for (const { opening, inner, outer } of placedOpenings(drawing)) {
    const gap = Math.min(nearestOn(p, inner.a, inner.b).distance, nearestOn(p, outer.a, outer.b).distance) * view.k;
    if (gap <= reachPx && (!best || gap < best.gap)) best = { id: opening.id, gap };
  }
  return best?.id ?? null;
}

function pointUnder({ drawing, view }: Scene, at: Vec, reachPx: number, symbolM: number): string | null {
  const p = toWorld(view, at);
  let best: { id: string; gap: number } | null = null;
  for (const point of drawing.points) {
    const spot = spotOf(drawing, point);
    if (!spot) continue;
    // Los de pared se dibujan desde ella hacia dentro.
    const out = point.edge === undefined ? 0 : symbolM / 2;
    const gap = distance(p, { x: spot.position.x + spot.facing.x * out, y: spot.position.y + spot.facing.y * out }) * view.k;
    if (gap <= Math.max(reachPx, (symbolM * view.k) / 2) && (!best || gap < best.gap)) best = { id: point.id, gap };
  }
  return best?.id ?? null;
}

/** Qué hay debajo del dedo. `symbolM`: lo que mide un símbolo ahora mismo, en metros. */
export function pickTarget(scene: Scene, at: Vec, touch: boolean, symbolM: number): Target {
  const { drawing, view, step, selection, tool } = scene;
  const p = toWorld(view, at);
  if (tool?.type === "room") return { type: "draw", kind: tool.kind };
  if (tool?.type === "underlay") return { type: "underlay" };
  // Sin nada puesto no hay nada que mover: el dedo dibuja la primera estancia, casi siempre el salón.
  if (step === "rooms" && isBlank(drawing)) return { type: "draw", kind: FIRST_KIND };
  // Con una herramienta en la mano, lo que ya hay solo se coge si se toca de lleno.
  const reach = tool ? 11 : REACH_PX[input(touch)];
  if (step === "openings") {
    const id = openingUnder(scene, at, reach);
    if (id) return { type: "opening", id };
  } else if (step === "points") {
    const id = pointUnder(scene, at, tool ? reach : reach * 0.8, symbolM);
    if (id) return { type: "point", id };
  } else if (step === "rooms" && selection?.type === "room") {
    const chosen = roomById(drawing, selection.id);
    if (chosen) {
      const vertex = tool?.type === "corners" ? vertexUnder(chosen, view, at, REACH_PX[input(touch)]) : null;
      if (vertex) return { type: "vertex", roomId: chosen.id, vertexId: vertex };
      const wall = wallUnder(chosen, view, at, touch);
      if (wall) return { type: "wall", roomId: chosen.id, edgeId: wall.edge.id };
      // La elegida gana si dos estancias se pisan.
      if (insidePolygon(chosen.vertices, p)) return { type: "room", id: chosen.id };
    }
  }
  const room = roomUnder(drawing, p) ?? edgeNear(drawing, p, REACH_PX[input(touch)] / view.k / 2)?.edge.room;
  return room ? { type: "room", id: room.id } : { type: "empty" };
}

/**
 * Con el dedo solo se arrastra lo que ya está elegido: así no se descoloca nada
 * al mover el plano. Mientras el plano se ve entero no hay que moverlo, y las
 * estancias se cogen directamente.
 */
export function grabs({ step, selection, tool, whole }: Scene, target: Target, touch: boolean): boolean {
  if (target.type === "draw" || target.type === "underlay") return true;
  if (tool?.type === "corners") return target.type === "vertex" || target.type === "wall";
  if (tool) return false;
  const chosen = (type: "room" | "opening" | "point", id: string): boolean => !touch || (selection?.type === type && selection.id === id);
  switch (target.type) {
    case "wall":
      return true;
    case "room":
      return step === "rooms" && (whole || chosen("room", target.id));
    case "opening":
      return chosen("opening", target.id);
    case "point":
      return chosen("point", target.id);
    default:
      return false;
  }
}

export interface DragResult {
  drawing: PlanDrawing;
  /** Líneas con las que encaja, para enseñarlas. */
  guides: Line[];
  /** Lo que se está moviendo o dibujando. */
  selection: Selection;
  /** Lo dibujado es tan estrecho que todavía no es una estancia: se enseña, pero al soltarlo no se queda. */
  small?: boolean;
}

/** Una estancia nueva de medida corriente, con su centro en ese punto del plano. */
export function roomAround(drawing: PlanDrawing, kind: DrawnRoomKind, centre: Vec): { drawing: PlanDrawing; room: DrawnRoom } {
  const [width, height] = ROOM_KINDS[kind].size;
  return addRoom(drawing, kind, rectangleOutline(centre.x - width / 2, centre.y - height / 2, width, height));
}

/** Cómo queda el dibujo al arrastrar una pieza de `from` a `at` (en píxeles). `null`: así no se puede. */
export function dragTarget({ drawing, view, magnet }: Scene, target: Target, from: Vec, at: Vec, touch: boolean): DragResult | null {
  const shift = { x: (at.x - from.x) / view.k, y: (at.y - from.y) / view.k };
  const reach = SNAP_PX[input(touch)] / view.k;
  const photo = magnet && { magnet, reach: REACH_PX[input(touch)] / view.k };
  switch (target.type) {
    case "room": {
      const room = roomById(drawing, target.id);
      if (!room) return null;
      const snap = snapRoom(drawing, room, shift, reach);
      return { drawing: moveRoom(drawing, room.id, snap.shift), guides: snap.guides, selection: { type: "room", id: room.id } };
    }
    case "wall": {
      const room = roomById(drawing, target.roomId);
      const edge = room && edgeById(room, target.edgeId);
      if (!room || !edge) return null;
      const snap = snapEdge(drawing, edge, -dot(shift, edge.n), reach, photo);
      const moved = pushLimit(drawing, room.id, edge.id, snap.by);
      return moved ? { drawing: moved, guides: snap.guides, selection: { type: "room", id: room.id } } : null;
    }
    case "vertex": {
      const room = roomById(drawing, target.roomId);
      const vertex = room?.vertices.find((item) => item.id === target.vertexId);
      if (!room || !vertex) return null;
      const snap = snapVertex(room, vertex.id, { x: vertex.x + shift.x, y: vertex.y + shift.y }, reach);
      const moved = moveVertex(drawing, room.id, vertex.id, snap.point);
      return moved ? { drawing: moved, guides: snap.guides, selection: { type: "room", id: room.id } } : null;
    }
    case "draw": {
      const { box, guides } = snapBox(drawing, target.kind, toWorld(view, from), toWorld(view, at), reach, photo);
      const [width, height] = [Math.max(MIN_ROOM_M, box.maxX - box.minX), Math.max(MIN_ROOM_M, box.maxY - box.minY)];
      const small = box.maxX - box.minX < MIN_ROOM_M || box.maxY - box.minY < MIN_ROOM_M;
      // Mientras es muy estrecha crece hacia donde va el dedo, para que se vea desde el principio que se está dibujando.
      const added = addRoom(drawing, target.kind, rectangleOutline(at.x < from.x ? box.maxX - width : box.minX, at.y < from.y ? box.maxY - height : box.minY, width, height));
      return { drawing: added.drawing, guides: small ? [] : guides, selection: { type: "room", id: added.room.id }, small };
    }
    case "opening": {
      const opening = drawing.openings.find((item) => item.id === target.id);
      const placed = opening && placeOf(drawing, opening);
      if (!opening || !placed || opening.kind === "open") return null;
      const [a, b] = [toScreen(view, placed.inner.a), toScreen(view, placed.inner.b)];
      const centre = { x: (a.x + b.x) / 2 + at.x - from.x, y: (a.y + b.y) / 2 + at.y - from.y };
      const next = moveOpening(drawing, opening.id, toWorld(view, centre), reach);
      return next ? { drawing: next, guides: [], selection: { type: "opening", id: opening.id } } : null;
    }
    case "point": {
      const point = drawing.points.find((item) => item.id === target.id);
      const spot = point && spotOf(drawing, point);
      if (!point || !spot) return null;
      const p = { x: spot.position.x + shift.x, y: spot.position.y + shift.y };
      const snap = point.edge === undefined ? snapCeiling(drawing, point.id, p, reach) : { point: p, guides: [] };
      const place = dropPoint(drawing, point.block, snap.point, (REACH_PX[input(touch)] * 2) / view.k);
      return place ? { drawing: movePoint(drawing, point.id, place), guides: snap.guides, selection: { type: "point", id: point.id } } : null;
    }
    case "put":
      return putFixture(drawing, view, target.fixture, at, touch);
    case "underlay": {
      const { underlay } = drawing;
      return underlay ? { drawing: { ...drawing, underlay: { ...underlay, x: underlay.x + shift.x, y: underlay.y + shift.y } }, guides: [], selection: null } : null;
    }
    default:
      return null;
  }
}

/** Pone una puerta, una ventana o un mecanismo donde está el dedo. `null`: ahí no va. */
function putFixture(drawing: PlanDrawing, view: View, fixture: Fixture, at: Vec, touch: boolean): DragResult | null {
  const p = toWorld(view, at);
  const reach = reachOf(view, touch) * 1.4;
  if (fixture.type === "opening") {
    const spot = openingSpot(drawing, fixture.kind, p, reach);
    const added = spot && addOpening(drawing, fixture.kind, spot.edge, spot.at, { reach: 10 / view.k });
    return added ? { drawing: added.drawing, guides: [], selection: { type: "opening", id: added.opening.id } } : null;
  }
  const place = dropPoint(drawing, fixture.block, p, reach);
  if (!place) return null;
  // Las del techo encajan ya al ponerlas, igual que al moverlas.
  const snap = place.edge === undefined ? snapCeiling(drawing, null, p, SNAP_PX[input(touch)] / view.k) : null;
  const added = addPoint(drawing, fixture.block, (snap && dropPoint(drawing, fixture.block, snap.point, reach)) ?? place);
  return { drawing: added.drawing, guides: snap?.guides ?? [], selection: { type: "point", id: added.point.id } };
}

/** Una luz encaja en los ejes de la estancia y en línea con las otras del techo. */
function snapCeiling(drawing: PlanDrawing, id: string | null, p: Vec, reach: number): { point: Vec; guides: Line[] } {
  const room = roomUnder(drawing, p);
  if (!room) return { point: p, guides: [] };
  const box = boxOf(room.vertices);
  const others = drawing.points.filter((item) => item.id !== id && item.roomId === room.id && item.x !== undefined && item.y !== undefined);
  const near = (value: number, options: number[]): number | undefined => options.filter((option) => Math.abs(option - value) <= reach).sort((a, b) => Math.abs(a - value) - Math.abs(b - value))[0];
  const x = near(p.x, [(box.minX + box.maxX) / 2, ...others.map((item) => item.x!)]);
  const y = near(p.y, [(box.minY + box.maxY) / 2, ...others.map((item) => item.y!)]);
  const guides: Line[] = [];
  if (x !== undefined) guides.push({ a: { x, y: box.minY }, b: { x, y: box.maxY } });
  if (y !== undefined) guides.push({ a: { x: box.minX, y }, b: { x: box.maxX, y } });
  return { point: { x: x ?? p.x, y: y ?? p.y }, guides };
}

/** Lleva una puerta o una ventana a la pared más cercana en la que quepa y tenga sentido. */
export function moveOpening(drawing: PlanDrawing, id: string, p: Vec, reach: number): PlanDrawing | null {
  const opening = drawing.openings.find((item) => item.id === id);
  if (!opening) return null;
  const fits = (edge: Edge): boolean => freeSpans(drawing, edge, opening.kind, id).some((span) => span.to - span.from >= opening.width - 0.001);
  const near = edgeNear(drawing, p, 1.5, fits);
  if (!near) return null;
  // Entre las dos caras de un tabique, la de la estancia en la que ya iba: si no, cambiaría el lado al que abre.
  const own = edgeNear(drawing, p, near.distance + 0.7, (edge) => edge.room.id === opening.roomId && dot(edge.u, near.edge.u) < -0.99 && fits(edge));
  const across = own ? Math.abs(dot(sub(own.edge.a, near.edge.a), near.edge.n)) : Infinity;
  const { edge, at } = own && across < 0.6 ? own : near;
  const spot = fitOpening(drawing, edge, opening.kind, at, opening.width, id, reach);
  return spot ? changeOpening(drawing, id, { roomId: edge.room.id, edge: edge.id, at: spot.at, width: spot.width }) : null;
}

/** Pared en la que cae una puerta o ventana al tocar el plano. */
export function openingSpot(drawing: PlanDrawing, kind: DrawnOpeningKind, p: Vec, reach: number): { edge: Edge; at: number } | null {
  const fits = (edge: Edge): boolean => freeSpans(drawing, edge, kind).length > 0;
  const room = roomUnder(drawing, p);
  const near = edgeNear(drawing, p, reach, fits);
  // Tocando dentro de una estancia, la puerta va en ella y abre hacia ella.
  if (room) return edgeNear(drawing, p, Math.max(1.2, near ? near.distance + 0.6 : 0), (edge) => edge.room.id === room.id && fits(edge)) ?? near;
  return near;
}

/** Caja de lo elegido, para traerlo a la vista. La de una estancia, con sus muros. */
export function selectionBox(drawing: PlanDrawing, selection: Selection): Box | null {
  if (!selection) return null;
  if (selection.type === "room") {
    const room = roomById(drawing, selection.id);
    return room ? growBox(boxOf(room.vertices), outerWallOf(drawing, room)) : null;
  }
  if (selection.type === "opening") {
    const opening = drawing.openings.find((item) => item.id === selection.id);
    const placed = opening && placeOf(drawing, opening);
    if (placed) return boxOf([placed.inner.a, placed.inner.b, placed.outer.a, placed.outer.b]);
    const room = opening && roomById(drawing, opening.roomId);
    return room ? boxOf(room.vertices) : null;
  }
  const point = drawing.points.find((item) => item.id === selection.id);
  const spot = point && spotOf(drawing, point);
  return spot ? boxOf([spot.position]) : null;
}
