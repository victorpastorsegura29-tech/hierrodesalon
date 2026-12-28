// Red de teleco en edificios poco corrientes: recinto único a media altura,
// dúplex, oficinas sin toma de TV, sala de comunidad y una sola planta.

import { describe, expect, it } from "vitest";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { networkMaterial } from "@/lib/planos/teleco-material";
import { DEFAULT_RTV_SETTINGS, calculateRtvLevels, type RtvSettings } from "@/lib/planos/teleco-niveles";
import { telecomProcedure } from "@/lib/planos/teleco-procedimiento";
import { classifyUnitText, isCommunityRoom } from "@/lib/planos/unidades";
import { checkNetwork } from "./comprobar-red";
import { telecomBuilding } from "./edificio-teleco";

const TIMEOUT = 60_000;

/** Los pasos, las cifras y el material de un edificio, como los ve la persona. */
function read(building: BuildingAnalysis, settings: RtvSettings = DEFAULT_RTV_SETTINGS) {
  const levels = calculateRtvLevels(building.telecom, settings)!;
  const material = networkMaterial(building.telecom, levels, 10)!;
  const steps = telecomProcedure(building.telecom, levels, material, (key) => key)!;
  return {
    network: building.telecom.network!,
    levels,
    warnings: building.telecom.network!.warnings.map((warning) => warning.code),
    tasks: (id: string) => steps.find((step) => step.id === id)!.tasks.join("\n"),
    figure: (label: string) => steps.flatMap((step) => step.figures).find((figure) => figure.label === label)?.value,
    quantity: (id: string) => material.items.find((item) => item.id === id)?.quantity ?? 0,
  };
}

describe("red de teleco en edificios poco corrientes", () => {
  it("con el recinto único en una planta alta, avisa de que falta la arqueta en vez de decir que la ha supuesto", () => {
    const building = telecomBuilding({ floors: 5, ritu: 2 });
    const { network, warnings, tasks } = read(building);
    expect(network.entry).toBeNull();
    expect(warnings).toContain("entry-not-found");
    expect(tasks("conduits")).toContain("No se ha podido situar en este plano");
    expect(tasks("conduits")).not.toContain("se ha supuesto frente a la fachada");
    expect(checkNetwork(building)).toEqual([]);
  }, TIMEOUT);

  it("la planta alta de un dúplex no lleva registro secundario, y el viento se cuenta en lo alto de la cubierta", () => {
    const building = telecomBuilding({ floors: 3, duplex: true, roof: true, riti: true, rits: "roof" });
    const { network, warnings, tasks } = read(building);
    // Dos usuarios: la baja y el dúplex, que tiene el PAU en la primera
    expect(network.pau).toBe(2);
    expect(network.registers).toBe(2);
    expect(building.telecom.secondaryRegisters).toHaveLength(2);
    expect(warnings).not.toContain("entry-not-found");
    // La cubierta está a 9 m: con el mástil de 3 m, 12 m a ras de cubierta y 15 m sobre el casetón
    expect(network.capture.heightAboveGroundM).toBeCloseTo(15, 5);
    expect(network.capture.roofLevel).toEqual({ heightAboveGroundM: 12, windKmh: 130 });
    expect(tasks("capture")).toContain("a ras de cubierta serían unos 12 m y 130 km/h");
    expect(checkNetwork(building)).toEqual([]);
  }, TIMEOUT);

  it("sin plano de la cubierta no habla de casetón", () => {
    const { network, tasks } = read(telecomBuilding({ floors: 2, riti: true, rits: "top" }));
    expect(network.capture.roofLevel).toBeUndefined();
    expect(tasks("capture")).not.toContain("a ras de cubierta");
  }, TIMEOUT);

  it("cuenta las tomas de TV unidad a unidad: las dibujadas y, donde no hay ninguna, las que hacen falta", () => {
    const { network, figure } = read(telecomBuilding({ floors: 2, offices: 4, singleTvOffice: true, riti: true, rits: "top" }));
    expect(network.pau).toBe(8);
    expect(figure("Tomas de RTV que alimenta")).toBe("8");
    expect(figure("Tomas de RTV dibujadas")).toBe("1");
    expect(figure("Tomas de RTV")).toBeUndefined();
  }, TIMEOUT);

  it("en una sola planta sin recintos dibujados dice que la principal está sin medir", () => {
    const { figure, tasks } = read(telecomBuilding({ floors: 1, offices: 2 }));
    expect(figure("Tubo de la principal, con margen")).toMatch(/^Sin medir/);
    expect(tasks("conduits")).toContain("la guía tiene que ser de plástico, nunca metálica");
  }, TIMEOUT);

  it("un nivel de cabecera puesto a mano que no vale no se propone como bueno", () => {
    const building = telecomBuilding({ floors: 2, riti: true, rits: "top" });
    const { levels: auto, figure: autoFigure } = read(building);
    expect(autoFigure("Nivel de salida propuesto")).toBeDefined();
    const low = read(building, { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: Math.floor(auto.window.minDbuv) - 5 });
    expect(low.levels.status).toBe("no-cumple");
    expect(low.tasks("headend")).toContain("No ajustes la salida a los");
    expect(low.tasks("headend")).not.toContain("Ajusta la salida a unos");
    expect(low.figure("Nivel de salida que has puesto")).toContain("no vale");
    const good = read(building, { ...DEFAULT_RTV_SETTINGS, headLevelDbuv: Math.ceil(auto.window.minDbuv) + 1 });
    expect(good.tasks("headend")).toContain("Ajusta la salida a unos");
    expect(good.figure("Nivel de salida que has puesto")).not.toContain("no vale");
  }, TIMEOUT);

  it("con recorridos largos en la planta pide el registro de paso y lo cuenta en el material", () => {
    // Oficinas a más de 15 m del registro secundario
    const { network, tasks, quantity } = read(telecomBuilding({ floors: 1, offices: 5, riti: true }));
    const far = network.users.filter((user) => user.dropM > 15);
    expect(far.length).toBeGreaterThan(0);
    expect(network.conduits.branchRegister).toBe(true);
    expect(quantity("pass-registers")).toBeGreaterThanOrEqual(far.length);
    expect(tasks("conduits")).toContain("un registro de paso tipo A (360 × 360 × 120 mm)");
    // Y en una planta corta, tubos directos y ninguno
    const short = read(telecomBuilding({ floors: 2, riti: true, rits: "top" }));
    expect(short.network.conduits.branchRegister).toBe(false);
    expect(short.quantity("pass-registers")).toBe(0);
  }, TIMEOUT);
});

describe("salas de la comunidad", () => {
  it("la sala de comunidad es zona común, no una vivienda, y avisa de que le falta su PAU", () => {
    const building = telecomBuilding({ floors: 2, riti: true, rits: "top", commonRoom: "SALA DE COMUNIDAD" });
    const { network, warnings } = read(building);
    expect(building.units.filter((unit) => unit.type === "dwelling")).toHaveLength(2);
    expect(network.pau).toBe(2);
    expect(warnings).toContain("common-rooms-without-pau");
  }, TIMEOUT);

  it("reconoce los nombres habituales y no se lleva los salones de las viviendas ni las salas de una oficina", () => {
    for (const name of ["Sala de comunidad", "Salón social", "Local comunitario", "Sala de usos múltiples", "Cuarto de vecinos"]) {
      expect(isCommunityRoom(name), name).toBe(true);
      expect(classifyUnitText(name).common, name).toBe("strong");
    }
    expect(isCommunityRoom("Gimnasio")).toBe(true);
    for (const name of ["Salón", "Sala de estar", "Sala de reuniones", "Local 1", "Cuarto de baño"]) expect(isCommunityRoom(name), name).toBe(false);
  });
});
