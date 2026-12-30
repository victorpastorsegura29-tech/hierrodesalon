// Tests de E2 · Sección de cable con las tablas que usa la web: la tabla 1 de
// la ITC-BT-19 (al aire), las tablas 4 y 5 de la ITC-BT-07 (enterrados) y las
// tablas D, E y H de la guía del Ministerio (enterrados bajo tubo y agrupados).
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
  conditionsFor,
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

function table(
  method: InstallationMethod,
  insulation: Insulation,
  loadedConductors: LoadedConductors,
  material: "copper" | "aluminium" = "copper",
  cable?: "singleCore" | "multiCore",
): AmpacityTable {
  const found = NORMATIVE_AMPACITY_DATA.tables.find(
    (candidate) =>
      candidate.method === method &&
      candidate.insulation === insulation &&
      candidate.loadedConductors === loadedConductors &&
      candidate.material === material &&
      candidate.cable === cable,
  );
  if (!found) throw new Error(`No hay tabla ${method} ${insulation} ${loadedConductors}`);
  return found;
}

const isBuried = (candidate: AmpacityTable) => candidate.method === "D1" || candidate.method === "D2";
const airTables = NORMATIVE_AMPACITY_DATA.tables.filter((candidate) => !isBuried(candidate));
const ampacity = (candidate: AmpacityTable, sectionMm2: number) => candidate.rows.find((row) => row.sectionMm2 === sectionMm2)?.ampacityA;

describe("Tablas de la web · tabla 1 de la ITC-BT-19", () => {
  it("hay una tabla por cada casilla con columna de la tabla 1: 28, todas de cobre", () => {
    // Filas A, A2, B, B2, C y E: 2 aislamientos × 2 y 3 conductores = 4 tablas cada una (24)
    // Filas F y G: solo 3 conductores = 2 tablas cada una (4)
    expect(airTables).toHaveLength(28);
    expect(airTables.every((candidate) => candidate.material === "copper")).toBe(true);
    expect(NORMATIVE_AMPACITY_DATA.tables.every((candidate) => candidate.rows.length > 0)).toBe(true);
  });

  it("cada tabla copia su columna sin tocar un número", () => {
    const toBt19: Record<InstallationMethod, Bt19Method | null> = {
      A1: "A", A2: "A2", B1: "B", B2: "B2", C: "C", D1: null, D2: null, E: "E", F: "F", G: "G",
    };
    for (const candidate of airTables) {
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

  it("aire a 40 °C, con los factores de temperatura de la tabla 13 de la ITC-BT-07", () => {
    const air = conditionsFor(NORMATIVE_AMPACITY_DATA, "B1");
    expect(air?.referenceC).toBe(40);
    const factor = (insulation: Insulation, ambientC: number) => air?.temperatureFactors[insulation].find((row) => row.ambientC === ambientC)?.factor;
    // BOE, ITC-BT-07, tabla 13: 90 °C → 1,27 … 0,77 · 70 °C → 1,41 … 0,58
    expect([factor("XLPE", 10), factor("XLPE", 30), factor("XLPE", 40), factor("XLPE", 60)]).toEqual([1.27, 1.1, 1, 0.77]);
    expect([factor("PVC", 10), factor("PVC", 30), factor("PVC", 40), factor("PVC", 50)]).toEqual([1.41, 1.15, 1, 0.81]);
    expect(AMPACITY_SCOPE_NOTE).toContain("cobre y aire a 40 °C");
  });

  it("agrupamiento: la disposición de la tabla E que va con cada método", () => {
    const ids = (method: InstallationMethod) => conditionsFor(NORMATIVE_AMPACITY_DATA, method)?.groupings.map((item) => item.id);
    expect(ids("B1")).toEqual(["embedded"]);
    expect(ids("C")).toEqual(["surface", "ceiling"]);
    expect(ids("E")).toEqual(["perforatedTray", "ladder"]);
    expect(ids("G")).toEqual([]); // cables separados: la tabla E no vale
  });

  it("el método G se acepta en el formulario", () => {
    expect(cableSectionInputSchema.safeParse({ ...dwelling, lineType: "threePhase", method: "G" }).success).toBe(true);
  });
});

describe("Tablas de la web · cables enterrados", () => {
  it("sin tubo (D2): tablas 4 y 5 de la ITC-BT-07, y 1,225 con dos conductores", () => {
    // BOE, tabla 5 (cobre): 16 mm² → terna 125 (XLPE) y 110 (PVC); tripolar 115 y 97
    expect(ampacity(table("D2", "XLPE", 3, "copper", "singleCore"), 16)).toBe(125);
    expect(ampacity(table("D2", "PVC", 3, "copper", "singleCore"), 16)).toBe(110);
    expect(ampacity(table("D2", "XLPE", 3, "copper", "multiCore"), 16)).toBe(115);
    expect(ampacity(table("D2", "PVC", 3, "copper", "multiCore"), 16)).toBe(97);
    // Tabla 4 (aluminio): empieza en 16 mm² · 240 mm² → 430 en terna XLPE
    expect(table("D2", "XLPE", 3, "aluminium", "singleCore").rows[0]).toEqual({ sectionMm2: 16, ampacityA: 97 });
    expect(ampacity(table("D2", "XLPE", 3, "aluminium", "singleCore"), 240)).toBe(430);
    expect(ampacity(table("D2", "XLPE", 2, "copper", "multiCore"), 16)).toBeCloseTo(115 * 1.225, 9);
  });

  it("bajo tubo (D1): tabla D de la guía, solo con XLPE", () => {
    expect(ampacity(table("D1", "XLPE", 3), 16)).toBe(82);
    expect(ampacity(table("D1", "XLPE", 2), 16)).toBe(100);
    expect(ampacity(table("D1", "XLPE", 3, "aluminium"), 95)).toBe(175);
    expect(NORMATIVE_AMPACITY_DATA.tables.some((candidate) => candidate.method === "D1" && candidate.insulation === "PVC")).toBe(false);
  });

  it("en todas las tablas la intensidad crece con la sección, y el aluminio admite menos que el cobre", () => {
    for (const candidate of NORMATIVE_AMPACITY_DATA.tables) {
      candidate.rows.forEach((row, index) => {
        if (index > 0) expect(row.ampacityA, `${candidate.reference} ${row.sectionMm2}`).toBeGreaterThan(candidate.rows[index - 1].ampacityA);
      });
      if (candidate.material !== "aluminium") continue;
      const copper = table(candidate.method, candidate.insulation, candidate.loadedConductors, "copper", candidate.cable);
      for (const row of candidate.rows) expect(row.ampacityA).toBeLessThan(ampacity(copper, row.sectionMm2) ?? 0);
    }
  });
});

describe("calculateCableSection · ejemplos con la tabla 1 de la ITC-BT-19", () => {
  it("Vivienda, 3.680 W a 25 m en tubo empotrado: 2,5 mm² y 16 A", () => {
    // Ib = 3.680 / 230 = 16 A
    // Por intensidad (fila B, PVC, 2 cond.): 1,5 mm² → 15 A (< 16) · 2,5 mm² → 21 A  →  2,5 mm²
    // Por caída: con 2,5 mm², e = 2 · 25 · 3.680 / (48 · 2,5 · 230) = 6,667 V = 2,90 % (≤ 3 %)
    //            con 1,5 mm², 11,11 V = 4,83 % (> 3 %)  →  2,5 mm²
    // Protección: 16 A ≤ In ≤ 21 A → 16 A · Conductor de protección: 2,5 mm²
    const result = solve({ ...dwelling, circuit: "C2" });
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
  it("aluminio al aire: no está en ninguna tabla gratuita", () => {
    const outcome = failure({ ...dwelling, stretch: "otherPower", material: "aluminium" });
    expect(outcome.code).toBe("missing-table");
    expect(outcome.message).toContain("método B1 con aluminio");
  });

  it("unipolares al aire en monofásica (F con 2 conductores): la tabla no lo trae", () => {
    const outcome = failure({ ...dwelling, method: "F" });
    expect(outcome.code).toBe("missing-table");
    expect(outcome.message).toContain("método F");
  });

  it("enterrado bajo tubo con PVC: la guía solo da XLPE", () => {
    expect(failure({ ...dwelling, method: "D1" }).code).toBe("missing-table");
  });

  it("una temperatura que no está en la tabla o más circuitos de los que recoge", () => {
    expect(failure({ ...dwelling, ambientC: 42 }).code).toBe("missing-temperature-factor");
    expect(failure({ ...dwelling, groupedCircuits: 21 }).code).toBe("missing-grouping-factor");
    // Cables separados al aire (G): sin factor de agrupamiento
    expect(failure({ ...dwelling, lineType: "threePhase", method: "G", groupedCircuits: 2 }).code).toBe("missing-grouping-factor");
  });
});

describe("calculateCableSection · factores de corrección", () => {
  it("tres circuitos en el mismo tubo a 40 °C: 0,70", () => {
    // Ib = 16 A · Iz de 2,5 mm² = 21 · 0,7 = 14,7 (< 16) · 4 mm² = 27 · 0,7 = 18,9 → 4 mm² y 16 A
    const result = solve({ ...dwelling, lengthM: 10, groupedCircuits: 3 });
    expect(result.groupingFactor).toBe(0.7);
    expect(result.sectionMm2).toBe(4);
    expect(result.correctedAmpacityA).toBeCloseTo(18.9, 9);
    expect(result.breakerA).toBe(16);
  });

  it("cinco circuitos: se toma la fila de seis, que es más desfavorable (0,55)", () => {
    expect(solve({ ...dwelling, lengthM: 10, groupedCircuits: 5 }).groupingFactor).toBe(0.55);
  });

  it("al aire a 50 °C con XLPE: 0,90; y a 30 °C sube", () => {
    const base: CableSectionInput = { ...dwelling, insulation: "XLPE", lengthM: 10 };
    expect(solve({ ...base, ambientC: 50 }).temperatureFactor).toBe(0.9);
    expect(solve({ ...base, ambientC: 30 }).temperatureFactor).toBe(1.1);
  });

  it("un solo cable bajo el techo ya lleva 0,95", () => {
    expect(solve({ ...dwelling, method: "C", arrangement: "ceiling" }).groupingFactor).toBe(0.95);
    expect(solve({ ...dwelling, method: "C", arrangement: "surface" }).groupingFactor).toBe(1);
  });

  it("enterrado sin tubo: terreno, profundidad, temperatura y dos ternas juntas", () => {
    // Trifásica de 100 A, terna XLPE: 0,96 (30 °C) · 0,80 (dos ternas en contacto) · 0,75 (2 K·m/W) · 0,97 (1 m) = 0,558720
    // 35 mm²: 190 · 0,55872 = 106,2 A ≥ 100 · 25 mm²: 160 · 0,55872 = 89,4 A
    const result = solve({
      ...dwelling,
      lineType: "threePhase",
      load: { kind: "current", currentA: 100 },
      lengthM: 20,
      insulation: "XLPE",
      stretch: "otherPower",
      method: "D2",
      ambientC: 30,
      groupedCircuits: 2,
      arrangement: "zanja-0",
      soilResistivityKmW: 2,
      depthM: 1,
    });
    expect(result.correctionFactor).toBeCloseTo(0.55872, 9);
    expect(result.sectionMm2).toBe(35);
    expect(result.correctedAmpacityA).toBeCloseTo(106.1568, 6);
    expect(result.breakerA).toBe(100);
  });
});

describe("calculateCableSection · derivación individual (ejemplos de la Guía BT-15)", () => {
  // La guía resuelve derivaciones monofásicas con contadores centralizados (1 %) y γ 48:
  //   5.750 W: 10 m → 4,52 mm² → 6 · 22 m → 9,96 → 10 · 35 m → 15,85 → 16
  //   9.200 W: 10 m → 7,2 → 10 · 22 m → 15,9 → 16 · 35 m → 25,3 → 35
  const line = (powerW: number, lengthM: number) =>
    solve({ ...dwelling, load: { kind: "power", powerW }, lengthM, stretch: "diConcentrated" }).sectionByVoltageDropMm2;

  it("5.750 W a 10, 22 y 35 m", () => {
    expect([line(5750, 10), line(5750, 22), line(5750, 35)]).toEqual([6, 10, 16]);
  });

  it("9.200 W a 10, 22 y 35 m", () => {
    expect([line(9200, 10), line(9200, 22), line(9200, 35)]).toEqual([10, 16, 35]);
  });

  it("nunca por debajo de 6 mm², aunque sea muy corta", () => {
    const result = solve({ ...dwelling, load: { kind: "power", powerW: 3450 }, lengthM: 3, stretch: "diConcentrated" });
    expect(result.sectionByAmpacityMm2).toBe(1.5);
    expect(result.sectionByVoltageDropMm2).toBe(1.5);
    expect(result.stretchMinimumMm2).toBe(6);
    expect(result.sectionMm2).toBe(6);
    expect(result.governing).toBe("stretchMinimum");
    expect(result.warnings.map((warning) => warning.code)).toContain("individual-line-extras");
  });
});

describe("calculateCableSection · línea general de alimentación", () => {
  it("lleva fusibles, neutro y tubo en vez de magnetotérmico y conductor de protección", () => {
    // 50 kW con cos φ 0,9: Ib = 50.000 / (√3 · 400 · 0,9) = 80,19 A → fusible de 100 A
    // 1,60 · 100 = 160 ≤ 1,45 · Iz → Iz ≥ 110,3 A · fila B, XLPE, 3 cond.: 25 mm² → 106 A (no) · 35 mm² → 131 A
    const result = solve({
      ...dwelling,
      lineType: "threePhase",
      load: { kind: "power", powerW: 50_000 },
      powerFactor: 0.9,
      lengthM: 10,
      insulation: "XLPE",
      stretch: "lgaConcentrated",
    });
    expect(result.designCurrentA).toBeCloseTo(80.19, 2);
    expect(result.fuseA).toBe(100);
    expect(result.breakerA).toBeNull();
    expect(result.governing).toBe("protection");
    expect(result.sectionMm2).toBe(35);
    expect(1.6 * 100).toBeLessThanOrEqual(1.45 * result.correctedAmpacityA);
    // ITC-BT-14, tabla 1: fase de 35 mm² → neutro de 16 mm² y tubo de 110 mm
    expect(result.generalLine).toEqual({ neutralMm2: 16, conduitMm: 110 });
    expect(result.steps.some((step) => step.title.includes("Conductor de protección"))).toBe(false);
    expect(result.warnings.map((warning) => warning.code)).not.toContain("general-line-protective-conductor");
  });

  it("con los contadores por plantas avisa de que lleva conductor de protección (ITC-BT-14, apdo. 1)", () => {
    const result = solve({ ...dwelling, lineType: "threePhase", load: { kind: "power", powerW: 50_000 }, powerFactor: 0.9, lengthM: 10, insulation: "XLPE", stretch: "lgaPartial" });
    // Fase de 35 mm² → 16 mm² de protección (ITC-BT-18)
    expect(result.sectionMm2).toBe(35);
    expect(result.warnings.find((warning) => warning.code === "general-line-protective-conductor")?.message).toContain(": 16 mm² como mínimo");
  });
});

describe("calculateCableSection · motores y lámparas de descarga", () => {
  it("motor: el cable se elige con el 125 %, pero el interruptor y la caída con la intensidad real", () => {
    // 17 A · 1,25 = 21,25 A > 21 A de 2,5 mm² → 4 mm² (sin la regla bastaría con 2,5) · In = 20 A
    const motor = solve({ ...dwelling, load: { kind: "current", currentA: 17 }, lengthM: 5, loadRule: "motor" });
    const plain = solve({ ...dwelling, load: { kind: "current", currentA: 17 }, lengthM: 5 });
    expect(motor.cableCurrentA).toBeCloseTo(21.25, 9);
    expect([plain.sectionMm2, motor.sectionMm2]).toEqual([2.5, 4]);
    expect(motor.breakerA).toBe(20);
    expect(motor.voltageDropPercent).toBeLessThan(plain.voltageDropPercent);
    expect(motor.warnings.map((warning) => warning.code)).toContain("motor-protection");
  });

  it("descarga: 1,8 VA por vatio, sin contar otra vez el cos φ", () => {
    // 2.000 W → 3.600 VA → 15,65 A
    const result = solve({ ...dwelling, load: { kind: "power", powerW: 2000 }, powerFactor: 0.9, lengthM: 10, stretch: "otherLighting", loadRule: "discharge" });
    expect(result.designCurrentA).toBeCloseTo(3600 / 230, 9);
    // e = 2 · 10 · 3.600 / (48 · 2,5 · 230) = 2,609 V = 1,134 %
    expect(result.sectionMm2).toBe(2.5);
    expect(result.voltageDropPercent).toBeCloseTo(1.134, 3);
  });
});
