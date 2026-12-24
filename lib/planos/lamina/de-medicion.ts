// Boceto de un plano ya medido: sus muros, sus mecanismos y el trazado de cada
// circuito. Si el plano se dibujó aquí, los muros salen del dibujo (macizos y
// exactos) y de la medición se toma solo la instalación.

import type { Segment } from "../aplanar";
import type { PlanAnalysis, PlanCircuit, PlanPoint } from "../analizar";
import { findLibraryBlock, type LibraryBlock } from "../bloques";
import { openAirRooms } from "../carpinteria";
import type { PointKind } from "../clasificar";
import { simplifyLoop, traceOutlines } from "../contornos";
import type { PlanDrawing } from "../dibujo/modelo";
import type { Point2 } from "../dxf";
import type { BuildingAnalysis } from "../edificio";
import { findWall } from "../escena";
import { classifyTelecomSymbol } from "../simbolos-edificio";
import { chain, clipStroke, degreesOf, PLAN_SKETCH_VERSION, slim, type Path, type PlanSketch, type SketchCircuit, type SketchPoint, type SketchRoom, type Spot, type Stroke } from "./boceto";
import { sketchOfDrawing, sketchOrigin } from "./de-dibujo";

/** Bloque con el que se dibuja un punto que venía con otro símbolo, o puesto a mano. */
const BLOCK_OF_KIND: Record<Exclude<PointKind, "telecom" | "ignored">, string> = {
  panel: "IC_ELEC_CUADRO_GENERAL",
  light: "IC_ELEC_PUNTO_LUZ",
  switch: "IC_ELEC_INTERRUPTOR",
  socket: "IC_ELEC_BASE_16A",
  wetSocket: "IC_ELEC_BASE_16A_BANO_COCINA",
  cooker: "IC_ELEC_TOMA_COCINA_HORNO",
  washer: "IC_ELEC_TOMA_LAVADORA",
  heating: "IC_ELEC_TOMA_CALEFACCION",
  airConditioning: "IC_ELEC_TOMA_AIRE_ACONDICIONADO",
  dryer: "IC_ELEC_TOMA_SECADORA",
  automation: "IC_ELEC_DOMOTICA",
  ev: "IC_ELEC_RECARGA_VE",
};

/** Hasta dónde se arrima a la pared un símbolo que está dibujado un poco separado de ella. */
const WALL_REACH_M = 0.16;
const WALL_LIGHT_BLOCK = "IC_ELEC_APLIQUE";
const EMERGENCY_BLOCK = "IC_ELEC_EMERGENCIA";
/** Un punto de luz a menos de esto de una pared es un aplique. */
const WALL_LIGHT_M = 0.12;
/** Lo que se ve de los muros de alrededor de una unidad de un edificio. */
const UNIT_MARGIN_M = 0.45;
/** Suavizado del contorno de las estancias, en celdas de la cuadrícula. */
const SMOOTH_CELLS = 2;

/** Bloque de la biblioteca de un punto, o `null` si no se dibuja (cajas y timbres con otro nombre). */
export function blockOf(point: Pick<PlanPoint, "kind" | "block" | "layer">): string | null {
  const own = point.block ? findLibraryBlock(point.block) : undefined;
  if (own) return own.name;
  if (point.kind === "ignored") return null;
  if (point.kind !== "telecom") return BLOCK_OF_KIND[point.kind];
  const symbol = classifyTelecomSymbol(point.block ?? "", point.layer);
  if (symbol.kind === "pau") return "IC_TEL_PAU";
  const [first, second] = symbol.services;
  if (first === "rtv") return "IC_TEL_TOMA_RTV";
  if (first === "tba") return "IC_TEL_TOMA_TBA";
  if (first === "fiber") return "IC_TEL_TOMA_FIBRA";
  if (first === "configurable") return "IC_TEL_TOMA_CONFIGURABLE";
  return second === "data" ? "IC_TEL_TOMA_RJ45_DOBLE" : "IC_TEL_TOMA_RJ45";
}

/** Con qué bloque, dónde y hacia dónde se dibuja un punto. */
export interface PlacedPoint {
  block: LibraryBlock;
  at: Point2;
  /** Hacia dentro de la estancia, o `null` si va en el techo o suelto. */
  facing: Point2 | null;
}

/** Sitio de un punto medido: los de pared, apoyados en la suya. `null` si no se dibuja. */
export function placeOf(analysis: PlanAnalysis, point: PlanPoint): PlacedPoint | null {
  const emergency = point.kind === "light" && analysis.circuits.some((circuit) => circuit.id === point.circuitId && circuit.category === "emergency");
  const name = emergency ? EMERGENCY_BLOCK : blockOf(point);
  const block = name === null ? undefined : findLibraryBlock(name);
  if (!block) return null;
  const at = point.position;
  const wall = findWall(analysis.floor, analysis.geometry.walls, point);
  const away = wall ? { x: at.x - wall.at.x, y: at.y - wall.at.y } : null;
  const gap = away ? Math.hypot(away.x, away.y) : Infinity;
  if (block.mount !== "pared") {
    // Una luz de un plano ajeno pegada a la pared es un aplique; las demás van en el techo, donde estén.
    const sconce = block.name === BLOCK_OF_KIND.light && block.name !== point.block && gap <= WALL_LIGHT_M ? findLibraryBlock(WALL_LIGHT_BLOCK) : undefined;
    return sconce && wall ? { block: sconce, at: wall.at, facing: wall.facing } : { block, at, facing: null };
  }
  if (!wall || !away) return { block, at, facing: null };
  // Lejos de la pared más cercana (el timbre va en la cara de fuera del muro): se queda donde está, de espaldas a ella.
  return gap <= WALL_REACH_M ? { block, at: wall.at, facing: wall.facing } : { block, at, facing: { x: away.x / gap, y: away.y / gap } };
}

/** «DORMITORIO PRINCIPAL» como se escribe en una hoja: «Dormitorio principal». Lo que ya lleva minúsculas se deja. */
export function sentenceName(name: string): string {
  const text = name.trim().replace(/\s+/g, " ");
  if (text !== text.toUpperCase()) return text;
  const lower = text.toLocaleLowerCase("es-ES");
  return lower.charAt(0).toLocaleUpperCase("es-ES") + lower.slice(1);
}

/** Lo que entra en el boceto de una planta. */
export interface FloorScope {
  /** Estancias y circuitos de una unidad; sin esto, todos. */
  rooms?: ReadonlySet<number>;
  circuits?: ReadonlySet<string>;
  /** De qué unidad o planta es, en un edificio. */
  floor?: string;
  /** El dibujo del que salió el plano, si se hizo aquí. */
  drawing?: PlanDrawing | null;
}

function outlineOfRoom(analysis: PlanAnalysis, id: number, min: Point2, max: Point2): Point2[] {
  const { grid, roomIds } = analysis.floor;
  const cell = (value: number, origin: number, count: number): number => Math.max(0, Math.min(count - 1, Math.floor((value - origin) / grid.cell)));
  const [x0, x1] = [cell(min.x, grid.originX, grid.nx) - 1, cell(max.x, grid.originX, grid.nx) + 1];
  const [y0, y1] = [cell(min.y, grid.originY, grid.ny) - 1, cell(max.y, grid.originY, grid.ny) + 1];
  const loops = traceOutlines(x1 - x0 + 1, y1 - y0 + 1, (x, y) => {
    const [ix, iy] = [x + x0, y + y0];
    return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny && roomIds[iy * grid.nx + ix] === id;
  });
  const size = (loop: ReadonlyArray<readonly [number, number]>): number => Math.abs(loop.reduce((sum, [x, y], index) => sum + x * loop[(index + 1) % loop.length][1] - loop[(index + 1) % loop.length][0] * y, 0));
  const widest = loops.reduce<(typeof loops)[number] | null>((best, loop) => (best && size(best) >= size(loop) ? best : loop), null);
  return widest ? simplifyLoop(widest, SMOOTH_CELLS).map(([x, y]) => ({ x: grid.originX + (x + x0) * grid.cell, y: grid.originY + (y + y0) * grid.cell })) : [];
}

/** Boceto de una planta medida. `null` si no hay muros ni estancias que dibujar. */
export function sketchOfAnalysis(analysis: PlanAnalysis, scope: FloorScope = {}): PlanSketch | null {
  const base = scope.drawing ? sketchOfDrawing(scope.drawing) : null;
  const origin = base && scope.drawing ? sketchOrigin(scope.drawing) : null;
  const { angleDeg, pivot } = analysis.alignment;
  const angle = (angleDeg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  /** De la medición a milímetros con la Y hacia abajo. Un plano dibujado aquí vuelve a su postura si se enderezó para medirlo. */
  const toSketch = (p: Point2): Spot => {
    if (!origin) return { x: p.x * 1000, y: -p.y * 1000 };
    const [x, y] = [p.x - pivot.x, p.y - pivot.y];
    return { x: (pivot.x + x * cos - y * sin - origin.x) * 1000, y: (-(pivot.y + x * sin + y * cos) - origin.y) * 1000 };
  };
  const turned = (facing: Point2): Spot => (origin ? { x: facing.x * cos - facing.y * sin, y: -(facing.x * sin + facing.y * cos) } : { x: facing.x, y: -facing.y });

  const rooms = analysis.rooms.filter((room) => !scope.rooms || scope.rooms.has(room.id));
  if (rooms.length === 0 && analysis.geometry.walls.length === 0) return null;

  // ----- Muros y estancias -----
  let walls: Path[] = [];
  let openings: Path[] = [];
  let sketchRooms: SketchRoom[] = [];
  if (base) {
    openings = base.openings;
    sketchRooms = base.rooms;
  } else {
    const window = scope.rooms
      ? rooms.reduce(
          (box, room) => ({
            minX: Math.min(box.minX, room.min.x - UNIT_MARGIN_M),
            minY: Math.min(box.minY, room.min.y - UNIT_MARGIN_M),
            maxX: Math.max(box.maxX, room.max.x + UNIT_MARGIN_M),
            maxY: Math.max(box.maxY, room.max.y + UNIT_MARGIN_M),
          }),
          { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
        )
      : null;
    const strokes = (list: ReadonlyArray<Segment>): Stroke[] =>
      list.flatMap((segment) => {
        const kept = window ? clipStroke(segment, window) : segment;
        return kept ? [{ a: toSketch(kept.a), b: toSketch(kept.b) }] : [];
      });
    walls = chain(strokes(analysis.geometry.walls));
    openings = chain(strokes([...analysis.geometry.openings, ...analysis.geometry.doorLeaves]));
    const outdoors = openAirRooms(analysis.rooms);
    sketchRooms = rooms.map((room) => ({
      name: sentenceName(room.name).slice(0, 120),
      areaM2: Math.round(room.areaM2 * 100) / 100,
      open: outdoors.has(room.id),
      outline: outlineOfRoom(analysis, room.id, room.min, room.max).flatMap((p) => {
        const spot = toSketch(p);
        return [Math.round(spot.x), Math.round(spot.y)];
      }),
    }));
  }

  // ----- Instalación -----
  const inCircuit = (id: string | null): boolean => id !== null && (!scope.circuits || scope.circuits.has(id));
  const shortId = (id: string): string => id.replace(/^.* · /, "");
  const points: SketchPoint[] = analysis.points.flatMap((point) => {
    if (scope.rooms && !scope.rooms.has(point.roomId) && !inCircuit(point.circuitId)) return [];
    const placed = placeOf(analysis, point);
    if (!placed) return [];
    const spot = toSketch(placed.at);
    return [
      {
        block: placed.block.name,
        x: Math.round(spot.x),
        y: Math.round(spot.y),
        facing: placed.facing ? degreesOf(turned(placed.facing)) : -90,
        circuit: point.circuitId !== null ? shortId(point.circuitId).slice(0, 120) : "",
      },
    ];
  });
  const circuits: SketchCircuit[] = analysis.circuits
    .filter((circuit) => inCircuit(circuit.id))
    .map((circuit: PlanCircuit) => ({
      id: shortId(circuit.id).slice(0, 120),
      code: circuit.code.slice(0, 120),
      name: circuit.name.slice(0, 120),
      breakerA: circuit.breakerA,
      sectionMm2: circuit.sectionMm2,
      conduitMm: circuit.conduitMm,
      conduitM: Math.round((circuit.whole?.conduitOrderM ?? circuit.conduitOrderM) * 100) / 100,
      points: circuit.whole?.points ?? circuit.countedPoints,
      runs: chain(circuit.segments.map((segment) => ({ a: toSketch(segment.a), b: toSketch(segment.b) }))),
    }));

  return slim(
    settle({
      version: PLAN_SKETCH_VERSION,
      floor: (scope.floor ?? "").slice(0, 120),
      width: base?.width ?? 1,
      height: base?.height ?? 1,
      solid: base?.solid ?? null,
      walls,
      openings,
      rooms: sketchRooms,
      points,
      circuits,
      routeLevel: circuits.length > 0 ? analysis.options.routeLevel : null,
    }),
  );
}

/** Pone el origen en la esquina de lo dibujado y mide el conjunto (hay puntos y tubos que asoman por fuera de los muros). */
function settle(sketch: PlanSketch): PlanSketch {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (values: Path) => {
    for (let index = 0; index + 1 < values.length; index += 2) {
      minX = Math.min(minX, values[index]);
      maxX = Math.max(maxX, values[index]);
      minY = Math.min(minY, values[index + 1]);
      maxY = Math.max(maxY, values[index + 1]);
    }
  };
  sketch.solid?.outline.forEach(grow);
  sketch.walls.forEach(grow);
  sketch.openings.forEach(grow);
  sketch.rooms.forEach((room) => grow(room.outline));
  sketch.circuits.forEach((circuit) => circuit.runs.forEach(grow));
  sketch.points.forEach((point) => grow([point.x, point.y]));
  if (!Number.isFinite(minX)) return sketch;
  const move = (values: Path): Path => values.map((value, index) => value - (index % 2 === 0 ? minX : minY));
  return {
    ...sketch,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    solid: sketch.solid && { outline: sketch.solid.outline.map(move), holes: sketch.solid.holes.map(move), gaps: sketch.solid.gaps.map(move) },
    walls: sketch.walls.map(move),
    openings: sketch.openings.map(move),
    rooms: sketch.rooms.map((room) => ({ ...room, outline: move(room.outline) })),
    points: sketch.points.map((point) => ({ ...point, x: point.x - minX, y: point.y - minY })),
    circuits: sketch.circuits.map((circuit) => ({ ...circuit, runs: circuit.runs.map(move) })),
  };
}

/** Bocetos de una unidad (vivienda, local u oficina), uno por cada planta en la que tiene algo. */
export function sketchesOfUnit(building: BuildingAnalysis, unitKey: string, drawing: PlanDrawing | null = null): PlanSketch[] {
  const unit = building.units.find((item) => item.key === unitKey);
  if (!unit) return [];
  if (building.single) {
    const sketch = sketchOfAnalysis(building.floors[0].analysis, { drawing });
    return sketch ? [sketch] : [];
  }
  const circuits = new Set(unit.circuitIds);
  const parts = unit.parts.filter((part) => part.rooms.length > 0);
  return parts.flatMap((part) => {
    const floor = building.floors.find((item) => item.key === part.floorKey);
    const sketch = floor && sketchOfAnalysis(floor.analysis, { rooms: new Set(part.rooms), circuits, floor: parts.length > 1 ? `${unit.name}, ${floor.name}` : unit.name });
    return sketch ? [sketch] : [];
  });
}
