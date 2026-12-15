// Tests de E2 · Sección de cable con las tablas que usa la web: la tabla 1 de
// la ITC-BT-19 (cobre, aire a 40 °C, un solo circuito), publicada en el BOE.
//
// Valores de la tabla 1 que se usan aquí (A, cobre):
//   Fila B · PVC · 2 conductores (columna 5): 1,5→15 · 2,5→21 · 4→27 · 6→36 · 10→50 · 16→66 · 25→84
//   Fila E · XLPE · 3 conductores (columna 9): 2,5→29 · 10→68 · 16→91 · 25→116
//   Fila F · PVC · 3 conductores (columna 7): empieza en 25→96
//   Fila G · XLPE · 3 conductores (columna 11): 25→166 · 300→821
//   Fila A · PVC · 3 conductores (columna 2, la del método A1): 1,5→11,5 … 50→94
//
// Valores normativos ya comprobados que también intervienen:
//   γ cobre 48 con PVC (70 °C) · límite de caída del 3 % en vivienda y del 5 % en fuerza

import { describe, expect, it } from "vitest";
import {
  calculateCableSection,
  cableSectionInputSchema,
  type CableSectionInput,
  type CableSectionResult,
} from "@/lib/calc/seccion-cable";
import { BT19_COLUMN, bt19Ampacity, type Bt19Method } from "@/lib/normativa/itc-bt-19";
import {
  AMPACITY_SCOPE_NOTE,
  NORMATIVE_AMPACITY_DATA,
  type AmpacityTable,
  type InstallationMethod,
  type Insulation,
  type LoadedConductors,
} from "@/lib/normativa/intensidades";

/** Circuito de vivienda: monofásico, 3.680 W (16 A), cobre con PVC en tubo empotrado (B1 = fila B). */
const dwelling: CableSectionInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3680 },
  powerFactor: 1,
  lengthM: 25,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
};

function solve(input: CableSectionInput): CableSectionResult {
  const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
  if (!outcome.ok) throw new Error(`Sin solución: ${outcome.code} · ${outcome.message}`);
  return outcome.result;
}

function failure(input: CableSectionInput): { code: string; message: string } {
  const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
  if (outcome.ok) throw new Error("Se esperaba que no hubiera solución");
  return { code: outcome.code, message: outcome.message };
}

function table(method: InstallationMethod, insulation: Insulation, loadedConductors: LoadedConductors): AmpacityTable {
  const found = NORMATIVE_AMPACITY_DATA.tables.find(
    (candidate) =>
      candidate.method === method && candidate.insulation === insulation && candidate.loadedConductors === loadedConductors,
  );
  if (!found) throw new Error(`No hay tabla ${method} ${insulation} ${loadedConductors}`);
  return found;
}

describe("Tablas de la web · tabla 1 de la ITC-BT-19", () => {
  it("hay una tabla por cada casilla con columna de la tabla 1: 28, todas de cobre", () => {
    // Filas A, A2, B, B2, C y E: 2 aislamientos × 2 y 3 conductores = 4 tablas cada una (24)
    // Filas F y G: solo 3 conductores = 2 tablas cada una (4)
    expect(NORMATIVE_AMPACITY_DATA.tables).toHaveLength(28);
    expect(NORMATIVE_AMPACITY_DATA.tables.every((candidate) => candidate.material === "copper")).toBe(true);
    expect(NORMATIVE_AMPACITY_DATA.tables.every((candidate) => candidate.rows.length > 0)).toBe(true);
  });

  it("cada tabla copia su columna sin tocar un número", () => {
    const toBt19: Record<InstallationMethod, Bt19Method | null> = {
      A1: "A", A2: "A2", B1: "B", B2: "B2", C: "C", D1: null, D2: null, E: "E", F: "F", G: "G",
    };
    for (const candidate of NORMATIVE_AMPACITY_DATA.tables) {
      const bt19Method = toBt19[candidate.method];
      expect(bt19Method, candidate.method).not.toBeNull();
      const column = BT19_COLUMN[bt19Method!][candidate.insulation][candidate.loadedConductors];
      expect(candidate.reference).toBe(`ITC-BT-19, tabla 1, columna ${column} (cobre, 40 °C)`);
      for (const row of candidate.rows) {
        expect(row.ampacityA, `${candidate.reference} · ${row.sectionMm2} mm²`).toBe(
          bt19Ampacity(bt19Method!, candidate.insulation, candidate.loadedConductors, row.sectionMm2),
        );
      }
    }
  });

  it("valores sueltos leídos en la imagen del BOE", () => {
    const b1 = table("B1", "PVC", 2).rows.map((row) => [row.sectionMm2, row.ampacityA]);
    expect(b1.slice(0, 7)).toEqual([[1.5, 15], [2.5, 21], [4, 27], [6, 36], [10, 50], [16, 66], [25, 84]]);

    const a1 = table("A1", "PVC", 3).rows;
    expect(a1).toHaveLength(9); // la columna 2 llega hasta 50 mm²
    expect(a1[0]).toEqual({ sectionMm2: 1.5, ampacityA: 11.5 });
    expect(a1[a1.length - 1]).toEqual({ sectionMm2: 50, ampacityA: 94 });

    const g = table("G", "XLPE", 3).rows;
    expect(g[0]).toEqual({ sectionMm2: 25, ampacityA: 166 });
    expect(g[g.length - 1]).toEqual({ sectionMm2: 300, ampacityA: 821 });
  });

  it("F y G: solo trifásica y desde 25 mm², con su aviso", () => {
    for (const method of ["F", "G"] as const) {
      for (const insulation of ["PVC", "XLPE"] as const) {
        const singleCore = table(method, insulation, 3);
        expect(singleCore.rows[0].sectionMm2).toBe(25);
        expect(singleCore.notes?.[0]).toContain("a partir de 25 mm²");
        expect(
          NORMATIVE_AMPACITY_DATA.tables.some(
            (candidate) => candidate.method === method && candidate.insulation === insulation && candidate.loadedConductors === 2,
          ),
        ).toBe(false);
      }
    }
  });

  it("D1 y D2 (enterrados) no están: la ITC-BT-19 no los trae", () => {
    expect(NORMATIVE_AMPACITY_DATA.tables.some((candidate) => candidate.method === "D1" || candidate.method === "D2")).toBe(false);
  });

  it("40 °C de referencia y sin factores de corrección (son de la UNE)", () => {
    expect(NORMATIVE_AMPACITY_DATA.referenceAmbientC).toBe(40);
    expect(NORMATIVE_AMPACITY_DATA.temperatureFactors).toEqual({ PVC: [], XLPE: [] });
    expect(NORMATIVE_AMPACITY_DATA.groupingFactors).toEqual([]);
    expect(AMPACITY_SCOPE_NOTE).toContain("cobre, aire a 40 °C y un solo circuito");
  });

  it("el método G se acepta en el formulario", () => {
    expect(cableSectionInputSchema.safeParse({ ...dwelling, lineType: "threePhase", method: "G" }).success).toBe(true);
  });
});

describe("calculateCableSection · ejemplos con la tabla 1 de la ITC-BT-19", () => {
  it("Vivienda, 3.680 W a 25 m en tubo empotrado: 2,5 mm² y 16 A", () => {
    // Ib = 3.680 / 230 = 16 A
    // Por intensidad (fila B, PVC, 2 cond.): 1,5 mm² → 15 A (< 16) · 2,5 mm² → 21 A  →  2,5 mm²
    // Por caída: con 2,5 mm², e = 2 · 25 · 3.680 / (48 · 2,5 · 230) = 6,667 V = 2,90 % (≤ 3 %)
    //            con 1,5 mm², 11,11 V = 4,83 % (> 3 %)  →  2,5 mm²
    // Protección: 16 A ≤ In ≤ 21 A → 16 A · Conductor de protección: 2,5 mm²
    const result = solve(dwelling);
    expect(result.designCurrentA).toBeCloseTo(16, 9);
    expect(result.sectionMm2).toBe(2.5);
    expect(result.governing).toBe("both");
    expect(result.tableAmpacityA).toBe(21);
    expect(result.correctedAmpacityA).toBe(21);
    expect(result.voltageDropPercent).toBeCloseTo(2.899, 3);
    expect(result.breakerA).toBe(16);
    expect(result.protectiveConductorMm2).toBe(2.5);
    expect(result.tableReference).toBe("ITC-BT-19, tabla 1, columna 5 (cobre, 40 °C)");
    expect(result.warnings).toEqual([]);
  });

  it("El ejemplo del texto de la página: el mismo circuito a 30 m pide 4 mm² por caída", () => {
    // Con 2,5 mm²: e = 2 · 30 · 3.680 / (48 · 2,5 · 230) = 8,0 V = 3,48 % (> 3 %)
    // Con 4 mm²: 5,0 V = 2,17 %  →  4 mm² (admite 27 A) · In 16 A
    const result = solve({ ...dwelling, lengthM: 30 });
    expect(result.sectionMm2).toBe(4);
    expect(result.governing).toBe("voltageDrop");
    expect(result.tableAmpacityA).toBe(27);
    expect(result.voltageDropPercent).toBeCloseTo(2.174, 3);
    expect(result.breakerA).toBe(16);
  });

  it("Trifásica de 100 A en bandeja perforada (E, XLPE): 25 mm²", () => {
    // Fila E, XLPE, 3 cond. (columna 9): 16 mm² → 91 A (< 100) · 25 mm² → 116 A  →  25 mm²
    // Caída a 20 m, muy por debajo del 5 % · In: 100 A ≤ 100 A ≤ 116 A · Protección: 16 mm²
    const result = solve({
      ...dwelling,
      lineType: "threePhase",
      load: { kind: "current", currentA: 100 },
      lengthM: 20,
      insulation: "XLPE",
      stretch: "otherPower",
      method: "E",
    });
    expect(result.sectionMm2).toBe(25);
    expect(result.tableAmpacityA).toBe(116);
    expect(result.breakerA).toBe(100);
    expect(result.protectiveConductorMm2).toBe(16);
    expect(result.tableReference).toBe("ITC-BT-19, tabla 1, columna 9 (cobre, 40 °C)");
  });

  it("Unipolares en contacto (F): aunque bastaría menos, empieza en 25 mm² y avisa", () => {
    // 40 A trifásica · fila F, PVC, 3 cond. (columna 7): la primera sección es 25 mm² → 96 A
    const result = solve({
      ...dwelling,
      lineType: "threePhase",
      load: { kind: "current", currentA: 40 },
      lengthM: 10,
      stretch: "otherPower",
      method: "F",
    });
    expect(result.sectionMm2).toBe(25);
    expect(result.tableAmpacityA).toBe(96);
    expect(result.breakerA).toBe(40);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["table-note"]);
    expect(result.warnings[0].message).toContain("UNE-HD 60364-5-52");
  });
});

describe("calculateCableSection · lo que la tabla 1 no cubre", () => {
  it("aluminio: no hay intensidades cargadas", () => {
    const outcome = failure({ ...dwelling, material: "aluminium" });
    expect(outcome.code).toBe("missing-table");
    expect(outcome.message).toBe("No hay intensidades admisibles cargadas para conductores de aluminio.");
  });

  it("unipolares al aire en monofásica (F con 2 conductores): la tabla no lo trae", () => {
    const outcome = failure({ ...dwelling, method: "F" });
    expect(outcome.code).toBe("missing-table");
    expect(outcome.message).toContain("método F");
  });

  it("cables enterrados (D1): la tabla no lo trae", () => {
    expect(failure({ ...dwelling, method: "D1" }).code).toBe("missing-table");
  });

  it("otra temperatura u otros circuitos al lado: faltan los factores de la UNE", () => {
    expect(failure({ ...dwelling, ambientC: 30 }).code).toBe("missing-temperature-factor");
    expect(failure({ ...dwelling, groupedCircuits: 2 }).code).toBe("missing-grouping-factor");
  });
});
