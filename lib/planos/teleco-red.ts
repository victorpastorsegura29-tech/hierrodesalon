// Red de telecomunicaciones de un edificio, entera (ICT, RD 346/2011).
//
// La radio y la televisión entran por arriba y bajan: antenas en cubierta,
// cabecera en el recinto superior, dos bajantes por la vertical con un
// derivador por bajante en cada planta, dos cables hasta el PAU de cada
// usuario y, dentro, el distribuidor que reparte a las tomas (Anexo I).
//
// Los servicios de los operadores entran por abajo y suben: arqueta de
// entrada, canalización externa y de enlace, registros principales en el
// recinto inferior y una acometida de pares trenzados, de coaxial de banda
// ancha y de fibra hasta cada PAU (Anexo II).
//
// Aquí se construye la estructura: qué pieza hay en cada sitio, a quién
// alimenta y cuántos metros hay entre una y otra. El tipo de cada derivador y
// los niveles de señal se calculan aparte (`teleco-niveles.ts`), porque
// dependen de valores de catálogo que el instalador puede cambiar.
//
// Lo que el plano no dibuja (antenas, arqueta) se coloca donde manda la norma
// y la práctica, y se marca como supuesto.

import { calculateIctConduits, type IctConduitInput, type IctConduitItem, type MainConduits } from "@/lib/calc/canalizaciones-ict";
import type { CalcWarning } from "@/lib/calc/tipos";
import { SECONDARY_CANALIZATION } from "@/lib/normativa/ict";
import { BRANCH_REGISTER_WAIVER, EXTENDED_SINGLE_ROOM, SINGLE_ROOM } from "@/lib/normativa/ict-canalizaciones";
import { FIBER_DEMAND } from "@/lib/normativa/ict-fibra";
import { OPERATOR_DEMAND, RTV_CAPTURE, RTV_NETWORK } from "@/lib/normativa/ict-rtv";
import type { Segment } from "./aplanar";
import { normalizeName } from "./clasificar";
import type { Point2 } from "./dxf";
import type { BuildingFloor } from "./edificio";
import type { FloorMap } from "./estancias";
import { TOP_RANKS, floorNameOf } from "./plantas";
import type { TelecomModel, TelecomUnitModel } from "./teleco";
import { DISTRIBUTOR_OUTPUTS, TAP_OUTPUTS, commercialSize } from "./teleco-catalogo";
import { buildRouteGraph, routeTree } from "./trazado";
import { isCommunityRoom } from "./unidades";

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son de norma)
// ---------------------------------------------------------------------------

/** Altura del mástil que se supone, en metros. El reglamento admite hasta 6 m. */
export const ASSUMED_MAST_M = 3;
/** Antenas del conjunto de captación terrestre que se suponen: TDT, radio FM y radio digital. */
export const ASSUMED_ANTENNAS = ["uhf", "fm", "dab"] as const;
/** Antenas parabólicas para las que se reserva sitio en la cubierta. */
export const SATELLITE_RESERVE = 2;
/** Altura a la que se suponen los equipos dentro de un recinto (cabecera y registros principales), en metros. */
export const EQUIPMENT_HEIGHT_M = 1.5;
/** Distancia a la que se busca un muro para fijar el mástil, en metros. */
const MAST_WALL_REACH_M = 3;
/** Distancia de la fachada a la que se supone la arqueta de entrada, en metros. */
const CHAMBER_OFFSET_M = 1.5;
/** Distancia a la que se busca la fachada desde el recinto inferior, en metros. */
const FACADE_REACH_M = 60;

export type AntennaKind = (typeof ASSUMED_ANTENNAS)[number];

export const ANTENNA_NAMES: Record<AntennaKind, string> = {
  uhf: "Antena de UHF (TDT)",
  fm: "Antena de FM",
  dab: "Antena de DAB (radio digital)",
};

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Conjunto de captación: mástil y antenas en la cubierta. */
export interface NetworkCapture {
  /** Planta más alta, sobre cuya cubierta va el mástil, y su sitio en coordenadas de esa planta. */
  floorKey: string;
  position: Point2;
  /** `drawn` si el plano dibuja el mástil o las antenas; `assumed` si se ha puesto junto a la cabecera. */
  source: "drawn" | "assumed";
  /** Cota de la cubierta sobre el suelo de la planta baja, en metros. */
  roofZ: number;
  mastM: number;
  antennas: AntennaKind[];
  satelliteReserve: number;
  /** Altura de las antenas sobre el suelo de la planta baja, en metros. */
  heightAboveGroundM: number;
  /** Viento que debe soportar el conjunto, en km/h (Anexo I, apdo. 4.2.1). */
  windKmh: number;
  /**
   * Con plano de la cubierta, el mástil se cuenta en lo alto de lo construido en ella (el casetón). Esto es lo que
   * saldría a ras de cubierta. No está si la última planta no es la cubierta.
   */
  roofLevel?: { heightAboveGroundM: number; windKmh: number };
  /** Metros de cada cable, de su antena a la cabecera (uno por antena). */
  cableM: number;
  /** `true` si los cables bajan por la vertical hasta una cabecera que no está en la última planta. */
  viaRiser: boolean;
  /** Recorrido por la última planta, del pie del mástil a `target`: la cabecera o, si los cables bajan por ella, la vertical. */
  run: Segment[];
  target: Point2;
}

/** Recinto con equipos (cabecera o registros principales) y su recorrido hasta la vertical. */
export interface NetworkRoom {
  floorKey: string;
  position: Point2;
  /** De dónde sale: el recinto dibujado, o supuesto en un extremo de la vertical. */
  source: "riti" | "rits" | "ritu" | "riser";
  /** Recorrido por su planta hasta la vertical, y sus metros. */
  toRiser: Segment[];
  toRiserM: number;
}

/** Punto de la red de distribución de RTV: el registro secundario de una planta (o de una copia de planta tipo). */
export interface NetworkLevel {
  /** Identificador estable: planta, copia y parte («0.2#0.0»). */
  id: string;
  floorKey: string;
  /** Copia de la planta tipo (0 = la primera). */
  copy: number;
  /** Parte del registro: 0 salvo que la planta tenga tantos usuarios que hagan falta varios derivadores. */
  part: number;
  name: string;
  /** Cota del registro sobre el suelo de la planta baja, en metros. */
  z: number;
  /** Rama de la cabecera a la que pertenece (0 = la que baja; 1 = la que sube, si la hay) y orden en ella. */
  branch: number;
  order: number;
  /** Metros de cada bajante desde el elemento anterior: la cabecera o el derivador de la planta anterior. */
  trunkM: number;
  /** Unidades cuyo PAU cuelga de este derivador. */
  unitKeys: string[];
  /** Salidas del derivador de cada bajante (tamaño comercial) y las que se usan. */
  tapOutputs: number;
  usedOutputs: number;
  /** `true` si es el último derivador de su rama: su salida de paso se cierra con una carga. */
  last: boolean;
}

/** Lo que le llega a cada unidad (vivienda, local u oficina). */
export interface NetworkUser {
  unitKey: string;
  copies: number;
  /** Derivador del que cuelga cada copia. */
  levelIds: string[];
  /** Metros de cada cable de la red de dispersión, del registro secundario al PAU. */
  dropM: number;
  /** Salidas que necesita el distribuidor del PAU y tamaño comercial que se pone (1 = PAU sin reparto). */
  neededOutputs: number;
  distributorOutputs: number;
  /** Tomas de RTV dibujadas. */
  rtvOutlets: number;
  /** Metros de cada acometida de los operadores, del registro principal al PAU, en cada copia. */
  feedM: number[];
}

/** Redes de los operadores: pares trenzados, coaxial de banda ancha y fibra. */
export interface OperatorNetworks {
  twistedPair: {
    /** Acometidas de los usuarios, de las zonas comunes y total con la reserva. */
    users: number;
    common: number;
    total: number;
    /** Metros de las acometidas de los usuarios y de las demás (estimadas con la longitud media). */
    usersM: number;
    spareM: number;
    longestM: number;
  };
  coax: {
    topology: "star" | "tree";
    users: number;
    common: number;
    usersM: number;
    spareM: number;
    /** En árbol-rama: metros del cable de la vertical y derivadores (uno por registro con usuarios). */
    trunkM: number;
    taps: Array<{ levelId: string; outputs: number; used: number }>;
  };
  fiber: {
    topology: "direct" | "riser";
    users: number;
    common: number;
    /** Acometidas con la reserva, y fibras de cada una. */
    total: number;
    fibersPerDrop: number;
    usersM: number;
    spareM: number;
    /** Con cable multifibra por la vertical: fibras mínimas, metros y cajas de segregación. */
    riserFibers: number;
    riserM: number;
    boxes: number;
  };
}

/** Entrada de los operadores: arqueta, canalización externa y de enlace inferior. */
export interface NetworkEntry {
  /** Planta por la que entra: la que pisa la calle. */
  floorKey: string;
  /** Punto de la fachada por el que entra y sitio de la arqueta, en coordenadas de esa planta. */
  facade: Point2;
  chamber: Point2;
  source: "drawn" | "assumed";
  /** Recorrido del enlace por esa planta, de la fachada al recinto (o a su vertical, si el recinto está en otra planta). */
  run: Segment[];
  /** Metros del enlace, con lo que sube o baja hasta la planta del recinto (`riseM`). */
  linkM: number;
  riseM: number;
  externalM: number;
}

export interface NetworkConduits {
  /** Usuarios con los que se han elegido las filas de las tablas del Anexo III. */
  pau: number;
  pauPerFloor: number;
  floors: number;
  main: MainConduits;
  externalConduits: number;
  /** Hace falta registro de paso entre el registro secundario y algún usuario, y cuántos hacen falta como mínimo. */
  branchRegister: boolean;
  passRegisters: number;
  /** Medidas de cada canalización, registro y recinto, con su apartado. */
  items: IctConduitItem[];
}

export interface TelecomNetwork {
  /** Usuarios (PAU) del edificio, con las copias de las plantas tipo. */
  pau: number;
  /** Registros secundarios, con las copias de las plantas tipo. */
  registers: number;
  /** Cables de la red de RTV que llegan a cada PAU (Anexo I, apdo. 3.3). */
  trunks: number;
  capture: NetworkCapture;
  headend: NetworkRoom;
  /** `true` si de la cabecera salen dos ramas (plantas por encima y por debajo): cada bajante lleva un repartidor. */
  split: boolean;
  levels: NetworkLevel[];
  users: NetworkUser[];
  /** Registros principales (recinto inferior o único) y redes de los operadores. */
  origin: NetworkRoom;
  operators: OperatorNetworks;
  entry: NetworkEntry | null;
  conduits: NetworkConduits;
  /** `true` si alguna planta tiene un ascensor rotulado (tubo al cuarto de máquinas, Anexo II, apdo. 3.1.5). */
  lift: boolean;
  warnings: CalcWarning[];
}

export interface NetworkContext {
  floors: BuildingFloor[];
  units: TelecomUnitModel[];
  enclosures: TelecomModel["enclosures"];
  riser: NonNullable<TelecomModel["riser"]>;
  secondaryRegisters: TelecomModel["secondaryRegisters"];
  /** Altura de la canalización sobre el suelo de cada planta, en metros. */
  levelOf: (floor: BuildingFloor) => number;
  /** Zona común de una planta, para trazar por ella. */
  commonZone: (floor: BuildingFloor) => FloorMap;
}

// ---------------------------------------------------------------------------
// Geometría
// ---------------------------------------------------------------------------

const manhattan = (a: Point2, b: Point2) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Recorrido en L de `a` a `b` (primero en horizontal), sin tramos de longitud cero. */
function elbow(a: Point2, b: Point2): Segment[] {
  const corner = { x: b.x, y: a.y };
  const segments: Segment[] = [];
  if (Math.abs(corner.x - a.x) > 1e-6) segments.push({ a, b: corner });
  if (Math.abs(b.y - corner.y) > 1e-6) segments.push({ a: corner, b });
  return segments;
}

/** Centro de la celda de muro más cercana a `point`, o el mismo punto si no hay ninguna a menos de `maxM`. */
function nearestWall(map: FloorMap, point: Point2, maxM: number): Point2 {
  const { grid, blocked } = map;
  const ix = Math.floor((point.x - grid.originX) / grid.cell);
  const iy = Math.floor((point.y - grid.originY) / grid.cell);
  const wall = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < grid.nx && y < grid.ny && blocked[y * grid.nx + x] === 1;
  const center = (x: number, y: number): Point2 => ({ x: grid.originX + (x + 0.5) * grid.cell, y: grid.originY + (y + 0.5) * grid.cell });
  if (wall(ix, iy)) return center(ix, iy);
  const radius = Math.ceil(maxM / grid.cell);
  for (let ring = 1; ring <= radius; ring++) {
    let best: { x: number; y: number; distance: number } | null = null;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || !wall(ix + dx, iy + dy)) continue;
        const distance = dx * dx + dy * dy;
        if (!best || distance < best.distance) best = { x: ix + dx, y: iy + dy, distance };
      }
    }
    if (best) return center(best.x, best.y);
  }
  return point;
}

/**
 * Por dónde se sale de la planta más cerca de `point`: el punto de la fachada y
 * uno fuera, a `offsetM` de ella. `null` si no se encuentra el exterior.
 */
function nearestExit(map: FloorMap, point: Point2, maxM: number, offsetM: number): { facade: Point2; outside: Point2 } | null {
  const { grid, inside } = map;
  const ix = Math.floor((point.x - grid.originX) / grid.cell);
  const iy = Math.floor((point.y - grid.originY) / grid.cell);
  const isInside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < grid.nx && y < grid.ny && inside[y * grid.nx + x] === 1;
  if (!isInside(ix, iy)) return null;
  const radius = Math.ceil(maxM / grid.cell);
  // Se mira en las cuatro direcciones de los ejes: una acometida entra recta por una fachada.
  let best: { dx: number; dy: number; steps: number } | null = null;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    for (let steps = 1; steps <= radius; steps++) {
      if (isInside(ix + dx * steps, iy + dy * steps)) continue;
      if (!best || steps < best.steps) best = { dx, dy, steps };
      break;
    }
  }
  if (!best) return null;
  const reach = (best.steps - 0.5) * grid.cell;
  const facade = { x: point.x + best.dx * reach, y: point.y + best.dy * reach };
  return { facade, outside: { x: facade.x + best.dx * offsetM, y: facade.y + best.dy * offsetM } };
}

// ---------------------------------------------------------------------------
// Construcción
// ---------------------------------------------------------------------------

/** Viento que debe aguantar la captación según su altura sobre el suelo (Anexo I, apdo. 4.2.1). */
const windKmhAt = (heightM: number): number => (heightM > RTV_CAPTURE.wind.heightM ? RTV_CAPTURE.wind.aboveKmh : RTV_CAPTURE.wind.belowKmh);

const LIFT_ROOM = /\b(ascensor\w*|montacargas)\b/;

function levelName(floor: BuildingFloor, copy: number): string {
  if (floor.repeat <= 1) return floor.name;
  if (Number.isInteger(floor.rank) && floor.rank >= 1 && floor.rank < 1000) return floorNameOf(floor.rank + copy);
  return `${floor.name} (${copy + 1} de ${floor.repeat})`;
}

/** Reparte `count` usuarios en el menor número de derivadores de hasta `max` salidas, lo más parejos posible. */
function splitUsers<T>(items: T[], max: number): T[][] {
  if (items.length <= max) return [items];
  const parts = Math.ceil(items.length / max);
  const size = Math.ceil(items.length / parts);
  const groups: T[][] = [];
  for (let start = 0; start < items.length; start += size) groups.push(items.slice(start, start + size));
  return groups;
}

export function buildNetwork(context: NetworkContext): TelecomNetwork {
  const { floors, units, enclosures, riser, secondaryRegisters, levelOf, commonZone } = context;
  const warnings: CalcWarning[] = [];
  const floorByKey = new Map(floors.map((floor) => [floor.key, floor]));
  const toBuilding = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x + floor.offset.x, y: point.y + floor.offset.y });
  const toFloor = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x - floor.offset.x, y: point.y - floor.offset.y });
  const riserAt = (floor: BuildingFloor): Point2 | null => riser.floors.find((item) => item.floorKey === floor.key)?.position ?? null;
  /** Sitio de la vertical en una planta, aunque la vertical no llegue a ella (se proyecta el de la planta más cercana). */
  const riserNear = (floor: BuildingFloor): Point2 => {
    const own = riserAt(floor);
    if (own) return own;
    const nearest = [...riser.floors].sort((a, b) => Math.abs(floorByKey.get(a.floorKey)!.order - floor.order) - Math.abs(floorByKey.get(b.floorKey)!.order - floor.order))[0];
    return toFloor(floor, toBuilding(floorByKey.get(nearest.floorKey)!, nearest.position));
  };
  const conduitZ = (floor: BuildingFloor, copy = 0) => floor.elevationM + copy * floor.heightM + levelOf(floor);

  /** Recinto con su recorrido por la zona común hasta la vertical. */
  const roomOf = (floorKey: string, position: Point2, source: NetworkRoom["source"]): NetworkRoom => {
    const floor = floorByKey.get(floorKey)!;
    const target = riserNear(floor);
    if (source === "riser" || manhattan(position, target) < 1e-6) return { floorKey, position, source, toRiser: [], toRiserM: 0 };
    const graph = buildRouteGraph(commonZone(floor), [position, target]);
    const tree = routeTree(graph, position, [target]);
    const lengthM = Number.isFinite(tree.lengthM) ? tree.lengthM : manhattan(position, target);
    return { floorKey, position, source, toRiser: Number.isFinite(tree.lengthM) ? tree.segments : elbow(position, target), toRiserM: lengthM };
  };

  // ----- Cabecera: en el recinto superior, en el único o en lo alto de la vertical -----
  const upper = enclosures.find((item) => item.kind === "rits") ?? enclosures.find((item) => item.kind === "ritu");
  const topOfRiser = riser.floors[riser.floors.length - 1];
  const headend = upper ? roomOf(upper.floorKey, upper.position, upper.kind) : roomOf(topOfRiser.floorKey, topOfRiser.position, "riser");
  const headFloor = floorByKey.get(headend.floorKey)!;
  if (!upper && enclosures.length > 0) {
    warnings.push({
      code: "headend-assumed",
      message: "No se ha encontrado el recinto superior (RITS) ni un recinto único (RITU): la cabecera de RTV se ha supuesto en lo alto de la vertical. Rotula el recinto o dibuja el bloque «RITS».",
    });
  }

  // ----- Registros principales: en el recinto inferior, en el único o al pie de la vertical -----
  const lower = enclosures.find((item) => item.kind === "riti") ?? enclosures.find((item) => item.kind === "ritu");
  const footOfRiser = riser.floors[0];
  const origin = lower ? roomOf(lower.floorKey, lower.position, lower.kind) : roomOf(footOfRiser.floorKey, footOfRiser.position, "riser");
  const originFloor = floorByKey.get(origin.floorKey)!;
  if (!lower && enclosures.length > 0) {
    warnings.push({
      code: "origin-assumed",
      message: "No se ha encontrado el recinto inferior (RITI) ni un recinto único (RITU): los registros principales se han supuesto al pie de la vertical. Rotula el recinto o dibuja el bloque «RITI».",
    });
  }

  // ----- Derivadores: uno por bajante en el registro de cada planta con usuarios -----
  const maxTap = TAP_OUTPUTS[TAP_OUTPUTS.length - 1];
  const withPau = units.filter((unit) => unit.pau && unit.secondary);
  interface Draft extends Omit<NetworkLevel, "branch" | "order" | "trunkM" | "last"> {
    floorOrder: number;
  }
  const drafts: Draft[] = [];
  let registers = 0;
  let pauPerFloor = 0;
  for (const register of secondaryRegisters) {
    const floor = floorByKey.get(register.floorKey)!;
    registers += floor.repeat;
    const here = withPau.filter((unit) => unit.pau!.floorKey === floor.key);
    for (let copy = 0; copy < floor.repeat; copy++) {
      const fed = here.filter((unit) => copy < unit.copies);
      pauPerFloor = Math.max(pauPerFloor, fed.length);
      splitUsers(fed, maxTap).forEach((group, part) => {
        if (group.length === 0) return;
        drafts.push({
          id: `${floor.key}#${copy}.${part}`,
          floorKey: floor.key,
          copy,
          part,
          name: levelName(floor, copy),
          z: conduitZ(floor, copy),
          unitKeys: group.map((unit) => unit.unitKey),
          tapOutputs: commercialSize(TAP_OUTPUTS, group.length) ?? maxTap,
          usedOutputs: group.length,
          floorOrder: floor.order,
        });
      });
    }
  }

  // Dos ramas como mucho: la que baja de la cabecera y la que sube.
  // En una planta tipo que se repite, el recinto superior (o lo alto de la vertical) está en la copia más alta;
  // un recinto único, en la más baja, que es donde se ponen también los registros principales.
  const headCopy = headend.source === "ritu" ? 0 : headFloor.repeat - 1;
  const headZ = conduitZ(headFloor, headCopy);
  const isBelow = (item: Draft) => item.floorOrder < headFloor.order || (item.floorOrder === headFloor.order && item.copy < headCopy);
  const isAbove = (item: Draft) => item.floorOrder > headFloor.order || (item.floorOrder === headFloor.order && item.copy > headCopy);
  // La planta de la cabecera cuelga de la rama que baja. Si por debajo no hay nadie (un recinto único en la planta
  // baja), es el primer registro de la que sube: una sola rama, sin repartidor.
  const ownGoesUp = !drafts.some(isBelow) && drafts.some(isAbove);
  const goesUp = (item: Draft) => isAbove(item) || (ownGoesUp && !isBelow(item));
  const down = drafts.filter((item) => !goesUp(item)).sort((a, b) => b.z - a.z || a.part - b.part);
  const up = drafts.filter(goesUp).sort((a, b) => a.z - b.z || a.part - b.part);
  const firstM = Math.abs(levelOf(headFloor) - EQUIPMENT_HEIGHT_M) + headend.toRiserM;
  const levels: NetworkLevel[] = [];
  [down, up].forEach((items, branch) => {
    items.forEach((item, order) => {
      const previousZ = order === 0 ? headZ : items[order - 1].z;
      const { id, floorKey, copy, part, name, z, unitKeys, tapOutputs, usedOutputs } = item;
      levels.push({ id, floorKey, copy, part, name, z, branch, order, trunkM: (order === 0 ? firstM : 0) + Math.abs(z - previousZ), unitKeys, tapOutputs, usedOutputs, last: order === items.length - 1 });
    });
  });
  const split = down.length > 0 && up.length > 0;

  // ----- Usuarios: dispersión, distribuidor del PAU y acometidas de los operadores -----
  const originZ = conduitZ(originFloor);
  const feedBaseM = Math.abs(levelOf(originFloor) - EQUIPMENT_HEIGHT_M) + origin.toRiserM;
  const users: NetworkUser[] = [];
  for (const unit of withPau) {
    const own = levels.filter((level) => level.floorKey === unit.pau!.floorKey && level.unitKeys.includes(unit.unitKey)).sort((a, b) => a.copy - b.copy);
    if (own.length === 0) continue;
    const rtvOutlets = unit.registers.rtv;
    const neededOutputs =
      unit.type === "dwelling" ? Math.max(unit.rooms ?? 0, rtvOutlets, RTV_NETWORK.minDwellingOutlets) : Math.max(rtvOutlets, unit.required?.rtvRegisters ?? 0, 1);
    users.push({
      unitKey: unit.unitKey,
      copies: own.length,
      levelIds: own.map((level) => level.id),
      dropM: unit.secondary!.lengthM,
      neededOutputs,
      distributorOutputs: commercialSize(DISTRIBUTOR_OUTPUTS, neededOutputs) ?? neededOutputs,
      rtvOutlets,
      feedM: own.map((level) => feedBaseM + Math.abs(level.z - originZ) + unit.secondary!.lengthM),
    });
  }
  const pau = users.reduce((sum, user) => sum + user.copies, 0);

  // Las estancias comunes de uso general también llevan PAU (Anexo III, nota 1): no se miden, se avisa de que faltan
  const communal = floors.flatMap((floor) => floor.analysis.floor.rooms.filter((room) => floor.roomUnits[room.id] === "common" && isCommunityRoom(room.name)).map((room) => room.name));
  if (pau > 0 && communal.length > 0) {
    warnings.push({
      code: "common-rooms-without-pau",
      message: `Se han contado ${pau} usuarios (PAU): viviendas, locales y oficinas. Falta sumar ${communal.length === 1 ? "la estancia común" : "las estancias comunes"} (${[...new Set(communal)].join(", ")}): el reglamento pide un PAU en cada estancia común de uso general, y eso puede añadir tubos, acometidas y material (RD 346/2011, Anexo III, nota 1).`,
    });
  }

  // ----- Captación: mástil sobre un muro de la última planta, junto a la cabecera -----
  const topFloor = floors[floors.length - 1];
  const roofZ = topFloor.elevationM + topFloor.repeat * topFloor.heightM;
  const headOnTop = headFloor.key === topFloor.key;
  const captureTarget = headOnTop ? headend.position : riserNear(topFloor);
  let drawnMast: Point2 | null = null;
  for (let index = floors.length - 1; index >= 0 && !drawnMast; index--) {
    const symbol = floors[index].symbols.find((item) => item.kind === "antenna");
    if (symbol) drawnMast = toFloor(topFloor, toBuilding(floors[index], symbol.position));
  }
  const mast = drawnMast ?? nearestWall(topFloor.analysis.floor, captureTarget, MAST_WALL_REACH_M);
  const heightAboveGroundM = roofZ + ASSUMED_MAST_M;
  const captureDropM = headOnTop
    ? Math.max(0, roofZ - (headFloor.elevationM + headCopy * headFloor.heightM + EQUIPMENT_HEIGHT_M))
    : Math.max(0, roofZ - headZ) + headend.toRiserM + Math.abs(levelOf(headFloor) - EQUIPMENT_HEIGHT_M);
  const capture: NetworkCapture = {
    floorKey: topFloor.key,
    position: mast,
    source: drawnMast ? "drawn" : "assumed",
    roofZ,
    mastM: ASSUMED_MAST_M,
    antennas: [...ASSUMED_ANTENNAS],
    satelliteReserve: SATELLITE_RESERVE,
    heightAboveGroundM,
    windKmh: windKmhAt(heightAboveGroundM),
    ...(topFloor.rank === TOP_RANKS.roof ? { roofLevel: { heightAboveGroundM: topFloor.elevationM + ASSUMED_MAST_M, windKmh: windKmhAt(topFloor.elevationM + ASSUMED_MAST_M) } } : {}),
    cableM: ASSUMED_MAST_M + manhattan(mast, captureTarget) + captureDropM,
    viaRiser: !headOnTop,
    run: elbow(mast, captureTarget),
    target: captureTarget,
  };

  // ----- Redes de los operadores -----
  const feeds = users.flatMap((user) => user.feedM);
  const usersM = feeds.reduce((sum, value) => sum + value, 0);
  const meanM = feeds.length > 0 ? usersM / feeds.length : 0;
  const longestM = feeds.reduce((best, value) => Math.max(best, value), 0);
  const { twistedPair, coax } = OPERATOR_DEMAND;
  // Sin viviendas es un edificio de locales u oficinas: cada uno lleva dos acometidas de pares y dos de fibra
  // (Anexo II, apdos. 3.1.1.a.iii y 3.1.4.a.iii), igual que en la calculadora de fibra. El coaxial sigue con una.
  const offices = withPau.every((unit) => unit.type !== "dwelling");
  const pairDrops = pau * (offices ? twistedPair.perPremisesInOfficeBuilding : twistedPair.perPremises);
  const fiberDrops = pau * (offices ? FIBER_DEMAND.officeBuilding.drops : FIBER_DEMAND.premises.drops);
  const pairsTotal = pau > 0 ? Math.ceil((pairDrops + twistedPair.common) * twistedPair.spareFactor - 1e-9) : 0;
  const star = pau <= coax.starMaxPau;
  // Lo que recorre por la vertical un cable común (coaxial en árbol o multifibra): hasta el registro más alto y, si los
  // hay por debajo del recinto, también hasta el más bajo.
  const reach = (side: 1 | -1) => levels.reduce((best, level) => Math.max(best, side * (level.z - originZ)), 0);
  const farthest = reach(1) + reach(-1);
  const fiberDirect = pau <= FIBER_DEMAND.directDropsMaxPau.flats;
  const fiberTotal = pau > 0 ? Math.ceil((fiberDrops + FIBER_DEMAND.commonDrops) * FIBER_DEMAND.spareFactor - 1e-9) : 0;
  const dropsM = users.reduce((sum, user) => sum + user.dropM * user.copies, 0);
  const registerLevels = levels.filter((level) => level.part === 0);
  const operators: OperatorNetworks = {
    twistedPair: {
      users: pairDrops,
      common: pau > 0 ? twistedPair.common : 0,
      total: pairsTotal,
      usersM: (usersM * pairDrops) / Math.max(1, pau),
      spareM: Math.max(0, pairsTotal - pairDrops) * meanM,
      longestM,
    },
    coax: {
      topology: star ? "star" : "tree",
      users: pau,
      common: pau > 0 ? coax.common : 0,
      usersM: star ? usersM : dropsM,
      spareM: star && pau > 0 ? coax.common * meanM : 0,
      trunkM: star ? 0 : feedBaseM + farthest,
      taps: star
        ? []
        : registerLevels.map((level) => {
            const used = levels.filter((item) => item.floorKey === level.floorKey && item.copy === level.copy).reduce((sum, item) => sum + item.usedOutputs, 0);
            return { levelId: level.id, outputs: commercialSize(TAP_OUTPUTS, used) ?? used, used };
          }),
    },
    fiber: {
      topology: fiberDirect ? "direct" : "riser",
      users: fiberDrops,
      common: pau > 0 ? FIBER_DEMAND.commonDrops : 0,
      total: fiberTotal,
      fibersPerDrop: FIBER_DEMAND.fibersPerDrop,
      usersM: ((fiberDirect ? usersM : dropsM) * fiberDrops) / Math.max(1, pau),
      spareM: fiberDirect ? Math.max(0, fiberTotal - fiberDrops) * meanM : 0,
      riserFibers: fiberDirect ? 0 : fiberTotal * FIBER_DEMAND.fibersPerDrop,
      riserM: fiberDirect ? 0 : feedBaseM + farthest,
      boxes: fiberDirect ? 0 : registerLevels.length,
    },
  };
  if (longestM > twistedPair.maxLengthM) {
    warnings.push({
      code: "pairs-too-long",
      message: `La acometida de pares trenzados más larga sale de unos ${Math.round(longestM)} m: el reglamento toma como referencia menos de ${twistedPair.maxLengthM} m del registro principal al PAU (Anexo II, apdo. 3.1.1). El proyecto debe justificarlo o usar otra solución.`,
    });
  }

  // ----- Entrada: arqueta, canalización externa y de enlace inferior -----
  const entry = findEntry(floors, origin, originFloor, toBuilding, toFloor);
  if (!entry) {
    warnings.push({
      code: "entry-not-found",
      message: "No se ha podido situar la arqueta de entrada: en el plano de la planta baja no se encuentra una fachada cerca del recinto de los registros principales. En la lista de material faltan la arqueta, la canalización externa y la de enlace inferior: mídelas en el proyecto.",
    });
  }

  // ----- Tubos, registros y recintos del Anexo III -----
  // Plantas sobre el suelo, con la baja: ni los sótanos ni el plano de la cubierta son alturas del edificio.
  const totalFloors = floors.reduce((sum, floor) => sum + (floor.rank >= 0 && floor.rank !== TOP_RANKS.roof ? floor.repeat : 0), 0);
  const conduitInput: IctConduitInput = {
    building: "flats",
    pau: Math.min(2000, Math.max(1, pau)),
    externalM: Math.min(5000, entry?.externalM ?? 0),
    linkM: Math.min(5000, entry?.linkM ?? 0),
    linkMounting: "embedded",
    secondaryM: Math.min(1000, users.reduce((best, user) => Math.max(best, user.dropM), 0)),
    floors: Math.min(100, Math.max(1, totalFloors)),
    pauPerFloor: Math.min(100, Math.max(1, pauPerFloor)),
    verticals: 1,
  };
  const sized = calculateIctConduits(conduitInput);
  for (const warning of sized.warnings) if (warning.code === "too-many-per-floor") warnings.push(warning);
  // Un recinto único dibujado en un edificio que pasa de lo que admite el reglamento: ampliado o dos recintos.
  if (sameRoom(headend, origin) && headend.source === "ritu" && !sized.items.some((item) => item.id === "singleRoom")) {
    const extended = sized.items.find((item) => item.id === "extendedRoom");
    const limits = `${SINGLE_ROOM.flats.maxFloors - 1} alturas y planta baja y ${SINGLE_ROOM.flats.maxPau} usuarios`;
    warnings.push({
      code: "single-room-over-limits",
      message: extended
        ? `El plano tiene un recinto único (RITU), que el reglamento admite hasta ${limits}. Este edificio pasa de ahí: el recinto tiene que ser ampliado (RITU-A), de ${extended.minimum} como mínimo, o hay que hacer recinto inferior y superior (RD 346/2011, Anexo III, apdo. 4.5.3).`
        : `El plano tiene un recinto único (RITU), que el reglamento admite hasta ${limits}, y ampliado (RITU-A) hasta ${EXTENDED_SINGLE_ROOM[EXTENDED_SINGLE_ROOM.length - 1].upToPau} usuarios. Con ${pau} usuarios hacen falta el recinto inferior y el superior (RD 346/2011, Anexo III, apdo. 4.5.3).`,
    });
  }

  // Registros de paso de la secundaria (Anexo III, apdo. 5.9): uno en la derivación a cada usuario si en la planta hay seis
  // viviendas o más, y siempre los que hagan falta para no dejar más de 15 m entre dos registros.
  const manyPerFloor = conduitInput.pauPerFloor >= BRANCH_REGISTER_WAIVER.lessThanPerFloor;
  const passRegisters = users.reduce((sum, user) => sum + Math.max(manyPerFloor ? 1 : 0, Math.ceil(user.dropM / SECONDARY_CANALIZATION.passRegisterEveryM - 1e-9) - 1) * user.copies, 0);

  const lift = floors.some((floor) => floor.analysis.floor.rooms.some((room) => LIFT_ROOM.test(normalizeName(room.name))));

  return {
    pau,
    registers,
    trunks: RTV_NETWORK.cablesPerPau,
    capture,
    headend,
    split,
    levels,
    users,
    origin,
    operators,
    entry,
    conduits: { pau: conduitInput.pau, pauPerFloor: conduitInput.pauPerFloor, floors: conduitInput.floors, main: sized.main, externalConduits: sized.externalConduits, branchRegister: sized.branchRegister, passRegisters, items: sized.items },
    lift,
    warnings,
  };
}

/**
 * Longitud de un tramo a la décima de metro, que es como se enseña. Las partidas de «N tramos de L m» se calculan
 * con ella: quien repita la cuenta (N × L y el margen) llega a la cantidad de la lista.
 */
export function shownLength(valueM: number): number {
  return Math.round(valueM * 10) / 10;
}

/** `true` si la cabecera y los registros principales están en el mismo recinto (un recinto único). */
export function sameRoom(a: NetworkRoom, b: NetworkRoom): boolean {
  return a.source === b.source && a.floorKey === b.floorKey && manhattan(a.position, b.position) < 1e-6;
}

/** Por dónde entran los operadores: la arqueta dibujada o, si no hay, la fachada más cercana al recinto inferior. */
function findEntry(
  floors: BuildingFloor[],
  origin: NetworkRoom,
  originFloor: BuildingFloor,
  toBuilding: (floor: BuildingFloor, point: Point2) => Point2,
  toFloor: (floor: BuildingFloor, point: Point2) => Point2,
): NetworkEntry | null {
  // Los operadores entran a ras de calle: por la planta baja (la primera que no es sótano), esté donde esté el recinto.
  const entryFloor = floors.find((floor) => floor.rank >= 0) ?? floors[floors.length - 1];
  const target = toFloor(entryFloor, toBuilding(originFloor, origin.position));
  const riseM = Math.abs(entryFloor.elevationM - originFloor.elevationM);

  for (const floor of floors) {
    const symbol = floor.symbols.find((item) => item.kind === "entryChamber");
    if (!symbol) continue;
    const chamber = toFloor(entryFloor, toBuilding(floor, symbol.position));
    const exit = nearestExit(entryFloor.analysis.floor, target, FACADE_REACH_M, 0);
    // La fachada por la que entra: la del lado de la arqueta. Si no se encuentra, se une en recto.
    const facade = exit && manhattan(exit.facade, chamber) < manhattan(target, chamber) ? exit.facade : chamber;
    return { floorKey: entryFloor.key, facade, chamber, source: "drawn", run: elbow(facade, target), linkM: manhattan(facade, target) + riseM, riseM, externalM: manhattan(chamber, facade) };
  }
  const exit = nearestExit(entryFloor.analysis.floor, target, FACADE_REACH_M, CHAMBER_OFFSET_M);
  if (!exit) return null;
  return { floorKey: entryFloor.key, facade: exit.facade, chamber: exit.outside, source: "assumed", run: elbow(exit.facade, target), linkM: manhattan(exit.facade, target) + riseM, riseM, externalM: CHAMBER_OFFSET_M };
}
