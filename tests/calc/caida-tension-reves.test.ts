import { describe, expect, it } from "vitest";
import {
  calculateMaxLength,
  calculateMaxPower,
  calculateVoltageDrop,
  maxLengthInputSchema,
  maxPowerInputSchema,
} from "@/lib/calc/caida-tension";

// Caso de obra: «¿hasta cuántos metros llego con 2,5 mm² y 3.000 W?»
const base = {
  lineType: "singlePhase",
  sectionMm2: 2.5,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
} as const;

describe("preguntas al revés de la caída de tensión", () => {
  it("longitud máxima con 2,5 mm² y 3.000 W en vivienda", () => {
    const input = maxLengthInputSchema.parse({ ...base, load: { kind: "power", powerW: 3000 } });
    const result = calculateMaxLength(input);
    // e máx = 3 % de 230 = 6,9 V; L = 6,9 · 48 · 2,5 · 230 / (2 · 3000) = 31,74 m
    expect(result.maxDropV).toBeCloseTo(6.9);
    expect(result.maxLengthM).toBeCloseTo((6.9 * 48 * 2.5 * 230) / 6000, 6);
    expect(result.status).toBe("informativo");
    expect(result.warnings.map((warning) => warning.code)).toContain("only-voltage-drop");
  });

  it("a esa longitud la caída es justo el límite", () => {
    const input = maxLengthInputSchema.parse({ ...base, load: { kind: "power", powerW: 3000 } });
    const { maxLengthM } = calculateMaxLength(input);
    const check = calculateVoltageDrop({ ...input, lengthM: maxLengthM });
    expect(check.dropPercent).toBeCloseTo(3, 9);
    expect(check.compliant).toBe(true);
  });

  it("longitud máxima por intensidad en trifásica coincide con la directa", () => {
    const input = maxLengthInputSchema.parse({
      ...base,
      lineType: "threePhase",
      stretch: "otherPower",
      load: { kind: "current", currentA: 32, powerFactor: 0.85 },
    });
    const { maxLengthM } = calculateMaxLength(input);
    const check = calculateVoltageDrop({ ...input, lengthM: maxLengthM });
    expect(check.dropPercent).toBeCloseTo(5, 9);
  });

  it("potencia máxima con 25 m y 2,5 mm²", () => {
    const input = maxPowerInputSchema.parse({ ...base, lengthM: 25, powerFactor: 1 });
    const result = calculateMaxPower(input);
    expect(result.maxPowerW).toBeCloseTo((6.9 * 48 * 2.5 * 230) / 50, 6);
    expect(result.maxCurrentA).toBeCloseTo(result.maxPowerW / 230, 9);
    const check = calculateVoltageDrop({ ...input, load: { kind: "power", powerW: result.maxPowerW } });
    expect(check.dropPercent).toBeCloseTo(3, 9);
  });

  it("potencia máxima en trifásica e intensidad con √3", () => {
    const input = maxPowerInputSchema.parse({ ...base, lineType: "threePhase", lengthM: 40, powerFactor: 0.9, stretch: "otherPower" });
    const result = calculateMaxPower(input);
    expect(result.maxCurrentA).toBeCloseTo(result.maxPowerW / (Math.sqrt(3) * 400 * 0.9), 9);
  });

  it("con 240 mm² cuenta la reactancia: a la longitud máxima la caída es justo el límite", () => {
    const line = {
      lineType: "threePhase",
      load: { kind: "power", powerW: 200_000, powerFactor: 0.8 },
      sectionMm2: 240,
      material: "copper",
      insulation: "XLPE",
      stretch: "otherPower",
    } as const;
    // 5 % de 400 V = 20 V · L = 20 · 44 · 240 · 400 / (1,1875 · 200.000) = 355,7 m
    const { maxLengthM } = calculateMaxLength(line);
    expect(maxLengthM).toBeCloseTo(355.705, 2);
    expect(calculateVoltageDrop({ ...line, lengthM: maxLengthM }).dropPercent).toBeCloseTo(5, 9);
    const { maxPowerW } = calculateMaxPower({ lineType: "threePhase", powerFactor: 0.8, lengthM: maxLengthM, sectionMm2: 240, material: "copper", insulation: "XLPE", stretch: "otherPower" });
    expect(maxPowerW).toBeCloseTo(200_000, 4);
  });
});
