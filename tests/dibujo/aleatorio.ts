// Viviendas dibujadas al azar, para comprobar que lo que se dibuja es lo que
// lee el motor de planos: se parte un rectángulo en estancias, se ponen puertas
// y ventanas donde caben y, a veces, se quita una esquina o se saca un pilar.

import { addOpening, freeSpans, isOpenAir } from "@/lib/planos/dibujo/huecos";
import { addRoom, bumpEdge, notchCorner, placeForRoom, rectangleOutline } from "@/lib/planos/dibujo/estancias";
import { newDrawing, OPENING_KINDS, ROOM_KINDS, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { edgesOf, type Edge } from "@/lib/planos/dibujo/paredes";

export type Random = () => number;

/** Números al azar que se repiten con la misma semilla (mulberry32). */
export function randomFrom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (random: Random, min: number, max: number): number => min + random() * (max - min);
export const pick = <T,>(random: Random, list: ReadonlyArray<T>): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const cm = (value: number): number => Math.round(value * 100) / 100;

function split(random: Random, rect: Rect, wall: number, minSide: number, target: number): Rect[] {
  const area = rect.w * rect.h;
  const canX = rect.w >= 2 * minSide + wall;
  const canY = rect.h >= 2 * minSide + wall;
  if (area < target * between(random, 0.7, 1.6) || (!canX && !canY)) return [rect];
  const alongX = canX && (!canY || rect.w > rect.h * between(random, 0.7, 1.4));
  if (alongX) {
    const w = cm(between(random, minSide, rect.w - wall - minSide));
    return [...split(random, { ...rect, w }, wall, minSide, target), ...split(random, { x: rect.x + w + wall, y: rect.y, w: rect.w - wall - w, h: rect.h }, wall, minSide, target)];
  }
  const h = cm(between(random, minSide, rect.h - wall - minSide));
  return [...split(random, { ...rect, h }, wall, minSide, target), ...split(random, { x: rect.x, y: rect.y + h + wall, w: rect.w, h: rect.h - wall - h }, wall, minSide, target)];
}

export interface RandomDrawingOptions {
  /** Con esquinas quitadas y pilares. */
  hard?: boolean;
}

export function randomDrawing(seed: number, { hard = false }: RandomDrawingOptions = {}): PlanDrawing {
  const random = randomFrom(seed * 7919 + (hard ? 13 : 0));
  let drawing = newDrawing(`azar-${seed}`, `Al azar ${seed}`, new Date("2026-01-01T00:00:00Z"));
  drawing = { ...drawing, walls: { outer: pick(random, [0.15, 0.2, 0.25, 0.3]), inner: pick(random, [0.07, 0.1, 0.12, 0.15]) } };
  const rects = split(random, { x: cm(between(random, -5, 5)), y: cm(between(random, -5, 5)), w: cm(between(random, 4, 13)), h: cm(between(random, 4, 11)) }, drawing.walls.inner, 1.1, between(random, 6, 12));
  const kinds: DrawnRoomKind[] = Object.keys(ROOM_KINDS).filter((kind) => kind !== "terrace" && kind !== "patio" && kind !== "garage") as DrawnRoomKind[];
  for (const rect of rects) drawing = addRoom(drawing, pick(random, kinds), rectangleOutline(rect.x, rect.y, rect.w, rect.h)).drawing;

  // Terrazas, patios y garajes, pegados por fuera donde haya sitio.
  for (const kind of ["terrace", "garage", "patio"] as const) {
    if (random() > 0.45) continue;
    const [width, height] = kind === "garage" ? [cm(between(random, 2.8, 3.4)), cm(between(random, 4.8, 6))] : [cm(between(random, 1.4, 4)), cm(between(random, 1.2, 2.5))];
    const spot = placeForRoom(drawing, kind, width, height, pick(random, drawing.rooms).id);
    drawing = addRoom(drawing, kind, rectangleOutline(spot.x, spot.y, width, height)).drawing;
  }

  if (hard) {
    for (const room of drawing.rooms) {
      if (random() < 0.35) {
        const vertex = pick(random, room.vertices);
        drawing = notchCorner(drawing, room.id, vertex.id, cm(between(random, 0.3, 1.2)), cm(between(random, 0.3, 1.2))) ?? drawing;
      } else if (random() < 0.3) {
        const edge = pick(random, edgesOf(room));
        drawing = bumpEdge(drawing, room.id, edge.id, between(random, 0, edge.length), cm(between(random, 0.25, 0.5)), cm(between(random, 0.15, 0.4))) ?? drawing;
      }
    }
  }

  // Puertas: se une lo que quede suelto, por paredes con sitio.
  const groups = new Map(drawing.rooms.map((room) => [room.id, room.id]));
  const shared: Array<{ edge: Edge; at: number; other: string }> = [];
  for (const room of drawing.rooms) {
    for (const edge of edgesOf(room)) {
      for (const span of freeSpans(drawing, edge, "door")) {
        if (span.backing.other && span.to - span.from >= 0.75) shared.push({ edge, at: between(random, span.from, span.to), other: span.backing.other.room.id });
      }
    }
  }
  shared.sort(() => random() - 0.5);
  for (const { edge, at, other } of shared) {
    const [a, b] = [groups.get(edge.room.id), groups.get(other)];
    if (a === b && random() > 0.08) continue;
    const outside = isOpenAir(edge.room) !== isOpenAir(drawing.rooms.find((room) => room.id === other)!);
    const kind = pick(random, outside ? (["balcony", "door", "window"] as const) : (["door", "door", "door", "door", "sliding", "passage", "double", "open"] as const));
    const added = addOpening(drawing, kind, edge, at, { width: kind === "door" ? pick(random, [0.6, 0.7, 0.8, 0.9]) : undefined }) ?? addOpening(drawing, "door", edge, at, { width: 0.7 });
    if (!added) continue;
    drawing = added.drawing;
    if (added.opening.hinge) {
      const [hinge, swing] = [pick(random, ["start", "end"] as const), pick(random, ["in", "out"] as const)];
      drawing = { ...drawing, openings: drawing.openings.map((item) => (item.id === added.opening.id ? { ...item, hinge, swing } : item)) };
    }
    if (added.opening.kind !== "window") for (const [id, group] of groups) if (group === b) groups.set(id, a!);
  }

  // Entrada y ventanas en las paredes de fuera.
  let entrance = false;
  for (const room of [...drawing.rooms].sort(() => random() - 0.5)) {
    for (const edge of edgesOf(room)) {
      const spans = freeSpans(drawing, edge, "window").filter((span) => span.to - span.from > 0.95);
      if (spans.length === 0) continue;
      const span = pick(random, spans);
      const at = between(random, span.from, span.to);
      if (!entrance) {
        const added = addOpening(drawing, "entrance", edge, at);
        if (added) [drawing, entrance] = [added.drawing, true];
        continue;
      }
      if (random() > 0.6) continue;
      const kind = room.kind === "garage" && random() < 0.5 ? "garage" : pick(random, ["window", "window", "window", "balcony"] as const);
      const width = kind === "garage" ? undefined : cm(random() < 0.15 ? between(random, 2.2, OPENING_KINDS[kind].max) : between(random, 0.5, 2.2));
      drawing = addOpening(drawing, kind, edge, at, { width })?.drawing ?? drawing;
    }
  }
  return drawing;
}
