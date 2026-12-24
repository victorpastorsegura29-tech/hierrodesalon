// Tests de T5 · Conversor de unidades de señal (red de 75 Ω).
// Cada ejemplo está resuelto a mano en el comentario.
//
//   dBmV = dBµV − 60
//   dBm  = dBµV − (90 + 10 · log10(75)) = dBµV − 108,7506
//   mW   = 10 ^ (dBm / 10)

import { describe, expect, it } from "vitest";
import {
  convertSignalUnits,
  DBUV_TO_DBM_OFFSET,
  isLevelInRange,
  LEVEL_RANGE_DBUV,
  scalePower,
  signalUnitsInputSchema,
  SIGNAL_UNITS,
} from "@/lib/calc/unidades-senal";

describe("convertSignalUnits · ejemplos resueltos a mano", () => {
  it("la constante entre dBµV y dBm sobre 75 Ω es 108,75", () => {
    // 10 · log10(75) = 18,7506  →  90 + 18,7506 = 108,7506
    expect(DBUV_TO_DBM_OFFSET).toBeCloseTo(108.7506, 4);
  });

  it("Ejemplo 1 · 60 dBµV (1 mV) a las demás unidades", () => {
    // dBmV = 60 − 60 = 0 dBmV
    // dBm  = 60 − 108,7506 = −48,7506 dBm
    // P    = 10 ^ (−4,87506) = 1,3333 · 10⁻⁵ mW = 13,33 nW
    // Comprobación directa: P = U² / Z = (0,001 V)² / 75 Ω = 1,3333 · 10⁻⁸ W = 13,33 nW
    const result = convertSignalUnits({ value: 60, from: "dBµV", to: "dBm" });
    expect(result.dBmV).toBeCloseTo(0, 9);
    expect(result.dBm).toBeCloseTo(-48.7506, 4);
    expect(result.mW).toBeCloseTo(1.3333e-5, 9);
    expect(result.microvolts).toBeCloseTo(1000, 6);
    expect(result.value).toBeCloseTo(-48.7506, 4);
    expect(result.unit).toBe("dBm");
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · 0 dBm (1 mW) son 108,75 dBµV, como en la fórmula de partida", () => {
    // dBµV = 0 + 108,7506 = 108,7506      dBmV = 108,7506 − 60 = 48,7506      P = 10^0 = 1 mW
    const result = convertSignalUnits({ value: 0, from: "dBm", to: "dBµV" });
    expect(result.dBuV).toBeCloseTo(108.7506, 4);
    expect(result.dBmV).toBeCloseTo(48.7506, 4);
    expect(result.mW).toBeCloseTo(1, 9);
    expect(result.value).toBeCloseTo(108.7506, 4);
  });

  it("Ejemplo 3 · 10 dBmV a dBµV y dBm", () => {
    // dBµV = 10 + 60 = 70 dBµV      dBm = 70 − 108,7506 = −38,7506 dBm
    const result = convertSignalUnits({ value: 10, from: "dBmV", to: "dBµV" });
    expect(result.dBuV).toBeCloseTo(70, 9);
    expect(result.dBm).toBeCloseTo(-38.7506, 4);
  });

  it("Ejemplo 4 · 2 mW a dBm y dBµV", () => {
    // dBm = 10 · log10(2) = 3,0103 dBm      dBµV = 3,0103 + 108,7506 = 111,7609 dBµV
    const result = convertSignalUnits({ value: 2, from: "mW", to: "dBm" });
    expect(result.dBm).toBeCloseTo(3.0103, 4);
    expect(result.dBuV).toBeCloseTo(111.7609, 4);
    expect(result.steps.map((step) => step.title)).toEqual(["De mW a dBm", "De dBm a dBµV (sobre 75 Ω)"]);
  });

  it("Ejemplo 5 · 47 dBµV a potencia: se muestra en el múltiplo que mejor se lee", () => {
    // dBm = 47 − 108,7506 = −61,7506      P = 10 ^ (−6,17506) = 6,6824 · 10⁻⁷ mW = 0,668 nW = 668,2 pW
    const result = convertSignalUnits({ value: 47, from: "dBµV", to: "mW" });
    expect(result.mW).toBeCloseTo(6.6824e-7, 10);
    expect(result.unit).toBe("pW");
    expect(result.value).toBeCloseTo(668.24, 1);
  });

  it("Ejemplo 6 · niveles negativos: −10 dBmV son 50 dBµV", () => {
    // dBµV = −10 + 60 = 50 dBµV
    const result = convertSignalUnits({ value: -10, from: "dBmV", to: "dBµV" });
    expect(result.dBuV).toBeCloseTo(50, 9);
    expect(result.steps[0].substitution).toBe("dBµV = (-10,00) + 60");
  });

  it("ida y vuelta entre todas las unidades", () => {
    const start = convertSignalUnits({ value: 83.4, from: "dBµV", to: "mW" });
    for (const unit of SIGNAL_UNITS) {
      const value = unit === "dBµV" ? start.dBuV : unit === "dBmV" ? start.dBmV : unit === "dBm" ? start.dBm : start.mW;
      const back = convertSignalUnits({ value, from: unit, to: "dBµV" });
      expect(back.dBuV).toBeCloseTo(83.4, 9);
    }
  });

  it("misma unidad de entrada y de salida: devuelve el mismo valor", () => {
    const result = convertSignalUnits({ value: 65, from: "dBµV", to: "dBµV" });
    expect(result.value).toBe(65);
    expect(result.steps).toHaveLength(1);
  });
});

describe("convertSignalUnits · casos límite y avisos", () => {
  it("avisa de niveles fuera de lo habitual en una red de RTV", () => {
    expect(convertSignalUnits({ value: 140, from: "dBµV", to: "dBm" }).warnings.map((w) => w.code)).toEqual(["level-very-high"]);
    expect(convertSignalUnits({ value: -5, from: "dBµV", to: "dBm" }).warnings.map((w) => w.code)).toEqual(["level-very-low"]);
    // 5 dBm = 113,75 dBµV: alto, pero posible a la salida de un amplificador
    expect(convertSignalUnits({ value: 5, from: "dBm", to: "dBµV" }).warnings).toEqual([]);
  });

  it("scalePower elige W, mW, µW, nW, pW o fW", () => {
    expect(scalePower(2000)).toEqual({ value: 2, unit: "W" });
    expect(scalePower(1)).toEqual({ value: 1, unit: "mW" });
    expect(scalePower(0.5).unit).toBe("µW");
    expect(scalePower(1.3333e-5).unit).toBe("nW");
    expect(scalePower(1.3333e-5).value).toBeCloseTo(13.333, 3);
    expect(scalePower(1e-20).unit).toBe("fW");
  });

  it("la validación rechaza potencias de 0 mW o negativas, y admite decibelios negativos", () => {
    expect(signalUnitsInputSchema.safeParse({ value: 0, from: "mW", to: "dBm" }).success).toBe(false);
    expect(signalUnitsInputSchema.safeParse({ value: -1, from: "mW", to: "dBm" }).success).toBe(false);
    expect(signalUnitsInputSchema.safeParse({ value: -20, from: "dBm", to: "mW" }).success).toBe(true);
    expect(signalUnitsInputSchema.safeParse({ value: null, from: "dBm", to: "mW" }).success).toBe(false);
    expect(signalUnitsInputSchema.safeParse({ value: 60, from: "dB", to: "mW" }).success).toBe(false);
  });

  it("no convierte niveles imposibles, que salían como ∞ W, y explica por qué", () => {
    // 999.999 dBµV darían 10 ^ 99.989 mW: ni cabe en un número ni existe
    const messageFor = (value: number, from: (typeof SIGNAL_UNITS)[number]) =>
      signalUnitsInputSchema.safeParse({ value, from, to: "mW" }).error?.issues.map((issue) => issue.message);
    const impossible = ["Un nivel así no existe en una instalación. Comprueba el número y la unidad."];
    expect(messageFor(999_999, "dBµV")).toEqual(impossible);
    expect(messageFor(-999, "dBm")).toEqual(impossible);
    expect(messageFor(1e12, "mW")).toEqual(impossible);
    // Con 0 mW solo sale el aviso de siempre, no los dos
    expect(messageFor(0, "mW")).toEqual(["La potencia en mW tiene que ser mayor que cero."]);
  });

  it("en los extremos de lo admitido todas las cifras siguen siendo legibles", () => {
    const { min, max } = LEVEL_RANGE_DBUV;
    // El mismo límite escrito en cada unidad: dBmV = dBµV − 60, dBm = dBµV − 108,75
    const inUnit = { "dBµV": 0, dBmV: 60, dBm: DBUV_TO_DBM_OFFSET } as const;
    for (const [unit, offset] of Object.entries(inUnit) as Array<[keyof typeof inUnit, number]>) {
      expect(isLevelInRange(min - offset + 0.01, unit)).toBe(true);
      expect(isLevelInRange(max - offset - 0.01, unit)).toBe(true);
      expect(isLevelInRange(min - offset - 0.01, unit)).toBe(false);
      expect(isLevelInRange(max - offset + 0.01, unit)).toBe(false);
    }
    for (const value of [min, max]) {
      const { mW, microvolts } = convertSignalUnits({ value, from: "dBµV", to: "mW" });
      expect(Number.isFinite(mW) && Number.isFinite(microvolts)).toBe(true);
      // Tres decimales bastan para que la potencia no salga como 0,000
      expect(scalePower(mW).value).toBeGreaterThanOrEqual(0.001);
    }
  });
});
