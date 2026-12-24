// Pone solo los mecanismos que faltan para cumplir la tabla 2 de la ITC-BT-25:
// el interruptor al lado de la manilla, los enchufes repartidos por las paredes
// libres, la cocina con sus aparatos en fila, el cuadro junto a la entrada...
//
// Cuántos hacen falta lo dice la norma (`exigencias.ts`); dónde se ponen es un
// punto de partida de la herramienta, con las costumbres de obra y los planos
// de ejemplo de la GUÍA-BT-25. Lo que ya está puesto no se toca.

import { climateMinimum, PANEL_FORBIDDEN_ROOMS, WORKTOP_SOCKET_CLEARANCE_M } from "@/lib/normativa/itc-bt-25";
import { DWELLING_OUTLET_RULES } from "@/lib/normativa/ict";
import type { DwellingCircuitCode } from "@/lib/normativa/rebt";
import { clamp, crossingOf, distance, dot, edgeDistance, EPS, middle, spanLength, spreadPoints, sub, subtractSpans, toMm, type Span, type Vec } from "./geometria";
import { ACCESS_REACH_M, accessesOf, accessDistance, darkAccesses, entranceNeeds, entranceOf, roomNeeds, tableSize, type Access, type NeedId } from "./exigencias";
import { isOpenAir, leavesOf, openingsOn, placeOf, type Leaf } from "./huecos";
import { ROOM_KINDS, type DrawnPoint, type DrawnRoom, type DrawnRoomKind, type PlanDrawing } from "./modelo";
import { backingsOf, edgesOf, onEdge, type Edge } from "./paredes";
import { addPoint, isBell, mountSpans, pointKindOf, settleOn, spotOf, type PointPlace } from "./puntos";
import { roomArea } from "./estancias";

/** Lo que se puede pedir además de lo que exige la tabla. */
export type Extra = "telecom" | "heating" | "airConditioning" | "dryer";

export interface PlaceOptions {
  extras?: ReadonlySet<Extra>;
  /** Solo en estas estancias. */
  rooms?: ReadonlySet<string>;
}

// ---------------------------------------------------------------------------
// Criterios de colocación (no son valores normativos)
// ---------------------------------------------------------------------------

/** Del marco de la puerta al centro del interruptor. */
const SWITCH_FROM_FRAME_M = 0.15;
/** Lo que se separan dos mecanismos de la misma pared. */
const APART_M = 0.2;
/** Lo que se separan, en un rincón, los de dos paredes distintas. */
const CORNER_APART_M = 0.28;
/** Sitio que pide el cuadro a cada lado de su centro. */
const PANEL_HALF_M = 0.28;
/** Una hoja abierta a menos de esto de una pared la tapa. */
const LEAF_COVERS_M = 0.35;
/** Paso con el que se prueban los sitios de una pared. */
const STEP_M = 0.05;
/** Módulo de cocina, fondo de la encimera y sitio que hace falta delante. */
const MODULE_M = 0.6;
const COUNTER_DEPTH_M = 0.6;
const COUNTER_FRONT_M = 0.65;
/** De la esquina a la que llega una encimera, lo que se deja libre si hay una puerta al lado. */
const DOOR_AISLE_M = 0.9;

const BLOCK = {
  light: "IC_ELEC_PUNTO_LUZ",
  wallLight: "IC_ELEC_APLIQUE",
  switch: "IC_ELEC_INTERRUPTOR",
  doubleSwitch: "IC_ELEC_INTERRUPTOR_DOBLE",
  twoWay: "IC_ELEC_CONMUTADOR",
  crossover: "IC_ELEC_CRUZAMIENTO",
  bell: "IC_ELEC_PULSADOR",
  socket: "IC_ELEC_BASE_16A",
  wetSocket: "IC_ELEC_BASE_16A_BANO_COCINA",
  cooker: "IC_ELEC_TOMA_COCINA_HORNO",
  washer: "IC_ELEC_TOMA_LAVADORA",
  dishwasher: "IC_ELEC_TOMA_LAVAVAJILLAS",
  heater: "IC_ELEC_TOMA_TERMO",
  dryer: "IC_ELEC_TOMA_SECADORA",
  heating: "IC_ELEC_TOMA_CALEFACCION",
  airConditioning: "IC_ELEC_TOMA_AIRE_ACONDICIONADO",
  panel: "IC_ELEC_CUADRO_GENERAL",
  pau: "IC_TEL_PAU",
  rtv: "IC_TEL_TOMA_RTV",
  tba: "IC_TEL_TOMA_TBA",
  data: "IC_TEL_TOMA_RJ45_DOBLE",
  fiber: "IC_TEL_TOMA_FIBRA",
  configurable: "IC_TEL_TOMA_CONFIGURABLE",
} as const;

/** Un sitio de una pared. */
interface Spot {
  edge: Edge;
  at: number;
  p: Vec;
}

interface SearchOptions {
  /** Va por encima de los antepechos: las ventanas le quitan la pared. */
  high: boolean;
  /** Separación al marco de los huecos y a las esquinas. */
  margin?: number;
  /** Pared que tiene que quedar libre a cada lado de su centro. */
  half?: number;
  /** Separación a los demás mecanismos de la pared. */
  apart?: number;
  /** Separación, en un rincón, a los de la pared de al lado. */
  corner?: number;
  /** Solo en estas paredes o en estos trozos. */
  within?: ReadonlyArray<{ edge: Edge; from: number; to: number }>;
}

/** Donde no hay más pared, se aprietan. */
const TIGHT = { margin: 0.05, apart: 0.12, corner: 0.1 } as const;

export function placeMissing(drawing: PlanDrawing, options: PlaceOptions = {}): PlanDrawing {
  const placer = new Placer(drawing, options.extras ?? new Set());
  const rooms = drawing.rooms.filter((room) => !options.rooms || options.rooms.has(room.id));
  placer.run(rooms, !options.rooms);
  return placer.drawing;
}

/** Quita lo que puso la herramienta y nadie ha tocado. */
export const clearAuto = (drawing: PlanDrawing): PlanDrawing => ({ ...drawing, points: drawing.points.filter((point) => !point.auto) });

/** Vuelve a colocar lo automático con las estancias y las puertas de ahora. */
export const replaceAuto = (drawing: PlanDrawing, options?: PlaceOptions): PlanDrawing => placeMissing(clearAuto(drawing), options);

class Placer {
  private readonly leaves: Leaf[];

  constructor(
    public drawing: PlanDrawing,
    private readonly extras: ReadonlySet<Extra>,
  ) {
    this.leaves = drawing.openings.flatMap((opening) => {
      const placed = placeOf(drawing, opening);
      return placed ? leavesOf(placed) : [];
    });
  }

  run(rooms: DrawnRoom[], whole: boolean) {
    for (const room of rooms) this.lights(room);
    // Primero los interruptores y el cuadro: son los que tienen un sitio más claro.
    // Los de las terrazas, al final: van en la estancia de dentro, que antes tiene que tener los suyos.
    for (const room of [...rooms].sort((a, b) => Number(isOpenAir(a)) - Number(isOpenAir(b)))) this.switches(room);
    if (whole) this.entrance();
    for (const room of rooms) this.room(room);
    if (this.extras.has("telecom")) this.telecom(rooms, whole);
    for (const room of rooms) this.climate(room);
  }

  // ----- Buscar sitio -----

  private add(room: DrawnRoom, block: string, place: Omit<PointPlace, "roomId">, circuit?: DwellingCircuitCode) {
    this.drawing = addPoint(this.drawing, block, { roomId: room.id, ...place }, { auto: true, ...(circuit ? { circuit } : {}) }).drawing;
  }

  private put(room: DrawnRoom, block: string, spot: Spot | null, circuit?: DwellingCircuitCode): boolean {
    if (!spot) return false;
    this.add(room, block, { edge: spot.edge.id, at: toMm(spot.at) }, circuit);
    return true;
  }

  private pointsIn(room: DrawnRoom): DrawnPoint[] {
    return this.drawing.points.filter((point) => point.roomId === room.id);
  }

  /** Hojas abiertas de puertas que tapan un sitio de una pared. */
  private behindLeaf(edge: Edge, p: Vec): boolean {
    return this.leaves.some((leaf) => {
      const direction = sub(leaf.tip, leaf.hinge);
      if (Math.abs(dot(direction, edge.n)) > 0.1 * leaf.radius) return false;
      const across = dot(sub(leaf.hinge, edge.a), edge.n);
      if (across < -EPS || across > LEAF_COVERS_M) return false;
      const ends = [dot(sub(leaf.hinge, edge.a), edge.u), dot(sub(leaf.tip, edge.a), edge.u)].sort((a, b) => a - b);
      const at = dot(sub(p, edge.a), edge.u);
      return at > ends[0] - 0.12 && at < ends[1] + 0.12;
    });
  }

  /** Sitios libres de las paredes de una estancia. */
  private spots(room: DrawnRoom, { high, margin = 0.1, half = 0, apart = APART_M, corner = CORNER_APART_M, within }: SearchOptions): Spot[] {
    const points = this.pointsIn(room).filter((point) => !point.outside);
    const placed = points.flatMap((point) => (point.edge !== undefined ? [{ edge: point.edge, p: spotOf(this.drawing, point)!.position }] : []));
    // En un rincón, tampoco encima de los de la pared de al lado.
    const cornered = (edge: Edge, p: Vec): boolean => placed.some((other) => other.edge !== edge.id && distance(other.p, p) < corner);
    const found: Spot[] = [];
    for (const edge of edgesOf(room)) {
      const limits = within?.filter((item) => item.edge.id === edge.id);
      if (limits && limits.length === 0) continue;
      const busy = points
        .filter((point) => point.edge === edge.id && point.at !== undefined)
        .map((point) => {
          // El cuadro y el PAU son cajas anchas: nada pegado a su centro.
          const reach = apart + half * 0.5 + (point.block === BLOCK.panel || point.block === BLOCK.pau ? 0.15 : 0);
          return { from: point.at! - reach, to: point.at! + reach };
        });
      for (const span of mountSpans(this.drawing, edge, high, margin)) {
        const shrunk = { from: span.from + Math.max(0, half - margin), to: span.to - Math.max(0, half - margin) };
        if (spanLength(shrunk) < 0) continue;
        for (const free of subtractSpans(shrunk, busy)) {
          const steps = Math.max(1, Math.ceil(spanLength(free) / STEP_M));
          for (let i = 0; i <= steps; i++) {
            const at = free.from + (spanLength(free) * i) / steps;
            if (limits && !limits.some((item) => at >= item.from - EPS && at <= item.to + EPS)) continue;
            const p = onEdge(edge, at);
            if (!cornered(edge, p)) found.push({ edge, at, p });
          }
        }
      }
    }
    return found;
  }

  /** El sitio con más puntos, o `null` si no hay ninguno. */
  private best(spots: Spot[], score: (spot: Spot) => number): Spot | null {
    let best: Spot | null = null;
    let most = -Infinity;
    for (const spot of spots) {
      const value = score(spot);
      if (value > most + 1e-9) [best, most] = [spot, value];
    }
    return best;
  }

  /** Metros libres delante de un sitio de la pared. */
  private depthAt(edge: Edge, at: number): number {
    const from = onEdge(edge, at);
    let depth = Infinity;
    for (const other of edgesOf(edge.room)) {
      if (other.id === edge.id) continue;
      const hit = crossingOf(from, edge.n, other.a, other.u);
      if (!hit) continue;
      const along = dot(sub(hit, other.a), other.u);
      const ahead = dot(sub(hit, from), edge.n);
      if (ahead > 0.01 && along > -EPS && along < other.length + EPS) depth = Math.min(depth, ahead);
    }
    return depth;
  }

  private missing(room: DrawnRoom, id: NeedId): number {
    const need = roomNeeds(this.drawing, room).needs.find((item) => item.id === id);
    return need ? Math.max(0, need.needed - need.placed) : 0;
  }

  // ----- Accesos -----

  /** Por dónde se entra a una estancia. */
  private mainAccess(room: DrawnRoom): Access | null {
    const accesses = accessesOf(this.drawing, room);
    if (accesses.length === 0) return null;
    const by: Partial<Record<DrawnRoomKind, number>> = { corridor: 8, hall: 7, living: 6, kitchen: 4, bathroom: -3, toilet: -3, terrace: -5, patio: -5 };
    const value = (access: Access): number => {
      const real = access.opening.kind === "open" ? -1.5 : 0;
      if (access.opening.kind === "entrance") return 10;
      return real + (access.other ? (by[access.other.kind] ?? 2) : 1);
    };
    return accesses.reduce((best, access) => (value(access) > value(best) ? access : best));
  }

  // ----- Luz -----

  private lights(room: DrawnRoom) {
    const count = this.missing(room, "light");
    if (count === 0) return;
    const present = this.pointsIn(room).filter((point) => pointKindOf(point.block) === "light").length;
    if (isOpenAir(room)) {
      // Al aire libre no hay techo seguro: un aplique en la pared de la casa.
      const access = this.mainAccess(room);
      for (let i = 0; i < count; i++) {
        const lit = this.lit(room);
        const value = (spot: Spot): number =>
          (this.givesOnHouse(spot) ? 2 : 0) - (access && lit.length === 0 ? Math.abs(accessDistance(access, spot.p) - 0.6) : 0) + Math.min(...lit.map((p) => distance(p, spot.p)), 4) * 0.5;
        if (this.put(room, BLOCK.wallLight, this.best(this.spots(room, { high: true, half: 0.2 }), value) ?? this.best(this.spots(room, { high: true }), value))) continue;
        // Todo acristalado: no queda más que el techo.
        const spot = spreadPoints(room.vertices, count)[i];
        this.add(room, BLOCK.light, { x: toMm(spot.x), y: toMm(spot.y) });
      }
      return;
    }
    const all = spreadPoints(room.vertices, present + count);
    // Si ya hay alguno, los que faltan van donde menos luz haya.
    const lit = this.lit(room);
    const left = [...all].sort((a, b) => (lit.length === 0 ? 0 : Math.min(...lit.map((p) => distance(p, b))) - Math.min(...lit.map((p) => distance(p, a)))));
    for (const spot of left.slice(0, count)) this.add(room, BLOCK.light, { x: toMm(spot.x), y: toMm(spot.y) });
  }

  private lit(room: DrawnRoom): Vec[] {
    return this.pointsIn(room)
      .filter((point) => pointKindOf(point.block) === "light")
      .flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
  }

  private givesOnHouse({ edge, at }: Spot): boolean {
    return backingsOf(this.drawing, edge).some((item) => item.other !== null && !isOpenAir(item.other.room) && item.from <= at && item.to >= at);
  }

  // ----- Interruptores -----

  /** Sitio para el interruptor de un paso: al lado de la manilla, en la misma pared si cabe. */
  private switchSpot(room: DrawnRoom, access: Access): Spot | null {
    const all = this.spots(room, { high: true, margin: SWITCH_FROM_FRAME_M });
    const near = all.filter((spot) => accessDistance(access, spot.p) <= ACCESS_REACH_M);
    return this.best(near.length > 0 ? near : all, (spot) => {
      const latch = Math.min(...access.latches.map((latch) => distance(latch, spot.p)));
      return -latch - (spot.edge.id === access.edge.id ? 0 : 0.12) - (this.behindLeaf(spot.edge, spot.p) ? 0.8 : 0);
    });
  }

  private switches(room: DrawnRoom) {
    if (room.kind === "corridor") return this.corridorSwitches(room);
    const count = this.missing(room, "switch");
    if (count === 0) return;
    const access = this.mainAccess(room);
    let home = room;
    let from = access;
    let spot = access ? this.switchSpot(room, access) : null;
    if (access?.other && isOpenAir(room) && !isOpenAir(access.other)) {
      // El de una terraza va por dentro, a cubierto, si hay pared junto a su puerta.
      const inner = accessesOf(this.drawing, access.other).find((item) => item.opening.id === access.opening.id);
      const beside = inner && this.switchSpot(access.other, inner);
      if (inner && beside && accessDistance(inner, beside.p) <= ACCESS_REACH_M) [home, from, spot] = [access.other, inner, beside];
    }
    spot ??= this.best(this.spots(home, { high: true }), (item) => -item.at);
    this.put(home, count >= 2 ? BLOCK.doubleSwitch : BLOCK.switch, spot);
    for (let more = 2; more < count; more++) this.put(home, BLOCK.switch, from ? this.switchSpot(home, from) : this.best(this.spots(home, { high: true }), (item) => -item.at));
  }

  /** En un pasillo, uno en cada acceso: conmutados, y de cruce los de en medio. */
  private corridorSwitches(room: DrawnRoom) {
    const added: string[] = [];
    for (;;) {
      const dark = darkAccesses(this.drawing, room);
      // Primero, el paso que deja a mano más pasos a la vez.
      const next = dark
        .map((access) => ({ access, spot: this.switchSpot(room, access) }))
        .filter((item): item is { access: Access; spot: Spot } => item.spot !== null && accessDistance(item.access, item.spot.p) <= ACCESS_REACH_M)
        .map((item) => ({ ...item, serves: dark.filter((other) => accessDistance(other, item.spot.p) <= ACCESS_REACH_M).length }))
        .sort((a, b) => b.serves - a.serves)[0];
      if (!next) break;
      const { seq } = this.drawing;
      this.put(room, BLOCK.switch, next.spot);
      added.push(`p${seq}`);
    }
    if (added.length === 0 && this.missing(room, "switch") > 0) this.put(room, BLOCK.switch, this.best(this.spots(room, { high: true }), (item) => -item.at));
    const present = this.pointsIn(room).filter((point) => pointKindOf(point.block) === "switch" && !isBell(point)).length;
    if (present < 2) return;
    // Dos conmutadores en las puntas y cruzamientos entre ellos. Solo se cambian los que acaba de poner la herramienta.
    const old = present - added.length;
    const blocks = added.map((_, index) => (old + index < 2 ? BLOCK.twoWay : BLOCK.crossover));
    this.drawing = { ...this.drawing, points: this.drawing.points.map((point) => (added.includes(point.id) ? { ...point, block: blocks[added.indexOf(point.id)] } : point)) };
  }

  // ----- Entrada: cuadro y timbre -----

  private entrance() {
    const access = entranceOf(this.drawing);
    const needs = entranceNeeds(this.drawing);
    if (needs.panel.placed < needs.panel.needed) {
      for (const home of this.panelRooms(access)) {
        const near = (spot: Spot): number => (access ? accessDistance(access, spot.p) : spot.at);
        const spot =
          this.best(this.spots(home, { high: true, half: PANEL_HALF_M, margin: 0.1 }), (item) => -near(item) - (this.behindLeaf(item.edge, item.p) ? 1 : 0) - (item.edge.id === access?.edge.id ? 0 : 0.1)) ??
          this.best(this.spots(home, { high: true }), (item) => -near(item));
        if (this.put(home, BLOCK.panel, spot)) break;
      }
    }
    if (access && needs.bell && needs.bell.placed < needs.bell.needed) this.bell(access);
  }

  /** Dónde puede ir el cuadro, por orden: la estancia de la entrada y, si es un baño o un dormitorio, la más cercana que valga. */
  private panelRooms(access: Access | null): DrawnRoom[] {
    const allowed = this.drawing.rooms.filter((room) => !isOpenAir(room) && !PANEL_FORBIDDEN_ROOMS.includes(ROOM_KINDS[room.kind].table));
    const order: DrawnRoomKind[] = ["hall", "corridor", "living", "kitchen"];
    const rank = (room: DrawnRoom): number => (order.includes(room.kind) ? order.indexOf(room.kind) : order.length);
    if (!access) return [...allowed].sort((a, b) => rank(a) - rank(b));
    const from = middle(onEdge(access.edge, access.span.from), onEdge(access.edge, access.span.to));
    const away = (room: DrawnRoom): number => (room.id === access.edge.room.id ? -1 : edgeDistance(room.vertices, from));
    return [...allowed].sort((a, b) => away(a) - away(b));
  }

  /** El timbre, por fuera y del lado de la manilla. */
  private bell(access: Access) {
    const { edge, span } = access;
    const latch = dot(sub(access.latches[0], edge.a), edge.u);
    const target = Math.abs(span.from - latch) <= Math.abs(span.to - latch) ? span.from - 0.2 : span.to + 0.2;
    const at = settleOn(this.drawing, edge, target, true, 0.1) ?? clamp(target, 0, edge.length);
    this.add(edge.room, BLOCK.bell, { edge: edge.id, at: toMm(at), outside: true });
  }

  // ----- Tomas -----

  private room(room: DrawnRoom) {
    if (room.kind === "kitchen") return this.kitchen(room);
    if (room.kind === "laundry") this.laundry(room);
    if (this.missing(room, "wet") > 0) this.basin(room);
    if (room.kind === "bedroom" && this.missing(room, "general") >= 2 && !this.hasSockets(room)) this.bedside(room);
    if (room.kind === "living" && this.missing(room, "general") > 0 && !this.hasSockets(room)) this.put(room, BLOCK.socket, this.tvSpot(room));
    this.spreadSockets(room, this.missing(room, "general"));
  }

  private sockets(room: DrawnRoom): Vec[] {
    return this.pointsIn(room)
      .filter((point) => pointKindOf(point.block) === "socket")
      .flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
  }

  private hasSockets(room: DrawnRoom): boolean {
    return this.sockets(room).length > 0;
  }

  /** Reparte bases de uso general: cada una, lo más lejos posible de las que ya hay. */
  private spreadSockets(room: DrawnRoom, count: number) {
    const accesses = accessesOf(this.drawing, room);
    for (let i = 0; i < count; i++) {
      const others = this.sockets(room);
      const spot = this.best(this.spots(room, { high: false, margin: 0.15 }), ({ edge, at, p }) => {
        const far = others.length > 0 ? Math.min(...others.map((other) => distance(other, p)), 4) : 0;
        const door = accesses.length > 0 ? Math.min(...accesses.map((access) => accessDistance(access, p)), 1.5) : 1.5;
        const corner = Math.min(at, edge.length - at);
        return far + door * (others.length > 0 ? 0.15 : 0.6) + (corner >= 0.25 && corner <= 0.7 ? 0.15 : 0) - (this.behindLeaf(edge, p) ? 1.5 : 0) - (edge.length < 0.6 ? 0.6 : 0);
      });
      if (!this.put(room, BLOCK.socket, spot)) return;
    }
  }

  /** Una base a cada lado de la cama: en la pared sin ventana ni puerta que más se preste a ser cabecero. */
  private bedside(room: DrawnRoom) {
    const access = this.mainAccess(room);
    let best: { edge: Edge; centre: number; span: Span; score: number } | null = null;
    for (const edge of edgesOf(room)) {
      for (const span of mountSpans(this.drawing, edge, true, 0.1)) {
        if (spanLength(span) < 1.5) continue;
        const centre = clamp(edge.length / 2, span.from + 0.75, span.to - 0.75);
        const depth = this.depthAt(edge, centre);
        if (depth < 2.3) continue;
        const p = onEdge(edge, centre, 1);
        const score = (access ? Math.min(accessDistance(access, p), 3.5) * 0.45 : 0) + Math.min(spanLength(span), 3) - Math.abs(centre - edge.length / 2) * 0.3 - (this.behindLeaf(edge, onEdge(edge, centre)) ? 0.8 : 0);
        if (!best || score > best.score) best = { edge, centre, span, score };
      }
    }
    if (!best) return;
    // Cama de matrimonio si cabe con sus dos mesillas; si no, individual.
    const half = spanLength(best.span) >= 2.5 && roomArea(room) >= 8 ? 1.1 : 0.8;
    for (const at of [best.centre - half, best.centre + half]) {
      if (this.missing(room, "general") === 0) return;
      const inside = clamp(at, best.span.from, best.span.to);
      this.put(room, BLOCK.socket, this.best(this.spots(room, { high: false, within: [{ edge: best.edge, from: best.span.from, to: best.span.to }] }), (spot) => -Math.abs(spot.at - inside)));
    }
  }

  /** Centro del mueble del televisor: una pared despejada con sitio para el sofá enfrente. */
  private tvSpot(room: DrawnRoom): Spot | null {
    let best: { edge: Edge; at: number; score: number } | null = null;
    for (const edge of edgesOf(room)) {
      for (const span of mountSpans(this.drawing, edge, true, 0.1)) {
        const size = spanLength(span);
        if (size < 1) continue;
        const at = (span.from + span.to) / 2;
        const depth = this.depthAt(edge, at);
        const score = Math.min(size, 3.5) * 0.6 + (depth >= 2.8 ? 1 : depth >= 2.2 ? 0.5 : 0) - Math.max(0, depth - 4.5) * 0.3 - (this.behindLeaf(edge, onEdge(edge, at)) ? 1 : 0);
        if (!best || score > best.score) best = { edge, at, score };
      }
    }
    if (!best) return null;
    const { edge, at } = best;
    return this.best(this.spots(room, { high: false }).filter((spot) => spot.edge.id === edge.id), (spot) => -Math.abs(spot.at - at));
  }

  /** La base del baño, junto al lavabo: cerca de la entrada y lejos del fondo, donde suele ir la ducha. */
  private basin(room: DrawnRoom) {
    const access = this.mainAccess(room);
    // A igual distancia de la puerta, del lado de la manilla.
    const value = (spot: Spot): number =>
      (access ? -Math.abs(accessDistance(access, spot.p) - 0.9) - 0.5 * Math.min(...access.latches.map((latch) => distance(latch, spot.p))) : 0) - (this.behindLeaf(spot.edge, spot.p) ? 1 : 0);
    this.put(room, BLOCK.wetSocket, this.best(this.spots(room, { high: true, half: 0.35 }), value) ?? this.best(this.spots(room, { high: true }), value) ?? this.best(this.spots(room, { high: false }), value));
  }

  // ----- Cocina y lavadero -----

  private laundry(room: DrawnRoom) {
    const has = (block: string): boolean => this.drawing.points.some((point) => point.block === block);
    // La lavadora va aquí y no en la cocina.
    if (!has(BLOCK.washer) && this.drawing.rooms.some((item) => item.kind === "kitchen")) this.put(room, BLOCK.washer, this.applianceSpot(room));
    if (this.extras.has("dryer") && !has(BLOCK.dryer)) this.put(room, BLOCK.dryer, this.applianceSpot(room));
  }

  private applianceSpot(room: DrawnRoom): Spot | null {
    const access = this.mainAccess(room);
    const machines = this.pointsIn(room).filter((point) => ["washer", "dryer"].includes(pointKindOf(point.block) ?? "")).flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
    const value = (spot: Spot): number =>
      (access ? Math.min(accessDistance(access, spot.p), 2) : 0) - (this.behindLeaf(spot.edge, spot.p) ? 2 : 0) - (machines.length > 0 ? Math.abs(Math.min(...machines.map((p) => distance(p, spot.p))) - MODULE_M) : 0);
    return this.best(this.spots(room, { high: false, half: 0.3, apart: 0.3 }), value) ?? this.best(this.spots(room, { high: false }), value) ?? this.best(this.spots(room, { high: false, ...TIGHT }), value);
  }

  /** Sitio para el frigorífico fuera de la fila: pared entera, sin ventana, sin tapar una puerta y cerca de la encimera. */
  private tallSpot(room: DrawnRoom, laid: ReadonlyArray<{ edge: Edge; at: number }>): Spot | null {
    const taken = laid.map(({ edge, at }) => onEdge(edge, at));
    const accesses = accessesOf(this.drawing, room);
    return this.best(this.spots(room, { high: true, half: MODULE_M / 2 + 0.02, margin: 0.05, apart: 0 }), ({ edge, at, p }) => {
      const near = taken.length > 0 ? Math.min(...taken.map((other) => distance(other, p))) : 1;
      const corner = Math.min(at, edge.length - at);
      return (
        -Math.abs(near - 1) * 0.5 -
        (near < 0.9 ? 1.5 : 0) -
        (corner > 0.45 ? 0.3 : 0) -
        (this.behindLeaf(edge, p) ? 2 : 0) -
        (this.depthAt(edge, at) < COUNTER_DEPTH_M + COUNTER_FRONT_M ? 1 : 0) -
        (Math.min(...accesses.map((access) => accessDistance(access, p)), 2) < 0.5 ? 0.6 : 0)
      );
    });
  }

  /** Trozos de pared en los que cabe una encimera con sitio para trabajar delante. */
  private counterRuns(room: DrawnRoom): Array<Span & { edge: Edge }> {
    const edges = edgesOf(room);
    /** De la esquina a la puerta más cercana de una pared, medido desde ese extremo. */
    const doorNear = (edge: Edge, end: "start" | "end"): number =>
      Math.min(
        Infinity,
        ...openingsOn(this.drawing, edge)
          .filter(({ opening }) => opening.kind !== "window")
          .map(({ span }) => (end === "start" ? span.from : edge.length - span.to)),
      );
    return edges.flatMap((edge, index) => {
      const before = edges[(index + edges.length - 1) % edges.length];
      const after = edges[(index + 1) % edges.length];
      const taken: Span[] = openingsOn(this.drawing, edge)
        .filter(({ opening }) => opening.kind !== "window")
        .map(({ span }) => ({ from: span.from - 0.1, to: span.to + 0.1 }));
      if (doorNear(before, "end") < COUNTER_DEPTH_M + 0.1) taken.push({ from: -1, to: DOOR_AISLE_M });
      if (doorNear(after, "start") < COUNTER_DEPTH_M + 0.1) taken.push({ from: edge.length - DOOR_AISLE_M, to: edge.length + 1 });
      for (const leaf of this.leaves) {
        // El barrido de una hoja que abre hacia dentro, si pasa por donde iría la encimera.
        const corners = [leaf.hinge, leaf.tip, leaf.latch];
        const across = corners.map((p) => dot(sub(p, edge.a), edge.n));
        if (Math.max(...across) < 0.05 || Math.min(...across) > COUNTER_DEPTH_M) continue;
        const along = corners.map((p) => dot(sub(p, edge.a), edge.u));
        taken.push({ from: Math.min(...along) - 0.05, to: Math.max(...along) + 0.05 });
      }
      const steps = Math.ceil(edge.length / 0.1);
      for (let i = 0; i < steps; i++) {
        const from = (edge.length * i) / steps;
        const to = (edge.length * (i + 1)) / steps;
        if (this.depthAt(edge, (from + to) / 2) < COUNTER_DEPTH_M + COUNTER_FRONT_M) taken.push({ from, to });
      }
      return subtractSpans({ from: 0, to: edge.length }, taken)
        .filter((span) => spanLength(span) >= MODULE_M - EPS)
        .map((span) => ({ ...span, edge }));
    });
  }

  private kitchen(room: DrawnRoom) {
    const present = (block: string): boolean => this.drawing.points.some((point) => point.block === block);
    const laundry = this.drawing.rooms.some((item) => item.kind === "laundry");
    const washers = this.missing(room, "washer");
    const machines: Array<{ item: Module; block: string }> = [
      { item: "washer" as const, block: BLOCK.washer },
      { item: "dishwasher" as const, block: BLOCK.dishwasher },
      { item: "heater" as const, block: BLOCK.heater },
    ]
      .filter(({ item, block }) => !present(block) && !(item === "washer" && laundry))
      .slice(0, washers);
    const fridge = this.missing(room, "general") >= 1;
    const extractor = this.missing(room, "general") >= 2;
    const cooker = this.missing(room, "cooker") > 0;

    const runs = this.counterRuns(room);
    const windows = (run: Span & { edge: Edge }): number => (openingsOn(this.drawing, run.edge).some(({ opening, span }) => opening.kind === "window" && span.from < run.to && span.to > run.from) ? 0.5 : 0);
    const access = this.mainAccess(room);
    runs.sort((a, b) => Math.min(spanLength(b), 4.2) + windows(b) - Math.min(spanLength(a), 4.2) - windows(a));
    const main = runs[0];
    /** Módulos ya ocupados: aparato y centro, por pared. */
    const laid: Array<{ item: Module; edge: Edge; at: number }> = [];
    const wants = (item: Module): boolean => (item === "fridge" ? fridge : item === "hob" ? cooker : item === "sink" || machines.some((machine) => machine.item === item));
    const left: Module[] = [];
    if (main) {
      const count = Math.floor((spanLength(main) + 0.05) / MODULE_M);
      const order = kitchenOrder(count).filter((item) => item === "gap" || wants(item));
      // El frigorífico es alto: si no cabe en la fila, busca pared sin ventana por su cuenta.
      for (const item of ["washer", "dishwasher", "hob"] as const) if (wants(item) && !order.includes(item)) left.push(item);
      // El frigorífico, en la punta más cercana a la puerta.
      const flipped = access !== null && accessDistance(access, onEdge(main.edge, main.to)) < accessDistance(access, onEdge(main.edge, main.from));
      order.forEach((item, index) => {
        const offset = (index + 0.5) * MODULE_M;
        if (item !== "gap") laid.push({ item, edge: main.edge, at: flipped ? main.to - offset : main.from + offset });
      });
      // Lo que no cabe, en la siguiente encimera; en el rincón manda la primera.
      for (const run of runs.slice(1)) {
        if (left.length === 0) break;
        const start = run.edge.index === (main.edge.index + 1) % edgesOf(room).length && main.to > main.edge.length - 0.1 ? Math.max(run.from, COUNTER_DEPTH_M + 0.05) : run.from;
        const end = main.edge.index === (run.edge.index + 1) % edgesOf(room).length && main.from < 0.1 ? Math.min(run.to, run.edge.length - COUNTER_DEPTH_M - 0.05) : run.to;
        for (let at = start + MODULE_M / 2; at <= end - MODULE_M / 2 + EPS && left.length > 0; at += MODULE_M) laid.push({ item: left.shift()!, edge: run.edge, at });
      }
    }
    const near = (edge: Edge, at: number, options: Omit<SearchOptions, "within">): Spot | null => this.best(this.spots(room, { ...options, within: [{ edge, from: at - 0.3, to: at + 0.3 }] }), (spot) => -Math.abs(spot.at - at));
    /** Sitio de un aparato: el suyo o, si no lo tiene, donde quepa. */
    const spotFor = (item: Module, shift = 0): Spot | null => {
      const home = laid.find((entry) => entry.item === item);
      return (home && near(home.edge, home.at + shift, { high: false, apart: 0.18 })) ?? this.applianceSpot(room);
    };
    if (cooker) this.put(room, BLOCK.cooker, spotFor("hob", extractor ? -0.12 : 0));
    // El extractor es una base de uso general encima de la placa: C2, aunque esté en la cocina.
    if (extractor) this.put(room, BLOCK.socket, spotFor("hob", 0.12), "C2");
    if (fridge) {
      const inRow = laid.some((entry) => entry.item === "fridge");
      const alone = inRow ? null : this.tallSpot(room, laid);
      if (alone) laid.push({ item: "fridge", edge: alone.edge, at: alone.at });
      this.put(room, BLOCK.socket, spotFor("fridge"), "C2");
    }
    for (const { item, block } of machines) if (item !== "heater") this.put(room, block, spotFor(item));
    // El termo, colgado encima de la lavadora o del lavavajillas.
    if (machines.some((machine) => machine.item === "heater")) {
      const under = laid.find((entry) => entry.item === "washer") ?? laid.find((entry) => entry.item === "dishwasher");
      this.put(room, BLOCK.heater, (under && near(under.edge, under.at + 0.24, { high: true, apart: 0.18 })) ?? this.applianceSpot(room));
    }
    if (this.extras.has("dryer") && !laundry && !present(BLOCK.dryer)) this.put(room, BLOCK.dryer, this.applianceSpot(room));

    // Las bases de la encimera, lejos del fregadero y de la placa.
    const within = runs.map((run) => ({ edge: run.edge, from: run.from + 0.1, to: run.to - 0.1 }));
    const away = WORKTOP_SOCKET_CLEARANCE_M + MODULE_M / 2;
    const hobs = this.pointsIn(room).filter((point) => pointKindOf(point.block) === "cooker").flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
    const sink = laid.find((entry) => entry.item === "sink");
    const cold = laid.find((entry) => entry.item === "fridge");
    const clears = (spot: Spot, strict: boolean): boolean =>
      hobs.every((p) => distance(p, spot.p) >= away - EPS) &&
      (!strict || !sink || distance(onEdge(sink.edge, sink.at), spot.p) >= away - EPS) &&
      (!cold || cold.edge.id !== spot.edge.id || Math.abs(cold.at - spot.at) > MODULE_M / 2);
    for (let count = this.missing(room, "wet"); count > 0; count--) {
      const others = this.pointsIn(room).filter((point) => pointKindOf(point.block) === "wetSocket").flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
      const value = (spot: Spot): number => (others.length > 0 ? Math.min(...others.map((p) => distance(p, spot.p)), 1.5) : 0) + (spot.edge.id === main?.edge.id ? 0.4 : 0);
      const all = main ? this.spots(room, { high: true, margin: 0.1, apart: 0.15, within }) : [];
      const spot = this.best(all.filter((item) => clears(item, true)), value) ?? this.best(all.filter((item) => clears(item, false)), value) ?? this.best(this.spots(room, { high: true }).filter((item) => clears(item, false)), value) ?? this.best(this.spots(room, { high: true, ...TIGHT }), value);
      if (!this.put(room, BLOCK.wetSocket, spot)) break;
    }
  }

  // ----- Clima -----

  private climate(room: DrawnRoom) {
    const { table } = ROOM_KINDS[room.kind];
    const minimum = climateMinimum(table, tableSize(room));
    const has = (kind: string): number => this.pointsIn(room).filter((point) => pointKindOf(point.block) === kind).length;
    const clear = (spot: Spot, kind: string): number => {
      const same = this.pointsIn(room).filter((point) => pointKindOf(point.block) === kind).flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
      return same.length > 0 ? Math.min(...same.map((p) => distance(p, spot.p)), 4) : 0;
    };
    if (this.extras.has("heating")) {
      for (let count = minimum.heating - has("heating"); count > 0; count--) {
        // Debajo de una ventana, que es por donde entra el frío.
        const windows = edgesOf(room).flatMap((edge) => openingsOn(this.drawing, edge).filter(({ opening }) => opening.kind === "window").map(({ span }) => onEdge(edge, (span.from + span.to) / 2)));
        const value = (spot: Spot): number => clear(spot, "heating") - (windows.length > 0 ? Math.min(...windows.map((p) => distance(p, spot.p)), 3) : 0) - (this.behindLeaf(spot.edge, spot.p) ? 2 : 0);
        if (!this.put(room, BLOCK.heating, this.best(this.spots(room, { high: false, margin: 0.2, apart: 0.25, half: 0.2 }), value) ?? this.best(this.spots(room, { high: false }), value))) break;
      }
    }
    if (this.extras.has("airConditioning")) {
      for (let count = minimum.airConditioning - has("airConditioning"); count > 0; count--) {
        const value = (spot: Spot): number => {
          const outside = backingsOf(this.drawing, spot.edge).some((item) => (item.other === null || isOpenAir(item.other.room)) && item.from <= spot.at && item.to >= spot.at);
          return clear(spot, "airConditioning") + (outside ? 1 : 0) + Math.min(this.depthAt(spot.edge, spot.at), 4) * 0.3 - (this.behindLeaf(spot.edge, spot.p) ? 0.5 : 0) - Math.abs(spot.at - spot.edge.length / 2) * 0.1;
        };
        if (!this.put(room, BLOCK.airConditioning, this.best(this.spots(room, { high: true, half: 0.45 }), value) ?? this.best(this.spots(room, { high: true }), value))) break;
      }
    }
  }

  // ----- Telecomunicaciones -----

  /** Las tomas del reglamento de ICT para una vivienda: el PAU junto al cuadro y las de cada estancia, con su enchufe a mano. */
  private telecom(rooms: DrawnRoom[], whole: boolean) {
    const counted = this.drawing.rooms.filter((room) => ["living", "bedroom", "kitchen", "study"].includes(room.kind));
    // Las dos principales: el salón y, después, el dormitorio más grande.
    const main = [...counted].sort((a, b) => Number(b.kind === "living") - Number(a.kind === "living") || Number(b.kind === "bedroom") - Number(a.kind === "bedroom") || roomArea(b) - roomArea(a)).slice(0, DWELLING_OUTLET_RULES.mainRooms);
    if (whole && !this.drawing.points.some((point) => point.block === BLOCK.pau)) {
      const panel = this.drawing.points.find((point) => pointKindOf(point.block) === "panel");
      const home = panel && this.drawing.rooms.find((room) => room.id === panel.roomId);
      const from = panel && spotOf(this.drawing, panel)?.position;
      if (home && from) {
        const near = (spot: Spot): number => -distance(spot.p, from) - (this.behindLeaf(spot.edge, spot.p) ? 0.5 : 0);
        this.put(home, BLOCK.pau, this.best(this.spots(home, { high: true, half: 0.25, apart: 0.25 }), near) ?? this.best(this.spots(home, { high: true }), near));
        for (let i = 0; i < DWELLING_OUTLET_RULES.configurableNearPau; i++) this.put(home, BLOCK.configurable, this.best(this.spots(home, { high: false }), near));
      }
    }
    for (const room of rooms.filter((item) => counted.includes(item))) {
      if (this.pointsIn(room).some((point) => pointKindOf(point.block) === "telecom" && point.block !== BLOCK.pau && point.block !== BLOCK.configurable)) continue;
      const rule = main.includes(room) ? DWELLING_OUTLET_RULES.perMainRoom : DWELLING_OUTLET_RULES.perOtherRoom;
      const group: string[] = [...Array<string>(rule.rtv).fill(BLOCK.rtv), ...Array<string>(rule.tba).fill(BLOCK.tba), BLOCK.data, ...(main[0] === room ? Array<string>(DWELLING_OUTLET_RULES.fiber).fill(BLOCK.fiber) : [])];
      // Juntas y al lado de un enchufe: a 50 cm como mucho de cada toma.
      const at = (kinds: ReadonlyArray<string>): Vec[] => this.pointsIn(room).filter((point) => kinds.includes(pointKindOf(point.block) ?? "")).flatMap((point) => spotOf(this.drawing, point)?.position ?? []);
      // En la cocina, junto a una base de la encimera y lejos de la placa.
      const hobs = at(["cooker"]);
      const sockets = room.kind === "kitchen" ? at(["wetSocket"]).sort((a, b) => Math.min(...hobs.map((p) => distance(p, b)), 9) - Math.min(...hobs.map((p) => distance(p, a)), 9)) : at(["socket", "wetSocket"]);
      const first = sockets[0] ?? null;
      const beside = (target: Vec | null) => (spot: Spot): number => (target ? -distance(target, spot.p) : -spot.at) - (this.behindLeaf(spot.edge, spot.p) ? 1 : 0);
      for (const block of group) this.put(room, block, this.best(this.spots(room, { high: false, apart: 0.18 }), beside(first)));
      // El segundo registro de datos de las principales, junto a otro enchufe.
      for (let more = 1; more < rule.twistedPair; more++) this.put(room, BLOCK.data, this.best(this.spots(room, { high: false, apart: 0.18 }), beside(sockets.length > 0 ? sockets.reduce((far, p) => (first && distance(p, first) > distance(far, first) ? p : far)) : null)));
    }
  }
}

type Module = "fridge" | "washer" | "sink" | "dishwasher" | "hob" | "heater" | "gap";

/** Orden de una cocina en línea según los módulos de 60 cm que quepan, del frigorífico a la placa. */
function kitchenOrder(count: number): Module[] {
  if (count >= 7) return ["fridge", "washer", "sink", "dishwasher", "gap", "hob", "gap"];
  if (count === 6) return ["fridge", "washer", "sink", "dishwasher", "gap", "hob"];
  if (count === 5) return ["fridge", "washer", "sink", "dishwasher", "hob"];
  if (count === 4) return ["washer", "sink", "dishwasher", "hob"];
  if (count === 3) return ["washer", "sink", "hob"];
  if (count === 2) return ["sink", "hob"];
  return ["hob"];
}
