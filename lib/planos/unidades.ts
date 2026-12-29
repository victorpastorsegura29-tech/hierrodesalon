// Viviendas, locales, oficinas y zonas comunes de una planta.
//
// Una planta de un edificio tiene varias «unidades» (cada vivienda, local u
// oficina, con su cuadro) y zonas comunes (portal, rellano, escalera, cuarto de
// contadores...). Para separarlas se miran las puertas: una unidad es lo que se
// recorre desde su cuadro pasando por sus puertas sin salir a las zonas comunes.
//
//   1. Cada puerta (o hueco) une las dos estancias que tiene a sus lados.
//   2. Las estancias que se llaman como una zona común («RELLANO», «PORTAL»,
//      «CONTADORES»...) se apartan. Lo que queda unido por puertas es una unidad.
//   3. Si un grupo tiene varios cuadros, se busca la estancia que los separa
//      (el rellano sin rótulo) y pasa a zonas comunes.
//   4. Los grupos sin cuadro son zonas comunes (escalera, ascensor) o parte de
//      una vivienda que tiene el cuadro en otra planta (dúplex): eso se decide
//      al juntar las plantas.
//
// Son criterios de la herramienta, no valores normativos.

import type { Segment } from "./aplanar";
import type { FloorReading, FloorRegion, PlanPoint } from "./analizar";
import { normalizeName } from "./clasificar";
import type { Point2 } from "./dxf";
import { cellOf, isInside, roomAt, type FloorMap } from "./estancias";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type UnitType = "dwelling" | "premises" | "office" | "garage" | "common";

export const UNIT_TYPE_NAMES: Record<UnitType, string> = {
  dwelling: "Vivienda",
  premises: "Local comercial",
  office: "Oficina",
  garage: "Garaje",
  common: "Zonas comunes",
};

/** Una puerta o un hueco entre dos estancias (0 = no se sabe, −1 = exterior). */
export interface RoomLink {
  a: number;
  b: number;
  door: Segment;
}

/** Unidad de una planta, antes de juntar las plantas. */
export interface FloorUnitDraft {
  /** Estancias (números de `floor.rooms`). */
  rooms: number[];
  /** Puntos de tipo cuadro que tiene dentro. */
  panels: number[];
  /** Puntos que tiene dentro (todos los tipos). */
  points: number[];
  /** `true` si es zona común. */
  common: boolean;
  /** Tipo que dicen sus rótulos, o `null` si no dicen nada. */
  labeledType: UnitType | null;
  /** Nombre que trae el plano («VIVIENDA A», «LOCAL 2», «1ºB»), o `null`. */
  labeledName: string | null;
  /** Tiene cocina. */
  kitchen: boolean;
  /** Tiene baño o aseo. */
  bathroom: boolean;
  bedrooms: number;
  areaM2: number;
  /** Recuadro de sus estancias, en metros (coordenadas de la planta). */
  box: FloorRegion;
  /** Tiene alguna puerta a la calle. */
  streetDoor: boolean;
  /** Tiene alguna puerta a una zona común. */
  commonDoor: boolean;
  /** Puerta por la que se entra desde las zonas comunes o desde la calle (la primera que se encuentra). */
  entrance: Segment | null;
}

export interface FloorUnits {
  units: FloorUnitDraft[];
  links: RoomLink[];
  /** Estancias de zonas comunes que tienen la centralización de contadores. */
  metersRooms: number[];
  /** Estancias de zonas comunes que son recintos de telecomunicaciones (RITI, RITS, RITU). */
  telecomRooms: Array<{ room: number; kind: "riti" | "rits" | "ritu" }>;
  /** Estancias que son patinillo o canaladura de instalaciones. */
  shaftRooms: number[];
  /** Estancias con un rótulo claro de zona común (rellano, portal, contadores...). */
  strongCommonRooms: number[];
  /**
   * Las de rótulo que solo tiene un edificio (rellano, portal, contadores,
   * RITI...). Un ascensor, un cuarto de instalaciones, un patinillo o una
   * rampa también pueden estar en una casa.
   */
  buildingCommonRooms: number[];
  /** Estancias que se llaman escalera. */
  stairRooms: number[];
  /** Estancias con un rótulo de unidad («VIVIENDA A», «LOCAL 1», «OFICINA», «1ºA», «GARAJE»). */
  unitLabels: Array<{ room: number; type: UnitType; name: string | null }>;
  /** Avisos de la planta. */
  notes: string[];
}

// ---------------------------------------------------------------------------
// Qué dicen los textos
// ---------------------------------------------------------------------------

/** Zonas comunes claras: nunca son parte de una vivienda. */
const STRONG_COMMON =
  /\b(rellanos?|portal|zaguan|zonas? comun\w*|elementos comunes|ascensor\w*|montacargas|contadores|centralizacion|cuarto (de )?(contadores|instalaciones|maquinas|basuras|telecomunicaciones|electricidad|limpieza)|riti|rits|ritu|rit|recinto\w*|basuras|grupo de presion|local tecnico|sala de maquinas|patinillo\w*|canaladura|montante\w*|shunt|hueco (de )?instalaciones|vestibulo (de )?independencia|pasillo comun|distribuidor comun|acceso (al? )?garaje|rampa)\b/;
/** Zonas comunes que solo tiene un edificio de varias unidades (no una casa). */
const BUILDING_COMMON =
  /\b(rellanos?|portal|zaguan|zonas? comun\w*|elementos comunes|contadores|centralizacion|riti|rits|ritu|rit|recinto\w*|vestibulo (de )?independencia|pasillo comun|distribuidor comun|montacargas)\b/;
/** Pueden ser zonas comunes o estar dentro de una vivienda. */
const WEAK_COMMON = /\b(escaleras?|escalera comun|vestibulo\w*|hall|pasillo\w*|distribuidor\w*|entrada|recibidor\w*|acceso|caja de escalera)\b/;

/**
 * Salas de uso de toda la comunidad. «Sala de reuniones» no está: también la
 * tienen las oficinas.
 */
const COMMUNITY_ROOM =
  /\b(sala|salon|local|cuarto) (de (la )?comunidad|comunitari[ao]|de (la )?comunidad de (propietarios|vecinos)|de (los )?vecinos|social|de usos multiples)\b/;

/** Estancias comunes de uso general, que llevan su propio punto de acceso a la ICT: las de la comunidad y el gimnasio. */
export function isCommunityRoom(name: string): boolean {
  const text = normalizeName(name);
  return COMMUNITY_ROOM.test(text) || /\bgimnasio\b/.test(text);
}

const STAIR_WORDS = /\b(escaleras?|caja de escalera)\b/;

const DWELLING_WORDS = /\b(vivienda\w*|viv|piso|apartamento\w*|apto|duplex|triplex|unifamiliar|chalet)\b/;
const PREMISES_WORDS = /\b(locale?s?( comercial\w*)?|tienda\w*|comercio\w*|bajo comercial)\b/;
const OFFICE_WORDS = /\b(oficinas?)\b/;
const GARAGE_WORDS = /\b(garajes?|aparcamiento\w*|parking)\b/;
/** «1ºA», «2º B», «3 C», «BAJO A»: nombre de vivienda. */
const DOOR_CODE = /^(\d{1,2}\s*[ºª°o]?\s*-?\s*[a-h]|bajo\s*[a-h]|atico\s*[a-h]?)$/i;

export interface UnitTextInfo {
  common: "strong" | "weak" | null;
  type: UnitType | null;
  /** El texto nombra la unidad («VIVIENDA A», «LOCAL 1», «1ºA»). */
  names: boolean;
  meters: boolean;
  telecom: "riti" | "rits" | "ritu" | null;
  shaft: boolean;
  /** El texto dice que es una escalera. */
  stair: boolean;
  /** Es una zona común que solo tiene un edificio (rellano, portal, contadores...). */
  building: boolean;
}

/** Lo que dice un texto suelto del plano sobre la zona en la que está. */
export function classifyUnitText(raw: string): UnitTextInfo {
  const text = normalizeName(raw);
  const info: UnitTextInfo = { common: null, type: null, names: false, meters: false, telecom: null, shaft: false, stair: false, building: false };
  if (text === "" || text.split(" ").length > 8) return info;
  info.stair = STAIR_WORDS.test(text);
  info.meters = /\b(contadores|centralizacion)\b/.test(text);
  info.telecom = /\britu\b/.test(text) ? "ritu" : /\brits\b/.test(text) ? "rits" : /\briti\b/.test(text) ? "riti" : null;
  info.shaft = /\b(patinillo\w*|canaladura|montante\w*|shunt|hueco (de )?instalaciones)\b/.test(text);
  if (STRONG_COMMON.test(text) || COMMUNITY_ROOM.test(text)) {
    info.building = BUILDING_COMMON.test(text);
    info.common = "strong";
    info.type = "common";
    return info;
  }
  if (GARAGE_WORDS.test(text)) info.type = "garage";
  else if (OFFICE_WORDS.test(text)) info.type = "office";
  else if (PREMISES_WORDS.test(text)) info.type = "premises";
  else if (DWELLING_WORDS.test(text)) info.type = "dwelling";
  if (info.type !== null) {
    info.names = true;
    return info;
  }
  if (DOOR_CODE.test(raw.trim()) || DOOR_CODE.test(text)) {
    info.type = "dwelling";
    info.names = true;
    return info;
  }
  if (WEAK_COMMON.test(text)) info.common = "weak";
  return info;
}

/** Deja un rótulo de unidad presentable: «VIVIENDA  A» → «Vivienda A». */
export function cleanUnitName(raw: string): string {
  const text = raw
    .replace(/\\P/g, " ")
    .replace(/\{\\[^;{}]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text === "") return text;
  // Solo se cambian las mayúsculas si viene todo en mayúsculas.
  if (text !== text.toUpperCase()) return text;
  return text
    .toLowerCase()
    .split(" ")
    .map((word, index) => (index === 0 || word.length > 2 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ")
    .replace(/\b([a-h])\b/g, (letter) => letter.toUpperCase());
}

// ---------------------------------------------------------------------------
// Puertas entre estancias
// ---------------------------------------------------------------------------

/** Lo más lejos que se busca estancia a cada lado de una puerta (muros gruesos incluidos). */
const DOOR_PROBE_MAX_M = 0.9;
const DOOR_PROBE_STEP_M = 0.03;

/** Estancia (o −1 si es exterior, 0 si no se encuentra) a un lado de una puerta. */
function sideOf(floor: FloorMap, middle: Point2, normal: Point2, side: 1 | -1): number {
  const { grid, roomIds } = floor;
  for (let distance = DOOR_PROBE_STEP_M; distance <= DOOR_PROBE_MAX_M; distance += DOOR_PROBE_STEP_M) {
    const point = { x: middle.x + normal.x * side * distance, y: middle.y + normal.y * side * distance };
    if (!isInside(floor, point)) return -1;
    const { ix, iy } = cellOf(grid, point);
    const id = roomIds[iy * grid.nx + ix];
    if (id > 0) return id;
  }
  return 0;
}

/** Puertas y huecos de la planta con la estancia que queda a cada lado. */
export function roomLinks(reading: FloorReading): RoomLink[] {
  const { floor, closures } = reading;
  const links: RoomLink[] = [];
  const seen = new Set<string>();
  for (const door of closures) {
    const length = Math.hypot(door.b.x - door.a.x, door.b.y - door.a.y);
    if (length < 0.3) continue;
    const middle = { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 };
    const normal = { x: -(door.b.y - door.a.y) / length, y: (door.b.x - door.a.x) / length };
    const a = sideOf(floor, middle, normal, 1);
    const b = sideOf(floor, middle, normal, -1);
    if (a === b || a === 0 || b === 0) continue;
    const key = `${Math.min(a, b)}|${Math.max(a, b)}|${Math.round(middle.x * 10)}|${Math.round(middle.y * 10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ a, b, door });
  }
  return links;
}

/**
 * Estancias que se tocan a través de un muro de hasta `maxWallM` de grueso, y
 * estancias que dan a la fachada. Sirve para colocar lo que no tiene puertas.
 */
export function wallNeighbours(floor: FloorMap, maxWallM = 0.6): { pairs: Set<string>; facade: Set<number> } {
  const { grid, roomIds, inside } = floor;
  const { nx } = grid;
  const total = nx * grid.ny;
  const owner = new Int32Array(total);
  const steps = new Uint16Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < total; i++) {
    if (roomIds[i] > 0) {
      owner[i] = roomIds[i];
      queue[tail++] = i;
    }
  }
  const limit = Math.max(1, Math.ceil(maxWallM / 2 / grid.cell));
  const pairs = new Set<string>();
  const facade = new Set<number>();
  while (head < tail) {
    const index = queue[head++];
    const x = index % nx;
    const from = owner[index];
    const visit = (next: number) => {
      if (inside[next] === 0) {
        facade.add(from);
        return;
      }
      const other = owner[next];
      if (other === 0) {
        if (steps[index] >= limit) return;
        owner[next] = from;
        steps[next] = steps[index] + 1;
        queue[tail++] = next;
      } else if (other !== from) {
        pairs.add(`${Math.min(other, from)}|${Math.max(other, from)}`);
      }
    };
    if (x > 0) visit(index - 1);
    else facade.add(from);
    if (x < nx - 1) visit(index + 1);
    else facade.add(from);
    if (index >= nx) visit(index - nx);
    else facade.add(from);
    if (index < total - nx) visit(index + nx);
    else facade.add(from);
  }
  return { pairs, facade };
}

// ---------------------------------------------------------------------------
// Unidades de una planta
// ---------------------------------------------------------------------------

/** Compara dos listas de criterios, del primero al último (positivo si gana `a`). */
function compareRanks(a: number[], b: number[]): number {
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}

/** Componentes conexas de `nodes` usando `adjacency` (sin pasar por `removed`). */
function components(nodes: number[], adjacency: Map<number, Set<number>>, removed: ReadonlySet<number>): number[][] {
  const pool = new Set(nodes.filter((node) => !removed.has(node)));
  const result: number[][] = [];
  for (const start of pool) {
    if (!pool.has(start)) continue;
    const group: number[] = [];
    const stack = [start];
    pool.delete(start);
    while (stack.length > 0) {
      const node = stack.pop()!;
      group.push(node);
      for (const next of adjacency.get(node) ?? []) {
        if (pool.has(next)) {
          pool.delete(next);
          stack.push(next);
        }
      }
    }
    result.push(group.sort((a, b) => a - b));
  }
  return result;
}

/**
 * Separa las unidades de una planta. `points` son los puntos de la planta con
 * su estancia ya puesta (`roomId`). `forcedCommon` son estancias que se sabe
 * que son zona común por otra planta (la escalera que sigue a la de abajo).
 */
export function detectFloorUnits(reading: FloorReading, forcedCommon: ReadonlySet<number> = new Set()): FloorUnits {
  const { floor, points, texts } = reading;
  const rooms = floor.rooms;
  const notes: string[] = [];

  // ----- Lo que dicen los textos de cada estancia -----
  const info = rooms.map(() => ({
    common: null as "strong" | "weak" | null,
    type: null as UnitType | null,
    name: null as string | null,
    meters: false,
    telecom: null as "riti" | "rits" | "ritu" | null,
    shaft: false,
    stair: false,
    building: false,
  }));
  for (const text of texts) {
    const room = roomAt(floor, text.position, 0.3);
    if (room === 0) continue;
    const found = classifyUnitText(text.text);
    const target = info[room - 1];
    if (found.common === "strong" || (found.common === "weak" && target.common === null)) target.common = found.common;
    if (found.type && found.type !== "common" && target.type === null) {
      target.type = found.type;
      if (found.names) target.name = cleanUnitName(text.text);
    }
    if (found.meters) target.meters = true;
    if (found.telecom) target.telecom = found.telecom;
    if (found.shaft) target.shaft = true;
    if (found.stair) target.stair = true;
    if (found.building) target.building = true;
  }

  // ----- Puertas -----
  const links = roomLinks(reading);
  const adjacency = new Map<number, Set<number>>();
  for (const room of rooms) adjacency.set(room.id, new Set());
  const streetDoors = new Map<number, Segment>();
  for (const link of links) {
    if (link.a > 0 && link.b > 0) {
      adjacency.get(link.a)!.add(link.b);
      adjacency.get(link.b)!.add(link.a);
    } else {
      const room = link.a > 0 ? link.a : link.b;
      if (!streetDoors.has(room)) streetDoors.set(room, link.door);
    }
  }

  // ----- Puntos y cuadros de cada estancia -----
  const pointsOf = new Map<number, PlanPoint[]>();
  for (const point of points) {
    const list = pointsOf.get(point.roomId);
    if (list) list.push(point);
    else pointsOf.set(point.roomId, [point]);
  }
  const panelsIn = (room: number): number => (pointsOf.get(room) ?? []).filter((point) => point.kind === "panel").length;
  const panelCount = (group: number[]): number => group.reduce((sum, room) => sum + panelsIn(room), 0);

  // ----- Zonas comunes claras y grupos por puertas -----
  const dwellingRoom = (room: number): boolean => {
    const type = rooms[room - 1].type;
    return type === "kitchen" || type === "bathroom" || type === "bedroom" || type === "living";
  };
  const common = new Set<number>(rooms.filter((room) => info[room.id - 1].common === "strong" || forcedCommon.has(room.id)).map((room) => room.id));
  // La escalera y el vestíbulo o pasillo que lleva a ella son zona común si dan a
  // otra zona común, no tienen cuadro y no dan a ninguna estancia de vivienda
  // (una escalera interior de un dúplex da al salón o al recibidor de la vivienda).
  const isStair = (room: number): boolean => info[room - 1].stair;
  for (let changed = true; changed; ) {
    changed = false;
    for (const room of rooms) {
      const id = room.id;
      if (common.has(id) || info[id - 1].common !== "weak" || panelsIn(id) > 0) continue;
      const next = [...adjacency.get(id)!];
      if (!next.some((other) => common.has(other))) continue;
      if (next.some((other) => !common.has(other) && dwellingRoom(other))) continue;
      if (!isStair(id) && !next.some(isStair)) continue;
      common.add(id);
      changed = true;
    }
  }
  const groups: number[][] = [];
  const pending = components(
    rooms.map((room) => room.id),
    adjacency,
    common,
  );
  const unitLike = (group: number[]): boolean =>
    group.some((room) => rooms[room - 1].type === "kitchen" || (info[room - 1].type !== null && info[room - 1].type !== "common"));

  // Un grupo con varios cuadros se parte por la estancia que los separa.
  while (pending.length > 0) {
    const group = pending.pop()!;
    if (panelCount(group) <= 1) {
      groups.push(group);
      continue;
    }
    let best: { room: number; parts: number[][]; score: number; rank: number[] } | null = null;
    for (const room of group) {
      // Una estancia de vivienda (cocina, baño, dormitorio, salón) no separa dos unidades.
      if (dwellingRoom(room) && info[room - 1].common === null) continue;
      const parts = components(group, adjacency, new Set([room]));
      const withPanel = parts.filter((part) => panelCount(part) > 0).length;
      if (withPanel < 2) continue;
      const rank = [
        withPanel,
        info[room - 1].common === "weak" ? 1 : 0,
        panelsIn(room) === 0 ? 1 : 0,
        adjacency.get(room)!.size,
        rooms[room - 1].areaM2,
      ];
      if (!best || compareRanks(rank, best.rank) > 0) best = { room, parts, score: withPanel, rank };
    }
    if (!best) {
      groups.push(group);
      continue;
    }
    // Solo se parte si las partes parecen unidades (cocina o rótulo de vivienda, local u oficina),
    // si salen tres o más, o si la estancia que separa se llama como una zona común.
    const panelParts = best.parts.filter((part) => panelCount(part) > 0);
    const accepted = best.score >= 3 || info[best.room - 1].common === "weak" || panelParts.every(unitLike);
    if (!accepted) {
      groups.push(group);
      continue;
    }
    common.add(best.room);
    pending.push(...best.parts);
  }

  // ----- Grupos sin cuadro: zona común o parte de una unidad -----
  const { pairs } = wallNeighbours(floor);
  const touches = (a: number, b: number): boolean => pairs.has(`${Math.min(a, b)}|${Math.max(a, b)}`);
  const units: FloorUnitDraft[] = [];
  const draftOf = (group: number[], isCommon: boolean): FloorUnitDraft => {
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    let labeledType: UnitType | null = null;
    let labeledName: string | null = null;
    const types = new Set<UnitType>();
    for (const room of group) {
      const item = rooms[room - 1];
      box.minX = Math.min(box.minX, item.min.x);
      box.minY = Math.min(box.minY, item.min.y);
      box.maxX = Math.max(box.maxX, item.max.x);
      box.maxY = Math.max(box.maxY, item.max.y);
      const text = info[room - 1];
      if (text.type && text.type !== "common") types.add(text.type);
      if (text.name && labeledName === null && text.type !== "garage") labeledName = text.name;
    }
    // Un garaje dentro de una vivienda (unifamiliar) no hace que la vivienda sea un garaje.
    for (const type of TYPE_PRIORITY) {
      if (!types.has(type)) continue;
      if (type === "garage" && group.some(dwellingRoom)) continue;
      labeledType = type;
      break;
    }
    if (labeledType === "garage" && labeledName === null) {
      const garage = group.find((room) => info[room - 1].type === "garage" && info[room - 1].name);
      if (garage !== undefined) labeledName = info[garage - 1].name;
    }
    const inGroup = new Set(group);
    let entrance: Segment | null = null;
    let commonDoor = false;
    for (const link of links) {
      const mine = inGroup.has(link.a) ? link.b : inGroup.has(link.b) ? link.a : null;
      if (mine === null || inGroup.has(mine)) continue;
      if (mine > 0 && commonRooms.has(mine)) {
        commonDoor = true;
        entrance ??= link.door;
      }
    }
    const street = group.find((room) => streetDoors.has(room));
    if (!entrance && street !== undefined) entrance = streetDoors.get(street)!;
    return {
      rooms: group,
      panels: group.flatMap((room) => (pointsOf.get(room) ?? []).filter((point) => point.kind === "panel").map((point) => point.id)),
      points: group.flatMap((room) => (pointsOf.get(room) ?? []).map((point) => point.id)),
      common: isCommon,
      labeledType: isCommon ? "common" : labeledType,
      labeledName: isCommon ? null : labeledName,
      kitchen: group.some((room) => rooms[room - 1].type === "kitchen"),
      bathroom: group.some((room) => rooms[room - 1].type === "bathroom"),
      bedrooms: group.filter((room) => rooms[room - 1].type === "bedroom").length,
      areaM2: group.reduce((sum, room) => sum + rooms[room - 1].areaM2, 0),
      box,
      streetDoor: street !== undefined,
      commonDoor,
      entrance,
    };
  };
  const panelGroups = groups.filter((group) => panelCount(group) > 0);
  const orphanGroups = groups.filter((group) => panelCount(group) === 0);
  const commonRooms = new Set(common);
  const orphanUnits: number[][] = [];
  for (const group of orphanGroups) {
    // Sin puertas hacia fuera de sí mismo (un cuarto cerrado, o una puerta que no
    // se ha reconocido): es de la unidad con la que comparte muro, si solo hay una.
    const isolated = group.every((room) => [...adjacency.get(room)!].every((other) => group.includes(other)));
    if (isolated) {
      const neighbours = panelGroups.filter((other) => other.some((room) => group.some((mine) => touches(room, mine))));
      const besideCommon = group.some((room) => [...commonRooms].some((other) => touches(room, other)));
      if (neighbours.length === 1 && !besideCommon) {
        neighbours[0].push(...group);
        continue;
      }
    }
    const hasDwellingRooms = group.some(dwellingRoom);
    const labeled = group.some((room) => info[room - 1].type !== null && info[room - 1].type !== "common");
    if (hasDwellingRooms || labeled) {
      orphanUnits.push(group);
      continue;
    }
    for (const room of group) commonRooms.add(room);
  }
  for (const group of panelGroups) units.push(draftOf(group, false));
  for (const group of orphanUnits) units.push(draftOf(group, false));
  // Las zonas comunes de la planta van juntas en una sola «unidad».
  if (commonRooms.size > 0) units.push(draftOf([...commonRooms].sort((a, b) => a - b), true));

  // Una planta sin ninguna estancia común ni cuadro: una sola unidad sin cuadro (se decide al juntar las plantas).
  for (const unit of units) {
    if (!unit.common && unit.panels.length > 1) {
      notes.push(`${unit.labeledName ?? "Una unidad"} tiene ${unit.panels.length} cuadros: cada punto va al que le queda más cerca.`);
    }
  }

  const roomsWhere = (test: (item: (typeof info)[number]) => boolean): number[] => rooms.filter((room) => test(info[room.id - 1])).map((room) => room.id);
  return {
    units,
    links,
    metersRooms: roomsWhere((item) => item.meters),
    telecomRooms: rooms.filter((room) => info[room.id - 1].telecom !== null).map((room) => ({ room: room.id, kind: info[room.id - 1].telecom! })),
    shaftRooms: roomsWhere((item) => item.shaft),
    strongCommonRooms: roomsWhere((item) => item.common === "strong"),
    buildingCommonRooms: roomsWhere((item) => item.building),
    stairRooms: roomsWhere((item) => item.stair),
    unitLabels: rooms
      .filter((room) => info[room.id - 1].type !== null && info[room.id - 1].type !== "common")
      .map((room) => ({ room: room.id, type: info[room.id - 1].type!, name: info[room.id - 1].name })),
    notes,
  };
}

/** Si una unidad tiene rótulos de varios tipos, el que manda. */
const TYPE_PRIORITY: ReadonlyArray<UnitType> = ["premises", "office", "dwelling", "garage"];

/** Tipo de una unidad que no lo dice en sus rótulos. */
export function guessUnitType(unit: FloorUnitDraft): UnitType {
  if (unit.common) return "common";
  if (unit.labeledType) return unit.labeledType;
  if (unit.kitchen || unit.bedrooms > 0) return "dwelling";
  // Sin cocina ni dormitorios y con puerta a la calle: local comercial.
  if (unit.streetDoor && !unit.commonDoor) return "premises";
  return "dwelling";
}
