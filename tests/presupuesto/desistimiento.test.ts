import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { brandTrader, emptyBrand } from "@/lib/marca/marca";
import { signBudget, unsignBudget } from "@/lib/presupuesto/aceptacion";
import { catalogKey, hasCatalogContent, mergeCatalogs, parseCatalog } from "@/lib/presupuesto/catalogo";
import { contractName, EMPTY_TRADER, lastWithdrawalDay, mergeTrader, missingTraderFields, parseTrader, withdrawalForm, withdrawalNotice, type BudgetWithdrawal, type TraderDetails } from "@/lib/presupuesto/desistimiento";
import { newBudget, parseSavedBudgets, type SavedBudget } from "@/lib/presupuesto/guardados";
import { budgetPdf } from "@/lib/presupuesto/pdf";
import { duplicateBudget, templateFrom, withoutClient } from "@/lib/presupuesto/plantillas";
import { buildBudget, parseBudgetSettings, type BudgetSettings } from "@/lib/presupuesto/presupuesto";
import { pngDataUrl } from "../marca/imagenes";
import { hex, pdfDrawing } from "../marca/leer-pdf";

const TODAY = "2026-12-22";
const NOW = "2026-12-22T09:00:00.000Z";
const SIGNATURE = { image: pngDataUrl(60, 20), signer: "Ana Pérez, 00000000T", signedAt: "2026-12-22T10:00:00.000Z" };
const TRADER: TraderDetails = { name: "Instalaciones Prueba", address: "Calle Falsa, 1, Madrid", phone: "600 000 000", email: "hola@ejemplo.es" };
const WITHDRAWAL: BudgetWithdrawal = { days: 14, earlyStart: false, trader: TRADER };

function budget(settings: Partial<BudgetSettings> = {}): SavedBudget {
  const base = newBudget(null, {}, TODAY, NOW);
  const extras = [{ id: "a", description: "Cuadro de 24 huecos", unit: "ud" as const, quantity: 1, price: 180 }];
  return { ...base, updatedAt: NOW, settings: { ...base.settings, client: "Ana Pérez", site: "C/ Mayor, 3", reference: "2026/07", extras, ...settings } };
}
const pdfOf = (item: SavedBudget, trader?: TraderDetails) =>
  budgetPdf({ budget: buildBudget(item.extract, item.settings), settings: item.settings, extract: item.extract, date: new Date("2026-12-22T12:00:00Z"), acceptance: item.acceptance, trader });
const pagesOf = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

describe("quién contrata", () => {
  it("empieza sin contestar y solo admite 0, 14 o 30 días", () => {
    expect(budget().settings.withdrawalDays).toBeNull();
    for (const [written, read] of [[0, 0], [14, 14], [30, 30], [7, null], ["14", null], [undefined, null]] as const) {
      expect(parseBudgetSettings(JSON.stringify({ ...budget().settings, withdrawalDays: written })).withdrawalDays, String(written)).toBe(read);
    }
  });

  it("la copia lo mantiene; sin cliente y en una plantilla vuelve a preguntarse", () => {
    const source = budget({ withdrawalDays: 14 });
    const copy = duplicateBudget(source, TODAY, NOW);
    expect(copy.settings.withdrawalDays).toBe(14);
    expect(withoutClient(copy, NOW).settings.withdrawalDays).toBeNull();
    expect(templateFrom(source, "Cuadro", TODAY, NOW).settings.withdrawalDays).toBeNull();
  });
});

describe("textos oficiales", () => {
  it("la información es la del anexo I.A para un contrato de servicios, con la empresa puesta", () => {
    const text = withdrawalNotice(14, TRADER).flatMap((block) => block.paragraphs).join("\n");
    expect(text).toContain("Tiene usted derecho a desistir del presente contrato en un plazo de catorce días naturales sin necesidad de justificación.");
    expect(text).toContain("El plazo de desistimiento expirará a los catorce días naturales del día de la celebración del contrato.");
    expect(text).toContain("deberá usted notificarnos (Instalaciones Prueba, Calle Falsa, 1, Madrid, teléfono 600 000 000, correo electrónico hola@ejemplo.es) su decisión de desistir del contrato a través de una declaración inequívoca");
    expect(text).toContain("le devolveremos todos los pagos recibidos de usted");
    expect(text).toContain("nos abonará un importe proporcional a la parte ya prestada del servicio");
    // Nada del modelo sin rellenar
    expect(text).not.toMatch(/\(\d\)|catorce\/treinta|insértese|\(\*\)/);
  });

  it("con visita sin pedir son treinta días, y el reembolso sigue en 14", () => {
    const text = withdrawalNotice(30, TRADER).flatMap((block) => block.paragraphs).join("\n");
    expect(text.match(/treinta días naturales/g)).toHaveLength(2);
    expect(text).not.toContain("catorce");
    expect(text).toContain("a más tardar 14 días naturales a partir de la fecha en la que se nos informe");
  });

  it("el formulario lleva la empresa y el contrato, y deja rayas donde falta algo", () => {
    const form = withdrawalForm(TRADER, contractName({ reference: " 2026/07 ", site: "C/ Mayor, 3" }));
    expect(form.lines[0]).toBe("A la atención de Instalaciones Prueba, Calle Falsa, 1, Madrid, correo electrónico hola@ejemplo.es");
    expect(form.lines[1]).toContain("contrato de prestación del siguiente servicio: instalación del presupuesto 2026/07, en C/ Mayor, 3");
    expect(withdrawalForm(EMPTY_TRADER, contractName({ reference: "", site: "" })).lines[0]).toMatch(/^A la atención de _+, _+, correo electrónico _+$/);
  });
});

describe("hasta cuándo", () => {
  it("no cuenta el día de la firma y pasa de mes y de año", () => {
    expect(lastWithdrawalDay("2026-12-22T10:00:00", 14)).toBe("2027-01-05");
    expect(lastWithdrawalDay("2026-12-22T10:00:00", 30)).toBe("2027-01-21");
    expect(lastWithdrawalDay("2028-02-21T10:00:00", 14)).toBe("2028-03-06");
  });

  it("si el último día es sábado o domingo, pasa al lunes", () => {
    // Firmado un sábado y un domingo: a los 14 días vuelve a ser sábado y domingo
    expect(lastWithdrawalDay("2026-12-26T10:00:00", 14)).toBe("2027-01-11");
    expect(lastWithdrawalDay("2026-12-27T10:00:00", 14)).toBe("2027-01-11");
    expect(lastWithdrawalDay("2026-12-25T10:00:00", 14)).toBe("2027-01-08");
  });

  it("vale el día del reloj de quien firma, también a última hora", () => {
    expect(lastWithdrawalDay("2026-12-22T23:59:00", 14)).toBe("2027-01-05");
    expect(lastWithdrawalDay("2026-12-22T00:01:00", 14)).toBe("2027-01-05");
    expect(lastWithdrawalDay("ayer", 14)).toBe("");
  });
});

describe("datos de la empresa", () => {
  it("salen de la cuenta y, lo que falte, de lo escrito", () => {
    const brand = { ...emptyBrand(), company: "Mi empresa", address: "Calle Falsa, 1", town: "Madrid" };
    expect(brandTrader(brand)).toEqual({ name: "Mi empresa", address: "Calle Falsa, 1, Madrid", phone: "", email: "" });
    expect(missingTraderFields(brandTrader(brand))).toEqual(["phone", "email"]);
    expect(mergeTrader(brandTrader(brand), { ...TRADER, phone: " 600 000 000 " })).toEqual({ ...TRADER, name: "Mi empresa" , address: "Calle Falsa, 1, Madrid" });
    expect(missingTraderFields(brandTrader(null))).toHaveLength(4);
  });

  it("se guardan con el catálogo, recortados, y uno de antes sigue valiendo", () => {
    const read = parseCatalog({ trader: { name: "x".repeat(500), address: 3 } });
    expect(read.trader?.name).toHaveLength(200);
    expect(read.trader?.address).toBe("");
    expect(hasCatalogContent(read)).toBe(true);
    const old = parseCatalog({ marginPercent: 0 });
    expect(old.trader).toBeNull();
    expect(hasCatalogContent(old)).toBe(false);
    expect(parseTrader({ name: "  " })).toBeNull();
    expect(mergeCatalogs(parseCatalog({ trader: TRADER }), old).trader).toEqual(TRADER);
    expect(catalogKey(parseCatalog({ trader: TRADER }))).not.toBe(catalogKey(old));
  });
});

describe("al firmar", () => {
  it("se guarda lo que leyó y pidió el cliente, y al quitar la firma se borra", () => {
    const signed = signBudget(budget({ withdrawalDays: 14 }), SIGNATURE, { ...WITHDRAWAL, earlyStart: true });
    expect(signed.acceptance?.withdrawal).toEqual({ days: 14, earlyStart: true, trader: TRADER });
    expect(parseSavedBudgets(JSON.stringify([signed]))).toEqual([signed]);
    expect(unsignBudget(signed, NOW).acceptance).toBeNull();
    expect(signBudget(budget({ withdrawalDays: 0 }), SIGNATURE).acceptance?.withdrawal).toBeNull();
  });

  it("si esa parte llega mal no se pierde la firma", () => {
    const signed = signBudget(budget({ withdrawalDays: 14 }), SIGNATURE, WITHDRAWAL);
    const broken = { ...signed, acceptance: { ...signed.acceptance, withdrawal: { days: 9 } } };
    const [read] = parseSavedBudgets(JSON.stringify([broken]));
    expect([read.acceptance?.signer, read.acceptance?.withdrawal]).toEqual([SIGNATURE.signer, null]);
  });
});

describe("PDF", () => {
  const SHEET = hex("n sobre el derecho de desistimiento");
  const EARLY = hex("Pido que el trabajo empiece antes");

  it("sin contestar o si no le toca, no lleva la hoja", async () => {
    for (const withdrawalDays of [null, 0] as const) {
      const bytes = await pdfOf(budget({ withdrawalDays }), TRADER);
      expect(pdfDrawing(bytes)).not.toContain(SHEET);
      expect(await pagesOf(bytes)).toBe(1);
    }
  });

  it("para firmar en papel lleva la hoja oficial en una sola página más y la casilla de empezar ya", async () => {
    const bytes = await pdfOf(budget({ withdrawalDays: 14 }), TRADER);
    const drawing = pdfDrawing(bytes);
    expect(await pagesOf(bytes)).toBe(2);
    expect(drawing).toContain(SHEET);
    expect(drawing).toContain(EARLY);
    expect(drawing).toContain(hex("Modelo de formulario de desistimiento"));
    expect(drawing).toContain(hex("Instalaciones Prueba, Calle Falsa, 1, Madrid"));
  });

  it("firmado, sale la empresa que leyó el cliente y solo dice que pidió empezar si lo pidió", async () => {
    const other = { ...TRADER, name: "Otro nombre" };
    const waiting = pdfDrawing(await pdfOf(signBudget(budget({ withdrawalDays: 14 }), SIGNATURE, WITHDRAWAL), other));
    expect(waiting).toContain(hex("Instalaciones Prueba, Calle Falsa, 1, Madrid"));
    expect(waiting).not.toContain(hex("Otro nombre"));
    expect(waiting).not.toContain(EARLY);
    const early = pdfDrawing(await pdfOf(signBudget(budget({ withdrawalDays: 14 }), SIGNATURE, { ...WITHDRAWAL, earlyStart: true })));
    expect(early).toContain(EARLY);
  });

  it("con datos larguísimos o sin empresa también sale", async () => {
    const long: TraderDetails = { name: "N".repeat(200), address: "Calle ".repeat(50), phone: "6".repeat(60), email: `${"a".repeat(190)}@b.es` };
    expect(await pagesOf(await pdfOf(budget({ withdrawalDays: 30, reference: "R".repeat(80), site: "Avenida ".repeat(35) }), long))).toBeGreaterThan(1);
    expect(pdfDrawing(await pdfOf(budget({ withdrawalDays: 14 })))).toContain(SHEET);
  });
});
