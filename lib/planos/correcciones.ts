// Correcciones a mano sobre lo que se ha leído del plano: puntos que sobran,
// que faltan, que están mal reconocidos o mal colocados, estancias con otro
// nombre o de otro tipo y puntos que tienen que ir a un circuito concreto.
//
// Se aplican a cada planta justo después de leerla (`readFloor`) y antes de
// repartir los circuitos, así que todo lo demás (circuitos, recorridos,
// metros, caída de tensión, grado de electrificación) se recalcula con ellas.
//
// Cada corrección se apunta a la pieza por su sitio en el plano (y su tipo
// original, para los puntos), no por su número: así sigue valiendo aunque se
// cambien los ajustes de la medición (alturas, margen, techo o suelo) o lo que
// es un símbolo. Las que se quedan sin su pieza no se pierden: se avisa.

import { z } from "zod";
import type { FloorReading, PlanPoint } from "./analizar";
import { isWetRoom, POINT_KIND_NAMES, type PointKind, type RoomType } from "./clasificar";
import type { Point2 } from "./dxf";
import { roomAt } from "./estancias";
import type { PlanOptions, WiredKind } from "./parametros";

/** Cambio en un punto leído del plano. */
export interface PointEdit {
  /** Otro tipo de punto. */
  kind?: PointKind;
  /** Otro sitio, en metros (coordenadas de la medición). */
  position?: Point2;
  /** Circuito al que se obliga a ir ("C6"); `null` = el que toque (también quita el escrito en el plano). */
  circuit?: string | null;
  /** El punto no existe: se quita de la medición. */
  removed?: boolean;
}

/** Punto que no estaba en el plano y se añade a mano. */
export interface AddedPoint {
  /** Número propio, para poder cambiarlo o quitarlo después. */
  id: number;
  kind: PointKind;
  position: Point2;
  circuit?: string | null;
}

/** Cambio en una estancia. */
export interface RoomEdit {
  /** Un sitio de dentro de la estancia (su centro cuando se corrigió). */
  at: Point2;
  name?: string;
  type?: RoomType;
}

/** Correcciones de una planta. */
export interface FloorEdits {
  /** Por clave del punto (`PlanPoint.editKey`). */
  points?: Record<string, PointEdit>;
  added?: AddedPoint[];
  /** Por clave de la estancia (`roomEditKey`). */
  rooms?: Record<string, RoomEdit>;
}

const ROOM_TYPES = ["kitchen", "bathroom", "living", "bedroom", "hall", "other"] as const satisfies ReadonlyArray<RoomType>;
const point2Schema = z.object({ x: z.number().finite(), y: z.number().finite() });
const pointKindSchema = z.enum(Object.keys(POINT_KIND_NAMES) as [PointKind, ...PointKind[]]);
const circuitSchema = z.string().max(20).nullable().optional();
const floorEditsSchema = z.object({
  points: z
    .record(
      z.string().max(200),
      z.object({ kind: pointKindSchema.optional(), position: point2Schema.optional(), circuit: circuitSchema, removed: z.boolean().optional() }),
    )
    .optional(),
  added: z
    .array(z.object({ id: z.number().int().nonnegative(), kind: pointKindSchema, position: point2Schema, circuit: circuitSchema }))
    .max(5000)
    .optional(),
  rooms: z
    .record(z.string().max(200), z.object({ at: point2Schema, name: z.string().max(200).optional(), type: z.enum(ROOM_TYPES).optional() }))
    .optional(),
});

/**
 * Correcciones de una planta leídas de fuera (las guardadas en la cuenta):
 * null si no tienen la forma esperada, para no romper la medición.
 */
export function parseFloorEdits(value: unknown): FloorEdits | null {
  const parsed = floorEditsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Prefijo de la clave de los puntos añadidos a mano. */
const ADDED_PREFIX = "+";
/** Distancia a la que se busca la estancia de un punto colocado a mano, en metros. */
const ROOM_SEARCH_M = 0.5;

const mm = (value: number): string => String(Math.round(value * 1000));

/** Clave de un punto leído del plano: su tipo original y su sitio, al milímetro. */
export function pointEditKey(kind: PointKind, position: Point2): string {
  return `${kind}@${mm(position.x)},${mm(position.y)}`;
}

/** Parte de la clave que dice el sitio, sin el tipo. */
const placeOfKey = (key: string): string => key.slice(key.indexOf("@") + 1);

/**
 * Clave con la que está guardada la corrección de cada punto que la tiene (por
 * su índice). Si el símbolo se lee ahora como otro tipo, vale la de su sitio.
 */
function findPointEdits(points: PlanPoint[], edits: Record<string, PointEdit>): Map<number, string> {
  const found = new Map<number, string>();
  const waiting = new Map(Object.keys(edits).map((key) => [placeOfKey(key), key]));
  points.forEach((point, index) => {
    if (!Object.hasOwn(edits, point.editKey)) return;
    found.set(index, point.editKey);
    if (waiting.get(placeOfKey(point.editKey)) === point.editKey) waiting.delete(placeOfKey(point.editKey));
  });
  points.forEach((point, index) => {
    const place = placeOfKey(point.editKey);
    const key = waiting.get(place);
    if (key === undefined || found.has(index)) return;
    found.set(index, key);
    waiting.delete(place);
  });
  return found;
}

/** Clave de un punto añadido a mano. */
export function addedPointKey(id: number): string {
  return `${ADDED_PREFIX}${id}`;
}

/** Número del punto añadido a mano que tiene esa clave, o `null` si es un punto del plano. */
export function addedPointId(key: string): number | null {
  return key.startsWith(ADDED_PREFIX) ? Number(key.slice(ADDED_PREFIX.length)) : null;
}

/** Clave de una estancia: su centro, al milímetro. */
export function roomEditKey(center: Point2): string {
  return `${mm(center.x)},${mm(center.y)}`;
}

/** Número de correcciones de una planta (para enseñarlo y para poder deshacerlas). */
export function countFloorEdits(edits: FloorEdits | undefined): number {
  if (!edits) return 0;
  return Object.keys(edits.points ?? {}).length + (edits.added?.length ?? 0) + Object.keys(edits.rooms ?? {}).length;
}

/** `true` si el cambio no cambia nada (y se puede olvidar). */
export function isEmptyPointEdit(edit: PointEdit): boolean {
  return edit.kind === undefined && edit.position === undefined && edit.circuit === undefined && !edit.removed;
}

/** Altura de montaje de un tipo de punto con estas opciones (la misma regla que al leer el plano). */
function heightOf(kind: PointKind, options: PlanOptions): number {
  return kind === "light" ? options.ceilingHeightM : kind in options.heightsM ? options.heightsM[kind as WiredKind] : 0;
}

/**
 * Aplica las correcciones a una planta recién leída. Devuelve una lectura
 * nueva (la de entrada no se toca); sin correcciones, la misma.
 */
export function applyFloorEdits(reading: FloorReading, edits: FloorEdits | undefined, options: PlanOptions): FloorReading {
  if (countFloorEdits(edits) === 0 || !edits) return reading;
  const { floor } = reading;

  // ----- Estancias -----
  let rooms = floor.rooms;
  const renamed = new Set<number>();
  let lost = 0;
  for (const edit of Object.values(edits.rooms ?? {})) {
    const id = roomAt(floor, edit.at, ROOM_SEARCH_M);
    if (id === 0) {
      lost++;
      continue;
    }
    if (rooms === floor.rooms) rooms = floor.rooms.map((room) => ({ ...room }));
    const room = rooms[id - 1];
    const name = edit.name?.trim();
    if (name) room.name = name;
    if (edit.type) room.type = edit.type;
    renamed.add(id);
  }

  // ----- Puntos -----
  const points: PlanPoint[] = [];
  const explicit: Array<string | null> = [];
  const pointInserts: number[] = [];
  let removed = 0;
  let added = 0;
  let changed = 0;
  /** Estancia, nombre y si es húmeda de un punto en ese sitio. */
  const place = (point: PlanPoint, position: Point2, keepRoom: boolean) => {
    if (!keepRoom) point.roomId = roomAt(floor, position, ROOM_SEARCH_M);
    const room = point.roomId > 0 ? rooms[point.roomId - 1] : undefined;
    point.roomName = room?.name ?? "";
    if (!keepRoom || renamed.has(point.roomId)) point.wet = room ? isWetRoom(room.type) : false;
  };
  const pointEdits = edits.points ?? {};
  const found = findPointEdits(reading.points, pointEdits);
  const places = new Set(reading.points.map((point) => placeOfKey(point.editKey)));
  lost += Object.entries(pointEdits).filter(([key, edit]) => !isEmptyPointEdit(edit) && !places.has(placeOfKey(key))).length;
  reading.points.forEach((original, index) => {
    const key = found.get(index);
    const edit = key === undefined ? undefined : pointEdits[key];
    // Conserva la clave guardada: con ella se cambia o se deshace la corrección
    const point: PlanPoint = { ...original, editKey: key ?? original.editKey };
    if (edit?.removed) {
      removed++;
      return;
    }
    if (edit && !isEmptyPointEdit(edit)) {
      changed++;
      point.edited = "changed";
    }
    if (edit?.kind && edit.kind !== point.kind) {
      point.kind = edit.kind;
      point.heightM = heightOf(edit.kind, options);
    }
    if (edit?.position) point.position = { ...edit.position };
    place(point, point.position, !edit?.position);
    points.push(point);
    explicit.push(edit?.circuit !== undefined ? edit.circuit : reading.explicit[index]);
    pointInserts.push(edit?.position || edit?.kind ? -1 : reading.pointInserts[index]);
  });
  for (const item of edits.added ?? []) {
    const point: PlanPoint = {
      id: 0,
      kind: item.kind,
      position: { ...item.position },
      block: null,
      layer: "",
      matchedBy: "manual",
      roomId: 0,
      roomName: "",
      wet: false,
      heightM: heightOf(item.kind, options),
      circuitId: null,
      lengthM: null,
      editKey: addedPointKey(item.id),
      edited: "added",
    };
    place(point, point.position, false);
    points.push(point);
    explicit.push(item.circuit ?? null);
    pointInserts.push(-1);
    added++;
  }
  // Los números van seguidos: los circuitos buscan cada punto por su número.
  points.forEach((point, index) => (point.id = index + 1));

  const parts: string[] = [];
  if (changed > 0) parts.push(`${changed} ${changed === 1 ? "punto corregido" : "puntos corregidos"}`);
  if (added > 0) parts.push(`${added} ${added === 1 ? "punto añadido" : "puntos añadidos"}`);
  if (removed > 0) parts.push(`${removed} ${removed === 1 ? "punto quitado" : "puntos quitados"}`);
  if (renamed.size > 0) parts.push(`${renamed.size} ${renamed.size === 1 ? "estancia corregida" : "estancias corregidas"}`);
  const warnings = [...reading.warnings];
  if (parts.length > 0) warnings.push({ code: "manual-edits", message: `Medición con correcciones a mano: ${parts.join(", ")}.` });
  if (lost > 0) {
    warnings.push({
      code: "manual-edits-lost",
      message: `${lost === 1 ? "Una corrección a mano no encuentra su punto o su estancia y no se ha aplicado" : `${lost} correcciones a mano no encuentran su punto o su estancia y no se han aplicado`}. Suele pasar al cambiar la unidad del dibujo o lo que es una capa o un símbolo: vuelve a ponerlo como estaba o corrígelo otra vez.`,
    });
  }

  return {
    ...reading,
    floor: rooms === floor.rooms ? floor : { ...floor, rooms },
    points,
    explicit,
    pointInserts,
    warnings,
  };
}
