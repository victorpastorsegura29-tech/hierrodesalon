// Bombas de extracción o elevación de agua en «¿Memoria o proyecto?».
// ITC-BT-04, apdo. 3.1, grupo b: piden proyecto si P > 10 kW, y esa P es la de
// las bombas, no la de toda la vivienda. Añadir una bomba no es ampliar una que
// ya existía (apdo. 3.2 a): se compara como una instalación nueva, igual que
// las placas y que en /documentos.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocRequirementCalculator } from "@/app/electricidad/mtd-o-proyecto/calculator";
import { calculateDocRequirement } from "@/lib/calc/mtd-proyecto";
import { emptyDossier } from "@/lib/documentos/expediente";
import { documentationFor } from "@/lib/documentos/requisitos";

/** Unifamiliar con una bomba de agua de esa potencia (`null` = sin saberla). */
function house(work: "new" | "extension", totalKw: number, pumpKw: number | null) {
  const input = {
    kind: "detachedDwelling" as const,
    work,
    hadProject: null,
    previousProjectKw: null,
    majorModification: null,
    powerKw: totalKw,
    parkingSpaces: null,
    humidOrDusty: false,
    wet: false,
    generators: false,
    generatorsKw: null,
    waterPumps: { powerKw: pumpKw },
    fireRisk: false,
    pool: null,
    poolKw: null,
    ev: null,
  };
  return calculateDocRequirement(input);
}

/** Lo mismo escrito en /documentos. */
function dossier(work: "new" | "extension", totalKw: number, pumpKw: number | null) {
  const draft = emptyDossier("2026-12-29");
  draft.kind = "detachedDwelling";
  draft.work = work;
  draft.otherInstallations = [{ type: "waterPumps", description: "", powerKw: pumpKw }];
  return documentationFor(draft, totalKw * 1000);
}

const groupB = (result: ReturnType<typeof house>) => result.findings.find((finding) => finding.group === "b");

describe("bombas de agua (ITC-BT-04, grupo b)", () => {
  it("la pantalla las pregunta aparte de los locales húmedos", () => {
    const labels = renderToStaticMarkup(createElement(DocRequirementCalculator)).match(/<label[\s\S]*?<\/label>/g)!;
    const humid = labels.filter((label) => /húmedos/i.test(label));
    const pumps = labels.filter((label) => /bombas de agua/i.test(label));
    expect(humid).toHaveLength(1);
    expect(pumps).toHaveLength(1);
    expect(pumps[0]).not.toBe(humid[0]);
  });

  it.each([
    ["extension", 9.2],
    ["new", 14.49],
  ] as const)("una de 1 kW en una unifamiliar (%s, %s kW en total): memoria, por su propia potencia", (work, totalKw) => {
    const result = house(work, totalKw, 1);
    expect(result).toMatchObject({ document: "mtd", undecided: false });
    expect(groupB(result)).toMatchObject({ powerKw: 1, requiresProject: false });
  });

  it("proyecto a partir de 10 kW de bombas", () => {
    expect(groupB(house("new", 14.49, 10))).toMatchObject({ requiresProject: false });
    expect(house("new", 14.49, 10.1).document).toBe("project");
    expect(house("extension", 14.49, 10.1).document).toBe("project");
  });

  it("al ampliar, avisa de que ampliar unas bombas que ya existían lo pide siempre", () => {
    expect(house("extension", 9.2, 1).pending.join(" ")).toContain("3.2 a");
  });

  it("sin su potencia, falta un dato si el total pasa de 10 kW", () => {
    expect(house("new", 14.49, null)).toMatchObject({ document: "mtd", undecided: true });
    expect(house("new", 9.2, null)).toMatchObject({ document: "mtd", undecided: false });
  });

  it("dice lo mismo que /documentos", () => {
    for (const work of ["new", "extension"] as const) {
      for (const totalKw of [9.2, 14.49]) {
        for (const pumpKw of [null, 1, 10, 10.1]) {
          expect(house(work, totalKw, pumpKw), `${work}, ${totalKw} kW, bomba de ${pumpKw} kW`).toEqual(dossier(work, totalKw, pumpKw));
        }
      }
    }
  });
});
