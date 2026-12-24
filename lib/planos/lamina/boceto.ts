// El boceto de una planta: lo justo para volver a dibujarla en una hoja, en
// milímetros enteros. Sale de un plano dibujado aquí o de cualquier plano ya
// medido, y de él salen la lámina en PDF y el croquis del trazado de la
// memoria. Lo que no hace falta para dibujar (celdas, capas, huellas) no va:
// así cabe dentro de un expediente y viaja con él.

import { z } from "zod";

export const PLAN_SKETCH_VERSION = 1;

/** Línea quebrada o contorno: x1, y1, x2, y2… en milímetros, con la Y hacia abajo. */
export type Path = number[];

export interface SketchRoom {
  name: string;
  areaM2: number;
  /** Terraza, patio o balcón: no suma en la superficie útil. */
  open: boolean;
  outline: Path;
}

export interface SketchPoint {
  /** Bloque de la biblioteca con el que se dibuja. */
  block: string;
  x: number;
  y: number;
  /** Hacia dónde mira, en grados: 0 a la derecha, 90 hacia abajo. */
  facing: number;
  /** Circuito al que va («C2», «C7 (2)»), o vacío si no se cablea. */
  circuit: string;
}

export interface SketchCircuit {
  id: string;
  /** Código del que toma el color: «C1», «A2»… */
  code: string;
  name: string;
  breakerA: number;
  sectionMm2: number;
  conduitMm: number;
  /** Metros de tubo con el margen. */
  conduitM: number;
  points: number;
  runs: Path[];
}

export interface PlanSketch {
  version: typeof PLAN_SKETCH_VERSION;
  /** De qué unidad o planta es, si el plano tiene varias: «Local 2», «Dúplex, planta 1». */
  floor: string;
  width: number;
  height: number;
  /** Contorno de fuera de los muros macizos y trozos que quitan los huecos (solo en los planos dibujados aquí). */
  solid: { outline: Path[]; holes: Path[]; gaps: Path[] } | null;
  /** Muros a línea, en los planos que ya venían dibujados. */
  walls: Path[];
  /** Hojas, barridos, cristales y jambas. */
  openings: Path[];
  rooms: SketchRoom[];
  points: SketchPoint[];
  circuits: SketchCircuit[];
  /** Por dónde van los tubos, si se ha medido el trazado. */
  routeLevel: "ceiling" | "floor" | null;
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/** Tope de números de un boceto (unos 150 kB): un plano con más detalle se simplifica. */
export const MAX_SKETCH_NUMBERS = 26_000;
/** Plantas de una unidad que caben en un expediente y números que ocupan entre todas (unos 60 kB). */
export const MAX_UNIT_SKETCHES = 6;
const MAX_UNIT_NUMBERS = 12_000;

const coordinate = z.number().int().min(-1_000_000).max(1_000_000);
const path = z.array(coordinate).max(MAX_SKETCH_NUMBERS);
const paths = z.array(path).max(MAX_SKETCH_NUMBERS / 2);
const short = z.string().max(120);
const amount = z.number().min(0).max(1_000_000);

export const planSketchSchema = z.object({
  version: z.literal(PLAN_SKETCH_VERSION),
  floor: short,
  width: coordinate.min(1),
  height: coordinate.min(1),
  solid: z.object({ outline: paths, holes: paths, gaps: paths }).nullable(),
  walls: paths,
  openings: paths,
  rooms: z.array(z.object({ name: short, areaM2: amount, open: z.boolean(), outline: path })).max(400),
  points: z.array(z.object({ block: short, x: coordinate, y: coordinate, facing: z.number().min(-360).max(360), circuit: short })).max(3000),
  circuits: z
    .array(z.object({ id: short, code: short, name: short, breakerA: amount, sectionMm2: amount, conduitMm: amount, conduitM: amount, points: amount, runs: paths }))
    .max(200),
  routeLevel: z.enum(["ceiling", "floor"]).nullable(),
}) satisfies z.ZodType<PlanSketch>;

// ---------------------------------------------------------------------------
// Líneas
// ---------------------------------------------------------------------------

export interface Spot {
  x: number;
  y: number;
}

export interface Stroke {
  a: Spot;
  b: Spot;
}

/** Hacia dónde mira, en grados con un decimal (y sin el «−0» que dejan los redondeos). */
export const degreesOf = (facing: Spot): number => Math.round((Math.atan2(facing.y, facing.x) * 1800) / Math.PI) / 10 + 0;

/** Vuelta de una línea quebrada a sus puntos. */
export function spotsOf(values: Path): Spot[] {
  const spots: Spot[] = [];
  for (let index = 0; index + 1 < values.length; index += 2) spots.push({ x: values[index], y: values[index + 1] });
  return spots;
}

const keyOf = (p: Spot): string => `${p.x}:${p.y}`;

/** `true` si `b` cae en la recta de `a` a `c` y entre las dos (hasta 1 mm). */
function isBetween(a: Spot, b: Spot, c: Spot): boolean {
  const [ux, uy] = [c.x - a.x, c.y - a.y];
  const size = Math.hypot(ux, uy);
  if (size === 0) return false;
  const [vx, vy] = [b.x - a.x, b.y - a.y];
  return Math.abs(ux * vy - uy * vx) / size <= 1 && ux * vx + uy * vy > 0 && ux * (c.x - b.x) + uy * (c.y - b.y) > 0;
}

/**
 * Enlaza tramos sueltos en líneas quebradas: se sigue cada línea mientras en su
 * punta solo empiece otra, y los tramos que van en la misma recta se hacen uno.
 * El dibujo es el mismo con la mitad de números.
 */
export function chain(strokes: ReadonlyArray<Stroke>): Path[] {
  const pieces: Stroke[] = [];
  const seen = new Set<string>();
  for (const { a, b } of strokes) {
    const [from, to] = [
      { x: Math.round(a.x), y: Math.round(a.y) },
      { x: Math.round(b.x), y: Math.round(b.y) },
    ];
    const ends = [keyOf(from), keyOf(to)];
    if (ends[0] === ends[1]) continue;
    const key = ends.sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    pieces.push({ a: from, b: to });
  }
  const at = new Map<string, number[]>();
  pieces.forEach((piece, index) => {
    for (const end of [piece.a, piece.b]) at.set(keyOf(end), [...(at.get(keyOf(end)) ?? []), index]);
  });
  const used = new Uint8Array(pieces.length);
  /** Sigue la línea desde una punta mientras no haya un cruce. */
  const follow = (start: Spot, first: number): Spot[] => {
    const line = [start];
    let index = first;
    let from = start;
    for (;;) {
      used[index] = 1;
      const piece = pieces[index];
      const to = keyOf(piece.a) === keyOf(from) ? piece.b : piece.a;
      if (line.length > 1 && isBetween(line[line.length - 2], line[line.length - 1], to)) line.pop();
      line.push(to);
      const here = at.get(keyOf(to)) ?? [];
      const next = here.find((item) => used[item] === 0);
      if (here.length !== 2 || next === undefined) return line;
      index = next;
      from = to;
    }
  };
  const lines: Path[] = [];
  const walk = (ends: boolean) =>
    pieces.forEach((piece, index) => {
      for (const start of [piece.a, piece.b]) {
        if (used[index] !== 0) return;
        if (ends && (at.get(keyOf(start)) ?? []).length === 2) continue;
        lines.push(follow(start, index).flatMap((p) => [p.x, p.y]));
      }
    });
  // Primero desde las puntas y los cruces; lo que queda son lazos cerrados.
  walk(true);
  walk(false);
  return lines;
}

/** Trozo de una línea que cae dentro de un rectángulo, o `null` si no lo toca. */
export function clipStroke({ a, b }: Stroke, box: { minX: number; minY: number; maxX: number; maxY: number }): Stroke | null {
  let [from, to] = [0, 1];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  for (const [step, gap] of [
    [-dx, a.x - box.minX],
    [dx, box.maxX - a.x],
    [-dy, a.y - box.minY],
    [dy, box.maxY - a.y],
  ]) {
    if (step === 0) {
      if (gap < 0) return null;
      continue;
    }
    const share = gap / step;
    if (step < 0) from = Math.max(from, share);
    else to = Math.min(to, share);
    if (from > to) return null;
  }
  return { a: { x: a.x + dx * from, y: a.y + dy * from }, b: { x: a.x + dx * to, y: a.y + dy * to } };
}

export const countNumbers = (sketch: PlanSketch): number => {
  const sum = (list: ReadonlyArray<Path>): number => list.reduce((total, item) => total + item.length, 0);
  return (
    sum(sketch.walls) +
    sum(sketch.openings) +
    sum(sketch.rooms.map((room) => room.outline)) +
    sum(sketch.circuits.flatMap((circuit) => circuit.runs)) +
    sketch.points.length * 5 +
    (sketch.solid ? sum(sketch.solid.outline) + sum(sketch.solid.holes) + sum(sketch.solid.gaps) : 0)
  );
};

const lengthOf = (values: Path): number => {
  const spots = spotsOf(values);
  return spots.reduce((total, p, index) => (index === 0 ? 0 : total + Math.hypot(p.x - spots[index - 1].x, p.y - spots[index - 1].y)), 0);
};

/** Quita el detalle más menudo de los muros y las puertas hasta que el boceto cabe en un expediente. */
export function slim(sketch: PlanSketch, limit = MAX_SKETCH_NUMBERS): PlanSketch {
  let excess = countNumbers(sketch) - limit;
  if (excess <= 0) return sketch;
  const drop = (lines: Path[]): Path[] => {
    const order = lines.map((line, index) => ({ index, size: lengthOf(line), count: line.length })).sort((a, b) => a.size - b.size);
    const gone = new Set<number>();
    for (const { index, count } of order) {
      if (excess <= 0) break;
      gone.add(index);
      excess -= count;
    }
    return lines.filter((_, index) => !gone.has(index));
  };
  const openings = drop(sketch.openings);
  return { ...sketch, openings, walls: drop(sketch.walls) };
}

/** Los bocetos de una unidad, con el peso justo para viajar en un expediente. */
export function fitUnitSketches(sketches: ReadonlyArray<PlanSketch>): PlanSketch[] {
  const kept = sketches.slice(0, MAX_UNIT_SKETCHES);
  return kept.map((sketch) => slim(sketch, Math.floor(MAX_UNIT_NUMBERS / kept.length)));
}

// ---------------------------------------------------------------------------
// De /planos a /documentos
// ---------------------------------------------------------------------------

/**
 * Clave del croquis de la última unidad sacada de /planos. Va aparte del
 * resumen (`PLAN_EXTRACT_STORAGE_KEY`), que no lleva dibujo y se guarda también
 * dentro de los presupuestos.
 */
export const PLAN_SKETCHES_STORAGE_KEY = "instalacalc:planos:croquis:v1";

const handOffSchema = z.object({ createdAt: z.string().max(40), sketches: z.array(planSketchSchema).max(MAX_UNIT_SKETCHES) });

/** Texto que se guarda: los bocetos con la fecha del resumen al que pertenecen. */
export const writeUnitSketches = (createdAt: string, sketches: ReadonlyArray<PlanSketch>): string => JSON.stringify({ createdAt, sketches: fitUnitSketches(sketches) } satisfies z.infer<typeof handOffSchema>);

/** Bocetos guardados con ese mismo resumen; ninguno si son de otro o no se pueden leer. */
export function readUnitSketches(raw: string | null, createdAt: string): PlanSketch[] {
  if (!raw) return [];
  try {
    const parsed = handOffSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.createdAt === createdAt ? parsed.data.sketches : [];
  } catch {
    return [];
  }
}
