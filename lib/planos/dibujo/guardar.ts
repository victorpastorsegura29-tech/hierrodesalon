// Los planos dibujados se guardan en este dispositivo (localStorage). La foto
// que se calca va aparte, porque no cabe aquí (app/planos/dibujar/calcar/fondos.ts).
//
// Al leer se comprueba pieza a pieza: una puerta o un mecanismo que no se
// entiende se quita, y el resto del dibujo se salva.

import { z } from "zod";
import { parseItems, shortText } from "@/lib/dispositivo/lista";
import { DWELLING_CIRCUITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";
import { findLibraryBlock } from "../bloques";
import { signedArea } from "./geometria";
import { DRAWING_VERSION, MAX_POINTS, MAX_ROOMS, OPENING_KINDS, ROOM_KINDS, type DrawnOpening, type DrawnOpeningKind, type DrawnPoint, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "./modelo";

export { DRAWINGS_STORAGE_KEY } from "./copia";

const metres = z.number().finite().min(-10_000).max(10_000);
const id = z.string().min(1).max(40);

const vertex = z.object({ id, x: metres, y: metres });
const room = z.object({
  id,
  kind: z.enum(Object.keys(ROOM_KINDS) as [DrawnRoomKind, ...DrawnRoomKind[]]),
  name: shortText(60),
  vertices: z.array(vertex).min(3).max(200),
});
const opening = z.object({
  id,
  kind: z.enum(Object.keys(OPENING_KINDS) as [DrawnOpeningKind, ...DrawnOpeningKind[]]),
  roomId: id,
  edge: id,
  at: metres,
  width: z.number().finite().min(0.1).max(60),
  hinge: z.enum(["start", "end"]).optional(),
  swing: z.enum(["in", "out"]).optional(),
});
const point = z.object({
  id,
  block: z.string().max(60).refine((name) => findLibraryBlock(name) !== undefined),
  roomId: id,
  edge: id.optional(),
  at: metres.optional(),
  outside: z.boolean().optional(),
  x: metres.optional(),
  y: metres.optional(),
  circuit: z.enum(Object.keys(DWELLING_CIRCUITS) as [DwellingCircuitCode, ...DwellingCircuitCode[]]).optional(),
  auto: z.boolean().optional(),
});
const underlay = z.object({
  imageId: z.string().min(1).max(80),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  metersPerPixel: z.number().finite().positive(),
  x: metres,
  y: metres,
  opacity: z.number().min(0).max(1),
});

/** Las piezas de una lista que se entienden; las demás se saltan. */
const readable = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list
        .flatMap((value) => {
          const parsed = item.safeParse(value);
          return parsed.success ? [parsed.data] : [];
        })
        .slice(0, max),
    );

const thickness = z.number().finite().min(0.03).max(1);

export const drawingSchema = z
  .object({
    version: z.literal(DRAWING_VERSION),
    id: z.string().min(1).max(80),
    name: shortText(80),
    createdAt: z.string().max(40),
    updatedAt: z.string().max(40),
    walls: z.object({ outer: thickness, inner: thickness }),
    ceilingM: z.number().finite().min(1.8).max(10),
    rooms: readable(room, MAX_ROOMS),
    openings: readable(opening, 1000),
    points: readable(point, MAX_POINTS),
    underlay: underlay.optional().catch(undefined),
    seq: z.number().int().min(1),
  })
  .transform((drawing): PlanDrawing => {
    // Los contornos, siempre en el mismo sentido y sin estancias repetidas ni piezas colgadas.
    const rooms: DrawnRoom[] = [];
    for (const item of drawing.rooms) if (signedArea(item.vertices) > 0 && !rooms.some((other) => other.id === item.id)) rooms.push(item);
    const edges = new Set(rooms.flatMap((item) => item.vertices.map((corner) => `${item.id}/${corner.id}`)));
    const known = new Set(rooms.map((item) => item.id));
    const openings: DrawnOpening[] = drawing.openings.filter((item) => edges.has(`${item.roomId}/${item.edge}`));
    const points: DrawnPoint[] = drawing.points.filter((item) => (item.edge !== undefined ? item.at !== undefined && edges.has(`${item.roomId}/${item.edge}`) : known.has(item.roomId) && item.x !== undefined && item.y !== undefined));
    // La cuenta, siempre por delante de los nombres que ya hay.
    const highest = [...rooms.flatMap((item) => [item.id, ...item.vertices.map((corner) => corner.id)]), ...openings.map((item) => item.id), ...points.map((item) => item.id)].reduce((max, name) => Math.max(max, Number(name.replace(/^\D+/, "")) || 0), 0);
    const { underlay: photo, ...rest } = drawing;
    return { ...rest, rooms, openings, points, ...(photo ? { underlay: photo } : {}), seq: Math.max(drawing.seq, highest + 1) };
  });

/** Dibujos guardados, el más reciente primero. */
export const parseDrawings = (raw: string | null): PlanDrawing[] => parseItems(raw, drawingSchema).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));

/** Un dibujo suelto (el archivo que se exporta o se recibe). */
export function parseDrawing(value: unknown): PlanDrawing | null {
  const parsed = drawingSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** La lista con un dibujo puesto al día (o añadido), el más reciente primero. */
export const withDrawing = (list: ReadonlyArray<PlanDrawing>, drawing: PlanDrawing): PlanDrawing[] => [drawing, ...list.filter((item) => item.id !== drawing.id)];

/** Sin una sola estancia ni imagen que calcar: nada que perder. */
export const isBlank = (drawing: PlanDrawing): boolean => drawing.rooms.length === 0 && !drawing.underlay;

export const withoutDrawing = (list: ReadonlyArray<PlanDrawing>, drawingId: string): PlanDrawing[] => list.filter((item) => item.id !== drawingId);
