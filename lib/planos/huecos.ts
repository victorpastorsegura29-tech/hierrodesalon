// Detectar los huecos de paso (puertas y ventanas sin dibujar) en los muros.
//
// Para separar las estancias hace falta «cerrar» cada puerta con una línea
// imaginaria: si no, el salón, el pasillo y los dormitorios se comunican por
// los huecos y cuentan como una sola estancia.
//
// Se reconocen tres formas de dibujar un hueco:
//   1. Muro de doble línea que termina en una «jamba» (la rayita corta que
//      une las dos caras del muro). Si enfrente hay otra jamba o una pared a
//      una distancia de puerta o ventana, se cierra el hueco.
//   2. Muro de una sola línea que se interrumpe: dos extremos sueltos, uno
//      frente al otro, o un extremo suelto frente a una pared.
//   3. Hueco de pared a pared: no queda ni jamba ni extremo suelto, solo las
//      dos esquinas de las paredes laterales, una frente a otra.
//
// Todas las distancias de este archivo son criterios de la herramienta.

import type { Point2 } from "./dxf";
import type { Segment } from "./aplanar";

export interface OpeningOptions {
  /** Ancho mínimo de un hueco, en metros. Por debajo se considera un fallo de dibujo. */
  minWidthM: number;
  /** Ancho máximo de un hueco entre dos extremos de muro enfrentados (ventanales). */
  maxFacingWidthM: number;
  /**
   * Ancho máximo de un hueco claro entre un extremo de muro y una pared
   * perpendicular (puertas). Por encima, y hasta `maxFacingWidthM`, es dudoso.
   */
  maxSideWidthM: number;
  /** Grosor máximo de un muro, en metros (longitud máxima de una jamba). */
  maxWallThicknessM: number;
}

export const DEFAULT_OPENING_OPTIONS: OpeningOptions = {
  minWidthM: 0.5,
  maxFacingWidthM: 3,
  maxSideWidthM: 1.25,
  maxWallThicknessM: 0.6,
};

/** Un hueco de paso encontrado en los muros. */
export interface WallOpening {
  /** Líneas imaginarias que lo cierran (una por cada cara del muro). */
  lines: Segment[];
  /**
   * `true` si no está claro que sea un hueco: los «extremos de muro» que lo
   * forman sobresalen muy poco de la pared, como un pilar adosado, o va de un
   * extremo de muro a una pared lejana. Quien llama decide si lo acepta (por
   * ejemplo, si separa dos estancias con rótulo).
   */
  weak: boolean;
  /** `true` si va de un extremo de muro a otro; `false` si va de un extremo a una pared. */
  facing: boolean;
  /** Ancho del hueco, en metros. */
  widthM: number;
  /** `true` si arranca de un extremo de muro claro (y es dudoso solo por ancho o por lo que tiene enfrente). */
  fromWallEnd: boolean;
  /**
   * Lo claro que es, de más a menos (para decidir en qué orden se prueban los dudosos):
   *  0. arranca de un extremo de muro de verdad (también el de un muro que cruza
   *     una pared y asoma poco por el otro lado);
   *  1. arranca de un saliente corto (podría ser un pilar adosado), pero queda
   *     en línea con un muro que sigue al otro lado del hueco;
   *  2. arranca de la punta que deja en una esquina otro hueco pegado a ella;
   *  3. va de esquina a esquina, sin jambas (un hueco de pared a pared, o la boca de un patio);
   *  4. cruza de un saliente a una pared cualquiera (lo típico de un pilar adosado).
   */
  rank: number;
}

/**
 * Un extremo de muro que sobresale menos que esto de la pared de la que nace
 * puede ser un pilar adosado y no el arranque de un tabique (criterio de la herramienta).
 */
const WEAK_DEPTH_M = 0.35;
/** Lado máximo de un pilar: un rectángulo suelto más corto que esto puede ser un pilar. */
const PILLAR_MAX_M = 0.65;

/** Dos puntos a menos de esto se consideran el mismo (1 cm). */
const SNAP = 0.01;
const MIN_JAMB = 0.03;
const MIN_FREE_WALL = 0.25;
/** Holgura para comparar medidas que pueden coincidir justo con un límite (1 mm). */
const EPSILON = 0.001;
/** Dos caras de muro están en línea si se desvían menos que esto (criterio de la herramienta). */
const FLUSH_TOLERANCE_M = 0.012;

function sub(a: Point2, b: Point2): Point2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function dot(a: Point2, b: Point2): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point2, b: Point2): number {
  return a.x * b.y - a.y * b.x;
}

function length(a: Point2): number {
  return Math.hypot(a.x, a.y);
}

function unit(a: Point2): Point2 {
  const size = length(a) || 1;
  return { x: a.x / size, y: a.y / size };
}

function distance(a: Point2, b: Point2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Distancia de un punto a un tramo. */
function distanceToSegment(point: Point2, segment: Segment): number {
  const direction = sub(segment.b, segment.a);
  const squared = dot(direction, direction);
  if (squared === 0) return distance(point, segment.a);
  const t = Math.max(0, Math.min(1, dot(sub(point, segment.a), direction) / squared));
  return distance(point, { x: segment.a.x + direction.x * t, y: segment.a.y + direction.y * t });
}

/**
 * Distancia desde `origin`, avanzando en la dirección `direction` (de longitud 1),
 * hasta cruzar el tramo. `null` si no lo cruza. Los tramos paralelos al rayo no cuentan.
 */
function rayHit(origin: Point2, direction: Point2, segment: Segment): number | null {
  const edge = sub(segment.b, segment.a);
  const denominator = cross(direction, edge);
  if (Math.abs(denominator) < 1e-9 * (length(edge) || 1)) return null;
  const toStart = sub(segment.a, origin);
  // Un tramo que va por encima del propio rayo tampoco cuenta. En un plano
  // girado las coordenadas traen decimales de más y el tramo deja de ser
  // paralelo exacto: sin esto, el cruce saldría en un punto cualquiera.
  if (Math.abs(cross(direction, toStart)) <= SNAP && Math.abs(cross(direction, sub(segment.b, origin))) <= SNAP) return null;
  const t = cross(toStart, edge) / denominator;
  const s = cross(toStart, direction) / denominator;
  // Un margen de 1 cm en los extremos del tramo: las esquinas también cuentan.
  const slack = SNAP / (length(edge) || 1);
  if (t < 0 || s < -slack || s > 1 + slack) return null;
  return t;
}

interface WallEnd {
  /** Tramo del que sale (índice en la lista de muros). */
  segment: number;
  /** Extremos de la jamba, o el mismo punto dos veces si es un extremo suelto. */
  a: Point2;
  b: Point2;
  /** Dirección hacia fuera del muro (de longitud 1). */
  outward: Point2;
  /** Tramos pegados al extremo (las caras del muro), que el rayo debe ignorar. */
  attached: number[];
  kind: "jamb" | "free";
  /**
   * Lado de un rectángulo suelto y pequeño (un pilar, o el trocito de muro que
   * queda entre dos huecos): por sí solo no se sabe si es un extremo de muro.
   */
  isolated: boolean;
  /** Cuánto muro hay detrás del extremo, en metros (lo que sobresale de la pared de la que nace). */
  depth: number;
  /**
   * Sobresale poco, pero al otro lado de la pared de la que nace el muro sigue
   * en la misma línea: es el arranque de un muro que cruza, no un pilar adosado.
   */
  through: boolean;
  /**
   * Punta de esquina: en una de sus puntas arranca, de lado, otro hueco. Pasa
   * cuando una puerta o ventana va pegada a la esquina: el muro perpendicular se
   * queda sin el otro para rematar y parece un extremo de muro sin serlo.
   */
  cornerTip: boolean;
  /**
   * Como `cornerTip`, pero el hueco que arranca de lado en su punta es uno
   * dudoso (sale de un saliente corto, del mismo grosor que este muro): no se
   * sabe todavía si es una punta. Guarda el ancho de ese hueco (del más
   * estrecho, si hay varios), o `null`.
   */
  besideDoubtful: number | null;
}

/** Índice espacial sencillo de los extremos de los tramos. */
class EndpointIndex {
  private readonly cells = new Map<string, Array<{ segment: number; end: 0 | 1 }>>();

  constructor(private readonly walls: Segment[]) {
    walls.forEach((wall, segment) => {
      this.add(wall.a, segment, 0);
      this.add(wall.b, segment, 1);
    });
  }

  private key(x: number, y: number): string {
    return `${Math.floor(x / (SNAP * 4))}:${Math.floor(y / (SNAP * 4))}`;
  }

  private add(point: Point2, segment: number, end: 0 | 1) {
    const key = this.key(point.x, point.y);
    const list = this.cells.get(key);
    if (list) list.push({ segment, end });
    else this.cells.set(key, [{ segment, end }]);
  }

  /** Extremos de otros tramos que coinciden con `point`. */
  near(point: Point2, exclude: number): Array<{ segment: number; end: 0 | 1 }> {
    const found: Array<{ segment: number; end: 0 | 1 }> = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(point.x + dx * SNAP * 4, point.y + dy * SNAP * 4));
        if (!list) continue;
        for (const entry of list) {
          if (entry.segment === exclude) continue;
          const wall = this.walls[entry.segment];
          if (distance(point, entry.end === 0 ? wall.a : wall.b) <= SNAP) found.push(entry);
        }
      }
    }
    return found;
  }
}

/** Rejilla gruesa para encontrar rápido los tramos cercanos a un punto o a un rayo. */
class SegmentGrid {
  private readonly cells = new Map<string, number[]>();

  constructor(
    private readonly walls: Segment[],
    private readonly size: number,
  ) {
    walls.forEach((wall, index) => {
      const [left, right] = wall.a.x <= wall.b.x ? [wall.a, wall.b] : [wall.b, wall.a];
      const x0 = Math.floor(left.x / size);
      const x1 = Math.floor(right.x / size);
      const y0 = Math.floor(Math.min(wall.a.y, wall.b.y) / size);
      const y1 = Math.floor(Math.max(wall.a.y, wall.b.y) / size);
      const slope = (right.y - left.y) / (right.x - left.x);
      for (let x = x0; x <= x1; x++) {
        // En cada columna, solo las casillas por las que pasa el tramo: con todo
        // su recuadro, una línea larga en diagonal llenaría la memoria.
        let from = y0;
        let to = y1;
        if (x0 !== x1 && y0 !== y1) {
          const enter = left.y + slope * (Math.max(left.x, x * size) - left.x);
          const leave = left.y + slope * (Math.min(right.x, (x + 1) * size) - left.x);
          from = Math.max(y0, Math.floor((Math.min(enter, leave) - SNAP) / size));
          to = Math.min(y1, Math.floor((Math.max(enter, leave) + SNAP) / size));
        }
        for (let y = from; y <= to; y++) {
          const key = `${x}:${y}`;
          const list = this.cells.get(key);
          if (list) list.push(index);
          else this.cells.set(key, [index]);
        }
      }
    });
  }

  /** Tramos que pasan por las casillas del rectángulo dado. */
  query(minX: number, minY: number, maxX: number, maxY: number): number[] {
    const found = new Set<number>();
    for (let x = Math.floor(minX / this.size); x <= Math.floor(maxX / this.size); x++) {
      for (let y = Math.floor(minY / this.size); y <= Math.floor(maxY / this.size); y++) {
        const list = this.cells.get(`${x}:${y}`);
        if (list) for (const index of list) found.add(index);
      }
    }
    return [...found];
  }
}

/**
 * Busca los huecos de paso de los muros y devuelve las líneas que los cierran.
 * `walls` son los tramos de muro, en metros.
 */
export function findOpeningClosures(walls: Segment[], options: OpeningOptions = DEFAULT_OPENING_OPTIONS): Segment[] {
  return findWallOpenings(walls, options).flatMap((opening) => opening.lines);
}

/** Busca los huecos de paso de los muros, uno a uno. `walls` son los tramos de muro, en metros. */
export function findWallOpenings(walls: Segment[], options: OpeningOptions = DEFAULT_OPENING_OPTIONS): WallOpening[] {
  const usable = walls.filter((wall) => distance(wall.a, wall.b) > 1e-6);
  if (usable.length === 0) return [];
  const endpoints = new EndpointIndex(usable);
  const grid = new SegmentGrid(usable, 1);
  const reach = options.maxFacingWidthM + 0.1;

  /** `true` si `point` cae sobre el interior de otro tramo (unión en T). */
  const touchesAnother = (point: Point2, exclude: number): boolean => {
    for (const index of grid.query(point.x - SNAP, point.y - SNAP, point.x + SNAP, point.y + SNAP)) {
      if (index === exclude) continue;
      if (distanceToSegment(point, usable[index]) <= SNAP) return true;
    }
    return false;
  };

  /** Primer muro que encuentra un rayo, ignorando los tramos de `ignore`. */
  const castRay = (origin: Point2, direction: Point2, ignore: ReadonlySet<number>): { distance: number; segment: number } | null => {
    const tip = { x: origin.x + direction.x * reach, y: origin.y + direction.y * reach };
    let best: { distance: number; segment: number } | null = null;
    const candidates = grid.query(
      Math.min(origin.x, tip.x) - SNAP,
      Math.min(origin.y, tip.y) - SNAP,
      Math.max(origin.x, tip.x) + SNAP,
      Math.max(origin.y, tip.y) + SNAP,
    );
    for (const index of candidates) {
      if (ignore.has(index)) continue;
      const hit = rayHit(origin, direction, usable[index]);
      if (hit === null || hit > reach) continue;
      if (!best || hit < best.distance) best = { distance: hit, segment: index };
    }
    return best;
  };

  type Entry = { segment: number; end: 0 | 1 };
  const nearEnd = (entry: Entry): Point2 => (entry.end === 0 ? usable[entry.segment].a : usable[entry.segment].b);
  const farEnd = (entry: Entry): Point2 => (entry.end === 0 ? usable[entry.segment].b : usable[entry.segment].a);
  const directionOf = (entry: Entry): Point2 => unit(sub(farEnd(entry), nearEnd(entry)));

  interface FaceRun {
    /** Longitud recorrida en línea recta. */
    length: number;
    /** Punto donde la cara deja de seguir recta. */
    tip: Point2;
    /** Último tramo de la cara. */
    last: Entry;
    /** Todos los tramos de la cara. */
    chain: number[];
  }
  /**
   * Sigue una cara del muro mientras continúe en línea recta (una cara puede
   * estar dibujada en varios trozos), hasta recorrer `limit` metros.
   */
  const followFace = (entry: Entry, limit: number): FaceRun => {
    const direction = directionOf(entry);
    const chain = [entry.segment];
    let last = entry;
    let total = distance(nearEnd(entry), farEnd(entry));
    for (let step = 0; step < 12 && total < limit * 1.05; step++) {
      const next = endpoints
        .near(farEnd(last), last.segment)
        .find((candidate) => !chain.includes(candidate.segment) && dot(directionOf(candidate), direction) > 0.99);
      if (!next) break;
      chain.push(next.segment);
      total += distance(nearEnd(next), farEnd(next));
      last = next;
    }
    return { length: total, tip: farEnd(last), last, chain };
  };

  /**
   * Grosor del muro que sigue por detrás de una esquina (`point`), en línea con
   * un hueco: lo que hay desde su cara `behind` hasta la otra, mirando hacia
   * `back`. `measured` es `false` si la esquina es la punta de un muro
   * (entonces solo se conoce el grosor de la pared lateral).
   */
  const wallThicknessAt = (point: Point2, back: Point2, behind: Entry): { value: number; measured: boolean } | null => {
    const limit = options.maxWallThicknessM + 0.3;
    const run = followFace(behind, limit);
    const along = directionOf(behind);
    const turn = endpoints.near(run.tip, run.last.segment).find((entry) => dot(directionOf(entry), back) > 0.9);
    if (turn && run.length <= options.maxWallThicknessM + EPSILON) {
      // Si lo que gira es corto y vuelve hacia la esquina, el muro de detrás es un
      // resto corto rematado por la jamba de otro hueco: esa jamba da su grosor.
      const cap = followFace(turn, options.maxWallThicknessM);
      const comesBack = endpoints.near(cap.tip, cap.last.segment).some((entry) => dot(directionOf(entry), along) < -0.9);
      if (cap.length <= options.maxWallThicknessM + EPSILON && comesBack) return { value: cap.length, measured: true };
      return { value: run.length, measured: false };
    }
    const ignore = new Set<number>(run.chain);
    let best: number | null = null;
    for (let offset = 0.05; offset <= Math.min(run.length, limit) + EPSILON; offset += 0.05) {
      const origin = { x: point.x + along.x * offset, y: point.y + along.y * offset };
      const hit = castRay(origin, back, ignore);
      if (!hit || hit.distance < MIN_JAMB - EPSILON || hit.distance > options.maxWallThicknessM + EPSILON) continue;
      if (best === null || hit.distance < best) best = hit.distance;
    }
    return best === null ? null : { value: best, measured: true };
  };

  /**
   * ¿Hay un muro que sigue justo al otro lado de la pared que empieza en `point`?
   * Se cruza la pared en la dirección `direction` (como mucho, un grosor de muro)
   * y se mira si en el punto de salida arranca un tramo en esa misma dirección.
   * Devuelve esa cara del muro que sigue, o `null` si no hay.
   */
  const wallBeyond = (point: Point2, direction: Point2, ignore: ReadonlySet<number>): Entry | null => {
    const start = { x: point.x + direction.x * 0.015, y: point.y + direction.y * 0.015 };
    const far = castRay(start, direction, ignore);
    if (!far || far.distance > options.maxWallThicknessM + EPSILON) return null;
    const farPoint = { x: start.x + direction.x * far.distance, y: start.y + direction.y * far.distance };
    return endpoints.near(farPoint, far.segment).find((candidate) => dot(directionOf(candidate), direction) > 0.9) ?? null;
  };

  // ----- 1. Extremos de muro: jambas y extremos sueltos -----
  const ends: WallEnd[] = [];

  usable.forEach((wall, index) => {
    const size = distance(wall.a, wall.b);
    const along = unit(sub(wall.b, wall.a));
    const atA = endpoints.near(wall.a, index);
    const atB = endpoints.near(wall.b, index);

    // Jamba: tramo corto con una cara del muro en cada extremo, las dos hacia el mismo lado.
    if (size >= MIN_JAMB - EPSILON && size <= options.maxWallThicknessM + EPSILON && atA.length > 0 && atB.length > 0) {
      for (const entryA of atA) {
        const directionA = directionOf(entryA);
        // La cara debe ser (casi) perpendicular a la jamba.
        if (Math.abs(dot(directionA, along)) > 0.35) continue;
        const entryB = atB.find((candidate) => {
          const directionB = directionOf(candidate);
          return Math.abs(dot(directionB, along)) <= 0.35 && dot(directionB, directionA) > 0.9;
        });
        if (!entryB) continue;
        // Si en algún extremo sale además un tramo hacia fuera, el muro sigue: no es un final.
        const continues = [...atA, ...atB].some((entry) => dot(directionOf(entry), directionA) < -0.9);
        if (continues) continue;

        // Detrás de una jamba hay muro: las dos caras siguen hacia atrás. Se mira
        // qué hace cada cara si se acaba antes de recorrer un grosor de muro:
        //  - si gira hacia fuera, o muere contra otro muro, es una puerta pegada a una esquina;
        //  - si gira hacia dentro y llega hasta la otra cara, es un rectángulo suelto (pilar o machón);
        //  - si gira hacia dentro y se queda a medias, el «muro» de detrás es más
        //    estrecho que la supuesta jamba: en realidad es la cara larga de un
        //    machón (el trozo de muro entre una ventana y una esquina).
        const reach = Math.max(size, PILLAR_MAX_M);
        const runA = followFace(entryA, reach);
        const runB = followFace(entryB, reach);
        const inspect = (run: FaceRun, other: FaceRun, inward: Point2): "open" | "closed" | "step" => {
          const turn = endpoints.near(run.tip, run.last.segment).find((candidate) => dot(directionOf(candidate), inward) > 0.9);
          if (!turn) return "open";
          const back = followFace(turn, size);
          if (other.chain.some((segment) => distanceToSegment(back.tip, usable[segment]) <= SNAP)) return "closed";
          return back.length < size - SNAP ? "step" : "open";
        };
        const backA = runA.length <= reach + EPSILON ? inspect(runA, runB, along) : "open";
        const backB = runB.length <= reach + EPSILON ? inspect(runB, runA, { x: -along.x, y: -along.y }) : "open";
        if ((backA === "step" && runA.length < size - EPSILON) || (backB === "step" && runB.length < size - EPSILON)) continue;
        const isolated = backA === "closed" || backB === "closed";
        const depth = Math.max(runA.length, runB.length);
        const attached = [...runA.chain, ...runB.chain];
        // Un saliente corto puede ser un pilar adosado... o lo poco que se ve de un
        // muro que cruza la pared y sigue por el otro lado.
        const through =
          !isolated &&
          depth < WEAK_DEPTH_M - EPSILON &&
          [runA, runB].some((run) => wallBeyond(run.tip, directionA, new Set<number>([index, ...attached])) !== null);
        ends.push({
          segment: index,
          a: wall.a,
          b: wall.b,
          outward: { x: -directionA.x, y: -directionA.y },
          attached,
          kind: "jamb",
          isolated,
          depth,
          through,
          cornerTip: false,
          besideDoubtful: null,
        });
        break;
      }
    }

    // Extremo suelto de un muro de una sola línea. Una rayita aislada (suelta
    // por las dos puntas) puede ser el trocito de esquina que queda entre una
    // puerta y una ventana, o un resto de dibujo: cuenta, pero como dudosa.
    const freeA = atA.length === 0 && !touchesAnother(wall.a, index);
    const freeB = atB.length === 0 && !touchesAnother(wall.b, index);
    const tick = size < MIN_FREE_WALL - EPSILON && freeA && freeB;
    if (size >= MIN_JAMB - EPSILON) {
      const depth = tick ? size : Infinity;
      if (freeA) ends.push({ segment: index, a: wall.a, b: wall.a, outward: { x: -along.x, y: -along.y }, attached: [], kind: "free", isolated: false, depth, through: false, cornerTip: false, besideDoubtful: null });
      if (freeB) ends.push({ segment: index, a: wall.b, b: wall.b, outward: along, attached: [], kind: "free", isolated: false, depth, through: false, cornerTip: false, besideDoubtful: null });
    }
  });

  // ----- 2. Emparejar extremos enfrentados -----
  /** Un hueco a medio decidir: falta saber si sus extremos son puntas de esquina. */
  interface Draft {
    lines: Segment[];
    facing: boolean;
    widthM: number;
    /** Extremos de muro de los que arranca (índices en `ends`). */
    sources: number[];
    /** Dudoso por sí mismo: demasiado ancho o con algo endeble enfrente. */
    doubtful: boolean;
    /** Queda en línea con un muro que sigue al otro lado del hueco. */
    inline: boolean;
    /** Sale de la cara larga de un machón, recortada al grosor del muro que sigue. */
    trimmed: boolean;
  }
  const drafts: Draft[] = [];
  /** Extremo del que no se sabe si es un muro o un pilar. */
  const isSoft = (end: WallEnd): boolean => end.isolated || end.cornerTip || end.depth < WEAK_DEPTH_M - EPSILON;
  const used = new Set<number>();
  const endsBySegment = new Map<number, number[]>();
  ends.forEach((end, index) => {
    const list = endsBySegment.get(end.segment);
    if (list) list.push(index);
    else endsBySegment.set(end.segment, [index]);
  });

  const middle = (end: WallEnd): Point2 => ({ x: (end.a.x + end.b.x) / 2, y: (end.a.y + end.b.y) / 2 });
  const width = (end: WallEnd): number => distance(end.a, end.b);

  interface Pairing {
    first: number;
    second: number;
    gap: number;
  }
  const pairings: Pairing[] = [];

  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const first = ends[i];
      const second = ends[j];
      if (first.segment === second.segment) continue;
      // Tienen que mirarse: direcciones opuestas.
      if (dot(first.outward, second.outward) > -0.95) continue;
      const between = sub(middle(second), middle(first));
      const gap = dot(between, first.outward);
      if (gap < options.minWidthM - EPSILON || gap > options.maxFacingWidthM + EPSILON) continue;
      // Alineados: el desvío lateral no puede superar la mitad del grosor mayor (o 5 cm en muros de una línea).
      const lateral = Math.abs(cross(between, first.outward));
      if (lateral > Math.max(0.05, Math.max(width(first), width(second)) / 2)) continue;
      // Grosores parecidos: es el mismo muro a los dos lados del hueco.
      if (Math.abs(width(first) - width(second)) > Math.max(0.03, 0.25 * Math.max(width(first), width(second)))) continue;
      pairings.push({ first: i, second: j, gap });
    }
  }
  // Primero los huecos más estrechos: cada extremo se usa una sola vez.
  pairings.sort((a, b) => a.gap - b.gap);

  for (const pairing of pairings) {
    if (used.has(pairing.first) || used.has(pairing.second)) continue;
    const first = ends[pairing.first];
    const second = ends[pairing.second];
    // No puede haber otro muro en medio.
    const ignore = new Set<number>([first.segment, ...first.attached]);
    const hit = castRay(middle(first), first.outward, ignore);
    if (hit && hit.distance < pairing.gap - 0.03 && hit.segment !== second.segment && !second.attached.includes(hit.segment)) continue;

    used.add(pairing.first);
    used.add(pairing.second);
    const lines: Segment[] = [];
    if (first.kind === "free" && second.kind === "free") {
      lines.push({ a: first.a, b: second.a });
    } else if (first.kind === "jamb" && second.kind === "jamb") {
      // Dos jambas: desde las puntas de la más estrecha, recto hasta la otra. Si
      // se unieran punta con punta y los grosores no coinciden, las líneas
      // saldrían torcidas y le quitarían una cuña a la estancia.
      const [narrow, wide] = width(first) <= width(second) ? [first, second] : [second, first];
      for (const point of [narrow.a, narrow.b]) {
        const across = dot(sub(middle(wide), point), narrow.outward);
        lines.push({ a: point, b: { x: point.x + narrow.outward.x * across, y: point.y + narrow.outward.y * across } });
      }
    } else {
      // Se une cada punta de una jamba con la punta más cercana de la otra.
      const targets = [second.a, second.b];
      for (const point of first.kind === "jamb" ? [first.a, first.b] : [first.a]) {
        const target = distance(point, targets[0]) <= distance(point, targets[1]) ? targets[0] : targets[1];
        lines.push({ a: point, b: target });
      }
      if (first.kind === "free") lines.push({ a: first.a, b: distance(first.a, second.a) > distance(first.a, second.b) ? second.a : second.b });
    }
    // Las dos jambas de un hueco son del mismo muro: al menos una cara coincide.
    // Dos salientes enfrentados pero desplazados (ninguna cara en línea) son, más
    // bien, dos pilares adosados a paredes opuestas. Solo cambia el orden cuando
    // los dos extremos son dudosos.
    const lateralOf = (point: Point2): number => cross(sub(point, first.a), first.outward);
    const flush =
      first.kind !== "jamb" ||
      second.kind !== "jamb" ||
      [first.a, first.b].some((p) => [second.a, second.b].some((q) => Math.abs(lateralOf(p) - lateralOf(q)) <= FLUSH_TOLERANCE_M));
    drafts.push({ lines, facing: true, widthM: pairing.gap, sources: [pairing.first, pairing.second], doubtful: false, inline: flush, trimmed: false });
  }

  // ----- 3. Extremos frente a una pared (puerta en esquina o en T) -----
  /** Tramos que son la jamba de algún extremo de muro. */
  const jambSegments = new Set<number>(ends.filter((end) => end.kind === "jamb").map((end) => end.segment));
  ends.forEach((end, index) => {
    if (used.has(index)) return;
    const ignore = new Set<number>([end.segment, ...end.attached]);
    type Hit = ReturnType<typeof castRay>;
    /** Las dos puntas dan contra algo, a la misma distancia y a un ancho de hueco razonable. */
    const fitsOpening = (found: Hit[]): boolean => {
      if (found.some((hit) => hit === null)) return false;
      const reached = found.map((hit) => hit!.distance);
      const low = Math.min(...reached);
      const high = Math.max(...reached);
      return low >= options.minWidthM - EPSILON && high <= options.maxFacingWidthM + EPSILON && high - low <= 0.05;
    };
    /** Dónde da cada rayo. */
    const reachedBy = (from: Point2[], found: Hit[]): Point2[] =>
      found.map((hit, position) => ({
        x: from[position].x + end.outward.x * hit!.distance,
        y: from[position].y + end.outward.y * hit!.distance,
      }));
    // ¿El muro sigue al otro lado? Si un rayo da justo en una esquina de la que
    // sale otro tramo en su misma dirección, el hueco está en línea con un muro
    // (una ventana pegada a la esquina); si da en mitad de una pared, la cruza.
    const continuationOf = (found: Hit[], reached: Point2[]): Array<Entry | null> =>
      found.map((hit, position): Entry | null => {
        const target = usable[hit!.segment];
        for (const side of [0, 1] as const) {
          const corner = side === 0 ? target.a : target.b;
          if (distance(corner, reached[position]) > 2 * SNAP) continue;
          const entry = endpoints.near(corner, hit!.segment).find((candidate) => dot(directionOf(candidate), end.outward) > 0.9);
          if (entry) return entry;
        }
        return null;
      });
    // También está en línea si la pared de enfrente pasa de largo y, justo al
    // otro lado de ella, el muro continúa (un cruce en T): es el hueco de un
    // muro que llega hasta la pared, no el de un pilar puesto en cualquier sitio.
    const beyondOf = (found: Hit[], reached: Point2[]): Array<Entry | null> =>
      found.map((hit, position) => wallBeyond(reached[position], end.outward, new Set<number>([...ignore, hit!.segment])));
    // Si lo que sigue es la jamba de otro hueco (la pared de enfrente se acaba
    // justo ahí), solo cuenta cuando mide lo mismo que este extremo: los dos
    // forman la esquina de un muro del mismo grosor. Un pilar adosado, más ancho
    // o más estrecho, puede quedar a la altura de una jamba por casualidad.
    const fits = (entry: Entry, jamb: number): boolean =>
      end.kind !== "jamb" || !jambSegments.has(entry.segment) || Math.abs(distance(usable[entry.segment].a, usable[entry.segment].b) - jamb) <= 0.03;

    let origins = end.kind === "jamb" ? [end.a, end.b] : [end.a];
    let hits = origins.map((origin) => castRay(origin, end.outward, ignore));
    // La cara larga de un machón de esquina es más ancha que el muro: si a lo
    // ancho no encaja ningún hueco (una punta da contra la pared y la otra se
    // cuela por otro hueco), se prueba con el grosor del machón desde cada punta.
    // Si encaja desde las dos, vale la que tiene más líneas que siguen al otro
    // lado del hueco (la del lado de la fachada, que continúa el muro).
    let narrowed = false;
    if (!fitsOpening(hits) && end.kind === "jamb" && end.isolated && end.depth < width(end) - 0.03) {
      let bestScore = -1;
      for (const [from, to] of [
        [end.a, end.b],
        [end.b, end.a],
      ]) {
        const across = unit(sub(to, from));
        const attempt = [from, { x: from.x + across.x * end.depth, y: from.y + across.y * end.depth }];
        const found = attempt.map((origin) => castRay(origin, end.outward, ignore));
        if (!fitsOpening(found)) continue;
        const reached = reachedBy(attempt, found);
        const ahead = continuationOf(found, reached);
        const behind = beyondOf(found, reached);
        const score = attempt.filter((_, position) => (ahead[position] !== null && fits(ahead[position]!, end.depth)) || behind[position] !== null).length;
        if (score <= bestScore) continue;
        bestScore = score;
        origins = attempt;
        hits = found;
        narrowed = true;
      }
    }
    if (!fitsOpening(hits)) return;
    const jambWidth = origins.length > 1 ? distance(origins[0], origins[1]) : 0;
    const distances = hits.map((hit) => hit!.distance);
    const farthest = Math.max(...distances);
    // Hasta el ancho de una puerta se da por bueno. Más ancho puede ser una ventana
    // pegada a la esquina o un tabique que simplemente no llega a la pared: es dudoso.
    const wide = farthest > options.maxSideWidthM + EPSILON;
    // Lo que hay enfrente tiene que ser una pared atravesada, no un muro en diagonal.
    const perpendicular = hits.every((hit) => {
      const target = usable[hit!.segment];
      return Math.abs(dot(unit(sub(target.b, target.a)), end.outward)) < 0.35;
    });
    if (!perpendicular) return;
    // Con una jamba, las dos puntas dan contra algo a la misma distancia: enfrente
    // hay al menos un grosor de muro. Con un extremo suelto solo hay un rayo: si
    // lo de enfrente es una rayita, el hueco es dudoso.
    const flimsy = end.kind === "free" && hits.some((hit) => distance(usable[hit!.segment].a, usable[hit!.segment].b) <= options.maxWallThicknessM / 2 + EPSILON);
    const points = reachedBy(origins, hits);
    const continuation = continuationOf(hits, points);
    const beyond = beyondOf(hits, points);
    const inline = continuation.some((entry) => entry !== null && fits(entry, jambWidth)) || beyond.some((entry) => entry !== null);

    let lines: Segment[] = origins.map((origin, position) => ({ a: origin, b: points[position] }));
    let trimmed = narrowed;
    // La cara larga de un machón de esquina (el trozo de muro que queda entre dos
    // huecos pegados a la esquina) parece una jamba más gruesa que el muro. Si
    // al otro lado del hueco el muro que sigue es más fino, manda su grosor
    // (también si sigue por detrás de una pared que pasa de largo).
    // Solo en los machones sueltos: la jamba de un muro de verdad mide lo que mide.
    // Si se puede recortar desde las dos puntas (cada una tiene enfrente un muro
    // distinto), vale el recorte con más líneas que siguen al otro lado.
    if (end.kind === "jamb" && end.isolated && !narrowed) {
      const full = lines;
      let bestScore = -1;
      for (const position of [0, 1] as const) {
        const entry = continuation[position] ?? beyond[position];
        if (!entry) continue;
        const back = unit(sub(origins[1 - position], origins[position]));
        const size = wallThicknessAt(nearEnd(entry), back, entry);
        if (!size || size.value > width(end) - 0.03) continue;
        const start = { x: origins[position].x + back.x * size.value, y: origins[position].y + back.y * size.value };
        const pair = [origins[position], start];
        const found = pair.map((origin) => castRay(origin, end.outward, ignore));
        let score = 0;
        if (found.every((hit) => hit !== null)) {
          const reached = reachedBy(pair, found);
          const ahead = continuationOf(found, reached);
          const behind = beyondOf(found, reached);
          score = pair.filter((_, k) => (ahead[k] !== null && fits(ahead[k]!, size.value)) || behind[k] !== null).length;
        }
        if (score <= bestScore) continue;
        bestScore = score;
        lines = [full[position], { a: start, b: { x: start.x + end.outward.x * distances[position], y: start.y + end.outward.y * distances[position] } }];
        trimmed = true;
      }
    }
    used.add(index);
    drafts.push({ lines, facing: false, widthM: farthest, sources: [index], doubtful: wide || flimsy, inline, trimmed });
  });

  // ----- 4. Puntas de esquina -----
  // Un hueco pegado a una esquina deja al muro perpendicular terminando «en el
  // aire»: su punta parece un extremo de muro y, si hay otra pared enfrente a
  // menos de tres metros, parecería otro hueco. Se reconoce porque el primer
  // hueco arranca, de lado, justo en una de las puntas de ese extremo. Solo
  // cuentan los huecos que salen de un extremo de muro de verdad: el «cierre»
  // de un pilar adosado puede coincidir por casualidad con la jamba de una puerta.
  const isShallow = (end: WallEnd): boolean => end.isolated || (end.depth < WEAK_DEPTH_M - EPSILON && !end.through);
  const fromRealWall = drafts.map((draft) => draft.sources.some((index) => !isShallow(ends[index])));
  ends.forEach((end, index) => {
    // Un machón suelto (el trozo de muro que queda entre dos o tres huecos) no es
    // una punta: cualquiera de sus caras puede ser la jamba de un hueco.
    if (end.isolated) return;
    const startsBeside = (draft: Draft): boolean =>
      !draft.sources.includes(index) &&
      draft.lines.some((line) => {
        const touches = [line.a, line.b].some((point) => distance(point, end.a) <= SNAP || distance(point, end.b) <= SNAP);
        return touches && Math.abs(dot(unit(sub(line.b, line.a)), end.outward)) < 0.35;
      });
    end.cornerTip = drafts.some((draft, position) => fromRealWall[position] && startsBeside(draft));
    if (end.cornerTip) return;
    // Solo si ese hueco dudoso sale de un resto de muro del mismo grosor que
    // este extremo; el cierre de un pilar adosado, más ancho o más estrecho que
    // el muro, puede caer junto a la jamba de una ventana por casualidad.
    const sameWall = (draft: Draft): boolean =>
      draft.sources.some((source) => ends[source].kind === "jamb" && Math.abs(width(ends[source]) - width(end)) <= 0.03);
    const beside = drafts.filter((draft, position) => !fromRealWall[position] && startsBeside(draft) && sameWall(draft)).map((draft) => draft.widthM);
    end.besideDoubtful = beside.length > 0 ? Math.min(...beside) : null;
  });

  const openings: WallOpening[] = drafts.map((draft) => {
    const sources = draft.sources.map((index) => ends[index]);
    const fromWallEnd = sources.some((end) => !isSoft(end));
    // Un hueco más ancho que una puerta que arranca justo donde otro hueco dobla
    // la esquina puede ser la boca de un patio con una ventana sin dibujar
    // pegada a la esquina: hay que confirmarlo, y se mira después de ese otro,
    // como las puntas de esquina. Si el otro es dudoso, solo cuando es el más
    // estrecho de los dos (si es el más ancho, lo normal es lo contrario: una
    // ventana ancha y, al lado, un pilar adosado).
    const mouth =
      draft.widthM > options.maxSideWidthM + EPSILON &&
      sources.some((end) => end.cornerTip || (end.besideDoubtful !== null && end.besideDoubtful < draft.widthM - EPSILON));
    const weak = draft.doubtful || !fromWallEnd || mouth;
    // Para el orden, el arranque de un muro que cruza cuenta como extremo de
    // verdad; el hueco sigue siendo dudoso y hay que confirmarlo.
    const clear = fromWallEnd || sources.some((end) => end.through);
    const base = clear && !mouth ? 0 : mouth || sources.some((end) => end.cornerTip) ? 2 : draft.inline ? 1 : 4;
    // Un machón más largo que el grosor del muro con el que se alinea encaja
    // peor que uno que mide justo lo mismo: es más fácil que esa cara sea
    // solo un lado del muro (el trozo de fachada entre dos ventanas).
    const rank = draft.trimmed ? Math.max(base, 2) : base;
    return { lines: draft.lines, weak, facing: draft.facing, widthM: draft.widthM, fromWallEnd, rank };
  });

  // ----- 5. Huecos de pared a pared -----
  // Una ventana o un paso que ocupa todo el ancho de la estancia, de esquina a
  // esquina, no deja jambas: a cada lado solo hay una esquina, la de la pared
  // lateral con el muro que sigue por detrás. Se buscan parejas de esquinas que
  // se miren, con las paredes laterales hacia el mismo lado y nada en medio.
  // Son siempre dudosos: así se ve también la boca de un patio o de un porche.
  interface CornerEnd {
    point: Point2;
    /** Hacia el hueco. */
    outward: Point2;
    /** Hacia dentro: por donde sigue la pared lateral. */
    back: Point2;
    /** La pared lateral. */
    face: Entry;
    /** El muro que sigue por detrás de la esquina, en línea con el hueco. */
    behind: Entry;
  }
  const corners: CornerEnd[] = [];
  const usedJambs = new Set<number>();
  ends.forEach((end, index) => {
    if (end.kind === "jamb" && used.has(index)) usedJambs.add(end.segment);
  });
  /** Lados de los machones: rectángulos sueltos que hacen de jamba de un hueco que viene de un muro de verdad. */
  const pierSides = new Set<number>();
  drafts.forEach((draft, position) => {
    if (!fromRealWall[position]) return;
    for (const index of draft.sources) {
      if (ends[index].isolated) for (const segment of ends[index].attached) pierSides.add(segment);
    }
  });
  const isJambCorner = (point: Point2, outward: Point2): boolean =>
    ends.some((end) => end.kind === "jamb" && dot(end.outward, outward) > 0.9 && (distance(point, end.a) <= SNAP || distance(point, end.b) <= SNAP));
  /** ¿Arranca en `point` el cierre de un hueco claro que sigue en la dirección `direction`? */
  const clearLines = openings.filter((opening) => !opening.weak).flatMap((opening) => opening.lines);
  const clearOpeningFrom = (point: Point2, direction: Point2): boolean =>
    clearLines.some((line) => {
      for (const [near, far] of [
        [line.a, line.b],
        [line.b, line.a],
      ]) {
        if (distance(near, point) <= SNAP && dot(unit(sub(far, near)), direction) > 0.9) return true;
      }
      return false;
    });
  usable.forEach((_, index) => {
    for (const side of [0, 1] as const) {
      const face: Entry = { segment: index, end: side };
      const point = nearEnd(face);
      const back = directionOf(face);
      const others = endpoints.near(point, index);
      for (const behind of others) {
        const along = directionOf(behind);
        if (Math.abs(dot(along, back)) > 0.35) continue;
        const outward = { x: -along.x, y: -along.y };
        // Si el muro sigue hacia el hueco, no hay hueco; y las jambas ya se han mirado arriba.
        if (others.some((other) => dot(directionOf(other), outward) > 0.9)) continue;
        if (isJambCorner(point, outward)) continue;
        // Si en la esquina empieza un hueco claro que sigue recta la pared lateral
        // (una puerta pegada a un cruce de muros), la pared no dobla ahí: la esquina
        // es solo el final de ese hueco.
        if (clearOpeningFrom(point, { x: -back.x, y: -back.y })) continue;
        // La pared lateral tiene que ser una pared, no el lado de un pilar. Vale también
        // el lado de un machón: un trozo corto de muro del que arranca otro hueco.
        // Tampoco es un pilar si la cara se corta pronto por un pilar adosado cerca
        // de la esquina: la línea sale un poco hacia el hueco y vuelve a seguir recta.
        if (!pierSides.has(index)) {
          const run = followFace(face, PILLAR_MAX_M);
          if (run.length <= PILLAR_MAX_M + EPSILON) {
            const turn = endpoints.near(run.tip, run.last.segment).find((entry) => dot(directionOf(entry), outward) > 0.9);
            const side = turn ? followFace(turn, WEAK_DEPTH_M) : null;
            const bump = side !== null && side.length <= WEAK_DEPTH_M + EPSILON && endpoints.near(side.tip, side.last.segment).some((entry) => dot(directionOf(entry), back) > 0.9);
            if (!bump) continue;
          }
        }
        // La jamba de un hueco ya encontrado no es una esquina: es el final de su muro.
        if (usedJambs.has(behind.segment)) continue;
        corners.push({ point, outward, back, face, behind });
      }
    }
  });

  const thicknessBehind = (corner: CornerEnd): { value: number; measured: boolean } | null => wallThicknessAt(corner.point, corner.back, corner.behind);

  const cornerGrid = new Map<string, number[]>();
  const cornerKey = (point: Point2, dx = 0, dy = 0): string =>
    `${Math.floor(point.x / options.maxFacingWidthM) + dx}:${Math.floor(point.y / options.maxFacingWidthM) + dy}`;
  corners.forEach((corner, index) => {
    const key = cornerKey(corner.point);
    const list = cornerGrid.get(key);
    if (list) list.push(index);
    else cornerGrid.set(key, [index]);
  });
  const spans: Pairing[] = [];
  corners.forEach((first, i) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of cornerGrid.get(cornerKey(first.point, dx, dy)) ?? []) {
          if (j <= i) continue;
          const second = corners[j];
          if (dot(first.outward, second.outward) > -0.95 || dot(first.back, second.back) < 0.95) continue;
          const between = sub(second.point, first.point);
          const gap = dot(between, first.outward);
          if (gap < options.minWidthM - EPSILON || gap > options.maxFacingWidthM + EPSILON) continue;
          if (Math.abs(cross(between, first.outward)) > 0.03) continue;
          spans.push({ first: i, second: j, gap });
        }
      }
    }
  });
  spans.sort((a, b) => a.gap - b.gap);
  const usedCorners = new Set<number>();
  for (const span of spans) {
    if (usedCorners.has(span.first) || usedCorners.has(span.second)) continue;
    const first = corners[span.first];
    const second = corners[span.second];
    // Nada en medio: se mira justo por dentro de la línea de la esquina.
    const origin = { x: first.point.x + first.back.x * 0.015, y: first.point.y + first.back.y * 0.015 };
    const hit = castRay(origin, first.outward, new Set<number>([first.face.segment, first.behind.segment]));
    if (hit && hit.distance < span.gap - 0.03) continue;
    usedCorners.add(span.first);
    usedCorners.add(span.second);
    const sizes = [thicknessBehind(first), thicknessBehind(second)].filter((size) => size !== null);
    const measured = sizes.filter((size) => size.measured);
    const thickness = (measured.length > 0 ? measured : sizes).reduce((least, size) => Math.min(least, size.value), Infinity);
    const lines: Segment[] = [{ a: first.point, b: second.point }];
    if (Number.isFinite(thickness)) {
      lines.push({
        a: { x: first.point.x + first.back.x * thickness, y: first.point.y + first.back.y * thickness },
        b: { x: second.point.x + first.back.x * thickness, y: second.point.y + first.back.y * thickness },
      });
    }
    openings.push({ lines, weak: true, facing: true, widthM: span.gap, fromWallEnd: false, rank: 3 });
  }

  // Y de una esquina a una pared que pasa de largo (el hueco llega hasta un muro
  // que sigue recto, sin esquina en ese punto).
  corners.forEach((corner, index) => {
    if (usedCorners.has(index)) return;
    const ignore = new Set<number>([corner.face.segment, corner.behind.segment]);
    const hit = castRay(corner.point, corner.outward, ignore);
    if (!hit || hit.distance < options.minWidthM - EPSILON || hit.distance > options.maxFacingWidthM + EPSILON) return;
    const target = usable[hit.segment];
    if (Math.abs(dot(unit(sub(target.b, target.a)), corner.outward)) > 0.35) return;
    // Nada en medio, mirando justo por dentro de la línea de la esquina.
    const inner = castRay({ x: corner.point.x + corner.back.x * 0.015, y: corner.point.y + corner.back.y * 0.015 }, corner.outward, ignore);
    if (!inner || inner.distance < hit.distance - 0.03) return;
    const lines: Segment[] = [
      { a: corner.point, b: { x: corner.point.x + corner.outward.x * hit.distance, y: corner.point.y + corner.outward.y * hit.distance } },
    ];
    const size = thicknessBehind(corner);
    if (size) {
      const start = { x: corner.point.x + corner.back.x * size.value, y: corner.point.y + corner.back.y * size.value };
      const across = castRay(start, corner.outward, ignore);
      if (across && Math.abs(across.distance - hit.distance) <= 0.05) {
        lines.push({ a: start, b: { x: start.x + corner.outward.x * across.distance, y: start.y + corner.outward.y * across.distance } });
      }
    }
    openings.push({ lines, weak: true, facing: false, widthM: hit.distance, fromWallEnd: false, rank: 3 });
  });

  return openings;
}
