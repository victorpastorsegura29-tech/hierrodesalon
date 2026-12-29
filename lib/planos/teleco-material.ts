// Recuento y lista de material de la parte común de la ICT de un edificio:
// captación, cabecera, red de distribución y dispersión de RTV, PAU con sus
// distribuidores, redes de los operadores y canalizaciones.
//
// Sale de la red (`teleco-red.ts`) y, para saber el tipo de cada derivador,
// del cálculo de niveles (`teleco-niveles.ts`). Las unidades se cuentan una a
// una; los metros llevan el margen de pedido de la medición.

import { formatCompact, formatNumber } from "@/lib/formato";
import { SECONDARY_CANALIZATION, RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";
import { BRANCH_REGISTER_WAIVER, EXTERNAL_CONDUIT, LINK_CONDUIT, MAIN_CONDUIT, PASS_REGISTERS } from "@/lib/normativa/ict-canalizaciones";
import { sizeText } from "@/lib/calc/canalizaciones-ict";
import { FIBER_ENTRY_PANEL_FACTOR, RTV_CAPTURE, TBA_PAU_SPLITTER_OUTPUTS } from "@/lib/normativa/ict-rtv";
import type { TelecomModel } from "./teleco";
import type { RtvLevels } from "./teleco-niveles";
import { ANTENNA_NAMES, sameRoom, shownLength } from "./teleco-red";

export type MaterialGroup = "capture" | "headend" | "distribution" | "user" | "operators" | "conduits";

export const MATERIAL_GROUP_NAMES: Record<MaterialGroup, string> = {
  capture: "Captación, en la cubierta",
  headend: "Cabecera de RTV",
  distribution: "Red de distribución de RTV",
  user: "Dispersión y PAU",
  operators: "Redes de los operadores",
  conduits: "Canalizaciones y registros",
};

export interface NetworkMaterialItem {
  id: string;
  group: MaterialGroup;
  name: string;
  quantity: number;
  unit: "ud" | "m";
  /** De dónde sale o para qué es. */
  note: string;
}

/** Lo que se cuenta de la red, para enseñarlo de un vistazo. */
export interface NetworkCounts {
  antennas: number;
  /** Derivadores de RTV (uno por bajante en cada registro con usuarios). */
  taps: number;
  /** Por tipo: salidas y pérdida de derivación (`null` si no se han calculado los niveles). */
  tapsByType: Array<{ outputs: number; tapDb: number | null; count: number }>;
  /** Repartidores de dos salidas de la cabecera. */
  splitters: number;
  /** Cargas de 75 Ω: salidas libres de derivadores, finales de línea y salidas libres de distribuidores. */
  loads: number;
  paus: number;
  /** PAU con distribuidor (más de una salida), por número de salidas. */
  distributors: number;
  distributorsBySize: Array<{ outputs: number; count: number }>;
  rtvOutlets: number;
  registers: number;
  /** Tubos de la canalización principal. */
  mainConduits: number;
}

export interface NetworkMaterial {
  counts: NetworkCounts;
  items: NetworkMaterialItem[];
}

/** Recuento y material de la parte común. `null` si el edificio no tiene red. */
export function networkMaterial(model: TelecomModel, levels: RtvLevels | null, marginPercent: number): NetworkMaterial | null {
  const network = model.network;
  if (!network) return null;
  const margin = 1 + marginPercent / 100;
  const items: NetworkMaterialItem[] = [];
  const add = (group: MaterialGroup, id: string, name: string, quantity: number, unit: "ud" | "m", note: string) => {
    if (quantity > 1e-9) items.push({ id, group, name, quantity, unit, note });
  };
  const { capture, headend, origin, operators, conduits, entry } = network;
  const trunks = network.trunks;

  // ----- Captación -----
  add("capture", "mast", `Mástil de ${formatCompact(capture.mastM, 1)} m con sus anclajes`, 1, "ud", `Altura supuesta. Hasta ${RTV_CAPTURE.maxMastM} m; por encima, torreta. Viento: ${capture.windKmh} km/h.`);
  for (const antenna of capture.antennas) add("capture", `antenna-${antenna}`, ANTENNA_NAMES[antenna], 1, "ud", "Conjunto habitual de captación terrestre.");
  // Los tramos que se repiten (cables por antena, bajantes, tubos) se cuentan con su longitud a la décima, la que se enseña.
  const captureM = shownLength(capture.cableM);
  const toHeadendM = shownLength(Math.max(0, capture.cableM - capture.mastM));
  add("capture", "capture-cable", "Cable coaxial de intemperie, de las antenas a la cabecera", capture.antennas.length * captureM * margin, "m", `${capture.antennas.length} cables de ${round1(captureM)} m.`);
  add(
    "capture",
    "earth",
    `Cable de tierra del mástil, de ${RTV_CAPTURE.earthSectionMm2} mm² como mínimo`,
    toHeadendM * margin,
    "m",
    "Hasta el recinto de la cabecera. Si la toma de tierra del edificio queda más lejos, añade ese tramo.",
  );

  // ----- Cabecera -----
  add("headend", "headend", "Equipo de cabecera: amplificación y mezcla, con dos salidas", 1, "ud", "Una salida por bajante, cada una preparada para mezclar la señal de un satélite.");
  if (network.split) add("headend", "splitter", "Repartidor de 2 salidas", trunks, "ud", "Uno por bajante: de la cabecera sale una rama para las plantas de encima y otra para su planta y las de debajo.");

  // ----- Red de distribución: derivadores, cargas y bajantes -----
  const tapTypes = new Map<string, { outputs: number; tapDb: number | null; count: number }>();
  let taps = 0;
  let tapLoads = 0;
  network.levels.forEach((level, index) => {
    const chosen = levels?.taps[index];
    const outputs = chosen?.outputs ?? level.tapOutputs;
    const tapDb = chosen?.tapDb ?? null;
    const key = `${outputs}/${tapDb ?? "-"}`;
    const entryOf = tapTypes.get(key) ?? { outputs, tapDb, count: 0 };
    entryOf.count += trunks;
    tapTypes.set(key, entryOf);
    taps += trunks;
    tapLoads += trunks * (outputs - level.usedOutputs + (level.last ? 1 : 0));
  });
  const tapsByType = [...tapTypes.values()].sort((a, b) => a.outputs - b.outputs || (b.tapDb ?? 0) - (a.tapDb ?? 0));
  for (const type of tapsByType) {
    add(
      "distribution",
      `tap-${type.outputs}-${type.tapDb ?? "x"}`,
      `Derivador de ${type.outputs} salidas${type.tapDb === null ? "" : `, ${formatCompact(type.tapDb, 1)} dB de derivación`}`,
      type.count,
      "ud",
      "Uno por bajante en cada registro secundario con usuarios.",
    );
  }
  const trunkM = shownLength(network.levels.reduce((sum, level) => sum + level.trunkM, 0));
  add("distribution", "trunk-cable", "Cable coaxial de las bajantes", trunks * trunkM * margin, "m", `${trunks} bajantes de ${round1(trunkM)} m, de la cabecera al último derivador.`);

  // ----- Dispersión y PAU -----
  const dropM = network.users.reduce((sum, user) => sum + user.dropM * user.copies, 0);
  add("user", "drop-cable", "Cable coaxial de la red de dispersión de RTV", trunks * dropM * margin, "m", `${trunks} cables del registro secundario a cada PAU.`);
  const sizes = new Map<number, number>();
  let distributorLoads = 0;
  let rtvOutlets = 0;
  for (const user of network.users) {
    sizes.set(user.distributorOutputs, (sizes.get(user.distributorOutputs) ?? 0) + user.copies);
    distributorLoads += Math.max(0, user.distributorOutputs - user.neededOutputs) * user.copies;
    rtvOutlets += user.rtvOutlets * user.copies;
  }
  const distributorsBySize = [...sizes.entries()].filter(([outputs]) => outputs > 1).map(([outputs, count]) => ({ outputs, count })).sort((a, b) => a.outputs - b.outputs);
  for (const [outputs, count] of [...sizes.entries()].sort((a, b) => a[0] - b[0])) {
    add("user", `pau-${outputs}`, outputs > 1 ? `PAU de RTV con distribuidor de ${outputs} salidas` : "PAU de RTV sin reparto", count, "ud", outputs > 1 ? "Una salida por estancia, sin baños ni trasteros." : "Local u oficina con una sola toma.");
  }
  const loads = tapLoads + distributorLoads;
  add("distribution", "loads", `Carga de ${RTV_IMPEDANCE_OHM} Ω`, loads, "ud", "Para las salidas libres de los derivadores, el final de cada bajante y las salidas libres de los distribuidores.");

  // ----- Redes de los operadores -----
  const pairs = operators.twistedPair;
  add("operators", "principal-registers", "Registro principal", 3, "ud", `En el ${origin.source === "ritu" ? "recinto único" : "recinto inferior"}: uno de pares, uno de coaxial y uno óptico.`);
  add("operators", "pairs-cable", "Cable de pares trenzados de categoría 6 o superior", (pairs.usersM + pairs.spareM) * margin, "m", `${pairs.total} acometidas: ${pairs.users} de usuarios, ${pairs.common} de zonas comunes y ${pairs.total - pairs.users - pairs.common} de reserva. Las que no son de un usuario cuentan con la longitud media.`);
  add("operators", "pairs-panel", "Conector RJ45 hembra del panel de salida de pares", pairs.total, "ud", "Uno por acometida, en el registro principal.");
  add("operators", "pairs-pau", "Roseta RJ45 y multiplexor pasivo en el PAU", network.pau, "ud", pairs.users > network.pau ? "La roseta, con un conector por acometida: dos en cada local u oficina. El multiplexor, con una boca por estancia como mínimo." : "El multiplexor, con una boca por estancia como mínimo.");
  const coax = operators.coax;
  if (coax.topology === "star") {
    add("operators", "tba-cable", "Cable coaxial de banda ancha", (coax.usersM + coax.spareM) * margin, "m", `En estrella: ${coax.users + coax.common} acometidas desde el registro principal, ${coax.users} de usuarios y ${coax.common} de zonas comunes. Las de zonas comunes cuentan con la longitud media.`);
  } else {
    add("operators", "tba-trunk", "Cable coaxial de banda ancha, por la vertical", coax.trunkM * margin, "m", "En árbol-rama: un cable hasta el último registro secundario.");
    add("operators", "tba-taps", "Derivador de banda ancha", coax.taps.length, "ud", "Uno en cada registro secundario con usuarios.");
    add("operators", "tba-cable", "Cable coaxial de banda ancha, del registro al PAU", coax.usersM * margin, "m", "Una acometida por usuario.");
  }
  add("operators", "tba-pau", `Distribuidor de ${TBA_PAU_SPLITTER_OUTPUTS} salidas de banda ancha en el PAU`, network.pau, "ud", "Uno por usuario.");
  const fiber = operators.fiber;
  if (fiber.topology === "direct") {
    add("operators", "fiber-cable", `Cable de acometida de ${fiber.fibersPerDrop} fibras`, (fiber.usersM + fiber.spareM) * margin, "m", `${fiber.total} acometidas directas desde el registro principal: ${fiber.users} de usuarios, ${fiber.common} de zonas comunes y ${fiber.total - fiber.users - fiber.common} de reserva. Las que no son de un usuario cuentan con la longitud media.`);
  } else {
    add("operators", "fiber-riser", `Cable multifibra de ${fiber.riserFibers} fibras como mínimo, por la vertical`, fiber.riserM * margin, "m", `${fiber.total} acometidas de ${fiber.fibersPerDrop} fibras, con la reserva.`);
    add("operators", "fiber-boxes", "Caja de segregación de fibra", fiber.boxes, "ud", "Una en cada registro secundario con usuarios.");
    add("operators", "fiber-cable", `Cable de acometida de ${fiber.fibersPerDrop} fibras, del registro al PAU`, fiber.usersM * margin, "m", fiber.users > network.pau ? "Dos acometidas por local u oficina." : "Una acometida por usuario.");
  }
  add("operators", "fiber-panel", "Conector SC/APC del panel de salida óptico", fiber.total * fiber.fibersPerDrop, "ud", `Uno por fibra. En el registro hace falta sitio para ${FIBER_ENTRY_PANEL_FACTOR} veces más en la entrada.`);
  add("operators", "fiber-pau", `Roseta óptica de ${fiber.fibersPerDrop} conectores SC/APC en el PAU`, fiber.users, "ud", fiber.users > network.pau ? "Dos por local u oficina, una por acometida." : "Una por usuario.");

  // ----- Canalizaciones -----
  // De un recinto a otro: la vertical y lo que hay de ella a cada recinto. Si el recinto es único, su tramo cuenta una vez.
  const riserM = shownLength((model.riser?.lengthM ?? 0) + headend.toRiserM + (sameRoom(headend, origin) ? 0 : origin.toRiserM));
  add("conduits", "main", `Tubo de ${MAIN_CONDUIT.diameterMm} mm de la canalización principal`, conduits.main.total * riserM * margin, "m", `${conduits.main.total} tubos de ${round1(riserM)} m, ${sameRoom(headend, origin) && headend.source === "ritu" ? "del recinto único a lo largo de la vertical" : "de un recinto a otro"}.`);
  add("conduits", "registers", "Registro secundario", network.registers, "ud", "Uno en cada planta con usuarios.");
  add("conduits", "pass-registers", `Registro de paso tipo A, de ${sizeText(PASS_REGISTERS.a)}`, conduits.passRegisters, "ud", `En la canalización secundaria, como mínimo: en la derivación a cada usuario si hay ${BRANCH_REGISTER_WAIVER.lessThanPerFloor} o más viviendas por planta, y para no dejar más de ${SECONDARY_CANALIZATION.passRegisterEveryM} m entre dos registros.`);
  // El tubo de la secundaria no va aquí: se mide con las plantas elegidas, junto a las redes interiores.
  add("conduits", "upper-link", `Tubo de ${LINK_CONDUIT.upper.diameterMm} mm de la canalización de enlace superior`, LINK_CONDUIT.upper.conduits * toHeadendM * margin, "m", `${LINK_CONDUIT.upper.conduits} tubos de ${round1(toHeadendM)} m, de las antenas a la cabecera.`);
  if (entry) {
    const linkM = shownLength(entry.linkM);
    const externalM = shownLength(entry.externalM);
    add("conduits", "lower-link", `Tubo de ${LINK_CONDUIT.lower.diameterMm.min} a ${LINK_CONDUIT.lower.diameterMm.max} mm de la canalización de enlace inferior`, conduits.externalConduits * linkM * margin, "m", `${conduits.externalConduits} tubos de ${round1(linkM)} m, de la entrada al recinto${entry.source === "assumed" ? " (entrada supuesta en la fachada más cercana)" : ""}.`);
    add("conduits", "external", `Tubo de ${EXTERNAL_CONDUIT.diameterMm} mm de la canalización externa`, conduits.externalConduits * externalM * margin, "m", `${conduits.externalConduits} tubos de ${round1(externalM)} m, de la arqueta a la fachada${entry.source === "assumed" ? " (arqueta supuesta: mide la distancia real)" : ""}.`);
    add("conduits", "chamber", "Arqueta de entrada", 1, "ud", entry.source === "assumed" ? "Supuesta junto a la fachada más cercana al recinto." : "La dibujada en el plano.");
  }

  return {
    counts: {
      antennas: capture.antennas.length,
      taps,
      tapsByType,
      splitters: network.split ? trunks : 0,
      loads,
      paus: network.pau,
      distributors: distributorsBySize.reduce((sum, item) => sum + item.count, 0),
      distributorsBySize,
      rtvOutlets,
      registers: network.registers,
      mainConduits: conduits.main.total,
    },
    items,
  };
}

const round1 = (value: number): string => formatNumber(value, 1);
