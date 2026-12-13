// Tests de E2 · Sección de cable.
//
// ⚠ Las intensidades admisibles de estos tests son INVENTADAS (lib/demo/intensidades-de-prueba.ts):
//   números redondos que no son los de la norma UNE-HD 60364-5-52. Sirven para
//   comprobar que el procedimiento de cálculo es correcto, no los valores de la norma.
//
// Tabla inventada B1 · cobre · PVC · 2 conductores (mm² → A):
//   1,5→10 · 2,5→20 · 4→30 · 6→40 · 10→50 · 16→60 · 25→80 · 35→100 · 50→120 · 70→150 · 95→180 · 120→200
// Otras tablas: × 0,9 con 3 conductores · × 1,2 con XLPE · × 0,8 en aluminio · método C × 1,1 · método E × 1,2
// Factores inventados: temperatura PVC 35 °C→0,9 · 40 °C→0,8 · agrupamiento 2 circuitos→0,8 · 3→0,7
//
// Valores normativos usados (pendientes de VERIFICAR en lib/normativa/rebt.ts):
//   γ cobre 48 (PVC) y 44 (XLPE) · límites 3 % vivienda y 5 % fuerza
//   Calibres: 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125 A
//   Conductor de protección: igual hasta 16 mm² · 16 mm² hasta 35 mm² · la mitad por encima

import { describe, expect, it } from "vitest";
import {
  calculateCableSection,
  cableSectionInputSchema,
  designCurrent,
  protectiveConductorSection,
  selectBreaker,
  type CableSectionInput,
  type CableSectionResult,
} from "@/lib/calc/seccion-cable";
import { DEMO_AMPACITY_DATA } from "@/lib/demo/intensidades-de-prueba";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";

/** Circuito de partida: monofásico de vivienda, 3.680 W (16 A), 10 m, cobre con PVC en tubo (B1). */
const base: CableSectionInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3680 },
  powerFactor: 1,
  lengthM: 10,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
};

/** Calcula con las tablas inventadas y exige que haya solución. */
function solve(input: CableSectionInput): CableSectionResult {
  const outcome = calculateCableSection(input, DEMO_AMPACITY_DATA);
  if (!outcome.ok) throw new Error(`Sin solución: ${outcome.code}`);
  return outcome.result;
}

describe("calculateCableSection · ejemplos resueltos a mano (con tablas inventadas)", () => {
  it("Ejemplo 1 · manda la intensidad admisible", () => {
    // Ib = 3.680 / (230 · 1) = 16 A
    // Por intensidad: 1,5 mm² admite 10 A (< 16) · 2,5 mm² admite 20 A (≥ 16)  →  2,5 mm²
    // Por caída de tensión (límite 3 %): con 1,5 mm², e = 2 · 10 · 3.680 / (48 · 1,5 · 230) = 4,444 V = 1,93 %  →  1,5 mm²
    // Sección: máx(2,5; 1,5) = 2,5 mm² · Protección: 16 A ≤ In ≤ 20 A → 16 A · Protección (PE): 2,5 mm²
    const result = solve(base);
    expect(result.designCurrentA).toBeCloseTo(16, 9);
    expect(result.loadedConductors).toBe(2);
    expect(result.correctionFactor).toBe(1);
    expect(result.sectionByAmpacityMm2).toBe(2.5);
    expect(result.sectionByVoltageDropMm2).toBe(1.5);
    expect(result.sectionMm2).toBe(2.5);
    expect(result.value).toBe(2.5);
    expect(result.governing).toBe("ampacity");
    expect(result.tableAmpacityA).toBe(20);
    expect(result.correctedAmpacityA).toBe(20);
    expect(result.breakerA).toBe(16);
    expect(result.protectiveConductorMm2).toBe(2.5);
    // Con 2,5 mm²: e = 2 · 10 · 3.680 / (48 · 2,5 · 230) = 2,667 V = 1,1594 %
    expect(result.voltageDropPercent).toBeCloseTo(1.1594, 4);
    expect(result.voltageDropLimitPercent).toBe(3);
    expect(result.status).toBe("cumple");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · manda la caída de tensión (misma carga a 40 m)", () => {
    // Por intensidad: 2,5 mm² (como antes)
    // Por caída: 2,5 mm² → e = 2 · 40 · 3.680 / (48 · 2,5 · 230) = 10,667 V = 4,64 % (> 3 %)
    //            4 mm²   → e = 294.400 / (48 · 4 · 230) = 6,667 V = 2,8986 % (≤ 3 %)  →  4 mm²
    // Sección: máx(2,5; 4) = 4 mm² (Iz = 30 A) · Protección: 16 A ≤ 16 ≤ 30 → 16 A
    const result = solve({ ...base, lengthM: 40 });
    expect(result.sectionByAmpacityMm2).toBe(2.5);
    expect(result.sectionByVoltageDropMm2).toBe(4);
    expect(result.sectionMm2).toBe(4);
    expect(result.governing).toBe("voltageDrop");
    expect(result.voltageDropPercent).toBeCloseTo(2.8986, 4);
    expect(result.correctedAmpacityA).toBe(30);
    expect(result.breakerA).toBe(16);
    expect(result.protectiveConductorMm2).toBe(4);
  });

  it("Ejemplo 3 · los dos criterios dan la misma sección (a 25 m)", () => {
    // Por caída: 1,5 mm² → e = 2 · 25 · 3.680 / (48 · 1,5 · 230) = 11,11 V = 4,83 % (> 3 %)
    //            2,5 mm² → e = 184.000 / 27.600 = 6,667 V = 2,90 % (≤ 3 %)  →  2,5 mm², igual que por intensidad
    const result = solve({ ...base, lengthM: 25 });
    expect(result.sectionMm2).toBe(2.5);
    expect(result.governing).toBe("both");
  });

  it("Ejemplo 4 · con factores de corrección por temperatura y agrupamiento", () => {
    // k = 0,8 (40 °C con PVC) · 0,8 (2 circuitos) = 0,64
    // 2,5 mm²: Iz = 20 · 0,64 = 12,8 A (< 16) · 4 mm²: Iz = 30 · 0,64 = 19,2 A (≥ 16)  →  4 mm²
    // Protección: 16 A ≤ 16 ≤ 19,2 A → 16 A
    const result = solve({ ...base, ambientC: 40, groupedCircuits: 2 });
    expect(result.temperatureFactor).toBe(0.8);
    expect(result.groupingFactor).toBe(0.8);
    expect(result.correctionFactor).toBeCloseTo(0.64, 9);
    expect(result.sectionMm2).toBe(4);
    expect(result.governing).toBe("ampacity");
    expect(result.correctedAmpacityA).toBeCloseTo(19.2, 9);
    expect(result.breakerA).toBe(16);
  });

  it("Ejemplo 5 · manda la protección: no cabe ningún calibre y se sube de sección", () => {
    // Ib = 17 A (dato) · k = 0,9 (35 °C con PVC)
    // Por intensidad: 2,5 mm² → Iz = 20 · 0,9 = 18 A (≥ 17)  →  2,5 mm²
    // Protección con 2,5 mm²: el menor calibre ≥ 17 A es 20 A, pero 20 > 18  →  no cabe
    // Con 4 mm²: Iz = 30 · 0,9 = 27 A  →  17 ≤ 20 ≤ 27  →  4 mm² con 20 A
    const result = solve({ ...base, load: { kind: "current", currentA: 17 }, powerFactor: 0.9, ambientC: 35 });
    expect(result.sectionByAmpacityMm2).toBe(2.5);
    expect(result.sectionMm2).toBe(4);
    expect(result.governing).toBe("protection");
    expect(result.breakerA).toBe(20);
    expect(result.correctedAmpacityA).toBeCloseTo(27, 9);
  });

  it("Ejemplo 6 · trifásica con XLPE", () => {
    // Ib = 15.000 / (1,7320508 · 400 · 0,9) = 24,0563 A
    // Tabla inventada B1 · cobre · XLPE · 3 conductores = base × 1,2 × 0,9 = × 1,08, redondeado:
    //   2,5 mm² → 22 A (< 24,06) · 4 mm² → 32 A (≥ 24,06)  →  4 mm²
    // Por caída (límite 5 %, γ = 44): 1,5 mm² → e = 50 · 15.000 / (44 · 1,5 · 400) = 28,41 V = 7,10 % (> 5 %)
    //                                 2,5 mm² → e = 750.000 / 44.000 = 17,05 V = 4,26 % (≤ 5 %)  →  2,5 mm²
    // Sección: 4 mm² · e = 750.000 / (44 · 4 · 400) = 10,653 V = 2,6634 % · Protección: 24,06 ≤ 25 ≤ 32 → 25 A
    const result = solve({
      ...base,
      lineType: "threePhase",
      load: { kind: "power", powerW: 15000 },
      powerFactor: 0.9,
      lengthM: 50,
      insulation: "XLPE",
      stretch: "otherPower",
    });
    expect(result.designCurrentA).toBeCloseTo(24.0563, 4);
    expect(result.loadedConductors).toBe(3);
    expect(result.sectionByAmpacityMm2).toBe(4);
    expect(result.sectionByVoltageDropMm2).toBe(2.5);
    expect(result.sectionMm2).toBe(4);
    expect(result.tableAmpacityA).toBe(32);
    expect(result.voltageDropPercent).toBeCloseTo(2.6634, 4);
    expect(result.breakerA).toBe(25);
    expect(result.steps).toHaveLength(7);
  });
});

describe("piezas del cálculo", () => {
  it("designCurrent: potencia en monofásica y trifásica, o intensidad dada", () => {
    // 5.750 / (230 · 1) = 25 A · 11.000 / (1,7320508 · 400 · 0,85) = 18,679 A
    expect(designCurrent({ lineType: "singlePhase", load: { kind: "power", powerW: 5750 }, powerFactor: 1 })).toBeCloseTo(25, 9);
    expect(designCurrent({ lineType: "threePhase", load: { kind: "power", powerW: 11000 }, powerFactor: 0.85 })).toBeCloseTo(18.679, 3);
    expect(designCurrent({ lineType: "threePhase", load: { kind: "current", currentA: 32 }, powerFactor: 0.85 })).toBe(32);
  });

  it("selectBreaker: el menor calibre con Ib ≤ In ≤ Iz", () => {
    expect(selectBreaker(16, 20)).toBe(16);
    expect(selectBreaker(16.1, 20)).toBe(20);
    expect(selectBreaker(17, 18)).toBeNull(); // el siguiente calibre es 20 A y supera Iz
    expect(selectBreaker(10, 10)).toBe(10);
    expect(selectBreaker(0.5, 5)).toBeNull(); // el menor calibre es 6 A
    expect(selectBreaker(130, 200)).toBeNull(); // por encima del mayor calibre de la lista
  });

  it("protectiveConductorSection: regla de la ITC-BT-18", () => {
    // Hasta 16 mm²: igual · de 16 a 35 mm²: 16 mm² · por encima: la mitad (normalizada superior)
    //   50 → 25 · 70 → 35 · 95 → 47,5 → 50 · 120 → 60 → 70 · 240 → 120
    const cases: Array<[number, number]> = [
      [1.5, 1.5], [2.5, 2.5], [16, 16], [25, 16], [35, 16], [50, 25], [70, 35], [95, 50], [120, 70], [240, 120],
    ];
    for (const [phase, expected] of cases) expect(protectiveConductorSection(phase), `${phase} mm²`).toBe(expected);
  });
});

describe("calculateCableSection · casos sin solución y avisos", () => {
  const failure = (input: CableSectionInput, data = DEMO_AMPACITY_DATA) => {
    const outcome = calculateCableSection(input, data);
    return outcome.ok ? "ok" : outcome.code;
  };

  it("sin tablas reales cargadas no calcula nada", () => {
    // /lib/normativa/intensidades.ts está vacío hasta que el titular cargue los valores
    expect(NORMATIVE_AMPACITY_DATA.tables).toEqual([]);
    expect(failure(base, NORMATIVE_AMPACITY_DATA)).toBe("missing-table");
  });

  it("falta la tabla o el factor de corrección pedido", () => {
    expect(failure({ ...base, method: "A2" })).toBe("missing-table");
    expect(failure({ ...base, ambientC: 50 })).toBe("missing-temperature-factor");
    expect(failure({ ...base, groupedCircuits: 9 })).toBe("missing-grouping-factor");
  });

  it("ninguna sección de la tabla vale", () => {
    // 500 A no los admite ni la mayor sección de la tabla (120 mm² → 200 A)
    expect(failure({ ...base, load: { kind: "current", currentA: 500 } })).toBe("no-section-by-ampacity");
    // 16 A a 5 km: con 120 mm², e = 2 · 5.000 · 3.680 / (48 · 120 · 230) = 27,8 V = 12,1 % (> 3 %)
    expect(failure({ ...base, lengthM: 5000 })).toBe("no-section-by-voltage-drop");
  });

  it("intensidad mayor que el mayor calibre: da la sección y avisa de la protección", () => {
    // Método E · cobre · XLPE · 2 conductores = base × 1,2 × 1,2 = × 1,44: 35 mm² → 144 A · 50 mm² → 173 A
    // Ib = 150 A → 50 mm² · no hay magnetotérmico normalizado de más de 125 A
    const result = solve({
      ...base,
      load: { kind: "current", currentA: 150 },
      method: "E",
      insulation: "XLPE",
      stretch: "otherPower",
    });
    expect(result.sectionMm2).toBe(50);
    expect(result.tableAmpacityA).toBe(173);
    expect(result.breakerA).toBeNull();
    expect(result.protectiveConductorMm2).toBe(25);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["no-standard-breaker"]);
  });

  it("la validación rechaza datos fuera de rango", () => {
    expect(cableSectionInputSchema.safeParse(base).success).toBe(true);
    expect(cableSectionInputSchema.safeParse({ ...base, lengthM: 0 }).success).toBe(false);
    expect(cableSectionInputSchema.safeParse({ ...base, powerFactor: 1.1 }).success).toBe(false);
    expect(cableSectionInputSchema.safeParse({ ...base, groupedCircuits: 0 }).success).toBe(false);
    expect(cableSectionInputSchema.safeParse({ ...base, groupedCircuits: 1.5 }).success).toBe(false);
    expect(cableSectionInputSchema.safeParse({ ...base, method: "Z" }).success).toBe(false);
    expect(cableSectionInputSchema.safeParse({ ...base, load: { kind: "power", powerW: -5 } }).success).toBe(false);
  });
});
