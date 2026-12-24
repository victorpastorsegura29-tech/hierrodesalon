import { describe, expect, it } from "vitest";
import { calculateCompensation, compensationInputSchema, reactiveBill, type CompensationInput } from "@/lib/calc/factor-potencia";

const base: CompensationInput = {
  lineType: "threePhase",
  load: { kind: "power", powerW: 40_000, powerFactor: 0.8 },
  targetPowerFactor: 0.95,
  stepKvar: 2.5,
};
const calc = (changes: Partial<CompensationInput> = {}) => calculateCompensation(compensationInputSchema.parse({ ...base, ...changes }));

describe("batería de condensadores", () => {
  it("Qc = P · (tan φ1 − tan φ2)", () => {
    const result = calc();
    // tan(acos 0,8) = 0,75 y tan(acos 0,95) = 0,32868
    expect(result.neededKvar).toBeCloseTo(40 * (0.75 - 0.328684), 3);
    expect(result.bankKvar).toBe(17.5);
    expect(result.bankSteps).toBe(7);
    // Q queda en 30 − 17,5 = 12,5 kvar
    expect(result.finalPowerFactor).toBeCloseTo(40 / Math.hypot(40, 12.5), 9);
  });

  it("baja la intensidad de la línea", () => {
    const result = calc();
    expect(result.currentBeforeA).toBeCloseTo(50_000 / (Math.sqrt(3) * 400), 6);
    expect(result.currentAfterA).toBeCloseTo((1000 * Math.hypot(40, 12.5)) / (Math.sqrt(3) * 400), 6);
    expect(result.bankCurrentA).toBeCloseTo(17_500 / (Math.sqrt(3) * 400), 6);
    expect(result.switchgearA.min).toBeCloseTo(1.5 * result.bankCurrentA, 9);
    expect(result.switchgearA.max).toBeCloseTo(1.8 * result.bankCurrentA, 9);
  });

  it("capacidad de los condensadores: por fase en triángulo o total en monofásica", () => {
    const three = calc();
    expect(3 * 2 * Math.PI * 50 * three.capacitanceUf * 1e-6 * 400 ** 2).toBeCloseTo(17_500, 6);
    const single = calc({ lineType: "singlePhase", load: { kind: "power", powerW: 3000, powerFactor: 0.7 }, stepKvar: 0.5 });
    expect(2 * Math.PI * 50 * single.capacitanceUf * 1e-6 * 230 ** 2).toBeCloseTo(single.bankKvar * 1000, 6);
  });

  it("la red nunca queda capacitiva y, si cabe, se llega al cos φ pedido", () => {
    for (const powerW of [900, 5000, 23_000, 180_000]) {
      for (const powerFactor of [0.5, 0.75, 0.9, 0.96, 1]) {
        for (const targetPowerFactor of [0.9, 0.95, 0.98, 1]) {
          for (const stepKvar of [0.5, 2.5, 12.5]) {
            const result = calc({ load: { kind: "power", powerW, powerFactor }, targetPowerFactor, stepKvar });
            const reactive = (powerW / 1000) * (Math.sqrt(1 - powerFactor ** 2) / powerFactor);
            expect(result.bankKvar).toBeLessThanOrEqual(reactive + 1e-6);
            expect(result.bankSteps).toBeGreaterThanOrEqual(0);
            const codes = result.warnings.map((warning) => warning.code);
            const reached = result.finalPowerFactor >= targetPowerFactor - 1e-9;
            expect(reached).toBe(!codes.includes("step-too-big") && !codes.includes("below-target"));
          }
        }
      }
    }
  });

  it("si ya se cumple, no hace falta nada", () => {
    const result = calc({ load: { kind: "power", powerW: 10_000, powerFactor: 0.97 } });
    expect(result.neededKvar).toBe(0);
    expect(result.bankKvar).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(result.finalPowerFactor).toBeCloseTo(0.97, 9);
  });

  it("un escalón demasiado grande se avisa", () => {
    const result = calc({ load: { kind: "power", powerW: 2000, powerFactor: 0.8 }, stepKvar: 2.5 });
    expect(result.bankKvar).toBe(0);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["step-too-big"]);
  });
});

describe("con la factura", () => {
  it("da lo mismo que con la potencia media y su cos φ", () => {
    const bill = calc({ load: { kind: "bill", activeKwh: 8000, reactiveKvarh: 6000, hours: 200 } });
    expect(bill.powerW).toBe(40_000);
    expect(bill.powerFactor).toBeCloseTo(0.8, 9);
    expect(bill.neededKvar).toBeCloseTo(calc().neededKvar, 9);
  });

  it("solo se cobra lo que pasa del 33 % y el precio depende del cos φ con dos decimales", () => {
    expect(reactiveBill(1000, 330)).toEqual({ excessKvarh: 0, cost: 0 });
    // cos φ 0,80
    expect(reactiveBill(8000, 6000).excessKvarh).toBeCloseTo(3360, 6);
    expect(reactiveBill(8000, 6000).cost).toBeCloseTo(3360 * 0.041554, 6);
    // cos φ 0,71
    expect(reactiveBill(1000, 1000).cost).toBeCloseTo(670 * 0.062332, 6);
    // cos φ 0,7969, que redondea a 0,80
    expect(reactiveBill(1000, 758).cost).toBeCloseTo(428 * 0.041554, 6);
    // Pasa del 33 % por poco, pero el cos φ redondea a 0,95: precio cero
    expect(reactiveBill(1000, 335).cost).toBe(0);
  });

  it("con la batería deja de cobrarse", () => {
    const result = calc({ load: { kind: "bill", activeKwh: 8000, reactiveKvarh: 6000, hours: 200 } });
    expect(result.bill!.before.cost).toBeCloseTo(139.62, 2);
    expect(result.bill!.after.cost).toBe(0);
  });
});

describe("datos que no valen", () => {
  it.each([
    [{ targetPowerFactor: 1.2 }],
    [{ stepKvar: 0 }],
    [{ load: { kind: "power", powerW: 1000, powerFactor: 0 } }],
    [{ load: { kind: "bill", activeKwh: 100, reactiveKvarh: 50, hours: 800 } }],
  ])("%j", (changes) => {
    expect(compensationInputSchema.safeParse({ ...base, ...changes }).success).toBe(false);
  });
});
