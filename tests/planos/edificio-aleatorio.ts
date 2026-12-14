// Edificios al azar (pero repetibles: la misma semilla da siempre el mismo
// edificio) para comprobar la lectura de varias plantas: bloques de pisos con
// locales, garaje y planta tipo, edificios de oficinas y viviendas
// unifamiliares de dos plantas. Cada edificio sale con sus títulos (o sin
// ellos), una colocación de las plantas en el papel, unas costumbres de dibujo
// y unos símbolos de teleco distintos.

import type { RoomType } from "@/lib/planos/clasificar";
import { NAMING_STYLES } from "@/lib/planos/generador";
import {
  generateBuilding,
  SYMBOL_STYLES,
  type BuildingLayout,
  type GeneratedBuilding,
  type LayoutFloor,
  type LayoutPoint,
  type LayoutPointKind,
  type LayoutRoom,
  type LayoutUnit,
} from "@/lib/planos/generador-edificio";
import { floorNameOf } from "@/lib/planos/plantas";
import { cleanUnitName, type UnitType } from "@/lib/planos/unidades";
import { createRandom } from "./aleatorio";

type Random = ReturnType<typeof createRandom>;

export type BuildingKind = "residential" | "offices" | "house";

export interface RandomBuildingOptions {
  kind?: BuildingKind;
  /** Estilo de nombres de capas y bloques (índice en NAMING_STYLES). */
  naming?: number;
  /** Nombres de los símbolos de teleco y de edificio (índice en SYMBOL_STYLES). */
  symbols?: number;
  arrangement?: BuildingLayout["arrangement"];
  /** Con títulos de planta (por defecto, casi siempre). */
  titles?: boolean;
  /**
   * Plantas de pisos encima de la baja, todas dibujadas (sin planta tipo).
   * Por defecto, de 1 a 3. Sirve para probar edificios altos en el navegador.
   */
  upperFloors?: number;
}

const r2 = (value: number): number => Math.round(value * 100) / 100;

/** Lo mínimo de muro compartido para que quepa una puerta de 80 cm con sus jambas. */
const MIN_DOOR_EDGE_M = 1.9;

// ---------------------------------------------------------------------------
// Una planta en construcción
// ---------------------------------------------------------------------------

/**
 * Dos líneas de tabique casi iguales (a menos de esto, pero no iguales) se
 * ponen en la misma: el dibujo de la planta sale de una retícula común y dos
 * líneas a 2 cm darían un muro deforme, que no es lo que se quiere probar.
 */
const SNAP_M = 0.35;

class FloorBuilder {
  readonly rooms: LayoutRoom[] = [];
  readonly doors: LayoutFloor["doors"] = [];
  readonly points: LayoutPoint[] = [];
  readonly unitLabels: LayoutFloor["unitLabels"] = [];
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];

  private snap(lines: number[], value: number): number {
    const rounded = r2(value);
    const near = lines.find((line) => line !== rounded && Math.abs(line - rounded) < SNAP_M);
    if (near !== undefined) return near;
    if (!lines.includes(rounded)) lines.push(rounded);
    return rounded;
  }

  room(label: string, type: RoomType, unit: string | null, x0: number, y0: number, x1: number, y1: number): number {
    this.rooms.push({ label, type, unit, x0: this.snap(this.xs, x0), y0: this.snap(this.ys, y0), x1: this.snap(this.xs, x1), y1: this.snap(this.ys, y1) });
    return this.rooms.length - 1;
  }

  door(a: number, b: number, width = 0.8) {
    this.doors.push({ a, b, width });
  }

  point(kind: LayoutPointKind, room: number, extra: Partial<LayoutPoint> = {}) {
    this.points.push({ kind, room, ...extra });
  }

  /** Puntos de luz repartidos en `columns` × `rows` dentro de la estancia. */
  lights(room: number, columns = 1, rows = 1) {
    const item = this.rooms[room];
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        const x = item.x0 + ((column + 0.5) * (item.x1 - item.x0)) / columns;
        const y = item.y0 + ((row + 0.5) * (item.y1 - item.y0)) / rows;
        // Un poco apartado del centro para no caer encima de los rótulos.
        this.point("light", room, { at: { x: r2(x + 0.35), y: r2(y + 0.3) } });
      }
    }
  }

  area(room: number): number {
    const item = this.rooms[room];
    return (item.x1 - item.x0) * (item.y1 - item.y0);
  }

  finish(title: string | null, expected: LayoutFloor["expected"]): LayoutFloor {
    return { title, rooms: this.rooms, doors: this.doors, points: this.points, unitLabels: this.unitLabels, expected };
  }
}

/** Muro que comparten dos estancias rectangulares, en metros (0 si no se tocan). */
function sharedEdge(a: LayoutRoom, b: LayoutRoom): number {
  const near = (u: number, v: number) => Math.abs(u - v) < 1e-6;
  if (near(a.x1, b.x0) || near(b.x1, a.x0)) return Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  if (near(a.y1, b.y0) || near(b.y1, a.y0)) return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  return 0;
}

/** Puertas en árbol desde `root` por las estancias de `members`. `false` si alguna no se puede alcanzar. */
function treeDoors(random: Random, floor: FloorBuilder, root: number, members: number[], extraChance = 0.2): boolean {
  const reached = new Set([root]);
  const queue = [root];
  while (queue.length > 0) {
    const room = queue.shift()!;
    for (const other of random.shuffle(members)) {
      if (reached.has(other)) continue;
      if (sharedEdge(floor.rooms[room], floor.rooms[other]) < MIN_DOOR_EDGE_M) continue;
      floor.door(room, other);
      reached.add(other);
      queue.push(other);
    }
  }
  if (members.some((room) => !reached.has(room))) return false;
  // Alguna puerta de más (cocina abierta al salón...).
  for (const a of members) {
    for (const b of members) {
      if (a >= b || a === root || b === root) continue;
      if (floor.doors.some((door) => (door.a === a && door.b === b) || (door.a === b && door.b === a))) continue;
      if (sharedEdge(floor.rooms[a], floor.rooms[b]) >= MIN_DOOR_EDGE_M + 1.2 && random.chance(extraChance)) floor.door(a, b);
    }
  }
  return true;
}

/** Parte `total` en `count` trozos de al menos `min` (al azar). */
function splitWidths(random: Random, total: number, count: number, min: number): number[] | null {
  if (count * min > total + 1e-9) return null;
  const spare = total - count * min;
  const weights = Array.from({ length: count }, () => 0.3 + random.next());
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((weight) => r2(min + (spare * weight) / sum));
  widths[count - 1] = r2(total - widths.slice(0, -1).reduce((a, b) => a + b, 0));
  return widths;
}

const pick = <T,>(random: Random, items: readonly T[]): T => random.pick(items);

const HALL_LABELS = ["VESTÍBULO", "RECIBIDOR", "HALL", "ENTRADA", "DISTRIBUIDOR"];
const KITCHEN_LABELS = ["COCINA", "Cocina", "COCINA-OFFICE"];
const BATH_LABELS = ["BAÑO", "BAÑO 1", "ASEO", "Baño"];
const LIVING_LABELS = ["SALÓN", "SALÓN-COMEDOR", "ESTAR-COMEDOR", "SALA DE ESTAR"];
const BEDROOM_LABELS = ["DORMITORIO", "HABITACIÓN", "DORMITORIO"];

// ---------------------------------------------------------------------------
// Unidades
// ---------------------------------------------------------------------------

interface UnitSpec {
  key: string;
  type: UnitType;
  /** Texto con el nombre de la unidad, o `null` para no escribirlo. */
  label: string | null;
}

/**
 * Vivienda en un rectángulo, en dos filas: junto al pasillo (recibidor, cocina
 * y baño) y junto a la fachada (salón y dormitorios). `nearLow` dice si la fila
 * del pasillo es la de abajo. Devuelve `false` si no cabe.
 */
function addDwelling(
  random: Random,
  floor: FloorBuilder,
  unit: UnitSpec,
  box: { x0: number; x1: number; y0: number; y1: number },
  nearLow: boolean,
  corridor: number,
  options: { panel: boolean; telecom: boolean },
): boolean {
  const width = box.x1 - box.x0;
  const depth = box.y1 - box.y0;
  const nearDepth = r2(random.range(2.4, 3.0));
  if (depth - nearDepth < 3.2) return false;
  const nearY = nearLow ? [box.y0, box.y0 + nearDepth] : [box.y1 - nearDepth, box.y1];
  const farY = nearLow ? [box.y0 + nearDepth, box.y1] : [box.y0, box.y1 - nearDepth];
  const kitchenNear = width >= 6.2;
  const nearKinds: RoomType[] = random.shuffle(kitchenNear ? ["hall", "kitchen", "bathroom"] : ["hall", "bathroom"]);
  const nearWidths = splitWidths(random, width, nearKinds.length, kitchenNear ? 1.9 : 2.0);
  const farCount = Math.max(2, Math.min(4, Math.round(width / 3.4))) + (kitchenNear ? 0 : 1);
  const farKinds: RoomType[] = ["living", ...Array.from({ length: farCount - 1 }, (): RoomType => "bedroom")];
  if (!kitchenNear) farKinds.splice(1 + Math.floor(random.next() * (farCount - 1)), 0, "kitchen");
  farKinds.length = Math.min(farKinds.length, farCount);
  if (!kitchenNear && !farKinds.includes("kitchen")) farKinds[farKinds.length - 1] = "kitchen";
  const farWidths = splitWidths(random, width, farKinds.length, 2.4);
  if (!nearWidths || !farWidths) return false;
  const rooms: Array<{ id: number; type: RoomType }> = [];
  let bedroom = 0;
  const labelOf = (type: RoomType): string => {
    switch (type) {
      case "hall":
        return pick(random, HALL_LABELS);
      case "kitchen":
        return pick(random, KITCHEN_LABELS);
      case "bathroom":
        return pick(random, BATH_LABELS);
      case "living":
        return pick(random, LIVING_LABELS);
      case "bedroom":
        bedroom++;
        return `${pick(random, BEDROOM_LABELS)} ${bedroom}`;
      default:
        return "";
    }
  };
  let x = box.x0;
  nearKinds.forEach((type, index) => {
    rooms.push({ id: floor.room(labelOf(type), type, unit.key, x, nearY[0], x + nearWidths[index], nearY[1]), type });
    x = r2(x + nearWidths[index]);
  });
  x = box.x0;
  farKinds.forEach((type, index) => {
    rooms.push({ id: floor.room(labelOf(type), type, unit.key, x, farY[0], x + farWidths[index], farY[1]), type });
    x = r2(x + farWidths[index]);
  });
  const hall = rooms.find((room) => room.type === "hall")!.id;
  if (sharedEdge(floor.rooms[hall], floor.rooms[corridor]) < MIN_DOOR_EDGE_M) return false;
  floor.door(hall, corridor, 0.9);
  if (!treeDoors(random, floor, hall, rooms.map((room) => room.id).filter((id) => id !== hall))) return false;
  if (unit.label) floor.unitLabels.push({ room: rooms.find((room) => room.type === "living")!.id, text: unit.label });

  // ----- Puntos -----
  const fiberRoom = rooms.find((room) => room.type === "living")!.id;
  for (const { id, type } of rooms) {
    const big = floor.area(id) > 16;
    switch (type) {
      case "hall":
        if (options.panel) floor.point("panel", id, { nearDoor: true });
        floor.lights(id);
        floor.point("switch", id, { nearDoor: true });
        floor.point("socket", id);
        if (options.telecom && random.chance(0.85)) floor.point("pau", id, { nearDoor: true });
        if (options.telecom && random.chance(0.3)) floor.point("configurable", id);
        break;
      case "kitchen":
        floor.lights(id);
        floor.point("switch", id, { nearDoor: true });
        floor.point("cooker", id);
        floor.point("washer", id);
        floor.point("socket", id);
        floor.point("socket", id);
        if (random.chance(0.2)) floor.point("dryer", id);
        break;
      case "bathroom":
        floor.lights(id);
        floor.point("switch", id, { nearDoor: true });
        floor.point("socket", id);
        break;
      case "living":
        floor.lights(id, big && random.chance(0.5) ? 2 : 1);
        floor.point("switch", id, { nearDoor: true });
        floor.point("socket", id);
        floor.point("socket", id);
        if (options.telecom) {
          floor.point("rtv", id);
          floor.point("data", id);
          if (random.chance(0.5)) floor.point("tba", id);
          if (id === fiberRoom) floor.point("fiber", id);
        }
        if (random.chance(0.3)) floor.point("airConditioning", id);
        break;
      case "bedroom":
        floor.lights(id);
        floor.point("switch", id, { nearDoor: true });
        floor.point("socket", id);
        floor.point("socket", id);
        if (options.telecom && random.chance(0.8)) floor.point("rtv", id);
        if (options.telecom && random.chance(0.8)) floor.point("data", id);
        if (random.chance(0.2)) floor.point("heating", id);
        break;
      default:
        break;
    }
  }
  return true;
}

/** Oficina en dos filas: recibidor, aseo y archivo junto al pasillo; despachos y sala junto a la fachada. */
function addOffice(
  random: Random,
  floor: FloorBuilder,
  unit: UnitSpec,
  box: { x0: number; x1: number; y0: number; y1: number },
  nearLow: boolean,
  corridor: number,
): boolean {
  const width = box.x1 - box.x0;
  const depth = box.y1 - box.y0;
  const nearDepth = r2(random.range(2.4, 3.0));
  if (depth - nearDepth < 3.2) return false;
  const nearY = nearLow ? [box.y0, box.y0 + nearDepth] : [box.y1 - nearDepth, box.y1];
  const farY = nearLow ? [box.y0 + nearDepth, box.y1] : [box.y0, box.y1 - nearDepth];
  const nearRooms: Array<{ label: string; type: RoomType }> = random.shuffle([
    { label: pick(random, ["VESTÍBULO", "RECIBIDOR", "HALL"]), type: "hall" as RoomType },
    { label: "ASEO", type: "bathroom" as RoomType },
    ...(width >= 6.2 ? [{ label: pick(random, ["ARCHIVO", "ALMACÉN"]), type: "other" as RoomType }] : []),
  ]);
  const farCount = Math.max(2, Math.min(4, Math.round(width / 3.4)));
  const meeting = pick(random, ["SALA DE REUNIONES", "ZONA DE TRABAJO"]);
  const farRooms: Array<{ label: string; type: RoomType }> = Array.from({ length: farCount }, (_, index) =>
    index === 0 ? { label: meeting, type: (meeting.startsWith("SALA") ? "living" : "other") as RoomType } : { label: `DESPACHO ${index}`, type: "other" as RoomType },
  );
  const nearWidths = splitWidths(random, width, nearRooms.length, 1.9);
  const farWidths = splitWidths(random, width, farRooms.length, 2.4);
  if (!nearWidths || !farWidths) return false;
  const ids: number[] = [];
  let hall = -1;
  let x = box.x0;
  nearRooms.forEach((room, index) => {
    const id = floor.room(room.label, room.type, unit.key, x, nearY[0], x + nearWidths[index], nearY[1]);
    if (room.type === "hall") hall = id;
    ids.push(id);
    x = r2(x + nearWidths[index]);
  });
  x = box.x0;
  const far: number[] = [];
  farRooms.forEach((room, index) => {
    const id = floor.room(room.label, room.type, unit.key, x, farY[0], x + farWidths[index], farY[1]);
    ids.push(id);
    far.push(id);
    x = r2(x + farWidths[index]);
  });
  if (sharedEdge(floor.rooms[hall], floor.rooms[corridor]) < MIN_DOOR_EDGE_M) return false;
  floor.door(hall, corridor, 0.9);
  if (!treeDoors(random, floor, hall, ids.filter((id) => id !== hall))) return false;
  if (unit.label) floor.unitLabels.push({ room: far[0], text: unit.label });

  for (const id of ids) {
    const type = floor.rooms[id].type;
    if (id === hall) {
      floor.point("panel", id, { nearDoor: true });
      floor.lights(id);
      floor.point("switch", id, { nearDoor: true });
      floor.point("socket", id);
      floor.point("emergency", id, { nearDoor: true });
      if (random.chance(0.8)) floor.point("pau", id, { nearDoor: true });
      if (random.chance(0.3)) floor.point("configurable", id);
    } else if (type === "bathroom" || (type === "other" && floor.area(id) < 8)) {
      floor.lights(id);
      floor.point("switch", id, { nearDoor: true });
      floor.point("socket", id);
    } else {
      floor.lights(id, floor.area(id) > 14 ? 2 : 1);
      floor.point("switch", id, { nearDoor: true });
      floor.point("socket", id);
      floor.point("socket", id);
      floor.point("data", id);
      if (random.chance(0.5)) floor.point("data", id);
      if (random.chance(0.3)) floor.point("emergency", id);
      if (random.chance(0.3)) floor.point("airConditioning", id);
    }
  }
  return true;
}

/** Local comercial a la calle: zona de venta y, a veces, almacén y aseo al fondo. */
function addPremises(random: Random, floor: FloorBuilder, unit: UnitSpec, box: { x0: number; x1: number; y0: number; y1: number }, mainLabel: string): boolean {
  const width = box.x1 - box.x0;
  const depth = box.y1 - box.y0;
  const back = width >= 4.4 && random.chance(0.6);
  const backDepth = back ? r2(random.range(2.2, 2.8)) : 0;
  const main = floor.room(mainLabel, "other", unit.key, box.x0, box.y0, box.x1, box.y1 - backDepth);
  const ids = [main];
  if (back) {
    const split = r2(box.x0 + random.range(2.2, width - 2.2));
    const store = floor.room(pick(random, ["ALMACÉN", "TRASTERO"]), "other", unit.key, box.x0, box.y1 - backDepth, split, box.y1);
    const toilet = floor.room("ASEO", "bathroom", unit.key, split, box.y1 - backDepth, box.x1, box.y1);
    ids.push(store, toilet);
    if (!treeDoors(random, floor, main, [store, toilet], 0)) return false;
  }
  floor.door(main, -1, r2(random.range(1.2, Math.min(2.4, width - 1.6))));
  if (unit.label) floor.unitLabels.push({ room: main, text: unit.label });

  const area = (box.x1 - box.x0) * (depth - backDepth);
  floor.point("panel", main, { nearDoor: true });
  floor.lights(main, area > 30 ? 3 : 2, area > 45 ? 3 : 2);
  floor.point("switch", main, { nearDoor: true });
  floor.point("emergency", main, { nearDoor: true });
  floor.point("emergency", main);
  for (let index = 0; index < 3; index++) floor.point("socket", main);
  if (random.chance(0.8)) floor.point("pau", main, { nearDoor: true });
  floor.point("data", main);
  if (random.chance(0.5)) floor.point("data", main);
  if (random.chance(0.4)) floor.point("rtv", main);
  for (const id of ids.slice(1)) {
    floor.lights(id);
    floor.point("switch", id, { nearDoor: true });
    floor.point("socket", id);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Edificios
// ---------------------------------------------------------------------------

interface Plan {
  floors: LayoutFloor[];
  units: LayoutUnit[];
}

const GROUND_CORRIDOR = ["VESTÍBULO", "ZAGUÁN", "HALL", "VESTÍBULO GENERAL", "PASILLO", "DISTRIBUIDOR", "PORTAL"];
const UPPER_CORRIDOR = ["RELLANO", "DISTRIBUIDOR", "PASILLO", "ZONA COMÚN", "RELLANO DE ESCALERA", "PASILLO COMÚN"];
const STAIR_LABELS = ["ESCALERA", "ESCALERAS", "CAJA DE ESCALERA", "ESCALERA COMÚN"];

const ORDINALS = ["", "PRIMERA", "SEGUNDA", "TERCERA", "CUARTA", "QUINTA", "SEXTA", "SÉPTIMA", "OCTAVA", "NOVENA"];

/** Título de la planta `rank` (1, 2, 3...) con una de varias formas de escribirlo. */
function upperTitle(random: Random, rank: number): string {
  return pick(random, [`PLANTA ${rank}ª`, `PLANTA ${ORDINALS[rank]}`, `${ORDINALS[rank]} PLANTA`, `PLANTA ${rank}`, `P. ${rank}ª`]);
}

/** Bloque de pisos (o de oficinas) con portal, locales en la baja y, a veces, garaje en el sótano y ático. */
function residentialPlan(random: Random, offices: boolean, titles: boolean, upperFloors?: number): Plan | null {
  const width = r2(random.range(13, 20));
  const front = r2(random.range(7.6, 9.4));
  const corridorWidth = r2(random.range(1.5, 2.0));
  const back = r2(random.range(6.6, 8.4));
  const stairWidth = r2(random.range(2.5, 3.1));
  const c0 = front;
  const c1 = r2(front + corridorWidth);
  const depth = r2(c1 + back);
  const units: LayoutUnit[] = [];
  const unitSpec = (key: string, type: UnitType, label: string | null): UnitSpec => {
    units.push({ key, type, name: label ? cleanUnitName(label) : null });
    return { key, type, label };
  };
  const floors: LayoutFloor[] = [];
  const withBasement = random.chance(0.35);
  const drawnUpper = random.int(1, 3);
  const upperCount = upperFloors ?? drawnUpper;
  const typical = titles && upperCount >= 2 && random.chance(0.4) && upperFloors === undefined;
  const attic = random.chance(0.35);
  const labelUnits = random.chance(0.7);
  const stairLabel = pick(random, STAIR_LABELS);
  const telecom = true;
  let rankIndex = 0;
  const expectedOf = (title: string | null, name: string, rank: number, repeat = 1) => {
    const result = titles ? { name, rank, repeat } : { name: floorNameOf(rankIndex), rank: rankIndex, repeat: 1 };
    rankIndex++;
    return { title: titles ? title : null, expected: result };
  };

  // ----- Sótano: garaje -----
  if (withBasement) {
    const floor = new FloorBuilder();
    const lobbyDepth = r2(random.range(1.8, 2.4));
    const plant = floor.room(pick(random, ["CUARTO DE INSTALACIONES", "GRUPO DE PRESIÓN", "CUARTO DE MÁQUINAS"]), "other", null, 0, 0, stairWidth, c1 - lobbyDepth);
    const lobby = floor.room("VESTÍBULO DE INDEPENDENCIA", "hall", null, 0, c1 - lobbyDepth, stairWidth, c1);
    const stair = floor.room(stairLabel, "other", null, 0, c1, stairWidth, depth);
    const garage = floor.room(pick(random, ["GARAJE", "APARCAMIENTO", "GARAJE COMUNITARIO"]), "other", null, stairWidth, 0, width, depth);
    floor.door(lobby, stair);
    floor.door(lobby, garage);
    floor.door(lobby, plant);
    floor.door(garage, -1, 3);
    floor.lights(garage, 3, random.int(2, 3));
    floor.point("emergency", garage, { nearDoor: true });
    floor.point("emergency", garage);
    floor.point("socket", garage);
    floor.point("switch", garage, { nearDoor: true });
    floor.lights(lobby);
    floor.point("emergency", lobby);
    floor.lights(stair);
    floor.lights(plant);
    floor.point("socket", plant);
    const title = pick(random, ["PLANTA SÓTANO", "SÓTANO", "PLANTA -1", "SÓTANO 1"]);
    const { title: shown, expected } = expectedOf(title, floorNameOf(-1), -1);
    floors.push(floor.finish(shown, expected));
  }

  // ----- Planta baja: portal, locales, contadores y una vivienda al fondo -----
  {
    const floor = new FloorBuilder();
    const portalWidth = r2(random.range(2.6, 3.4));
    const portalLeft = random.chance(0.5);
    const portal = floor.room("PORTAL", "other", null, portalLeft ? 0 : width - portalWidth, 0, portalLeft ? portalWidth : width, c0);
    const corridor = floor.room(pick(random, GROUND_CORRIDOR), "hall", null, 0, c0, width, c1);
    floor.door(portal, -1, 1.2);
    floor.door(portal, corridor, 1.0);
    const stair = floor.room(stairLabel, "other", null, 0, c1, stairWidth, depth);
    floor.door(stair, corridor);
    const metersWidth = r2(random.range(1.8, 2.4));
    const meters = floor.room(pick(random, ["CUARTO DE CONTADORES", "CENTRALIZACIÓN DE CONTADORES", "CONTADORES"]), "other", null, stairWidth, c1, stairWidth + metersWidth, depth);
    floor.door(meters, corridor);
    let x = r2(stairWidth + metersWidth);
    const withRiti = random.chance(0.6);
    if (withRiti) {
      const ritiWidth = r2(random.range(1.6, 2.0));
      const riti = floor.room(pick(random, ["RITI", "RECINTO RITI"]), "other", null, x, c1, x + ritiWidth, depth);
      floor.door(riti, corridor);
      floor.point("riti", riti);
      floor.lights(riti);
      floor.point("socket", riti);
      x = r2(x + ritiWidth);
    }
    // Al fondo: una vivienda (o una oficina) si cabe; si no, trasteros.
    if (width - x >= 6) {
      const key = "bajo-fondo";
      const label = labelUnits ? (offices ? "OFICINA BAJO" : pick(random, ["VIVIENDA BAJO", "BAJO A", "BAJO B"])) : null;
      const unit = unitSpec(key, offices ? "office" : "dwelling", offices ? (label ?? "OFICINA BAJO") : label);
      const ok = offices ? addOffice(random, floor, unit, { x0: x, x1: width, y0: c1, y1: depth }, true, corridor) : addDwelling(random, floor, unit, { x0: x, x1: width, y0: c1, y1: depth }, true, corridor, { panel: true, telecom });
      if (!ok) return null;
    } else {
      const store = floor.room("TRASTEROS", "other", null, x, c1, width, depth);
      floor.door(store, corridor);
      floor.lights(store);
    }
    // Delante: uno o dos locales.
    const shopsX0 = portalLeft ? portalWidth : 0;
    const shopsX1 = portalLeft ? width : width - portalWidth;
    const shopCount = shopsX1 - shopsX0 >= 11 && random.chance(0.6) ? 2 : 1;
    const shopWidths = splitWidths(random, r2(shopsX1 - shopsX0), shopCount, 4.6);
    if (!shopWidths) return null;
    let shopX = shopsX0;
    shopWidths.forEach((shopWidth, index) => {
      const named = random.chance(0.75);
      const mainLabel = named ? pick(random, ["ZONA DE VENTA", "EXPOSICIÓN", ""]) : pick(random, ["LOCAL COMERCIAL", "TIENDA"]);
      const label = named ? pick(random, [`LOCAL ${index + 1}`, `LOCAL COMERCIAL ${index + 1}`, `LOCAL ${"AB"[index]}`]) : null;
      const unit = unitSpec(`local-${index + 1}`, "premises", label);
      if (!named) units[units.length - 1].name = cleanUnitName(mainLabel);
      if (!addPremises(random, floor, unit, { x0: shopX, x1: shopX + shopWidth, y0: 0, y1: c0 }, mainLabel)) throw new Error("local");
      shopX = r2(shopX + shopWidth);
    });
    // Zonas comunes: alumbrado, emergencia, CGP, contadores y cuadro de servicios generales.
    floor.lights(portal);
    floor.point("switch", portal, { nearDoor: true });
    floor.point("emergency", portal, { nearDoor: true });
    floor.point("cgp", portal, { nearDoor: true });
    floor.lights(corridor, Math.max(2, Math.round(width / 6)));
    floor.point("emergency", corridor);
    floor.lights(stair);
    floor.point("emergency", stair);
    floor.point("meters", meters);
    floor.point("panel", meters);
    floor.lights(meters);
    floor.point("switch", meters, { nearDoor: true });
    floor.point("socket", meters);
    const title = pick(random, ["PLANTA BAJA", "P. BAJA", "PB", "PLANTA BAJA COMERCIAL"]);
    const { title: shown, expected } = expectedOf(title, floorNameOf(0), 0);
    floors.push(floor.finish(shown, expected));
  }

  // ----- Plantas de pisos (u oficinas) -----
  const upperFloor = (prefix: string, unitName: (letter: string) => string | null, top: boolean): LayoutFloor | null => {
    const floor = new FloorBuilder();
    const corridor = floor.room(pick(random, UPPER_CORRIDOR), "hall", null, 0, c0, width, c1);
    const stair = floor.room(stairLabel, "other", null, 0, c1, stairWidth, depth);
    floor.door(stair, corridor);
    const frontCount = Math.max(1, Math.min(3, Math.floor(width / 6.2), random.int(1, 3)));
    const backCount = width - stairWidth >= 12.4 && random.chance(0.5) ? 2 : 1;
    const frontWidths = splitWidths(random, width, frontCount, 6.0);
    const backWidths = splitWidths(random, r2(width - stairWidth), backCount, 6.0);
    if (!frontWidths || !backWidths) return null;
    let letter = 0;
    const add = (box: { x0: number; x1: number; y0: number; y1: number }, nearLow: boolean): boolean => {
      const code = "ABCDEFGH"[letter++];
      const key = `${prefix}${code}`;
      const label = labelUnits ? unitName(code) : null;
      const unit = unitSpec(key, offices ? "office" : "dwelling", offices ? (label ?? `OFICINA ${code}`) : label);
      return offices ? addOffice(random, floor, unit, box, nearLow, corridor) : addDwelling(random, floor, unit, box, nearLow, corridor, { panel: true, telecom });
    };
    let x = 0;
    for (const frontWidth of frontWidths) {
      if (!add({ x0: x, x1: x + frontWidth, y0: 0, y1: c0 }, false)) return null;
      x = r2(x + frontWidth);
    }
    x = stairWidth;
    for (const backWidth of backWidths) {
      if (!add({ x0: x, x1: x + backWidth, y0: c1, y1: depth }, true)) return null;
      x = r2(x + backWidth);
    }
    floor.lights(corridor, Math.max(2, Math.round(width / 6)));
    floor.point("emergency", corridor);
    floor.point("switch", corridor, { nearDoor: true });
    floor.lights(stair);
    floor.point("emergency", stair);
    if (top && random.chance(0.6)) floor.point("rits", corridor);
    return floor.finish(null, { name: "", rank: 0, repeat: 1 });
  };

  const lastUpper = attic ? -1 : upperCount;
  if (typical) {
    const titleText = pick(random, [`PLANTA TIPO (1ª A ${upperCount}ª)`, `PLANTAS 1ª A ${upperCount}ª`, `PLANTA TIPO 1ª-${upperCount}ª`]);
    const floor = upperFloor("tipo-", (code) => (offices ? `OFICINA ${code}` : pick(random, [`VIVIENDA ${code}`, `VIVIENDA TIPO ${code}`])), lastUpper === upperCount);
    if (!floor) return null;
    const { title, expected } = expectedOf(titleText, "Planta tipo", 1, upperCount);
    floors.push({ ...floor, title, expected });
  } else {
    for (let rank = 1; rank <= upperCount; rank++) {
      const floor = upperFloor(`p${rank}-`, (code) => (offices ? `OFICINA ${rank}º${code}` : pick(random, [`${rank}º${code}`, `VIVIENDA ${rank}º${code}`, `PISO ${rank}${code}`])), lastUpper === rank);
      if (!floor) return null;
      const { title, expected } = expectedOf(upperTitle(random, rank), floorNameOf(rank), rank);
      floors.push({ ...floor, title, expected });
    }
  }

  // ----- Ático: una vivienda retranqueada de la fachada -----
  if (attic) {
    const floor = new FloorBuilder();
    const setback = r2(random.range(1.2, 1.8));
    const corridor = floor.room(pick(random, ["RELLANO", "RELLANO DE ESCALERA", "ZONA COMÚN"]), "hall", null, 0, c0, width, c1);
    const stair = floor.room(stairLabel, "other", null, 0, c1, stairWidth, depth);
    floor.door(stair, corridor);
    const label = labelUnits ? (offices ? "OFICINA ÁTICO" : pick(random, ["ÁTICO A", "ÁTICO", "VIVIENDA ÁTICO"])) : null;
    const unit = unitSpec("atico", offices ? "office" : "dwelling", offices ? (label ?? "OFICINA ÁTICO") : label);
    const ok = offices
      ? addOffice(random, floor, unit, { x0: 0, x1: width, y0: setback, y1: c0 }, false, corridor)
      : addDwelling(random, floor, unit, { x0: 0, x1: width, y0: setback, y1: c0 }, false, corridor, { panel: true, telecom });
    if (!ok) return null;
    const store = floor.room(pick(random, ["TRASTERO", "CUARTO DE INSTALACIONES"]), "other", null, stairWidth, c1, width, depth);
    floor.door(store, corridor);
    floor.lights(store);
    floor.lights(corridor, 2);
    floor.point("emergency", corridor);
    floor.lights(stair);
    if (random.chance(0.6)) floor.point("rits", store);
    const { title, expected } = expectedOf(pick(random, ["PLANTA ÁTICO", "ÁTICO", "PLANTA ATICO"]), floorNameOf(1000), 1000);
    floors.push(floor.finish(title, expected));
  }
  return { floors, units };
}

/** Vivienda unifamiliar de dos plantas, con escalera interior y, a veces, garaje. */
function housePlan(random: Random, titles: boolean): Plan | null {
  const width = r2(random.range(8.5, 11.5));
  const depth = r2(random.range(8.4, 10.6));
  const front = r2(random.range(4.2, depth - 3.6));
  const stairWidth = r2(random.range(2.2, 2.8));
  const units: LayoutUnit[] = [];
  const label = random.chance(0.4) ? pick(random, ["VIVIENDA UNIFAMILIAR", "VIVIENDA", "CHALET"]) : null;
  units.push({ key: "casa", type: "dwelling", name: label ? cleanUnitName(label) : null });
  const floors: LayoutFloor[] = [];
  const titleAt = (index: number, options: string[], name: string, rank: number) =>
    titles ? { title: pick(random, options), expected: { name, rank, repeat: 1 } } : { title: null, expected: { name: floorNameOf(index), rank: index, repeat: 1 } };

  // ----- Planta baja -----
  {
    const floor = new FloorBuilder();
    // El tabique del recibidor, en línea con el de la escalera o bien apartado de él.
    const hallWidth = random.chance(0.5) || width - 5 < stairWidth + 0.4 ? stairWidth : r2(random.range(stairWidth + 0.4, Math.min(stairWidth + 1.2, width - 5)));
    const hall = floor.room(pick(random, HALL_LABELS), "hall", "casa", 0, 0, hallWidth, front);
    const living = floor.room(pick(random, LIVING_LABELS), "living", "casa", hallWidth, 0, width, front);
    const stair = floor.room(pick(random, ["ESCALERA", "ESCALERAS"]), "other", "casa", 0, front, stairWidth, depth);
    const kitchenWidth = r2(random.range(2.8, width - stairWidth - 1.9));
    const kitchen = floor.room(pick(random, KITCHEN_LABELS), "kitchen", "casa", stairWidth, front, stairWidth + kitchenWidth, depth);
    const toilet = floor.room("ASEO", "bathroom", "casa", stairWidth + kitchenWidth, front, width, depth);
    floor.door(hall, -1, 0.9);
    floor.door(hall, living);
    floor.door(hall, stair);
    const rest = [kitchen, toilet];
    if (!treeDoors(random, floor, living, rest, 0.3)) {
      // Cocina y aseo desde el recibidor si no dan al salón.
      return null;
    }
    const garage = random.chance(0.4);
    if (garage) {
      const garageWidth = r2(random.range(3.2, 3.8));
      const room = floor.room(pick(random, ["GARAJE", "COCHERA"]), "other", "casa", width, 0, width + garageWidth, depth);
      floor.door(room, -1, 2.6);
      if (sharedEdge(floor.rooms[room], floor.rooms[living]) >= MIN_DOOR_EDGE_M) floor.door(room, living);
      else floor.door(room, toilet);
      floor.lights(room, 1, 2);
      floor.point("switch", room, { nearDoor: true });
      floor.point("socket", room);
    }
    if (label) floor.unitLabels.push({ room: living, text: label });
    floor.point("panel", hall, { nearDoor: true });
    floor.point("cgp", hall, { nearDoor: true });
    floor.lights(hall);
    floor.point("switch", hall, { nearDoor: true });
    floor.point("socket", hall);
    if (random.chance(0.8)) floor.point("pau", hall, { nearDoor: true });
    floor.lights(living, 2);
    floor.point("switch", living, { nearDoor: true });
    floor.point("socket", living);
    floor.point("socket", living);
    floor.point("rtv", living);
    floor.point("data", living);
    floor.point("fiber", living);
    floor.lights(stair);
    floor.point("switch", stair);
    floor.lights(kitchen);
    floor.point("switch", kitchen, { nearDoor: true });
    floor.point("cooker", kitchen);
    floor.point("washer", kitchen);
    floor.point("socket", kitchen);
    floor.lights(toilet);
    floor.point("socket", toilet);
    const { title, expected } = titleAt(0, ["PLANTA BAJA", "P. BAJA", "PB"], floorNameOf(0), 0);
    floors.push(floor.finish(title, expected));
  }

  // ----- Planta alta -----
  {
    const floor = new FloorBuilder();
    const stair = floor.room(pick(random, ["ESCALERA", "ESCALERAS"]), "other", "casa", 0, front, stairWidth, depth);
    // El distribuidor, entre la escalera y el baño, da a los dos dormitorios.
    const landingMax = Math.min(4.6, width - stairWidth - 1.9);
    if (landingMax < 3.9) return null;
    const landingWidth = r2(random.range(3.9, landingMax));
    const landing = floor.room(pick(random, ["DISTRIBUIDOR", "PASILLO"]), "hall", "casa", stairWidth, front, stairWidth + landingWidth, depth);
    const bath = floor.room(pick(random, BATH_LABELS), "bathroom", "casa", stairWidth + landingWidth, front, width, depth);
    const split = r2(random.range(stairWidth + 1.95, stairWidth + landingWidth - 1.95));
    const bed1 = floor.room("DORMITORIO 1", "bedroom", "casa", 0, 0, split, front);
    const bed2 = floor.room("DORMITORIO 2", "bedroom", "casa", split, 0, width, front);
    floor.door(stair, landing);
    if (sharedEdge(floor.rooms[landing], floor.rooms[bath]) < MIN_DOOR_EDGE_M) return null;
    floor.door(landing, bath);
    for (const bed of [bed1, bed2]) {
      if (sharedEdge(floor.rooms[landing], floor.rooms[bed]) < MIN_DOOR_EDGE_M) return null;
      floor.door(landing, bed);
    }
    floor.lights(stair);
    floor.point("switch", stair);
    floor.lights(landing);
    floor.point("switch", landing, { nearDoor: true });
    floor.lights(bath);
    floor.point("switch", bath, { nearDoor: true });
    floor.point("socket", bath);
    for (const bed of [bed1, bed2]) {
      floor.lights(bed);
      floor.point("switch", bed, { nearDoor: true });
      floor.point("socket", bed);
      floor.point("socket", bed);
      floor.point("rtv", bed);
      if (random.chance(0.7)) floor.point("data", bed);
    }
    const { title, expected } = titleAt(1, ["PLANTA ALTA", "PLANTA PRIMERA", "PLANTA 1ª"], floorNameOf(1), 1);
    floors.push(floor.finish(title, expected));
  }
  return { floors, units };
}

// ---------------------------------------------------------------------------
// Edificio completo
// ---------------------------------------------------------------------------

export interface RandomBuilding {
  layout: BuildingLayout;
  kind: BuildingKind;
  generated: GeneratedBuilding;
}

/** Devuelve un edificio al azar ya dibujado (lo reintenta si algo no cabe). */
export function randomBuilding(seed: number, forced: RandomBuildingOptions = {}): RandomBuilding {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const random = createRandom(seed * 7919 + attempt * 104_729 + 17);
    const kind: BuildingKind = forced.kind ?? pick(random, ["residential", "residential", "residential", "offices", "house"] as const);
    const titles = forced.titles ?? random.chance(0.85);
    const plan = kind === "house" ? housePlan(random, titles) : residentialPlan(random, kind === "offices", titles, forced.upperFloors);
    if (!plan) continue;
    const naming = NAMING_STYLES[forced.naming ?? random.int(0, NAMING_STYLES.length - 1)];
    const symbols = SYMBOL_STYLES[forced.symbols ?? random.int(0, SYMBOL_STYLES.length - 1)];
    const unit = pick(random, ["mm", "cm", "m"] as const);
    let declareUnit = random.chance(0.7);
    let arrangement = forced.arrangement ?? pick(random, ["row", "row", "column", "grid", "files"] as const);
    // Sin títulos, cada planta en su archivo necesita un orden que se pueda leer: el de los archivos.
    const gapM = r2(random.range(4, 9));
    const extent = plan.floors.length * (22 + gapM);
    if (!declareUnit && extent > 120 && arrangement !== "files") {
      if (forced.arrangement) declareUnit = true;
      else arrangement = "grid";
    }
    // Plantas algo descolocadas en el papel (sin llegar a tocarse): la superposición sale de los muros.
    const along = Math.max(0, (gapM - 2.6) / 2);
    const shifts = plan.floors.map(() => {
      if (!random.chance(0.4)) return { x: 0, y: 0 };
      const free = arrangement === "files" ? 3 : 2.5;
      const x = arrangement === "row" || arrangement === "grid" ? random.range(-along, along) : random.range(-free, free);
      const y = arrangement === "column" || arrangement === "grid" ? random.range(-along, along) : random.range(-free, free);
      return { x: r2(x), y: r2(y) };
    });
    const layout: BuildingLayout = {
      floors: plan.floors,
      units: plan.units,
      naming,
      symbols,
      unit,
      declareUnit,
      wallM: pick(random, [0.12, 0.15, 0.2, 0.25]),
      wallStyle: pick(random, ["lines", "polylines"] as const),
      arrangement,
      gapM,
      shifts,
      seed,
    };
    try {
      return { layout, kind, generated: generateBuilding(layout) };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`No se ha podido dibujar el edificio ${seed}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}
