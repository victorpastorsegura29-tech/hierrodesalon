// Lo que sale de /cuadro: el esquema que cabe en una hoja, el PDF, las
// partidas del presupuesto y el enlace a las etiquetas.

import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { runChecks, sortChecks } from "@/lib/cuadro/comprobar";
import { defaultDesign, setupOf, starterWires } from "@/lib/cuadro/diseno";
import { budgetLines, labelsLink } from "@/lib/cuadro/entrega";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromDwelling } from "@/lib/cuadro/origen";
import { cuadroPdf } from "@/lib/cuadro/pdf";
import { buildFeedTree } from "@/lib/cuadro/red";
import { layoutSingleLine, SINGLE_LINE, symbolLabels, symbolShape } from "@/lib/cuadro/unifilar";
import { buildPanelLayout, ownRcdCount, splitIntoRcdGroups, type LabelCircuit } from "@/lib/etiquetas/cuadro";
import { panelFromQuery, panelToQuery } from "@/lib/etiquetas/enlace";
import { buildBudget, DEFAULT_BUDGET_SETTINGS } from "@/lib/presupuesto/presupuesto";

const basic = buildPanel(setupOf(defaultDesign()), []);
const high = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 180, lightPoints: 34, heating: true, airConditioning: true, dryer: true, ev: true, splitC4: true }), []);
const DATE = new Date("2026-12-21T12:00:00");

describe("esquema unifilar en bandas", () => {
  it("si cabe, sale entero como siempre", () => {
    const wires = autoWire(basic, []);
    const layout = layoutSingleLine(basic, buildFeedTree(basic, wires));
    expect(layout?.bands).toBe(1);
    expect(layout?.pos.IGA.y).toBe(SINGLE_LINE.top);
    expect(layout?.pos.ID1.y).toBe(SINGLE_LINE.top + SINGLE_LINE.level);
    // Las salidas, todas a la misma altura
    expect(new Set(basic.leaves.map((leaf) => layout?.pos[leaf.id].y)).size).toBe(1);
    expect(layout?.drops).toHaveLength(basic.devices.length - 1 + basic.leaves.length);
  });

  it("si no cabe, se parte en bandas sin pasarse del ancho y sin dejar nada fuera", () => {
    const wires = autoWire(high, []);
    const tree = buildFeedTree(high, wires);
    const wide = layoutSingleLine(high, tree);
    const narrow = layoutSingleLine(high, tree, 520);
    expect(wide?.bands).toBe(1);
    expect(wide?.width ?? 0).toBeGreaterThan(900);
    expect(narrow?.bands ?? 0).toBeGreaterThan(1);
    expect(narrow?.width ?? Infinity).toBeLessThanOrEqual(520);
    for (const id of [...high.devices.map((device) => device.id), ...high.leaves.map((leaf) => leaf.id)]) expect(narrow?.pos[id], id).toBeDefined();
    // Ninguna posición se repite: nada se pisa
    const spots = Object.entries(narrow?.pos ?? {}).filter(([id]) => id !== "SRC").map(([, at]) => `${Math.round(at.x)}:${Math.round(at.y)}`);
    expect(new Set(spots).size).toBe(spots.length);
    expect(narrow?.drops).toHaveLength(high.devices.length - 1 + high.leaves.length);
  });

  it("en la pantalla de un móvil también cabe el cuadro básico", () => {
    const layout = layoutSingleLine(basic, buildFeedTree(basic, autoWire(basic, [])), 330);
    expect(layout?.bands ?? 0).toBeGreaterThan(1);
    expect(layout?.width ?? Infinity).toBeLessThanOrEqual(330);
  });

  it("sin la llegada conectada no hay esquema", () => {
    expect(layoutSingleLine(basic, buildFeedTree(basic, []))).toBeNull();
    expect(layoutSingleLine(basic, buildFeedTree(basic, starterWires()))?.pos.ID1).toBeDefined();
  });

  it("los símbolos y los rótulos salen de un solo sitio", () => {
    expect(symbolShape("id", 100, 50, true).ring).toEqual({ cx: 100, cy: 99, rx: 9, ry: 4 });
    expect(symbolShape("pia", 100, 50, false).neutral).toContain("M100 90L85 72");
    expect(symbolShape("pia", 100, 50, true).neutral).toBe("");
    expect(symbolShape("mint", 100, 50, true).text).toBe("AE");
    expect(symbolLabels(basic.devices[0])).toEqual(["IGA", "25 A"]);
    expect(symbolLabels(high.devices.find((device) => device.id === "IDVE")!)).toEqual(["ID VE", "40 A", "30 mA A"]);
  });
});

describe("PDF del cuadro", () => {
  const pdfOf = async (panel: typeof basic, wires = autoWire(panel, [])) =>
    PDFDocument.load(await cuadroPdf({ name: "Reforma de Ana", panel, wires, checks: sortChecks(runChecks(panel, wires)), breakerModules: 1, date: DATE }));

  it("el cuadro básico cabe en una hoja", async () => {
    const pdf = await pdfOf(basic);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Cuadro eléctrico · Reforma de Ana");
    expect(pdf.getCreator()).toBe("InstalaCalc");
  });

  it("un cuadro grande, con ejemplos y sin cablear del todo, también sale", async () => {
    const kit = addKit(high, [], autoWire(high, []), "esc", 0);
    expect((await pdfOf(kit.panel, kit.wires)).getPageCount()).toBeGreaterThanOrEqual(1);
    expect((await pdfOf(high, starterWires())).getPageCount()).toBeGreaterThanOrEqual(1);
    expect((await pdfOf(high, [])).getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("con marca propia no lleva la de InstalaCalc", async () => {
    const wires = autoWire(basic, []);
    const bytes = await cuadroPdf({ name: "Piso", panel: basic, wires, checks: [], breakerModules: 2, date: DATE, branding: { brand: null, own: true } });
    expect((await PDFDocument.load(bytes)).getCreator()).not.toBe("InstalaCalc");
  });
});

describe("al presupuesto", () => {
  it("saca los aparatos, la caja y el montaje con los precios de partida", () => {
    const lines = budgetLines(basic, 1, {});
    expect(lines.map((line) => `${line.quantity} × ${line.description} · ${line.price}`)).toEqual([
      "1 × Interruptor general automático (IGA) 2P de 25 A · 25",
      "1 × Interruptor diferencial 2P 25 A 30 mA · 70",
      "2 × Interruptor automático 1P+N de 10 A · 12".replace("2 ×", "1 ×"),
      "2 × Interruptor automático 1P+N de 16 A · 12",
      "1 × Interruptor automático 1P+N de 20 A · 13",
      "1 × Interruptor automático 1P+N de 25 A · 15",
      "1 × Caja de cuadro de empotrar de 12 módulos · 20",
      "1 × Montaje del cuadro · 60",
      "5 × Conexión de cada circuito en el cuadro · 8",
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
    // Entra tal cual en un presupuesto a mano, en sus capítulos
    const budget = buildBudget(null, { ...DEFAULT_BUDGET_SETTINGS, extras: lines });
    expect(budget.chapters.map((item) => item.chapter)).toEqual(["board", "labour"]);
    expect(budget.subtotal).toBe(25 + 70 + 12 + 24 + 13 + 15 + 20 + 60 + 40);
  });

  it("usa los precios propios del instalador y cuenta los ejemplos", () => {
    const kit = addKit(basic, [], autoWire(basic, []), "tel", 0);
    const lines = budgetLines(kit.panel, 2, { "breaker:10": 9.5, "board-box:24": 33, "mech-light": 4 });
    const find = (text: string) => lines.find((line) => line.description.includes(text));
    expect(find("1P+N de 10 A")).toMatchObject({ quantity: 2, price: 9.5, catalogId: "breaker:10" });
    expect(find("Telerruptor")).toMatchObject({ quantity: 1, price: 0, chapter: "board" });
    expect(find("24 módulos")).toMatchObject({ price: 33 });
    expect(find("Pulsador")).toMatchObject({ quantity: 2, price: 8, chapter: "mechanisms" });
    expect(find("Punto de luz")).toMatchObject({ quantity: 2, price: 4 });
    expect(find("Conexión de cada circuito")).toMatchObject({ quantity: 6 });
  });
});

describe("a las etiquetas", () => {
  it("lleva los circuitos con el mismo reparto por diferencial y vuelve igual de la dirección", () => {
    const link = labelsLink(high, 2);
    expect(link.groupSizes.reduce((sum, size) => sum + size, 0)).toBe(link.circuits.length);
    expect(link.groupSizes).toHaveLength(high.rcdCount + 1);
    expect(link.groupSizes[link.groupSizes.length - 1]).toBe(1);
    expect(link.circuits[link.circuits.length - 1].code).toBe("C13");
    expect(link.circuits[0]).toMatchObject({ code: "C1", label: "Iluminación", breakerA: 10, sectionMm2: 1.5 });
    const back = panelFromQuery(panelToQuery(link));
    expect(back).toEqual(link);
  });

  it("las etiquetas respetan ese reparto en vez de repartir a partes iguales", () => {
    const link = labelsLink(high, 1);
    const layout = buildPanelLayout({ circuits: link.circuits, mainBreakerA: link.mainBreakerA, rcdCount: 1, rcdRatingA: link.rcdRatingA, rcdSensitivityMa: 30, modules: { main: 2, rcd: 2, breaker: 1 }, rowModules: 12, groupSizes: link.groupSizes });
    expect(layout.groups.map((group) => group.circuits.length)).toEqual(link.groupSizes);
    expect(layout.warnings.map((warning) => warning.code)).not.toContain("rcd-raised");
    // Sin reparto dado, o si no cuadra, como siempre
    const circuits: LabelCircuit[] = link.circuits.slice(0, 7);
    expect(splitIntoRcdGroups(circuits, 2).map((group) => group.circuits.length)).toEqual([4, 3]);
    expect(splitIntoRcdGroups(circuits, 2, [5, 5]).map((group) => group.circuits.length)).toEqual([4, 3]);
    expect(splitIntoRcdGroups(circuits, 2, [5, 2]).map((group) => group.circuits.length)).toEqual([5, 2]);
  });

  it("los PIA de un ejemplo salen detrás, en su grupo", () => {
    const kit = addKit(basic, [], autoWire(basic, []), "esc", 0);
    const link = labelsLink(kit.panel, 1);
    expect(link.circuits[link.circuits.length - 1]).toMatchObject({ code: "Q1", breakerA: 10, sectionMm2: 1.5 });
    expect(link.groupSizes).toEqual([5, 1]);
  });

  it("un PIA añadido que cuelga de un diferencial que ya estaba no se inventa otro, y sale su telerruptor", () => {
    // Vivienda con aire y calefacción: dos diferenciales; el ejemplo cuelga del primero, pero va detrás en el carril
    const base = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 95, heating: true, airConditioning: true, ev: true }), []);
    const kit = addKit(base, [], autoWire(base, []), "tel", 0);
    expect(kit.ownRcd).toBeNull();
    const link = labelsLink(kit.panel, 1, kit.wires);
    const host = Number(kit.extras.find((item) => item.kind === "pia")?.host?.slice(2));
    expect(link.circuits[link.circuits.length - 1]).toMatchObject({ code: "Q1", hostRcd: host, controls: [{ code: "TL1", label: "Telerruptor", modules: 1 }] });
    expect(panelFromQuery(panelToQuery(link))).toEqual(link);
    const layout = buildPanelLayout({ circuits: link.circuits, mainBreakerA: 40, rcdCount: 1, rcdRatingA: 40, rcdSensitivityMa: 30, modules: { main: 2, rcd: 2, breaker: 1 }, rowModules: 12, groupSizes: link.groupSizes });
    // El mismo orden que en el carril
    expect(layout.devices.map((device) => device.heading.replace(" ", ""))).toEqual(kit.panel.devices.map((device) => device.name.replace(" ", "")));
    expect(layout.devices.find((device) => device.heading === `ID ${host}`)?.title).toContain("Q1");
    expect(ownRcdCount(link.circuits, link.groupSizes)).toBe(base.rcdCount + 1);
    // El de la recarga, con el nombre del cuadro y su clase
    expect(layout.devices.find((device) => device.heading === "ID VE")).toMatchObject({ title: "C13", detail: "40 A · 30 mA · clase A" });
  });

  it("dos ejemplos: el que trae su diferencial lo lleva delante", () => {
    const first = addKit(basic, [], autoWire(basic, []), "esc", 0);
    const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
    const link = labelsLink(second.panel, 1, second.wires);
    const layout = buildPanelLayout({ circuits: link.circuits, mainBreakerA: 25, rcdCount: 1, rcdRatingA: 40, rcdSensitivityMa: 30, modules: { main: 2, rcd: 2, breaker: 1 }, rowModules: 12, groupSizes: link.groupSizes });
    expect(layout.devices.map((device) => device.heading.replace(" ", ""))).toEqual(second.panel.devices.map((device) => device.name));
  });

  it("una dirección rota o de otra cosa no se lee", () => {
    expect(panelFromQuery("sup=90&luz=20")).toBeNull();
    expect(panelFromQuery("cuadro=1&iga=25&id=40&g=2&c=C1|Luz|10|1.5")).toBeNull();
    expect(panelFromQuery("cuadro=1&iga=25&id=40&g=1&c=C1|Luz|10")).toBeNull();
    expect(panelFromQuery("cuadro=1&iga=0&id=40&g=1&c=C1|Luz|10|1.5")).toBeNull();
    expect(panelFromQuery("cuadro=1&iga=25&id=40&g=1&c=C1|Luz|10|1.5")?.circuits).toHaveLength(1);
    expect(panelFromQuery("cuadro=1&iga=25&id=40&g=1&c=C1|Luz|10|1.5&h=2|1")).toBeNull();
    expect(panelFromQuery("cuadro=1&iga=25&id=40&g=1&c=C1|Luz|10|1.5&m=1|TL1|Telerruptor|99")).toBeNull();
  });
});
