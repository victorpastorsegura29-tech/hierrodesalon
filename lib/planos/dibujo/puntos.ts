// Mecanismos de un plano dibujado: dónde están y cómo se ponen y se mueven. Los
// de pared van sujetos a ella (se mueven con ella); los de techo, sueltos.

import { findLibraryBlock, type LibraryBlock } from "../bloques";
import { clamp, edgeDistance, innerPoint, insidePolygon, toMm, type Vec } from "./geometria";
import { roomById, type DrawnPoint, type DrawnRoom, type PlanDrawing } from "./modelo";
import { edgeById, edgesOf, onEdge, type Edge } from "./paredes";
import { edgeNear } from "./huecos";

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
    return edge ? { position: onEdge(edge, clamp(point.at, 0, edge.length)), facing: edge.n } : null;
  }
  return point.x !== undefined && point.y !== undefined ? { position: { x: point.x, y: point.y }, facing: { x: 0, y: -1 } } : null;
}

export const isWallBlock = (block: LibraryBlock): boolean => block.mount === "pared";

/** Dónde va un mecanismo que se suelta en un punto del plano; `null` si ahí no hay estancia. */
export function dropPoint(drawing: PlanDrawing, blockName: string, p: Vec, reach: number): Pick<DrawnPoint, "roomId" | "edge" | "at" | "x" | "y"> | null {
  const block = findLibraryBlock(blockName);
  if (!block) return null;
  const room = roomUnder(drawing, p);
  if (isWallBlock(block)) {
    // Primero, la pared más cercana de la estancia que se toca: así no se pone por la cara de al lado.
    const near = (room && nearestEdge(room, p)) ?? edgeNear(drawing, p, reach);
    if (!near) return null;
    const { edge } = near;
    const at = toMm(clamp(near.at, Math.min(POINT_CORNER_M, edge.length / 2), Math.max(edge.length - POINT_CORNER_M, edge.length / 2)));
    return { roomId: edge.room.id, edge: edge.id, at };
  }
  if (!room) return null;
  // En el techo, sin pegarse al muro.
  const spot = edgeDistance(room.vertices, p) >= 0.1 ? p : innerPoint(room.vertices);
  return { roomId: room.id, x: toMm(spot.x), y: toMm(spot.y) };
}

export function nearestEdge(room: DrawnRoom, p: Vec): { edge: Edge; at: number; distance: number } | null {
  let best: { edge: Edge; at: number; distance: number } | null = null;
  for (const edge of edgesOf(room)) {
    const along = (p.x - edge.a.x) * edge.u.x + (p.y - edge.a.y) * edge.u.y;
    const at = clamp(along, 0, edge.length);
    const spot = onEdge(edge, at);
    const distance = Math.hypot(p.x - spot.x, p.y - spot.y);
    if (!best || distance < best.distance - 1e-6) best = { edge, at, distance };
  }
  return best;
}

/** Estancia en la que cae un punto (la más pequeña, si se pisan dos). */
export function roomUnder(drawing: PlanDrawing, p: Vec): DrawnRoom | null {
  let found: DrawnRoom | null = null;
  for (const room of drawing.rooms) if (insidePolygon(room.vertices, p)) found = room;
  return found;
}

export function addPoint(drawing: PlanDrawing, block: string, where: Pick<DrawnPoint, "roomId" | "edge" | "at" | "x" | "y">, extra: Partial<Pick<DrawnPoint, "auto" | "circuit">> = {}): { drawing: PlanDrawing; point: DrawnPoint } {
  const point: DrawnPoint = { id: `p${drawing.seq}`, block, ...where, ...extra };
  return { drawing: { ...drawing, points: [...drawing.points, point], seq: drawing.seq + 1 }, point };
}

/** Cambia un mecanismo; `where` lo lleva a otro sitio (y deja de ser de los que puso la herramienta). */
export function changePoint(drawing: PlanDrawing, id: string, change: Partial<Pick<DrawnPoint, "block" | "circuit">>, where?: Pick<DrawnPoint, "roomId" | "edge" | "at" | "x" | "y">): PlanDrawing {
  return {
    ...drawing,
    points: drawing.points.map((point): DrawnPoint => {
      if (point.id !== id) return point;
      const { id: name, block, circuit, roomId, edge, at, x, y } = { ...point, ...change };
      const spot = where ?? { roomId, edge, at, x, y };
      return Object.fromEntries(Object.entries({ id: name, block, circuit, ...spot }).filter(([, value]) => value !== undefined)) as unknown as DrawnPoint;
    }),
  };
}

export const removePoint = (drawing: PlanDrawing, id: string): PlanDrawing => ({ ...drawing, points: drawing.points.filter((point) => point.id !== id) });
