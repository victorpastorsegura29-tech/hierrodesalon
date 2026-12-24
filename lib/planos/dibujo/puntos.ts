// Mecanismos de un plano dibujado: dónde están y cómo se ponen y se mueven. Los
// de pared van sujetos a ella (se mueven con ella); los de techo, sueltos.

import type { DwellingCircuitCode } from "@/lib/normativa/rebt";
import { findLibraryBlock, type LibraryBlock } from "../bloques";
import { CIRCUIT_BY_KIND, isWetRoom, type PointKind } from "../clasificar";
import { clamp, distance, edgeDistance, EPS, innerPoint, insidePolygon, nearestOn, scale, subtractSpans, toMm, type Span, type Vec } from "./geometria";
import { edgeNear, openingsOn } from "./huecos";
import { ROOM_KINDS, roomById, type DrawnPoint, type DrawnRoom, type PlanDrawing } from "./modelo";
import { backingsOf, edgeById, edgesOf, onEdge, type Edge } from "./paredes";

// ---------------------------------------------------------------------------
// Qué es cada uno
// ---------------------------------------------------------------------------

/** Qué punto es un bloque para el lector de planos («telecom» en las tomas y el PAU). */
export function pointKindOf(blockName: string): PointKind | null {
  const block = findLibraryBlock(blockName);
  if (!block) return null;
  return "point" in block.meaning ? block.meaning.point : "telecom" in block.meaning ? "telecom" : null;
}

/** Circuito al que va: el elegido a mano o el que le toca por lo que es y por la estancia. `null` si no se cablea en el cuadro de la vivienda. */
export function circuitOf(drawing: PlanDrawing, point: DrawnPoint): DwellingCircuitCode | null {
  if (point.circuit) return point.circuit;
  const kind = pointKindOf(point.block);
  if (!kind) return null;
  const room = roomById(drawing, point.roomId);
  if (kind === "socket" && room && isWetRoom(ROOM_KINDS[room.kind].type)) return "C5";
  return CIRCUIT_BY_KIND[kind] ?? null;
}

export const isWallBlock = (block: LibraryBlock): boolean => block.mount === "pared";

/** Van a la altura de la mano o más arriba: una ventana les quita la pared. Los demás caben debajo del antepecho. */
const HIGH_KINDS: ReadonlySet<PointKind> = new Set<PointKind>(["panel", "switch", "wetSocket", "airConditioning", "automation", "light"]);

export const goesHigh = (blockName: string): boolean => {
  const kind = pointKindOf(blockName);
  return kind !== null && HIGH_KINDS.has(kind);
};

// ---------------------------------------------------------------------------
// Dónde está
// ---------------------------------------------------------------------------

/** Sitio de un mecanismo en el plano y hacia dónde mira (hacia dentro de la estancia). */
export interface PointSpot {
  position: Vec;
  facing: Vec;
}

/** Lo que se separa de la esquina un mecanismo de pared, en metros. */
export const POINT_CORNER_M = 0.05;

export function spotOf(drawing: PlanDrawing, point: DrawnPoint): PointSpot | null {
  const room = roomById(drawing, point.roomId);
  if (!room) return null;
  if (point.edge !== undefined && point.at !== undefined) {
    const edge = edgeById(room, point.edge);
    if (!edge) return null;
    const at = clamp(point.at, 0, edge.length);
    if (!point.outside) return { position: onEdge(edge, at), facing: edge.n };
    const backing = backingsOf(drawing, edge).find((item) => item.from <= at + EPS && item.to >= at - EPS);
    return { position: onEdge(edge, at, -(backing?.thickness ?? drawing.walls.outer)), facing: scale(edge.n, -1) };
  }
  return point.x !== undefined && point.y !== undefined ? { position: { x: point.x, y: point.y }, facing: { x: 0, y: -1 } } : null;
}

/** Estancia en la que cae un punto (la última que se dibujó, si se pisan dos). */
export function roomUnder(drawing: PlanDrawing, p: Vec): DrawnRoom | null {
  let found: DrawnRoom | null = null;
  for (const room of drawing.rooms) if (insidePolygon(room.vertices, p)) found = room;
  return found;
}

/** Trozos de una pared en los que cabe un mecanismo: fuera de puertas y pasos y, si va alto, también de ventanas. */
export function mountSpans(drawing: PlanDrawing, edge: Edge, high: boolean, margin = POINT_CORNER_M): Span[] {
  const whole = { from: Math.min(margin, edge.length / 2), to: Math.max(edge.length - margin, edge.length / 2) };
  const taken = openingsOn(drawing, edge)
    .filter(({ opening }) => high || opening.kind !== "window")
    .map(({ span }) => ({ from: span.from - margin, to: span.to + margin }));
  return subtractSpans(whole, taken);
}

/** Sitio libre de una pared más cercano a `at`, o `null` si la pared es toda hueco. */
export function settleOn(drawing: PlanDrawing, edge: Edge, at: number, high: boolean, margin?: number): number | null {
  let best: number | null = null;
  for (const span of mountSpans(drawing, edge, high, margin)) {
    const spot = clamp(at, span.from, span.to);
    if (best === null || Math.abs(spot - at) < Math.abs(best - at)) best = spot;
  }
  return best === null ? null : toMm(best);
}

// ---------------------------------------------------------------------------
// Poner, mover y quitar
// ---------------------------------------------------------------------------

export type PointPlace = Pick<DrawnPoint, "roomId" | "edge" | "at" | "outside" | "x" | "y">;

/** Dónde va un mecanismo que se suelta en un punto del plano; `null` si ahí no hay estancia. */
export function dropPoint(drawing: PlanDrawing, blockName: string, p: Vec, reach: number): PointPlace | null {
  const block = findLibraryBlock(blockName);
  if (!block) return null;
  const room = roomUnder(drawing, p);
  if (isWallBlock(block)) {
    const high = goesHigh(blockName);
    // Primero, las paredes de la estancia que se toca: así no se va por la cara de al lado.
    if (room) {
      const best = edgesOf(room)
        .map((edge) => ({ edge, at: settleOn(drawing, edge, nearestOn(p, edge.a, edge.b).along, high) }))
        .filter((spot): spot is { edge: Edge; at: number } => spot.at !== null)
        .map((spot) => ({ ...spot, gap: distance(p, onEdge(spot.edge, spot.at)) }))
        .sort((a, b) => a.gap - b.gap)[0];
      return best ? { roomId: room.id, edge: best.edge.id, at: best.at } : null;
    }
    const near = edgeNear(drawing, p, reach);
    const at = near && settleOn(drawing, near.edge, near.at, high);
    if (!near || at === null) return null;
    // Por fuera de la vivienda (el timbre): en la cara de la calle.
    const outside = pointKindOf(blockName) === "switch" && (p.x - near.edge.a.x) * near.edge.n.x + (p.y - near.edge.a.y) * near.edge.n.y < -drawing.walls.inner && backingsOf(drawing, near.edge).some((item) => item.other === null && item.from <= at && item.to >= at);
    return { roomId: near.edge.room.id, edge: near.edge.id, at, ...(outside ? { outside } : {}) };
  }
  if (!room) return null;
  // En el techo, sin pegarse al muro.
  const spot = edgeDistance(room.vertices, p) >= 0.1 ? p : innerPoint(room.vertices);
  return { roomId: room.id, x: toMm(spot.x), y: toMm(spot.y) };
}

export function addPoint(drawing: PlanDrawing, block: string, where: PointPlace, extra: Partial<Pick<DrawnPoint, "auto" | "circuit">> = {}): { drawing: PlanDrawing; point: DrawnPoint } {
  const point: DrawnPoint = { id: `p${drawing.seq}`, block, ...where, ...extra };
  return { drawing: { ...drawing, points: [...drawing.points, point], seq: drawing.seq + 1 }, point };
}

/** Lleva un mecanismo a otro sitio. Deja de ser de los que puso la herramienta: ya no se quita ni se recoloca solo. */
export function movePoint(drawing: PlanDrawing, id: string, { roomId, edge, at, outside, x, y }: PointPlace): PlanDrawing {
  return {
    ...drawing,
    points: drawing.points.map((point): DrawnPoint =>
      point.id === id
        ? {
            id,
            block: point.block,
            roomId,
            ...(edge !== undefined ? { edge, at } : { x, y }),
            ...(outside ? { outside } : {}),
            ...(point.circuit ? { circuit: point.circuit } : {}),
          }
        : point,
    ),
  };
}

/** Cambia qué es un mecanismo o a qué circuito va (`null`: el que le toque). */
export function changePoint(drawing: PlanDrawing, id: string, change: { block?: string; circuit?: DwellingCircuitCode | null }): PlanDrawing {
  return {
    ...drawing,
    points: drawing.points.map((point): DrawnPoint => {
      if (point.id !== id) return point;
      const next: DrawnPoint = { ...point, block: change.block ?? point.block };
      delete next.auto;
      if (change.circuit === null) delete next.circuit;
      else if (change.circuit) next.circuit = change.circuit;
      return next;
    }),
  };
}

export const removePoint = (drawing: PlanDrawing, id: string): PlanDrawing => ({ ...drawing, points: drawing.points.filter((point) => point.id !== id) });

/** El pulsador del timbre: un mecanismo de mando en la cara de fuera. */
export const isBell = (point: DrawnPoint): boolean => point.outside === true && pointKindOf(point.block) === "switch";
