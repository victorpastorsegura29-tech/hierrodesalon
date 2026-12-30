// Red de telecomunicaciones de un edificio: de las antenas al RITI.
//
// El edificio de ejemplo se cuenta a mano, con el plano delante: planta baja
// con una oficina y dos locales, dos plantas de pisos (la segunda con una
// oficina) y un ático. Recinto inferior en la baja y superior en el ático.

import { describe, expect, it } from "vitest";
import { calculateSignalLevels, type SignalLevelsInput } from "@/lib/calc/niveles-senal";
import { RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { RTV_HEADEND } from "@/lib/normativa/ict-rtv";
import { parseDxf } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { classifyBuildingSymbol, classifyTelecomSymbol } from "@/lib/planos/simbolos-edificio";
import { PAU_DISTRIBUTOR_LOSS_DB, TAP_CATALOG, commercialSize, pauLossDb, tapsWithOutputs } from "@/lib/planos/teleco-catalogo";
import { networkMaterial } from "@/lib/planos/teleco-material";
import { DEFAULT_RTV_SETTINGS, calculateRtvLevels, outletPath, settingsForAnotherBuilding, type RtvSettings } from "@/lib/planos/teleco-niveles";
import { telecomProcedure } from "@/lib/planos/teleco-procedimiento";
import { EQUIPMENT_HEIGHT_M, sameRoom, shownLength } from "@/lib/planos/teleco-red";
import { checkBuilding } from "./comprobar-edificio";
import { checkNetwork } from "./comprobar-red";
import { randomBuilding } from "./edificio-aleatorio";

const example = (): BuildingAnalysis => {
  const block = EXAMPLE_BUILDINGS[0];
  return analyzeBuilding([{ name: block.fileName, source: parseDxf(exampleBuildingDxf(block)) }]);
};

describe("red del edificio de ejemplo, contada a mano", () => {
  const building = example();
  const network = building.telecom.network!;

  it("cumple todas las reglas de la red", () => {
    expect(checkNetwork(building)).toEqual([]);
  });

  it("la medición de las redes interiores no cambia", () => {
    const totals = building.telecom.totals;
    expect(totals.outlets).toBe(113);
    expect(totals.paus).toBe(10);
    expect(totals.cablesOrderM.utp).toBeCloseTo(712.8, 1);
    expect(totals.cablesOrderM.coax).toBeCloseTo(611.0, 1);
    expect(totals.cablesOrderM.fiber).toBeCloseTo(61.7, 1);
    expect(totals.interiorConduitOrderM).toBeCloseTo(1429.0, 1);
    expect(totals.secondaryConduitOrderM).toBeCloseTo(444.4, 1);
    expect(totals.principalM).toBeCloseTo(9, 6);
  });

  it("cabecera en el recinto superior y registros principales en el inferior", () => {
    expect(network.headend.source).toBe("rits");
    expect(building.floors.find((floor) => floor.key === network.headend.floorKey)?.name).toBe("Ático");
    expect(network.origin.source).toBe("riti");
    expect(building.floors.find((floor) => floor.key === network.origin.floorKey)?.name).toBe("Planta baja");
    expect(network.split).toBe(false);
  });

  it("mástil en la cubierta, sobre la última planta, con tres antenas y sitio para dos parabólicas", () => {
    expect(network.capture.floorKey).toBe(building.floors[3].key);
    expect(network.capture.source).toBe("assumed");
    expect(network.capture.roofZ).toBeCloseTo(12, 6);
    expect(network.capture.antennas).toEqual(["uhf", "fm", "dab"]);
    expect(network.capture.satelliteReserve).toBe(2);
    // A 15 m del suelo: 130 km/h (Anexo I, apdo. 4.2.1).
    expect(network.capture.heightAboveGroundM).toBeCloseTo(15, 6);
    expect(network.capture.windKmh).toBe(130);
    // El mástil se fija a un muro, a menos de 3 m de la cabecera.
    const head = network.headend.position;
    expect(Math.hypot(network.capture.position.x - head.x, network.capture.position.y - head.y)).toBeLessThan(3);
  });

  it("un derivador por bajante en cada planta, del ático a la baja", () => {
    expect(network.trunks).toBe(2);
    expect(network.registers).toBe(4);
    expect(network.levels.map((level) => level.name)).toEqual(["Ático", "Planta 2ª", "Planta 1ª", "Planta baja"]);
    expect(network.levels.map((level) => level.usedOutputs)).toEqual([1, 3, 3, 3]);
    expect(network.levels.map((level) => level.tapOutputs)).toEqual([2, 4, 4, 4]);
    expect(network.levels.map((level) => level.last)).toEqual([false, false, false, true]);
    // Entre plantas, los 3 m de suelo a suelo.
    expect(network.levels.slice(1).map((level) => level.trunkM)).toEqual([3, 3, 3]);
    // Del recinto superior a la vertical, por el rellano, y hasta su registro.
    expect(network.levels[0].trunkM).toBeCloseTo(1 + network.headend.toRiserM, 6);
  });

  it("diez PAU: seis viviendas con distribuidor y cuatro locales u oficinas con una toma", () => {
    expect(network.pau).toBe(10);
    const byName = new Map(network.users.map((user) => [building.telecom.units.find((unit) => unit.unitKey === user.unitKey)!.name, user]));
    expect(byName.get("Vivienda 1ºC")?.distributorOutputs).toBe(5);
    expect(byName.get("Vivienda 1ºA")?.distributorOutputs).toBe(4);
    expect(byName.get("Vivienda 1ºB")?.distributorOutputs).toBe(4);
    expect(byName.get("Vivienda 2ºC")?.distributorOutputs).toBe(5);
    expect(byName.get("Vivienda 2ºA")?.distributorOutputs).toBe(4);
    expect(byName.get("Ático")?.distributorOutputs).toBe(5);
    for (const name of ["Oficina Bajo", "Local 1", "Local 2", "Oficina 2ºB"]) expect(byName.get(name)?.distributorOutputs).toBe(1);
  });

  it("redes de los operadores: demanda con la reserva del 20 % y coaxial en estrella", () => {
    const { twistedPair, coax, fiber } = network.operators;
    // 10 usuarios + 2 de zonas comunes = 12; × 1,2 = 14,4 → 15.
    expect(twistedPair).toMatchObject({ users: 10, common: 2, total: 15 });
    expect(coax).toMatchObject({ topology: "star", users: 10, common: 2, taps: [] });
    expect(fiber).toMatchObject({ topology: "direct", users: 10, common: 2, total: 15, fibersPerDrop: 2 });
    // Cada acometida mide lo que sube hasta su planta más su dispersión.
    const user = network.users.find((item) => item.levelIds[0] === "0.2#0.0")!;
    expect(user.feedM[0]).toBeCloseTo(1 + 6 + user.dropM, 6);
  });

  it("tubos del Anexo III para diez usuarios", () => {
    expect(network.conduits).toMatchObject({ pau: 10, pauPerFloor: 3, floors: 4, externalConduits: 4 });
    expect(network.conduits.main).toEqual({ rtv: 1, pairs: 1, coax: 1, fiber: 1, spare: 1, total: 5 });
    expect(network.conduits.items.map((item) => item.id)).toEqual(expect.arrayContaining(["entry", "external", "link", "upperLink", "rooms", "main", "secondaryRegister", "secondary", "dwelling", "termination", "user"]));
  });

  it("la entrada se supone en la fachada más cercana al recinto inferior", () => {
    expect(network.entry).not.toBeNull();
    expect(network.entry!.source).toBe("assumed");
    expect(network.entry!.floorKey).toBe(network.origin.floorKey);
    expect(network.entry!.externalM).toBe(1.5);
    expect(network.entry!.linkM).toBeGreaterThan(0);
    expect(network.entry!.linkM).toBeLessThan(10);
  });

  it("recuento: 8 derivadores, 10 cargas, 6 distribuidores y 31 tomas de RTV", () => {
    const levels = calculateRtvLevels(building.telecom);
    const material = networkMaterial(building.telecom, levels, building.options.plan.marginPercent)!;
    expect(material.counts).toMatchObject({ antennas: 3, taps: 8, splitters: 0, loads: 10, paus: 10, distributors: 6, rtvOutlets: 31, registers: 4, mainConduits: 5 });
    expect(material.counts.distributorsBySize).toEqual([
      { outputs: 4, count: 3 },
      { outputs: 5, count: 3 },
    ]);
    // Cargas: una salida libre en cada derivador (2 × 4) y el final de las dos bajantes.
    const quantity = (id: string) => material.items.find((item) => item.id === id)?.quantity ?? 0;
    expect(quantity("loads")).toBe(10);
    // Bajantes: dos cables de la cabecera al derivador de la planta baja, con el margen.
    const trunkM = network.levels.reduce((sum, level) => sum + level.trunkM, 0);
    expect(quantity("trunk-cable")).toBeCloseTo(2 * shownLength(trunkM) * 1.1, 6);
    // Las partidas de «N tramos de L m» dan N × L más el margen: lo que sale al repetir la cuenta con lo que se lee.
    const item = (id: string) => material.items.find((entry) => entry.id === id)!;
    expect(item("trunk-cable").note).toBe("2 bajantes de 21,0 m, de la cabecera al último derivador.");
    expect(item("trunk-cable").quantity).toBeCloseTo(46.2, 6);
    expect(item("main").note).toBe("5 tubos de 20,0 m, de un recinto a otro.");
    expect(item("main").quantity).toBeCloseTo(110, 6);
    expect(item("capture-cable").note).toBe("3 cables de 4,5 m.");
    expect(item("capture-cable").quantity).toBeCloseTo(14.85, 6);
    expect(item("upper-link").note).toBe("2 tubos de 1,5 m, de las antenas a la cabecera.");
    expect(item("upper-link").quantity).toBeCloseTo(3.3, 6);
    expect(item("lower-link").note).toBe("4 tubos de 2,4 m, de la entrada al recinto (entrada supuesta en la fachada más cercana).");
    expect(item("lower-link").quantity).toBeCloseTo(10.56, 6);
    expect(item("external").note).toBe("4 tubos de 1,5 m, de la arqueta a la fachada (arqueta supuesta: mide la distancia real).");
    expect(item("external").quantity).toBeCloseTo(6.6, 6);
    // Dispersión de RTV: dos cables por PAU.
    expect(quantity("drop-cable")).toBeCloseTo(2 * network.users.reduce((sum, user) => sum + user.dropM, 0) * 1.1, 6);
    expect(quantity("principal-registers")).toBe(3);
    expect(quantity("pairs-panel")).toBe(15);
    expect(quantity("fiber-panel")).toBe(30);
    expect(quantity("registers")).toBe(4);
    expect(quantity("chamber")).toBe(1);
  });
});

describe("niveles de señal del edificio de ejemplo", () => {
  const building = example();
  const network = building.telecom.network!;
  const levels = calculateRtvLevels(building.telecom)!;

  it("todas las tomas quedan dentro del margen con la cabecera propuesta", () => {
    expect(levels.outlets).toBe(31);
    expect(levels.drawnOutlets).toBe(31);
    expect(levels.feasible).toBe(true);
    expect(levels.headAuto).toBe(true);
    expect(levels.status).not.toBe("no-cumple");
    for (const unit of levels.units) {
      expect(unit.lowestDbuv).toBeGreaterThanOrEqual(RTV_OUTLET_LEVEL_DBUV.min);
      expect(unit.highestDbuv).toBeLessThanOrEqual(RTV_OUTLET_LEVEL_DBUV.max);
    }
    expect(levels.headLevelDbuv).toBeLessThanOrEqual(RTV_HEADEND.maxOutputDbuv.digital);
    expect(levels.window.minDbuv).toBeCloseTo(RTV_OUTLET_LEVEL_DBUV.min + levels.maxLossDb, 9);
    expect(levels.window.maxDbuv).toBeCloseTo(RTV_OUTLET_LEVEL_DBUV.max + levels.minLossDb, 9);
  });

  it("los derivadores van de más a menos pérdida de derivación al alejarse de la cabecera", () => {
    const taps = levels.taps.map((tap) => tap.tapDb);
    for (let index = 1; index < taps.length; index++) expect(taps[index]).toBeLessThanOrEqual(taps[index - 1]);
    expect(levels.taps.map((tap) => tap.outputs)).toEqual([2, 4, 4, 4]);
  });

  it("ninguna otra combinación de derivadores deja las tomas más parejas", () => {
    const candidates = network.levels.map((level) => tapsWithOutputs(TAP_CATALOG, level.tapOutputs).map((tap) => tap.tapDb));
    let best = Infinity;
    const walk = (index: number, choice: Record<string, number>) => {
      if (index === network.levels.length) {
        const result = calculateRtvLevels(building.telecom, { ...DEFAULT_RTV_SETTINGS, tapChoice: choice })!;
        best = Math.min(best, result.spreadDb);
        return;
      }
      for (const tapDb of candidates[index]) walk(index + 1, { ...choice, [network.levels[index].id]: tapDb });
    };
    walk(0, {});
    expect(levels.spreadDb).toBeCloseTo(best, 9);
  });

  it("coincide, toma a toma, con la calculadora de niveles de señal", () => {
    // La misma red, escrita a mano en la calculadora: una vivienda por planta, con su toma más cercana y más lejana.
    const picked = network.levels.map((level) => {
      const user = network.users.find((item) => item.levelIds.includes(level.id))!;
      const own = levels.units.find((unit) => unit.unitKey === user.unitKey)!.outlets;
      return { user, nearest: own.reduce((a, b) => (b.interiorM < a.interiorM ? b : a)), farthest: own.reduce((a, b) => (b.interiorM > a.interiorM ? b : a)) };
    });
    const input: SignalLevelsInput = {
      headLevelLowDbuv: levels.headLevelDbuv,
      headLevelHighDbuv: levels.headLevelDbuv,
      lowFrequencyMhz: 470,
      highFrequencyMhz: 694,
      cableLossLowDbPer100m: DEFAULT_RTV_SETTINGS.cableDbPer100m.low,
      cableLossHighDbPer100m: DEFAULT_RTV_SETTINGS.cableDbPer100m.high,
      extraLossDb: 0,
      floors: network.levels.map((level, index) => ({
        name: level.name,
        trunkLengthM: level.trunkM,
        tapLossDb: levels.taps[index].tapDb,
        throughLossDb: levels.taps[index].throughDb,
        dropLengthM: picked[index].user.dropM,
        pauLossDb: pauLossDb(PAU_DISTRIBUTOR_LOSS_DB, picked[index].user.distributorOutputs),
        nearestOutletM: picked[index].nearest.interiorM,
        farthestOutletM: picked[index].farthest.interiorM,
        outletLossDb: DEFAULT_RTV_SETTINGS.outletDb,
      })),
    };
    const reference = calculateSignalLevels(input);
    picked.forEach((item, index) => {
      for (const position of ["nearest", "farthest"] as const) {
        const expected = reference.outlets.find((outlet) => outlet.floorIndex === index && outlet.position === position)!;
        expect(item[position].levelDbuv.low).toBeCloseTo(expected.lowDbuv, 9);
        expect(item[position].levelDbuv.high).toBeCloseTo(expected.highDbuv, 9);
      }
    });
  });

  it("el desglose de una toma suma su pérdida", () => {
    const outlet = levels.worst!.outlet;
    const path = outletPath(building.telecom, levels, outlet, levels.worst!.band)!;
    expect(path.totalDb).toBeCloseTo(outlet.lossDb[levels.worst!.band], 9);
    expect(path.cableDb + path.splitterDb + path.throughDb + path.tapDb + path.pauDb + path.outletDb).toBeCloseTo(path.totalDb, 9);
    expect(levels.headLevelDbuv - path.totalDb).toBeCloseTo(levels.worst!.levelDbuv, 9);
  });

  it("cambiar un valor de catálogo cambia los niveles sin tocar la red", () => {
    const settings: RtvSettings = { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: levels.headLevelDbuv, tapChoice: Object.fromEntries(levels.taps.map((tap) => [tap.levelId, tap.tapDb])), outletDb: DEFAULT_RTV_SETTINGS.outletDb + 2 };
    const changed = calculateRtvLevels(building.telecom, settings)!;
    expect(changed.headAuto).toBe(false);
    expect(changed.worst!.levelDbuv).toBeCloseTo(levels.worst!.levelDbuv - 2, 9);
    expect(changed.taps.every((tap) => tap.manual)).toBe(true);
  });

  it("avisa si la cabecera no puede con la red", () => {
    // Un cable muy malo: la toma más desfavorable pide más de lo que la cabecera puede dar.
    const lossy = calculateRtvLevels(building.telecom, { ...DEFAULT_RTV_SETTINGS, cableDbPer100m: { low: 150, high: 190 } })!;
    expect(lossy.feasible).toBe(false);
    expect(lossy.status).toBe("no-cumple");
    expect(lossy.warnings.map((warning) => warning.code)).toEqual(expect.arrayContaining([expect.stringMatching(/spread-too-wide|head-level-over-maximum/)]));
    // Un nivel de cabecera puesto a mano y fuera de la ventana.
    const low = calculateRtvLevels(building.telecom, { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: 60 })!;
    expect(low.status).toBe("no-cumple");
    expect(low.warnings.map((warning) => warning.code)).toContain("head-level-out");
    const high = calculateRtvLevels(building.telecom, { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: 118 })!;
    expect(high.warnings.map((warning) => warning.code)).toContain("head-level-above-limit");
  });
});

describe("catálogo y símbolos", () => {
  it("tamaño comercial: el primero que da las salidas que hacen falta", () => {
    expect(commercialSize([2, 4, 6, 8], 1)).toBe(2);
    expect(commercialSize([2, 4, 6, 8], 3)).toBe(4);
    expect(commercialSize([2, 4, 6, 8], 8)).toBe(8);
    expect(commercialSize([2, 4, 6, 8], 9)).toBeNull();
  });

  it("un derivador con más pérdida de derivación tiene menos pérdida de paso", () => {
    for (const outputs of [2, 4, 6, 8]) {
      const taps = tapsWithOutputs(TAP_CATALOG, outputs);
      expect(taps.length).toBeGreaterThanOrEqual(3);
      for (let index = 1; index < taps.length; index++) {
        expect(taps[index].tapDb).toBeLessThan(taps[index - 1].tapDb);
        expect(taps[index].throughDb).toBeGreaterThanOrEqual(taps[index - 1].throughDb);
      }
    }
  });

  it("ningún derivador da más potencia de la que le entra", () => {
    for (const tap of TAP_CATALOG) {
      const tapped = tap.outputs * 10 ** (-tap.tapDb / 10);
      const through = 10 ** (-tap.throughDb / 10);
      expect(tapped + through).toBeLessThan(1);
    }
  });

  it("la pérdida del PAU crece con las salidas, y se estima para un tamaño que no está en la tabla", () => {
    const sizes = [1, 2, 3, 4, 5, 6, 8];
    for (let index = 1; index < sizes.length; index++) expect(PAU_DISTRIBUTOR_LOSS_DB[sizes[index]]).toBeGreaterThan(PAU_DISTRIBUTOR_LOSS_DB[sizes[index - 1]]);
    expect(pauLossDb(PAU_DISTRIBUTOR_LOSS_DB, 4)).toBe(7.5);
    expect(pauLossDb(PAU_DISTRIBUTOR_LOSS_DB, 10)).toBeGreaterThan(PAU_DISTRIBUTOR_LOSS_DB[8]);
  });

  it("el mástil y la arqueta se leen como símbolos de edificio; «ANTENA» sigue siendo una toma", () => {
    const masts = ["MASTIL", "MÁSTIL ANTENAS", "TORRETA DE ANTENAS", "TORRETA_ANTENAS", "ANTENA COLECTIVA", "ANTENAS COLECTIVAS", "CONJUNTO DE ANTENAS", "CAPTACION RTV", "CAPTACIÓN DE SEÑALES", "ANTENA PARABOLICA", "ANTENA UHF"];
    for (const name of masts) expect(classifyBuildingSymbol(name, "0"), name).toBe("antenna");
    for (const name of ["ARQUETA DE ENTRADA", "ARQUETA ENTRADA", "ARQUETA ICT", "ARQUETA_TELECOMUNICACIONES", "ARQUETA DE ENTRADA ICT"]) expect(classifyBuildingSymbol(name, "0"), name).toBe("entryChamber");
    // En una capa de electricidad puede estar dibujada la telecomunicación; en una de saneamiento, no.
    expect(classifyBuildingSymbol("ARQUETA DE ENTRADA", "INST_ELECTRICIDAD")).toBe("entryChamber");
    expect(classifyBuildingSymbol("ARQUETA DE ENTRADA", "SANEAMIENTO")).toBeNull();
    expect(classifyTelecomSymbol("ANTENA", "0")).toEqual({ kind: "outlet", services: ["rtv"] });
    expect(classifyBuildingSymbol("RITS", "0")).toBe("rits");
    expect(classifyBuildingSymbol("REGISTRO SECUNDARIO", "0")).toBe("secondaryRegister");
  });

  it("no se lleva tomas, enchufes ni arquetas de otra instalación", () => {
    // Un bloque que se lee como símbolo de edificio deja de contar como punto: el nombre tiene que ser inequívoco.
    const others = [
      ...["ANTENA", "ANTENAS", "TOMA ANTENA", "TOMA_TV", "BASE TV ANTENA", "TOMA PARABOLICA", "PARABOLICA", "TV_PARABOLICA", "RTV_ANTENAS"],
      ...["TORRETA", "TORRETA_ENCHUFES", "TORRETA 4 MODULOS", "CAJA TORRETA ANTENAS", "CAPTACION", "CAPTACION SOLAR"],
      ...["ARQUETA", "ARQUETA SANEAMIENTO", "ARQUETA ENTRADA AGUA", "ARQUETA_ENTRADA_ELECTRICA", "ARQUETA ENTRADA BT", "ARQUETA DE ENTRADA DE GAS"],
    ];
    for (const name of others) expect(classifyBuildingSymbol(name, "0"), name).toBeNull();
  });

  it("un enchufe llamado «TORRETA» o una toma llamada «PARABÓLICA» siguen contando en el edificio", () => {
    const block = EXAMPLE_BUILDINGS[0];
    const dxf = exampleBuildingDxf(block);
    const read = (text: string) => {
      const other = analyzeBuilding([{ name: block.fileName, source: parseDxf(text) }]);
      const points = other.floors.flatMap((floor) => floor.analysis.points);
      return {
        sockets: points.filter((point) => point.kind === "socket").length,
        telecom: points.filter((point) => point.kind === "telecom").length,
        circuits: other.circuits.length,
        rtvOutlets: other.telecom.units.reduce((sum, unit) => sum + unit.outlets.filter((outlet) => outlet.services.includes("rtv")).length * unit.copies, 0),
        mast: other.telecom.network!.capture.source,
      };
    };
    const base = read(dxf);
    expect(base.sockets).toBeGreaterThan(100);
    expect(base.rtvOutlets).toBe(31);
    expect(base.mast).toBe("assumed");
    const renamed = (from: string, to: string) => dxf.split("\n").map((line) => (line.trim() === from ? line.replace(from, to) : line)).join("\n");
    expect(dxf.split("\n").filter((line) => line.trim() === "ENCHUFE").length).toBeGreaterThan(100);
    expect(read(renamed("ENCHUFE", "TORRETA_ENCHUFES"))).toEqual(base);
    expect(dxf.split("\n").filter((line) => line.trim() === "TOMA_TV").length).toBeGreaterThan(10);
    expect(read(renamed("TOMA_TV", "TV_PARABOLICA"))).toEqual(base);
  }, 120_000);
});

describe("plantas tipo, sótanos y recinto único", () => {
  const randomFiles = (seed: number) => randomBuilding(seed, { kind: "residential" }).generated.files.map((file) => ({ name: file.name, source: writeDxf(file.drawing) }));
  /** El mismo edificio con un solo recinto, rotulado como único: el inferior o el superior. */
  const withSingleRoom = (files: Array<{ name: string; source: string }>, kept: "RITI" | "RITS") =>
    analyzeBuilding(files.map((file) => ({ name: file.name, source: file.source.replaceAll(kept === "RITI" ? "RITS" : "RITI", "CUARTO").replaceAll(kept, "RITU") })));
  const procedureOf = (building: BuildingAnalysis) => {
    const levels = calculateRtvLevels(building.telecom);
    const names = new Map(building.floors.map((floor) => [floor.key, floor.name]));
    return telecomProcedure(building.telecom, levels, networkMaterial(building.telecom, levels, 10), (floorKey) => names.get(floorKey) ?? "")!;
  };

  it("en una planta tipo que se repite, la cabecera está en la copia de arriba", () => {
    // Semilla 910: planta baja y una planta tipo dos veces, sin recintos dibujados (cabecera supuesta en lo alto de la
    // vertical). Semilla 904: planta baja y una planta tipo tres veces, con el RITS dibujado en la hoja de la planta tipo.
    for (const [seed, source] of [[910, "riser"], [904, "rits"]] as const) {
      const building = analyzeBuilding(randomFiles(seed));
      const network = building.telecom.network!;
      const headFloor = building.floors.find((floor) => floor.key === network.headend.floorKey)!;
      expect(network.headend.source, `semilla ${seed}`).toBe(source);
      expect(headFloor.repeat, `semilla ${seed}`).toBeGreaterThan(1);
      expect(building.floors[building.floors.length - 1].key).toBe(headFloor.key);
      // El primer derivador es el de la copia más alta: del equipo (a 1,5 m del suelo) al registro de su misma planta
      // y, si el recinto no está en la vertical, su tramo hasta ella. Ni una planta de más.
      const first = network.levels.find((level) => level.branch === 0 && level.order === 0)!;
      expect(first.floorKey).toBe(headFloor.key);
      expect(first.copy).toBe(headFloor.repeat - 1);
      const registerM = first.z - (headFloor.elevationM + (headFloor.repeat - 1) * headFloor.heightM);
      expect(first.trunkM).toBeCloseTo(Math.abs(registerM - EQUIPMENT_HEIGHT_M) + network.headend.toRiserM, 6);
      expect(network.split).toBe(false);
      // Los cables de las antenas bajan de la cubierta al equipo de esa copia, no al de la primera.
      const { capture } = network;
      const acrossM = Math.abs(capture.position.x - capture.target.x) + Math.abs(capture.position.y - capture.target.y);
      expect(capture.cableM).toBeCloseTo(capture.mastM + acrossM + headFloor.heightM - EQUIPMENT_HEIGHT_M, 6);
      expect(checkNetwork(building)).toEqual([]);
    }
  }, 120_000);

  it("los sótanos no cuentan como alturas: planta baja y tres plantas admiten recinto único", () => {
    // Semilla 928: sótano, planta baja y una planta tipo tres veces, con 12 usuarios.
    const building = analyzeBuilding(randomFiles(928));
    const network = building.telecom.network!;
    expect(building.floors.some((floor) => floor.rank < 0)).toBe(true);
    expect(building.floors.reduce((sum, floor) => sum + floor.repeat, 0)).toBe(5);
    expect(network.pau).toBe(12);
    expect(network.conduits.floors).toBe(4);
    expect(network.conduits.items.map((item) => item.id)).toContain("singleRoom");
    expect(network.conduits.items.map((item) => item.id)).not.toContain("extendedRoom");
  }, 120_000);

  it("un recinto único en un edificio que pasa de sus límites se avisa, y el paso a paso da las medidas del ampliado", () => {
    // Semilla 916: sótano, planta baja, tres plantas y ático, con 14 usuarios. Son cinco alturas con la baja.
    const building = withSingleRoom(randomFiles(916), "RITI");
    const network = building.telecom.network!;
    expect(building.telecom.enclosures.map((item) => item.kind)).toEqual(["ritu"]);
    expect(sameRoom(network.headend, network.origin)).toBe(true);
    expect(network.conduits.floors).toBe(5);
    expect(network.pau).toBe(14);
    const extended = network.conduits.items.find((item) => item.id === "extendedRoom")!;
    expect(extended.minimum).toBe("2000 × 2000 × 500 mm");
    const warning = building.telecom.warnings.find((item) => item.code === "single-room-over-limits")!;
    expect(warning.message).toContain("hasta 3 alturas y planta baja y 16 usuarios");
    expect(warning.message).toContain("ampliado (RITU-A), de 2000 × 2000 × 500 mm como mínimo");
    const rooms = procedureOf(building).find((step) => step.id === "rooms")!;
    expect(rooms.tasks[0]).toBe("Este edificio pasa de lo que admite un recinto único normal (3 alturas y planta baja y 16 usuarios): tiene que ser ampliado (RITU-A), de 2000 × 2000 × 500 mm como mínimo (alto, ancho y fondo).");
    expect(rooms.figures).toEqual([{ label: "Recintos", value: "Recinto único en Planta baja" }]);
    expect(checkNetwork(building)).toEqual([]);
  }, 120_000);

  it("un recinto único en un edificio que lo admite: sus medidas, sin avisos, y una sola rama que sube", () => {
    // El edificio de ejemplo (planta baja, dos plantas y ático, 10 usuarios) con el recinto de la planta baja como único.
    const block = EXAMPLE_BUILDINGS[0];
    const building = withSingleRoom([{ name: block.fileName, source: exampleBuildingDxf(block) }], "RITI");
    const network = building.telecom.network!;
    expect(network.headend.source).toBe("ritu");
    expect(sameRoom(network.headend, network.origin)).toBe(true);
    expect(building.telecom.warnings.map((item) => item.code)).not.toContain("single-room-over-limits");
    const steps = procedureOf(building);
    expect(steps.find((step) => step.id === "rooms")!.tasks[0]).toBe("Medidas mínimas del recinto único: 2000 × 1000 × 500 mm (alto, ancho y fondo).");
    expect(steps.flatMap((step) => step.tasks).join(" ")).not.toMatch(/\bde el\b|de un recinto al otro/);
    expect(steps.find((step) => step.id === "headend")!.title).toBe("Cabecera, en el recinto único");
    // La cabecera está abajo y por debajo no hay nadie: su planta es el primer registro de la única rama, sin repartidor.
    expect(network.split).toBe(false);
    expect(network.levels.map((level) => [level.name, level.branch, level.order, level.last])).toEqual([
      ["Planta baja", 1, 0, false],
      ["Planta 1ª", 1, 1, false],
      ["Planta 2ª", 1, 2, false],
      ["Ático", 1, 3, true],
    ]);
    // Del equipo al registro de su planta y, después, una planta entre registro y registro.
    expect(network.levels.map((level) => level.trunkM)).toEqual([1, 3, 3, 3].map((value) => expect.closeTo(value, 6)));
    const levels = calculateRtvLevels(building.telecom)!;
    expect(levels.status).toBe("cumple");
    const material = networkMaterial(building.telecom, levels, 10)!;
    expect(material.counts.splitters).toBe(0);
    expect(material.counts.taps).toBe(8);
    expect(material.items.find((item) => item.id === "main")!.note).toBe("5 tubos de 9,0 m, del recinto único a lo largo de la vertical.");
    expect(checkNetwork(building)).toEqual([]);
  }, 120_000);

  it("con un recinto único apartado de la vertical, su tramo hasta ella se cuenta una vez", () => {
    const model = structuredClone(example().telecom);
    const network = model.network!;
    // Un recinto único a 6 m del patinillo: la cabecera y los registros principales están en el mismo sitio.
    const room = { ...network.origin, source: "ritu" as const, toRiserM: 6 };
    network.headend = room;
    network.origin = { ...room };
    const main = networkMaterial(model, null, 10)!.items.find((item) => item.id === "main")!;
    expect(main.quantity).toBeCloseTo(network.conduits.main.total * (model.riser!.lengthM + 6) * 1.1, 6);
    // Con dos recintos, cada uno suma su tramo.
    network.headend = { ...room, source: "rits", floorKey: network.capture.floorKey };
    network.origin = { ...room, source: "riti" };
    const both = networkMaterial(model, null, 10)!.items.find((item) => item.id === "main")!;
    expect(both.quantity).toBeCloseTo(network.conduits.main.total * (model.riser!.lengthM + 12) * 1.1, 6);
    expect(both.note).toContain("de un recinto a otro");
  }, 120_000);

  it("al abrir otro edificio se conservan las pérdidas del material, no lo elegido a mano para el anterior", () => {
    const settings: RtvSettings = { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: 110, tapChoice: { "0.1#0.0": 16 }, cableDbPer100m: { low: 13, high: 17 }, outletDb: 1.5 };
    const carried = settingsForAnotherBuilding(settings);
    expect(carried.headLevelDbuv).toBeNull();
    expect(carried.tapChoice).toEqual({});
    expect(carried.cableDbPer100m).toEqual({ low: 13, high: 17 });
    expect(carried.outletDb).toBe(1.5);
    // Y no toca los ajustes de los que sale.
    expect(settings.headLevelDbuv).toBe(110);
    expect(settings.tapChoice).toEqual({ "0.1#0.0": 16 });
  });
});

describe("otros edificios", () => {
  it("un piso suelto no tiene red de edificio", () => {
    const plan = EXAMPLE_PLANS.find((item) => item.id === "piso")!;
    const building = analyzeBuilding([{ name: plan.fileName, source: parseDxf(exampleDxf(plan)) }]);
    expect(building.single).toBe(true);
    expect(building.telecom.network).toBeNull();
    expect(calculateRtvLevels(building.telecom)).toBeNull();
    expect(networkMaterial(building.telecom, null, 10)).toBeNull();
  });

  it("una planta tipo cuenta un registro y dos derivadores por cada copia", () => {
    // Bloques de pisos al azar hasta dar con uno con planta tipo repetida.
    let found: BuildingAnalysis | null = null;
    for (let seed = 911; seed < 960 && !found; seed++) {
      const { building, problems } = checkBuilding(randomBuilding(seed, { kind: "residential" }));
      expect(problems).toEqual([]);
      if (building.floors.some((floor) => floor.repeat > 1) && building.telecom.network) found = building;
    }
    expect(found).not.toBeNull();
    const building = found!;
    const network = building.telecom.network!;
    const typical = building.floors.find((floor) => floor.repeat > 1)!;
    const copies = network.levels.filter((level) => level.floorKey === typical.key && level.part === 0);
    expect(copies.map((level) => level.copy)).toEqual(expect.arrayContaining([...Array(typical.repeat).keys()]));
    expect(new Set(copies.map((level) => level.name)).size).toBe(copies.length);
    // Cada copia está una planta más abajo que la siguiente.
    const ordered = [...copies].sort((a, b) => a.copy - b.copy);
    for (let index = 1; index < ordered.length; index++) expect(ordered[index].z - ordered[index - 1].z).toBeCloseTo(typical.heightM, 6);
    expect(network.registers).toBeGreaterThan(building.telecom.secondaryRegisters.length);
    const levels = calculateRtvLevels(building.telecom)!;
    // Las copias de una misma vivienda no tienen el mismo nivel: cada planta está a otra distancia de la cabecera.
    const unit = levels.units.filter((item) => network.users.find((user) => user.unitKey === item.unitKey)!.copies > 1);
    expect(unit.length).toBeGreaterThan(1);
    expect(new Set(unit.filter((item) => item.unitKey === unit[0].unitKey).map((item) => item.copy)).size).toBeGreaterThan(1);
  }, 600_000);

  it("un edificio sin viviendas lleva dos acometidas de pares y dos de fibra por oficina", () => {
    // Anexo II, apdos. 3.1.1.a.iii.1 y 3.1.4.a.iii.1. El coaxial sigue con una por usuario.
    const building = analyzeBuilding(randomBuilding(964, { kind: "offices" }).generated.files.map((file) => ({ name: file.name, source: writeDxf(file.drawing) })));
    const network = building.telecom.network!;
    const { twistedPair, coax, fiber } = network.operators;
    expect(building.telecom.units.some((unit) => unit.type === "dwelling")).toBe(false);
    const total = Math.ceil((2 * network.pau + 2) * 1.2 - 1e-9);
    expect(twistedPair).toMatchObject({ users: 2 * network.pau, common: 2, total });
    expect(fiber).toMatchObject({ users: 2 * network.pau, common: 2, total });
    expect(coax.users).toBe(network.pau);
    // Los metros de usuario son los de las dos acometidas: el doble que con una sola.
    expect(twistedPair.usersM).toBeCloseTo(2 * network.users.reduce((sum, user) => sum + user.feedM.reduce((part, metres) => part + metres, 0), 0), 6);
    const material = networkMaterial(building.telecom, calculateRtvLevels(building.telecom), 10)!;
    expect(material.items.find((item) => item.id === "fiber-pau")!.quantity).toBe(2 * network.pau);
  }, 120_000);

  it("edificios al azar de cada tipo cumplen las reglas de la red", () => {
    const failures: string[] = [];
    for (const [kind, seeds] of [
      ["residential", [961, 962, 963]],
      ["offices", [964, 965]],
      ["house", [966, 967]],
    ] as const) {
      for (const seed of seeds) {
        const { problems } = checkBuilding(randomBuilding(seed, { kind }));
        if (problems.length > 0) failures.push(`${kind} ${seed}: ${problems.slice(0, 4).join(" | ")}`);
      }
    }
    expect(failures).toEqual([]);
  }, 600_000);
});
