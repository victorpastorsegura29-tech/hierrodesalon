// Modelo de telecomunicaciones (ICT, RD 346/2011), aparte del eléctrico.
//
// Usa las mismas plantas, estancias y unidades que el modelo eléctrico, pero
// sus propios símbolos: un símbolo de telecomunicaciones nunca se cablea como
// eléctrico ni al revés.
//
// · En cada vivienda, local u oficina: el registro de terminación de red (PAU)
//   y la red interior de usuario en estrella, con un tubo y un cable por
//   servicio desde el PAU hasta cada registro de toma. Se comprueban los
//   registros de toma mínimos.
// · En el edificio: los recintos (RITI, RITS o RITU), la canalización
//   principal por la vertical, un registro secundario por planta y la
//   canalización secundaria hasta el PAU de cada unidad. Sobre eso se monta
//   la red entera (`teleco-red.ts`): antenas, cabecera, derivadores, PAU con
//   su distribuidor, redes de los operadores, arqueta y tubos de cada tramo.
//
// Los tubos y registros de las canalizaciones son los del RD 346/2011,
// Anexo III, comprobados en el BOE (ver `lib/normativa/ict.ts` y
// `lib/normativa/ict-canalizaciones.ts`).

import type { CalcWarning } from "@/lib/calc/tipos";
import { calculateOutlets, type OutletsResult } from "@/lib/calc/tomas-vivienda";
import { formatNumber } from "@/lib/formato";
import { SECONDARY_CANALIZATION, USER_CANALIZATION } from "@/lib/normativa/ict";
import { countOf, type FloorReading, type PreparedPlan } from "./analizar";
import type { Segment } from "./aplanar";
import { nearestInside, roomCells, unitFloor } from "./cableado";
import type { Point2 } from "./dxf";
import type { BuildingFloor, BuildingOptions, BuildingUnit } from "./edificio";
import { roomAt, type FloorMap, type Room } from "./estancias";
import { classifyTelecomSymbol, TELECOM_SERVICE_NAMES, type TelecomService } from "./simbolos-edificio";
import { buildNetwork, type TelecomNetwork } from "./teleco-red";
import { buildRouteGraph, routeStar, routeTree } from "./trazado";
import type { UnitType } from "./unidades";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type TelecomCable = "utp" | "coax" | "fiber";

export const TELECOM_CABLE_NAMES: Record<TelecomCable, string> = {
  utp: "Cable de pares trenzados",
  coax: "Cable coaxial",
  fiber: "Cable de fibra óptica",
};

/** Cable que lleva cada servicio (la toma configurable y la sin identificar no llevan ninguno). */
const CABLE_OF: Record<TelecomService, TelecomCable | null> = {
  data: "utp",
  rtv: "coax",
  tba: "coax",
  fiber: "fiber",
  configurable: null,
  generic: null,
};

export interface TelecomOutlet {
  floorKey: string;
  pointId: number;
  position: Point2;
  roomId: number;
  roomName: string;
  services: TelecomService[];
  heightM: number;
  /** Metros desde el PAU: en planta más vertical. */
  lengthM: number;
  horizontalM: number;
  verticalM: number;
  outsideM: number;
  /** Recorrido en planta desde el PAU (o desde la subida, en otra planta), en coordenadas de la planta. */
  segments: Segment[];
  /** Hay una base de enchufe a 0,5 m como máximo (RD 346/2011, Anexo III, apdo. 5.13). */
  socketNearby: boolean;
}

export interface TelecomPau {
  floorKey: string;
  position: Point2;
  /** Punto del plano que es el PAU, o `null` si no está dibujado y se ha supuesto. */
  pointId: number | null;
  source: "drawn" | "entrance" | "panel" | "room";
}

export type RegisterCounts = Record<TelecomService, number>;

export interface TelecomUnitModel {
  unitKey: string;
  name: string;
  type: UnitType;
  copies: number;
  pau: TelecomPau | null;
  outlets: TelecomOutlet[];
  /** Registros de toma dibujados de cada servicio (un registro con dos servicios cuenta en los dos). */
  registers: RegisterCounts;
  /** Estancias que cuentan para los mínimos (sin baños, trasteros ni pasillos), o `null` si no aplica. */
  rooms: number | null;
  /** Mínimos del reglamento, o `null` si no aplica (garajes, zonas comunes). */
  required: OutletsResult | null;
  /** Lo que falta para llegar a los mínimos. */
  missing: Array<{ service: TelecomService; count: number }>;
  /** Metros de cable de cada tipo en la red interior (sin margen, una copia). */
  cablesM: Record<TelecomCable, number>;
  /** Metros de tubo de la red interior (un tubo por registro de toma, sin margen, una copia). */
  conduitM: number;
  /** Canalización secundaria desde el registro secundario de la planta hasta el PAU. */
  secondary: { floorKey: string; lengthM: number; horizontalM: number; outsideM: number; segments: Segment[] } | null;
  warnings: CalcWarning[];
}

export interface TelecomModel {
  /** `true` si el plano tiene algún símbolo de telecomunicaciones. */
  hasSymbols: boolean;
  /** `true` si se ha calculado la parte común del edificio (recintos, canalización principal y secundaria). */
  building: boolean;
  units: TelecomUnitModel[];
  enclosures: Array<{ kind: "riti" | "rits" | "ritu"; floorKey: string; position: Point2 }>;
  /** Canalización principal: posición en cada planta y cotas de abajo arriba. */
  riser: { floors: Array<{ floorKey: string; position: Point2 }>; bottomZ: number; topZ: number; lengthM: number } | null;
  /** Registro secundario de cada planta con unidades (las plantas tipo, una sola vez: ver `network.registers`). */
  secondaryRegisters: Array<{ floorKey: string; position: Point2; source: "drawn" | "riser" }>;
  /** La red entera del edificio, de las antenas a las tomas y de la arqueta a cada PAU. `null` si no es un edificio o no hay vertical. */
  network: TelecomNetwork | null;
  totals: {
    outlets: number;
    paus: number;
    /** Cable de cada tipo de las redes interiores, con margen y con las copias de las plantas tipo. */
    cablesOrderM: Record<TelecomCable, number>;
    interiorConduitOrderM: number;
    /** Tubo de la canalización secundaria (con los tubos de cada unidad y el margen). */
    secondaryConduitOrderM: number;
    /** Longitud de la canalización principal (sin margen). */
    principalM: number;
  };
  warnings: CalcWarning[];
}

export interface TelecomInput {
  floors: BuildingFloor[];
  units: BuildingUnit[];
  readings: Map<string, { reading: FloorReading; prepared: PreparedPlan }>;
  options: BuildingOptions;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta
// ---------------------------------------------------------------------------

/** Estancias «de otro tipo» que sí cuentan como estancia para los registros de toma. */
const COUNTED_OTHER_ROOM = /\b(despacho\w*|estudio\w*|oficina\w*|office|biblioteca|sala\w*|habitacion\w*|juegos|trabajo|reuniones|consulta\w*|local\w*|tienda\w*|zona de venta)\b/;
/** Distancia a la que se busca una zona común para el registro secundario, en metros. */
const RISER_REACH_M = 30;

/** ¿Cuenta la estancia para los registros de toma mínimos? (sin baños, trasteros ni zonas de paso). */
function countsAsRoom(room: Room): boolean {
  if (room.type === "living" || room.type === "bedroom" || room.type === "kitchen") return true;
  if (room.type !== "other") return false;
  const name = room.name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  return COUNTED_OTHER_ROOM.test(name);
}

function emptyCounts(): RegisterCounts {
  return { data: 0, rtv: 0, tba: 0, fiber: 0, configurable: 0, generic: 0 };
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

export function calculateTelecom(input: TelecomInput): TelecomModel {
  const { floors, units, readings, options } = input;
  const plan = options.plan;
  const heights = options.telecomHeightsM;
  const margin = 1 + plan.marginPercent / 100;
  const warnings: CalcWarning[] = [];
  const floorByKey = new Map(floors.map((floor) => [floor.key, floor]));
  const levelOf = (floor: BuildingFloor) => (plan.routeLevel === "ceiling" ? floor.clearHeightM : 0);
  const toBuilding = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x + floor.offset.x, y: point.y + floor.offset.y });
  const toFloor = (floor: BuildingFloor, point: Point2): Point2 => ({ x: point.x - floor.offset.x, y: point.y - floor.offset.y });

  const cellsCache = new Map<string, Map<number, number[]>>();
  const zoneCache = new Map<string, FloorMap>();
  const zoneOf = (floor: BuildingFloor, rooms: number[]): FloorMap => {
    const sorted = [...new Set(rooms)].sort((a, b) => a - b);
    const key = `${floor.key}|${sorted.join(",")}`;
    let zone = zoneCache.get(key);
    if (!zone) {
      let cells = cellsCache.get(floor.key);
      if (!cells) {
        cells = roomCells(floor.analysis.floor);
        cellsCache.set(floor.key, cells);
      }
      zone = sorted.length > 0 ? unitFloor(floor.analysis.floor, cells, sorted) : floor.analysis.floor;
      zoneCache.set(key, zone);
    }
    return zone;
  };
  const commonRooms = (floor: BuildingFloor) =>
    Object.entries(floor.roomUnits)
      .filter(([, unitKey]) => unitKey === "common")
      .map(([room]) => Number(room));

  // ----- Símbolos de telecomunicaciones de cada planta -----
  interface TelecomPoint {
    floor: BuildingFloor;
    pointId: number;
    position: Point2;
    roomId: number;
    roomName: string;
    symbol: ReturnType<typeof classifyTelecomSymbol>;
    unitKey: string | null;
  }
  const telecomPoints: TelecomPoint[] = [];
  for (const floor of floors) {
    const source = readings.get(floor.key);
    if (!source) continue;
    const { reading, prepared } = source;
    reading.points.forEach((point, index) => {
      if (point.kind !== "telecom") return;
      const insert = reading.pointInserts[index] ?? -1;
      const item = insert >= 0 ? prepared.plan.inserts[insert] : null;
      const symbol = item ? classifyTelecomSymbol(item.name, item.layer, item.attributes) : classifyTelecomSymbol(point.block ?? "", point.layer);
      let room = point.roomId;
      if (room <= 0) room = roomAt(floor.analysis.floor, point.position, 1);
      const unitKey = room > 0 ? (floor.roomUnits[room] ?? null) : null;
      telecomPoints.push({ floor, pointId: point.id, position: point.position, roomId: room, roomName: point.roomName, symbol, unitKey });
    });
  }
  const hasSymbols = telecomPoints.length > 0;

  // ----- Red interior de cada unidad -----
  const realUnits = units.filter((unit) => unit.type !== "common");
  const unitModels: TelecomUnitModel[] = [];
  for (const unit of realUnits) {
    const unitWarnings: CalcWarning[] = [];
    const own = telecomPoints.filter((item) => item.unitKey === unit.key);
    const paus = own.filter((item) => item.symbol.kind === "pau");
    const outletsDrawn = own.filter((item) => item.symbol.kind === "outlet");
    const mainPart = (unit.panel ? unit.parts.find((part) => part.floorKey === unit.panel!.floorKey) : null) ?? unit.parts[0];

    // PAU: el dibujado o, si no lo hay, junto a la entrada (o al cuadro).
    let pau: TelecomPau | null = null;
    if (paus.length > 0) {
      pau = { floorKey: paus[0].floor.key, position: paus[0].position, pointId: paus[0].pointId, source: "drawn" };
      if (paus.length > 1) unitWarnings.push({ code: "several-pau", message: `Hay ${paus.length} registros de terminación de red: se usa el primero. Una vivienda o local lleva uno solo.` });
    } else if (mainPart && (unit.type === "dwelling" || unit.type === "premises" || unit.type === "office")) {
      const floor = floorByKey.get(mainPart.floorKey)!;
      const zone = zoneOf(floor, mainPart.rooms);
      if (mainPart.entrance) {
        const door = mainPart.entrance;
        pau = { floorKey: floor.key, position: nearestInside(zone, { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 }, 2), pointId: null, source: "entrance" };
      } else if (unit.panel) {
        const panel = floor.analysis.points.find((point) => point.id === unit.panel!.pointId);
        if (panel) pau = { floorKey: floor.key, position: panel.position, pointId: null, source: "panel" };
      }
      if (!pau && mainPart.rooms.length > 0) {
        pau = { floorKey: floor.key, position: floor.analysis.floor.rooms[mainPart.rooms[0] - 1].center, pointId: null, source: "room" };
      }
      if (pau && outletsDrawn.length > 0) {
        unitWarnings.push({
          code: "pau-assumed",
          message: `No hay registro de terminación de red (PAU) dibujado: se ha puesto ${pau.source === "entrance" ? "junto a la puerta de entrada" : pau.source === "panel" ? "junto al cuadro eléctrico" : "en la primera estancia"}. Dibuja el bloque «PAU» donde vaya.`,
        });
      }
    }

    // Recorridos en estrella desde el PAU (con subida en la vertical del PAU para otras plantas).
    const outlets: TelecomOutlet[] = [];
    if (pau && outletsDrawn.length > 0) {
      const pauFloor = floorByKey.get(pau.floorKey)!;
      const pauXY = toBuilding(pauFloor, pau.position);
      const byFloor = new Map<string, TelecomPoint[]>();
      for (const item of outletsDrawn) byFloor.set(item.floor.key, [...(byFloor.get(item.floor.key) ?? []), item]);
      for (const [floorKey, items] of byFloor) {
        const floor = floorByKey.get(floorKey)!;
        const rooms = unit.parts.filter((part) => part.floorKey === floorKey).flatMap((part) => part.rooms);
        const zone = zoneOf(floor, rooms);
        const root = floor === pauFloor ? pau.position : nearestInside(zone, toFloor(floor, pauXY), 4);
        const graph = buildRouteGraph(zone, [root, ...items.map((item) => item.position)]);
        const routes = routeStar(graph, root, items.map((item) => item.position));
        const level = levelOf(floor);
        const pauLevel = levelOf(pauFloor);
        const climb = Math.abs(floor.elevationM + level - (pauFloor.elevationM + pauLevel));
        const reading = readings.get(floorKey)?.reading;
        items.forEach((item, index) => {
          const routeItem = routes[index];
          const horizontalM = Number.isFinite(routeItem.lengthM) ? routeItem.lengthM : 0;
          const verticalM = Math.abs(pauLevel - heights.pau) + climb + Math.abs(level - heights.outlet);
          const socketNearby =
            reading?.points.some(
              (point) =>
                (point.kind === "socket" || point.kind === "wetSocket") &&
                Math.hypot(point.position.x - item.position.x, point.position.y - item.position.y) <= USER_CANALIZATION.socketMaxDistanceM + 1e-9,
            ) ?? false;
          outlets.push({
            floorKey,
            pointId: item.pointId,
            position: item.position,
            roomId: item.roomId,
            roomName: item.roomName,
            services: item.symbol.kind === "outlet" ? item.symbol.services : [],
            heightM: heights.outlet,
            lengthM: horizontalM + verticalM,
            horizontalM,
            verticalM,
            outsideM: routeItem.outsideM,
            segments: routeItem.segments,
            socketNearby,
          });
        });
      }
    }

    // Registros dibujados y cables.
    const registers = emptyCounts();
    const cablesM: Record<TelecomCable, number> = { utp: 0, coax: 0, fiber: 0 };
    let conduitM = 0;
    for (const outlet of outlets) {
      const seen = new Set<TelecomService>();
      for (const service of outlet.services) {
        if (!seen.has(service)) registers[service]++;
        seen.add(service);
        const cable = CABLE_OF[service];
        if (cable) cablesM[cable] += outlet.lengthM;
      }
      conduitM += outlet.lengthM;
    }

    // Mínimos del reglamento.
    let roomsCounted: number | null = null;
    let required: OutletsResult | null = null;
    const unnamed: number[] = [];
    if (unit.type === "dwelling" || unit.type === "premises" || unit.type === "office") {
      let count = 0;
      for (const part of unit.parts) {
        const floor = floorByKey.get(part.floorKey)!;
        for (const roomId of part.rooms) {
          const room = floor.analysis.floor.rooms[roomId - 1];
          if (countsAsRoom(room)) count++;
          else if (room.labels.length === 0) unnamed.push(roomId);
        }
      }
      roomsCounted = count;
      if (unit.type === "dwelling") {
        required = calculateOutlets({ propertyType: "dwelling", rooms: Math.max(1, count) }).result;
      } else {
        const totalRooms = unit.parts.reduce((sum, part) => sum + part.rooms.length, 0);
        required =
          totalRooms > 1 && count > 0
            ? calculateOutlets({ propertyType: unit.type, layoutDefined: true, rooms: count }).result
            : calculateOutlets({ propertyType: unit.type, layoutDefined: false }).result;
      }
    }
    const missing: TelecomUnitModel["missing"] = [];
    if (required) {
      const want: Array<[TelecomService, number]> = [
        ["data", required.twistedPairRegisters],
        ["tba", required.tbaRegisters],
        ["rtv", required.rtvRegisters],
        ["fiber", required.fiberRegisters],
        ["configurable", required.configurableRegisters],
      ];
      for (const [service, count] of want) if (registers[service] < count) missing.push({ service, count: count - registers[service] });
    }
    if (outlets.length > 0) {
      if (missing.length > 0) {
        unitWarnings.push({
          code: "outlets-missing",
          message: `Faltan registros de toma para llegar al mínimo del reglamento: ${missing.map((item) => `${item.count} de ${TELECOM_SERVICE_NAMES[item.service].toLowerCase()}`).join(", ")}.`,
        });
      }
      if (unnamed.length > 0) {
        unitWarnings.push({
          code: "rooms-unnamed",
          message: `${countOf(unnamed.length, "estancia no tiene", "estancias no tienen")} nombre y no se ${unnamed.length === 1 ? "ha" : "han"} contado para los registros de toma mínimos.`,
        });
      }
      const generic = outlets.filter((outlet) => outlet.services.includes("generic")).length;
      if (generic > 0) {
        unitWarnings.push({
          code: "outlets-generic",
          message: `${countOf(generic, "toma no dice", "tomas no dicen")} de qué servicio es: nombra el bloque con RJ45, TV, TBA o FIBRA para saber qué cable lleva.`,
        });
      }
      const noSocket = outlets.filter((outlet) => !outlet.socketNearby).length;
      if (noSocket > 0) {
        unitWarnings.push({
          code: "outlet-without-socket",
          message: `${countOf(noSocket, "registro de toma no tiene", "registros de toma no tienen")} una base de enchufe a 50 cm como máximo (RD 346/2011, Anexo III, apdo. 5.13).`,
        });
      }
      const outside = outlets.reduce((sum, outlet) => sum + outlet.outsideM, 0);
      if (outside > 0.5) {
        unitWarnings.push({ code: "telecom-outside", message: `${formatNumber(outside, 1)} m de la red interior salen de la unidad: revisa las tomas dibujadas fuera de los muros.` });
      }
    }

    unitModels.push({
      unitKey: unit.key,
      name: unit.name,
      type: unit.type,
      copies: unit.copies,
      pau,
      outlets,
      registers,
      rooms: roomsCounted,
      required,
      missing,
      cablesM,
      conduitM,
      secondary: null,
      warnings: unitWarnings,
    });
  }

  // ----- Parte común del edificio -----
  const totalUnits = realUnits.reduce((sum, unit) => sum + unit.copies, 0);
  const anyCommon = floors.some((floor) => commonRooms(floor).length > 0);
  const building = totalUnits >= 2 || (anyCommon && totalUnits >= 1 && floors.length > 1);
  const enclosures: TelecomModel["enclosures"] = [];
  const secondaryRegisters: TelecomModel["secondaryRegisters"] = [];
  let riser: TelecomModel["riser"] = null;
  let network: TelecomNetwork | null = null;
  if (building) {
    for (const floor of floors) {
      for (const symbol of floor.symbols) {
        if (symbol.kind === "riti" || symbol.kind === "rits" || symbol.kind === "ritu") {
          if (!enclosures.some((item) => item.kind === symbol.kind && item.floorKey === floor.key)) enclosures.push({ kind: symbol.kind, floorKey: floor.key, position: symbol.position });
        }
      }
    }
    // Vertical de la canalización principal: el patinillo más cercano al recinto inferior (o único), o el propio recinto.
    const bottomEnclosure = enclosures.filter((item) => item.kind !== "rits").sort((a, b) => floorByKey.get(a.floorKey)!.elevationM - floorByKey.get(b.floorKey)!.elevationM)[0] ?? enclosures[0];
    let riserXY: Point2 | null = null;
    if (bottomEnclosure) {
      const enclosureFloor = floorByKey.get(bottomEnclosure.floorKey)!;
      const at = toBuilding(enclosureFloor, bottomEnclosure.position);
      let best = Infinity;
      for (const floor of floors) {
        for (const room of floor.shaftRooms) {
          const center = toBuilding(floor, floor.analysis.floor.rooms[room - 1].center);
          const distance = Math.hypot(center.x - at.x, center.y - at.y);
          if (distance < best && distance < 15) {
            best = distance;
            riserXY = center;
          }
        }
      }
      riserXY ??= at;
    } else {
      // Sin recintos dibujados: el patinillo, o la zona común de la planta más baja.
      const shaftFloor = floors.find((floor) => floor.shaftRooms.length > 0);
      if (shaftFloor) riserXY = toBuilding(shaftFloor, shaftFloor.analysis.floor.rooms[shaftFloor.shaftRooms[0] - 1].center);
      else {
        const lowest = floors.find((floor) => commonRooms(floor).length > 0);
        if (lowest) riserXY = toBuilding(lowest, lowest.analysis.floor.rooms[commonRooms(lowest)[0] - 1].center);
      }
      if (hasSymbols) {
        warnings.push({
          code: "no-telecom-enclosures",
          message: "No se han encontrado los recintos de telecomunicaciones (RITI, RITS o RITU): la canalización principal se ha supuesto en la zona común y su longitud es aproximada.",
        });
      }
    }

    if (riserXY) {
      const riserFloors: Array<{ floorKey: string; position: Point2 }> = [];
      const floorsWithUnits = floors.filter((floor) => floor.unitKeys.some((key) => key !== "common"));
      for (const floor of floors) {
        const common = commonRooms(floor);
        const hasUnits = floorsWithUnits.includes(floor);
        const hasEnclosure = enclosures.some((item) => item.floorKey === floor.key);
        if (!hasUnits && !hasEnclosure) continue;
        const zone = zoneOf(floor, common);
        const position = common.length > 0 ? nearestInside(zone, toFloor(floor, riserXY), RISER_REACH_M) : toFloor(floor, riserXY);
        riserFloors.push({ floorKey: floor.key, position });
        if (!hasUnits) continue;
        // Registro secundario: el dibujado o en la vertical. La parte alta de un dúplex no lleva: su PAU está en la otra planta.
        const drawn = floor.symbols.filter((symbol) => symbol.kind === "secondaryRegister");
        const servedElsewhere = floor.unitKeys.every((key) => {
          if (key === "common") return true;
          const pau = unitModels.find((model) => model.unitKey === key)?.pau;
          return pau !== undefined && pau !== null && pau.floorKey !== floor.key;
        });
        if (servedElsewhere && drawn.length === 0) continue;
        if (drawn.length > 0) {
          const nearest = [...drawn].sort((a, b) => Math.hypot(a.position.x - position.x, a.position.y - position.y) - Math.hypot(b.position.x - position.x, b.position.y - position.y))[0];
          secondaryRegisters.push({ floorKey: floor.key, position: nearest.position, source: "drawn" });
        } else {
          secondaryRegisters.push({ floorKey: floor.key, position, source: "riser" });
        }
      }
      if (riserFloors.length > 0) {
        const zs = riserFloors.map((item) => {
          const floor = floorByKey.get(item.floorKey)!;
          return { bottom: floor.elevationM + levelOf(floor), top: floor.elevationM + (floor.repeat - 1) * floor.heightM + levelOf(floor) };
        });
        const bottomZ = Math.min(...zs.map((item) => item.bottom));
        const topZ = Math.max(...zs.map((item) => item.top));
        riser = { floors: riserFloors, bottomZ, topZ, lengthM: topZ - bottomZ };
      }
    }

    // Canalización secundaria: del registro secundario de la planta al PAU de cada unidad.
    for (const model of unitModels) {
      if (!model.pau) continue;
      const floor = floorByKey.get(model.pau.floorKey)!;
      const register = secondaryRegisters.find((item) => item.floorKey === floor.key);
      if (!register) continue;
      const unit = realUnits.find((item) => item.key === model.unitKey)!;
      const rooms = [...commonRooms(floor), ...unit.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.rooms)];
      const zone = zoneOf(floor, rooms);
      const graph = buildRouteGraph(zone, [register.position, model.pau.position]);
      const tree = routeTree(graph, register.position, [model.pau.position]);
      const level = levelOf(floor);
      const lengthM = tree.lengthM + Math.abs(level - heights.pau);
      model.secondary = { floorKey: floor.key, lengthM, horizontalM: tree.lengthM, outsideM: tree.outsideM, segments: tree.segments };
    }
    if (riser) {
      network = buildNetwork({
        floors,
        units: unitModels,
        enclosures,
        riser,
        secondaryRegisters,
        levelOf,
        commonZone: (floor) => zoneOf(floor, commonRooms(floor)),
      });
      warnings.push(...network.warnings);
    }
  }

  if (!hasSymbols && realUnits.length > 0) {
    warnings.push({
      code: "no-telecom-symbols",
      message: "El plano no tiene símbolos de telecomunicaciones (PAU, tomas RJ45, TV, TBA o fibra): se dan solo los registros de toma mínimos de cada unidad.",
    });
  }

  // ----- Totales -----
  const cablesOrderM: Record<TelecomCable, number> = { utp: 0, coax: 0, fiber: 0 };
  let interiorConduitOrderM = 0;
  let secondaryConduitOrderM = 0;
  let outletsTotal = 0;
  let pausTotal = 0;
  for (const model of unitModels) {
    const copies = model.copies;
    for (const cable of Object.keys(cablesOrderM) as TelecomCable[]) cablesOrderM[cable] += model.cablesM[cable] * margin * copies;
    interiorConduitOrderM += model.conduitM * margin * copies;
    if (model.secondary) secondaryConduitOrderM += model.secondary.lengthM * SECONDARY_CANALIZATION.dwellingConduits * margin * copies;
    outletsTotal += model.outlets.length * copies;
    if (model.pau) pausTotal += copies;
  }

  return {
    hasSymbols,
    building,
    units: unitModels,
    enclosures,
    riser,
    secondaryRegisters,
    network,
    totals: {
      outlets: outletsTotal,
      paus: pausTotal,
      cablesOrderM,
      interiorConduitOrderM,
      secondaryConduitOrderM,
      principalM: riser?.lengthM ?? 0,
    },
    warnings,
  };
}

/** Material de telecomunicaciones de las plantas elegidas, con el margen y con las copias de las plantas tipo. */
export interface TelecomSelectionTotals {
  outlets: number;
  paus: number;
  cablesOrderM: Record<TelecomCable, number>;
  interiorConduitOrderM: number;
  secondaryConduitOrderM: number;
}

/**
 * Lo mismo que los totales del modelo, pero solo con lo que está en las plantas
 * elegidas: las tomas de esas plantas, los PAU que hay en ellas y la
 * canalización secundaria de las unidades cuyo PAU está en ellas.
 */
export function telecomSelectionTotals(model: TelecomModel, floorKeys: ReadonlyArray<string>, marginPercent: number): TelecomSelectionTotals {
  const chosen = new Set(floorKeys);
  const margin = 1 + marginPercent / 100;
  const cablesOrderM: Record<TelecomCable, number> = { utp: 0, coax: 0, fiber: 0 };
  let interiorConduitOrderM = 0;
  let secondaryConduitOrderM = 0;
  let outlets = 0;
  let paus = 0;
  for (const unit of model.units) {
    const copies = unit.copies;
    for (const outlet of unit.outlets) {
      if (!chosen.has(outlet.floorKey)) continue;
      outlets += copies;
      for (const service of outlet.services) {
        const cable = CABLE_OF[service];
        if (cable) cablesOrderM[cable] += outlet.lengthM * margin * copies;
      }
      interiorConduitOrderM += outlet.lengthM * margin * copies;
    }
    if (unit.pau && chosen.has(unit.pau.floorKey)) paus += copies;
    if (unit.secondary && chosen.has(unit.secondary.floorKey)) secondaryConduitOrderM += unit.secondary.lengthM * SECONDARY_CANALIZATION.dwellingConduits * margin * copies;
  }
  return { outlets, paus, cablesOrderM, interiorConduitOrderM, secondaryConduitOrderM };
}

/** Cable que lleva cada servicio, o `null` (toma configurable o sin identificar). */
export function cableOfService(service: TelecomService): TelecomCable | null {
  return CABLE_OF[service];
}

