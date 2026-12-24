// Ventanas dibujadas encima de un muro que sigue entero.
//
// Muchos planos no cortan el muro en las ventanas: lo dejan seguido y pintan
// encima una o varias líneas, en la capa de carpintería o en la de los propios
// muros. Al análisis le da igual (el muro cierra la estancia), pero el modelo 3D
// saldría con la fachada ciega. Aquí se buscan esas líneas y se devuelve el
// plano como si el muro estuviera cortado, con sus jambas y sus cierres: a
// partir de ahí son un hueco como los demás (`carpinteria.ts`).
//
// No cambia la medición: ni las estancias, ni los recorridos, ni los metros.

import type { PlanAnalysis } from "./analizar";
import type { Segment } from "./aplanar";
import type { Point2 } from "./dxf";
import type { FloorMap } from "./estancias";
import type { Closure } from "./huecos-declarados";

// ---------------------------------------------------------------------------
// Criterios de la herramienta
// ---------------------------------------------------------------------------

/** Una línea de carpintería más corta que esto (una jamba, un tope) no dice dónde hay una ventana. */
const MIN_LINE_M = 0.2;
/** Ni una ventana más estrecha que esto se dibuja. */
const MIN_WINDOW_M = 0.35;
/** Cada cuánto se mira, a lo largo de la línea, qué hay a cada lado. */
const SAMPLE_M = 0.05;
/** Un corte así de corto a lo largo de la línea (otra raya que la cruza) no parte la ventana. */
const BRIDGE_M = 0.15;
/** Grueso máximo del muro en el que puede ir. */
const MAX_WALL_M = 0.5;
/** Por debajo de este grueso, el muro está dibujado con una sola línea y no tiene jambas. */
const THIN_M = 0.03;
/** Dos hojas separadas menos que esto son de la misma ventana. */
const JOIN_M = 0.06;
/** Una línea que pasa por encima de varias ventanas separadas más que esto es de la fachada, no de una ventana. */
const APART_M = 0.3;
/** Dos líneas del muro a menos de esto son la misma cara. */
const SAME_FACE_M = 0.008;
/** Parte de la ventana que tiene que tener muro debajo para dar el muro por entero. */
const COVERED_SHARE = 0.9;
/** Lo que se puede salir la línea de las caras del muro. */
const LINE_SLACK_M = 0.012;
/** Una línea a más de esto de las dos caras va por dentro del muro. */
const INSIDE_M = 0.015;
/** Largo máximo de una ventana dibujada en la capa de los muros: una raya más larga es de la cámara de aire. */
const MAX_LOOSE_M = 3.5;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Muros y cierres de hueco con los que se levanta el modelo. */
export interface WallDrawing {
  walls: Segment[];
  closures: Closure[];
  /** Cierres que son de una ventana dibujada encima del muro: ahí no hay ninguna puerta. */
  windows: ReadonlySet<Segment>;
}

/** Trozo de una línea de carpintería con una estancia a un lado y la calle al otro. */
interface Strip {
  origin: Point2;
  /** A lo largo de la línea. */
  u: Point2;
  /** A través, hacia la estancia. */
  n: Point2;
  start: number;
  end: number;
  room: number;
  /** Caras del muro, medidas a través desde la línea: la de la calle y la de la estancia. */
  low: number;
  high: number;
}

/** Trozo de una línea de carpintería con fachada, todavía sin saber qué muro tiene debajo. */
interface Run extends Omit<Strip, "low" | "high"> {
  /** A qué distancia de la línea empiezan la estancia y la calle. */
  inner: number;
  outer: number;
}

type Look = { kind: "room" | "outside" | "none"; at: number; room: number };

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

const alongOf = (strip: Pick<Strip, "origin" | "u">, point: Point2): number => (point.x - strip.origin.x) * strip.u.x + (point.y - strip.origin.y) * strip.u.y;
const acrossOf = (strip: Pick<Strip, "origin" | "n">, point: Point2): number => (point.x - strip.origin.x) * strip.n.x + (point.y - strip.origin.y) * strip.n.y;
const pointAt = (strip: Pick<Strip, "origin" | "u" | "n">, along: number, across: number): Point2 => ({
  x: strip.origin.x + strip.u.x * along + strip.n.x * across,
  y: strip.origin.y + strip.u.y * along + strip.n.y * across,
});

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1];

/** Lo primero que hay, estancia o calle, avanzando desde un punto de la línea. Una terraza cuenta como la calle. */
function lookFrom(floor: FloorMap, outdoors: ReadonlySet<number>, from: Point2, dx: number, dy: number): Look {
  const { grid, inside, roomIds } = floor;
  const step = grid.cell / 2;
  for (let at = 0; at <= MAX_WALL_M + 2 * grid.cell; at += step) {
    const ix = Math.floor((from.x + dx * at - grid.originX) / grid.cell);
    const iy = Math.floor((from.y + dy * at - grid.originY) / grid.cell);
    const cell = ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? iy * grid.nx + ix : -1;
    if (cell < 0 || inside[cell] === 0) return { kind: "outside", at, room: 0 };
    if (roomIds[cell] > 0) return { kind: outdoors.has(roomIds[cell]) ? "outside" : "room", at, room: roomIds[cell] };
  }
  return { kind: "none", at: 0, room: 0 };
}

/** Tramo de muro visto desde una línea: entre qué puntos la acompaña y a qué distancia va. */
function wallBeside(strip: Pick<Strip, "origin" | "u" | "n">, wall: Segment): { from: number; to: number; across: number } | null {
  const a = alongOf(strip, wall.a);
  const b = alongOf(strip, wall.b);
  const length = Math.abs(b - a);
  if (length < 0.005) return null;
  const [ca, cb] = [acrossOf(strip, wall.a), acrossOf(strip, wall.b)];
  if (Math.abs(ca - cb) > 0.02 * length + 0.002) return null;
  return { from: Math.min(a, b), to: Math.max(a, b), across: (ca + cb) / 2 };
}

/** Líneas de muro que acompañan a un tramo entre dos distancias, de la más baja a la más alta, y qué parte de él cubre cada una. */
function linesBeside(walls: Segment[], frame: Pick<Strip, "origin" | "u" | "n">, start: number, end: number, from: number, to: number): Array<{ across: number; share: number }> {
  const beside: Array<{ from: number; to: number; across: number }> = [];
  for (const wall of walls) {
    const item = wallBeside(frame, wall);
    if (item && item.to > start && item.from < end && item.across >= from && item.across <= to) beside.push(item);
  }
  beside.sort((p, q) => p.across - q.across);
  const lines: Array<{ across: number; share: number }> = [];
  for (let i = 0; i < beside.length; ) {
    let j = i + 1;
    while (j < beside.length && beside[j].across - beside[j - 1].across <= SAME_FACE_M) j++;
    // Largo que cubre esta línea, sin contar dos veces lo que se pisa.
    const pieces = beside.slice(i, j).sort((p, q) => p.from - q.from);
    let covered = 0;
    let reached = start;
    for (const piece of pieces) {
      covered += Math.max(0, Math.min(end, piece.to) - Math.max(reached, piece.from));
      reached = Math.max(reached, piece.to);
    }
    lines.push({ across: median(pieces.map((piece) => piece.across)), share: covered / (end - start) });
    i = j;
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Dónde hay una ventana
// ---------------------------------------------------------------------------

/** Trozos de una línea con la misma estancia a un lado y la calle al otro. */
function facadeRuns(floor: FloorMap, outdoors: ReadonlySet<number>, line: Segment): Run[] {
  const length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
  if (length < MIN_LINE_M) return [];
  let u = { x: (line.b.x - line.a.x) / length, y: (line.b.y - line.a.y) / length };
  // Lo que casi va con los ejes del plano va con ellos.
  if (Math.abs(u.x) > 0.99995) u = { x: Math.sign(u.x), y: 0 };
  else if (Math.abs(u.y) > 0.99995) u = { x: 0, y: Math.sign(u.y) };
  const left = { x: -u.y, y: u.x };
  const count = Math.max(4, Math.ceil(length / SAMPLE_M));
  const samples = Array.from({ length: count }, (_, i) => {
    const s = ((i + 0.5) / count) * length;
    const from = { x: line.a.x + u.x * s, y: line.a.y + u.y * s };
    const one = lookFrom(floor, outdoors, from, left.x, left.y);
    const other = lookFrom(floor, outdoors, from, -left.x, -left.y);
    if (one.kind === "room" && other.kind === "outside") return { side: 1, room: one.room, inner: one.at, outer: other.at };
    if (other.kind === "room" && one.kind === "outside") return { side: -1, room: other.room, inner: other.at, outer: one.at };
    return null;
  });
  const runs: Run[] = [];
  const bridge = Math.max(1, Math.round((BRIDGE_M / length) * count));
  let first = 0;
  while (first < count) {
    const head = samples[first];
    if (!head) {
      first++;
      continue;
    }
    const members = [head];
    let last = first;
    for (let i = first + 1; i < count && i - last <= bridge + 1; i++) {
      const next = samples[i];
      if (!next) continue;
      if (next.side !== head.side || next.room !== head.room) break;
      members.push(next);
      last = i;
    }
    // En las puntas de la línea puede estorbar otra raya: la ventana llega hasta donde llega su línea.
    const start = first <= bridge ? 0 : (first / count) * length;
    const end = last >= count - 1 - bridge ? length : ((last + 1) / count) * length;
    if (end - start >= MIN_LINE_M)
      runs.push({
        origin: line.a,
        u,
        n: { x: left.x * head.side, y: left.y * head.side },
        start,
        end,
        room: head.room,
        inner: median(members.map((item) => item.inner)),
        outer: median(members.map((item) => item.outer)),
      });
    first = last + 1;
  }
  return runs;
}

/**
 * Caras del muro que siguen enteras por debajo de un trozo de línea. Si debajo
 * no hay muro, la línea es una cristalera que cierra la estancia ella sola: van
 * por donde las jambas de los lados o, si no las hay, por la propia línea.
 * `null` si el muro está a medias: ahí ya hay otra cosa.
 */
function facesUnder(walls: Segment[], run: Run, cell: number): { low: number; high: number } | null {
  const slack = 2.5 * cell + 0.04;
  const lines = linesBeside(walls, run, run.start, run.end, -run.outer - slack, run.inner + slack);
  const faces = lines.filter((line) => line.share >= COVERED_SHARE).map((line) => line.across);
  const bare = lines.every((line) => line.share <= 1 - COVERED_SHARE);
  if (bare) return jambsBeside(walls, run) ?? { low: 0, high: 0 };
  if (faces.length === 0) return null;
  const [low, high] = [faces[0], faces[faces.length - 1]];
  // La línea va entre las dos caras (o encima de una) y no hay nada más entre ellas y la estancia o la calle.
  if (low > LINE_SLACK_M || high < -LINE_SLACK_M) return null;
  if (Math.abs(run.inner - high) > slack || Math.abs(run.outer + low) > slack) return null;
  return { low, high };
}

/** Grueso del muro en las dos puntas de una cristalera, según las jambas dibujadas a sus lados. */
function jambsBeside(walls: Segment[], run: Run): { low: number; high: number } | null {
  const sides = [run.start, run.end].map((end) => {
    let best: { low: number; high: number } | null = null;
    for (const wall of walls) {
      const [a, b] = [alongOf(run, wall.a), alongOf(run, wall.b)];
      if (Math.abs(a - end) > 0.03 || Math.abs(b - end) > 0.03) continue;
      const [low, high] = [acrossOf(run, wall.a), acrossOf(run, wall.b)].sort((p, q) => p - q);
      if (low > LINE_SLACK_M || high < -LINE_SLACK_M || high - low < THIN_M || high - low > MAX_WALL_M) continue;
      if (!best || high - low > best.high - best.low) best = { low, high };
    }
    return best;
  });
  const [first, second] = sides;
  if (!first || !second) return first ?? second;
  return { low: Math.max(first.low, second.low), high: Math.min(first.high, second.high) };
}

/** Lo que queda de un tramo al quitarle otro. */
function subtract(pieces: Array<[number, number]>, from: number, to: number): Array<[number, number]> {
  return pieces.flatMap(([a, b]): Array<[number, number]> => {
    if (to <= a || from >= b) return [[a, b]];
    return [
      [a, Math.min(b, from)] as [number, number],
      [Math.max(a, to), b] as [number, number],
    ].filter(([start, end]) => end > start);
  });
}

/** Si dos trozos van en el mismo muro y dan a la misma estancia, dónde cae el segundo visto desde el primero. */
function sameWall(first: Strip, second: Strip): { start: number; end: number } | null {
  if (first.room !== second.room || first.n.x * second.n.x + first.n.y * second.n.y < 0.9995) return null;
  const middle = pointAt(second, (second.start + second.end) / 2, (second.low + second.high) / 2);
  if (Math.abs(acrossOf(first, middle) - (first.low + first.high) / 2) > 0.03) return null;
  const ends = [alongOf(first, pointAt(second, second.start, 0)), alongOf(first, pointAt(second, second.end, 0))];
  return { start: Math.min(...ends), end: Math.max(...ends) };
}

/** `true` si un tramo va por dentro de un muro cuyas dos caras siguen enteras a sus lados. */
function insideWall(walls: Segment[], segment: Segment): boolean {
  const length = Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
  if (length < 1e-6) return false;
  const u = { x: (segment.b.x - segment.a.x) / length, y: (segment.b.y - segment.a.y) / length };
  const lines = linesBeside(walls, { origin: segment.a, u, n: { x: -u.y, y: u.x } }, 0, length, -MAX_WALL_M, MAX_WALL_M).filter((line) => line.share >= COVERED_SHARE);
  return lines.some((line) => line.across <= -INSIDE_M) && lines.some((line) => line.across >= INSIDE_M);
}

/**
 * Rayas sueltas de la capa de los muros que van por dentro de uno: en los planos
 * hechos con una sola capa, así se ven las ventanas. Sus puntas no siguen en
 * ninguna otra pared, como mucho en las rayitas de las jambas.
 */
function looseLines(walls: Segment[]): Segment[] {
  const size = 0.01;
  const key = (x: number, y: number) => `${x}|${y}`;
  const ends = new Map<string, Segment[]>();
  for (const wall of walls) {
    for (const end of [wall.a, wall.b]) {
      const at = key(Math.round(end.x / size), Math.round(end.y / size));
      const list = ends.get(at);
      if (list) list.push(wall);
      else ends.set(at, [wall]);
    }
  }
  const isLoose = (line: Segment, end: Point2): boolean => {
    const [ux, uy] = [line.b.x - line.a.x, line.b.y - line.a.y];
    const [ix, iy] = [Math.round(end.x / size), Math.round(end.y / size)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of ends.get(key(ix + dx, iy + dy)) ?? []) {
          if (other === line) continue;
          const [ox, oy] = [other.b.x - other.a.x, other.b.y - other.a.y];
          const length = Math.hypot(ox, oy);
          const jamb = length <= MAX_WALL_M && Math.abs(ox * ux + oy * uy) <= 0.05 * length * Math.hypot(ux, uy);
          if (!jamb) return false;
        }
      }
    }
    return true;
  };
  return walls.filter((wall) => {
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    return length >= MIN_WINDOW_M && length <= MAX_LOOSE_M && isLoose(wall, wall.a) && isLoose(wall, wall.b) && insideWall(walls, wall);
  });
}

function drawnWindows(floor: FloorMap, walls: Segment[], lines: Segment[], closures: Segment[], outdoors: ReadonlySet<number>): Strip[] {
  const strips: Strip[] = [];
  for (const line of lines) {
    for (const run of facadeRuns(floor, outdoors, line)) {
      const faces = facesUnder(walls, run, floor.grid.cell);
      if (faces) strips.push({ origin: run.origin, u: run.u, n: run.n, start: run.start, end: run.end, room: run.room, ...faces });
    }
  }

  // Una línea que sigue por encima de varias ventanas es de la fachada (una moldura, el vierteaguas corrido).
  const own = strips.filter((strip) => {
    const length = strip.end - strip.start;
    const inside: Array<{ start: number; end: number }> = [];
    for (const other of strips) {
      if (other === strip || other.end - other.start > 0.8 * length) continue;
      const at = sameWall(strip, other);
      if (at && at.end > strip.start && at.start < strip.end) inside.push(at);
    }
    inside.sort((p, q) => p.start - q.start);
    let reached = -Infinity;
    let groups = 0;
    for (const item of inside) {
      if (item.start - reached > APART_M) groups++;
      reached = Math.max(reached, item.end);
    }
    return groups < 2;
  });

  // Las líneas de una misma ventana (caras, marco, hojas) se juntan en una.
  const windows: Strip[] = [];
  for (const strip of own.sort((p, q) => q.end - q.start - (p.end - p.start))) {
    let home = { ...strip };
    for (let i = windows.length - 1; i >= 0; i--) {
      const at = sameWall(windows[i], home);
      if (!at || at.start - windows[i].end > JOIN_M || windows[i].start - at.end > JOIN_M) continue;
      home = { ...windows[i], start: Math.min(windows[i].start, at.start), end: Math.max(windows[i].end, at.end) };
      windows.splice(i, 1);
    }
    windows.push(home);
  }

  // Donde ya hay un hueco (una puerta, un corte del muro) manda ese hueco.
  return windows.flatMap((strip) => {
    let pieces: Array<[number, number]> = [[strip.start, strip.end]];
    for (const closure of closures) {
      const item = wallBeside(strip, closure);
      if (item && item.across > strip.low - 0.06 && item.across < strip.high + 0.06) pieces = subtract(pieces, item.from - 0.05, item.to + 0.05);
    }
    return pieces.filter(([start, end]) => end - start >= MIN_WINDOW_M).map(([start, end]) => ({ ...strip, start, end }));
  });
}

// ---------------------------------------------------------------------------
// El muro cortado
// ---------------------------------------------------------------------------

/**
 * Muros y cierres de la planta, con el muro cortado en las ventanas que se
 * dibujaron encima. `outdoors` son las estancias al aire libre: una ventana que
 * da a una terraza también es de fachada.
 */
export function openDrawnWindows(analysis: Pick<PlanAnalysis, "floor" | "geometry">, outdoors: ReadonlySet<number>): WallDrawing {
  const { walls, openings } = analysis.geometry;
  // Si el archivo dice dónde están sus huecos, no hay ninguno más que buscar.
  if (analysis.geometry.closures.some((closure) => closure.declared)) return { walls, closures: analysis.geometry.closures, windows: new Set() };
  const loose = looseLines(walls);
  // De la punta de una raya suelta a la de otra, o a la esquina, el análisis ve huecos que no lo son: el muro sigue a los dos lados.
  const tips = loose.flatMap((line) => [line.a, line.b]);
  const isTip = (point: Point2): boolean => tips.some((tip) => Math.hypot(tip.x - point.x, tip.y - point.y) < INSIDE_M);
  const closures = analysis.geometry.closures.filter((closure) => !isTip(closure.a) && !isTip(closure.b));
  const drawn = drawnWindows(analysis.floor, walls, [...openings, ...loose], closures, outdoors);
  let cut = walls;
  const jambs: Segment[] = [];
  const closed: Segment[] = [];
  for (const strip of drawn) {
    const { start, end, low, high } = strip;
    cut = cut.flatMap((wall) => {
      const item = wallBeside(strip, wall);
      if (!item) {
        // Rayado del muro o cualquier otra raya que se quede dentro de la ventana.
        const within = [wall.a, wall.b].every((point) => {
          const [s, c] = [alongOf(strip, point), acrossOf(strip, point)];
          return s > start - 0.005 && s < end + 0.005 && c > low - 0.005 && c < high + 0.005;
        });
        return within ? [] : [wall];
      }
      if (item.across < low - LINE_SLACK_M || item.across > high + LINE_SLACK_M || item.to <= start || item.from >= end) return [wall];
      const [from, to] = [alongOf(strip, wall.a), alongOf(strip, wall.b)];
      const at = (along: number): Point2 => {
        const t = (along - from) / (to - from);
        return { x: wall.a.x + (wall.b.x - wall.a.x) * t, y: wall.a.y + (wall.b.y - wall.a.y) * t };
      };
      const pieces: Segment[] = [];
      const ahead = to > from;
      if (item.from < start - 1e-6) pieces.push(ahead ? { a: wall.a, b: at(start) } : { a: at(start), b: wall.b });
      if (item.to > end + 1e-6) pieces.push(ahead ? { a: at(end), b: wall.b } : { a: wall.a, b: at(end) });
      return pieces;
    });
    closed.push({ a: pointAt(strip, start, high), b: pointAt(strip, end, high) });
    if (high - low < THIN_M) continue;
    closed.push({ a: pointAt(strip, start, low), b: pointAt(strip, end, low) });
    for (const along of [start, end]) jambs.push({ a: pointAt(strip, along, low), b: pointAt(strip, along, high) });
  }
  return { walls: [...cut, ...jambs], closures: [...closures, ...closed], windows: new Set(closed) };
}
