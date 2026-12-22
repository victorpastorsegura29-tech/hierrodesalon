// El sello del cuadro y lo que lo acompaña: la comprobación distingue «falta un
// cable» de «fallo», el veredicto sale de contar, los cables se dibujan con
// los codos redondeados, el cuadro se recoloca para una pantalla estrecha y el
// presupuesto que se lleva a /presupuesto entra entero en su lista.

import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { runChecks, sortChecks } from "@/lib/cuadro/comprobar";
import { defaultDesign, isStarterWiring, setupOf, starterWires } from "@/lib/cuadro/diseno";
import { GEOMETRY, layoutPanel, MIN_RAIL_WIDTH, roundedPath, routeWires } from "@/lib/cuadro/disposicion";
import { budgetFromPanel } from "@/lib/cuadro/entrega";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromDwelling } from "@/lib/cuadro/origen";
import { cuadroPdf } from "@/lib/cuadro/pdf";
import { symbolLabelOffset, symbolShape } from "@/lib/cuadro/unifilar";
import { tallyChecks, VERDICT_LABELS } from "@/lib/cuadro/veredicto";
import { isTouched, parseSavedBudgets, upsertBudget } from "@/lib/presupuesto/guardados";
import { buildBudget } from "@/lib/presupuesto/presupuesto";

const basic = buildPanel(setupOf(defaultDesign()), []);
const high = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 180, lightPoints: 34, heating: true, airConditioning: true, dryer: true, ev: true, splitC4: true }), []);
const verdictOf = (panel: typeof basic, wires: ReturnType<typeof autoWire>) => tallyChecks(sortChecks(runChecks(panel, wires)), wires.length);

describe("veredicto del cuadro", () => {
  it("sin ningún cable está «sin cablear», no «con fallos»", () => {
    const tally = verdictOf(basic, []);
    expect(tally.verdict).toBe("sin-cablear");
    expect(tally.failures).toBe(0);
    expect(tally.pending).toBeGreaterThan(0);
  });

  it("con la llegada y el IGA puestos, faltan cables: nada de lo que falta cuenta como fallo", () => {
    const wires = starterWires();
    const checks = sortChecks(runChecks(basic, wires));
    const tally = tallyChecks(checks, wires.length);
    expect(tally).toMatchObject({ verdict: "faltan-cables", failures: 0 });
    expect(tally.pending).toBe(checks.filter((check) => check.pending).length);
    // Lo que falta se cuenta aparte de lo que está bien
    expect(tally.failures + tally.pending + tally.warnings + tally.fine).toBe(checks.length);
  });

  it("recién abierto está «por empezar»; en cuanto se toca un cable, ya no", () => {
    const wires = starterWires();
    const of = (list: typeof wires) => tallyChecks(sortChecks(runChecks(basic, list)), list.length, isStarterWiring(list)).verdict;
    expect(isStarterWiring([...wires].reverse())).toBe(true);
    expect(of(wires)).toBe("por-empezar");
    expect(of(wires.slice(1))).toBe("faltan-cables");
    expect(of([])).toBe("sin-cablear");
    const next = autoWire(basic, []).find((wire) => !wires.some((item) => item.a === wire.a && item.b === wire.b))!;
    expect(of([...wires, next])).toBe("faltan-cables");
    // Un cable de partida cambiado por otro del mismo número no engaña
    expect(isStarterWiring([...wires.slice(1), next])).toBe(false);
  });

  it("con todo cableado sale «sin fallos»", () => {
    expect(verdictOf(basic, autoWire(basic, []))).toMatchObject({ verdict: "sin-fallos", failures: 0, pending: 0, warnings: 0 });
    expect(verdictOf(high, autoWire(high, []))).toMatchObject({ verdict: "sin-fallos", failures: 0, pending: 0 });
  });

  it("un cable mal puesto es un fallo aunque falten otros: manda el fallo", () => {
    // La fase de la llegada al neutro de arriba del IGA
    const crossed = [...starterWires().filter((wire) => !(wire.a === "S.L" || wire.b === "S.L")), { a: "S.L", b: "IGA.Nt", color: "L" as const }];
    const tally = verdictOf(basic, crossed);
    expect(tally.verdict).toBe("con-fallos");
    expect(tally.failures).toBeGreaterThan(0);
  });

  it("un circuito al que solo le falta un cable está pendiente, y al ponerlo deja de estarlo", () => {
    const all = autoWire(basic, []);
    const index = all.findIndex((wire) => wire.a.startsWith("O-C1.") || wire.b.startsWith("O-C1."));
    const without = all.filter((_, position) => position !== index);
    const tally = verdictOf(basic, without);
    expect(tally).toMatchObject({ verdict: "faltan-cables", failures: 0 });
    expect(tally.pending).toBeGreaterThanOrEqual(1);
    expect(verdictOf(basic, all).pending).toBe(0);
  });

  it("primero los fallos, luego lo que falta, los avisos y lo que está bien", () => {
    const rank = (check: { level: string; pending?: boolean }) => (check.pending ? 1 : check.level === "err" ? 0 : check.level === "warn" ? 2 : 3);
    for (const wires of [[], starterWires(), autoWire(basic, [])]) {
      const order = sortChecks(runChecks(basic, wires)).map(rank);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it("el sello bueno dice «sin fallos», no «cumple»: la herramienta no comprueba toda la instalación", () => {
    expect(VERDICT_LABELS["sin-fallos"]).toBe("Sin fallos");
    expect(Object.values(VERDICT_LABELS).join(" ").toLowerCase()).not.toContain("cumple");
  });
});

describe("cables con los codos redondeados", () => {
  it("redondea cada codo y deja las puntas en las bornas", () => {
    expect(roundedPath("M10 20V50H80V90")).toBe("M10 20L10 45Q10 50 15 50L75 50Q80 50 80 55L80 90");
  });

  it("un tramo corto se redondea con menos radio, sin pasarse del tramo", () => {
    expect(roundedPath("M0 0V4H40V60")).toBe("M0 0L0 2Q0 4 2 4L35 4Q40 4 40 9L40 60");
  });

  it("un tramo sin largo no añade un codo de más y un cable recto se queda como está", () => {
    expect(roundedPath("M10 20V50H10V90")).toBe("M10 20L10 45Q10 50 10 55L10 90");
    expect(roundedPath("M10 20V90")).toBe("M10 20V90");
    expect(roundedPath("")).toBe("");
  });

  it("todos los cables de un cuadro entero empiezan y acaban donde el trazado recto", () => {
    const layout = layoutPanel(high);
    const wires = autoWire(high, []);
    const straight = routeWires(layout, wires);
    expect(straight.length).toBe(wires.length);
    for (const d of straight) {
      const rounded = roundedPath(d);
      const ends = (path: string) => {
        const numbers = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        return [numbers[0], numbers[1], numbers[numbers.length - 1]];
      };
      // Mismo punto de salida y misma altura de llegada
      expect(ends(rounded)[0]).toBe(ends(d)[0]);
      expect(ends(rounded)[1]).toBe(ends(d)[1]);
      expect(ends(rounded)[2]).toBe(ends(d)[2]);
      expect(rounded).not.toContain("NaN");
    }
  });
});

describe("el cuadro en una pantalla estrecha", () => {
  it("con el carril estrecho hay más filas, menos ancho y las mismas bornas", () => {
    const wide = layoutPanel(high);
    const narrow = layoutPanel(high, 460);
    expect(narrow.width).toBeLessThan(wide.width);
    expect(narrow.rows.length).toBeGreaterThan(wide.rows.length);
    expect(Object.keys(narrow.points).sort()).toEqual(Object.keys(wide.points).sort());
    // Ningún aparato se sale del carril
    for (const row of narrow.rows) for (const item of row.items) expect(item.x + item.w).toBeLessThanOrEqual(narrow.width);
  });

  it("el ancho del carril tiene suelo y techo", () => {
    expect(layoutPanel(basic, 10).width).toBe(layoutPanel(basic, MIN_RAIL_WIDTH).width);
    expect(layoutPanel(basic, 5000).width).toBe(layoutPanel(basic, GEOMETRY.maxWidth).width);
    expect(layoutPanel(basic).width).toBe(layoutPanel(basic, GEOMETRY.maxWidth).width);
  });

  it("en el carril estrecho se cablea y se traza todo igual", () => {
    const layout = layoutPanel(high, 460);
    const wires = autoWire(high, []);
    expect(routeWires(layout, wires).every((d) => d.startsWith("M"))).toBe(true);
  });
});

describe("rótulos del esquema", () => {
  it("el rótulo no pisa el toroidal del diferencial ni la caja del automático de escalera", () => {
    const ring = symbolShape("id", 100, 0, true).ring;
    expect(ring && 100 + symbolLabelOffset("id")).toBeGreaterThan((ring?.cx ?? 0) + (ring?.rx ?? 0));
    const box = symbolShape("mint", 100, 0, true).box;
    expect(box && 100 + symbolLabelOffset("mint")).toBeGreaterThan((box?.x ?? 0) + (box?.width ?? 0));
    expect(symbolLabelOffset("pia")).toBe(8);
  });
});

describe("PDF de un cuadro con ejemplos", () => {
  it("un cuadro con el ejemplo de escalera sale en dos hojas como mucho", async () => {
    const kit = addKit(basic, [], autoWire(basic, []), "esc", 0);
    const bytes = await cuadroPdf({ name: "Reforma de prueba", panel: kit.panel, wires: kit.wires, checks: sortChecks(runChecks(kit.panel, kit.wires)), breakerModules: 1, date: new Date("2026-12-21T12:00:00") });
    const pages = (await PDFDocument.load(bytes)).getPageCount();
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(pages).toBeLessThanOrEqual(2);
  });
});

describe("presupuesto hecho desde el cuadro", () => {
  const input = { panel: basic, breakerModules: 1 as const, prices: {}, site: "  Reforma de Ana  ", today: "2026-12-21", now: "2026-12-21T12:00:00.000Z" };

  it("lleva las partidas del cuadro, la obra y el total, y cuenta como tocado para que se guarde", () => {
    const budget = budgetFromPanel(input);
    expect(budget.extract).toBeNull();
    expect(budget.date).toBe("2026-12-21");
    expect(budget.settings.site).toBe("Reforma de Ana");
    expect(budget.settings.extras.length).toBe(9);
    expect(budget.total).toBe(buildBudget(null, budget.settings).total);
    expect(budget.total).toBeGreaterThan(0);
    expect(isTouched(budget)).toBe(true);
    expect(budget.settings.conditions).toBe("");
    expect(budgetFromPanel({ ...input, conditions: "Pago a 30 días" }).settings.conditions).toBe("Pago a 30 días");
  });

  it("entra en la lista de presupuestos y se vuelve a leer igual", () => {
    const budget = budgetFromPanel(input);
    const read = parseSavedBudgets(JSON.stringify(upsertBudget([], budget)));
    expect(read).toHaveLength(1);
    expect(read[0].id).toBe(budget.id);
    expect(read[0].settings.extras.map((line) => line.description)).toEqual(budget.settings.extras.map((line) => line.description));
    expect(read[0].total).toBe(budget.total);
  });

  it("dos presupuestos del mismo cuadro no se pisan y un nombre larguísimo se recorta", () => {
    const first = budgetFromPanel(input);
    const second = budgetFromPanel({ ...input, site: "x".repeat(500) });
    expect(second.id).not.toBe(first.id);
    expect(second.settings.site.length).toBe(300);
    expect(upsertBudget([first], second)).toHaveLength(2);
  });
});
