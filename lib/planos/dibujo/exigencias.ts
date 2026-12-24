// Lo que pide la tabla 2 de la ITC-BT-25 en cada estancia dibujada y lo que hay
// puesto. Aquí solo se cuenta: quien coloca lo que falta es `colocar.ts`.

import {
  ENTRANCE_BELLS,
  KITCHEN_COOKER_SOCKETS,
  KITCHEN_WASHER_SOCKETS,
  PANEL_FORBIDDEN_ROOMS,
  roomMeasuresLength,
  roomMinimum,
  switchMinimum,
} from "@/lib/normativa/itc-bt-25";
import { distance, inscribedSquare, nearestOn, type Span, type Vec } from "./geometria";
import { isOpenAir, openingsOn, type PlacedOpening } from "./huecos";
import { OPENING_KINDS, ROOM_KINDS, type DrawnOpening, type DrawnPoint, type DrawnRoom, type PlanDrawing } from "./modelo";
import { edgesOf, onEdge, type Edge } from "./paredes";
import { circuitOf, isBell, pointKindOf, spotOf } from "./puntos";
import { isRectangle, roomArea, roomSize } from "./estancias";

/** Un interruptor a menos de esto de un paso es el de ese paso: en un pasillo estrecho, el de la pared de enfrente vale (criterio de la herramienta). */
export const ACCESS_REACH_M = 1.25;

// ---------------------------------------------------------------------------
// Medidas y accesos
// ---------------------------------------------------------------------------

/** Largo de un pasillo: el lado mayor o, si va en L o en T, lo que mide recorrido (superficie entre anchura). */
export function corridorLength(room: DrawnRoom): number {
  const { width, height } = roomSize(room);
  const longest = Math.max(width, height);
  if (isRectangle(room)) return longest;
  const across = inscribedSquare(room.vertices);
  return across > 0.3 ? Math.max(longest, roomArea(room) / across) : longest;
}

/** Lo que mide la tabla en esa estancia: metros de largo en los pasillos y metros cuadrados en las demás. */
export const tableSize = (room: DrawnRoom): number => {
  const size = roomMeasuresLength(ROOM_KINDS[room.kind].table) ? corridorLength(room) : roomArea(room);
  // Al centímetro: diez metros justos no son más de diez por un error de cálculo.
  return Math.round(size * 1000) / 1000;
};

/** Un paso a pie visto desde una estancia. */
export interface Access {
  opening: DrawnOpening;
  placed: PlacedOpening;
  /** Pared de esta estancia y trozo que ocupa en ella. */
  edge: Edge;
  span: Span;
  /** Estancia a la que lleva, o `null` si da a la calle o al rellano. */
  other: DrawnRoom | null;
  /** Jambas del lado de la manilla, en la cara de esta estancia: las dos si no hay una sola hoja. */
  latches: Vec[];
}

/** Los accesos no cambian al poner mecanismos: se guardan mientras no cambien las estancias ni los huecos. */
const accessCache = new WeakMap<PlanDrawing["openings"], { rooms: PlanDrawing["rooms"]; walls: PlanDrawing["walls"]; byRoom: Map<string, Access[]> }>();

export function accessesOf(drawing: PlanDrawing, room: DrawnRoom): Access[] {
  let known = accessCache.get(drawing.openings);
  if (!known || known.rooms !== drawing.rooms || known.walls !== drawing.walls) {
    known = { rooms: drawing.rooms, walls: drawing.walls, byRoom: new Map() };
    accessCache.set(drawing.openings, known);
  }
  let accesses = known.byRoom.get(room.id);
  if (!accesses) known.byRoom.set(room.id, (accesses = findAccesses(drawing, room)));
  return accesses;
}

function findAccesses(drawing: PlanDrawing, room: DrawnRoom): Access[] {
  return edgesOf(room).flatMap((edge) =>
    openingsOn(drawing, edge).flatMap(({ opening, span, placed, other }): Access[] => {
      if (!placed || !OPENING_KINDS[opening.kind].passable) return [];
      const jambs = [onEdge(edge, span.from), onEdge(edge, span.to)];
      let latches = jambs;
      if (OPENING_KINDS[opening.kind].leaf === 1) {
        const latch = onEdge(placed.edge, opening.hinge === "end" ? placed.span.from : placed.span.to);
        latches = [distance(latch, jambs[0]) < distance(latch, jambs[1]) ? jambs[0] : jambs[1]];
      }
      return [{ opening, placed, edge, span, other, latches }];
    }),
  );
}

/** Distancia de un punto del plano al paso (a la línea de su hueco en esta estancia). */
export const accessDistance = (access: Access, p: Vec): number => nearestOn(p, onEdge(access.edge, access.span.from), onEdge(access.edge, access.span.to)).distance;

// ---------------------------------------------------------------------------
// Recuento
// ---------------------------------------------------------------------------

export type NeedId = "light" | "switch" | "general" | "wet" | "cooker" | "washer" | "panel" | "bell";

export interface Need {
  id: NeedId;
  needed: number;
  placed: number;
}

export interface RoomNeeds {
  room: DrawnRoom;
  /** Superficie en m² o, en los pasillos, metros de largo. */
  size: number;
  needs: Need[];
  /** `true` si no falta nada. */
  met: boolean;
}

const isSwitch = (point: DrawnPoint): boolean => pointKindOf(point.block) === "switch" && !isBell(point);
/** Mandos de un interruptor: el doble lleva dos en la misma caja. */
const gangsOf = (point: DrawnPoint): number => (point.block === "IC_ELEC_INTERRUPTOR_DOBLE" ? 2 : 1);

/** Interruptores de una estancia con su sitio en el plano. */
const switchSpots = (drawing: PlanDrawing, room: DrawnRoom): Array<{ point: DrawnPoint; position: Vec }> =>
  drawing.points.flatMap((point) => {
    const spot = point.roomId === room.id && isSwitch(point) ? spotOf(drawing, point) : null;
    return spot ? [{ point, position: spot.position }] : [];
  });

const darkOf = (accesses: ReadonlyArray<Access>, spots: ReadonlyArray<Vec>): Access[] => accesses.filter((access) => spots.every((spot) => accessDistance(access, spot) > ACCESS_REACH_M));

/** Pasos de un pasillo que no tienen un interruptor a mano. */
export const darkAccesses = (drawing: PlanDrawing, room: DrawnRoom): Access[] => darkOf(accessesOf(drawing, room), switchSpots(drawing, room).map(({ position }) => position));

/** Interruptores que pide la tabla en una estancia. */
const switchesNeeded = (drawing: PlanDrawing, room: DrawnRoom): number => switchMinimum(ROOM_KINDS[room.kind].table, tableSize(room), room.kind === "corridor" ? accessesOf(drawing, room).length : 0);

const tallies = new WeakMap<PlanDrawing, ReadonlyMap<string, number>>();

/**
 * Interruptores con los que cuenta cada estancia. Los suyos y, si le faltan,
 * los que le sobren a la de al lado al pie de la puerta: el del baño que se
 * pone en el pasillo o el de la terraza, que va dentro. Cada mando vale para
 * una sola estancia.
 */
function switchTally(drawing: PlanDrawing): ReadonlyMap<string, number> {
  const known = tallies.get(drawing);
  if (known) return known;
  const rooms = new Map(drawing.rooms.map((room) => [room.id, { room, accesses: accessesOf(drawing, room), switches: switchSpots(drawing, room), needed: switchesNeeded(drawing, room) }]));
  const claimed = new Set<string>();
  const lent = new Map<string, number>();
  const gangs = (list: ReadonlyArray<{ point: DrawnPoint }>): number => list.reduce((sum, { point }) => sum + gangsOf(point), 0);
  const placed = new Map([...rooms.values()].map(({ room, switches }) => [room.id, gangs(switches)]));
  // Los que hay al otro lado de cada puerta, del más cercano al más lejano: así cada uno va a la puerta a la que pertenece.
  const offers = [...rooms.values()]
    .filter(({ room, needed }) => room.kind !== "corridor" && placed.get(room.id)! < needed)
    .flatMap(({ room, needed, accesses }) =>
      accesses.flatMap(({ other, placed: opening }) => {
        const next = other && rooms.get(other.id);
        if (!next) return [];
        return next.switches.map(({ point, position }) => ({
          room,
          needed,
          next,
          point,
          far: Math.min(nearestOn(position, opening.inner.a, opening.inner.b).distance, nearestOn(position, opening.outer.a, opening.outer.b).distance),
        }));
      }),
    )
    .filter(({ far }) => far <= ACCESS_REACH_M)
    .sort((a, b) => a.far - b.far);
  for (const { room, needed, next, point } of offers) {
    const lacking = needed - placed.get(room.id)!;
    if (lacking <= 0 || claimed.has(point.id)) continue;
    let taken: number;
    if (next.room.kind === "corridor") {
      // En un pasillo sobra el que se puede quitar sin dejar ningún paso a oscuras.
      const left = (without: string | null): number => darkOf(next.accesses, next.switches.filter((item) => !claimed.has(item.point.id) && item.point.id !== without).map(({ position }) => position)).length;
      if (left(point.id) > left(null)) continue;
      taken = gangsOf(point);
    } else {
      taken = Math.min(gangs(next.switches) - next.needed - (lent.get(next.room.id) ?? 0), gangsOf(point), lacking);
      if (taken <= 0) continue;
      lent.set(next.room.id, (lent.get(next.room.id) ?? 0) + taken);
    }
    claimed.add(point.id);
    placed.set(room.id, placed.get(room.id)! + taken);
  }
  for (const { room, accesses, switches } of rooms.values()) {
    if (room.kind !== "corridor") continue;
    const own = switches.filter(({ point }) => !claimed.has(point.id));
    // Uno en cada acceso: cuentan los accesos que tienen uno a mano.
    placed.set(room.id, accesses.length > 0 ? accesses.length - darkOf(accesses, own.map(({ position }) => position)).length : gangs(own));
  }
  tallies.set(drawing, placed);
  return placed;
}

/** Lo que pide la tabla 2 en una estancia, con lo que ya tiene. */
export function roomNeeds(drawing: PlanDrawing, room: DrawnRoom): RoomNeeds {
  const { table } = ROOM_KINDS[room.kind];
  const size = tableSize(room);
  const minimum = roomMinimum(table, size);
  const points = drawing.points.filter((point) => point.roomId === room.id);
  const kinds = points.map((point) => pointKindOf(point.block));
  const onCircuit = (code: string): number => points.filter((point, index) => (kinds[index] === "socket" || kinds[index] === "wetSocket") && circuitOf(drawing, point) === code).length;
  const needs: Need[] = [{ id: "light", needed: minimum.light, placed: points.filter((point, index) => kinds[index] === "light" && point.block !== "IC_ELEC_EMERGENCIA").length }];

  needs.push({ id: "switch", needed: switchesNeeded(drawing, room), placed: switchTally(drawing).get(room.id) ?? 0 });
  if (minimum.general > 0) needs.push({ id: "general", needed: minimum.general, placed: onCircuit("C2") });
  if (minimum.wet > 0) needs.push({ id: "wet", needed: minimum.wet, placed: onCircuit("C5") });
  if (room.kind === "kitchen") {
    needs.push({ id: "cooker", needed: KITCHEN_COOKER_SOCKETS, placed: kinds.filter((kind) => kind === "cooker").length });
    // La lavadora y el termo pueden ir en otra estancia: cuentan los de toda la vivienda.
    needs.push({ id: "washer", needed: KITCHEN_WASHER_SOCKETS, placed: drawing.points.filter((point) => pointKindOf(point.block) === "washer").length });
  }
  return { room, size, needs, met: needs.every((need) => need.placed >= need.needed) };
}

/** El cuadro y el timbre: uno por vivienda. */
export interface EntranceNeeds {
  panel: Need;
  /** Estancia en la que está el cuadro, si es una de las que no pueden llevarlo. */
  panelForbiddenIn: DrawnRoom | null;
  /** `null` mientras no haya puerta de entrada. */
  bell: Need | null;
}

export function entranceNeeds(drawing: PlanDrawing): EntranceNeeds {
  const panels = drawing.points.filter((point) => pointKindOf(point.block) === "panel");
  const forbidden = panels.map((point) => drawing.rooms.find((room) => room.id === point.roomId)).find((room) => room && PANEL_FORBIDDEN_ROOMS.includes(ROOM_KINDS[room.kind].table));
  return {
    panel: { id: "panel", needed: 1, placed: panels.length },
    panelForbiddenIn: forbidden ?? null,
    bell: entranceOf(drawing) ? { id: "bell", needed: ENTRANCE_BELLS, placed: drawing.points.filter(isBell).length } : null,
  };
}

/** La puerta de entrada: la que se haya puesto como tal o, si no, una puerta que dé a la calle desde el recibidor, el pasillo o el salón. */
export function entranceOf(drawing: PlanDrawing): Access | null {
  const accesses = drawing.rooms.flatMap((room) => accessesOf(drawing, room).filter((access) => access.other === null || isOpenAir(access.other)));
  const own = (access: Access): boolean => !isOpenAir(access.edge.room);
  const marked = accesses.filter((access) => access.opening.kind === "entrance" && own(access));
  if (marked.length > 0) return marked[0];
  const doors = accesses.filter((access) => access.other === null && OPENING_KINDS[access.opening.kind].leaf !== undefined && own(access));
  const order = ["hall", "corridor", "living"];
  return doors.filter((access) => order.includes(access.edge.room.kind)).sort((a, b) => order.indexOf(a.edge.room.kind) - order.indexOf(b.edge.room.kind))[0] ?? null;
}

export const allNeeds = (drawing: PlanDrawing): RoomNeeds[] => drawing.rooms.map((room) => roomNeeds(drawing, room));

/** Lo que falta para llegar a un mínimo. */
export const lackingOf = (need: Need): number => Math.max(0, need.needed - need.placed);

/** Mecanismos que faltan en total para los mínimos, con el cuadro y el timbre. */
export function missingPoints(drawing: PlanDrawing): number {
  const { panel, bell } = entranceNeeds(drawing);
  return [...allNeeds(drawing).flatMap((item) => item.needs), panel, ...(bell ? [bell] : [])].reduce((sum, need) => sum + lackingOf(need), 0);
}
