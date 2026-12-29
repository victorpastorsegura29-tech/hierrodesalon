// Lo que se dice de una vivienda medida en el plano: grado de electrificación,
// diferenciales, circuitos que faltan, tubo de los circuitos largos y superficie.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { extractUnit } from "@/lib/planos/extracto";
import type { PlanSpec, PointSpec } from "@/lib/planos/generador";
import { minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";
import { HOME_POINTS, homeDxf, homeSpec } from "./casa-sencilla";

const point = (kind: PointSpec["kind"], x: number, y: number, angleDeg = 0): PointSpec => ({ kind, x, y, angleDeg });
const measure = (overrides: Partial<PlanSpec>) => analyzePlan(homeDxf(homeSpec(overrides)));
const without = (...kinds: Array<PointSpec["kind"]>) => HOME_POINTS.filter((item) => !kinds.includes(item.kind));
const codesOf = (analysis: { warnings: Array<{ code: string }> }) => analysis.warnings.map((warning) => warning.code);

describe("grado de electrificación y diferenciales (ITC-BT-25, apdo. 2.3)", () => {
  it("con los cinco circuitos básicos: básica y un diferencial", () => {
    const analysis = measure({});
    expect(analysis.circuits).toHaveLength(5);
    expect(analysis.dwelling).toMatchObject({ grade: "basic", gradeName: "Básica", minPowerW: 5750, mainBreakerA: 25, rcdCount: 1 });
    expect(codesOf(analysis)).not.toContain("circuits-missing");
  });

  it.each([
    ["cuatro tomas de lavadora, lavavajillas y termo (dos C4)", [point("washer", 3.04, 4.8, 180), point("washer", 3.04, 5.2, 180), point("washer", 3.04, 5.6, 180)]],
    ["tres tomas de cocina y horno (dos C3)", [point("cooker", 0.06, 6.9), point("cooker", 0.06, 6.3)]],
  ])("%s: elevada y dos diferenciales", (_name, extra) => {
    const analysis = measure({ points: [...HOME_POINTS, ...extra] });
    expect(analysis.circuits).toHaveLength(6);
    expect(analysis.dwelling).toMatchObject({ grade: "high", gradeName: "Elevada", minPowerW: 9200, mainBreakerA: 40, rcdCount: 2 });
  });

  it("lo mismo llega al resumen con el que se hacen la memoria y el presupuesto", () => {
    const source = homeDxf(homeSpec({ points: [...HOME_POINTS, point("washer", 3.04, 4.8, 180), point("washer", 3.04, 5.2, 180), point("washer", 3.04, 5.6, 180)] }));
    const building = analyzeBuilding([{ name: "piso.dxf", source }]);
    const extract = extractUnit(building, building.units[0].key)!;
    expect(extract.circuits).toHaveLength(6);
    expect(extract.dwelling).toMatchObject({ grade: "high", minPowerW: 9200, mainBreakerA: 40, rcdCount: 2 });
    expect(extract.plannedPowerW).toBe(9200);
  });
});

describe("circuitos que pide la ITC-BT-25 y no están en el plano", () => {
  const messageOf = (analysis: ReturnType<typeof analyzePlan>) => analysis.warnings.find((warning) => warning.code === "circuits-missing")?.message;

  it("sin símbolos de cocina ni lavadora avisa del C3 y del C4, y no los inventa", () => {
    const analysis = measure({ points: without("cooker", "washer") });
    expect(analysis.circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C5"]);
    expect(messageOf(analysis)).toContain("faltan C3 (cocina y horno) y C4 (lavadora, lavavajillas y termo eléctrico)");
  });

  it("con más de 160 m² y pocos enchufes avisa del C7", () => {
    const analysis = measure({ xs: [0, 6.1, 9.2, 17.3], ys: [0, 5, 6.2, 11.2], points: HOME_POINTS.map((item) => ({ ...item, x: item.x * 1.8, y: item.y * 1.55 })), doors: [] });
    expect(analysis.usefulAreaM2).toBeGreaterThan(160);
    expect(analysis.dwelling?.grade).toBe("high");
    expect(messageOf(analysis)).toContain("falta C7 (tomas de uso general adicionales, por pasar de 160 m²)");
  });

  it("en un edificio avisa la ficha de cada vivienda", () => {
    const building = analyzeBuilding([{ name: "piso.dxf", source: homeDxf(homeSpec({ points: without("cooker") })) }]);
    expect(codesOf(building.units[0])).toContain("circuits-missing");
  });
});

describe("tubo de un circuito con la sección subida (ITC-BT-21, tabla 5)", () => {
  // La misma casa estirada hasta 38 m de largo
  const far = measure({ xs: [0, 12.7, 21.2, 38], points: HOME_POINTS.map((item) => ({ ...item, x: item.x * 4.086 })), doors: [] });

  it("lleva el tubo que pide su sección, también en la lista de material", () => {
    const raised = far.circuits.filter((circuit) => circuit.sectionRaised);
    expect(raised.length).toBeGreaterThanOrEqual(2);
    for (const circuit of far.circuits) expect(circuit.conduitMm).toBeGreaterThanOrEqual(minimumConduitDiameter("embedded", circuit.sectionMm2, 3)!);
    const lighting = far.circuits.find((circuit) => circuit.code === "C1")!;
    expect(lighting).toMatchObject({ sectionMm2: 2.5, conduitMm: 20 });
    expect(lighting.warnings.find((warning) => warning.code === "section-raised")?.message).toContain("Se sube a 2,5 mm², con tubo de 20 mm (ITC-BT-21).");
    expect(far.circuits.find((circuit) => circuit.code === "C2")).toMatchObject({ sectionMm2: 6, conduitMm: 25 });
    expect(far.totals.conduitByDiameter.find((row) => row.diameterMm === 16)).toBeUndefined();
  });
});

describe("cocina y baño rotulados en otro idioma", () => {
  const renamed = (names: Record<string, string>) =>
    measure({ rooms: homeSpec().rooms.map((room) => ({ ...room, label: names[room.label] ?? room.label })), points: [...HOME_POINTS, point("socket", 0.06, 4.8)] });

  it("en euskera, los enchufes de la cocina y del baño van al C5", () => {
    const analysis = renamed({ COCINA: "SUKALDEA", BAÑO: "KOMUNA", PASILLO: "KORRIDOREA" });
    expect(analysis.circuits.find((circuit) => circuit.code === "C5")!.countedPoints).toBe(measure({ points: [...HOME_POINTS, point("socket", 0.06, 4.8)] }).circuits.find((circuit) => circuit.code === "C5")!.countedPoints);
    expect(codesOf(analysis)).not.toContain("no-wet-rooms");
  });

  it("si no se reconoce ninguna, avisa de que todo va al C2", () => {
    const analysis = renamed({ COCINA: "KÜCHE", BAÑO: "BAD" });
    expect(analysis.circuits.some((circuit) => circuit.code === "C5")).toBe(false);
    expect(codesOf(analysis)).toContain("no-wet-rooms");
  });
});

describe("superficie útil", () => {
  const withRoom = (label: string) => homeSpec({ rooms: homeSpec().rooms.map((room) => (room.label === "DORMITORIO 2" ? { label, type: "other" as const } : room)) });

  it("no cuenta la terraza de un plano hecho en otro programa", () => {
    const bedroom = measure({});
    const terrace = analyzePlan(homeDxf(withRoom("TERRAZA")));
    const area = terrace.rooms.find((room) => room.name.toLowerCase() === "terraza")!.areaM2;
    expect(area).toBeGreaterThan(5);
    expect(terrace.usefulAreaM2).toBeCloseTo(bedroom.usefulAreaM2 - area, 6);
    expect(analyzeBuilding([{ name: "piso.dxf", source: homeDxf(withRoom("TERRAZA")) }]).units[0].areaM2).toBeCloseTo(terrace.usefulAreaM2, 6);
  });

  it("un trastero sí cuenta", () => {
    expect(analyzePlan(homeDxf(withRoom("TRASTERO"))).usefulAreaM2).toBeCloseTo(measure({}).usefulAreaM2, 6);
  });
});
