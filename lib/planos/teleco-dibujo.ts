// Qué piezas de la red común de telecomunicaciones se dibujan y dónde: el
// mástil, los derivadores, los distribuidores y la arqueta. Lo usan la planta
// 2D, el 3D y la leyenda, para que los tres enseñen y cuenten lo mismo.
//
// De una planta que se repite solo se dibuja la primera copia, como el resto
// de la instalación: el recuento del edificio entero está en `networkMaterial`.

import { formatCompact } from "@/lib/formato";
import type { Point2 } from "./dxf";
import type { TelecomModel } from "./teleco";
import { EQUIPMENT_HEIGHT_M, type NetworkRoom, type TelecomNetwork } from "./teleco-red";

/** Lo que se aparta de la vertical el equipo de un recinto que no está dibujado, en metros: la cabecera a un lado y los registros principales al otro. */
const ASSUMED_EQUIPMENT_SHIFT_M = 0.4;

/** Sitio en el que se dibuja el equipo de un recinto que no está en el plano, junto a la vertical. */
export function assumedEquipmentAt(network: TelecomNetwork, room: NetworkRoom): Point2 {
  return { x: room.position.x + (room === network.headend ? -ASSUMED_EQUIPMENT_SHIFT_M : ASSUMED_EQUIPMENT_SHIFT_M), y: room.position.y };
}

/** Derivador de una bajante en el registro secundario de una planta. */
export interface DrawnTap {
  floorKey: string;
  /** Sitio del registro secundario, en coordenadas de su planta. */
  position: Point2;
  /** Bajante a la que pertenece (0 o 1) y parte del registro (0 salvo que la planta lleve varios derivadores seguidos). */
  trunk: number;
  part: number;
  levelId: string;
  outputs: number;
  /** Hacia dónde sigue la bajante desde la cabecera: −1 si baja, 1 si sube. */
  direction: -1 | 1;
  /** `true` si es el último de su rama: su salida de paso se cierra con una carga. */
  last: boolean;
}

/** Distribuidor que reparte la señal de RTV dentro de una unidad, junto a su PAU. */
export interface DrawnDistributor {
  floorKey: string;
  position: Point2;
  unitKey: string;
  outputs: number;
}

export interface NetworkDrawing {
  /** Pie del mástil, sobre la cubierta de esa planta. */
  mast: { floorKey: string; position: Point2 };
  taps: DrawnTap[];
  distributors: DrawnDistributor[];
  chamber: { floorKey: string; position: Point2 } | null;
}

/** Piezas de la red común que se dibujan, o `null` si no hay red (una vivienda suelta o un edificio sin vertical). */
export function networkDrawing(model: TelecomModel): NetworkDrawing | null {
  const network = model.network;
  if (!network) return null;
  const registerAt = new Map(model.secondaryRegisters.map((register) => [register.floorKey, register.position]));
  const taps: DrawnTap[] = [];
  for (const level of network.levels) {
    const position = registerAt.get(level.floorKey);
    if (level.copy !== 0 || !position) continue;
    for (let trunk = 0; trunk < network.trunks; trunk++) {
      taps.push({ floorKey: level.floorKey, position, trunk, part: level.part, levelId: level.id, outputs: level.tapOutputs, direction: level.branch === 0 ? -1 : 1, last: level.last });
    }
  }
  const distributors: DrawnDistributor[] = [];
  for (const user of network.users) {
    const pau = model.units.find((unit) => unit.unitKey === user.unitKey)?.pau;
    if (user.distributorOutputs > 1 && pau) distributors.push({ floorKey: pau.floorKey, position: pau.position, unitKey: user.unitKey, outputs: user.distributorOutputs });
  }
  return {
    mast: { floorKey: network.capture.floorKey, position: network.capture.position },
    taps,
    distributors,
    chamber: network.entry ? { floorKey: network.entry.floorKey, position: network.entry.chamber } : null,
  };
}

/** Rótulo de una pieza común: qué es, en qué planta, dónde y a qué altura del suelo de esa planta. */
export interface NetworkLabel {
  id: string;
  title: string;
  subtitle: string;
  floorKey: string;
  position: Point2;
  heightM: number;
  priority: number;
  /** El rótulo va por encima de su punto en lugar de centrado en él, para no tapar una pieza pequeña (el mástil, la arqueta) ni su símbolo. */
  above?: boolean;
}

/** Lo que sube el símbolo del mástil por encima de su punta y el de la arqueta por encima de su tapa, en metros. */
export const MAST_SYMBOL_ABOVE_M = 0.32;
export const CHAMBER_SYMBOL_ABOVE_M = 0.42;

const ENCLOSURE_NAMES = { riti: "Recinto inferior", rits: "Recinto superior", ritu: "Recinto único" } as const;

/**
 * Rótulos de las piezas comunes del modelo de telecomunicaciones: cada recinto
 * con lo que lleva dentro, el equipo que se supone si no hay recinto, el
 * mástil y la arqueta. `floors` da la altura de la cubierta de cada planta.
 */
export function networkLabels(model: TelecomModel, floors: ReadonlyArray<{ key: string; heightM: number; repeat: number }>): NetworkLabel[] {
  const network = model.network;
  const labels: NetworkLabel[] = [];
  for (const enclosure of model.enclosures) {
    const holds = (room: NetworkRoom | undefined) => room !== undefined && room.source === enclosure.kind && room.floorKey === enclosure.floorKey;
    const inside = [holds(network?.headend) ? "cabecera de RTV" : null, holds(network?.origin) ? "registros principales" : null].filter((item): item is string => item !== null);
    labels.push({
      id: `enclosure:${enclosure.kind}:${enclosure.floorKey}`,
      title: enclosure.kind.toUpperCase(),
      subtitle: inside.length > 0 ? `${ENCLOSURE_NAMES[enclosure.kind]} · ${inside.join(" y ")}` : "Recinto de telecomunicaciones",
      floorKey: enclosure.floorKey,
      position: enclosure.position,
      heightM: 2.2,
      priority: 70,
    });
  }
  if (!network) return labels;
  if (network.headend.source === "riser") {
    labels.push({ id: "headend", title: "Cabecera de RTV", subtitle: "Supuesta en lo alto de la vertical", floorKey: network.headend.floorKey, position: assumedEquipmentAt(network, network.headend), heightM: EQUIPMENT_HEIGHT_M + 0.5, priority: 68 });
  }
  if (network.origin.source === "riser") {
    labels.push({ id: "main-registers", title: "Registros principales", subtitle: "Supuestos al pie de la vertical", floorKey: network.origin.floorKey, position: assumedEquipmentAt(network, network.origin), heightM: EQUIPMENT_HEIGHT_M + 0.5, priority: 68 });
  }
  const { capture, entry } = network;
  const top = floors.find((floor) => floor.key === capture.floorKey);
  if (top) {
    labels.push({
      id: "mast",
      title: "Antenas",
      subtitle: `Mástil de ${formatCompact(capture.mastM, 1)} m${capture.source === "assumed" ? " (supuesto)" : ""}`,
      floorKey: capture.floorKey,
      position: capture.position,
      heightM: top.repeat * top.heightM + capture.mastM + MAST_SYMBOL_ABOVE_M,
      priority: 72,
      above: true,
    });
  }
  if (entry) {
    labels.push({ id: "chamber", title: "Arqueta de entrada", subtitle: entry.source === "assumed" ? "Entrada de los operadores (supuesta)" : "Entrada de los operadores", floorKey: entry.floorKey, position: entry.chamber, heightM: CHAMBER_SYMBOL_ABOVE_M, priority: 66, above: true });
  }
  return labels;
}
