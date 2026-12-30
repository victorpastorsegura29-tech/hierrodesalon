// Reglas que la red de telecomunicaciones de un edificio tiene que cumplir
// siempre, sea cual sea el plano: dos cables a cada PAU, derivadores con
// salidas para todos, cargas en lo que queda libre, cuentas que cuadran y
// ningún número sin valor. Devuelve lo que falla (vacío si todo cuadra).

import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { OPERATOR_DEMAND, RTV_NETWORK } from "@/lib/normativa/ict-rtv";
import { DISTRIBUTOR_OUTPUTS, TAP_OUTPUTS } from "@/lib/planos/teleco-catalogo";
import { networkMaterial } from "@/lib/planos/teleco-material";
import { calculateRtvLevels } from "@/lib/planos/teleco-niveles";
import { telecomProcedure } from "@/lib/planos/teleco-procedimiento";

const finite = (value: number) => Number.isFinite(value);

export function checkNetwork(building: BuildingAnalysis): string[] {
  const problems: string[] = [];
  const fail = (message: string) => {
    if (problems.length < 20) problems.push(`red: ${message}`);
  };
  const telecom = building.telecom;
  const network = telecom.network;
  if (!telecom.building || !telecom.riser) {
    if (network) fail("hay red sin edificio o sin vertical");
    return problems;
  }
  if (!network) {
    fail("el edificio tiene vertical y no tiene red");
    return problems;
  }
  // Tiene que poder guardarse como JSON sin perder nada (los ejemplos de la portada se guardan así).
  // (un número sin valor se guardaría como «null»; lo único que puede faltar de verdad es la entrada).
  if (/null/.test(JSON.stringify({ ...network, entry: network.entry ?? 0 }))) fail("hay números sin valor en la red");

  // ----- Usuarios -----
  const served = telecom.units.filter((unit) => unit.pau && unit.secondary);
  const copies = served.reduce((sum, unit) => sum + unit.copies, 0);
  if (network.pau !== copies) fail(`${network.pau} PAU en la red y ${copies} en las unidades`);
  if (network.users.length !== served.length) fail(`${network.users.length} usuarios y ${served.length} unidades con PAU`);
  if (network.trunks !== RTV_NETWORK.cablesPerPau) fail(`${network.trunks} cables a cada PAU`);
  for (const user of network.users) {
    const unit = served.find((item) => item.unitKey === user.unitKey);
    if (!unit) {
      fail(`usuario ${user.unitKey} sin unidad`);
      continue;
    }
    if (user.copies !== unit.copies || user.levelIds.length !== user.copies || user.feedM.length !== user.copies) fail(`${unit.name}: ${user.levelIds.length} derivadores para ${unit.copies} copias`);
    if (user.distributorOutputs < user.neededOutputs) fail(`${unit.name}: distribuidor de ${user.distributorOutputs} salidas y hacen falta ${user.neededOutputs}`);
    if (user.distributorOutputs <= DISTRIBUTOR_OUTPUTS[DISTRIBUTOR_OUTPUTS.length - 1] && !(DISTRIBUTOR_OUTPUTS as ReadonlyArray<number>).includes(user.distributorOutputs)) fail(`${unit.name}: distribuidor de ${user.distributorOutputs} salidas, que no se fabrica`);
    if (unit.type === "dwelling" && user.neededOutputs < Math.max(unit.rooms ?? 0, RTV_NETWORK.minDwellingOutlets)) fail(`${unit.name}: ${user.neededOutputs} salidas para ${unit.rooms} estancias`);
    if (user.neededOutputs < user.rtvOutlets) fail(`${unit.name}: ${user.rtvOutlets} tomas de RTV y ${user.neededOutputs} salidas`);
    if (!finite(user.dropM) || user.dropM <= 0) fail(`${unit.name}: dispersión de ${user.dropM} m`);
    if (user.feedM.some((value) => !finite(value) || value < user.dropM - 1e-9)) fail(`${unit.name}: acometida más corta que su dispersión`);
    for (const levelId of user.levelIds) {
      const level = network.levels.find((item) => item.id === levelId);
      if (!level || !level.unitKeys.includes(user.unitKey) || level.floorKey !== unit.pau!.floorKey) fail(`${unit.name}: cuelga de un derivador que no es el de su planta`);
    }
  }

  // ----- Derivadores -----
  const used = network.levels.reduce((sum, level) => sum + level.usedOutputs, 0);
  if (used !== network.pau) fail(`los derivadores alimentan ${used} PAU y hay ${network.pau}`);
  for (const level of network.levels) {
    if (level.usedOutputs < 1 || level.usedOutputs !== level.unitKeys.length) fail(`${level.name}: ${level.usedOutputs} salidas usadas y ${level.unitKeys.length} unidades`);
    if (level.tapOutputs < level.usedOutputs) fail(`${level.name}: derivador de ${level.tapOutputs} salidas para ${level.usedOutputs} PAU`);
    if (!(TAP_OUTPUTS as ReadonlyArray<number>).includes(level.tapOutputs)) fail(`${level.name}: derivador de ${level.tapOutputs} salidas, que no se fabrica`);
    if (!finite(level.trunkM) || level.trunkM < 0 || !finite(level.z)) fail(`${level.name}: bajante de ${level.trunkM} m`);
  }
  for (const branch of new Set(network.levels.map((level) => level.branch))) {
    const own = network.levels.filter((level) => level.branch === branch).sort((a, b) => a.order - b.order);
    if (own.some((level, index) => level.order !== index)) fail(`rama ${branch}: orden con huecos`);
    if (own.filter((level) => level.last).length !== 1 || !own[own.length - 1].last) fail(`rama ${branch}: el final de línea no es el último derivador`);
    // Cada derivador está más lejos de la cabecera que el anterior.
    for (let index = 1; index < own.length; index++) {
      const closer = branch === 0 ? own[index].z <= own[index - 1].z + 1e-9 : own[index].z >= own[index - 1].z - 1e-9;
      if (!closer) fail(`rama ${branch}: ${own[index].name} va antes que ${own[index - 1].name}`);
    }
  }
  if (network.split !== new Set(network.levels.map((level) => level.branch)).size > 1) fail("el repartidor de cabecera no cuadra con las ramas");
  const registers = telecom.secondaryRegisters.reduce((sum, register) => sum + (building.floors.find((floor) => floor.key === register.floorKey)?.repeat ?? 0), 0);
  if (network.registers !== registers) fail(`${network.registers} registros secundarios y son ${registers}`);

  // ----- Captación, recintos y entrada -----
  const top = building.floors[building.floors.length - 1];
  if (network.capture.floorKey !== top.key) fail("el mástil no está en la última planta");
  if (!finite(network.capture.cableM) || network.capture.cableM < network.capture.mastM) fail(`cable de antena de ${network.capture.cableM} m`);
  for (const [name, room] of [
    ["cabecera", network.headend],
    ["registros principales", network.origin],
  ] as const) {
    if (!building.floors.some((floor) => floor.key === room.floorKey)) fail(`${name}: en una planta que no existe`);
    if (!finite(room.toRiserM) || room.toRiserM < 0) fail(`${name}: ${room.toRiserM} m hasta la vertical`);
    if (room.source !== "riser" && !telecom.enclosures.some((item) => item.kind === room.source && item.floorKey === room.floorKey)) fail(`${name}: en un recinto que no está dibujado`);
  }
  if (telecom.enclosures.some((item) => item.kind === "rits") && network.headend.source !== "rits") fail("hay RITS y la cabecera no está en él");
  if (telecom.enclosures.some((item) => item.kind === "riti") && network.origin.source !== "riti") fail("hay RITI y los registros principales no están en él");
  if (network.entry && (!finite(network.entry.linkM) || network.entry.linkM < 0 || !finite(network.entry.externalM))) fail("entrada sin medida");

  // ----- Operadores -----
  const { twistedPair, coax, fiber } = network.operators;
  if (network.pau > 0) {
    if (twistedPair.total < twistedPair.users + twistedPair.common) fail("pares: el total con reserva es menor que la demanda");
    // En un edificio sin viviendas, dos acometidas de pares y dos de fibra por local (Anexo II, 3.1.1.a.iii y 3.1.4.a.iii)
    const perPau = telecom.units.some((unit) => unit.type === "dwelling" && unit.pau) ? 1 : 2;
    if (twistedPair.users !== network.pau * perPau || fiber.users !== network.pau * perPau) fail(`operadores: ${twistedPair.users} acometidas de pares y ${fiber.users} de fibra para ${network.pau} PAU`);
    if (twistedPair.total !== Math.ceil((network.pau * perPau + OPERATOR_DEMAND.twistedPair.common) * OPERATOR_DEMAND.twistedPair.spareFactor - 1e-9)) fail("pares: la reserva no es del 20 %");
    if ((coax.topology === "star") !== network.pau <= OPERATOR_DEMAND.coax.starMaxPau) fail("coaxial: la topología no es la del número de PAU");
    if (coax.topology === "tree" && coax.taps.some((tap) => tap.outputs < tap.used)) fail("coaxial: derivador sin salidas para todos");
    if (fiber.total < fiber.users + fiber.common) fail("fibra: el total con reserva es menor que la demanda");
    for (const value of [twistedPair.usersM, twistedPair.spareM, coax.usersM, coax.spareM, coax.trunkM, fiber.usersM, fiber.spareM, fiber.riserM]) if (!finite(value) || value < 0) fail("operadores: metros sin valor");
  }

  // ----- Tubos -----
  if (network.conduits.main.total < 5) fail(`${network.conduits.main.total} tubos en la canalización principal`);
  if (network.conduits.items.length < 8) fail("faltan canalizaciones en la tabla del Anexo III");

  // ----- Niveles -----
  const levels = calculateRtvLevels(telecom);
  if (network.pau > 0 && !levels) fail("hay usuarios y no hay niveles");
  if (levels) {
    if (levels.taps.length !== network.levels.length) fail("no hay un derivador elegido por planta");
    levels.taps.forEach((tap, index) => {
      if (tap.outputs < network.levels[index].usedOutputs) fail(`${network.levels[index].name}: derivador elegido sin salidas para todos`);
    });
    const all = levels.units.flatMap((unit) => unit.outlets);
    if (all.length !== levels.outlets) fail("las tomas de las unidades no suman las del edificio");
    if (all.some((outlet) => !finite(outlet.levelDbuv.low) || !finite(outlet.levelDbuv.high))) fail("toma sin nivel");
    if (Math.abs(levels.window.minDbuv - (RTV_OUTLET_LEVEL_DBUV.min + levels.maxLossDb)) > 1e-9) fail("la ventana de cabecera no sale de la toma más desfavorable");
    if (levels.feasible && levels.status === "no-cumple") fail("hay nivel de cabecera válido y la propuesta deja tomas fuera de margen");
    if (levels.feasible && (levels.headLevelDbuv < levels.window.minDbuv - 1e-9 || levels.headLevelDbuv > levels.window.maxDbuv + 1e-9)) fail("la cabecera propuesta está fuera de su ventana");
    if (levels.worst && levels.best && Math.abs(levels.best.levelDbuv - levels.worst.levelDbuv - levels.spreadDb) > 1e-9) fail("la diferencia entre tomas no es la de sus niveles");
  }

  // ----- Material -----
  const material = networkMaterial(telecom, levels, building.options.plan.marginPercent);
  if (!material) fail("no hay lista de material");
  else {
    const branches = new Set(network.levels.map((level) => level.branch)).size;
    if (material.counts.taps !== network.trunks * network.levels.length) fail(`${material.counts.taps} derivadores para ${network.levels.length} registros`);
    if (material.counts.loads < network.trunks * branches) fail(`${material.counts.loads} cargas: falta cerrar algún final de línea`);
    if (material.counts.paus !== network.pau) fail("los PAU del material no son los de la red");
    if (material.counts.tapsByType.reduce((sum, item) => sum + item.count, 0) !== material.counts.taps) fail("los derivadores por tipo no suman el total");
    if (material.items.some((item) => !finite(item.quantity) || item.quantity <= 0)) fail("partida de material sin cantidad");
    if (new Set(material.items.map((item) => item.id)).size !== material.items.length) fail("partidas de material repetidas");
    // Quien repita la cuenta de una partida de «N tramos de L m» con el margen llega a su cantidad.
    for (const item of material.items) {
      const repeated = /^(\d+) (?:cables|bajantes|tubos) de ([\d.]+,\d) m\b/.exec(item.note);
      if (!repeated) continue;
      const expected = Number(repeated[1]) * Number(repeated[2].replace(/\./g, "").replace(",", ".")) * (1 + building.options.plan.marginPercent / 100);
      if (Math.abs(item.quantity - expected) > 1e-6) fail(`«${item.name}»: ${item.note} no da ${item.quantity} m`);
    }
  }

  // ----- Paso a paso -----
  const floorNames = new Map(building.floors.map((floor) => [floor.key, floor.name]));
  const steps = telecomProcedure(telecom, levels, material, (floorKey) => floorNames.get(floorKey) ?? "");
  if (material && !steps) fail("hay lista de material y no hay paso a paso");
  for (const step of steps ?? []) {
    const texts = [step.title, step.summary, step.reference, ...step.tasks, ...step.figures.flatMap((figure) => [figure.label, figure.value])];
    if (texts.some((text) => text.trim() === "" || /undefined|NaN|Infinity|null|\[object/.test(text))) fail(`paso «${step.id}»: texto con huecos`);
    // Con usuarios, los metros de tubo y de cable de la parte común nunca salen a cero.
    if (network.pau > 0 && ["conduits", "capture", "users", "operators"].includes(step.id)) {
      for (const figure of step.figures) if (figure.value === "0,0 m") fail(`paso «${step.id}»: «${figure.label}» sale a cero`);
    }
  }
  return problems;
}
