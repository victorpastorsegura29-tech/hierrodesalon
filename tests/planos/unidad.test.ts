// La unidad del dibujo cuando el archivo no la dice. El tamaño solo no basta:
// una planta de 26 m en centímetros mide lo mismo que una de 2,6 m en
// milímetros. Los muros y los textos deshacen el empate.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan, NAMING_STYLES, type PlanSpec } from "@/lib/planos/generador";

/** Plano sencillo, sin puertas dibujadas ni unidad en la cabecera. */
function plainSpec(overrides: Pick<PlanSpec, "xs" | "ys" | "cells" | "rooms" | "wallM" | "unit">): PlanSpec {
  return {
    wallStyle: "lines",
    doors: [],
    windows: [],
    points: [],
    naming: NAMING_STYLES[0],
    declareUnit: false,
    origin: { x: 0, y: 0 },
    extras: { furniture: false, dimensions: false, frame: false, legend: false, hiddenLayer: false, areaTexts: false, mtext: false, centeredText: false },
    ...overrides,
  };
}

const BIG = {
  xs: [0, 6.5, 13, 19.5, 26],
  ys: [0, 4.5, 9],
  cells: [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
  ],
  rooms: ["Salón", "Cocina", "Dormitorio 1", "Dormitorio 2", "Dormitorio 3", "Despacho", "Baño", "Trastero"].map((label) => ({ label, type: "other" as const })),
};

const SMALL = {
  xs: [0, 2.2],
  ys: [0, 2],
  cells: [[0]],
  rooms: [{ label: "Baño", type: "bathroom" as const }],
};

function unitOf(spec: PlanSpec) {
  const analysis = analyzePlan(writeDxf(generatePlan(spec).drawing));
  return { unit: analysis.unit, source: analysis.unitSource, rooms: analysis.rooms.length };
}

describe("unidad del dibujo sin declarar", () => {
  it("planta grande en centímetros, muros de doble línea", () => {
    expect(unitOf(plainSpec({ ...BIG, wallM: 0.15, unit: "cm" }))).toEqual({ unit: "cm", source: "guessed", rooms: 8 });
  });

  it("planta grande en centímetros, muros de una línea", () => {
    expect(unitOf(plainSpec({ ...BIG, wallM: 0, unit: "cm" }))).toEqual({ unit: "cm", source: "guessed", rooms: 8 });
  });

  it("planta grande en milímetros y en metros", () => {
    expect(unitOf(plainSpec({ ...BIG, wallM: 0.15, unit: "mm" }))).toEqual({ unit: "mm", source: "guessed", rooms: 8 });
    expect(unitOf(plainSpec({ ...BIG, wallM: 0.15, unit: "m" }))).toEqual({ unit: "m", source: "guessed", rooms: 8 });
  });

  it("un solo cuarto de 2 m en milímetros", () => {
    expect(unitOf(plainSpec({ ...SMALL, wallM: 0.1, unit: "mm" }))).toEqual({ unit: "mm", source: "guessed", rooms: 1 });
  });

  it("un solo cuarto de 2 m en centímetros y en metros", () => {
    expect(unitOf(plainSpec({ ...SMALL, wallM: 0.1, unit: "cm" }))).toEqual({ unit: "cm", source: "guessed", rooms: 1 });
    expect(unitOf(plainSpec({ ...SMALL, wallM: 0.1, unit: "m" }))).toEqual({ unit: "m", source: "guessed", rooms: 1 });
  });
});
