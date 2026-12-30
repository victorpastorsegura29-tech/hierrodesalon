// Cableado de una unidad de un edificio: una vivienda, un local, una oficina o
// las zonas comunes, que pueden ocupar varias plantas (dúplex, unifamiliar,
// alumbrado de escalera...).
//
// Es el mismo método que en una vivienda suelta (ver `analizar.ts`), con dos
// cambios:
//   · Los tubos solo pueden ir por la propia unidad (sus estancias y los muros
//     que la rodean): nunca cruzan a la vivienda de al lado.
//   · Si la unidad tiene puntos en otra planta, el circuito sube (o baja) por
//     un montante en la vertical del cuadro y sigue por esa planta.
//
// En las viviendas los circuitos son los de la ITC-BT-25. En locales, oficinas,
// garajes y zonas comunes se reparten en alumbrado, alumbrado de emergencia,
// tomas de corriente y receptores, con los criterios de `parametros.ts`, y en
// pública concurrencia se aplica la ITC-BT-28.

import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import type { CalcWarning } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { EMERGENCY_LINE, PUBLIC_LIGHTING_MAX_SHARE } from "@/lib/normativa/edificios";
import { DWELLING_CIRCUITS, type DwellingCircuitCode, type InstallationStretch } from "@/lib/normativa/rebt";
import {
  ADDITIONAL_OF,
  baseCodeOf,
  conduitFor,
  routeTreeCost,
  splitByPosition,
  type CircuitCategory,
  type CircuitRiser,
  type FloorReading,
  type PlanCircuit,
  type PlanPoint,
} from "./analizar";
import type { Segment } from "./aplanar";
import { CIRCUIT_BY_KIND, type PointKind } from "./clasificar";
import type { Point2 } from "./dxf";
import type { FloorMap } from "./estancias";
import { PREMISES_CIRCUITS, SINGLE_PHASE_CONDUCTORS, type PlanOptions, type PremisesCircuitKind } from "./parametros";
import { buildRouteGraph, routeTree, type RouteGraph } from "./trazado";
import type { UnitType } from "./unidades";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export interface WiringFloor {
  key: string;
  reading: FloorReading;
  /** Cota del suelo, en metros. */
  elevationM: number;
  /** Altura libre de suelo a techo, en metros. */
  clearHeightM: number;
  /** Lo que hay que sumar a las coordenadas de la planta para pasarlas al edificio. */
  offset: Point2;
  /** Veces que se repite la planta (planta tipo): las copias van una encima de otra. */
  repeat: number;
  /** Altura de suelo a suelo de cada copia, en metros. */
  heightM: number;
}

/**
 * Copias de una planta por las que pasa un circuito que sale de `panelFloor`.
 * Desde un cuadro de una planta que no se repite (el de servicios generales),
 * el circuito llega a todas las copias de una planta tipo. Un cuadro de una
 * planta tipo es de una unidad que también se repite: cada copia lleva el suyo.
 */
function servedCopies(floor: WiringFloor, panelFloor: WiringFloor): number {
  return floor.key !== panelFloor.key && panelFloor.repeat === 1 ? Math.max(1, floor.repeat) : 1;
}

/** Un punto de la unidad, con la planta en la que está. */
export interface UnitMember {
  floor: WiringFloor;
  point: PlanPoint;
}

/** Lo que tiene un circuito en una planta. */
export interface CircuitPart {
  floorKey: string;
  pointIds: number[];
  segments: Segment[];
  horizontalM: number;
  verticalM: number;
  outsideM: number;
  /**
   * Montante en esta planta, o `null` si el circuito no sale de la planta:
   * dónde está (coordenadas de la planta) y si desde aquí sigue hacia arriba,
   * hacia abajo o hacia los dos lados.
   */
  riser: CircuitRiser | null;
}

export interface UnitCircuit {
  /** El circuito entero (los metros son los de todas sus plantas). */
  circuit: PlanCircuit;
  category: CircuitCategory;
  panelFloorKey: string;
  parts: CircuitPart[];
}

export interface UnitWiringInput {
  key: string;
  /** Delante del nombre de cada circuito («1ºA · C1»). Vacío = sin prefijo. */
  label: string;
  type: UnitType;
  publicConcurrence: boolean;
  /** Estancias de la unidad en cada planta. */
  rooms: Map<string, number[]>;
  /** Puntos que se cablean (los que llevan circuito). */
  members: UnitMember[];
  panels: UnitMember[];
  /** Puntos de luz que son de emergencia (clave `planta#punto`). */
  emergency: ReadonlySet<string>;
}

export interface PremisesCriteria {
  /** Puntos de luz como máximo por circuito de alumbrado. */
  maxLighting: number;
  /** Tomas como máximo por circuito de tomas de corriente. */
  maxSockets: number;
}

export function memberKey(floorKey: string, pointId: number): string {
  return `${floorKey}#${pointId}`;
}

// ---------------------------------------------------------------------------
// Zona por la que pueden ir los tubos de una unidad
// ---------------------------------------------------------------------------

/** Lo que se ensancha la unidad por los muros que la rodean, en metros. */
const UNIT_WALL_REACH_M = 0.5;

/** Celdas de cada estancia de la planta (se calcula una vez por planta). */
export function roomCells(map: FloorMap): Map<number, number[]> {
  const cells = new Map<number, number[]>();
  for (let index = 0; index < map.roomIds.length; index++) {
    const id = map.roomIds[index];
    if (id === 0) continue;
    const list = cells.get(id);
    if (list) list.push(index);
    else cells.set(id, [index]);
  }
  return cells;
}

/**
 * Planta recortada a la unidad: sus estancias y los muros que tiene a menos de
 * `reachM`, sin entrar en ninguna otra estancia. Fuera de eso es «exterior»
 * para el trazado, que solo sale cuando no hay otro camino.
 */
export function unitFloor(map: FloorMap, cellsOfRoom: Map<number, number[]>, rooms: number[], reachM = UNIT_WALL_REACH_M): FloorMap {
  const { grid, roomIds, inside } = map;
  const { nx } = grid;
  const total = nx * grid.ny;
  const steps = new Uint16Array(total).fill(0xffff);
  const queue: number[] = [];
  for (const room of rooms) {
    for (const index of cellsOfRoom.get(room) ?? []) {
      steps[index] = 0;
      queue.push(index);
    }
  }
  const limit = Math.max(1, Math.ceil(reachM / grid.cell));
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    const next = steps[index] + 1;
    if (next > limit) continue;
    const x = index % nx;
    const visit = (target: number) => {
      if (steps[target] !== 0xffff || inside[target] === 0 || roomIds[target] !== 0) return;
      steps[target] = next;
      queue.push(target);
    };
    if (x > 0) visit(index - 1);
    if (x < nx - 1) visit(index + 1);
    if (index >= nx) visit(index - nx);
    if (index < total - nx) visit(index + nx);
  }
  // Recorte al recuadro de la unidad, con dos celdas de margen.
  let minX = nx;
  let minY = grid.ny;
  let maxX = -1;
  let maxY = -1;
  for (const index of queue) {
    const x = index % nx;
    const y = (index - x) / nx;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (maxX < 0) {
    return { ...map, grid: { ...grid, nx: 1, ny: 1 }, inside: new Uint8Array(1), blocked: new Uint8Array(1), roomIds: new Int16Array(1), rooms: [] };
  }
  minX = Math.max(0, minX - 2);
  minY = Math.max(0, minY - 2);
  maxX = Math.min(nx - 1, maxX + 2);
  maxY = Math.min(grid.ny - 1, maxY + 2);
  const cropNx = maxX - minX + 1;
  const cropNy = maxY - minY + 1;
  const cropInside = new Uint8Array(cropNx * cropNy);
  const cropBlocked = new Uint8Array(cropNx * cropNy);
  const cropRooms = new Int16Array(cropNx * cropNy);
  for (let y = 0; y < cropNy; y++) {
    for (let x = 0; x < cropNx; x++) {
      const source = (y + minY) * nx + (x + minX);
      const target = y * cropNx + x;
      cropInside[target] = steps[source] !== 0xffff ? 1 : 0;
      cropBlocked[target] = map.blocked[source];
      cropRooms[target] = steps[source] !== 0xffff ? roomIds[source] : 0;
    }
  }
  return {
    grid: { originX: grid.originX + minX * grid.cell, originY: grid.originY + minY * grid.cell, cell: grid.cell, nx: cropNx, ny: cropNy },
    blocked: cropBlocked,
    inside: cropInside,
    roomIds: cropRooms,
    rooms: map.rooms.filter((room) => rooms.includes(room.id)),
    coarse: map.coarse,
  };
}

/** El punto de la zona de la unidad más cercano a `point` (el mismo si ya está dentro). */
export function nearestInside(map: FloorMap, point: Point2, maxM = 4): Point2 {
  const { grid, inside } = map;
  const ix = Math.floor((point.x - grid.originX) / grid.cell);
  const iy = Math.floor((point.y - grid.originY) / grid.cell);
  const at = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < grid.nx && y < grid.ny && inside[y * grid.nx + x] === 1;
  if (at(ix, iy)) return point;
  const radius = Math.ceil(maxM / grid.cell);
  for (let ring = 1; ring <= radius; ring++) {
    let best: { x: number; y: number; distance: number } | null = null;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || !at(ix + dx, iy + dy)) continue;
        const distance = dx * dx + dy * dy;
        if (!best || distance < best.distance) best = { x: ix + dx, y: iy + dy, distance };
      }
    }
    if (best) return { x: grid.originX + (best.x + 0.5) * grid.cell, y: grid.originY + (best.y + 0.5) * grid.cell };
  }
  return point;
}

// ---------------------------------------------------------------------------
// Medición de un circuito que puede pasar por varias plantas
// ---------------------------------------------------------------------------

interface CircuitSpec {
  id: string;
  code: string;
  base: DwellingCircuitCode;
  name: string;
  breakerA: number;
  tableSectionMm2: number;
  conduitMm: number;
  maxPoints: number | null;
  stretch: InstallationStretch;
  category: CircuitCategory;
}

/** Nivel por el que van los tubos en horizontal, sobre el suelo de la planta. */
function routeLevelOf(floor: WiringFloor, options: PlanOptions): number {
  return options.routeLevel === "ceiling" ? floor.clearHeightM : 0;
}

function measureCircuit(
  spec: CircuitSpec,
  panel: UnitMember,
  members: UnitMember[],
  graphs: Map<string, RouteGraph>,
  risers: Map<string, Point2>,
  options: PlanOptions,
): UnitCircuit {
  const warnings: CalcWarning[] = [];
  const panelFloor = panel.floor;
  const panelLevel = routeLevelOf(panelFloor, options);
  const panelZ = panelFloor.elevationM + panelLevel;
  const panelRise = Math.abs(panelLevel - panel.point.heightM);

  // Puntos de cada planta, en el orden en que llegan.
  const byFloor = new Map<string, UnitMember[]>();
  for (const member of members) {
    const list = byFloor.get(member.floor.key);
    if (list) list.push(member);
    else byFloor.set(member.floor.key, [member]);
  }
  const floors = new Map<string, WiringFloor>([[panelFloor.key, panelFloor]]);
  for (const member of members) floors.set(member.floor.key, member.floor);

  // Montante: un solo tubo vertical desde el nivel de trazado de la planta del
  // cuadro hasta el de la planta más alejada (hacia arriba y hacia abajo),
  // pasando por todas las copias de una planta tipo.
  const zOf = (floor: WiringFloor) => floor.elevationM + routeLevelOf(floor, options);
  const copiesOf = (floor: WiringFloor) => servedCopies(floor, panelFloor);
  const levelsOf = (floor: WiringFloor) => Array.from({ length: copiesOf(floor) }, (_, copy) => zOf(floor) + copy * floor.heightM);
  const riserShare = new Map<string, number>();
  const levels = [...floors.values()].filter((floor) => floor.key !== panelFloor.key).flatMap((floor) => levelsOf(floor).map((z) => ({ key: floor.key, z })));
  const above = [...floors.values()].filter((floor) => zOf(floor) > panelZ + 1e-9);
  const below = [...floors.values()].filter((floor) => zOf(floor) < panelZ - 1e-9);
  let previous = panelZ;
  for (const level of levels.filter((item) => item.z > panelZ + 1e-9).sort((a, b) => a.z - b.z)) {
    riserShare.set(level.key, (riserShare.get(level.key) ?? 0) + level.z - previous);
    previous = level.z;
  }
  previous = panelZ;
  for (const level of levels.filter((item) => item.z < panelZ - 1e-9).sort((a, b) => b.z - a.z)) {
    riserShare.set(level.key, (riserShare.get(level.key) ?? 0) + previous - level.z);
    previous = level.z;
  }
  const riserM = [...riserShare.values()].reduce((sum, value) => sum + value, 0);
  let counted = 0;

  const parts: CircuitPart[] = [];
  let horizontalM = 0;
  let verticalM = panelRise + riserM;
  let outsideM = 0;
  let farthestM = 0;
  let farthestPointId: number | null = null;
  const pointIds: number[] = [];
  const ordered = [panelFloor, ...[...floors.values()].filter((floor) => floor !== panelFloor)];
  for (const floor of ordered) {
    const list = byFloor.get(floor.key) ?? [];
    const level = routeLevelOf(floor, options);
    const onPanelFloor = floor === panelFloor;
    const root = onPanelFloor ? panel.point.position : risers.get(floor.key) ?? panel.point.position;
    const graph = graphs.get(floor.key);
    const tree = list.length > 0 && graph ? routeTree(graph, root, list.map((member) => member.point.position)) : null;
    let dropsM = 0;
    const copies = copiesOf(floor);
    // La copia más alejada del cuadro es la que cuenta para la caída de tensión.
    const climb = Math.max(...levelsOf(floor).map((z) => Math.abs(z - panelZ)));
    list.forEach((member, index) => {
      const drop = Math.abs(level - member.point.heightM);
      dropsM += drop;
      if (member.point.kind !== "switch") counted += copies;
      const length = panelRise + climb + (tree ? tree.pathM[index] : 0) + drop;
      member.point.circuitId = spec.id;
      member.point.lengthM = length;
      pointIds.push(member.point.id);
      if (length > farthestM) {
        farthestM = length;
        farthestPointId = member.point.id;
      }
    });
    verticalM += dropsM * copies;
    horizontalM += (tree?.lengthM ?? 0) * copies;
    outsideM += (tree?.outsideM ?? 0) * copies;
    const multiFloor = floors.size > 1;
    const z = zOf(floor);
    // El montante sigue hacia donde haya otra planta del circuito (desde la del cuadro, hacia las dos).
    const riser: CircuitRiser | null = multiFloor
      ? {
          at: root,
          up: onPanelFloor ? above.length > 0 : z > panelZ ? copies > 1 || above.some((other) => zOf(other) > z + 1e-9) : true,
          down: onPanelFloor ? below.length > 0 : z < panelZ ? copies > 1 || below.some((other) => zOf(other) < z - 1e-9) : true,
        }
      : null;
    parts.push({
      floorKey: floor.key,
      pointIds: list.map((member) => member.point.id),
      segments: tree?.segments ?? [],
      horizontalM: tree?.lengthM ?? 0,
      // Lo de una copia: el total del edificio lo multiplica por las veces que se repite la planta.
      verticalM: dropsM + (onPanelFloor ? panelRise : 0) + (riserShare.get(floor.key) ?? 0) / copies,
      outsideM: tree?.outsideM ?? 0,
      riser,
    });
  }

  const conduitM = horizontalM + verticalM;
  const margin = 1 + options.marginPercent / 100;

  // Sección: la de partida y, si no cumple por caída de tensión, la siguiente que cumpla
  // (con la intensidad del magnetotérmico, el caso más desfavorable).
  const dropFor = (sectionMm2: number) =>
    calculateVoltageDrop({
      lineType: "singlePhase",
      load: { kind: "current", currentA: spec.breakerA, powerFactor: 1 },
      lengthM: Math.max(farthestM, 0.01),
      sectionMm2,
      material: "copper",
      insulation: options.insulation,
      stretch: spec.stretch,
    });
  let sectionMm2 = spec.tableSectionMm2;
  let drop = dropFor(sectionMm2);
  let sectionRaised = false;
  if (!drop.compliant && drop.minimumSection) {
    sectionMm2 = drop.minimumSection.sectionMm2;
    drop = dropFor(sectionMm2);
    sectionRaised = true;
    warnings.push({
      code: "section-raised",
      message: `Con ${formatCompact(spec.tableSectionMm2)} mm² la caída de tensión supera el ${formatCompact(drop.limit?.value ?? 3)} % a ${formatNumber(farthestM, 1)} m. Se sube a ${formatCompact(sectionMm2)} mm², con tubo de ${conduitFor(spec.conduitMm, sectionMm2)} mm (ITC-BT-21).`,
    });
  } else if (!drop.compliant) {
    warnings.push({
      code: "voltage-drop-exceeded",
      message: "Ninguna sección normalizada cumple la caída de tensión con esta longitud. Divide el circuito o acerca el cuadro.",
    });
  }
  if (spec.maxPoints !== null && counted > spec.maxPoints) {
    warnings.push({ code: "too-many-points", message: `El circuito tiene ${counted} puntos y el máximo es ${spec.maxPoints}.` });
  }
  if ((spec.category === "dwelling" ? spec.base === "C1" : spec.category === "lighting") && counted === 0) {
    warnings.push({ code: "no-light-points", message: "Hay interruptores pero ningún punto de luz reconocido en este circuito." });
  }
  if (outsideM > 0.5) {
    warnings.push({ code: "outside-floor", message: `${formatNumber(outsideM, 1)} m del recorrido salen de la unidad (pasan por otra vivienda, por zonas comunes o por fuera).` });
  }

  const panelPart = parts.find((part) => part.floorKey === panelFloor.key);
  return {
    circuit: {
      id: spec.id,
      code: spec.code,
      baseCode: spec.base,
      name: spec.name,
      panelId: panel.point.id,
      pointIds,
      countedPoints: counted,
      maxPoints: spec.maxPoints,
      breakerA: spec.breakerA,
      tableSectionMm2: spec.tableSectionMm2,
      sectionMm2,
      sectionRaised,
      conduitMm: conduitFor(spec.conduitMm, sectionMm2),
      horizontalM,
      verticalM,
      conduitM,
      conduitOrderM: conduitM * margin,
      conductors: SINGLE_PHASE_CONDUCTORS,
      cableOrderM: conduitM * margin * SINGLE_PHASE_CONDUCTORS,
      farthestM,
      farthestPointId,
      dropPercent: drop.dropPercent,
      dropLimitPercent: drop.limit?.value ?? 0,
      status: drop.status,
      outsideM,
      segments: panelPart?.segments ?? [],
      warnings,
      category: spec.category,
    },
    category: spec.category,
    panelFloorKey: panelFloor.key,
    parts,
  };
}

// ---------------------------------------------------------------------------
// Reparto en circuitos
// ---------------------------------------------------------------------------

/** Líneas de alumbrado para que el corte de una no apague más de un tercio de las lámparas (ITC-BT-28). */
export function linesForPublicLighting(lamps: number): number {
  if (lamps <= 1) return 1;
  for (let lines = 3; lines <= lamps; lines++) {
    if (Math.ceil(lamps / lines) <= lamps * PUBLIC_LIGHTING_MAX_SHARE + 1e-9) return lines;
  }
  return lamps;
}

/** Tipo de circuito de local que corresponde a un punto. */
function premisesKind(member: UnitMember, emergency: ReadonlySet<string>): PremisesCircuitKind | null {
  const kind: PointKind = member.point.kind;
  if (kind === "light") return emergency.has(memberKey(member.floor.key, member.point.id)) ? "emergency" : "lighting";
  if (kind === "switch") return "lighting";
  if (kind === "socket") return member.point.wet ? "wetSockets" : "sockets";
  if (kind === "wetSocket") return "wetSockets";
  if (kind === "cooker" || kind === "washer" || kind === "heating" || kind === "airConditioning" || kind === "dryer" || kind === "automation") return kind;
  return null;
}

/** Posición para repartir: las plantas quedan muy separadas, así un reparto no mezcla plantas. */
function spreadPosition(member: UnitMember): Point2 {
  return { x: member.point.position.x + member.floor.offset.x, y: member.point.position.y + member.floor.offset.y + member.floor.elevationM * 10_000 };
}

/**
 * Reparte `items` en `lines` líneas alternando (1, 2, 3, 1, 2, 3...), estancia
 * a estancia. Cada punto va a la línea que lleva menos: con pesos iguales es
 * la alternancia de siempre; un punto de una planta tipo pesa tantas copias
 * como tiene.
 */
function interleave(items: UnitMember[], lines: number, weightOf: (item: UnitMember) => number): UnitMember[][] {
  const sorted = [...items].sort(
    (a, b) =>
      a.floor.elevationM - b.floor.elevationM ||
      a.point.roomId - b.point.roomId ||
      b.point.position.y - a.point.position.y ||
      a.point.position.x - b.point.position.x,
  );
  const result: UnitMember[][] = Array.from({ length: lines }, () => []);
  const load = Array.from({ length: lines }, () => 0);
  for (const item of sorted) {
    let target = 0;
    for (let line = 1; line < lines; line++) if (load[line] < load[target]) target = line;
    result[target].push(item);
    load[target] += weightOf(item);
  }
  return result;
}

/** Cada interruptor va con el grupo del punto de luz que tiene más cerca (en su misma planta si puede). */
function attachSwitches(subsets: UnitMember[][], switches: UnitMember[]) {
  for (const item of switches) {
    let target = 0;
    let nearest = Infinity;
    const here = spreadPosition(item);
    subsets.forEach((subset, index) => {
      for (const other of subset) {
        const there = spreadPosition(other);
        const distance = Math.hypot(there.x - here.x, there.y - here.y);
        if (distance < nearest) {
          nearest = distance;
          target = index;
        }
      }
    });
    subsets[target].push(item);
  }
}

/**
 * Lo más lejos que se busca la zona común de otra planta desde la vertical del
 * cuadro de servicios generales (la subida va por la escalera, que puede no
 * estar encima del cuarto de contadores). Criterio de la herramienta.
 */
const COMMON_RISER_REACH_M = 12;

/**
 * Reparte los puntos de una unidad en circuitos y los mide. Devuelve los
 * circuitos enteros (con lo que tienen en cada planta) y los avisos.
 */
export function wireUnit(input: UnitWiringInput, options: PlanOptions, criteria: PremisesCriteria): { circuits: UnitCircuit[]; warnings: CalcWarning[] } {
  const warnings: CalcWarning[] = [];
  const circuits: UnitCircuit[] = [];
  const named = (text: string) => (input.label ? `${input.label} · ${text}` : text);
  if (input.members.length === 0) return { circuits, warnings };
  if (input.panels.length === 0) {
    warnings.push({
      code: "unit-without-panel",
      message: `${input.label || "La unidad"} no tiene cuadro dibujado: sus ${input.members.length} puntos no se han medido. Dibuja el cuadro o indica qué bloque es.`,
    });
    return { circuits, warnings };
  }

  // ----- Zona de la unidad y red de trazado de cada planta -----
  const floors = new Map<string, WiringFloor>();
  for (const item of [...input.members, ...input.panels]) floors.set(item.floor.key, item.floor);
  const zones = new Map<string, FloorMap>();
  for (const [key, floor] of floors) {
    const map = floor.reading.floor;
    zones.set(key, unitFloor(map, roomCells(map), input.rooms.get(key) ?? []));
  }
  // Cuadro principal: el de la planta con más puntos (a igualdad, el más bajo).
  const membersOn = (key: string) => input.members.filter((member) => member.floor.key === key).length;
  const main = [...input.panels].sort((a, b) => membersOn(b.floor.key) - membersOn(a.floor.key) || a.floor.elevationM - b.floor.elevationM || a.point.id - b.point.id)[0];
  // Montante en la vertical del cuadro principal, llevado a cada planta.
  const risers = new Map<string, Point2>();
  for (const [key, floor] of floors) {
    if (key === main.floor.key) continue;
    const building = { x: main.point.position.x + main.floor.offset.x, y: main.point.position.y + main.floor.offset.y };
    const local = { x: building.x - floor.offset.x, y: building.y - floor.offset.y };
    risers.set(key, nearestInside(zones.get(key)!, local, input.type === "common" ? COMMON_RISER_REACH_M : 4));
  }
  const graphs = new Map<string, RouteGraph>();
  for (const [key] of floors) {
    const terminals = [
      ...input.members.filter((member) => member.floor.key === key).map((member) => member.point.position),
      ...input.panels.filter((panel) => panel.floor.key === key).map((panel) => panel.point.position),
      ...(risers.has(key) ? [risers.get(key)!] : []),
    ];
    graphs.set(key, buildRouteGraph(zones.get(key)!, terminals));
  }

  // ----- Cuadro de cada punto -----
  const panelOf = new Map<UnitMember, UnitMember>();
  for (const member of input.members) {
    const local = input.panels.filter((panel) => panel.floor.key === member.floor.key);
    if (local.length === 0) {
      panelOf.set(member, main);
    } else if (local.length === 1) {
      panelOf.set(member, local[0]);
    } else {
      let best = Infinity;
      for (const panel of local) {
        const cost = routeTreeCost(graphs.get(member.floor.key)!, panel.point.position, member.point.position);
        if (cost < best) {
          best = cost;
          panelOf.set(member, panel);
        }
      }
    }
  }
  const panelIndex = new Map(input.panels.map((panel, index) => [panel, index]));
  const panelLabel = (panel: UnitMember) => (input.panels.length > 1 ? `Cuadro ${panelIndex.get(panel)! + 1} · ` : "");

  // Un punto de una planta tipo alimentado desde una planta que no se repite
  // está en cada copia: cuenta tantas veces como se repite la planta.
  const weightOf = (member: UnitMember) => (member.point.kind === "switch" ? 0 : servedCopies(member.floor, panelOf.get(member)!.floor));
  const weightSum = (items: UnitMember[]) => items.reduce((sum, item) => sum + weightOf(item), 0);
  const repeated = (items: UnitMember[]) => items.some((item) => weightOf(item) > 1);
  /** Parte por posición en grupos que no pasen de `maxPoints` puntos (contando las copias). */
  const splitCounted = (counted: UnitMember[], maxPoints: number | null): UnitMember[][] => {
    const total = weightSum(counted);
    let parts = maxPoints !== null && total > maxPoints ? Math.ceil(total / maxPoints) : 1;
    const positioned = counted.map((member) => ({ member, position: spreadPosition(member) }));
    const split = () => splitByPosition(positioned, parts).map((subset) => subset.map((item) => item.member));
    let subsets = split();
    // Con plantas tipo, un grupo puede pasarse aunque el número de grupos dé: se parte más.
    if (maxPoints !== null && repeated(counted)) {
      while (parts < counted.length && subsets.some((subset) => weightSum(subset) > maxPoints)) {
        parts++;
        subsets = split();
      }
    }
    return subsets;
  };

  // ----- Vivienda: tabla de la ITC-BT-25, igual que en una vivienda suelta -----
  if (input.type === "dwelling") {
    const groups = new Map<string, { panel: UnitMember; code: string; base: DwellingCircuitCode; members: UnitMember[] }>();
    for (const member of input.members) {
      const panel = panelOf.get(member)!;
      const written = member.floor.reading.explicit[member.point.id - 1];
      const writtenBase = written ? baseCodeOf(written) : null;
      let code: string;
      let base: DwellingCircuitCode;
      if (written && writtenBase) {
        code = written;
        base = writtenBase;
      } else {
        const kind = member.point.kind === "socket" && member.point.wet ? "wetSocket" : member.point.kind;
        base = CIRCUIT_BY_KIND[kind]!;
        code = base;
      }
      const key = `${panelIndex.get(panel)}|${code}`;
      const group = groups.get(key);
      if (group) group.members.push(member);
      else groups.set(key, { panel, code, base, members: [member] });
    }
    const order = (code: string) => Number.parseInt(code.slice(1), 10);
    const sorted = [...groups.values()].sort((a, b) => panelIndex.get(a.panel)! - panelIndex.get(b.panel)! || order(a.code) - order(b.code));
    const used = new Set<string>();
    for (const group of sorted) {
      const spec = DWELLING_CIRCUITS[group.base];
      const counted = group.members.filter((member) => member.point.kind !== "switch");
      const uncounted = group.members.filter((member) => member.point.kind === "switch");
      const subsets = splitCounted(counted, spec.maxPoints);
      attachSwitches(subsets, uncounted);
      subsets.forEach((subset, index) => {
        if (subset.length === 0) return;
        let code = group.code;
        if (index > 0 && group.code === group.base) code = ADDITIONAL_OF[group.base] ?? group.base;
        let label = code;
        for (let copy = 2; used.has(`${panelIndex.get(group.panel)}|${label}`); copy++) label = `${code} (${copy})`;
        used.add(`${panelIndex.get(group.panel)}|${label}`);
        circuits.push(
          measureCircuit(
            {
              id: named(`${panelLabel(group.panel)}${label}`),
              code,
              base: group.base,
              name: spec.name,
              breakerA: spec.breakerA,
              tableSectionMm2: spec.sectionMm2,
              conduitMm: spec.conduitMm,
              maxPoints: spec.maxPoints,
              stretch: "dwelling",
              category: "dwelling",
            },
            group.panel,
            subset,
            graphs,
            risers,
            options,
          ),
        );
      });
    }
    return { circuits, warnings };
  }

  // ----- Local, oficina, garaje o zonas comunes -----
  const byKind = new Map<string, { panel: UnitMember; kind: PremisesCircuitKind; members: UnitMember[] }>();
  for (const member of input.members) {
    const kind = premisesKind(member, input.emergency);
    if (!kind) continue;
    const panel = panelOf.get(member)!;
    const key = `${panelIndex.get(panel)}|${kind}`;
    const group = byKind.get(key);
    if (group) group.members.push(member);
    else byKind.set(key, { panel, kind, members: [member] });
  }
  const kindOrder: PremisesCircuitKind[] = ["lighting", "emergency", "sockets", "wetSockets", "cooker", "washer", "heating", "airConditioning", "dryer", "automation"];
  const sortedKinds = [...byKind.values()].sort((a, b) => panelIndex.get(a.panel)! - panelIndex.get(b.panel)! || kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind));
  let publicLamps = 0;
  for (const group of sortedKinds) {
    const spec = PREMISES_CIRCUITS[group.kind];
    const table = DWELLING_CIRCUITS[spec.basis];
    const maxPoints = group.kind === "lighting" ? criteria.maxLighting : group.kind === "sockets" ? criteria.maxSockets : spec.maxPoints;
    const counted = group.members.filter((member) => member.point.kind !== "switch");
    const uncounted = group.members.filter((member) => member.point.kind === "switch");
    let subsets: UnitMember[][];
    if (group.kind === "lighting" || group.kind === "emergency") {
      const total = weightSum(counted);
      const publicLighting = group.kind === "lighting" && input.publicConcurrence;
      let lines = maxPoints !== null && total > maxPoints ? Math.ceil(total / maxPoints) : 1;
      if (publicLighting) {
        lines = Math.max(lines, linesForPublicLighting(total));
        publicLamps += total;
      }
      if (group.kind === "emergency" && input.publicConcurrence && total >= 2) lines = Math.max(lines, EMERGENCY_LINE.minLinesWhenSeveral);
      lines = Math.max(1, Math.min(lines, Math.max(1, counted.length)));
      subsets = interleave(counted, lines, weightOf);
      // Con plantas tipo, una línea puede pasarse aunque el número de líneas dé: se añaden líneas.
      if (repeated(counted)) {
        const fits = (subset: UnitMember[]) =>
          (maxPoints === null || weightSum(subset) <= maxPoints) && !(publicLighting && total >= 3 && weightSum(subset) > total * PUBLIC_LIGHTING_MAX_SHARE + 1e-9);
        while (lines < counted.length && !subsets.every(fits)) {
          lines++;
          subsets = interleave(counted, lines, weightOf);
        }
      }
    } else {
      subsets = splitCounted(counted, maxPoints);
    }
    if (subsets.length === 0) subsets = [[]];
    attachSwitches(subsets, uncounted);
    let number = 0;
    for (const subset of subsets) {
      if (subset.length === 0) continue;
      number++;
      const code = `${spec.prefix}${number}`;
      const breakerA = group.kind === "emergency" ? Math.min(table.breakerA, EMERGENCY_LINE.maxBreakerA) : table.breakerA;
      circuits.push(
        measureCircuit(
          {
            id: named(`${panelLabel(group.panel)}${code}`),
            code,
            base: spec.basis,
            name: subsets.length > 1 ? `${spec.name} ${number}` : spec.name,
            breakerA,
            tableSectionMm2: table.sectionMm2,
            conduitMm: table.conduitMm,
            maxPoints,
            stretch: spec.use === "lighting" ? "otherLighting" : "otherPower",
            category: group.kind,
          },
          group.panel,
          subset,
          graphs,
          risers,
          options,
        ),
      );
    }
  }
  if (input.publicConcurrence && input.members.some((member) => member.point.kind === "light") && input.emergency.size === 0) {
    warnings.push({
      code: "public-without-emergency",
      message: `${input.label || "El local"} es de pública concurrencia y no tiene puntos de alumbrado de emergencia dibujados. Revisa si los necesita: la ITC-BT-28 (apdo. 3.3.1) pide alumbrado de seguridad, entre otros sitios, en los recintos de más de 100 personas y en las salidas de emergencia.`,
    });
  }
  if (input.publicConcurrence && publicLamps >= 1 && publicLamps < 3) {
    warnings.push({
      code: "public-lighting-few",
      message: `${input.label || "El local"} es de pública concurrencia y solo tiene ${publicLamps} punto${publicLamps === 1 ? "" : "s"} de luz: con menos de tres no se puede cumplir que el corte de una línea no apague más de un tercio de las lámparas (ITC-BT-28).`,
    });
  }
  return { circuits, warnings };
}
