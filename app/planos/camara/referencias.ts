// Sitios de una planta desde los que se puede colocar el modelo con la cámara:
// los mecanismos que van en una pared. De cada uno se sabe dónde está, hacia
// dónde mira y lo que hay que medir en la obra para encontrar su sitio (altura
// y distancia a la pared de al lado).
//
// Solo cuentas: ni página ni three.js.

import type { Segment } from "@/lib/planos/aplanar";
import type { Point2 } from "@/lib/planos/dxf";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { roomIdAt } from "@/lib/planos/escena";
import { SYMBOL_KEYS, SYMBOLS, type SymbolKey } from "../simbolos-mecanismos";
import { buildingFrame, placerOf, POINT_OUT_M, type FloorInstall } from "../visor/datos";

export interface CameraSpot {
  /** Número del mecanismo en su planta. */
  id: number;
  symbol: SymbolKey;
  /** «Cuadro», «Enchufe 2»... */
  name: string;
  roomId: number;
  /** Punto de la pared en el que va, en el plano. */
  at: Point2;
  /** Hacia dónde mira, en el plano (de largo 1). */
  facing: Point2;
  /** Altura de su centro sobre el suelo. */
  heightM: number;
  /** Lo que hay por la pared hasta la de al lado más cercana, vista de frente, o `null` si no hay ninguna cerca. */
  side: { toward: "left" | "right"; distanceM: number } | null;
}

export interface CameraRoom {
  id: number;
  name: string;
  spots: CameraSpot[];
}

/** Distancia a la que se mira por delante de la pared: libra un rodapié mal dibujado y no se sale de un rincón. */
const PROBE_M = 0.04;
/** Más lejos no ayuda a encontrar el sitio. */
const FAR_M = 8;
/** Hasta dónde se busca la estancia de un mecanismo por delante de su pared. */
const ROOM_PROBES_M = [0.12, 0.06, 0.2, 0.3];

/** Distancia desde un punto, en una dirección, hasta el primer muro. */
export function wallAhead(walls: readonly Segment[], from: Point2, direction: Point2): number {
  let nearest = Infinity;
  for (const { a, b } of walls) {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const across = direction.x * ey - direction.y * ex;
    // Paralelo: es la propia pared o una como ella.
    if (Math.abs(across) < 1e-9) continue;
    const dx = a.x - from.x;
    const dy = a.y - from.y;
    const along = (dx * ey - dy * ex) / across;
    const share = (dx * direction.y - dy * direction.x) / across;
    if (along > 1e-6 && share >= -1e-6 && share <= 1 + 1e-6) nearest = Math.min(nearest, along);
  }
  return nearest;
}

/** Hacia la derecha de quien mira la pared de frente. */
export const rightOf = (facing: Point2): Point2 => ({ x: -facing.y, y: facing.x });

function sideWall(floor: BuildingFloor, at: Point2, facing: Point2): CameraSpot["side"] {
  const { walls } = floor.analysis.geometry;
  const from = { x: at.x + facing.x * PROBE_M, y: at.y + facing.y * PROBE_M };
  const right = rightOf(facing);
  const toRight = wallAhead(walls, from, right);
  const toLeft = wallAhead(walls, from, { x: -right.x, y: -right.y });
  const distanceM = Math.min(toLeft, toRight);
  return distanceM <= FAR_M ? { toward: toLeft <= toRight ? "left" : "right", distanceM } : null;
}

/** Lo que se puede uno apartar de la pared para mirarla, sin pegarse a la de enfrente: como mucho, un par de metros. */
export function standBackM(walls: readonly Segment[], { at, facing }: Pick<CameraSpot, "at" | "facing">): number {
  const free = wallAhead(walls, { x: at.x + facing.x * PROBE_M, y: at.y + facing.y * PROBE_M }, facing) + PROBE_M;
  return Math.min(2, free * 0.75);
}

/** Nombre de una estancia; en un edificio, con el de su vivienda o local. */
function roomName(building: BuildingAnalysis, floor: BuildingFloor, roomId: number): string {
  const room = floor.analysis.rooms.find((item) => item.id === roomId);
  const name = room?.name || "Sin estancia";
  if (building.single) return name;
  const unit = building.units.find((item) => item.key === floor.roomUnits[roomId]);
  return unit ? `${unit.name} · ${name}` : name;
}

/** Los mecanismos de pared de una planta, por estancias en el orden del plano. */
export function cameraRooms(building: BuildingAnalysis, install: FloorInstall): CameraRoom[] {
  const floor = building.floors[install.floorIndex];
  const place = placerOf(floor, buildingFrame(building));
  const origin = { x: place.x(0), z: place.z(0) };
  const rooms = new Map<number, CameraSpot[]>();
  const kinds = new Map<string, CameraSpot[]>();
  for (const point of install.points) {
    const symbol = SYMBOL_KEYS[point.symbol];
    if (!symbol || (point.fx === 0 && point.fz === 0)) continue;
    const at = { x: point.x - point.fx * POINT_OUT_M - origin.x, y: -(point.z - point.fz * POINT_OUT_M - origin.z) };
    const facing = { x: point.fx, y: -point.fz };
    const roomId = ROOM_PROBES_M.map((reach) => roomIdAt(floor.analysis.floor, at.x + facing.x * reach, at.y + facing.y * reach)).find((id) => id > 0) ?? 0;
    const spot: CameraSpot = { id: point.id, symbol, name: SYMBOLS[symbol].name, roomId, at, facing, heightM: point.y - place.y(0), side: sideWall(floor, at, facing) };
    const list = rooms.get(roomId);
    if (list) list.push(spot);
    else rooms.set(roomId, [spot]);
    const same = `${roomId}|${symbol}`;
    kinds.set(same, [...(kinds.get(same) ?? []), spot]);
  }
  // Los que se repiten en una estancia llevan número: «Enchufe 1», «Enchufe 2»...
  for (const list of kinds.values()) if (list.length > 1) list.forEach((spot, i) => (spot.name = `${spot.name} ${i + 1}`));
  const order = (spot: CameraSpot) => (spot.symbol === "panel" ? 0 : 1);
  return [...rooms]
    .sort(([a], [b]) => (a || Infinity) - (b || Infinity))
    .map(([id, spots]) => ({ id, name: roomName(building, floor, id), spots: spots.sort((a, b) => order(a) - order(b)) }));
}

/** Por dónde se empieza: el mecanismo elegido en el modelo, el cuadro o el primero que haya. */
export function firstSpot(rooms: readonly CameraRoom[], chosenId: number | null): CameraSpot | null {
  const all = rooms.flatMap((room) => room.spots);
  return all.find((spot) => spot.id === chosenId) ?? all.find((spot) => spot.symbol === "panel") ?? all[0] ?? null;
}
