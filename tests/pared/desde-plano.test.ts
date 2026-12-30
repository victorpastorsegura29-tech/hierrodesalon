import { describe, expect, it } from "vitest";
import { readChoice, type PieceChoice } from "@/lib/pared/catalogo";
import { unpackPanel } from "@/lib/pared/cuadro";
import { pointWallLink } from "@/lib/pared/desde-plano";
import type { PlanPoint } from "@/lib/planos/analizar";
import type { PointKind } from "@/lib/planos/clasificar";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { extractUnit } from "@/lib/planos/extracto";

const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
const building = analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);

const choiceAt = (plan: BuildingAnalysis, floorKey: string, point: PlanPoint): PieceChoice | null => {
  const link = pointWallLink(plan, floorKey, point);
  return link === null ? null : readChoice(new URL(link, "https://instalacalc.es").hash);
};
const pointsOf = (plan: BuildingAnalysis) => plan.floors.flatMap(({ key, analysis }) => analysis.points.map((point) => ({ key, point })));

/** Lo que tiene que salir de cada tipo de punto. */
const EXPECTED: Partial<Record<PointKind, Partial<PieceChoice>>> = {
  switch: { kind: "mechanisms", items: ["switch"] },
  socket: { kind: "mechanisms", items: ["socket"] },
  wetSocket: { kind: "mechanisms", items: ["socket"] },
  washer: { kind: "mechanisms", items: ["socket"] },
  cooker: { kind: "mechanisms", items: ["cooker"] },
  airConditioning: { kind: "air" },
  heating: { kind: "radiator" },
  ev: { kind: "charger" },
  panel: { kind: "panel" },
  telecom: { kind: "mechanisms" },
};

describe("de un punto del plano a la pared", () => {
  it.each([
    ["piso", flat],
    ["edificio", building],
  ])("%s: cada punto, con su pieza", (_, plan) => {
    const seen = new Set<PointKind>();
    for (const { key, point } of pointsOf(plan)) {
      const choice = choiceAt(plan, key, point);
      if (!choice) {
        // Sin enlace: luces, domótica, registros de red y los cuadros de las zonas comunes o con trifásica
        expect(["light", "automation", "ignored", "telecom", "panel"]).toContain(point.kind);
        continue;
      }
      seen.add(point.kind);
      expect(choice).toMatchObject(EXPECTED[point.kind]!);
    }
    for (const kind of ["panel", "switch", "socket", "cooker", "washer"] as const) expect([...seen]).toContain(kind);
  });

  it("el cuadro es el de esa vivienda, con sus circuitos y sus calibres", () => {
    let checked = 0;
    for (const plan of [flat, building])
      for (const unit of plan.units) {
        const point = unit.panel && plan.floors.find(({ key }) => key === unit.panel!.floorKey)?.analysis.points.find(({ id }) => id === unit.panel!.pointId);
        const choice = point && choiceAt(plan, unit.panel!.floorKey, point);
        if (!choice) continue;
        const extract = extractUnit(plan, unit.key)!;
        const model = unpackPanel(choice.panelId)!;
        expect(model.name).toBe(extract.unitName);
        expect(model.panel.setup.circuits.map(({ name, use, breakerA }) => [name, use, breakerA])).toEqual(extract.circuits.map(({ code, name, breakerA }) => [code, name, breakerA]));
        if (extract.dwelling) expect(model.panel.setup.mainBreakerA).toBe(extract.dwelling.mainBreakerA);
        checked++;
      }
    expect(checked).toBeGreaterThan(3);
  });

  it("las tomas de teleco, con sus servicios, y el registro de red no se ofrece", () => {
    const outlets = building.telecom.units.flatMap((unit) => unit.outlets);
    expect(outlets.length).toBeGreaterThan(0);
    for (const outlet of outlets) {
      const point = building.floors.find(({ key }) => key === outlet.floorKey)!.analysis.points.find(({ id }) => id === outlet.pointId)!;
      const items = choiceAt(building, outlet.floorKey, point)!.items;
      if (outlet.services.includes("rtv")) expect(items).toContain("tv");
      if (outlet.services.includes("tba")) expect(items).toContain("coax");
      if (outlet.services.includes("data")) expect(items).toContain("data");
      if (outlet.services.includes("fiber")) expect(items).toContain("fibre");
    }
    const paus = building.telecom.units.flatMap(({ pau }) => (pau?.source === "drawn" ? [pau] : []));
    expect(paus.length).toBeGreaterThan(0);
    for (const pau of paus) {
      const point = building.floors.find(({ key }) => key === pau.floorKey)!.analysis.points.find(({ id }) => id === pau.pointId)!;
      expect(pointWallLink(building, pau.floorKey, point)).toBeNull();
    }
  });
});
