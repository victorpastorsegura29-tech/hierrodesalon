// Tests de E1 · Caída de tensión.
// Cada ejemplo está resuelto a mano en el comentario, para que el titular
// pueda comprobar los resultados esperados con una calculadora.
//
// Valores normativos usados (pendientes de VERIFICAR en lib/normativa/rebt.ts):
//   γ cobre: 48 (PVC, 70 °C) y 44 (XLPE, 90 °C) · γ aluminio: 30 (PVC) y 28 (XLPE)
//   Límites: vivienda 3 % · fuerza 5 % · DI 0,5 / 1 / 1,5 % · LGA 0,5 / 1 %

import { describe, expect, it } from "vitest";
import {
  calculateVoltageDrop,
  voltageDropInputSchema,
  type VoltageDropInput,
} from "@/lib/calc/caida-tension";

/** Línea de partida: monofásica de vivienda, cobre con PVC. */
const base: VoltageDropInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  lengthM: 25,
  sectionMm2: 2.5,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
};

describe("calculateVoltageDrop · ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · monofásica por potencia, vivienda: cumple", () => {
    // e = 2 · 25 · 3000 / (48 · 2,5 · 230) = 150000 / 27600 = 5,4348 V
    // e (%) = 100 · 5,4348 / 230 = 2,3629 %  →  ≤ 3 %  →  CUMPLE
    const result = calculateVoltageDrop(base);
    expect(result.dropV).toBeCloseTo(5.4348, 4);
    expect(result.dropPercent).toBeCloseTo(2.3629, 4);
    expect(result.conductivity).toBe(48);
    expect(result.voltageV).toBe(230);
    expect(result.endVoltageV).toBeCloseTo(224.5652, 4);
    expect(result.limit?.value).toBe(3);
    expect(result.limit?.reference).toBe("ITC-BT-19");
    expect(result.status).toBe("cumple");
    expect(result.compliant).toBe(true);
    expect(result.minimumSection).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · trifásica por potencia, cobre con XLPE, fuerza: cumple", () => {
    // e = 50 · 15000 / (44 · 6 · 400) = 750000 / 105600 = 7,1023 V
    // e (%) = 100 · 7,1023 / 400 = 1,7756 %  →  ≤ 5 %  →  CUMPLE
    const result = calculateVoltageDrop({
      ...base,
      lineType: "threePhase",
      load: { kind: "power", powerW: 15000 },
      lengthM: 50,
      sectionMm2: 6,
      insulation: "XLPE",
      stretch: "otherPower",
    });
    expect(result.conductivity).toBe(44);
    expect(result.voltageV).toBe(400);
    expect(result.dropV).toBeCloseTo(7.1023, 4);
    expect(result.dropPercent).toBeCloseTo(1.7756, 4);
    expect(result.limit?.value).toBe(5);
    expect(result.status).toBe("cumple");
  });

  it("Ejemplo 3 · monofásica por intensidad, vivienda: no cumple y propone 4 mm²", () => {
    // e = 2 · 30 · 16 · 0,9 / (48 · 2,5) = 864 / 120 = 7,2 V
    // e (%) = 100 · 7,2 / 230 = 3,1304 %  →  > 3 %  →  NO CUMPLE
    // Con 4 mm²: e = 864 / (48 · 4) = 4,5 V  →  1,9565 %  →  cumple
    const result = calculateVoltageDrop({
      ...base,
      load: { kind: "current", currentA: 16, powerFactor: 0.9 },
      lengthM: 30,
    });
    expect(result.dropV).toBeCloseTo(7.2, 6);
    expect(result.dropPercent).toBeCloseTo(3.1304, 4);
    expect(result.status).toBe("no-cumple");
    expect(result.compliant).toBe(false);
    expect(result.minimumSection?.sectionMm2).toBe(4);
    expect(result.minimumSection?.dropPercent).toBeCloseTo(1.9565, 4);
  });

  it("Ejemplo 4 · trifásica por intensidad, aluminio con PVC: cumple", () => {
    // e = √3 · 40 · 32 · 0,85 / (30 · 10) = 1,73205 · 1088 / 300 = 6,2816 V
    // e (%) = 100 · 6,2816 / 400 = 1,5704 %  →  ≤ 5 %  →  CUMPLE
    const result = calculateVoltageDrop({
      ...base,
      lineType: "threePhase",
      load: { kind: "current", currentA: 32, powerFactor: 0.85 },
      lengthM: 40,
      sectionMm2: 10,
      material: "aluminium",
      stretch: "otherPower",
    });
    expect(result.conductivity).toBe(30);
    expect(result.dropV).toBeCloseTo(6.2816, 4);
    expect(result.dropPercent).toBeCloseTo(1.5704, 4);
    expect(result.status).toBe("cumple");
  });

  it("Ejemplo 5 · derivación individual: cerca del 1 % (ámbar) y fuera del 0,5 % (propone 25 mm²)", () => {
    // e = 2 · 20 · 5750 / (44 · 10 · 230) = 230000 / 101200 = 2,2727 V
    // e (%) = 100 · 2,2727 / 230 = 0,9881 %
    //   · Límite 1 %: cumple, pero está por encima del 95 % del límite → AL LÍMITE
    //   · Límite 0,5 %: NO CUMPLE. Hace falta e ≤ 1,15 V → S ≥ 230000 / (44 · 230 · 1,15) = 19,76 mm² → 25 mm²
    //     Con 25 mm²: e = 230000 / (44 · 25 · 230) = 0,9091 V → 0,3953 %
    const input: VoltageDropInput = {
      ...base,
      load: { kind: "power", powerW: 5750 },
      lengthM: 20,
      sectionMm2: 10,
      insulation: "XLPE",
      stretch: "diConcentrated",
    };
    const concentrated = calculateVoltageDrop(input);
    expect(concentrated.dropPercent).toBeCloseTo(0.9881, 4);
    expect(concentrated.limit?.value).toBe(1);
    expect(concentrated.limit?.reference).toBe("ITC-BT-15");
    expect(concentrated.status).toBe("limite");
    expect(concentrated.compliant).toBe(true);

    const multiple = calculateVoltageDrop({ ...input, stretch: "diMultiple" });
    expect(multiple.limit?.value).toBe(0.5);
    expect(multiple.status).toBe("no-cumple");
    expect(multiple.minimumSection?.sectionMm2).toBe(25);
    expect(multiple.minimumSection?.dropPercent).toBeCloseTo(0.3953, 4);
  });
});

describe("calculateVoltageDrop · casos límite", () => {
  it("justo en el límite normativo: cumple (ámbar)", () => {
    // Para que e sea exactamente el 3 % de 230 V (6,9 V) con 2,5 mm² y 30 m:
    // P = 6,9 · 48 · 2,5 · 230 / (2 · 30) = 3174 W
    const result = calculateVoltageDrop({ ...base, load: { kind: "power", powerW: 3174 }, lengthM: 30 });
    expect(result.dropV).toBeCloseTo(6.9, 9);
    expect(result.dropPercent).toBeCloseTo(3, 9);
    expect(result.compliant).toBe(true);
    expect(result.status).toBe("limite");
    expect(result.minimumSection).toBeNull();
  });

  it("un vatio por encima del límite: no cumple", () => {
    const result = calculateVoltageDrop({ ...base, load: { kind: "power", powerW: 3175 }, lengthM: 30 });
    expect(result.dropPercent).toBeGreaterThan(3);
    expect(result.status).toBe("no-cumple");
    expect(result.minimumSection?.sectionMm2).toBe(4);
  });

  it("justo por debajo del umbral de 'al límite' (95 %): verde", () => {
    // 95 % de 3 % = 2,85 % → 6,555 V. Con 3000 W y 2,5 mm²: L = 6,555 · 27600 / 6000 = 30,153 m
    expect(calculateVoltageDrop({ ...base, lengthM: 30.1 }).status).toBe("cumple");
    expect(calculateVoltageDrop({ ...base, lengthM: 30.2 }).status).toBe("limite");
  });

  it("valores mínimos: caída casi nula", () => {
    // e = 2 · 1 · 1 / (48 · 1,5 · 230) = 0,00012077 V
    const result = calculateVoltageDrop({ ...base, load: { kind: "power", powerW: 1 }, lengthM: 1, sectionMm2: 1.5 });
    expect(result.dropV).toBeCloseTo(0.00012077, 8);
    expect(result.status).toBe("cumple");
  });

  it("valores máximos: ninguna sección normalizada cumple", () => {
    // Haría falta S ≥ 2 · 2000 · 100000 / (48 · 6,9 · 230) ≈ 5251 mm²
    const result = calculateVoltageDrop({ ...base, load: { kind: "power", powerW: 100000 }, lengthM: 2000, sectionMm2: 1.5 });
    expect(result.status).toBe("no-cumple");
    expect(result.minimumSection).toBeNull();
    expect(result.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining(["length-very-long", "no-standard-section-complies", "drop-exceeds-voltage"]),
    );
    // La tensión al final de la línea nunca se muestra negativa
    expect(result.endVoltageV).toBe(0);
  });

  it("límites de cada tramo", () => {
    const limitOf = (stretch: VoltageDropInput["stretch"]) => calculateVoltageDrop({ ...base, stretch }).limit;
    expect(limitOf("dwelling")).toMatchObject({ value: 3, reference: "ITC-BT-19" });
    expect(limitOf("otherLighting")).toMatchObject({ value: 3, reference: "ITC-BT-19" });
    expect(limitOf("otherPower")).toMatchObject({ value: 5, reference: "ITC-BT-19" });
    expect(limitOf("diMultiple")).toMatchObject({ value: 0.5, reference: "ITC-BT-15" });
    expect(limitOf("diConcentrated")).toMatchObject({ value: 1, reference: "ITC-BT-15" });
    expect(limitOf("diSingleUser")).toMatchObject({ value: 1.5, reference: "ITC-BT-15" });
    expect(limitOf("lgaConcentrated")).toMatchObject({ value: 0.5, reference: "ITC-BT-14" });
    expect(limitOf("lgaPartial")).toMatchObject({ value: 1, reference: "ITC-BT-14" });
  });

  it("la potencia y la intensidad equivalentes dan la misma caída", () => {
    // 3000 W en monofásica con cos φ = 1 son 3000 / 230 = 13,0435 A
    const byPower = calculateVoltageDrop(base);
    const byCurrent = calculateVoltageDrop({ ...base, load: { kind: "current", currentA: 3000 / 230, powerFactor: 1 } });
    expect(byCurrent.dropV).toBeCloseTo(byPower.dropV, 10);
    // 15000 W en trifásica con cos φ = 0,9 son 15000 / (√3 · 400 · 0,9) A
    const threePhase: VoltageDropInput = { ...base, lineType: "threePhase", load: { kind: "power", powerW: 15000 } };
    const current = 15000 / (Math.sqrt(3) * 400 * 0.9);
    const byCurrent3 = calculateVoltageDrop({ ...threePhase, load: { kind: "current", currentA: current, powerFactor: 0.9 } });
    expect(byCurrent3.dropV).toBeCloseTo(calculateVoltageDrop(threePhase).dropV, 10);
  });
});

describe("calculateVoltageDrop · reactancia en secciones grandes (Guía Técnica, Anexo 2)", () => {
  /** Trifásica de 200 kW a 100 m, cobre con XLPE. */
  const big: VoltageDropInput = {
    lineType: "threePhase",
    load: { kind: "power", powerW: 200_000, powerFactor: 0.8 },
    lengthM: 100,
    sectionMm2: 240,
    material: "copper",
    insulation: "XLPE",
    stretch: "otherPower",
  };

  it("240 mm² y cos φ 0,8: la caída sube un 18,75 %", () => {
    // Sin reactancia: e = 100 · 200.000 / (44 · 240 · 400) = 4,7348 V
    // X/R = 0,25 y tan φ = 0,75 → kx = 1,1875 → 5,6226 V = 1,4057 %
    const result = calculateVoltageDrop(big);
    expect(result.reactanceFactor).toBeCloseTo(1.1875, 9);
    expect(result.dropV).toBeCloseTo(5.6226, 4);
    expect(result.dropPercent).toBeCloseTo(1.4057, 4);
    expect(result.steps.some((step) => step.formula.includes("tan φ"))).toBe(true);
    expect(result.warnings.map((warning) => warning.code)).not.toContain("reactance-not-included");
  });

  it("hasta 120 mm² no cuenta, y con cos φ 1 tampoco", () => {
    expect(calculateVoltageDrop({ ...big, sectionMm2: 120 }).reactanceFactor).toBe(1);
    expect(calculateVoltageDrop({ ...big, load: { kind: "power", powerW: 200_000, powerFactor: 1 } }).reactanceFactor).toBe(1);
  });

  it("150 → 0,15 y 185 → 0,20; por encima de 240 se mantiene la reactancia de 240", () => {
    const factor = (sectionMm2: number) => calculateVoltageDrop({ ...big, sectionMm2 }).reactanceFactor;
    expect(factor(150)).toBeCloseTo(1 + 0.15 * 0.75, 9);
    expect(factor(185)).toBeCloseTo(1 + 0.2 * 0.75, 9);
    expect(factor(300)).toBeCloseTo(1 + 0.3125 * 0.75, 9);
  });

  it("sin cos φ lo avisa y da la caída sin reactancia", () => {
    const result = calculateVoltageDrop({ ...big, load: { kind: "power", powerW: 200_000 } });
    expect(result.dropV).toBeCloseTo(4.7348, 4);
    expect(result.warnings.map((warning) => warning.code)).toContain("reactance-not-included");
    expect(voltageDropInputSchema.safeParse({ ...big, load: { kind: "power", powerW: 200_000 } }).success).toBe(true);
  });

  it("por potencia y por intensidad sale lo mismo", () => {
    const currentA = 200_000 / (Math.sqrt(3) * 400 * 0.8);
    const byCurrent = calculateVoltageDrop({ ...big, load: { kind: "current", currentA, powerFactor: 0.8 } });
    expect(byCurrent.dropPercent).toBeCloseTo(calculateVoltageDrop(big).dropPercent, 9);
  });
});

describe("calculateVoltageDrop · sección mínima del tramo", () => {
  it("derivación individual de 4 mm²: la caída cumple, pero avisa de los 6 mm² de la ITC-BT-15", () => {
    // e = 2 · 2 · 3000 / (48 · 4 · 230) = 0,2717 V = 0,118 %
    const result = calculateVoltageDrop({ ...base, lengthM: 2, sectionMm2: 4, stretch: "diSingleUser" });
    expect(result.compliant).toBe(true);
    expect(result.belowStretchMinimum?.sectionMm2).toBe(6);
    expect(result.warnings[0].code).toBe("below-stretch-minimum");
  });

  it("línea general: 10 mm² en cobre y 16 mm² en aluminio", () => {
    const lga: VoltageDropInput = { ...base, lineType: "threePhase", lengthM: 1, sectionMm2: 6, stretch: "lgaConcentrated" };
    expect(calculateVoltageDrop(lga).belowStretchMinimum?.sectionMm2).toBe(10);
    expect(calculateVoltageDrop({ ...lga, material: "aluminium", sectionMm2: 10 }).belowStretchMinimum?.sectionMm2).toBe(16);
    expect(calculateVoltageDrop({ ...lga, sectionMm2: 10 }).belowStretchMinimum).toBeNull();
  });

  it("la sección que propone nunca baja del mínimo del tramo", () => {
    // 1.000 W a 40 m con 1,5 mm² en una DI del 1,5 %: por caída bastaría 4 mm² (e = 0,788 %), pero el mínimo es 6
    const result = calculateVoltageDrop({ ...base, load: { kind: "power", powerW: 1000 }, lengthM: 40, sectionMm2: 1.5, stretch: "diSingleUser" });
    expect(result.compliant).toBe(false);
    expect(result.minimumSection?.sectionMm2).toBe(6);
  });
});

describe("calculateVoltageDrop · avisos y paso a paso", () => {
  it("avisa sin bloquear de datos fuera de lo razonable", () => {
    const codes = (input: VoltageDropInput) => calculateVoltageDrop(input).warnings.map((warning) => warning.code);
    expect(codes({ ...base, lengthM: 5000 })).toContain("length-very-long");
    expect(codes({ ...base, sectionMm2: 0.1 })).toContain("section-very-small");
    expect(codes({ ...base, sectionMm2: 3 })).toContain("section-not-standard");
    expect(codes({ ...base, sectionMm2: 400 })).toContain("section-very-large");
    expect(codes({ ...base, load: { kind: "power", powerW: 2_000_000 } })).toContain("power-very-high");
    expect(codes({ ...base, load: { kind: "current", currentA: 1500, powerFactor: 0.9 } })).toContain("current-very-high");
    expect(codes({ ...base, load: { kind: "current", currentA: 10, powerFactor: 0.4 } })).toContain("power-factor-very-low");
    // Aun con avisos, el cálculo se hace
    expect(calculateVoltageDrop({ ...base, lengthM: 5000 }).dropV).toBeGreaterThan(0);
  });

  it("el paso a paso lleva la fórmula y los valores sustituidos", () => {
    const { steps } = calculateVoltageDrop(base);
    expect(steps).toHaveLength(4);
    expect(steps[1].formula).toBe("e = 2 · L · P / (γ · S · U)");
    expect(steps[1].substitution).toBe("e = 2 · 25 · 3.000 / (48 · 2,5 · 230)");
    expect(steps[1].result).toBe("5,4348 V");
    expect(steps[2].substitution).toBe("e (%) = 100 · 5,4348 / 230");
    expect(steps[2].result).toBe("2,36 %");
    expect(steps[3].substitution).toBe("2,36 % ≤ 3 %");
    expect(steps[3].result).toBe("CUMPLE");
  });

  it("si no cumple, añade el paso de la sección mínima", () => {
    const { steps } = calculateVoltageDrop({ ...base, lengthM: 40 });
    expect(steps).toHaveLength(5);
    expect(steps[4].result).toBe("4 mm²");
  });
});

describe("voltageDropInputSchema · validación de datos", () => {
  it("acepta datos correctos", () => {
    expect(voltageDropInputSchema.safeParse(base).success).toBe(true);
  });

  it("rechaza ceros, negativos y cos φ fuera de rango", () => {
    const invalid = (input: unknown) => voltageDropInputSchema.safeParse(input).success === false;
    expect(invalid({ ...base, lengthM: 0 })).toBe(true);
    expect(invalid({ ...base, sectionMm2: -2.5 })).toBe(true);
    expect(invalid({ ...base, load: { kind: "power", powerW: 0 } })).toBe(true);
    expect(invalid({ ...base, load: { kind: "current", currentA: 16, powerFactor: 1.2 } })).toBe(true);
    expect(invalid({ ...base, load: { kind: "current", currentA: 16, powerFactor: 0 } })).toBe(true);
    expect(invalid({ ...base, lengthM: Number.POSITIVE_INFINITY })).toBe(true);
    expect(invalid({ ...base, stretch: "otro" })).toBe(true);
    expect(invalid({ ...base, material: "oro" })).toBe(true);
  });
});
