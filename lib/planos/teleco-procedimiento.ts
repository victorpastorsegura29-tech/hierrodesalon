// Cómo se monta la ICT de un edificio, paso a paso y en el orden de la obra,
// con las cantidades de este edificio en cada paso.
//
// No calcula nada: ordena lo que ya han dado la red (`teleco-red.ts`), los
// niveles (`teleco-niveles.ts`) y el recuento (`teleco-material.ts`). Lo que
// se dice que hay que hacer sale del reglamento, y cada paso lleva su
// apartado; donde es costumbre del oficio y no norma, se dice.

import { sizeText } from "@/lib/calc/canalizaciones-ict";
import { formatCompact, formatNumber } from "@/lib/formato";
import { SECONDARY_CANALIZATION, RTV_IMPEDANCE_OHM, RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { BRANCH_REGISTER_WAIVER, PASS_REGISTERS, SINGLE_ROOM } from "@/lib/normativa/ict-canalizaciones";
import {
  GUIDE_WIRE,
  MODIFIED_PROJECT,
  TELECOM_EARTH,
  TELECOM_ROOM_LIGHTING_LUX,
  TELECOM_ROOM_PANEL,
  TELECOM_ROOM_SOCKETS,
  WORKS_DIRECTION_ABOVE_DWELLINGS,
} from "@/lib/normativa/ict-ejecucion";
import { BUILDING_FIBER_ATTENUATION } from "@/lib/normativa/ict-fibra";
import { OPERATOR_DEMAND, RTV_CAPTURE, RTV_DTT_OUTLET_QUALITY, RTV_HEADEND, TBA_PAU_SPLITTER_OUTPUTS } from "@/lib/normativa/ict-rtv";
import type { TelecomModel } from "./teleco";
import type { NetworkMaterial } from "./teleco-material";
import type { RtvLevels } from "./teleco-niveles";
import { shownLength } from "./teleco-red";

export interface ProcedureFigure {
  label: string;
  value: string;
}

export interface ProcedureStep {
  id: string;
  title: string;
  /** Qué se hace en este paso, en una línea. */
  summary: string;
  /** Lo que hay que hacer, en orden. */
  tasks: string[];
  /** Cantidades de este edificio para el paso. */
  figures: ProcedureFigure[];
  /** Dónde lo dice la norma. */
  reference: string;
}

const meters = (value: number): string => `${formatNumber(value, 1)} m`;
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/**
 * Pasos para montar la ICT del edificio. `null` si el edificio no tiene red
 * (una vivienda suelta o un plano sin vertical).
 */
export function telecomProcedure(model: TelecomModel, levels: RtvLevels | null, material: NetworkMaterial | null, floorName: (floorKey: string) => string): ProcedureStep[] | null {
  const network = model.network;
  if (!network || !material) return null;
  const { capture, headend, origin, operators, conduits, entry } = network;
  const counts = material.counts;
  const item = (id: string) => conduits.items.find((entryItem) => entryItem.id === id);
  const quantity = (id: string) => material.items.find((entryItem) => entryItem.id === id)?.quantity ?? 0;
  const steps: ProcedureStep[] = [];

  // Recintos: los dibujados, o lo que se ha supuesto.
  const single = headend.source === "ritu" || origin.source === "ritu";
  const upperName = headend.source === "rits" ? "recinto superior (RITS)" : headend.source === "ritu" ? "recinto único (RITU)" : "recinto superior";
  const lowerName = origin.source === "riti" ? "recinto inferior (RITI)" : origin.source === "ritu" ? "recinto único (RITU)" : "recinto inferior";
  const roomsText = single
    ? `Recinto único en ${floorName(origin.floorKey)}`
    : `${headend.source === "riser" ? "Superior sin dibujar (se supone en lo alto de la vertical)" : `Superior en ${floorName(headend.floorKey)}`}; ${
        origin.source === "riser" ? "inferior sin dibujar (se supone al pie de la vertical)" : `inferior en ${floorName(origin.floorKey)}`
      }`;
  const dwellings = model.units.filter((unit) => unit.type === "dwelling" && unit.pau).reduce((sum, unit) => sum + unit.copies, 0);

  // ----- 1. Proyecto y replanteo -----
  steps.push({
    id: "project",
    title: "Antes de empezar: proyecto y acta de replanteo",
    summary: "La ICT se ejecuta siguiendo su proyecto técnico. Lo que sale de este plano sirve para preparar la obra y el pedido.",
    tasks: [
      "Pide a la propiedad una copia del proyecto técnico de la ICT y del acta de replanteo: te las tiene que entregar, y la instalación se hace con sujeción a ellas.",
      "Compara el proyecto con lo que sale aquí (usuarios, registros, tubos y derivadores). Si no coinciden, manda el proyecto, y la diferencia se le consulta a quien lo firma.",
      `Si en la obra el número de usuarios cambia más de un ${MODIFIED_PROJECT.pauChangePercent} %, cambia el número de recintos o se añaden servicios, hace falta un proyecto modificado. Los cambios menores van como anexo.`,
    ],
    figures: [
      { label: "Usuarios (PAU)", value: String(network.pau) },
      { label: "Registros secundarios", value: String(network.registers) },
      { label: "Recintos", value: roomsText },
    ],
    reference: "Orden ITC/1644/2011, art. 6, apdos. 2 y 3",
  });

  // ----- 2. Canalizaciones -----
  const guide = `Deja hilo guía en todos los tubos, también en los de reserva: alambre de acero galvanizado de ${GUIDE_WIRE.steelMm} mm o cuerda plástica de ${GUIDE_WIRE.ropeMm} mm, que sobresalga ${GUIDE_WIRE.overhangMm} mm por cada extremo. En los tubos que ya llevan cables, la guía tiene que ser de plástico, nunca metálica.`;
  const conduitTasks: string[] = [];
  const entryItem = item("entry");
  if (entryItem) {
    conduitTasks.push(
      `Arqueta de entrada de ${entryItem.minimum}, en el exterior${entry === null ? ". No se ha podido situar en este plano: su sitio lo fija el proyecto, y en la lista de material faltan la arqueta y los tubos de entrada" : entry.source === "drawn" ? ", donde la dibuja el plano" : ". Aquí se ha supuesto frente a la fachada más cercana al recinto: su sitio lo fija el proyecto"}.`,
    );
  }
  const external = item("external");
  const link = item("link");
  if (external && link) conduitTasks.push(`Canalización externa: ${external.minimum}, de la arqueta a la entrada del edificio. De ahí al ${lowerName}, la de enlace inferior: ${link.minimum}.`);
  const upperLink = item("upperLink");
  if (upperLink) conduitTasks.push(`Canalización de enlace superior: ${upperLink.minimum}, de la cubierta al ${upperName}.`);
  const main = item("main");
  const register = item("secondaryRegister");
  if (main && register) {
    conduitTasks.push(
      single
        ? `Canalización principal: ${main.minimum} desde el recinto, por el registro secundario de cada planta (${plural(network.registers, "registro", "registros")} de ${register.minimum}).`
        : `Canalización principal: ${main.minimum} de un recinto al otro, por el registro secundario de cada planta (${plural(network.registers, "registro", "registros")} de ${register.minimum}).`,
    );
  }
  const dwelling = item("dwelling");
  const termination = item("termination");
  const secondary = item("secondary");
  if (dwelling && termination) {
    const last = `${dwelling.minimum} hasta el registro de terminación de red de cada usuario, de ${termination.minimum}`;
    conduitTasks.push(
      conduits.branchRegister && secondary
        ? `Canalización secundaria: en el tramo común de cada planta, ${secondary.minimum}. En la derivación a cada usuario, un registro de paso tipo A (${sizeText(PASS_REGISTERS.a)}), y de él ${last}. Entre dos registros no puede haber más de ${SECONDARY_CANALIZATION.passRegisterEveryM} m. A quien esté a menos de esa distancia, en edificios de menos de ${BRANCH_REGISTER_WAIVER.lessThanPerFloor} viviendas por planta, los tubos le pueden llegar directos.`
        : `Canalización secundaria: ${last}.`,
    );
  }
  conduitTasks.push(guide);
  steps.push({
    id: "conduits",
    title: "Canalizaciones y registros, con la obra",
    summary: "De la arqueta de entrada a cada vivienda: tubos, registros y recintos, antes de tender ningún cable.",
    tasks: conduitTasks,
    figures: [
      { label: "Tubos de la canalización principal", value: String(conduits.main.total) },
      { label: "Tubo de la principal, con margen", value: quantity("main") > 0 ? meters(quantity("main")) : "Sin medir: los recintos se han supuesto junto al registro" },
      { label: "Tubo de la secundaria, con margen", value: meters(model.totals.secondaryConduitOrderM) },
    ],
    reference: "RD 346/2011, Anexo III, apdos. 5 y 6.2.1",
  });

  // ----- 3. Recintos -----
  const panel = TELECOM_ROOM_PANEL;
  // Con un recinto único, sus medidas son las del RITU si el edificio lo admite y las del ampliado (RITU-A) si no.
  const doubleRooms = item("rooms");
  const singleRoom = item("singleRoom");
  const extendedRoom = item("extendedRoom");
  const roomSizes = !single
    ? doubleRooms && `Medidas mínimas de los recintos: ${doubleRooms.minimum} (alto, ancho y fondo).`
    : singleRoom
      ? `Medidas mínimas del recinto único: ${singleRoom.minimum} (alto, ancho y fondo).`
      : extendedRoom
        ? `Este edificio pasa de lo que admite un recinto único normal (${SINGLE_ROOM.flats.maxFloors - 1} alturas y planta baja y ${SINGLE_ROOM.flats.maxPau} usuarios): tiene que ser ampliado (RITU-A), de ${extendedRoom.minimum} como mínimo (alto, ancho y fondo).`
        : doubleRooms && `Con ${network.pau} usuarios el reglamento no admite un recinto único: hacen falta el inferior y el superior, de ${doubleRooms.minimum} como mínimo (alto, ancho y fondo).`;
  const supply = item("supply");
  steps.push({
    id: "rooms",
    title: "Recintos: cuadro, enchufes, luz y tierra",
    summary: "Cada recinto se deja con su cuadro eléctrico, sus enchufes, su alumbrado y su tierra antes de montar los equipos.",
    tasks: [
      ...(roomSizes ? [roomSizes] : []),
      ...(supply ? [`Una línea directa del cuadro de servicios generales a cada recinto: ${supply.minimum}.`] : []),
      `Cuadro de protección junto a la puerta, con sitio para ampliarlo un ${panel.sparePercent} %: interruptor general de ${panel.mainBreakerA} A, diferencial de ${panel.rcd.ratedA} A y ${panel.rcd.sensitivityMa} mA, magnetotérmico de ${panel.lightingBreakerA} A para el alumbrado y de ${panel.socketsBreakerA} A para los enchufes. En el recinto de la cabecera, otro de ${panel.headendBreakerA} A para ella.`,
      `${TELECOM_ROOM_SOCKETS.count === 2 ? "Dos" : TELECOM_ROOM_SOCKETS.count} bases de enchufe de ${TELECOM_ROOM_SOCKETS.ratedA} A con toma de tierra en cada recinto, con cable de 2 × ${formatCompact(TELECOM_ROOM_SOCKETS.sectionMm2)} mm² + T, y las que pida la cabecera.`,
      `Alumbrado de ${TELECOM_ROOM_LIGHTING_LUX} lux de media y un alumbrado de emergencia.`,
      `Anillo de tierra de cobre de ${TELECOM_EARTH.ringSectionMm2} mm² como mínimo, con una barra colectora unida a la tierra general del edificio (en los armarios modulares basta la barra). La tierra del edificio no debe pasar de ${TELECOM_EARTH.maxResistanceOhm} Ω.`,
    ],
    figures: [{ label: "Recintos", value: roomsText }],
    reference: "RD 346/2011, Anexo III, apdos. 5.5 y 7.1",
  });

  // ----- 4. Captación -----
  steps.push({
    id: "capture",
    title: "Captación: mástil y antenas en la cubierta",
    summary: "Las antenas van en lo más alto, lejos de obstáculos, y bajan con un cable cada una hasta la cabecera.",
    tasks: [
      `Fija el mástil a un elemento de fábrica resistente y accesible, lejos de chimeneas${capture.source === "drawn" ? ", donde lo dibuja el plano" : ". Aquí se ha supuesto junto al recinto de la cabecera, para que los cables sean cortos"}. Hasta ${RTV_CAPTURE.maxMastM} m vale un mástil; por encima, torreta.`,
      `Distancias: ${RTV_CAPTURE.minObstacleDistanceM} m como mínimo al obstáculo o mástil más cercano y ${formatCompact(RTV_CAPTURE.powerLineMastLengths)} veces la longitud del mástil a las líneas eléctricas.`,
      `El conjunto debe aguantar un viento de ${capture.windKmh} km/h: queda a unos ${formatNumber(capture.heightAboveGroundM, 0)} m del suelo (${RTV_CAPTURE.wind.belowKmh} km/h hasta ${RTV_CAPTURE.wind.heightM} m de altura y ${RTV_CAPTURE.wind.aboveKmh} km/h por encima).${
        capture.roofLevel ? ` Se cuenta con que va en lo alto de lo construido en la cubierta; a ras de cubierta serían unos ${formatNumber(capture.roofLevel.heightAboveGroundM, 0)} m y ${capture.roofLevel.windKmh} km/h.` : ""
      }`,
      `Une el mástil a la toma de tierra del edificio por el camino más corto, con cable de ${RTV_CAPTURE.earthSectionMm2} mm² como mínimo.`,
      `Baja un cable coaxial de intemperie por antena hasta la cabecera${capture.viaRiser ? ", por la vertical" : ""}: ${plural(capture.antennas.length, "cable", "cables")} de unos ${meters(shownLength(capture.cableM))}.`,
      `Deja sitio libre y accesible en la cubierta para ${plural(capture.satelliteReserve, "antena parabólica", "antenas parabólicas")}, aunque no se monten ahora.`,
    ],
    figures: [
      { label: "Antenas", value: `${capture.antennas.length} (TDT, FM y radio digital)` },
      { label: "Mástil supuesto", value: `${formatCompact(capture.mastM)} m` },
      { label: "Cable de intemperie, con margen", value: meters(quantity("capture-cable")) },
    ],
    reference: "RD 346/2011, Anexo I, apdos. 3.6 y 4.2.1",
  });

  // ----- 5. Cabecera -----
  // Las dibujadas y, en la unidad que no tiene ninguna, las que necesita
  const served = network.users.reduce((sum, user) => sum + (user.rtvOutlets > 0 ? user.rtvOutlets : user.neededOutputs) * user.copies, 0);
  const headTasks = [
    `Monta el equipo de cabecera en el ${upperName}, con ${plural(network.trunks, "salida", "salidas")}: una por bajante. En cada salida, la mezcla para añadir más adelante la señal de un satélite.`,
    served < RTV_HEADEND.broadbandBelowOutlets
      ? `Con ${plural(served, "toma", "tomas")} se admite una central amplificadora de banda ancha (el reglamento la limita, en general, a menos de ${RTV_HEADEND.broadbandBelowOutlets} tomas).`
      : `Con ${served} tomas, una central de banda ancha solo vale si garantiza menos de ${RTV_HEADEND.maxChannelDifferenceDb} dB entre canales: en general el reglamento la limita a menos de ${RTV_HEADEND.broadbandBelowOutlets} tomas. Lo habitual es una cabecera de amplificadores monocanal.`,
    `Iguala los canales: a la salida de la cabecera no puede haber más de ${RTV_HEADEND.maxChannelDifferenceDb} dB entre canales de la misma naturaleza.`,
  ];
  /** Nivel puesto a mano que deja tomas fuera de margen o pasa del máximo de la norma. */
  const wrongHead = levels !== null && levels.feasible && !levels.headAuto && (levels.headLevelDbuv < levels.window.minDbuv - 0.05 || levels.headLevelDbuv > levels.window.maxDbuv + 0.05);
  if (levels) {
    headTasks.push(
      wrongHead
        ? `No ajustes la salida a los ${formatCompact(levels.headLevelDbuv, 1)} dBµV que has puesto: ${levels.status === "no-cumple" ? "hay tomas que quedan fuera de margen" : "pasa del máximo que admite el reglamento"}. Con los derivadores elegidos tiene que estar entre ${formatNumber(levels.window.minDbuv, 1)} y ${formatNumber(levels.window.maxDbuv, 1)} dBµV en los canales de TDT; el máximo que admite el reglamento en digital es de ${RTV_HEADEND.maxOutputDbuv.digital} dBµV.`
        : levels.feasible
        ? `Ajusta la salida a unos ${formatCompact(levels.headLevelDbuv, 1)} dBµV en los canales de TDT. Con los derivadores elegidos vale cualquier nivel entre ${formatNumber(levels.window.minDbuv, 1)} y ${formatNumber(levels.window.maxDbuv, 1)} dBµV; el máximo que admite el reglamento en digital es de ${RTV_HEADEND.maxOutputDbuv.digital} dBµV.`
        : "Con los valores de catálogo de los ajustes no hay un nivel de salida que deje todas las tomas dentro de margen: revisa los derivadores o reparte la red antes de montar.",
    );
  }
  if (network.split) headTasks.push("La cabecera no está en lo más alto: cada bajante lleva un repartidor de 2 salidas, con una rama para las plantas de encima y otra para su planta y las de debajo.");
  steps.push({
    id: "headend",
    title: headend.source === "ritu" ? "Cabecera, en el recinto único" : "Cabecera, en el recinto superior",
    summary: "La cabecera amplifica, iguala y mezcla, y entrega la misma señal a las dos bajantes.",
    tasks: headTasks,
    figures: [
      ...(levels ? [{ label: levels.headAuto ? "Nivel de salida propuesto" : "Nivel de salida que has puesto", value: `${formatCompact(levels.headLevelDbuv, 1)} dBµV${wrongHead ? " (no vale)" : ""}` }] : []),
      { label: "Tomas de RTV que alimenta", value: String(served) },
      ...(network.split ? [{ label: "Repartidores de 2 salidas", value: String(counts.splitters) }] : []),
    ],
    reference: "RD 346/2011, Anexo I, apdos. 3.2 y 4.3",
  });

  // ----- 6. Bajantes y derivadores -----
  const trunkM = shownLength(network.levels.reduce((sum, level) => sum + level.trunkM, 0));
  steps.push({
    id: "distribution",
    title: "Bajantes y derivadores, planta a planta",
    summary: "Dos cables iguales recorren la vertical; en cada registro secundario, un derivador por cable reparte a los usuarios de la planta.",
    tasks: [
      `Tiende las ${network.trunks} bajantes desde la cabecera, de registro en registro: ${meters(trunkM)} cada una${network.split ? " (sumando las dos ramas)" : ""}.`,
      `En cada registro secundario con usuarios, un derivador por bajante, del tipo de la lista de abajo${levels ? ": cerca de la cabecera, los de más pérdida de derivación; lejos, los de menos, para que las tomas queden parejas" : ""}.`,
      `Cierra con una carga de ${RTV_IMPEDANCE_OHM} Ω cada salida de derivador que quede libre y la salida de paso del último derivador de cada bajante, para que la red mantenga sus ${RTV_IMPEDANCE_OHM} Ω.`,
      "Marca cada cable en cada registro (bajante 1 o 2 y vivienda a la que va): quien venga detrás lo agradecerá.",
    ],
    figures: [
      ...network.levels.map((level, index) => {
        const tap = levels?.taps[index];
        const outputs = tap?.outputs ?? level.tapOutputs;
        return {
          label: level.part > 0 ? `${level.name} (${level.part + 1}.º derivador)` : level.name,
          value: `${network.trunks} de ${outputs} salidas${tap ? ` y ${formatCompact(tap.tapDb, 1)} dB` : ""} · ${plural(level.usedOutputs, "usuario", "usuarios")}`,
        };
      }),
      { label: "Derivadores en total", value: String(counts.taps) },
      { label: `Cargas de ${RTV_IMPEDANCE_OHM} Ω en total`, value: String(counts.loads) },
    ],
    reference: "RD 346/2011, Anexo I, apdos. 3.3 y 4.4.1",
  });

  // ----- 7. Dispersión y PAU -----
  const distributorText = counts.distributorsBySize.map((size) => `${size.count} de ${size.outputs} salidas`).join(", ");
  steps.push({
    id: "users",
    title: "Dispersión y PAU de cada usuario",
    summary: "Del registro de la planta salen dos cables a cada usuario. En su PAU elige uno y, en las viviendas, un distribuidor lo reparte a las estancias.",
    tasks: [
      `Lleva ${network.trunks} cables coaxiales del registro secundario al registro de terminación de red de cada usuario: uno de cada derivador.`,
      "Monta el PAU dentro de la vivienda o local: tiene que dejar elegir cuál de los dos cables se usa.",
      counts.distributors > 0
        ? `En las viviendas, un distribuidor con una salida por estancia, sin contar baños ni trasteros (${distributorText}). Las salidas que queden libres se cierran con carga de ${RTV_IMPEDANCE_OHM} Ω.`
        : "En los locales y oficinas con una sola toma, el PAU va sin distribuidor.",
    ],
    figures: [
      { label: "PAU", value: String(counts.paus) },
      { label: "Distribuidores", value: counts.distributors > 0 ? `${counts.distributors} (${distributorText})` : "Ninguno" },
      { label: "Cable de dispersión de RTV, con margen", value: meters(quantity("drop-cable")) },
    ],
    reference: "RD 346/2011, Anexo I, apdos. 2.3.4, 3.3 y 3.4",
  });

  // ----- 8. Redes de los operadores -----
  const pairs = operators.twistedPair;
  const coax = operators.coax;
  const fiber = operators.fiber;
  steps.push({
    id: "operators",
    title: "Redes de los operadores: pares, coaxial y fibra",
    summary: `Suben desde los registros principales del ${lowerName} hasta el PAU de cada usuario.`,
    tasks: [
      `Pares trenzados: ${plural(pairs.total, "acometida", "acometidas")} de cable de categoría 6 o superior, en estrella desde el registro principal (${pairs.users} de usuarios, ${pairs.common} de zonas comunes y el resto de reserva). Cada una termina en un conector RJ45 del panel y, en el PAU, en una roseta con su multiplexor pasivo.`,
      pairs.longestM > OPERATOR_DEMAND.twistedPair.maxLengthM
        ? `La acometida de pares más larga sale de unos ${formatNumber(pairs.longestM, 0)} m, más de los ${OPERATOR_DEMAND.twistedPair.maxLengthM} m que toma el reglamento como referencia: consulta la solución con el proyectista.`
        : `La acometida de pares más larga sale de unos ${formatNumber(pairs.longestM, 0)} m, por debajo de los ${OPERATOR_DEMAND.twistedPair.maxLengthM} m que toma el reglamento como referencia.`,
      coax.topology === "star"
        ? `Coaxial de banda ancha: en estrella, un cable del registro principal a cada PAU (hasta ${OPERATOR_DEMAND.coax.starMaxPau} usuarios se hace así), terminado en el PAU en un distribuidor de ${TBA_PAU_SPLITTER_OUTPUTS} salidas.`
        : `Coaxial de banda ancha: en árbol-rama (más de ${OPERATOR_DEMAND.coax.starMaxPau} usuarios), con un cable por la vertical y un derivador en cada registro secundario (${coax.taps.length}); de él, un cable a cada PAU.`,
      fiber.topology === "direct"
        ? `Fibra óptica: ${plural(fiber.total, "acometida", "acometidas")} de ${fiber.fibersPerDrop} fibras, directas del registro principal a cada PAU, con conectores SC/APC en los dos extremos.`
        : `Fibra óptica: un cable multifibra de ${fiber.riserFibers} fibras como mínimo por la vertical y una caja de segregación en cada registro secundario (${fiber.boxes}); de ella, una acometida de ${fiber.fibersPerDrop} fibras a cada PAU.`,
      "Las acometidas de reserva se dejan en bucle en los registros secundarios, con largo para llegar al PAU más alejado de su planta. Las de zonas comunes van donde diga el proyecto.",
    ],
    figures: [
      { label: "Acometidas de pares", value: String(pairs.total) },
      { label: "Cable de pares, con margen", value: meters(quantity("pairs-cable")) },
      { label: "Coaxial de banda ancha, con margen", value: meters(quantity("tba-cable") + quantity("tba-trunk")) },
      { label: "Fibra, con margen", value: meters(quantity("fiber-cable") + quantity("fiber-riser")) },
    ],
    reference: "RD 346/2011, Anexo II, apdos. 2.5 y 3",
  });

  // ----- 9. Red interior -----
  const totals = model.totals;
  steps.push({
    id: "interior",
    title: "Red interior de cada vivienda, local y oficina",
    summary: "Dentro de cada unidad, todo sale del PAU en estrella: un tubo y un cable a cada toma.",
    tasks: [
      "De cada salida del distribuidor de RTV, un cable coaxial a su toma, sin empalmes ni tomas en serie.",
      "De cada boca del multiplexor de pares, un cable de categoría 6 o superior a su toma RJ45.",
      "Comprueba que cada vivienda llega a los mínimos de tomas del reglamento: la tabla de redes interiores dice cuáles faltan.",
    ],
    figures: [
      { label: "Tomas dibujadas", value: String(totals.outlets) },
      { label: served === counts.rtvOutlets ? "Tomas de RTV" : "Tomas de RTV dibujadas", value: String(counts.rtvOutlets) },
      { label: "Tubo de la red interior, con margen", value: meters(totals.interiorConduitOrderM) },
    ],
    reference: "RD 346/2011, Anexo I, apdo. 3.5, y Anexo II, apdo. 3.5",
  });

  // ----- 10. Medidas -----
  const quality = RTV_DTT_OUTLET_QUALITY;
  const range = RTV_OUTLET_LEVEL_DBUV;
  steps.push({
    id: "tests",
    title: "Medidas y protocolo de pruebas",
    summary: "Con todo montado se mide, y lo medido se apunta en el protocolo de pruebas que acompaña al boletín.",
    tasks: [
      levels?.worst && levels.best
        ? `Mide la TDT en la toma más desfavorable y en la más favorable: aquí salen ${levels.worst.outlet.roomName} de ${unitName(model, levels.worst.outlet.unitKey)} (unos ${formatNumber(levels.worst.levelDbuv, 1)} dBµV) y ${levels.best.outlet.roomName} de ${unitName(model, levels.best.outlet.unitKey)} (unos ${formatNumber(levels.best.levelDbuv, 1)} dBµV). Tienen que estar entre ${range.min} y ${range.max} dBµV.`
        : `Mide la TDT en la toma más desfavorable y en la más favorable: tienen que estar entre ${range.min} y ${range.max} dBµV.`,
      `Calidad de la TDT en la toma: MER de ${quality.minMerDb} dB como mínimo (${quality.minMerDvbT2Db} dB en DVB-T2) y relación portadora/ruido de ${quality.minCnDb} dB o más.`,
      `Fibra: la atenuación del registro principal a la roseta de cada PAU no puede pasar de ${formatCompact(BUILDING_FIBER_ATTENUATION.maxDb)} dB, y se recomienda que no pase de ${formatCompact(BUILDING_FIBER_ATTENUATION.recommendedDb)} dB.`,
      "Pares trenzados: certifica cada enlace, del panel del registro principal a la roseta del PAU y de ahí a las tomas.",
      `Tierra: comprueba la continuidad del mástil y de los recintos, y que la tierra del edificio no pasa de ${TELECOM_EARTH.maxResistanceOhm} Ω.`,
    ],
    figures: levels
      ? [
          { label: "Tomas calculadas", value: String(levels.outlets) },
          { label: "Diferencia entre la mejor y la peor", value: `${formatNumber(levels.spreadDb, 1)} dB` },
        ]
      : [],
    reference: "RD 346/2011, Anexo I, apdo. 4.5; Anexo II, apdo. 6.6.2; Orden ITC/1644/2011, anexo V",
  });

  // ----- 11. Papeles -----
  const direction =
    dwellings > WORKS_DIRECTION_ABOVE_DWELLINGS
      ? `Con ${dwellings} viviendas la dirección de obra es obligatoria (más de ${WORKS_DIRECTION_ABOVE_DWELLINGS}): el director de obra firma el certificado de fin de obra y supervisa tu protocolo de pruebas.`
      : dwellings === 0
        ? "En un edificio de uso no residencial la dirección de obra es obligatoria: el director de obra firma el certificado de fin de obra y supervisa tu protocolo de pruebas."
        : `Con ${plural(dwellings, "vivienda", "viviendas")} la dirección de obra no es obligatoria por tamaño (lo es con más de ${WORKS_DIRECTION_ABOVE_DWELLINGS}), pero sí si la red de distribución lleva elementos activos o si el proyecto incluye Hogar Digital. Sin director de obra, el protocolo de pruebas va unido a tu boletín.`;
  steps.push({
    id: "paperwork",
    title: "Papeles del final de la obra",
    summary: "La empresa instaladora firma el boletín y el protocolo de pruebas; la propiedad los presenta.",
    tasks: [
      "Rellena y firma el boletín de instalación y el protocolo de pruebas, y entrégalos a la propiedad. Solo puede firmarlos una empresa inscrita en el Registro de empresas instaladoras de telecomunicación.",
      direction,
      "Si hubo cambios menores sobre el proyecto, el anexo que los recoge acompaña al boletín (o al certificado de fin de obra, si hay director).",
      "La propiedad presenta el boletín, el protocolo y, si lo hay, el certificado por la sede electrónica del ministerio; la copia sellada hace falta para la licencia de primera ocupación.",
      "Entrega a la propiedad el manual de usuario de la instalación (si hay director de obra, lo entrega él).",
    ],
    figures: [{ label: "Viviendas del edificio", value: String(dwellings) }],
    reference: "Orden ITC/1644/2011, arts. 6 y 7",
  });

  return steps;
}

function unitName(model: TelecomModel, unitKey: string): string {
  return model.units.find((unit) => unit.unitKey === unitKey)?.name ?? "su unidad";
}

/** El procedimiento como texto, para copiarlo o llevarlo a la obra. */
export function procedureText(steps: ProcedureStep[]): string {
  const lines: string[] = [];
  steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.title}`, step.summary);
    for (const task of step.tasks) lines.push(`  - ${task}`);
    for (const figure of step.figures) lines.push(`  · ${figure.label}: ${figure.value}`);
    lines.push(`  (${step.reference})`, "");
  });
  return lines.join("\n").trimEnd();
}
