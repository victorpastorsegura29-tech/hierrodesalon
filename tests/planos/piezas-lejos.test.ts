import { describe, expect, it } from "vitest";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { strayLines } from "@/lib/planos/analizar";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { buildFloorMap } from "@/lib/planos/estancias";
import { findWallOpenings } from "@/lib/planos/huecos";
import { buildRouteGraph } from "@/lib/planos/trazado";
import type { PlanSpec } from "@/lib/planos/generador";
import type { Segment } from "@/lib/planos/aplanar";
import { buildFloorData, SceneCache } from "@/app/planos/visor/datos";
import { homeDrawing, homeSpec } from "./casa-sencilla";

type Line = [number, number, number, number];

/** La vivienda de prueba con rayas de más en la capa de muros, en unidades del dibujo. */
function homeWith(lines: Line[], overrides: Partial<PlanSpec> = {}, insUnits: number | null = null) {
  const drawing = homeDrawing(homeSpec(overrides), insUnits);
  const layer = homeSpec(overrides).naming.layers.wall;
  for (const [x1, y1, x2, y2] of lines) drawing.items.push({ type: "line", layer, a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
  const building = analyzeBuilding([{ name: "casa.dxf", source: writeDxf(drawing) }]);
  return { building, analysis: building.floors[0].analysis, codes: [...building.warnings, ...building.floors[0].analysis.warnings].map((warning) => warning.code) };
}

const clean = homeWith([]).analysis;

describe("restos muy lejos de la planta", () => {
  const cases: Array<[string, Line[], string]> = [
    ["una raya a 300 × 300 m", [[30_000, 30_000, 30_100, 30_000]], "far-pieces"],
    ["una raya de la planta a 600 × 400 m", [[0, 0, 60_000, 40_000]], "far-pieces"],
    ["un muro de 100 km", [[0, 0, 1e7, 0]], "far-pieces"],
    ["un vértice de 100 km en diagonal, ida y vuelta", [[0, 0, 1e7, 1e7], [1e7, 1e7, 900, 0]], "far-pieces"],
    ["un vértice en una posición imposible", [[0, 0, 1e20, 1e20]], "broken-pieces"],
    ["una raya entera en una posición imposible", [[1e20, 1e20, 2e20, 1e20]], "broken-pieces"],
  ];
  it.each(cases)("%s no cambia la medición y se avisa", (_, lines, code) => {
    const { analysis, codes } = homeWith(lines);
    expect(analysis.unit).toBe("cm");
    expect(analysis.sizeM.width).toBeCloseTo(clean.sizeM.width, 6);
    expect(analysis.usefulAreaM2).toBeCloseTo(clean.usefulAreaM2, 6);
    expect(analysis.rooms).toHaveLength(clean.rooms.length);
    expect(analysis.circuits.map((circuit) => [circuit.id, circuit.farthestM.toFixed(2)])).toEqual(clean.circuits.map((circuit) => [circuit.id, circuit.farthestM.toFixed(2)]));
    expect(codes).toContain(code);
  });

  it("con coordenadas de topógrafo y una raya en el origen se acierta la unidad", () => {
    for (const declared of [6, null]) {
      const { analysis } = homeWith([[0, 0, 1, 0]], { origin: { x: 500_000, y: 4_500_000 }, unit: "m" }, declared);
      expect(analysis.unit).toBe("m");
      expect(analysis.usefulAreaM2).toBeCloseTo(clean.usefulAreaM2, 1);
    }
  });

  it("sin restos no se avisa de nada, y uno cercano se lee como siempre", () => {
    expect(homeWith([]).codes).not.toContain("far-pieces");
    expect(homeWith([[1200, 0, 1300, 0]]).codes).not.toContain("far-pieces");
  });

  it("otra planta dibujada muy lejos se sigue leyendo", () => {
    const drawing = homeDrawing();
    const far = homeDrawing(homeSpec({ origin: { x: 300, y: 300 } }));
    drawing.items.push(...far.items);
    const building = analyzeBuilding([{ name: "casa.dxf", source: writeDxf(drawing) }]);
    expect(building.floors).toHaveLength(2);
    for (const floor of building.floors) expect(floor.analysis.rooms).toHaveLength(clean.rooms.length);
  });
});

describe("rayas sueltas al medir el tamaño", () => {
  const box = (x: number, y: number, width: number, height: number): Segment[] => {
    const corners = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
    return corners.map((corner, index) => ({ a: corner, b: corners[(index + 1) % 4] }));
  };
  const line = (x1: number, y1: number, x2: number, y2: number): Segment => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });

  it("aparta la raya perdida y la larguísima, y nada más", () => {
    expect([...strayLines([...box(0, 0, 10, 8), line(300, 0, 301, 0)])]).toEqual([4]);
    expect([...strayLines([...box(0, 0, 10, 8), line(0, 0, 5000, 0), line(5000, 0, 0, 1)])].sort()).toEqual([4, 5]);
    expect(strayLines([...box(0, 0, 10, 8), ...box(300, 0, 10, 8)]).size).toBe(0);
    // Un local de cuatro muros con un pilar pequeño: los muros no son «larguísimos»
    expect(strayLines([...box(0, 0, 40, 30), ...box(20, 15, 0.3, 0.3)]).size).toBe(0);
    expect(strayLines([line(0, 0, 1, 0), line(500, 0, 501, 0)]).size).toBe(0);
    expect(strayLines([]).size).toBe(0);
  });
});

describe("tope de memoria y de tiempo", () => {
  const box = (width: number, height: number): Segment[] => [
    { a: { x: 0, y: 0 }, b: { x: width, y: 0 } },
    { a: { x: width, y: 0 }, b: { x: width, y: height } },
    { a: { x: width, y: height }, b: { x: 0, y: height } },
    { a: { x: 0, y: height }, b: { x: 0, y: 0 } },
  ];

  it("la red de recorridos no crece sin límite, y en una planta normal va cada 10 cm", () => {
    const huge = buildRouteGraph(buildFloorMap(box(600, 400), []), [{ x: 1, y: 1 }]);
    expect(huge.xs.length * huge.ys.length).toBeLessThan(3_500_000);
    const normal = buildRouteGraph(buildFloorMap(box(20, 10), []), [{ x: 1, y: 1 }]);
    expect(normal.xs.length).toBeGreaterThan(200);
    expect(Math.max(...Array.from(normal.xs).slice(1).map((x, index) => x - normal.xs[index]))).toBeLessThan(0.101);
  });

  it("la imagen de la luz del modelo 3D tampoco crece sin límite", () => {
    const lightOf = (building: ReturnType<typeof analyzeBuilding>) => {
      const data = buildFloorData(building, { floorIndex: 0, part: "base" }, new SceneCache(building));
      if (data.part !== "base") throw new Error("No es la base");
      return data.base.light;
    };
    const parcel = homeWith([[-10_000, -10_000, 50_000, -10_000], [50_000, -10_000, 50_000, 30_000], [50_000, 30_000, -10_000, 30_000], [-10_000, 30_000, -10_000, -10_000]], {}, 5);
    expect(parcel.analysis.sizeM.width).toBeCloseTo(600, 0);
    const light = lightOf(parcel.building);
    expect(Math.max(light.width, light.height)).toBeLessThanOrEqual(2050);
    expect(light.width * light.texel).toBeGreaterThan(600);
    expect(lightOf(homeWith([]).building).texel).toBe(0.08);
  }, 60_000);

  it("un tramo largo en diagonal no llena la memoria al buscar huecos", () => {
    const openings = findWallOpenings([{ a: { x: 0, y: 0 }, b: { x: 1900, y: 1900 } }, { a: { x: 0, y: 0 }, b: { x: 1900, y: 1899 } }]);
    expect(openings).toEqual([]);
  });
});
