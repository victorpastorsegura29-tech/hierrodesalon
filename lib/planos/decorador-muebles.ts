// Piezas y herramientas comunes para amueblar una estancia del modelo 3D. Las
// recetas de cada una van en `mobiliario.ts` y `mobiliario-cocina.ts`; si un
// mueble cabe o no lo sabe `sitio-muebles.ts`.

import type { Point2 } from "./dxf";
import { against, overlaps, type BackWall, type Rect, type RoomSpace, type Turn, type UseZone } from "./sitio-muebles";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type FurnitureKind =
  // Cocina y lavadero
  | "worktop"
  | "cupboard"
  | "sink"
  | "hob"
  | "dishwasher"
  | "washer"
  | "dryer"
  | "fridge"
  | "hood"
  | "heater"
  // Clima
  | "split"
  | "radiator"
  // Baño
  | "toilet"
  | "basin"
  | "mirror"
  | "shower"
  | "bath"
  // Dormitorio y estudio
  | "doubleBed"
  | "singleBed"
  | "nightstand"
  | "wardrobe"
  | "desk"
  | "officeChair"
  // Salón
  | "sofa"
  | "coffeeTable"
  | "rug"
  | "tvUnit"
  | "table"
  | "chair"
  | "plant"
  // Resto
  | "console"
  | "shelf"
  | "car";

export interface FurniturePiece {
  kind: FurnitureKind;
  /** Estancia en la que está. */
  room: number;
  /** Centro de su huella, en el plano. */
  x: number;
  y: number;
  /** Hacia dónde mira (vector unitario); la espalda va contra su pared. */
  facing: Point2;
  widthM: number;
  depthM: number;
  /** Altura a la que empieza y lo que mide de alto. */
  baseM: number;
  heightM: number;
  /** Toma del plano a la que se conecta, o `null` si es un mueble de relleno. */
  pointId: number | null;
  /** No ocupa suelo propio: cuelga de la pared, va encima de otro mueble, es una alfombra o una silla. */
  loose: boolean;
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

export interface Option {
  score: number;
  /** Lo coloca y devuelve si ha podido. */
  put: () => boolean;
}

/** Prueba las mejores opciones por orden hasta que una deja paso. */
export function best(options: Option[], tries = 40): boolean {
  options.sort((one, other) => other.score - one.score);
  for (const option of options.slice(0, tries)) if (option.put()) return true;
  return false;
}

/** Sitios para un mueble de ese ancho a lo largo de una pared, siempre con los dos extremos. */
export function slots(wall: BackWall, width: number, step = 0.05): number[] {
  const last = wall.to - width;
  if (last < wall.from - 0.01) return [];
  const list: number[] = [];
  for (let s = wall.from; s < last - 0.01; s += step) list.push(s);
  list.push(last);
  return list;
}

export const middle = (rect: Rect): { p: number; q: number } => ({ p: (rect.p0 + rect.p1) / 2, q: (rect.q0 + rect.q1) / 2 });

/** Hueco a un lado de un mueble apoyado en una pared. */
export const beside = (wall: BackWall, s: number, width: number, near: number, far: number): Rect => against(wall, s, width, far - near, near);

export class Decorator {
  constructor(
    readonly space: RoomSpace,
    readonly pieces: FurniturePiece[],
  ) {}

  add(kind: FurnitureKind, rect: Rect, turn: Turn, heightM: number, look: { baseM?: number; pointId?: number | null; loose?: boolean } = {}) {
    const at = this.space.toPlan((rect.p0 + rect.p1) / 2, (rect.q0 + rect.q1) / 2);
    const [p, q] = [rect.p1 - rect.p0, rect.q1 - rect.q0];
    this.pieces.push({
      kind,
      room: this.space.room.id,
      x: at.x,
      y: at.y,
      facing: this.space.facing(turn),
      widthM: turn % 2 === 0 ? q : p,
      depthM: turn % 2 === 0 ? p : q,
      baseM: look.baseM ?? 0,
      heightM,
      pointId: look.pointId ?? null,
      loose: look.loose ?? false,
    });
  }

  /**
   * Prueba varios arreglos de la estancia y se queda con el que más puntos da.
   * `enough`: con esa puntuación no se sigue buscando.
   */
  tryAll(layouts: Array<() => number>, enough: number) {
    const start = this.space.save();
    const first = this.pieces.length;
    let winner: (() => number) | null = null;
    let points = -Infinity;
    for (const layout of layouts) {
      const score = layout();
      if (score >= enough) return;
      if (score > points) [winner, points] = [layout, score];
      this.space.restore(start);
      this.pieces.length = first;
    }
    winner?.();
  }

  /**
   * Trozo de pared libre entre dos alturas, para lo que se cuelga: se recorta
   * para no tapar huecos ni mecanismos ni pisar lo que ya cuelga, y si no queda
   * el alto que hace falta, no hay sitio.
   */
  clearWall(wall: BackWall, from: number, to: number, depth: number, low: number, high: number, least: number): { low: number; high: number } | null {
    const { space } = this;
    const strip = against(wall, from, to - from, depth);
    // Tampoco se mete delante de la ventana de la pared de al lado.
    if (space.windows.some((window) => window.wall && window.wall !== wall && overlaps(strip, beside(window.wall, window.from, window.to - window.from, 0, 0.3)))) return null;
    let [bottom, top] = [low, Math.min(high, space.heightOver(wall, from, to))];
    for (const point of space.points) {
      const [side, near] = point.kind === "panel" ? [0.3, 0.3] : [0.08, 0.08];
      if (point.wall !== wall || point.along < from - side || point.along > to + side || point.h <= bottom - near || point.h >= top + near) continue;
      // Se recorta por el lado que menos quita.
      if (point.h - bottom < top - point.h) bottom = point.h + near;
      else top = point.h - near;
    }
    for (const piece of this.pieces) {
      if (piece.room !== space.room.id || piece.baseM < 1 || piece.baseM >= top) continue;
      const at = space.toLocal({ x: piece.x, y: piece.y });
      const half = Math.max(piece.widthM, piece.depthM) / 2;
      if (overlaps(strip, { p0: at.x - half, p1: at.x + half, q0: at.y - half, q1: at.y + half })) top = piece.baseM - 0.05;
    }
    return top - bottom >= least ? { low: bottom, high: top } : null;
  }

  /** Si más allá de la punta de una pared ya no se puede poner nada: un rincón u otro mueble. */
  closed(wall: BackWall, end: "from" | "to"): boolean {
    const s = end === "from" ? wall.from - 0.2 : wall.to;
    return !this.space.open(beside(wall, s, 0.2, 0.1, 0.3));
  }

  /** Mueble alto o bajo contra una pared, puntuado por quien lo pide. */
  onWalls(width: number, depth: number, heightM: number, front: number, score: (wall: BackWall, s: number, rect: Rect) => number | null, put: (wall: BackWall, s: number, rect: Rect) => void): boolean {
    const { space } = this;
    const options: Option[] = [];
    for (const wall of space.walls) {
      for (const s of slots(wall, width)) {
        const rect = against(wall, s, width, depth);
        if (!space.fits(rect, heightM) || space.heightOver(wall, s, s + width) < Math.min(heightM, 1.9)) continue;
        const use: UseZone = beside(wall, s, width, depth, depth + front);
        if (front > 0 && !space.open(use)) continue;
        const value = score(wall, s, rect);
        if (value === null) continue;
        options.push({
          score: value,
          put: () => {
            if (!space.place([rect], front > 0 ? [use] : [])) return false;
            put(wall, s, rect);
            return true;
          },
        });
      }
    }
    return best(options);
  }
}

/** Enchufes de una pared: sitio a lo largo de ella. */
export const socketsOn = (space: RoomSpace, wall: BackWall): number[] => space.points.filter((point) => point.wall === wall && (point.kind === "socket" || point.kind === "wetSocket")).map((point) => point.along);
