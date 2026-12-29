import { describe, expect, it } from "vitest";
import { emptyCatalog } from "@/lib/presupuesto/catalogo";
import { budgetMargin } from "@/lib/presupuesto/margen";
import { buildBudget, DEFAULT_BUDGET_SETTINGS, EMPTY_BUDGET_COSTS, parseBudgetSettings, type BudgetCosts, type ExtraLine } from "@/lib/presupuesto/presupuesto";

const LINES: ExtraLine[] = [
  { id: "a", description: "Cuadro", unit: "ud", quantity: 2, price: 100 },
  { id: "b", description: "Cable", unit: "m", quantity: 50, price: 1.5 },
  { id: "c", description: "Oficial", unit: "h", quantity: 5, price: 30 },
];
const margin = (costs: Partial<BudgetCosts>, extras = LINES) => budgetMargin(buildBudget(null, { ...structuredClone(DEFAULT_BUDGET_SETTINGS), extras }), { ...EMPTY_BUDGET_COSTS, ...costs }, {}, emptyCatalog());

describe("costes y margen", () => {
  it("resta material, horas y otros gastos de lo que se cobra sin IVA", () => {
    const result = margin({ lines: { a: 60, b: 0.8 }, hours: 6, hourCost: 18, other: 25 });
    // Se cobra 200 + 75 + 150 = 425; cuesta 120 + 40 + 108 + 25 = 293
    expect([result.sale, result.materialCost, result.labourCost, result.other, result.totalCost, result.profit]).toEqual([425, 160, 108, 25, 293, 132]);
    expect(result.marginOnSale).toBeCloseTo(31.06, 2);
    expect(result.marginOnCost).toBeCloseTo(45.05, 2);
    expect([result.withoutCost.count, result.labourMissing]).toEqual([0, false]);
  });

  it("avisa de lo que no tiene coste en vez de darlo por ganado", () => {
    const result = margin({ lines: { a: 60 } });
    expect(result.withoutCost).toEqual({ count: 1, sale: 75 });
    expect(result.labourMissing).toBe(true);
    expect(margin({}).hasCosts).toBe(false);
  });

  it("puede salir a pérdidas y un coste de cero cuenta como sabido", () => {
    const result = margin({ lines: { a: 300, b: 0 }, hours: 1, hourCost: 10 });
    expect(result.profit).toBe(-185);
    expect(result.withoutCost.count).toBe(0);
  });

  it("usa el precio de compra del catálogo si no se ha escrito otro", () => {
    const catalog = { ...emptyCatalog(), costs: { rcd: 28 } };
    const built = buildBudget(null, { ...structuredClone(DEFAULT_BUDGET_SETTINGS), extras: [{ id: "x", description: "Diferencial", unit: "ud", quantity: 2, price: 50, catalogId: "rcd" }] });
    const own = budgetMargin(built, EMPTY_BUDGET_COSTS, {}, catalog);
    expect([own.lines[0].from, own.lines[0].unitCost, own.profit]).toEqual(["catalogo", 28, 44]);
    const written = budgetMargin(built, { ...EMPTY_BUDGET_COSTS, lines: { x: 30 } }, {}, catalog);
    expect([written.lines[0].from, written.profit]).toEqual(["escrito", 40]);
  });

  it("lo que cuesta un rollo no se cuenta por cada metro: con otra unidad, el coste no se sabe", () => {
    const roll = { id: "own-1", family: "cable" as const, description: "Cable, rollo de 100 m", unit: "ud" as const, code: "", cost: 39.9, price: null, source: "", updatedAt: "2026-12-01T00:00:00.000Z" };
    const catalog = { ...emptyCatalog(), items: [roll] };
    const costOf = (unit: "m" | "ud") => {
      const extras: ExtraLine[] = [{ id: "x", description: "Cable", unit, quantity: 64, price: 1, catalogId: "own-1" }];
      return budgetMargin(buildBudget(null, { ...structuredClone(DEFAULT_BUDGET_SETTINGS), extras }), EMPTY_BUDGET_COSTS, {}, catalog).lines[0].unitCost;
    };
    expect(costOf("m")).toBeNull();
    expect(costOf("ud")).toBe(39.9);
  });

  it("sin precios no divide por cero", () => {
    const result = margin({ hours: 1, hourCost: 10 }, []);
    expect([result.sale, result.marginOnSale, result.profit]).toEqual([0, null, -10]);
  });

  it("lee mal guardados sin perder el presupuesto", () => {
    const read = parseBudgetSettings(JSON.stringify({ ...DEFAULT_BUDGET_SETTINGS, client: "Ana", costs: { lines: { a: -5, b: "x", c: 3 }, hours: "dos", hourCost: 20, other: -1 } }));
    expect(read.client).toBe("Ana");
    expect(read.costs).toEqual({ lines: { c: 3 }, hours: null, hourCost: 20, other: null });
  });
});
