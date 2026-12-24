import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { exportableUnits, extractUnit, type PlanExtract } from "@/lib/planos/extracto";
import { budgetPdf } from "@/lib/presupuesto/pdf";
import { budgetGaps, budgetQuantities, buildBudget, DEFAULT_BUDGET_SETTINGS, defaultPrice, parseBudgetSettings, type BudgetSettings } from "@/lib/presupuesto/presupuesto";

const NOW = new Date("2026-12-15T10:00:00Z");
const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
const building = analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);
const dwelling = extractUnit(flat, exportableUnits(flat)[0].key, NOW)!;
const premises = extractUnit(building, exportableUnits(building).find((unit) => unit.type === "premises")!.key, NOW)!;

const settings = (changes: Partial<BudgetSettings> = {}): BudgetSettings => ({ ...structuredClone(DEFAULT_BUDGET_SETTINGS), ...changes });
const quantity = (extract: PlanExtract, id: string) => budgetQuantities(extract).find((line) => line.id === id)?.quantity;

describe("cantidades del presupuesto", () => {
  it("los metros de cable y tubo son los del plano, redondeados hacia arriba", () => {
    const lines = budgetQuantities(dwelling);
    const cable = lines.filter((line) => line.id.startsWith("cable:")).reduce((sum, line) => sum + line.quantity, 0);
    const measured = dwelling.circuits.reduce((sum, circuit) => sum + circuit.cableOrderM, 0);
    expect(cable).toBeGreaterThanOrEqual(measured);
    expect(cable).toBeLessThan(measured + lines.filter((line) => line.id.startsWith("cable:")).length);
    for (const line of lines) expect(Number.isInteger(line.quantity) && line.quantity >= 0).toBe(true);
  });

  it("un automático por circuito, los diferenciales de la ITC-BT-25 y el general del grado", () => {
    const lines = budgetQuantities(dwelling);
    const breakers = lines.filter((line) => line.id.startsWith("breaker:")).reduce((sum, line) => sum + line.quantity, 0);
    expect(breakers).toBe(dwelling.circuits.length);
    expect(quantity(dwelling, "rcd")).toBe(dwelling.dwelling!.rcdCount);
    expect(lines.some((line) => line.id === `main:${dwelling.dwelling!.mainBreakerA}`)).toBe(true);
  });

  it("los mecanismos cuentan los símbolos del plano", () => {
    expect(quantity(dwelling, "mech-light")).toBe(dwelling.counts.light);
    expect(quantity(dwelling, "mech-switch")).toBe(dwelling.counts.switch);
  });

  it("sin derivación en un piso suelto; con ella en un local del edificio", () => {
    expect(budgetQuantities(dwelling).some((line) => line.chapter === "link")).toBe(false);
    const di = premises.individualLine!;
    const margin = 1 + premises.marginPercent / 100;
    expect(quantity(premises, `di-cable:${di.sectionMm2}`)).toBe(Math.ceil(di.lengthM * margin * (di.phases === 3 ? 4 : 2)));
  });

  it("los diferenciales no son menores que el interruptor general", () => {
    const large: PlanExtract = { ...premises, dwelling: null, plannedPowerW: 13_000, individualLine: null };
    expect(quantity(large, "main:63")).toBe(1);
    const rcd = budgetQuantities(large).find((line) => line.id.startsWith("rcd"));
    expect(rcd).toMatchObject({ id: "rcd:63", description: "Interruptor diferencial 2P 63 A 30 mA" });
    expect(quantity(dwelling, "rcd")).toBeGreaterThan(0);
  });

  it("un cuadro que no cabe en la caja mayor va en varias", () => {
    const circuits = Array.from({ length: 40 }, () => premises.circuits[0]);
    const large = budgetQuantities({ ...premises, circuits, individualLine: null, plannedPowerW: 5_000 });
    // 2 del general + 8 diferenciales · 2 + 40 circuitos · 2 = 98 módulos; con un 20 % más, 117,6: dos de 72
    expect(large.find((line) => line.id.startsWith("board-box"))).toMatchObject({ id: "board-box:72", quantity: 2, origin: "98 módulos ocupados y un 20 % libre" });
    expect(budgetQuantities(dwelling).find((line) => line.id.startsWith("board-box"))?.quantity).toBe(1);
  });

  it("dice lo que está en el plano y no en las partidas", () => {
    expect(budgetGaps({ ...dwelling, counts: { light: 3 } })).toEqual(["la derivación individual"]);
    expect(budgetGaps({ ...premises, counts: { ev: 2, telecom: 1 } })).toEqual([
      "los 2 puntos de recarga de vehículo eléctrico, con su circuito y su diferencial",
      "el cable y el tubo de las tomas de telecomunicaciones (las tomas sí están)",
    ]);
  });

  it("todas las partidas tienen precio de partida", () => {
    for (const extract of [dwelling, premises]) for (const line of budgetQuantities(extract)) expect(defaultPrice(line.id), line.id).toBeGreaterThan(0);
  });
});

describe("importes", () => {
  it("suma partidas, capítulos e IVA", () => {
    const budget = buildBudget(dwelling, settings());
    const sum = budget.lines.reduce((total, line) => total + line.amount, 0);
    expect(budget.subtotal).toBeCloseTo(sum, 2);
    expect(budget.chapters.reduce((total, item) => total + item.amount, 0)).toBeCloseTo(sum, 2);
    expect(budget.vat).toBeCloseTo(budget.subtotal * 0.21, 2);
    expect(budget.total).toBeCloseTo(budget.subtotal + budget.vat, 2);
  });

  it("los precios propios, las cantidades cambiadas y las partidas añadidas cuentan", () => {
    const base = buildBudget(dwelling, settings());
    const changed = buildBudget(
      dwelling,
      settings({
        prices: { rcd: 100 },
        quantities: { "mech-light": 50 },
        quantitiesFor: dwelling.createdAt,
        extras: [{ id: "x1", description: "Ayudas de albañilería", unit: "ud", quantity: 1, price: 200 }],
        vatPercent: 10,
      }),
    );
    expect(changed.lines.find((line) => line.id === "rcd")!.price).toBe(100);
    expect(changed.lines.find((line) => line.id === "mech-light")!.quantity).toBe(50);
    expect(changed.lines.find((line) => line.id === "x1")!.amount).toBe(200);
    expect(changed.subtotal).toBeGreaterThan(base.subtotal);
    expect(changed.vat).toBeCloseTo(changed.subtotal * 0.1, 2);
  });

  it("las cantidades cambiadas para otro plano no se aplican", () => {
    const budget = buildBudget(dwelling, settings({ quantities: { "mech-light": 50 }, quantitiesFor: "otro" }));
    expect(budget.lines.find((line) => line.id === "mech-light")!.quantity).toBe(dwelling.counts.light);
  });

  it("los ajustes guardados se leen con cuidado", () => {
    expect(parseBudgetSettings(null)).toEqual(DEFAULT_BUDGET_SETTINGS);
    expect(parseBudgetSettings("basura")).toEqual(DEFAULT_BUDGET_SETTINGS);
    const read = parseBudgetSettings(JSON.stringify({ prices: { rcd: 80, mal: -1 }, vatPercent: 500, client: 3, extras: [{ id: "a" }] }));
    expect(read.prices).toEqual({});
    expect(read.vatPercent).toBe(21);
    expect(read.client).toBe("");
    expect(read.extras).toEqual([]);
    const ok = settings({ prices: { rcd: 80 }, client: "Cliente Ejemplo", vatPercent: 10 });
    expect(parseBudgetSettings(JSON.stringify(ok))).toEqual(ok);
  });
});

describe("PDF del presupuesto", () => {
  it("sale un PDF legible con el total", async () => {
    for (const extract of [dwelling, premises]) {
      const config = settings({ client: "Cliente Ejemplo Pérez", reference: "P-2026-001", extras: Array.from({ length: 40 }, (_, index) => ({ id: `e${index}`, description: `Partida añadida número ${index} con un texto bastante largo para que tenga que partirse en dos líneas`, unit: "ud" as const, quantity: 1, price: 1 })) });
      const budget = buildBudget(extract, config);
      const bytes = await budgetPdf({ budget, settings: config, extract, date: NOW, issuer: "Instalaciones Ejemplo S.L." });
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBeGreaterThan(1);
      expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    }
  });
});
