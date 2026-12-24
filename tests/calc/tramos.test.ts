// Lo que el reglamento admite y pide en cada tramo. Fuentes leídas en el BOE
// (BOE-A-2002-18099): ITC-BT-14 (apdos. 1 y 3), ITC-BT-15 (apdos. 1 a 3),
// ITC-BT-07 (apdo. 1), ITC-BT-09 (apdo. 5.2.1), ITC-BT-25 (apdo. 3) e ITC-BT-26.

import { describe, expect, it } from "vitest";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { calculateCableSection, INSTALLATION_METHODS, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { stretchAllowsMethod, stretchMinimum } from "@/lib/calc/tramos";
import { calculateDossier } from "@/lib/documentos/calculo";
import { exampleDossier } from "@/lib/documentos/expediente";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { generalLineRow } from "@/lib/normativa/edificios";

const line: CableSectionInput = {
  lineType: "threePhase",
  load: { kind: "power", powerW: 20_000 },
  powerFactor: 0.9,
  lengthM: 5,
  material: "aluminium",
  insulation: "XLPE",
  stretch: "lgaPartial",
  method: "D1",
  ambientC: null,
  groupedCircuits: 1,
};
const run = (changes: Partial<CableSectionInput>) => calculateCableSection({ ...line, ...changes }, NORMATIVE_AMPACITY_DATA);
const solve = (changes: Partial<CableSectionInput>) => {
  const outcome = run(changes);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome.result;
};
const codes = (changes: Partial<CableSectionInput>) => solve(changes).warnings.map((warning) => warning.code);

describe("montajes de la LGA y de la derivación individual", () => {
  it("solo en tubo, canal o conducto de obra; enterradas, bajo tubo", () => {
    const allowed = (stretch: CableSectionInput["stretch"]) => INSTALLATION_METHODS.filter((method) => stretchAllowsMethod(stretch, method));
    expect(allowed("lgaConcentrated")).toEqual(["A1", "B1", "D1"]);
    expect(allowed("diSingleUser")).toEqual(["A1", "A2", "B1", "B2", "D1"]);
    expect(allowed("otherPower")).toEqual([...INSTALLATION_METHODS]);
  });

  it.each(["C", "D2", "E", "F"] as const)("con el método %s no da una sección", (method) => {
    for (const stretch of ["lgaConcentrated", "lgaPartial", "diSingleUser"] as const) {
      expect(run({ stretch, method, material: "copper" })).toMatchObject({ ok: false, code: "not-allowed" });
    }
  });
});

describe("línea general de aluminio (ITC-BT-14, tabla 1)", () => {
  it("la fase de 16 mm² lleva neutro de 16, no de 10", () => {
    expect(solve({})).toMatchObject({ sectionMm2: 16, generalLine: { neutralMm2: 16, conduitMm: 75 } });
    expect(generalLineRow(16, "copper")).toMatchObject({ neutralMm2: 10, conduitMm: 75 });
    expect(generalLineRow(25, "aluminium")).toMatchObject({ neutralMm2: 16, conduitMm: 110 });
    expect(generalLineRow(300, "aluminium")).toBeUndefined();
  });
});

describe("mínimos con el cable enterrado (ITC-BT-07, apdo. 1)", () => {
  it("la derivación individual de aluminio bajo tubo sube a 16 mm²", () => {
    expect(stretchMinimum("diSingleUser", "aluminium", true)?.sectionMm2).toBe(16);
    expect(stretchMinimum("diSingleUser", "copper", true)?.sectionMm2).toBe(6);
    const result = solve({ stretch: "diSingleUser", lineType: "singlePhase", load: { kind: "power", powerW: 5750 }, powerFactor: 1, lengthM: 10 });
    expect(result).toMatchObject({ sectionMm2: 16, governing: "stretchMinimum" });
  });

  it("en la instalación interior avisa, sin cambiar el cálculo", () => {
    const lighting = { stretch: "otherLighting", material: "copper", lineType: "singlePhase", load: { kind: "power", powerW: 500 }, lengthM: 30 } as const;
    const result = solve(lighting);
    expect(result.sectionMm2).toBe(1.5);
    const warning = result.warnings.find((candidate) => candidate.code === "buried-minimum");
    expect(warning?.message).toContain("6 mm²");
    expect(warning?.message).toContain("ITC-BT-09");
    expect(solve({ ...lighting, stretch: "otherPower" }).warnings.find((candidate) => candidate.code === "buried-minimum")?.message).not.toContain("ITC-BT-09");
    // Al aire, o con 6 mm² o más, no hay nada que avisar
    expect(codes({ ...lighting, method: "B1" })).not.toContain("buried-minimum");
    expect(codes({ ...lighting, load: { kind: "power", powerW: 10_000 } })).not.toContain("buried-minimum");
  });

  it("alumbrado con aluminio: recuerda que el exterior es de cobre", () => {
    expect(codes({ stretch: "otherLighting", load: { kind: "power", powerW: 40_000 } })).toContain("outdoor-lighting-copper");
  });
});

describe("vivienda: conductores de cobre (ITC-BT-25 e ITC-BT-26)", () => {
  it("la sección de cable no admite aluminio y la caída de tensión avisa", () => {
    expect(run({ stretch: "dwelling" })).toMatchObject({ ok: false, code: "not-allowed" });
    const drop = (stretch: "dwelling" | "diSingleUser" | "otherPower", sectionMm2: number) =>
      calculateVoltageDrop({ lineType: "singlePhase", load: { kind: "power", powerW: 3000 }, lengthM: 10, sectionMm2, material: "aluminium", insulation: "XLPE", stretch }).warnings.map((warning) => warning.code);
    expect(drop("dwelling", 2.5)).toContain("dwelling-aluminium");
    expect(drop("otherPower", 2.5)).not.toContain("dwelling-aluminium");
    expect(drop("diSingleUser", 10)).toContain("buried-aluminium-minimum");
    expect(drop("diSingleUser", 16)).not.toContain("buried-aluminium-minimum");
  });

  it("la memoria marca el aluminio y los montajes que no recoge el reglamento", () => {
    const dossier = exampleDossier("dwelling", "2026-12-14");
    const found = () => calculateDossier(dossier).checks.map((check) => check.code);
    expect(found()).not.toContain("dwelling-aluminium");
    expect(found()).not.toContain("di-method");
    dossier.circuits[0].material = "aluminium";
    dossier.link.di.method = "E";
    dossier.link.lga.present = true;
    dossier.link.lga.method = "B2";
    expect(found()).toEqual(expect.arrayContaining(["dwelling-aluminium", "di-method", "lga-method"]));
  });
});
