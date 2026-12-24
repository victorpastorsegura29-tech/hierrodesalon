// Escena del modelo: de la medición a las piezas que se dibujan en 3D.
//
// Aquí no se mide nada. Se parte de lo que ya ha calculado `analizar.ts`
// (estancias, puntos, circuitos y su trazado en planta) y se decide cómo se
// enseña: a qué altura va el tubo de cada circuito para que no se tapen, cómo
// salen ordenados del cuadro, qué tramos se dibujan apoyados en la cara de una
// pared, sobre qué pared se coloca cada mecanismo, qué caras de muro dan a una
// estancia y dónde están los huecos de paso.
//
// Todas las distancias de este archivo son criterios de dibujo: no son valores
// normativos ni cambian ningún resultado de la medición.

import type { PlanAnalysis, PlanCircuit, PlanPoint } from "./analizar";
import type { Segment } from "./aplanar";
import { isDeclaredOutside } from "./huecos-declarados";
import { closestOnSegment, findOpenings, LEAF_NEAR_M, lintelHeight, lookBeyond, NARROW_OPENING_M, openAirRooms, segmentGap, type Opening, type StreetLevel } from "./carpinteria";
import type { PointKind } from "./clasificar";
import type { Point2 } from "./dxf";
import { rasterizeSegments, type FloorMap } from "./estancias";
import { openDrawnWindows } from "./ventanas";

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Separación en altura entre el tubo de un circuito y el del siguiente, en metros. */
export const LEVEL_PITCH_M = 0.03;
/** Distancia del primer tubo al techo (o al suelo), en metros. */
export const LEVEL_MARGIN_M = 0.035;
/** Altura máxima que puede ocupar todo el paquete de tubos, en metros. */
const LEVEL_STACK_MAX_M = 0.45;
/** Separación entre los tubos que salen del cuadro, en metros. */
export const MANIFOLD_PITCH_M = 0.028;
/** Ancho mínimo con el que se dibuja un cuadro, en metros. */
const PANEL_MIN_WIDTH_M = 0.3;
/** Un mecanismo dibujado a menos de esto de una pared se coloca sobre ella. */
export const WALL_SNAP_M = 0.35;
/** Holgura que se deja entre un tubo apoyado en una pared y la pared, en metros. */
export const WALL_CLEARANCE_M = 0.001;
/** Un tramo cuyo tubo queda a menos de esto de una cara de muro se dibuja apoyado en ella. */
export const WALL_HUG_REACH_M = 0.006;
/** Para apoyarse en una cara, el tramo tiene que ir junto a ella al menos este largo (o la mitad del suyo). */
const WALL_HUG_MIN_OVERLAP_M = 0.05;
/** Dos caras de muro a menos de esto una de otra, y paralelas, son el mismo plano. */
const SAME_PLANE_M = 0.001;
/** Dos piezas de tubo a menos de esto ya se tocan: no hace falta enlace entre ellas. */
const JOIN_GAP_M = 0.002;
/** Puntas de tramo a menos de esto son el mismo nudo del recorrido. */
const NODE_M = 0.0015;
/** Altura a la que se dibujan las tomas de telecomunicaciones (no se cablean aquí). */
const TELECOM_HEIGHT_M = 0.3;
/** Altura a la que se dibuja un punto de recarga de vehículo (no se calcula aquí). */
const EV_HEIGHT_M = 1.2;
/** Grosor con el que se dibuja el aislamiento de un conductor, en milímetros (orientativo). */
export const DRAWN_INSULATION_MM = 0.8;
/** El radio de un conductor dibujado no pasa de esta parte del radio del tubo, para que quepan los tres. */
const WIRE_MAX_FRACTION = 0.24;

/** Longitud de los trozos en que se parte un muro para ver a qué da cada uno. */
const FACE_PIECE_M = 0.06;
/** A qué distancias de la línea del muro se mira si hay estancia. */
const FACE_PROBES_M = [0.05, 0.09];
/** Superficie máxima del suelo de un hueco, en m² (por encima es otra cosa). */
const POCKET_MAX_AREA_M2 = 2.5;

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface Point3 {
  x: number;
  y: number;
  /** Altura sobre el suelo, en metros. */
  h: number;
}

/**
 * Qué es cada tramo de tubo dibujado:
 *  - `riser`: del cuadro al nivel del circuito (medido);
 *  - `route`: recorrido en planta (medido);
 *  - `drop`: bajada o subida hasta un punto (medida);
 *  - `link`: enlace corto que solo existe en el dibujo, para llevar el tubo a
 *    la pared, repartir las salidas del cuadro o unir en una esquina dos
 *    tramos que van apoyados en paredes distintas.
 */
export type RunPart = "riser" | "route" | "drop" | "link";

export interface TubeRun {
  a: Point3;
  b: Point3;
  part: RunPart;
  /** Punto al que pertenece el tramo (bajadas, salida del cuadro y enlaces junto a un punto). */
  pointId: number | null;
}

export interface CircuitScene {
  id: string;
  code: string;
  /** Altura a la que se dibuja su recorrido horizontal, en metros. */
  levelM: number;
  /** Radio exterior del tubo, en metros. */
  conduitRadiusM: number;
  /** Radio con el que se dibuja cada conductor (cobre más aislamiento), en metros. */
  wireRadiusM: number;
  runs: TubeRun[];
}

export type MountKind = "wall" | "ceiling" | "free";

export interface PointScene {
  id: number;
  kind: PointKind;
  /** Si está en un baño o una cocina (los enchufes de ahí llevan otro símbolo). */
  wet: boolean;
  circuitId: string | null;
  /** Dónde se dibuja: sobre la pared, si tiene una cerca. */
  position: Point3;
  mount: MountKind;
  /** Hacia dónde mira en planta (vector unitario). Solo si va en una pared. */
  facing: Point2 | null;
  /** Ancho del cuadro, en metros. Solo en los cuadros. */
  widthM: number | null;
  /** Circuitos que salen del cuadro, en el orden en que se reparten. Solo en los cuadros. */
  circuitIds: string[];
}

/** A qué lado de la línea (mirando de `a` a `b`) hay una estancia. */
export type FaceSide = "left" | "right" | "both" | "none";

export interface WallFace {
  a: Point2;
  b: Point2;
  side: FaceSide;
  /** Alturas entre las que va la cara, en metros. */
  fromM: number;
  toM: number;
}

export interface UprightPanel {
  a: Point2;
  b: Point2;
  /** Altura hasta la que llega, en metros. */
  toM: number;
}

export interface PlanScene {
  ceilingM: number;
  routeLevel: "ceiling" | "floor";
  circuits: CircuitScene[];
  points: PointScene[];
  /** Caras de muro y dinteles de los huecos. */
  faces: WallFace[];
  /** Vidrios de los huecos de fachada. */
  glass: UprightPanel[];
  /** Hojas de puerta. */
  leaves: UprightPanel[];
  /** Huecos con su forma: puertas, ventanas, balconeras y pasos. */
  openings: Opening[];
  /** 1 = la celda es el suelo de un hueco de puerta o de ventana. */
  threshold: Uint8Array;
  /** 1 = por esa celda se puede caminar en el recorrido interior (una ventana con antepecho no se atraviesa). */
  walkable: Uint8Array;
  /** Rectángulo que ocupa la planta, en metros. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

// ---------------------------------------------------------------------------
// Utilidades sobre la cuadrícula de la planta
// ---------------------------------------------------------------------------

/** Índice de la celda en la que cae un punto, o −1 si queda fuera de la cuadrícula. */
export function cellIndexAt(floor: FloorMap, x: number, y: number): number {
  const { grid } = floor;
  const ix = Math.floor((x - grid.originX) / grid.cell);
  const iy = Math.floor((y - grid.originY) / grid.cell);
  return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? iy * grid.nx + ix : -1;
}

/** Estancia que hay exactamente en un punto (0 = ninguna). */
export function roomIdAt(floor: FloorMap, x: number, y: number): number {
  const index = cellIndexAt(floor, x, y);
  return index < 0 ? 0 : floor.roomIds[index];
}

const distance = (p: Point2, q: Point2): number => Math.hypot(p.x - q.x, p.y - q.y);

// ---------------------------------------------------------------------------
// Caras de muro
// ---------------------------------------------------------------------------

/**
 * Parte cada línea en trozos y mira a qué lado tiene una estancia. Así, vista
 * desde fuera, una pared solo tapa cuando se la mira desde su estancia.
 */
function classifyFaces(floor: FloorMap, segments: Segment[], fromM: number, toM: number): WallFace[] {
  const faces: WallFace[] = [];
  for (const segment of segments) {
    const dx = segment.b.x - segment.a.x;
    const dy = segment.b.y - segment.a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    // Normal hacia la izquierda de a→b.
    const nx = -dy / length;
    const ny = dx / length;
    const pieces = Math.max(1, Math.ceil(length / FACE_PIECE_M));
    const sides: FaceSide[] = [];
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces;
      const mx = segment.a.x + dx * t;
      const my = segment.a.y + dy * t;
      const left = FACE_PROBES_M.some((reach) => roomIdAt(floor, mx + nx * reach, my + ny * reach) > 0);
      const right = FACE_PROBES_M.some((reach) => roomIdAt(floor, mx - nx * reach, my - ny * reach) > 0);
      sides.push(left && right ? "both" : left ? "left" : right ? "right" : "none");
    }
    // Un trozo sin estancia pegado a otro que sí la tiene es el encuentro con
    // un tabique: se le da el mismo lado para no dejar una rendija.
    const settled = sides.map((side, i) => {
      if (side !== "none") return side;
      const before = i > 0 ? sides[i - 1] : "none";
      const after = i + 1 < pieces ? sides[i + 1] : "none";
      return before !== "none" ? before : after;
    });
    let start = 0;
    for (let i = 1; i <= pieces; i++) {
      if (i < pieces && settled[i] === settled[start]) continue;
      const from = start / pieces;
      const to = i / pieces;
      faces.push({
        a: { x: segment.a.x + dx * from, y: segment.a.y + dy * from },
        b: { x: segment.a.x + dx * to, y: segment.a.y + dy * to },
        side: settled[start],
        fromM,
        toM,
      });
      start = i;
    }
  }
  return faces;
}

// ---------------------------------------------------------------------------
// Huecos
// ---------------------------------------------------------------------------

/**
 * Suelo de los huecos: las zonas sin estancia que quedan encerradas entre los
 * cierres de un hueco y sus jambas, y las propias líneas de cierre. En el
 * modelo se pintan como paso, no como muro, y se puede caminar por ellas.
 */
function findThresholds(floor: FloorMap, walls: Segment[], closures: Segment[]): Uint8Array {
  const { grid, inside, roomIds, blocked } = floor;
  const count = grid.nx * grid.ny;
  const threshold = new Uint8Array(count);
  if (closures.length === 0) return threshold;
  const closureCells = rasterizeSegments(floor, closures);
  const wallCells = rasterizeSegments(floor, walls);
  for (let i = 0; i < count; i++) if (closureCells[i] === 1 && wallCells[i] === 0 && inside[i] === 1 && roomIds[i] === 0) threshold[i] = 1;

  // Bolsas de celdas libres sin estancia: cada una es grueso de muro o suelo de un hueco.
  const seen = new Uint8Array(count);
  const stack: number[] = [];
  const maxCells = POCKET_MAX_AREA_M2 / (grid.cell * grid.cell);
  const free = (i: number): boolean => inside[i] === 1 && roomIds[i] === 0 && blocked[i] === 0 && wallCells[i] === 0;
  for (let seed = 0; seed < count; seed++) {
    if (seen[seed] === 1 || !free(seed)) continue;
    const cells: number[] = [];
    let closureContacts = 0;
    let wallContacts = 0;
    seen[seed] = 1;
    stack.push(seed);
    while (stack.length > 0) {
      const cell = stack.pop()!;
      cells.push(cell);
      const ix = cell % grid.nx;
      const iy = (cell - ix) / grid.nx;
      for (let direction = 0; direction < 4; direction++) {
        const x = ix + (direction === 0 ? -1 : direction === 1 ? 1 : 0);
        const y = iy + (direction === 2 ? -1 : direction === 3 ? 1 : 0);
        if (x < 0 || y < 0 || x >= grid.nx || y >= grid.ny) continue;
        const next = y * grid.nx + x;
        if (blocked[next] === 1 || wallCells[next] === 1) {
          if (closureCells[next] === 1 && wallCells[next] === 0) closureContacts++;
          else wallContacts++;
          continue;
        }
        if (seen[next] === 1 || !free(next)) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    const contacts = closureContacts + wallContacts;
    if (cells.length <= maxCells && contacts > 0 && closureContacts >= 0.3 * contacts) for (const cell of cells) threshold[cell] = 1;
  }
  return threshold;
}

/** El suelo de un hueco de fachada es paso de una cara a otra del muro, también debajo de las líneas con las que se dibujó la ventana. */
function openFloor(floor: FloorMap, opening: Opening, threshold: Uint8Array) {
  const { grid, inside, roomIds } = floor;
  const ux = (opening.b.x - opening.a.x) / opening.widthM;
  const uy = (opening.b.y - opening.a.y) / opening.widthM;
  const half = opening.thicknessM / 2;
  const cell = (value: number, origin: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor((value - origin) / grid.cell)));
  for (let iy = cell(Math.min(opening.a.y, opening.b.y) - half, grid.originY, grid.ny); iy <= cell(Math.max(opening.a.y, opening.b.y) + half, grid.originY, grid.ny); iy++) {
    for (let ix = cell(Math.min(opening.a.x, opening.b.x) - half, grid.originX, grid.nx); ix <= cell(Math.max(opening.a.x, opening.b.x) + half, grid.originX, grid.nx); ix++) {
      const index = iy * grid.nx + ix;
      if (inside[index] !== 1 || roomIds[index] > 0) continue;
      const px = grid.originX + (ix + 0.5) * grid.cell - opening.a.x;
      const py = grid.originY + (iy + 0.5) * grid.cell - opening.a.y;
      const along = px * ux + py * uy;
      // A una celda de cada jamba, para no comerse el muro.
      if (along > grid.cell && along < opening.widthM - grid.cell && Math.abs(px * uy - py * ux) <= half) threshold[index] = 1;
    }
  }
}

/** Quita del suelo de paso el de una ventana con antepecho. */
function closeSill(floor: FloorMap, opening: Opening, walkable: Uint8Array) {
  const { grid, roomIds } = floor;
  const ux = (opening.b.x - opening.a.x) / opening.widthM;
  const uy = (opening.b.y - opening.a.y) / opening.widthM;
  const half = opening.thicknessM / 2 + 2 * grid.cell;
  const xs = [opening.a.x, opening.b.x].sort((p, q) => p - q);
  const ys = [opening.a.y, opening.b.y].sort((p, q) => p - q);
  const cell = (value: number, origin: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor((value - origin) / grid.cell)));
  for (let iy = cell(ys[0] - half, grid.originY, grid.ny); iy <= cell(ys[1] + half, grid.originY, grid.ny); iy++) {
    for (let ix = cell(xs[0] - half, grid.originX, grid.nx); ix <= cell(xs[1] + half, grid.originX, grid.nx); ix++) {
      const index = iy * grid.nx + ix;
      if (roomIds[index] > 0) continue;
      const px = grid.originX + (ix + 0.5) * grid.cell - opening.a.x;
      const py = grid.originY + (iy + 0.5) * grid.cell - opening.a.y;
      const along = px * ux + py * uy;
      if (along >= -grid.cell && along <= opening.widthM + grid.cell && Math.abs(px * uy - py * ux) <= half) walkable[index] = 0;
    }
  }
}

// ---------------------------------------------------------------------------
// Mecanismos
// ---------------------------------------------------------------------------

/** Altura a la que se dibuja un punto. */
function drawnHeight(point: PlanPoint, ceilingM: number): number {
  if (point.kind === "light") return ceilingM;
  if (point.kind === "telecom") return Math.min(TELECOM_HEIGHT_M, ceilingM);
  if (point.kind === "ev") return Math.min(EV_HEIGHT_M, ceilingM);
  return Math.min(point.heightM, ceilingM);
}

/**
 * Pared sobre la que va un mecanismo: la más cercana que dé a su estancia (o,
 * si no se sabe cuál es, a cualquier estancia). Devuelve el punto de la pared
 * y hacia dónde mira el mecanismo.
 */
export function findWall(floor: FloorMap, walls: Segment[], point: Pick<PlanPoint, "position" | "roomId">): { at: Point2; facing: Point2 } | null {
  let best: { at: Point2; facing: Point2; gap: number; own: boolean } | null = null;
  for (const wall of walls) {
    const dx = wall.b.x - wall.a.x;
    const dy = wall.b.y - wall.a.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.04) continue;
    const at = closestOnSegment(point.position, wall);
    const gap = distance(at, point.position);
    if (gap > WALL_SNAP_M) continue;
    if (best && best.own && gap >= best.gap) continue;
    const ux = dx / length;
    const uy = dy / length;
    // Se mira a los dos lados de la pared, también un poco antes y un poco
    // después por si el punto cae justo en un encuentro de muros.
    const roomOn = (sign: number): number => {
      let any = 0;
      for (const along of [0, -0.06, 0.06]) {
        for (const reach of [0.05, 0.09, 0.14]) {
          const id = roomIdAt(floor, at.x + ux * along - uy * reach * sign, at.y + uy * along + ux * reach * sign);
          if (id === 0) continue;
          if (id === point.roomId) return id;
          any = any === 0 ? id : any;
        }
      }
      return any;
    };
    const left = roomOn(1);
    const right = roomOn(-1);
    if (left === 0 && right === 0) continue;
    const own = point.roomId > 0 && (left === point.roomId || right === point.roomId);
    if (best && ((best.own && !own) || (best.own === own && gap >= best.gap))) continue;
    let sign: number;
    if (own && left === point.roomId && right !== point.roomId) sign = 1;
    else if (own && right === point.roomId && left !== point.roomId) sign = -1;
    else if (left !== 0 && right === 0) sign = 1;
    else if (right !== 0 && left === 0) sign = -1;
    else {
      // Estancia a los dos lados: manda el lado en el que está dibujado el símbolo.
      const across = (point.position.x - at.x) * -uy + (point.position.y - at.y) * ux;
      sign = across >= 0 ? 1 : -1;
    }
    best = { at, facing: { x: -uy * sign, y: ux * sign }, gap, own };
  }
  return best ? { at: best.at, facing: best.facing } : null;
}

/** Radio con el que se dibuja un conductor de una sección dada dentro de un tubo. */
export function drawnWireRadiusM(sectionMm2: number, conduitRadiusM: number): number {
  // Diámetro del cobre como si fuera un hilo macizo de esa sección.
  const copperDiameterMm = 2 * Math.sqrt(sectionMm2 / Math.PI);
  const radius = (copperDiameterMm / 2 + DRAWN_INSULATION_MM) / 1000;
  return Math.min(radius, conduitRadiusM * WIRE_MAX_FRACTION);
}

// ---------------------------------------------------------------------------
// Tubos apoyados en la pared
// ---------------------------------------------------------------------------

/**
 * Cuánto hay que mover en planta un tramo del recorrido para que su tubo quede
 * apoyado en la cara del muro junto al que va.
 *
 * El trazado pasa por el eje de los mecanismos, y estos suelen estar dibujados
 * sobre la línea de la pared: sin moverlo, el tubo quedaría con medio cuerpo
 * dentro del muro y de cerca no se verían sus conductores. El tramo solo se
 * traslada de lado (mismo largo y misma dirección), así que los metros
 * dibujados siguen siendo los medidos.
 *
 * `pickSide` decide el lado cuando la pared tiene estancia a los dos lados:
 * recibe la normal hacia la izquierda del tramo y devuelve +1 (ese lado) o −1.
 */
function wallShift(segment: Segment, faces: WallFace[], levelM: number, radiusM: number, pickSide: (normal: Point2) => number): Point2 {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return { x: 0, y: 0 };
  const ux = dx / length;
  const uy = dy / length;
  // Normal hacia la izquierda del tramo.
  const normal = { x: -uy, y: ux };
  const reach = radiusM + WALL_HUG_REACH_M;
  // Planos de muro junto a los que va el tramo. `roomSign` dice a qué lado de
  // ese plano está la estancia (+1 = hacia la normal, 0 = a los dos lados).
  const planes: Array<{ across: number; roomSign: number; overlap: number }> = [];
  for (const face of faces) {
    if (face.side === "none" || levelM < face.fromM || levelM > face.toM) continue;
    const fx = face.b.x - face.a.x;
    const fy = face.b.y - face.a.y;
    if (fx * fx + fy * fy < 1e-12) continue;
    // Distancia de cada punta de la cara a la línea del tramo: si las dos
    // coinciden, la cara es paralela al tramo.
    const acrossA = (face.a.x - segment.a.x) * normal.x + (face.a.y - segment.a.y) * normal.y;
    const acrossB = (face.b.x - segment.a.x) * normal.x + (face.b.y - segment.a.y) * normal.y;
    if (Math.abs(acrossA - acrossB) > SAME_PLANE_M) continue;
    const across = (acrossA + acrossB) / 2;
    if (Math.abs(across) > reach) continue;
    const alongA = (face.a.x - segment.a.x) * ux + (face.a.y - segment.a.y) * uy;
    const alongB = (face.b.x - segment.a.x) * ux + (face.b.y - segment.a.y) * uy;
    const overlap = Math.min(length, Math.max(alongA, alongB)) - Math.max(0, Math.min(alongA, alongB));
    if (overlap <= 1e-6) continue;
    const sameWay = fx * ux + fy * uy >= 0 ? 1 : -1;
    const roomSign = face.side === "both" ? 0 : sameWay * (face.side === "left" ? 1 : -1);
    const plane = planes.find((item) => item.roomSign === roomSign && Math.abs(item.across - across) <= SAME_PLANE_M);
    if (plane) plane.overlap += overlap;
    else planes.push({ across, roomSign, overlap });
  }
  // Un trozo con estancia a los dos lados, en el mismo plano que otro que solo
  // la tiene a uno, sigue a ese: así el tubo no sale al exterior a mitad de pared.
  for (const plane of planes) {
    if (plane.roomSign !== 0) continue;
    const oneSided = planes.filter((item) => item.roomSign !== 0 && Math.abs(item.across - plane.across) <= SAME_PLANE_M);
    if (oneSided.length !== 1) continue;
    oneSided[0].overlap += plane.overlap;
    plane.overlap = 0;
  }
  let best: { across: number; roomSign: number; overlap: number } | null = null;
  for (const plane of planes) if (!best || plane.overlap > best.overlap) best = plane;
  if (!best || best.overlap < Math.min(WALL_HUG_MIN_OVERLAP_M, length / 2)) return { x: 0, y: 0 };
  const roomSign = best.roomSign !== 0 ? best.roomSign : pickSide(normal) >= 0 ? 1 : -1;
  const move = best.across + roomSign * (radiusM + WALL_CLEARANCE_M);
  return { x: normal.x * move, y: normal.y * move };
}

/** Un punto de un circuito y el pie de su bajada (o de la subida, si es el cuadro). */
interface Tap {
  pointId: number;
  /** Dónde está en el trazado medido. */
  source: Point2;
  /** Dónde arranca en planta su tramo vertical dibujado. */
  foot: Point2;
}

/** Punto en el que se cortan dos rectas (punto y dirección), o null si son casi paralelas. */
function crossingOf(p: Point2, u: Point2, q: Point2, v: Point2): Point2 | null {
  const cross = u.x * v.y - u.y * v.x;
  if (Math.abs(cross) < 0.3) return null;
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / cross;
  // Más lejos que esto no es el encuentro de dos tramos trasladados unos milímetros.
  if (Math.abs(t) > 0.3) return null;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
}

/**
 * Enlaces que hacen falta para que el tubo de un circuito siga siendo continuo
 * una vez trasladados sus tramos a la cara de las paredes.
 *
 * En cada nudo del recorrido medido (donde se juntan tramos, o donde hay un
 * punto) se mira dónde han quedado las piezas que se juntaban allí: los tramos
 * y el pie de la bajada. Si ya se tocan no se añade nada; si no, se unen con
 * un enlace corto, que solo existe en el dibujo.
 */
function joinRuns(original: Segment[], shifted: Segment[], taps: Tap[]): Array<{ a: Point2; b: Point2; pointId: number | null }> {
  const links: Array<{ a: Point2; b: Point2; pointId: number | null }> = [];
  const link = (a: Point2, b: Point2, pointId: number | null) => {
    if (distance(a, b) > JOIN_GAP_M) links.push({ a, b, pointId });
  };
  if (original.length === 0) {
    // Sin recorrido en planta: todo sale del mismo sitio.
    for (let i = 1; i < taps.length; i++) link(taps[0].foot, taps[i].foot, taps[i].pointId);
    return links;
  }

  // Nudos: las puntas de los tramos y los sitios en los que hay un punto.
  const nodes: Array<{ at: Point2; taps: Tap[] }> = [];
  const nodeAt = (at: Point2) => {
    let node = nodes.find((item) => distance(item.at, at) <= NODE_M);
    if (!node) {
      node = { at, taps: [] };
      nodes.push(node);
    }
    return node;
  };
  for (const segment of original) {
    nodeAt(segment.a);
    nodeAt(segment.b);
  }
  for (const tap of taps) {
    let nearest = original[0].a;
    let gap = Infinity;
    for (const segment of original) {
      const at = closestOnSegment(tap.source, segment);
      if (distance(at, tap.source) < gap) {
        gap = distance(at, tap.source);
        nearest = at;
      }
    }
    nodeAt(nearest).taps.push(tap);
  }

  const moveOf = (index: number): Point2 => ({ x: shifted[index].a.x - original[index].a.x, y: shifted[index].a.y - original[index].a.y });
  const gapTo = (point: Point2, index: number): number => distance(point, closestOnSegment(point, shifted[index]));
  const directionOf = (index: number): Point2 => {
    const dx = shifted[index].b.x - shifted[index].a.x;
    const dy = shifted[index].b.y - shifted[index].a.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: dx / length, y: dy / length };
  };
  for (const node of nodes) {
    const pointId = node.taps.length > 0 ? node.taps[0].pointId : null;
    // Tramos que pasan por el nudo, y dónde ha quedado en cada uno el sitio
    // del nudo: su punta, o un punto de su interior si el tramo sigue de largo.
    const members: Array<{ index: number; spot: Point2 }> = [];
    original.forEach((segment, index) => {
      if (distance(closestOnSegment(node.at, segment), node.at) > NODE_M) return;
      const move = moveOf(index);
      members.push({ index, spot: { x: node.at.x + move.x, y: node.at.y + move.y } });
    });
    if (members.length === 0) continue;

    // Centro del nudo en el dibujo: el cruce de dos tramos que llegan en
    // direcciones distintas o, si todos van en la misma, el sitio del primero.
    let hub = members[0].spot;
    let found = false;
    for (let i = 0; i < members.length && !found; i++) {
      for (let j = i + 1; j < members.length && !found; j++) {
        const crossing = crossingOf(members[i].spot, directionOf(members[i].index), members[j].spot, directionOf(members[j].index));
        if (!crossing) continue;
        hub = crossing;
        found = true;
      }
    }

    // Tramos que ya pasan por el centro, y los que tocan a alguno de esos.
    const joined = members.map(({ index }) => gapTo(hub, index) <= JOIN_GAP_M);
    for (let changed = true; changed; ) {
      changed = false;
      for (let i = 0; i < members.length; i++) {
        if (joined[i]) continue;
        if (!members.some(({ index }, j) => joined[j] && gapTo(members[i].spot, index) <= JOIN_GAP_M)) continue;
        joined[i] = true;
        changed = true;
      }
    }
    // Los demás se llevan hasta el centro.
    members.forEach(({ spot }, i) => {
      if (!joined[i]) link(spot, hub, pointId);
    });

    // El pie de cada bajada, desde la pieza del nudo que le quede más cerca.
    for (const tap of node.taps) {
      let from = hub;
      let gap = distance(hub, tap.foot);
      for (const { index } of members) {
        const at = closestOnSegment(tap.foot, shifted[index]);
        if (distance(at, tap.foot) < gap) {
          gap = distance(at, tap.foot);
          from = at;
        }
      }
      link(from, tap.foot, tap.pointId);
    }
  }
  return links;
}

// ---------------------------------------------------------------------------
// Escena
// ---------------------------------------------------------------------------

/** Prepara todo lo que se dibuja en el modelo 3D a partir de una medición. */
export function buildPlanScene(analysis: PlanAnalysis, street?: StreetLevel): PlanScene {
  const { floor, options } = analysis;
  const { walls, doorLeaves } = analysis.geometry;
  const ceilingM = options.ceilingHeightM;
  const lintelM = lintelHeight(ceilingM);
  const outdoors = openAirRooms(analysis.rooms);
  // El muro, cortado también en las ventanas que se dibujaron encima de él.
  const drawing = openDrawnWindows(analysis, outdoors);
  const { closures } = drawing;

  // ----- Muros, dinteles, vidrios y hojas -----
  const faces = classifyFaces(floor, drawing.walls, 0, ceilingM);
  const lintels: WallFace[] = [];
  const glass: UprightPanel[] = [];
  for (const closure of closures) {
    const dx = closure.b.x - closure.a.x;
    const dy = closure.b.y - closure.a.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.05) continue;
    const middle = { x: (closure.a.x + closure.b.x) / 2, y: (closure.a.y + closure.b.y) / 2 };
    const left = lookBeyond(floor, middle, -dy / length, dx / length);
    const right = lookBeyond(floor, middle, dy / length, -dx / length);
    if (left.kind !== "room" && right.kind !== "room") continue;
    const declared = closure.declared?.kind;
    const facade = left.kind !== "room" || right.kind !== "room" || outdoors.has(left.room) !== outdoors.has(right.room) || isDeclaredOutside(declared);
    const hasLeaf = declared ? declared === "door" : !drawing.windows.has(closure) && doorLeaves.some((leaf) => segmentGap(leaf, closure) <= LEAF_NEAR_M);
    if (facade || hasLeaf || (declared ? declared !== "open" : length <= NARROW_OPENING_M)) lintels.push(...classifyFaces(floor, [closure], lintelM, ceilingM));
    // El vidrio va en un hueco de fachada que no sea una puerta, y solo en la
    // cara más cercana a la estancia: si entre este cierre y la estancia hay
    // otro cierre del mismo hueco, el vidrio va en aquel.
    if (!facade || hasLeaf) continue;
    const toLeft = left.kind === "room" && !(right.kind === "room" && outdoors.has(left.room));
    const sign = toLeft ? 1 : -1;
    const reach = toLeft ? left.reachM : right.reachM;
    const behindAnother = closures.some((other) => {
      if (other === closure) return false;
      const ox = (other.a.x + other.b.x) / 2 - middle.x;
      const oy = (other.a.y + other.b.y) / 2 - middle.y;
      const toRoom = ((ox * -dy + oy * dx) / length) * sign;
      const along = (ox * dx + oy * dy) / length;
      return toRoom > 0.02 && toRoom < reach + 0.02 && Math.abs(along) < length / 2;
    });
    if (!behindAnother) glass.push({ a: closure.a, b: closure.b, toM: lintelM });
  }
  const leaves: UprightPanel[] = doorLeaves.map((leaf) => ({ a: leaf.a, b: leaf.b, toM: lintelM - 0.02 }));

  // Un tubo que pasa por delante de una ventana sigue el plano de su pared.
  const planes = [...(drawing.windows.size === 0 ? faces : classifyFaces(floor, walls, 0, ceilingM)), ...lintels];
  faces.push(...lintels);

  const openings = findOpenings(analysis, drawing, street);
  const threshold = findThresholds(floor, drawing.walls, closures);
  for (const opening of openings) if (opening.facade) openFloor(floor, opening, threshold);
  const walkable = new Uint8Array(threshold.length);
  for (let i = 0; i < walkable.length; i++) walkable[i] = floor.roomIds[i] > 0 || threshold[i] === 1 ? 1 : 0;
  for (const opening of openings) if (opening.sillM > 0) closeSill(floor, opening, walkable);

  // ----- Circuitos de cada cuadro -----
  const circuitsByPanel = new Map<number, PlanCircuit[]>();
  for (const circuit of analysis.circuits) {
    const list = circuitsByPanel.get(circuit.panelId) ?? [];
    list.push(circuit);
    circuitsByPanel.set(circuit.panelId, list);
  }

  // ----- Mecanismos -----
  const points: PointScene[] = analysis.points.map((point) => {
    const h = drawnHeight(point, ceilingM);
    const fed = point.kind === "panel" ? (circuitsByPanel.get(point.id) ?? []) : [];
    const base = {
      id: point.id,
      kind: point.kind,
      wet: point.wet,
      circuitId: point.circuitId,
      widthM: point.kind === "panel" ? Math.max(PANEL_MIN_WIDTH_M, fed.length * MANIFOLD_PITCH_M + 0.05) : null,
      circuitIds: fed.map((circuit) => circuit.id),
    };
    if (point.kind === "light") return { ...base, position: { ...point.position, h }, mount: "ceiling" as const, facing: null };
    const wall = findWall(floor, walls, point);
    if (!wall) return { ...base, position: { ...point.position, h }, mount: "free" as const, facing: null };
    return { ...base, position: { ...wall.at, h }, mount: "wall" as const, facing: wall.facing };
  });
  const drawnById = new Map(points.map((point) => [point.id, point]));
  const sourceById = new Map(analysis.points.map((point) => [point.id, point]));

  // ----- Tubos -----
  const count = analysis.circuits.length;
  const pitch = Math.min(LEVEL_PITCH_M, LEVEL_STACK_MAX_M / Math.max(1, count));
  const circuits: CircuitScene[] = analysis.circuits.map((circuit, index) => {
    const levelM = options.routeLevel === "ceiling" ? ceilingM - LEVEL_MARGIN_M - index * pitch : LEVEL_MARGIN_M + index * pitch;
    const conduitRadiusM = circuit.conduitMm / 2000;
    // Separación entre el eje de un tubo apoyado en una pared y la pared.
    const standoffM = conduitRadiusM + WALL_CLEARANCE_M;
    const runs: TubeRun[] = [];
    const level = (point: Point2): Point3 => ({ x: point.x, y: point.y, h: levelM });
    /** Pie de la bajada: apoyado en la pared si el mecanismo va en ella. */
    const footOf = (drawn: PointScene, source: PlanPoint, lateralM: number): Point2 => {
      if (drawn.mount !== "wall" || !drawn.facing) return { x: source.position.x + lateralM, y: source.position.y };
      return {
        x: drawn.position.x - drawn.facing.y * lateralM + drawn.facing.x * standoffM,
        y: drawn.position.y + drawn.facing.x * lateralM + drawn.facing.y * standoffM,
      };
    };

    // Puntos del circuito con el pie de su tramo vertical. El primero es el
    // cuadro: cada circuito sale de él por su sitio, en fila.
    const taps: Array<Tap & { drawn: PointScene; part: RunPart }> = [];
    const panel = drawnById.get(circuit.panelId);
    const panelSource = sourceById.get(circuit.panelId);
    if (panel && panelSource) {
      const siblings = circuitsByPanel.get(circuit.panelId) ?? [circuit];
      const lateralM = (siblings.indexOf(circuit) - (siblings.length - 1) / 2) * MANIFOLD_PITCH_M;
      taps.push({ pointId: panel.id, source: panelSource.position, foot: footOf(panel, panelSource, lateralM), drawn: panel, part: "riser" });
    }
    for (const id of circuit.pointIds) {
      const drawn = drawnById.get(id);
      const source = sourceById.get(id);
      if (drawn && source) taps.push({ pointId: id, source: source.position, foot: footOf(drawn, source, 0), drawn, part: "drop" });
    }

    // En una pared con estancia a los dos lados, el tubo va por el lado de los
    // mecanismos de este circuito que estén en ella y, si no hay ninguno, por
    // la estancia en la que el circuito tenga más puntos.
    const pickSide = (segment: Segment) => (normal: Point2): number => {
      const length = distance(segment.a, segment.b);
      const ux = (segment.b.x - segment.a.x) / length;
      const uy = (segment.b.y - segment.a.y) / length;
      let vote = 0;
      for (const tap of taps) {
        if (tap.drawn.mount !== "wall" || !tap.drawn.facing) continue;
        const along = (tap.drawn.position.x - segment.a.x) * ux + (tap.drawn.position.y - segment.a.y) * uy;
        const across = (tap.drawn.position.x - segment.a.x) * normal.x + (tap.drawn.position.y - segment.a.y) * normal.y;
        if (along < -WALL_HUG_MIN_OVERLAP_M || along > length + WALL_HUG_MIN_OVERLAP_M || Math.abs(across) > conduitRadiusM + WALL_HUG_REACH_M) continue;
        const toward = tap.drawn.facing.x * normal.x + tap.drawn.facing.y * normal.y;
        if (Math.abs(toward) > 0.5) vote += Math.sign(toward);
      }
      if (vote !== 0) return vote;
      const middle = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
      const roomOn = (sign: number): number => {
        for (const reach of FACE_PROBES_M) {
          const id = roomIdAt(floor, middle.x + normal.x * reach * sign, middle.y + normal.y * reach * sign);
          if (id > 0) return id;
        }
        return 0;
      };
      const pointsIn = (roomId: number): number => (roomId === 0 ? 0 : circuit.pointIds.filter((id) => sourceById.get(id)?.roomId === roomId).length);
      return pointsIn(roomOn(1)) >= pointsIn(roomOn(-1)) ? 1 : -1;
    };

    // Recorrido en planta: cada tramo medido, trasladado a la cara de su pared.
    const shifted: Segment[] = circuit.segments.map((segment) => {
      const move = wallShift(segment, planes, levelM, conduitRadiusM, pickSide(segment));
      return { a: { x: segment.a.x + move.x, y: segment.a.y + move.y }, b: { x: segment.b.x + move.x, y: segment.b.y + move.y } };
    });

    const riser = taps.find((tap) => tap.part === "riser");
    if (riser) runs.push({ a: { ...riser.foot, h: riser.drawn.position.h }, b: level(riser.foot), part: "riser", pointId: riser.pointId });
    // En un edificio, el circuito que pasa a otra planta sigue por su montante hasta el techo o hasta el suelo.
    const climb = circuit.riser;
    if (climb) {
      const foot = riser?.foot ?? climb.at;
      if (climb.up) runs.push({ a: level(foot), b: { ...foot, h: ceilingM }, part: "riser", pointId: null });
      if (climb.down) runs.push({ a: level(foot), b: { ...foot, h: 0 }, part: "riser", pointId: null });
    }
    for (const segment of shifted) runs.push({ a: level(segment.a), b: level(segment.b), part: "route", pointId: null });
    for (const joint of joinRuns(circuit.segments, shifted, taps)) runs.push({ a: level(joint.a), b: level(joint.b), part: "link", pointId: joint.pointId });
    for (const tap of taps) {
      if (tap.part === "drop") runs.push({ a: level(tap.foot), b: { ...tap.foot, h: tap.drawn.position.h }, part: "drop", pointId: tap.pointId });
    }
    return { id: circuit.id, code: circuit.code, levelM, conduitRadiusM, wireRadiusM: drawnWireRadiusM(circuit.sectionMm2, conduitRadiusM), runs };
  });

  // ----- Encuadre -----
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (point: Point2) => {
    bounds.minX = Math.min(bounds.minX, point.x);
    bounds.maxX = Math.max(bounds.maxX, point.x);
    bounds.minY = Math.min(bounds.minY, point.y);
    bounds.maxY = Math.max(bounds.maxY, point.y);
  };
  for (const wall of walls) {
    grow(wall.a);
    grow(wall.b);
  }
  for (const point of analysis.points) grow(point.position);
  if (!Number.isFinite(bounds.minX)) grow({ x: 0, y: 0 });

  return { ceilingM, routeLevel: options.routeLevel, circuits, points, faces, glass, leaves, openings, threshold, walkable, bounds };
}
