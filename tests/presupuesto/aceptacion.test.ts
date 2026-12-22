import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { isSigned, lastValidDay, missingForAcceptance, signBudget, statusNote, unsignBudget, withStatus } from "@/lib/presupuesto/aceptacion";
import { budgetTitle, newBudget, onlyBudgets, parseSavedBudgets, SAVED_BUDGETS_MAX, upsertBudget, withDossierDetails, type SavedBudget } from "@/lib/presupuesto/guardados";
import { budgetPdf } from "@/lib/presupuesto/pdf";
import { buildBudget, EXAMPLE_CONDITIONS, MAX_CONDITIONS, parseBudgetSettings, type BudgetSettings } from "@/lib/presupuesto/presupuesto";
import { budgetFromTemplate, duplicateBudget, templateFrom, templateNamed, templatesIn, withoutClient } from "@/lib/presupuesto/plantillas";
import { pngDataUrl } from "../marca/imagenes";
import { hex, pdfDrawing, pdfImageCount } from "../marca/leer-pdf";
import { TEST_EXTRACT } from "./extracto-de-prueba";

const TODAY = "2026-12-22";
const NOW = "2026-12-22T09:00:00.000Z";
const LATER = "2026-12-22T10:00:00.000Z";
const SIGNATURE = { image: pngDataUrl(60, 20), signer: "Ana Pérez, 00000000T", signedAt: LATER };

const LINES = [
  { id: "a", description: "Cuadro de 24 módulos", unit: "ud" as const, quantity: 1, price: 180 },
  { id: "b", description: "Mano de obra", unit: "h" as const, quantity: 6, price: 30 },
];
function budget(changes: Partial<SavedBudget> = {}, settings: Partial<BudgetSettings> = {}): SavedBudget {
  const base = newBudget(null, {}, TODAY, NOW);
  return { ...base, updatedAt: NOW, settings: { ...base.settings, client: "Ana Pérez", site: "C/ Mayor, 3", reference: "2026/07", extras: structuredClone(LINES), ...settings }, ...changes };
}
const pdfOf = (item: SavedBudget) =>
  budgetPdf({ budget: buildBudget(item.extract, item.settings), settings: item.settings, extract: item.extract, date: new Date("2026-12-22T12:00:00Z"), acceptance: item.acceptance });

describe("estado de un presupuesto", () => {
  it("empieza en borrador, y uno guardado antes de que hubiera estados también lo es", () => {
    const fresh = budget();
    expect([fresh.status, fresh.acceptance, fresh.template]).toEqual(["borrador", null, null]);
    const { status, statusAt, acceptance, template, ...old } = fresh;
    expect([status, statusAt, acceptance, template]).toEqual(["borrador", null, null, null]);
    const { conditions, costs, ...oldSettings } = old.settings;
    expect([conditions, costs.hours]).toEqual(["", null]);
    const [read] = parseSavedBudgets(JSON.stringify([{ ...old, settings: oldSettings }]));
    expect(read).toEqual(fresh);
    expect(statusNote(read)).toBe("");
  });

  it("guarda cuándo cambió y no toca la fecha si se repite", () => {
    const sent = withStatus(budget(), "enviado", NOW);
    expect([sent.status, sent.statusAt, statusNote(sent)]).toEqual(["enviado", NOW, "enviado"]);
    expect(withStatus(sent, "enviado", LATER)).toBe(sent);
  });

  it("dice el último día en que vale la oferta, también al cambiar de año", () => {
    expect(lastValidDay(budget({}, { validityDays: 30 }))).toBe("2027-01-21");
    expect(lastValidDay(budget({ date: "2028-02-28" }, { validityDays: 1 }))).toBe("2028-02-29");
  });
});

describe("firma del cliente", () => {
  it("pide el cliente, una partida y que haya precio", () => {
    expect(missingForAcceptance(budget())).toEqual([]);
    expect(missingForAcceptance(budget({}, { client: " " }))).toEqual(["el cliente"]);
    expect(missingForAcceptance(budget({}, { extras: [] }))).toEqual(["alguna partida"]);
    expect(missingForAcceptance(budget({}, { extras: [{ ...LINES[0], price: 0 }] }))).toEqual(["los precios"]);
  });

  it("apunta el total aceptado, pasa a aceptado y al quitarla vuelve a borrador", () => {
    const signed = signBudget(budget(), SIGNATURE);
    expect(isSigned(signed)).toBe(true);
    expect([signed.status, signed.statusAt, signed.acceptance?.total, statusNote(signed)]).toEqual(["aceptado", LATER, 435.6, "aceptado y firmado"]);
    expect(withStatus(signed, "rechazado", LATER)).toBe(signed);
    expect(parseSavedBudgets(JSON.stringify([signed]))).toEqual([signed]);
    const open = unsignBudget(signed, LATER);
    expect([open.status, open.acceptance]).toEqual(["borrador", null]);
  });

  it("congela los precios y las cantidades que salían del plano", () => {
    const fromPlan: SavedBudget = { ...newBudget(TEST_EXTRACT, { rcd: 50 }, TODAY, NOW), updatedAt: NOW };
    const before = buildBudget(fromPlan.extract, fromPlan.settings);
    const signed = signBudget({ ...fromPlan, settings: { ...fromPlan.settings, client: "Ana" } }, SIGNATURE);
    expect(before.lines.length).toBeGreaterThan(5);
    for (const line of before.lines) {
      expect(signed.settings.prices[line.id], line.id).toBe(line.price);
      expect(signed.settings.quantities[line.id], line.id).toBe(line.quantity);
    }
    expect(buildBudget(signed.extract, signed.settings).total).toBe(before.total);
    expect(signed.acceptance?.total).toBe(before.total);
  });

  it("el expediente del mismo plano no cambia uno firmado", () => {
    const signed = signBudget({ ...newBudget(TEST_EXTRACT, {}, TODAY, NOW), updatedAt: NOW }, SIGNATURE);
    expect(withDossierDetails(signed, { extractAt: TEST_EXTRACT.createdAt, client: "Otro", site: "Otra", projectId: null })).toBe(signed);
  });

  it("si la lista se llena, no salen los firmados ni las plantillas", () => {
    const signed = { ...signBudget(budget(), SIGNATURE), id: "firmado" };
    const template = { ...templateFrom(budget(), "Cuadro", TODAY, NOW), id: "plantilla" };
    let list: SavedBudget[] = [signed, template];
    for (let index = 0; index < SAVED_BUDGETS_MAX + 3; index += 1) list = upsertBudget(list, budget({ id: `p${index}` }));
    expect(list).toHaveLength(SAVED_BUDGETS_MAX);
    expect(list.some((item) => item.id === "firmado")).toBe(true);
    expect(list.some((item) => item.id === "plantilla")).toBe(true);
    expect(list.some((item) => item.id === "p0")).toBe(false);
  });
});

describe("plantillas y copias", () => {
  it("una plantilla lleva las partidas y las condiciones, sin nada del cliente", () => {
    const source = signBudget(budget({ projectId: "p1", installationId: "i1" }, { conditions: "50 % al aceptar", clientIdNumber: "00000000T", clientPhone: "600 000 000" }), SIGNATURE);
    const template = templateFrom(source, "  Cambio de cuadro ", TODAY, NOW);
    expect([template.template, template.status, template.acceptance, template.projectId, template.installationId]).toEqual(["Cambio de cuadro", "borrador", null, null, null]);
    expect(JSON.stringify(template)).not.toMatch(/Ana|Mayor|00000000T|600 000|2026\/07/);
    expect(template.settings.extras.map((line) => [line.description, line.quantity, line.price])).toEqual([
      ["Cuadro de 24 módulos", 1, 180],
      ["Mano de obra", 6, 30],
    ]);
    expect(template.total).toBe(435.6);
    expect(parseSavedBudgets(JSON.stringify([template]))).toEqual([template]);
  });

  it("la de un plano deja escritas sus partidas y no depende del plano", () => {
    const fromPlan: SavedBudget = { ...newBudget(TEST_EXTRACT, { rcd: 50 }, TODAY, NOW), updatedAt: NOW };
    fromPlan.settings.costs.lines = { rcd: 22 };
    const built = buildBudget(fromPlan.extract, fromPlan.settings);
    const template = templateFrom(fromPlan, "Vivienda básica", TODAY, NOW);
    expect(template.extract).toBeNull();
    const again = buildBudget(null, template.settings);
    expect(again.total).toBe(built.total);
    expect(again.chapters.map((item) => item.chapter)).toEqual(built.chapters.map((item) => item.chapter));
    const rcd = template.settings.extras.find((line) => line.description === built.lines.find((item) => item.id === "rcd")?.description);
    expect(rcd && template.settings.costs.lines[rcd.id]).toBe(22);
  });

  it("no se mezclan con los presupuestos y se reconocen por el nombre", () => {
    const list = [templateFrom(budget(), "Zanja", TODAY, NOW), budget(), templateFrom(budget(), "Cuadro básico", TODAY, NOW)];
    expect(onlyBudgets(list)).toHaveLength(1);
    expect(templatesIn(list).map((item) => item.template)).toEqual(["Cuadro básico", "Zanja"]);
    expect(templateNamed(list, "CUADRO BASICO ")?.template).toBe("Cuadro básico");
    expect(templateNamed(list, "Cuadro")).toBeUndefined();
    const same = templateFrom(budget(), "Zanja", TODAY, LATER, list[0]);
    expect(same.id).toBe(list[0].id);
  });

  it("de una plantilla sale un presupuesto nuevo, con las condiciones guardadas si ella no tiene", () => {
    const template = templateFrom(budget(), "Cuadro", "2026-01-01", NOW);
    const next = budgetFromTemplate(template, "Pago a 30 días", TODAY, LATER);
    expect(next.id).not.toBe(template.id);
    expect([next.template, next.date, next.settings.conditions, next.total]).toEqual([null, TODAY, "Pago a 30 días", template.total]);
    next.settings.extras[0].price = 1;
    expect(template.settings.extras[0].price).toBe(180);
    expect(budgetFromTemplate(templateFrom(budget({}, { conditions: "Las mías" }), "x", TODAY, NOW), "Otras", TODAY, NOW).settings.conditions).toBe("Las mías");
  });

  it("la copia no hereda firma ni referencia, y puede quedarse sin cliente", () => {
    const signed = signBudget(budget({ installationId: "i1" }), SIGNATURE);
    const copy = duplicateBudget(signed, "2027-01-02", LATER);
    expect(copy.id).not.toBe(signed.id);
    expect([copy.status, copy.acceptance, copy.date, copy.settings.reference, budgetTitle(copy), copy.installationId]).toEqual(["borrador", null, "2027-01-02", "", "Ana Pérez", "i1"]);
    const clean = withoutClient(copy, LATER);
    expect([budgetTitle(clean), clean.installationId, clean.settings.extras.length]).toEqual(["Sin nombre", null, 2]);
  });

  it("uno nuevo empieza con las condiciones guardadas", () => {
    expect(newBudget(null, {}, TODAY, NOW, null, {}, "Pago a 30 días").settings.conditions).toBe("Pago a 30 días");
  });
});

describe("PDF del presupuesto", () => {
  it("lleva las condiciones escritas en lugar de la frase fija", async () => {
    const plain = pdfDrawing(await pdfOf(budget()));
    expect(plain).toContain(hex("No incluye ayudas de alba"));
    expect(plain).not.toContain(hex("Condiciones"));
    const written = pdfDrawing(await pdfOf(budget({}, { conditions: EXAMPLE_CONDITIONS })));
    expect(written).toContain(hex("Condiciones"));
    expect(written).toContain(hex("Forma de pago: 50 % al aceptar"));
    expect(written).toContain(hex("Oferta v") + "E1" + hex("lida durante 30 d"));
    expect(written).not.toContain(hex("ni lo que no figure en este presupuesto."));
  });

  it("deja el hueco para firmar en papel y, firmado, lleva la firma y lo aceptado", async () => {
    const paper = await pdfOf(budget());
    expect(pdfDrawing(paper)).toContain(hex("Nombre, DNI y fecha:"));
    const base = await pdfImageCount(paper);
    const signed = await pdfOf(signBudget(budget(), SIGNATURE));
    expect(await pdfImageCount(signed)).toBeGreaterThan(base);
    expect(pdfDrawing(signed)).toContain(hex("Acepta este presupuesto por 435,60 "));
    expect(pdfDrawing(signed)).toContain(hex("Ana P") + "E9" + hex("rez, 00000000T"));
    expect(pdfDrawing(signed)).not.toContain(hex("Nombre, DNI y fecha:"));
  });

  it("los costes no cambian ni un byte de lo dibujado", async () => {
    const plain = budget();
    const withCosts = structuredClone(plain);
    withCosts.settings.costs = { lines: { a: 95.37 }, hours: 7, hourCost: 21.13, other: 12.34 };
    expect(pdfDrawing(await pdfOf(withCosts))).toBe(pdfDrawing(await pdfOf(plain)));
  });

  it("sale con Ω, ≤ y palabras larguísimas, y reparte en hojas las condiciones largas", async () => {
    const odd = budget({}, { extras: [{ ...LINES[0], description: `Puesta a tierra ≤ 20 Ω ${"x".repeat(200)}` }], conditions: Array.from({ length: 90 }, (_, index) => `${index + 1}. Condición de prueba`).join("\n") });
    const bytes = await pdfOf(odd);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
    expect(pdfDrawing(bytes)).toContain(hex("90. Condici"));
  });
});

describe("condiciones guardadas", () => {
  it("se recortan si son larguísimas, sin perder lo demás", () => {
    const read = parseBudgetSettings(JSON.stringify({ ...budget().settings, conditions: "a".repeat(MAX_CONDITIONS + 50) }));
    expect(read.conditions).toHaveLength(MAX_CONDITIONS);
    expect(read.client).toBe("Ana Pérez");
  });
});
