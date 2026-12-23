// Muebles y aparatos orientativos del modelo 3D.
//
// Un plano de instalación casi nunca trae muebles, y sin ellos cuesta ver si un
// enchufe queda detrás de la cama. Aquí se amuebla cada estancia según su
// nombre y su tamaño, con dos reglas:
//
//  - Lo que tiene su toma en el plano va en su sitio: la placa donde está la
//    toma de cocina, la lavadora en la suya, el aire en la suya.
//  - Los demás muebles van donde los pondría cualquiera: la cama entre sus dos
//    enchufes, el televisor junto a su toma, la mesa debajo de la lámpara. Nada
//    tapa una puerta, una ventana, un interruptor ni un cuadro, y se puede ir
//    de una puerta a otra y llegar a cada mueble.
//
// Son un dibujo: no salen del plano, no son valores normativos y no cambian
// ninguna medida. No hay azar: el mismo plano sale siempre igual.

import { BATH_VOLUME_2_M } from "@/lib/normativa/itc-bt-27";
import type { PlanAnalysis } from "./analizar";
import { GARAGE_NAME } from "./carpinteria";
import { normalizeName } from "./clasificar";
import { beside, best, Decorator, middle, slots, socketsOn, type FurniturePiece, type Option } from "./decorador-muebles";
import type { PlanScene } from "./escena";
import { hangHeater, Kitchen, MODULE_M, washerKinds } from "./mobiliario-cocina";
import { against, facesByRoom, grow, opposite, overlaps, RoomSpace, type BackWall, type Rect, type Turn } from "./sitio-muebles";

export type { FurnitureKind, FurniturePiece } from "./decorador-muebles";

// ---------------------------------------------------------------------------
// Medidas habituales (criterios de dibujo)
// ---------------------------------------------------------------------------

const BEDS = {
  large: { kind: "doubleBed", width: 1.5, depth: 2.02 },
  double: { kind: "doubleBed", width: 1.35, depth: 1.98 },
  single: { kind: "singleBed", width: 0.95, depth: 1.98 },
  narrow: { kind: "singleBed", width: 0.9, depth: 1.9 },
} as const;
const BED_HEIGHT_M = 0.9;
const NIGHTSTAND = { width: 0.42, depth: 0.38, height: 0.5 };
const WARDROBE = { depth: 0.6, height: 2.12 };
const DESK = { width: 1.1, depth: 0.55, height: 0.75 };
const OFFICE_CHAIR_M = 0.54;
/** Mueble del televisor, con el televisor encima. */
export const TV = { depth: 0.38, height: 0.45, top: 1.25, screen: 1.22 };
const SOFA_DEPTH_M = 0.9;
const TABLE_HEIGHT_M = 0.75;
/** Lo que ocupa una silla metida en su mesa. */
const CHAIR = { size: 0.44, out: 0.3, height: 0.85 };

// ---------------------------------------------------------------------------
// Aparatos con su toma
// ---------------------------------------------------------------------------

/** Máquinas de aire y radiadores, al lado de su toma para que se siga viendo. */
function climate(d: Decorator) {
  const { space } = d;
  for (const point of space.points) {
    const wall = point.wall;
    if (!wall) continue;
    if (point.kind === "airConditioning") {
      const [width, depth, height] = [0.82, 0.2, 0.29];
      const baseM = Math.min(Math.max(point.h - 0.12, 2.09), space.ceilingM - height - 0.04);
      if (baseM < 1.7) continue;
      const sides = [point.along + 0.07, point.along - 0.07 - width, point.along - width / 2];
      const s = sides.find((from) => from >= wall.from + 0.02 && from + width <= wall.to - 0.02 && space.heightOver(wall, from, from + width) >= baseM + height);
      if (s !== undefined) d.add("split", against(wall, s, width, depth), wall.turn, height, { baseM, pointId: point.id, loose: true });
    } else if (point.kind === "heating" && point.h < 1) {
      placeRadiator: for (const width of [1, 0.8, 0.6]) {
        for (const s of [point.along + 0.08, point.along - 0.08 - width]) {
          if (s < wall.from + 0.02 || s + width > wall.to - 0.02) continue;
          const rect = against(wall, s, width, 0.1);
          if (!space.fits(rect, 0.7) || !space.place([rect])) continue;
          d.add("radiator", rect, wall.turn, 0.58, { baseM: 0.12, pointId: point.id });
          break placeRadiator;
        }
      }
    }
  }
}

/** Lavadora, secadora... en su toma, fuera de una cocina. */
function machines(d: Decorator) {
  const { space } = d;
  const kinds = washerKinds(space.points, false);
  for (const point of space.points) {
    const kind = kinds.get(point.id);
    if (!kind || !point.wall) continue;
    if (kind === "heater") {
      hangHeater(d, point);
      continue;
    }
    const wall = point.wall;
    const options: Option[] = [];
    for (const s of slots(wall, MODULE_M)) {
      const rect = against(wall, s, MODULE_M, MODULE_M);
      const gap = Math.abs(s + MODULE_M / 2 - point.along);
      const use = beside(wall, s, MODULE_M, MODULE_M, MODULE_M + 0.55);
      if (gap > 0.65 || !space.fits(rect, 0.85) || !space.open(use)) continue;
      options.push({
        score: -gap,
        put: () => {
          if (!space.place([rect], [use])) return false;
          d.add(kind === "dishwasher" ? "washer" : kind, rect, wall.turn, 0.85, { pointId: point.id });
          return true;
        },
      });
    }
    best(options);
  }
}

// ---------------------------------------------------------------------------
// Baño
// ---------------------------------------------------------------------------

/** Alto de la mampara de la ducha. */
const SHOWER_SCREEN_M = 1.95;

/** Espejo encima del lavabo: entre qué alturas y lo menos que mide. */
const MIRROR = { low: 1.12, high: 1.92, least: 0.5, depth: 0.03 };

type WetUnit = { kind: "bath" | "shower"; width: number; depth: number };

const WET_UNITS: WetUnit[] = [
  { kind: "bath", width: 1.7, depth: 0.75 },
  { kind: "shower", width: 1.2, depth: 0.8 },
  { kind: "shower", width: 1, depth: 0.8 },
  { kind: "shower", width: 0.8, depth: 0.8 },
  { kind: "shower", width: 0.7, depth: 0.7 },
];

function bathroom(d: Decorator) {
  const { space } = d;
  machines(d);
  const mirror = space.points.find((point) => point.wall && (point.kind === "socket" || point.kind === "wetSocket")) ?? null;

  /** Ningún mecanismo dentro del volumen 2: el dibujo no puede dar a entender que ahí se puede. */
  const outOfReach = (rect: Rect): boolean =>
    space.points.every((point) => point.kind === "light" || Math.hypot(Math.max(rect.p0 - point.p, 0, point.p - rect.p1), Math.max(rect.q0 - point.q, 0, point.q - rect.q1)) >= BATH_VOLUME_2_M);
  /** Ducha o bañera: en un rincón, lo más lejos de la puerta que se pueda. */
  const wet = ({ kind, width, depth }: WetUnit): boolean =>
    d.onWalls(width, depth, kind === "bath" ? 0.56 : SHOWER_SCREEN_M, 0.55, (wall, s, rect) => {
      if (!outOfReach(rect)) return null;
      const start = s - wall.from < 0.01 && d.closed(wall, "from");
      const end = wall.to - s - width < 0.01 && d.closed(wall, "to");
      if (!start && !end) return null;
      const at = middle(rect);
      // El enchufe se queda para el lavabo.
      const socket = mirror ? Math.min(Math.hypot(mirror.p - at.p, mirror.q - at.q), 1.5) : 0;
      return Math.min(space.toGate(at.p, at.q), 4) + (start && end ? 1 : 0) + socket * 0.8;
    }, (wall, _s, rect) => d.add(kind, rect, wall.turn, kind === "bath" ? 0.56 : SHOWER_SCREEN_M));

  /** Lavabo: junto al enchufe del espejo. */
  const basin = (): boolean => {
    for (const [width, depth] of space.areaM2 >= 4 ? [[0.8, 0.46], [0.6, 0.44], [0.45, 0.32]] : [[0.6, 0.42], [0.45, 0.3]]) {
      const done = d.onWalls(width, depth, 0.85, 0.55, (wall, s) => {
        const near = !mirror ? 1 : mirror.wall === wall ? Math.abs(mirror.along - s - width / 2) : 2.5;
        return -Math.abs(Math.min(near, 2.5) - 0.2) - (space.heightOver(wall, s, s + width) < 1.9 ? 0.5 : 0);
      }, (wall, s, rect) => {
        d.add("basin", rect, wall.turn, 0.85);
        const free = d.clearWall(wall, s, s + width, MIRROR.depth, MIRROR.low, MIRROR.high, MIRROR.least);
        if (free) d.add("mirror", against(wall, s + 0.02, width - 0.04, MIRROR.depth), wall.turn, free.high - free.low, { baseM: free.low, loose: true });
      });
      if (done) return true;
    }
    return false;
  };

  /** Inodoro: con sitio a los lados y sin quedar justo al lado de la puerta. */
  const toilet = (): boolean => {
    const [bowl, side] = [0.38, 0.16];
    const options: Option[] = [];
    for (const wall of space.walls) {
      for (const s of slots(wall, bowl + 2 * side)) {
        const rect = against(wall, s + side, bowl, 0.68);
        const use = beside(wall, s, bowl + 2 * side, 0.68, 0.68 + 0.5);
        if (!space.fits(against(wall, s, bowl + 2 * side, 0.68), 0.8) || !space.open(use) || space.heightOver(wall, s, s + bowl + 2 * side) < 0.8) continue;
        const at = middle(rect);
        const corner = (s - wall.from < 0.01 && d.closed(wall, "from")) || (wall.to - s - bowl - 2 * side < 0.01 && d.closed(wall, "to"));
        const blocks = mirror !== null && mirror.wall === wall && Math.abs(mirror.along - s - side - bowl / 2) < 0.75;
        options.push({
          score: Math.min(space.toGate(at.p, at.q), 2) * 0.6 + (corner ? 0.6 : 0) - (blocks ? 1.5 : 0),
          put: () => {
            if (!space.place([rect], [use])) return false;
            d.add("toilet", rect, wall.turn, 0.8);
            return true;
          },
        });
      }
    }
    return best(options);
  };

  const units: Array<WetUnit | null> = space.areaM2 < 2.4 ? [null] : [...WET_UNITS.filter((unit) => unit.kind === "shower" || space.areaM2 >= 5.2), null];
  // Un baño sin inodoro no es un baño: si la bañera no lo deja, se pone algo más pequeño.
  const layout = (unit: WetUnit | null, basinFirst: boolean) => () => {
    let points = unit && wet(unit) ? 2 : 0;
    if (basinFirst && basin()) points += 3;
    if (toilet()) points += 4;
    if (!basinFirst && basin()) points += 3;
    return points;
  };
  d.tryAll(units.flatMap((unit) => [layout(unit, true), layout(unit, false)]), units.length > 1 ? 9 : 7);
}

// ---------------------------------------------------------------------------
// Dormitorio y estudio
// ---------------------------------------------------------------------------

function bedroom(d: Decorator) {
  const { space } = d;
  const narrow = Math.min(space.size.p, space.size.q);
  const sizes = space.areaM2 >= 11.5 && narrow >= 2.6 ? [BEDS.large, BEDS.double, BEDS.single] : space.areaM2 >= 8 && narrow >= 2.4 ? [BEDS.double, BEDS.single] : [BEDS.single, BEDS.narrow];
  for (const bed of sizes) {
    const { width, depth } = bed;
    const double = bed.kind === "doubleBed";
    const options: Option[] = [];
    for (const wall of space.walls) {
      const sockets = socketsOn(space, wall);
      for (const s of slots(wall, width)) {
        const rect = against(wall, s, width, depth);
        if (!space.fits(rect, BED_HEIGHT_M) || space.heightOver(wall, s, s + width) < 0.85) continue;
        const aisle = double ? 0.55 : 0.45;
        const sides = [s - aisle, s + width].map((from) => ({ from, zone: beside(wall, from, aisle, 0.45, depth) })).filter(({ zone }) => space.open(zone));
        if (sides.length === 0) continue;
        const at = middle(rect);
        const lit = [
          [s - 0.7, s],
          [s + width, s + width + 0.7],
        ].filter(([from, to]) => sockets.some((along) => along > from && along < to)).length;
        const flush = s - wall.from < 0.01 || wall.to - s - width < 0.01;
        const score =
          1.3 * lit +
          (double ? (sides.length === 2 ? 2 : 0) - Math.abs(s + width / 2 - (wall.from + wall.to) / 2) * 0.2 : flush && sides.length === 1 ? 1 : 0) -
          (space.heightOver(wall, s, s + width) < 1.4 ? 1.6 : 0) +
          Math.min(space.toGate(at.p, at.q), 3.5) * 0.45;
        const uses = sides.map(({ from, zone }) => ({ ...zone, reach: middle(beside(wall, from, aisle, depth - 0.3, depth + 0.1)) }));
        options.push({
          score,
          put: () => {
            if (!space.place([rect], uses)) return false;
            d.add(bed.kind, rect, wall.turn, BED_HEIGHT_M);
            // Mesillas, donde quepan.
            for (const from of [s - NIGHTSTAND.width - 0.04, s + width + 0.04]) {
              const stand = against(wall, from, NIGHTSTAND.width, NIGHTSTAND.depth);
              if (from < wall.from - 0.01 || from + NIGHTSTAND.width > wall.to + 0.01 || !space.fits(stand, NIGHTSTAND.height) || !space.place([stand])) continue;
              d.add("nightstand", stand, wall.turn, NIGHTSTAND.height);
            }
            return true;
          },
        });
      }
    }
    if (best(options)) break;
  }
  wardrobes(d, space.areaM2 < 8 ? 1.2 : space.areaM2 < 12 ? 1.8 : 2.4, 1);
  const hasDouble = d.pieces.some((piece) => piece.room === space.room.id && piece.kind === "doubleBed");
  if (!hasDouble || space.areaM2 >= 14) desk(d);
}

/** Armarios contra la pared, los más anchos que quepan. */
function wardrobes(d: Decorator, widest: number, count: number) {
  const height = Math.min(WARDROBE.height, d.space.ceilingM - 0.2);
  for (let i = 0; i < count; i++) {
    let done = false;
    for (let width = widest; width >= 0.79 && !done; width -= 0.2) {
      done = d.onWalls(width, WARDROBE.depth, height, 0.6, (wall, s, rect) => {
        const at = middle(rect);
        const corner = (s - wall.from < 0.01 && d.closed(wall, "from")) || (wall.to - s - width < 0.01 && d.closed(wall, "to"));
        return (corner ? 1 : 0) + Math.min(d.space.toWindow(at.p, at.q), 2.5) * 0.3;
      }, (wall, _s, rect) => d.add("wardrobe", rect, wall.turn, height));
    }
    if (!done) return;
  }
}

/** Escritorio con su silla: a la luz y con un enchufe cerca. */
function desk(d: Decorator, width: number = DESK.width, depth: number = DESK.depth): boolean {
  const { space } = d;
  /** Mesa y silla juntas: es lo que ocupan de verdad. */
  const total = depth - 0.14 + OFFICE_CHAIR_M;
  return d.onWalls(width, total, DESK.height, 0.35, (wall, s) => {
    const at = middle(against(wall, s, width, depth));
    const socket = socketsOn(space, wall).some((along) => along > s - 0.4 && along < s + width + 0.4);
    return -Math.min(space.toWindow(at.p, at.q), 3) * 0.5 + (socket ? 0.8 : 0) + (s - wall.from < 0.01 || wall.to - s - width < 0.01 ? 0.2 : 0);
  }, (wall, s) => {
    d.add("desk", against(wall, s, width, depth), wall.turn, DESK.height);
    d.add("officeChair", against(wall, s + (width - OFFICE_CHAIR_M) / 2, OFFICE_CHAIR_M, OFFICE_CHAIR_M, depth - 0.14), opposite(wall.turn), 0.95, { loose: true });
  });
}

// ---------------------------------------------------------------------------
// Salón y comedor
// ---------------------------------------------------------------------------

function living(d: Decorator) {
  const { space } = d;
  const outlets = space.points.filter((point) => point.kind === "telecom" && point.wall);
  const lamps = space.points.filter((point) => point.kind === "light");
  const first = d.pieces.length;
  /** Alfombra: se corta al final, cuando ya se sabe qué tiene alrededor. */
  let rug: { wall: BackWall; centre: number; gap: number } | null = null;
  let done = false;
  for (const sofaWidth of space.areaM2 >= 15 ? [2.2, 1.9, 1.6] : [1.8, 1.5]) {
    const tvWidth = Math.min(sofaWidth - 0.2, 1.8);
    const options: Option[] = [];
    for (const wall of space.walls) {
      const sockets = socketsOn(space, wall);
      const facingWall = space.walls.filter((other) => other.turn === opposite(wall.turn));
      for (const s of slots(wall, tvWidth, 0.1)) {
        const centre = s + tvWidth / 2;
        const tv = against(wall, s, tvWidth, TV.depth);
        if (!space.fits(tv, TV.height) || space.heightOver(wall, centre - TV.screen / 2, centre + TV.screen / 2) < TV.top) continue;
        const near = outlets.length === 0 ? 0 : Math.min(...outlets.map((point) => (point.wall === wall ? Math.abs(point.along - centre) : 2.5)));
        const socket = sockets.some((along) => Math.abs(along - centre) < tvWidth / 2 + 0.35) ? 0.5 : 0;
        const base = -1.1 * Math.min(near, 2.5) + socket;
        // Sofá enfrente: contra la otra pared si queda a buena distancia; si no, suelto.
        const from = centre - sofaWidth / 2;
        const distances = [2, 2.2, 2.4, 2.6, 2.8, 3].map((gap) => ({ gap, flush: false }));
        for (const other of facingWall) {
          if (from < other.from - 0.01 || from + sofaWidth > other.to + 0.01) continue;
          const gap = Math.abs(other.at - wall.at) - SOFA_DEPTH_M;
          if (gap >= 1.7 && gap <= 4.2) distances.push({ gap, flush: true });
        }
        for (const { gap, flush } of distances) {
          const sofa = against(wall, from, sofaWidth, SOFA_DEPTH_M, gap);
          if (!space.fits(sofa, 0.85)) continue;
          const between = beside(wall, centre - 0.65, 1.3, TV.depth, gap);
          if (!space.open(between)) continue;
          const at = middle(sofa);
          options.push({
            score: base + (flush ? 1 : 0) - Math.abs(gap - 2.5) * 0.5 + Math.min(space.toGate(at.p, at.q), 2) * 0.2 - Math.min(...lamps.map((lamp) => Math.hypot(lamp.p - middle(between).p, lamp.q - middle(between).q)), 1.5) * 0.3,
            put: () => {
              // Mesa de centro, si deja pasar por delante del sofá.
              const low = against(wall, centre - 0.5, 1, 0.55, gap - 0.42 - 0.55);
              const withTable = gap - TV.depth >= 1.55 && space.fits(low, 0.4);
              if (!space.place(withTable ? [tv, sofa, low] : [tv, sofa], [{ ...between, reach: null }])) return false;
              d.add("tvUnit", tv, wall.turn, TV.top);
              d.add("sofa", sofa, opposite(wall.turn), 0.82);
              if (withTable) d.add("coffeeTable", low, wall.turn, 0.38);
              rug = { wall, centre, gap };
              return true;
            },
          });
        }
      }
    }
    done = best(options, 60);
    if (done) break;
  }
  // Sin sitio para sofá y televisor uno enfrente del otro: al menos, el sofá.
  for (const width of done ? [] : [2, 1.7, 1.4]) {
    const placed = d.onWalls(width, SOFA_DEPTH_M, 0.85, 0.6, (wall, s, rect) => {
      const at = middle(rect);
      const corner = (s - wall.from < 0.01 && d.closed(wall, "from")) || (wall.to - s - width < 0.01 && d.closed(wall, "to"));
      return Math.min(space.toGate(at.p, at.q), 3) * 0.4 + (corner ? 0.6 : 0) - (space.heightOver(wall, s, s + width) < 0.85 ? 2 : 0);
    }, (wall, _s, rect) => d.add("sofa", rect, wall.turn, 0.82));
    if (placed) break;
  }
  if (space.areaM2 >= 13 || !done) dining(d, space.areaM2 >= 24 ? [[1.6, 0.9, 6], [1.4, 0.85, 4], [1.1, 0.75, 4], [0.8, 0.6, 2]] : [[1.3, 0.8, 4], [1.1, 0.75, 4], [0.8, 0.6, 2]]);
  if (space.areaM2 >= 19) shelves(d, 1.2, 1);
  plant(d);
  if (rug) layRug(d, rug, first);
}

/** Alfombra delante del sofá, tan grande como quepa sin meterse debajo de la mesa de comer ni en una puerta. */
function layRug(d: Decorator, { wall, centre, gap }: { wall: BackWall; centre: number; gap: number }, first: number) {
  const { space } = d;
  const others = d.pieces.slice(first).filter((piece) => piece.kind !== "sofa" && piece.kind !== "coffeeTable" && piece.baseM === 0);
  const clear = (rect: Rect) =>
    others.every((piece) => {
      const at = space.toLocal({ x: piece.x, y: piece.y });
      const flat = Math.abs(space.toLocal(piece.facing).x) > 0.5;
      const [p, q] = flat ? [piece.depthM, piece.widthM] : [piece.widthM, piece.depthM];
      return !overlaps(rect, { p0: at.x - p / 2, p1: at.x + p / 2, q0: at.y - q / 2, q1: at.y + q / 2 });
    });
  for (const [width, depth] of [[2.2, 1.5], [1.9, 1.4], [1.6, 1.25], [1.35, 1.1]]) {
    const near = Math.max(gap - depth + 0.12, 0.05 + TV.depth);
    const rect = against(wall, centre - width / 2, width, gap + 0.12 - near, near);
    if (!space.within(rect) || !clear(rect)) continue;
    d.add("rug", rect, wall.turn, 0.012, { loose: true });
    return;
  }
}

/** Mesa con sus sillas: debajo de una lámpara si la hay, y sin estorbar el paso. */
function dining(d: Decorator, sizes: number[][]): boolean {
  const { space } = d;
  const lamps = space.points.filter((point) => point.kind === "light");
  const taken = d.pieces.filter((piece) => piece.room === space.room.id && piece.kind === "sofa").map((piece) => piece);
  for (const [long, short, seats] of sizes) {
    const options: Option[] = [];
    for (const turn of [0, 1] as const) {
      // Con `turn` 1 la mesa va a lo largo de p; con 0, a lo largo de q.
      const [half, wide] = [long / 2, short / 2 + CHAIR.out];
      const [hp, hq] = turn === 1 ? [half, wide] : [wide, half];
      for (let p = space.min.p + hp; p <= space.min.p + space.size.p + 0.2 - hp; p += 0.1) {
        for (let q = space.min.q + hq; q <= space.min.q + space.size.q + 0.2 - hq; q += 0.1) {
          const set: Rect = { p0: p - hp, q0: q - hq, p1: p + hp, q1: q + hq };
          if (!space.fits(set, TABLE_HEIGHT_M) || !space.open(grow(set, 0.22))) continue;
          const lamp = lamps.length === 0 ? 1 : Math.min(...lamps.map((item) => Math.hypot(item.p - p, item.q - q)));
          const at = space.toPlan(p, q);
          const sofa = taken.length === 0 ? 0 : Math.min(...taken.map((piece) => Math.hypot(piece.x - at.x, piece.y - at.y)));
          options.push({
            score: -Math.min(lamp, 2.5) + Math.min(sofa, 3) * 0.25 + Math.min(space.toGate(p, q), 1.6) * 0.3,
            put: () => {
              const table: Rect = turn === 1 ? { p0: p - half, p1: p + half, q0: q - short / 2, q1: q + short / 2 } : { p0: p - short / 2, p1: p + short / 2, q0: q - half, q1: q + half };
              if (!space.place([set], [])) return false;
              d.add("table", table, turn, TABLE_HEIGHT_M);
              const each = seats / 2;
              for (const side of [1, -1]) {
                for (let i = 0; i < each; i++) {
                  const along = ((i + 0.5) / each - 0.5) * long * (each > 2 ? 1 : 0.94);
                  const out = side * (short / 2 + CHAIR.out - CHAIR.size / 2);
                  const [cp, cq] = turn === 1 ? [p + along, q + out] : [p + out, q + along];
                  const facing = (turn === 1 ? (side > 0 ? 3 : 1) : side > 0 ? 2 : 0) as Turn;
                  d.add("chair", { p0: cp - CHAIR.size / 2, p1: cp + CHAIR.size / 2, q0: cq - CHAIR.size / 2, q1: cq + CHAIR.size / 2 }, facing, CHAIR.height, { loose: true });
                }
              }
              return true;
            },
          });
        }
      }
    }
    if (best(options, 10)) return true;
  }
  return false;
}

/** Una planta en un rincón con luz. */
function plant(d: Decorator) {
  const { space } = d;
  d.onWalls(0.4, 0.4, 1.25, 0, (wall, s, rect) => {
    const corner = (s - wall.from < 0.01 && d.closed(wall, "from")) || (wall.to - s - 0.4 < 0.01 && d.closed(wall, "to"));
    if (!corner) return null;
    const at = middle(rect);
    return -space.toWindow(at.p, at.q);
  }, (wall, _s, rect) => d.add("plant", rect, wall.turn, 1.25));
}

/** Estanterías contra la pared. */
function shelves(d: Decorator, widest: number, count: number, depth = 0.32) {
  for (let i = 0; i < count; i++) {
    let done = false;
    for (let width = widest; width >= 0.79 && !done; width -= 0.2) {
      done = d.onWalls(width, depth, 1.9, 0.6, (wall, s, rect) => {
        const at = middle(rect);
        const corner = (s - wall.from < 0.01 && d.closed(wall, "from")) || (wall.to - s - width < 0.01 && d.closed(wall, "to"));
        return (corner ? 0.6 : 0) + Math.min(d.space.toGate(at.p, at.q), 3) * 0.2;
      }, (wall, _s, rect) => d.add("shelf", rect, wall.turn, 1.9));
    }
    if (!done) return;
  }
}

// ---------------------------------------------------------------------------
// Resto de estancias
// ---------------------------------------------------------------------------

function hall(d: Decorator) {
  const { space } = d;
  // Un mueble de entrada, solo si queda más de 90 cm para pasar.
  d.onWalls(0.9, 0.28, 0.82, 0.92, (wall, s, rect) => {
    const at = middle(rect);
    return -space.toGate(at.p, at.q) * 0.4 + (space.heightOver(wall, s, s + 0.9) < 1.9 ? -1 : 0);
  }, (wall, _s, rect) => d.add("console", rect, wall.turn, 0.82));
}

function office(d: Decorator) {
  const count = Math.min(6, Math.max(1, Math.floor(d.space.areaM2 / 7)));
  for (let i = 0; i < count; i++) if (!desk(d, 1.4, 0.7) && !desk(d)) break;
  shelves(d, 1.2, d.space.areaM2 >= 12 ? 2 : 1);
  if (d.space.areaM2 >= 16) dining(d, [[1.4, 0.85, 4]]);
  plant(d);
}

function garage(d: Decorator) {
  const { space } = d;
  const [length, width] = [4.3, 1.8];
  const charger = space.points.find((point) => point.kind === "ev");
  for (let i = 0; i < 6; i++) {
    const options: Option[] = [];
    for (const wall of space.walls) {
      for (const s of slots(wall, width, 0.1)) {
        const rect = against(wall, s, width, length, 0.35);
        const doors = [s - 0.55, s + width].map((from) => beside(wall, from, 0.55, 0.6, 3.6)).filter((zone) => space.open(zone));
        if (!space.fits(rect, 1.5) || doors.length === 0) continue;
        const at = middle(rect);
        options.push({
          score: (charger ? -Math.hypot(charger.p - at.p, charger.q - at.q) * 0.5 : 0) + doors.length * 0.4 + (s - wall.from < 0.6 || wall.to - s - width < 0.6 ? 0.3 : 0),
          put: () => {
            if (!space.place([rect], doors.map((zone) => ({ ...zone, reach: null })))) return false;
            d.add("car", rect, wall.turn, 1.48);
            return true;
          },
        });
      }
    }
    if (!best(options, 6)) return;
  }
}

/** Para qué es una estancia que no es ni cocina, ni baño, ni salón, ni dormitorio, ni pasillo. */
const OTHER_USES: ReadonlyArray<{ pattern: RegExp; furnish: (d: Decorator) => void }> = [
  { pattern: /\b(lavadero\w*|tendedero\w*|galeria\w*|laundry)\b/, furnish: (d) => (machines(d), shelves(d, 1, 1)) },
  { pattern: /\b(despacho\w*|estudio\w*|oficina\w*|office|trabajo|consulta\w*|recepcion\w*)\b/, furnish: office },
  { pattern: GARAGE_NAME, furnish: garage },
  { pattern: /\b(terraza\w*|balcon\w*|porche\w*|patio\w*)\b/, furnish: (d) => void (dining(d, [[0.8, 0.8, 4], [0.7, 0.6, 2]]), plant(d)) },
  { pattern: /\b(trastero\w*|almacen\w*|despensa\w*|archivo\w*|store)\b/, furnish: (d) => shelves(d, 1.6, d.space.areaM2 >= 6 ? 3 : 2, 0.4) },
  { pattern: /\b(vestidor\w*)\b/, furnish: (d) => wardrobes(d, 2.2, 2) },
];

function furnishRoom(d: Decorator) {
  const { room } = d.space;
  climate(d);
  const names = [room.name, ...room.labels.map((label) => label.text)].map(normalizeName).join(" ");
  switch (room.type) {
    case "kitchen": {
      // «Salón-cocina»: primero la cocina, que tiene sus tomas, y en el resto el salón.
      const openPlan = /\b(salon\w*|estar|comedor\w*|living)\b/.test(names) && room.areaM2 >= 14;
      new Kitchen(d).furnish();
      if (openPlan) living(d);
      else dining(d, room.areaM2 >= 14 ? [[1.2, 0.75, 4], [0.9, 0.6, 2]] : [[0.8, 0.6, 2]]);
      return;
    }
    case "bathroom":
      return bathroom(d);
    case "living":
      if (/\b(cocina\w*|kitchen\w*|cuina)\b/.test(names) || d.space.points.some((point) => point.kind === "cooker")) new Kitchen(d).furnish();
      return living(d);
    case "bedroom":
      return bedroom(d);
    case "hall":
      machines(d);
      return hall(d);
    default:
      for (const use of OTHER_USES) if (use.pattern.test(names)) return use.furnish(d);
      return machines(d);
  }
}

// ---------------------------------------------------------------------------
// Planta
// ---------------------------------------------------------------------------

/** Estancia más pequeña que se amuebla. */
const MIN_ROOM_M2 = 1.2;

/** Amuebla las estancias de una planta. `only`: solo esas (en un edificio, las de viviendas y oficinas). */
export function furnish(analysis: PlanAnalysis, scene: PlanScene, only?: ReadonlySet<number>): FurniturePiece[] {
  const pieces: FurniturePiece[] = [];
  const faces = facesByRoom(analysis, scene);
  for (const room of analysis.rooms) {
    if (room.areaM2 < MIN_ROOM_M2 || (only && !only.has(room.id))) continue;
    const own = faces.get(room.id);
    if (!own || own.length === 0) continue;
    furnishRoom(new Decorator(new RoomSpace(analysis, scene, room, own), pieces));
  }
  return pieces;
}
