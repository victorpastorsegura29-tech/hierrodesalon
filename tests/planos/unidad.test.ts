// La unidad del dibujo cuando el archivo no la dice. El tamaño solo no basta:
// una planta de 26 m en centímetros mide lo mismo que una de 2,6 m en
// milímetros. Los muros y los textos deshacen el empate.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan, NAMING_STYLES, type PlanSpec } from "@/lib/planos/generador";
import { homeDxf, homeSpec } from "./casa-sencilla";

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

// $INSUNITS: 1 pulgadas, 4 mm, 5 cm, 6 m
describe("unidad que declara el archivo y no es la del dibujo", () => {
  const read = (unit: PlanSpec["unit"], insUnits: number, overrides: Partial<PlanSpec> = {}) => {
    const analysis = analyzePlan(homeDxf(homeSpec({ unit, ...overrides }), insUnits));
    return { unit: analysis.unit, source: analysis.unitSource, areaM2: Math.round(analysis.usefulAreaM2), codes: analysis.warnings.map((warning) => warning.code), analysis };
  };

  it.each([
    ["centímetros", "cm", 1],
    ["centímetros", "cm", 4],
    ["milímetros", "mm", 1],
    ["milímetros", "mm", 5],
    ["metros", "m", 4],
  ] as const)("dibujo en %s (%s) con el código %i: mandan las puertas", (_name, unit, insUnits) => {
    const result = read(unit, insUnits);
    expect(result).toMatchObject({ unit, source: "guessed", areaM2: 62 });
    expect(result.codes).toContain("unit-declared-implausible");
  });

  it("el aviso dice lo que medirían las puertas", () => {
    const { analysis } = read("cm", 1);
    expect(analysis.warnings.find((warning) => warning.code === "unit-declared-implausible")?.message).toBe(
      "El archivo dice que está dibujado en pulgadas, pero con esa unidad las puertas medirían 2,03 m de ancho. Se han tomado centímetros: compruébalo.",
    );
  });

  it.each([["cm", 5], ["mm", 4], ["m", 6]] as const)("si la unidad es la buena (%s), se respeta y no se avisa", (unit, insUnits) => {
    const result = read(unit, insUnits);
    expect(result).toMatchObject({ unit, source: "file", areaM2: 62 });
    expect(result.codes.filter((code) => code.startsWith("unit-"))).toEqual([]);
  });

  it("sin puertas que lo desmientan no se cambia sola: se avisa", () => {
    const result = read("cm", 1, { doors: [] });
    expect(result).toMatchObject({ unit: "in", source: "file" });
    expect(result.codes).toContain("unit-doubtful");
  });

  it("la unidad elegida a mano manda siempre", () => {
    const analysis = analyzePlan(homeDxf(homeSpec({ unit: "cm" }), 5), { unit: "mm" });
    expect(analysis).toMatchObject({ unit: "mm", unitSource: "manual" });
  });
});

describe("archivo que no se lee entero", () => {
  const codesOf = (dxf: string) => analyzePlan(dxf).warnings.filter((warning) => ["file-truncated", "unread-pieces"].includes(warning.code));

  it("un archivo cortado se mide, pero avisa de que falta parte", () => {
    const dxf = homeDxf();
    expect(codesOf(dxf)).toEqual([]);
    const cut = codesOf(dxf.slice(0, Math.floor(dxf.length * 0.95)));
    expect(cut.map((warning) => warning.code)).toEqual(["file-truncated"]);
  });

  it("avisa de las líneas múltiples que pueden ser tabiques, y no de las del mobiliario", () => {
    const mline = (layer: string) => `0\r\nMLINE\r\n8\r\n${layer}\r\n`;
    const withMlines = (layer: string) => homeDxf().replace("ENTITIES\r\n", `ENTITIES\r\n${mline(layer)}${mline(layer)}`);
    const [warning, ...rest] = codesOf(withMlines("TABIQUES"));
    expect(rest).toEqual([]);
    expect(warning).toMatchObject({ code: "unread-pieces", message: expect.stringContaining("2 líneas múltiples (MLINE) que no se pueden leer") });
    expect(codesOf(withMlines("MOBILIARIO"))).toEqual([]);
  });
});
