// Tests de E3 · Potencia, intensidad y tensión.
// Cada ejemplo está resuelto a mano en el comentario, para que el titular
// pueda comprobar los resultados esperados con una calculadora.
//
//   Monofásica:  P = U · I · cos φ        Trifásica:  P = √3 · U · I · cos φ   (√3 = 1,7320508)
//   S = P / cos φ                         Q = √(S² − P²)

import { describe, expect, it } from "vitest";
import { calculatePower, powerInputSchema } from "@/lib/calc/potencia";

describe("calculatePower · ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · potencia en monofásica", () => {
    // P = 230 · 16 · 0,9 = 3.312 W
    // S = 3.312 / 0,9 = 3.680 VA
    // Q = √(3.680² − 3.312²) = √(13.542.400 − 10.969.344) = √2.573.056 = 1.604,07 var
    const result = calculatePower({ solveFor: "power", lineType: "singlePhase", voltageV: 230, currentA: 16, powerFactor: 0.9 });
    expect(result.powerW).toBeCloseTo(3312, 6);
    expect(result.apparentVA).toBeCloseTo(3680, 6);
    expect(result.reactiveVar).toBeCloseTo(1604.07, 2);
    expect(result.value).toBeCloseTo(3312, 6);
    expect(result.unit).toBe("W");
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · potencia en trifásica", () => {
    // P = 1,7320508 · 400 · 32 · 0,85 = 22.170,25 · 0,85 = 18.844,71 W
    // S = 1,7320508 · 400 · 32 = 22.170,25 VA
    const result = calculatePower({ solveFor: "power", lineType: "threePhase", voltageV: 400, currentA: 32, powerFactor: 0.85 });
    expect(result.powerW).toBeCloseTo(18844.71, 2);
    expect(result.apparentVA).toBeCloseTo(22170.25, 2);
  });

  it("Ejemplo 3 · intensidad en monofásica con cos φ = 1", () => {
    // I = 5.750 / (230 · 1) = 25 A      Q = 0 (carga resistiva)
    const result = calculatePower({ solveFor: "current", lineType: "singlePhase", voltageV: 230, powerW: 5750, powerFactor: 1 });
    expect(result.currentA).toBeCloseTo(25, 9);
    expect(result.reactiveVar).toBe(0);
    expect(result.unit).toBe("A");
    expect(result.decimals).toBe(2);
  });

  it("Ejemplo 4 · intensidad en trifásica", () => {
    // I = 15.000 / (1,7320508 · 400 · 0,9) = 15.000 / 623,5383 = 24,0563 A
    const result = calculatePower({ solveFor: "current", lineType: "threePhase", voltageV: 400, powerW: 15000, powerFactor: 0.9 });
    expect(result.currentA).toBeCloseTo(24.0563, 4);
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 5 · tensión en monofásica", () => {
    // U = 2.000 / (10 · 0,87) = 2.000 / 8,7 = 229,885 V  (dentro del ±10 % de 230 V: sin aviso)
    const result = calculatePower({ solveFor: "voltage", lineType: "singlePhase", currentA: 10, powerW: 2000, powerFactor: 0.87 });
    expect(result.voltageV).toBeCloseTo(229.885, 3);
    expect(result.unit).toBe("V");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 6 · tensión en trifásica", () => {
    // U = 10.000 / (1,7320508 · 16 · 0,9) = 10.000 / 24,94153 = 400,938 V
    const result = calculatePower({ solveFor: "voltage", lineType: "threePhase", currentA: 16, powerW: 10000, powerFactor: 0.9 });
    expect(result.voltageV).toBeCloseTo(400.938, 3);
  });

  it("ida y vuelta: la intensidad calculada devuelve la potencia de partida", () => {
    const current = calculatePower({ solveFor: "current", lineType: "threePhase", voltageV: 400, powerW: 7360, powerFactor: 0.8 });
    const power = calculatePower({
      solveFor: "power",
      lineType: "threePhase",
      voltageV: 400,
      currentA: current.currentA,
      powerFactor: 0.8,
    });
    expect(power.powerW).toBeCloseTo(7360, 6);
  });

  it("el paso a paso incluye la fórmula, la potencia aparente y la reactiva", () => {
    const result = calculatePower({ solveFor: "power", lineType: "threePhase", voltageV: 400, currentA: 32, powerFactor: 0.85 });
    expect(result.steps).toHaveLength(3);
    expect(result.steps[0].formula).toBe("P = √3 · U · I · cos φ");
    expect(result.steps[0].substitution).toBe("P = 1,732 · 400 · 32 · 0,85");
    expect(result.steps[0].result).toBe("18.844,7 W");
  });
});

describe("calculatePower · casos límite y avisos", () => {
  it("avisa si la tensión que sale no se parece a la nominal", () => {
    // U = 1.000 / (10 · 1) = 100 V, muy lejos de 230 V
    const result = calculatePower({ solveFor: "voltage", lineType: "singlePhase", currentA: 10, powerW: 1000, powerFactor: 1 });
    expect(result.voltageV).toBeCloseTo(100, 9);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["voltage-not-nominal"]);
  });

  it("avisa si la tensión supera la baja tensión", () => {
    const result = calculatePower({ solveFor: "power", lineType: "threePhase", voltageV: 20000, currentA: 10, powerFactor: 0.9 });
    expect(result.warnings.map((warning) => warning.code)).toContain("voltage-above-low-voltage");
  });

  it("avisa de una intensidad enorme (potencia en kW escrita como W)", () => {
    // I = 3.000.000 / 230 = 13.043,5 A
    const result = calculatePower({ solveFor: "current", lineType: "singlePhase", voltageV: 230, powerW: 3_000_000, powerFactor: 1 });
    expect(result.currentA).toBeCloseTo(13043.478, 3);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["current-very-high"]);
  });

  it("avisa de un cos φ muy bajo", () => {
    const result = calculatePower({ solveFor: "power", lineType: "singlePhase", voltageV: 230, currentA: 10, powerFactor: 0.4 });
    expect(result.powerW).toBeCloseTo(920, 9);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["power-factor-very-low"]);
  });

  it("la validación rechaza ceros, negativos y cos φ fuera de rango", () => {
    const base = { solveFor: "power", lineType: "singlePhase", voltageV: 230, currentA: 16, powerFactor: 0.9 };
    expect(powerInputSchema.safeParse(base).success).toBe(true);
    expect(powerInputSchema.safeParse({ ...base, currentA: 0 }).success).toBe(false);
    expect(powerInputSchema.safeParse({ ...base, voltageV: -230 }).success).toBe(false);
    expect(powerInputSchema.safeParse({ ...base, powerFactor: 0 }).success).toBe(false);
    expect(powerInputSchema.safeParse({ ...base, powerFactor: 1.2 }).success).toBe(false);
    expect(powerInputSchema.safeParse({ ...base, currentA: null }).success).toBe(false);
    // Si se pide la intensidad, hace falta la potencia
    expect(powerInputSchema.safeParse({ ...base, solveFor: "current" }).success).toBe(false);
  });
});
