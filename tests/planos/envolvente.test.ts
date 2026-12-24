// Envolvente del edificio: la forma de cada forjado, las fachadas con sus huecos,
// las terrazas que deja un retranqueo y los petos. En el edificio de ejemplo se
// comprueba al milímetro y en planos al azar, que nada se descuadre.

import { describe, expect, it } from "vitest";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { isClosed, offsetLine, offsetRing, ringArea, snapRing, storeyShape, triangulate, type Ring, type Storey, type StoreyShape } from "@/lib/planos/envolvente";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import type { Point2 } from "@/lib/planos/dxf";
import { SceneCache } from "@/app/planos/visor/datos";
import { randomPlanSpec } from "./aleatorio";

/** Planos al azar que se miran. Para una pasada larga: ENVOLVENTE_DESDE=0 ENVOLVENTE_HASTA=400. */
const FROM = Number(process.env.ENVOLVENTE_DESDE ?? 0);
const TO = Number(process.env.ENVOLVENTE_HASTA ?? 40);

const storeysOf = (building: BuildingAnalysis): Storey[] => {
  const cache = new SceneCache(building);
  return building.floors.map((floor) => ({ floor, scene: cache.of(floor) }));
};

const lengthOf = (line: Point2[]): number => line.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - line[i].x, point.y - line[i].y), 0);
const perimeterOf = (rings: Ring[]): number => rings.reduce((sum, ring) => sum + lengthOf([...ring, ring[0]]), 0);
const areaOf = (rings: Ring[]): number => rings.reduce((sum, ring) => sum + ringArea(ring), 0);

/** Superficie de los triángulos de una superficie, y si están todos del derecho. */
function meshOf(rings: Ring[]): { area: number; upright: boolean } {
  const { points, index } = triangulate(rings);
  let area = 0;
  let upright = true;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [points[index[i]], points[index[i + 1]], points[index[i + 2]]];
    const size = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    if (size < -1e-9) upright = false;
    area += size;
  }
  return { area, upright };
}

/** Si dos lados que no se tocan se cruzan. */
function crossesItself(ring: Ring): boolean {
  const side = (a: Point2, b: Point2, c: Point2) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const count = ring.length;
  for (let i = 0; i < count; i++) {
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue;
      const [a, b, c, d] = [ring[i], ring[(i + 1) % count], ring[j], ring[(j + 1) % count]];
      if (side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9) return true;
    }
  }
  return false;
}

/** Superficie cubierta de una planta según su cuadrícula. */
const cellsArea = ({ floor }: Storey): number => floor.analysis.floor.inside.reduce((sum, cell) => sum + cell, 0) * floor.analysis.floor.grid.cell ** 2;

describe("envolvente del edificio de ejemplo", () => {
  const storeys = storeysOf(analyzeBuilding([{ name: "edificio", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]));
  const shapes: StoreyShape[] = storeys.map((storey, i) => storeyShape(storey, storeys[i - 1] ?? null, i === 0));

  it("cada forjado es un rectángulo exacto, de cara a cara de los muros", () => {
    for (const { deck } of shapes) {
      expect(deck).toHaveLength(1);
      expect(deck[0]).toHaveLength(4);
      // 16 × 17,40 m de muros a ejes, más los 15 cm de muro.
      expect(ringArea(deck[0])).toBeCloseTo(16.15 * 17.55, 0);
      for (const point of deck[0]) {
        expect(Math.min(Math.abs(point.x + 0.075), Math.abs(point.x - 16.075))).toBeLessThan(0.002);
        expect(Math.min(Math.abs(point.y + 0.075), Math.abs(point.y - 17.475))).toBeLessThan(0.002);
      }
    }
  });

  it("el ático se retranquea: deja una terraza con su peto y sin él contra la fachada", () => {
    const [ground, first, second, attic] = shapes;
    expect(ringArea(attic.covered[0])).toBeCloseTo(16.15 * 15.95, 0);
    for (const shape of [ground, first, second]) expect(shape.parapets).toEqual([]);
    expect(attic.parapets).toHaveLength(1);
    const [line] = attic.parapets;
    expect(isClosed(line)).toBe(false);
    expect(lengthOf(line)).toBeCloseTo(1.6 + 16.15 + 1.6, 1);
    // Da a la calle: por la cara de Y pequeña.
    expect(Math.min(...line.map((at) => at.y))).toBeCloseTo(-0.075, 2);
    expect(Math.max(...line.map((at) => at.y))).toBeCloseTo(1.525, 2);
  });

  it("la fachada lleva todas sus ventanas, en su sitio y sin pisarse", () => {
    storeys.forEach(({ scene, floor }, i) => {
      const holes = shapes[i].facade.flatMap((panel) => panel.holes.map((hole) => ({ panel, hole })));
      expect(holes).toHaveLength(scene.openings.filter((opening) => opening.facade).length);
      expect(shapes[i].facade).toHaveLength(4);
      for (const { panel, hole } of holes) {
        const length = Math.hypot(panel.b.x - panel.a.x, panel.b.y - panel.a.y);
        const u = { x: (panel.b.x - panel.a.x) / length, y: (panel.b.y - panel.a.y) / length };
        expect(hole.to - hole.from).toBeCloseTo(hole.opening.widthM, 2);
        // El eje del muro, justo en el eje del hueco.
        expect(hole.axisM).toBeCloseTo(0.075, 2);
        const middle = { x: (hole.opening.a.x + hole.opening.b.x) / 2 + floor.offset.x, y: (hole.opening.a.y + hole.opening.b.y) / 2 + floor.offset.y };
        const along = (hole.from + hole.to) / 2;
        const at = { x: panel.a.x + u.x * along - panel.outward.x * hole.axisM, y: panel.a.y + u.y * along - panel.outward.y * hole.axisM };
        expect(Math.hypot(at.x - middle.x, at.y - middle.y)).toBeLessThan(0.01);
      }
      for (const panel of shapes[i].facade) panel.holes.slice(1).forEach((hole, k) => expect(hole.from).toBeGreaterThan(panel.holes[k].to + 0.3));
    });
  });

  it("los paños rodean la planta entera y miran hacia fuera", () => {
    shapes.forEach(({ facade, covered }) => {
      expect(facade.reduce((sum, { a, b }) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0)).toBeCloseTo(perimeterOf(covered), 6);
      const centre = { x: 8, y: 9 };
      for (const { a, b, outward } of facade) expect((a.x + b.x - centre.x * 2) * outward.x + (a.y + b.y - centre.y * 2) * outward.y).toBeGreaterThan(0);
    });
  });
});

describe("cuentas con contornos", () => {
  const square: Ring = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
  const hole: Ring = [{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 1 }];

  it("un hueco de dentro resta", () => {
    expect(areaOf([square, hole])).toBe(11);
    expect(meshOf([square, hole])).toEqual({ area: 11, upright: true });
  });

  it("separar un contorno lo agranda por igual, y un hueco lo achica", () => {
    expect(ringArea(offsetRing(square, 0.5))).toBeCloseTo(5 * 4, 9);
    expect(ringArea(offsetRing(square, -0.5))).toBeCloseTo(3 * 2, 9);
    expect(ringArea(offsetRing(hole, 0.25))).toBeCloseTo(-0.25, 9);
    // Una línea abierta conserva sus puntas a escuadra.
    const line = offsetLine([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }], 0.1);
    [{ x: 0, y: -0.1 }, { x: 4.1, y: -0.1 }, { x: 4.1, y: 3 }].forEach((at, i) => {
      expect(line[i].x).toBeCloseTo(at.x, 9);
      expect(line[i].y).toBeCloseTo(at.y, 9);
    });
  });

  it("un contorno torpe se ajusta a las caras de los muros", () => {
    const rough: Ring = [{ x: 0.02, y: -0.02 }, { x: 4.03, y: 0.01 }, { x: 3.98, y: 3.02 }, { x: -0.01, y: 2.98 }];
    const faces = square.map((a, i) => ({ a, b: square[(i + 1) % 4] }));
    const exact = snapRing(rough, faces, 0.06);
    expect(exact).toHaveLength(4);
    exact.forEach((at, i) => expect(Math.hypot(at.x - square[i].x, at.y - square[i].y)).toBeLessThan(1e-6));
  });
});

describe("envolvente de planos al azar", () => {
  it("ni un contorno roto, ni una fachada sin sus ventanas", { timeout: 300_000 }, () => {
    const wrong: string[] = [];
    let [openings, placed] = [0, 0];
    for (let i = FROM; i < TO; i++) {
      const seed = 9000 + i * 11;
      const building = analyzeBuilding([{ name: "vivienda", source: writeDxf(generatePlan(randomPlanSpec(seed, { hard: i % 2 === 1 })).drawing) }]);
      const [storey] = storeysOf(building);
      if (!storey) continue;
      const shape = storeyShape(storey, null, true);
      const say = (text: string) => wrong.push(`plano ${seed}: ${text}`);
      const cells = cellsArea(storey);
      const deck = areaOf(shape.deck);
      if (Math.abs(deck - cells) > cells * 0.02 + 0.3) say(`el forjado mide ${deck.toFixed(1)} m² y la planta ${cells.toFixed(1)}`);
      for (const rings of [shape.deck, shape.covered]) {
        if (rings.some(crossesItself)) say("un contorno se cruza");
        const mesh = meshOf(rings);
        if (!mesh.upright || Math.abs(mesh.area - areaOf(rings)) > 0.02) say(`la superficie no cierra: ${mesh.area.toFixed(2)} y ${areaOf(rings).toFixed(2)}`);
      }
      if (areaOf(shape.covered) > deck + 0.05) say("hay más techo que suelo");
      const facades = storey.scene.openings.filter((opening) => opening.facade);
      openings += facades.length;
      const holes = shape.facade.flatMap((panel) => panel.holes);
      placed += facades.filter((opening) => holes.some((hole) => hole.opening === opening)).length;
      for (const panel of shape.facade) {
        const length = Math.hypot(panel.b.x - panel.a.x, panel.b.y - panel.a.y);
        for (const hole of panel.holes) if (hole.from < 0.03 || hole.to > length - 0.03) say("un hueco se sale de su paño");
        panel.holes.slice(1).forEach((hole, k) => {
          if (hole.from < panel.holes[k].to) say("dos huecos se pisan");
        });
      }
    }
    expect(wrong).toEqual([]);
    expect(placed / openings).toBeGreaterThan(0.97);
  });
});
