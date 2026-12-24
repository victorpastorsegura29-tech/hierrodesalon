// Repaso del dibujo: lo que no cuadra antes de medirlo o imprimirlo. Cada aviso
// dice qué estancias tocan, para poder ir a ellas de un toque.

import { READABLE_WIDTH_M, isReadable } from "./a-dxf";
import { areaOf, centroidOf, dot, overlapDepth, sub, type Vec } from "./geometria";
import { placeOf } from "./huecos";
import { MIN_SHARED_WALL_M, OPENING_KINDS, type PlanDrawing } from "./modelo";
import { edgesOf, outlineOf } from "./paredes";
import { hasEntrance, unreachable } from "./puertas";
import { spotOf } from "./puntos";
import { findLibraryBlock } from "../bloques";

export type IssueId = "overlap" | "noWall" | "tiny" | "lostOpening" | "lostPoint" | "noEntrance" | "noDoor" | "gap";

export interface DrawingIssue {
  id: IssueId;
  /** `bad`: hay que arreglarlo para medir bien. `warn`: conviene mirarlo. */
  tone: "bad" | "warn";
  message: string;
  /** Estancias que toca. */
  rooms: string[];
  opening?: string;
  point?: string;
  /** Dónde está, en metros del plano, si no es una estancia. */
  at?: Vec;
}

/** Lo que pueden pisarse dos estancias sin que se avise: es redondeo. */
const OVERLAP_M = 0.005;
/** Hueco sin dibujar entre estancias que ya no parece un muro ni un pilar, en m². */
const GAP_M2 = 1;

const cm = (value: number): string => `${Math.max(1, Math.round(value * 100)).toLocaleString("es-ES")} cm`;

export function checkDrawing(drawing: PlanDrawing): DrawingIssue[] {
  const issues: DrawingIssue[] = [];
  const { rooms } = drawing;
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const [a, b] = [rooms[i], rooms[j]];
      const depth = overlapDepth(a.vertices, b.vertices);
      if (depth > OVERLAP_M) issues.push({ id: "overlap", tone: "bad", message: `«${a.name}» y «${b.name}» se pisan ${cm(depth)}. Separa una de las dos.`, rooms: [a.id, b.id] });
      else if (touches(drawing, i, j)) issues.push({ id: "noWall", tone: "bad", message: `Entre «${a.name}» y «${b.name}» no queda sitio para el tabique. Sepáralas un poco.`, rooms: [a.id, b.id] });
    }
  }
  for (const room of rooms) {
    if (!isReadable(room)) issues.push({ id: "tiny", tone: "warn", message: `«${room.name}» es muy pequeña: por debajo de ${Math.round(READABLE_WIDTH_M * 100)} cm de ancho o de 1 m², en el 3D cuenta como muro.`, rooms: [room.id] });
  }
  for (const opening of drawing.openings) {
    if (placeOf(drawing, opening)) continue;
    const room = rooms.find((item) => item.id === opening.roomId);
    issues.push({ id: "lostOpening", tone: "bad", message: `${OPENING_KINDS[opening.kind].name} de «${room?.name ?? "?"}»: se ha quedado sin muro. Muévela o quítala.`, rooms: room ? [room.id] : [], opening: opening.id });
  }
  for (const point of drawing.points) {
    if (spotOf(drawing, point)) continue;
    issues.push({ id: "lostPoint", tone: "bad", message: `${findLibraryBlock(point.block)?.title ?? "Un mecanismo"}: se ha quedado sin pared. Muévelo o quítalo.`, rooms: rooms.some((room) => room.id === point.roomId) ? [point.roomId] : [], point: point.id });
  }
  if (rooms.length > 0 && !hasEntrance(drawing)) issues.push({ id: "noEntrance", tone: "warn", message: "Falta la puerta de entrada: el cuadro y el timbre van junto a ella.", rooms: [] });
  for (const room of unreachable(drawing)) issues.push({ id: "noDoor", tone: "warn", message: `A «${room.name}» no se puede entrar: le falta una puerta.`, rooms: [room.id] });
  for (const loop of outlineOf(drawing)) {
    const area = areaOf(loop.points);
    if (loop.hole && area > GAP_M2) issues.push({ id: "gap", tone: "warn", message: `Queda un hueco de ${area.toLocaleString("es-ES", { maximumFractionDigits: 1 })} m² sin dibujar entre las estancias. ¿Falta una o es un patio?`, rooms: [], at: centroidOf(loop.points) });
  }
  return issues;
}

/** Dos estancias con paredes pegadas, sin sitio para un tabique. */
function touches(drawing: PlanDrawing, i: number, j: number): boolean {
  for (const edge of edgesOf(drawing.rooms[i])) {
    for (const other of edgesOf(drawing.rooms[j])) {
      if (dot(edge.u, other.u) > -0.999) continue;
      const gap = -dot(sub(other.a, edge.a), edge.n);
      if (gap < -OVERLAP_M || gap >= MIN_SHARED_WALL_M) continue;
      const ends = [dot(sub(other.a, edge.a), edge.u), dot(sub(other.b, edge.a), edge.u)].sort((a, b) => a - b);
      if (Math.min(ends[1], edge.length) - Math.max(ends[0], 0) > 0.05) return true;
    }
  }
  return false;
}
