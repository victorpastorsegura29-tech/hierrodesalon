// Cocina del modelo 3D: encimeras contra la pared en la que el plano tiene sus
// tomas, cada aparato en la suya, el fregadero a la luz y el frigorífico en una
// punta. Es un dibujo orientativo; ver `mobiliario.ts`.

import { normalizeName } from "./clasificar";
import { beside, best, middle, type Decorator, type FurnitureKind } from "./decorador-muebles";
import { against, grow, overlaps, type BackWall, type Rect, type RoomPoint, type RoomSpace, type Turn, type UseZone } from "./sitio-muebles";

// ---------------------------------------------------------------------------
// Medidas habituales (criterios de dibujo)
// ---------------------------------------------------------------------------

const COUNTER = { depth: 0.6, height: 0.9, front: 0.7, top: 0.04 };
export const MODULE_M = 0.6;
/** Lo más estrecho que se dibuja un aparato cuando no hay sitio para todos. */
const NARROW_MODULE_M = 0.5;
const FRIDGE = { width: 0.6, depth: 0.65, height: 1.85, front: 0.6 };
/** Campana encima de la placa: a qué altura empieza y lo que sale de la pared. */
const HOOD = { base: 1.65, depth: 0.46, least: 0.6 };
/** Un hueco más estrecho que esto no es un armario. */
const SLIVER_M = 0.25;
/** Lo que se mete en un rincón la encimera de la otra pared. */
const CORNER_M = COUNTER.depth + 0.05;
/** Lo que hace falta delante de un aparato para que no quede encerrado en un rincón. */
const REACH_M = 0.4;
const STEP_M = 0.05;

// ---------------------------------------------------------------------------
// Qué aparato va en cada toma
// ---------------------------------------------------------------------------

const washerNames: ReadonlyArray<{ kind: FurnitureKind; pattern: RegExp }> = [
  { kind: "dishwasher", pattern: /\b(lavavaj\w*|lavaplat\w*|dishwash\w*)\b/ },
  { kind: "heater", pattern: /\b(termo|calentador\w*|water heater)\b/ },
];

/** Qué aparato va en cada toma de C4: el que diga su nombre o, si no lo dice, lavadora, lavavajillas y termo por este orden. */
export function washerKinds(points: RoomPoint[], kitchen: boolean): Map<number, FurnitureKind> {
  const kinds = new Map<number, FurnitureKind>();
  const left: FurnitureKind[] = kitchen ? ["washer", "dishwasher", "heater"] : ["washer", "heater"];
  const washers = points.filter((point) => point.kind === "washer");
  for (const point of washers) {
    const named = point.block ? washerNames.find((rule) => rule.pattern.test(normalizeName(point.block!))) : undefined;
    if (!named) continue;
    kinds.set(point.id, named.kind);
    if (left.includes(named.kind)) left.splice(left.indexOf(named.kind), 1);
  }
  for (const point of washers) if (!kinds.has(point.id)) kinds.set(point.id, left.shift() ?? "washer");
  for (const point of points) if (point.kind === "dryer") kinds.set(point.id, "dryer");
  return kinds;
}

/** Termo colgado encima de su toma. */
export function hangHeater(d: Decorator, point: RoomPoint) {
  const wall = point.wall;
  if (!wall) return;
  const [size, height] = [0.46, 0.78];
  const s = Math.min(Math.max(point.along - size / 2, wall.from + 0.03), wall.to - size - 0.03);
  if (s < wall.from || d.space.heightOver(wall, s, s + size) < 2.1) return;
  d.add("heater", against(wall, s, size, size, 0.02), wall.turn, height, { baseM: Math.min(1.42, d.space.ceilingM - height - 0.15), pointId: point.id, loose: true });
}

// ---------------------------------------------------------------------------
// Tramos de encimera
// ---------------------------------------------------------------------------

interface Run {
  wall: BackWall;
  from: number;
  to: number;
}

interface Module {
  kind: FurnitureKind;
  from: number;
  width: number;
  pointId: number | null;
}

interface Laid {
  run: Run;
  modules: Module[];
  /** Trozo del tramo en el que se puede abrir una puerta: sin los rincones. */
  usable: { from: number; to: number };
}

const lengthOf = (run: Run): number => run.to - run.from;
const rectOf = (run: Run): Rect => against(run.wall, run.from, lengthOf(run), COUNTER.depth);

/** Trozos de pared en los que cabe una encimera con su sitio delante. */
function counterRuns(space: RoomSpace): Run[] {
  const runs: Run[] = [];
  for (const wall of space.walls) {
    const marks: number[] = [];
    for (let s = wall.from; s < wall.to - 0.01; s += STEP_M) marks.push(s);
    marks.push(wall.to);
    const fits = (i: number, j: number): boolean => {
      const [s, width] = [marks[i], marks[j] - marks[i]];
      return space.heightOver(wall, s, s + width) >= COUNTER.height && space.fits(against(wall, s, width, COUNTER.depth), COUNTER.height) && space.open(beside(wall, s, width, COUNTER.depth, COUNTER.depth + COUNTER.front));
    };
    let start = 0;
    const close = (end: number) => {
      if (marks[end] - marks[start] >= MODULE_M - 0.01) runs.push({ wall, from: marks[start], to: marks[end] });
    };
    for (let end = 1; end < marks.length; end++) {
      if (fits(start, end)) continue;
      close(end - 1);
      while (start < end && !fits(start, end)) start++;
    }
    close(marks.length - 1);
  }
  return runs;
}

/** Si dos encimeras hacen esquina. */
const meets = (run: Run, other: Run): boolean => run.wall.turn % 2 !== other.wall.turn % 2 && overlaps(grow(rectOf(run), 0.08), rectOf(other));

/** Si dos tramos van uno detrás de otro en la misma pared. */
const follows = (run: Run, other: Run): boolean => run.wall === other.wall && Math.min(Math.abs(other.from - run.to), Math.abs(other.to - run.from)) < 0.06;

// ---------------------------------------------------------------------------
// Reparto
// ---------------------------------------------------------------------------

export class Kitchen {
  private readonly kinds: Map<number, FurnitureKind>;
  private readonly appliances: RoomPoint[];
  private readonly covered = new Set<number>();
  private readonly runs: Run[] = [];
  private fridge = false;

  constructor(private readonly d: Decorator) {
    const { points } = d.space;
    this.kinds = washerKinds(points, true);
    // La placa, la primera: si no hay sitio para todos, es la que no puede faltar.
    this.appliances = points
      .filter((point) => point.wall && (point.kind === "cooker" || (this.kinds.has(point.id) && this.kinds.get(point.id) !== "heater")))
      .sort((one, other) => Number(other.kind === "cooker") - Number(one.kind === "cooker"));
  }

  furnish() {
    const { d } = this;
    this.layRuns();
    if (this.runs.length > 0) {
      const laid = this.runs.map((run) => this.layModules(run));
      this.spreadModules(laid);
      for (const item of laid) this.build(item);
      if (!this.fridge) this.fridgeAlone();
    }
    for (const point of d.space.points) if (this.kinds.get(point.id) === "heater") hangHeater(d, point);
  }

  // ----- Encimeras -----

  private pointsOn(run: Run): RoomPoint[] {
    return this.appliances.filter((point) => point.wall === run.wall && point.along > run.from - 0.2 && point.along < run.to + 0.2);
  }

  /** Aparatos de un tramo que todavía no tienen sitio. */
  private waiting(run: Run): RoomPoint[] {
    return this.pointsOn(run).filter((point) => !this.covered.has(point.id));
  }

  private windowOn(run: Run) {
    return this.d.space.windows.find((window) => window.wall === run.wall && window.from < run.to && window.to > run.from) ?? null;
  }

  private corners(run: Run): { from: boolean; to: boolean } {
    return { from: this.d.closed({ ...run.wall, from: run.from }, "from"), to: this.d.closed({ ...run.wall, to: run.to }, "to") };
  }

  private total(): number {
    return this.runs.reduce((sum, run) => sum + lengthOf(run), 0);
  }

  private layRuns() {
    const { space } = this.d;
    const target = Math.min(3.6, Math.max(1.8, 1.2 + 0.2 * space.areaM2));
    const value = (run: Run): number => 3 * this.waiting(run).length + Math.min(lengthOf(run), 3.4) + (this.windowOn(run) ? 0.7 : 0);
    if (!this.lay(counterRuns(space), value, target, true)) return;
    // Donde queden aparatos sin sitio.
    for (let more = 0; more < 2 && this.appliances.some((point) => !this.covered.has(point.id)); more++) {
      if (!this.lay(counterRuns(space).filter((run) => this.waiting(run).length > 0), value, 1.2, !this.fridge)) break;
    }
    if (!this.fridge) this.fridgeAlone();
    // Si dos quedan enfrentadas, la que las une; y si hay una sola y es corta, la que la sigue por la esquina.
    if (this.runs.length < 3) {
      const bridges = counterRuns(space).filter((run) => {
        const corners = this.corners(run);
        return corners.from && corners.to && lengthOf(run) >= 1.1 && lengthOf(run) <= 3.2 && this.runs.some((other) => meets(other, run)) && (this.runs.length > 1 || this.total() < target);
      });
      this.lay(bridges, value, 3.2, false);
    }
    for (let more = 0; more < 2 && this.runs.length < 3 && this.total() < Math.min(target, 2.3); more++) {
      const joined = (run: Run) => this.runs.some((other) => meets(run, other) || follows(run, other));
      if (!this.lay(counterRuns(space), (run) => Math.min(lengthOf(run), 2.4) + (this.windowOn(run) ? 0.7 : 0) + (joined(run) ? 1.5 : 0), Math.max(1.2, target - this.total()), !this.fridge)) break;
    }
  }

  /** Pone la encimera que más puntos dé de una lista. */
  private lay(runs: Run[], score: (run: Run) => number, length: number, withFridge: boolean): boolean {
    return best(
      runs.map((run) => ({ score: score(run), put: () => (withFridge && this.putWithFridge(this.trim(run, length))) || this.put(this.trim(run, length)) })),
      6,
    );
  }

  /** Suelo que hace falta delante: en el rincón no, porque ahí puede dar la vuelta la encimera. */
  private frontOf(run: Run): UseZone {
    const corners = this.corners(run);
    const spare = lengthOf(run) >= 2 * MODULE_M - 0.01;
    const from = run.from + (spare && corners.from ? CORNER_M : 0);
    const to = run.to - (spare && corners.to && run.to - CORNER_M - from >= MODULE_M - 0.1 ? CORNER_M : 0);
    return beside(run.wall, from, to - from, COUNTER.depth, COUNTER.depth + COUNTER.front);
  }

  /** Recorta un tramo a lo que hace falta, pegado al rincón que tenga más cerca. */
  private trim(run: Run, length: number): Run {
    const need = this.waiting(run).map((point) => Math.min(Math.max(point.along - MODULE_M / 2, run.from), run.to - MODULE_M));
    const corners = this.corners(run);
    let from: number;
    let to: number;
    if (need.length > 0) {
      from = Math.min(...need);
      to = Math.max(...need) + MODULE_M;
    } else {
      const window = this.windowOn(run);
      const centre = window ? Math.min(Math.max((window.from + window.to) / 2, run.from + 0.3), run.to - 0.3) : corners.from ? run.from : corners.to ? run.to : (run.from + run.to) / 2;
      from = Math.max(run.from, centre - 0.3);
      to = Math.min(run.to, centre + 0.3);
    }
    // Hasta el rincón, si queda a mano: una encimera no deja un hueco muerto.
    if (corners.from && from - run.from < 1.3) from = run.from;
    if (corners.to && run.to - to < 1.3) to = run.to;
    const missing = length - (to - from);
    if (missing > 0) {
      // Crece hacia el lado que tiene más pared.
      const back = Math.min(missing, from - run.from);
      const ahead = Math.min(missing, run.to - to);
      if (ahead >= back) {
        to += ahead;
        from -= Math.min(missing - ahead, from - run.from);
      } else {
        from -= back;
        to += Math.min(missing - back, run.to - to);
      }
    }
    if (corners.from && from - run.from < CORNER_M) from = run.from;
    if (corners.to && run.to - to < CORNER_M) to = run.to;
    return { wall: run.wall, from, to };
  }

  private put(run: Run): boolean {
    if (!this.d.space.place([rectOf(run)], [this.frontOf(run)])) return false;
    this.settle(run);
    return true;
  }

  private settle(run: Run) {
    for (const point of this.waiting(run)) this.covered.add(point.id);
    this.runs.push(run);
  }

  // ----- Frigorífico -----

  private putFridge(rect: Rect, turn: Turn) {
    this.d.add("fridge", rect, turn, FRIDGE.height);
    this.fridge = true;
  }

  private fridgeAt(wall: BackWall, s: number): { rect: Rect; use: UseZone } | null {
    const { space } = this.d;
    if (s < wall.from - 0.01 || s + FRIDGE.width > wall.to + 0.01 || space.heightOver(wall, s, s + FRIDGE.width) < FRIDGE.height) return null;
    const rect = against(wall, s, FRIDGE.width, FRIDGE.depth);
    const use = beside(wall, s, FRIDGE.width, FRIDGE.depth, FRIDGE.depth + FRIDGE.front);
    return space.fits(rect, FRIDGE.height) && space.open(use) ? { rect, use } : null;
  }

  /** Encimera con el frigorífico al lado; si no cabe fuera, en una de sus puntas. */
  private putWithFridge(run: Run): boolean {
    const along = this.waiting(run).map((point) => point.along);
    const inside = lengthOf(run) - FRIDGE.width >= 2 * MODULE_M;
    const places: Array<{ at: number; run: Run }> = [
      { at: run.to, run },
      { at: run.from - FRIDGE.width, run },
      ...(inside && along.every((s) => s < run.to - FRIDGE.width - 0.25) ? [{ at: run.to - FRIDGE.width, run: { ...run, to: run.to - FRIDGE.width } }] : []),
      ...(inside && along.every((s) => s > run.from + FRIDGE.width + 0.25) ? [{ at: run.from, run: { ...run, from: run.from + FRIDGE.width } }] : []),
    ];
    for (const place of places) {
      const cold = this.fridgeAt(run.wall, place.at);
      if (!cold || !this.d.space.place([rectOf(place.run), cold.rect], [this.frontOf(place.run), cold.use])) continue;
      this.putFridge(cold.rect, run.wall.turn);
      this.settle(place.run);
      return true;
    }
    return false;
  }

  /** Frigorífico aparte, lo más cerca que se pueda de una encimera y sin ponerse delante de ella. */
  private fridgeAlone() {
    const { d } = this;
    const { space } = d;
    const fronts = this.runs.map((run) => beside(run.wall, run.from, lengthOf(run), COUNTER.depth, COUNTER.depth + COUNTER.front));
    const centres = this.runs.map((run) => middle(rectOf(run)));
    const spare = counterRuns(space);
    d.onWalls(FRIDGE.width, FRIDGE.depth, FRIDGE.height, FRIDGE.front, (wall, s, rect) => {
      if (fronts.some((front) => overlaps(front, rect))) return null;
      const at = middle(rect);
      const near = Math.min(...centres.map((centre) => Math.hypot(centre.p - at.p, centre.q - at.q)));
      const corner = d.closed({ ...wall, from: s }, "from") || d.closed({ ...wall, to: s + FRIDGE.width }, "to");
      // Mejor en una pared por la que la encimera pueda seguir a su lado.
      const beyond = spare.some((run) => run.wall === wall && (run.to - s - FRIDGE.width >= MODULE_M || s - run.from >= MODULE_M));
      return -near + (corner ? 0.6 : 0) + (beyond ? 0.5 : 0);
    }, (wall, _s, rect) => this.putFridge(rect, wall.turn));
  }

  // ----- Módulos -----

  /** Aparatos de un tramo, cada uno lo más cerca que se pueda de su toma. */
  private layModules(run: Run): Laid {
    const { space } = this.d;
    // Lo que queda en un rincón, detrás de otra encimera o de un mueble, no se puede abrir.
    let usable = { from: run.from, to: run.from };
    let start: number | null = null;
    const steps = Math.max(1, Math.round(lengthOf(run) / STEP_M));
    for (let i = 0; i <= steps; i++) {
      const s = run.from + (i / steps) * lengthOf(run);
      const free = i < steps && space.open(beside(run.wall, s, lengthOf(run) / steps, COUNTER.depth + 0.01, COUNTER.depth + REACH_M));
      if (free) start ??= s;
      else if (start !== null) {
        if (s - start > usable.to - usable.from) usable = { from: start, to: s };
        start = null;
      }
    }
    const modules: Module[] = [];
    const own = this.pointsOn(run).filter((point) => this.covered.has(point.id));
    // Si van justos, se estrechan un poco antes que quitar uno.
    const room = usable.to - usable.from;
    const count = Math.min(own.length, Math.floor((room + 0.01) / NARROW_MODULE_M));
    const width = Math.min(MODULE_M, room / Math.max(1, count));
    own
      .slice(0, count)
      .sort((one, other) => one.along - other.along)
      .forEach((point, index) => {
        const previous = index === 0 ? usable.from : modules[index - 1].from + width;
        const last = usable.to - (count - index) * width;
        modules.push({ kind: point.kind === "cooker" ? "hob" : (this.kinds.get(point.id) ?? "washer"), pointId: point.id, width, from: Math.min(Math.max(point.along - width / 2, previous), last) });
      });
    // Sin rendijas: un hueco en el que no cabe un armario se cierra arrimando el aparato.
    modules.forEach((item, index) => {
      const edge = index === 0 ? usable.from : modules[index - 1].from + width;
      if (item.from - edge < SLIVER_M) item.from = edge;
    });
    for (let index = modules.length - 1; index >= 0; index--) {
      const item = modules[index];
      const gap = (index === modules.length - 1 ? usable.to : modules[index + 1].from) - item.from - width;
      const before = item.from - (index === 0 ? usable.from : modules[index - 1].from + width);
      if (gap > 0 && gap < SLIVER_M && before + gap >= SLIVER_M) item.from += gap;
    }
    return { run, modules, usable };
  }

  /** Huecos de un tramo que siguen libres. */
  private gapsOf({ run, modules }: Laid): Array<{ from: number; to: number }> {
    const gaps: Array<{ from: number; to: number }> = [];
    let at = run.from;
    for (const item of [...modules].sort((one, other) => one.from - other.from)) {
      if (item.from - at > 0.03) gaps.push({ from: at, to: item.from });
      at = item.from + item.width;
    }
    if (run.to - at > 0.03) gaps.push({ from: at, to: run.to });
    return gaps;
  }

  /** Fregadero, y placa si el plano no trae su toma. */
  private spreadModules(laid: Laid[]) {
    const { space } = this.d;
    const spotOf = (run: Run, s: number) => middle(against(run.wall, s, MODULE_M, COUNTER.depth));
    const away = (kinds: FurnitureKind[], at: { p: number; q: number }): number =>
      Math.min(
        9,
        ...laid.flatMap(({ run, modules }) =>
          modules
            .filter((item) => kinds.includes(item.kind))
            .map((item) => {
              const spot = spotOf(run, item.from);
              return Math.hypot(spot.p - at.p, spot.q - at.q);
            }),
        ),
      );
    const spread = (kind: FurnitureKind, score: (at: { p: number; q: number }) => number) => {
      let found: { score: number; item: Laid; from: number } | null = null;
      for (const item of laid) {
        for (const gap of this.gapsOf(item)) {
          const last = Math.min(gap.to, item.usable.to) - MODULE_M;
          for (let from = Math.max(gap.from, item.usable.from); from <= last + 0.01; from += STEP_M) {
            // Ni armarios de un palmo a los lados.
            const slivers = [from - gap.from, gap.to - from - MODULE_M].filter((left) => left > 0.02 && left < SLIVER_M).length;
            const points = score(spotOf(item.run, from)) - slivers * 0.4;
            if (!found || points > found.score) found = { score: points, item, from };
          }
        }
      }
      found?.item.modules.push({ kind, from: found.from, width: MODULE_M, pointId: null });
    };
    if (!laid.some(({ modules }) => modules.some((item) => item.kind === "hob"))) spread("hob", (at) => Math.min(space.toWindow(at.p, at.q), 2) * 0.3 + Math.min(space.toGate(at.p, at.q), 1.5) * 0.3);
    spread("sink", (at) => -Math.min(space.toWindow(at.p, at.q), 3) - 0.6 * Math.min(away(["dishwasher", "washer"], at), 2) + 0.8 * Math.min(away(["hob"], at), 1.2));
  }

  private build(laid: Laid) {
    const { d } = this;
    const { run, modules } = laid;
    const { turn } = run.wall;
    d.add("worktop", rectOf(run), turn, COUNTER.top, { baseM: COUNTER.height - COUNTER.top });
    for (const item of modules) d.add(item.kind, against(run.wall, item.from, item.width, COUNTER.depth), turn, COUNTER.height, { pointId: item.pointId, loose: true });
    for (const item of modules) {
      const free = item.kind === "hob" ? d.clearWall(run.wall, item.from, item.from + item.width, HOOD.depth, HOOD.base, d.space.ceilingM - 0.03, HOOD.least) : null;
      if (free && free.low < HOOD.base + 0.15 && free.high > d.space.ceilingM - 0.1) d.add("hood", against(run.wall, item.from, item.width, HOOD.depth), turn, free.high - free.low, { baseM: free.low, loose: true });
    }
    for (const gap of this.gapsOf(laid)) d.add("cupboard", against(run.wall, gap.from, gap.to - gap.from, COUNTER.depth), turn, COUNTER.height - COUNTER.top, { loose: true });
    // Delante de cada aparato, sitio para abrirlo.
    d.space.place([], modules.map((item) => ({ ...beside(run.wall, item.from, item.width, COUNTER.depth, COUNTER.depth + COUNTER.front), reach: null })));
  }
}
