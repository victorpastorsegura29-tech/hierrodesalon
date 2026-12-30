// «Potencia máx.» con el circuito de la vivienda elegido. La tabla 1 de la
// ITC-BT-25 le da su interruptor automático: aunque la caída permita más, por
// el circuito no pasa más que lo que deja pasar ese automático.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator } from "@/app/electricidad/caida-de-tension/calculator";
import { calculateMaxPower, type MaxPowerInput } from "@/lib/calc/caida-tension";

// La pantalla se pinta sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

const line: MaxPowerInput = { lineType: "singlePhase", lengthM: 10, sectionMm2: 2.5, material: "copper", insulation: "PVC", stretch: "dwelling", powerFactor: 1, byBreaker: true };

describe("potencia máxima de un circuito de vivienda", () => {
  it("C2 de 2,5 mm² a 10 m: 16 A y 3.680 W, no los 40 A que permite la caída", () => {
    const result = calculateMaxPower({ ...line, circuit: "C2" });
    expect(result.maxPowerW).toBeCloseTo(3680, 6);
    expect(result.value).toBeCloseTo(3680, 6);
    expect(result.maxCurrentA).toBeCloseTo(16, 6);
    // El dato de la caída no cambia
    expect(result.maxBreakerA).toBe(40);
  });

  it.each([
    ["C1", 1.5, 10],
    ["C3", 6, 25],
    ["C4", 4, 20],
    ["C5", 2.5, 16],
    ["C6", 1.5, 10],
    ["C12", 2.5, 16],
  ] as const)("%s de %d mm²: su automático, %d A", (circuit, sectionMm2, breakerA) => {
    expect(calculateMaxPower({ ...line, circuit, sectionMm2, lengthM: 5 }).maxPowerW).toBeCloseTo(breakerA * 230, 6);
  });

  it("si la caída permite menos que su automático, manda la caída", () => {
    // 2,5 mm² a 40 m: 6,9 · 48 · 2,5 / (2 · 40) = 10,35 A → 10 A
    expect(calculateMaxPower({ ...line, circuit: "C2", lengthM: 40 }).maxPowerW).toBeCloseTo(2300, 6);
  });

  it("cuenta el cos φ, y el desarrollo dice de dónde sale", () => {
    const result = calculateMaxPower({ ...line, circuit: "C2", powerFactor: 0.9 });
    expect(result.maxPowerW).toBeCloseTo(3312, 6);
    expect(result.steps.some((step) => /C2/.test(step.title) && /ITC-BT-25, tabla 1/.test(step.title) && step.result === "16 A")).toBe(true);
  });

  it("si la línea no cumple con el automático del circuito, lo dice", () => {
    const notice = (lengthM: number) => calculateMaxPower({ ...line, circuit: "C2", lengthM }).warnings.find((warning) => warning.code === "circuit-breaker-drop")?.message;
    expect(notice(40)).toContain("16 A");
    expect(notice(40)).toContain("más sección");
    // A 10 m sí cumple; a 200 m no cumple con ninguno y ya lo dice el otro aviso
    expect(notice(10)).toBeUndefined();
    expect(notice(200)).toBeUndefined();
  });

  it("sin circuito, o fuera de una vivienda, sigue igual", () => {
    expect(calculateMaxPower(line).maxPowerW).toBeCloseTo(9200, 6);
    const other = { ...line, stretch: "otherPower" } as const;
    expect(calculateMaxPower({ ...other, circuit: "C2" }).maxPowerW).toBeCloseTo(calculateMaxPower(other).maxPowerW, 6);
  });

  it("la pantalla enseña los dos automáticos", () => {
    const html = renderToStaticMarkup(createElement(VoltageDropCalculator, { question: "power", prefill: { lineType: "singlePhase", lengthM: 10, sectionMm2: 2.5, stretch: "dwelling", circuit: "C2", breakerA: 16 } }));
    expect(/Automático del C2 \(ITC-BT-25\)<[^]{0,400}>16 A</.test(html)).toBe(true);
    expect(/Automático máximo por caída<[^]{0,400}>40 A</.test(html)).toBe(true);
  });
});
