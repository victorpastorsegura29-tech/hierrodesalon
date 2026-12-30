import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { emptyReport } from "@/lib/acta/acta";
import { testReportPdf } from "@/lib/acta/pdf";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import type { DocFile, ImageItem, TextItem } from "@/lib/documentos/pagina";
import { renderPdf } from "@/lib/documentos/pdf";
import { textWidth } from "@/lib/documentos/texto";
import { emptyBrand, type Brand } from "@/lib/marca/marca";
import { hasLetterhead, type PdfBranding } from "@/lib/marca/membrete";
import { FREE_MARK } from "@/lib/marca/pdf";
import { emptyWorkOrder } from "@/lib/partes/partes";
import { workOrderPdf } from "@/lib/partes/pdf";
import { budgetPdf } from "@/lib/presupuesto/pdf";
import { buildBudget, parseBudgetSettings } from "@/lib/presupuesto/presupuesto";
import { TEST_LOGO } from "./imagenes";
import { hex, pdfDrawing, pdfImageCount, pdfStrings } from "./leer-pdf";

const DATE = "2026-12-17";
const NOW = new Date("2026-12-17T10:00:00Z");
const noTemplate = async () => {
  throw new Error("Estas hojas no llevan impreso de fondo");
};

const BRAND: Brand = {
  ...emptyBrand(),
  logo: { ...TEST_LOGO },
  company: "Instalaciones Ejemplo, S.L.",
  companyId: "B00000000",
  registration: "46/12345",
  address: "C/ Mayor, 1",
  town: "Valencia",
  phone: "600 000 000",
  email: "ana@ejemplo.es",
  updatedAt: "2026-12-17T08:00:00.000Z",
};

const images = (file: DocFile) => file.pages.flatMap((page) => page.items.filter((item): item is ImageItem => item.kind === "image"));
const texts = (file: DocFile) => file.pages.flatMap((page) => page.items.filter((item): item is TextItem => item.kind === "text"));

describe("textos largos en el parte, el acta y el presupuesto", () => {
  // Entre los márgenes de 48 puntos
  const SHEET = 595.28 - 48 * 2;
  const LONG = "Comunidad de propietarios del edificio de la avenida de la Constitución número ciento veintisiete, escalera derecha";
  const fits = (bytes: Uint8Array) => {
    const drawn = pdfStrings(bytes);
    for (const { text, x, size } of drawn) {
      expect(x, text).toBeGreaterThanOrEqual(47.5);
      expect(x + textWidth(text, size), text).toBeLessThanOrEqual(48 + SHEET + 0.5);
    }
    return drawn;
  };

  it("un nombre o una dirección largos siguen en la línea de abajo", async () => {
    const order = { ...emptyWorkOrder([], DATE), client: LONG, address: LONG, work: "Revisión", budgetReference: "R".repeat(80) };
    fits(await workOrderPdf(order, LONG));
    const report = emptyReport(DATE);
    fits(await testReportPdf({ ...report, title: LONG, address: LONG, tester: LONG }, LONG));
  });

  it("en el presupuesto, la referencia larga no se mete en el margen y el precio lleva sus decimales", async () => {
    const settings = parseBudgetSettings(JSON.stringify({ reference: "OBRA ".repeat(15).trim(), extras: [{ id: "x", description: "Cable", unit: "m", quantity: 80, price: 0.345 }] }));
    const drawn = fits(await budgetPdf({ budget: buildBudget(null, settings), settings, extract: null, date: NOW }));
    const values = drawn.map((item) => item.text.replace(/\xa0/g, " "));
    expect(values).toContain("27,60 \x80");
    expect(values).toContain("0,345 \x80");
  });

  it("el nombre largo de un circuito o de un diferencial no se monta en la medida", async () => {
    const report = emptyReport(DATE);
    report.circuits = [{ ...report.circuits[0], name: LONG, insulationMohm: 200 }];
    report.rcds = [{ ...report.rcds[0], name: LONG }];
    const [circuit, rcd] = fits(await testReportPdf(report)).filter((item) => item.size === 9 && item.x === 48 && item.text.startsWith("Comunidad"));
    // La medida del aislamiento acaba en x = 380 y la sensibilidad, en 290
    expect(circuit.x + textWidth(circuit.text, 9)).toBeLessThan(305);
    expect(rcd.x + textWidth(rcd.text, 9)).toBeLessThan(240);
  });
});

describe("logo en la memoria y sus anexos", () => {
  const dossier = exampleDossier("dwelling", DATE);

  it("sin logo no hay ninguna imagen (plan gratuito)", () => {
    const set = buildDocuments(dossier);
    for (const file of [set.unifilar, set.calculations, set.certificate]) expect(images(file)).toHaveLength(0);
  });

  it("con logo, cada hoja propia lo lleva en la cabecera; el impreso oficial, nunca", () => {
    const set = buildDocuments(dossier, { logo: TEST_LOGO });
    expect(set.officialForm).toBe(true);
    expect(images(set.mtd)).toHaveLength(0);
    for (const file of [set.unifilar, set.calculations, set.certificate]) {
      expect(file.pages.length).toBeGreaterThan(0);
      for (const page of file.pages) {
        const logos = page.items.filter((item): item is ImageItem => item.kind === "image");
        expect(logos).toHaveLength(1);
        // Dentro de la hoja y con la proporción del logo (3 a 1)
        expect(logos[0].x).toBeGreaterThanOrEqual(28);
        expect(logos[0].x + logos[0].w).toBeLessThanOrEqual(page.width - 28);
        expect(logos[0].y).toBeGreaterThanOrEqual(28);
        expect(logos[0].y + logos[0].h).toBeLessThanOrEqual(page.height - 28);
        expect(logos[0].w / logos[0].h).toBeCloseTo(3, 5);
        expect(logos[0].src).toBe(TEST_LOGO.src);
      }
    }
  });

  it("el modelo general de memoria también lo lleva", () => {
    const set = buildDocuments({ ...dossier, region: "general" }, { logo: TEST_LOGO });
    expect(set.officialForm).toBe(false);
    expect(images(set.mtd).length).toBe(set.mtd.pages.length);
  });

  it("el título se aparta para dejar sitio al logo y no pisa al titular", () => {
    const long = structuredClone(dossier);
    long.holder.name = "Comunidad de propietarios del edificio de la calle Mayor número ciento veintitrés";
    for (const logo of [null, TEST_LOGO]) {
      const set = buildDocuments(long, { logo });
      for (const file of [set.calculations, set.certificate]) {
        const page = file.pages[0];
        const title = page.items.find((item): item is TextItem => item.kind === "text" && item.size === 13);
        const holder = page.items.find((item): item is TextItem => item.kind === "text" && item.align === "right" && item.size === 8.5);
        const image = page.items.find((item): item is ImageItem => item.kind === "image");
        expect(title && holder).toBeTruthy();
        if (!title || !holder) continue;
        const titleEnd = title.x + textWidth(title.text, 13, "bold");
        const holderStart = holder.x - textWidth(holder.text, 8.5);
        expect(holderStart).toBeGreaterThan(titleEnd + 8);
        if (image) expect(title.x).toBeGreaterThanOrEqual(image.x + image.w + 8);
        else expect(title.x).toBe(36);
      }
    }
  });

  it("el cajetín del unifilar deja de decir «hecho con InstalaCalc» en los planes de pago", () => {
    const set = buildDocuments(dossier, { logo: TEST_LOGO });
    const mark = texts(set.unifilar).filter((item) => /InstalaCalc/i.test(item.text));
    expect(mark.length).toBe(set.unifilar.pages.length);
    for (const item of mark) expect(item.unbranded).toBe("Anexo a la memoria técnica de diseño");
  });

  it("el PDF incrusta el logo una sola vez aunque salga en todas las hojas", async () => {
    const set = buildDocuments(dossier, { logo: TEST_LOGO });
    const plain = buildDocuments(dossier);
    const one = await renderPdf([set.calculations], noTemplate, { date: NOW, unbranded: true });
    const all = await renderPdf([set.unifilar, set.calculations, set.certificate], noTemplate, { date: NOW, unbranded: true });
    const none = await renderPdf([plain.unifilar, plain.calculations, plain.certificate], noTemplate, { date: NOW });
    expect(await pdfImageCount(none)).toBe(0);
    expect(await pdfImageCount(one)).toBeGreaterThan(0);
    expect(await pdfImageCount(all)).toBe(await pdfImageCount(one));
    // Con marca propia no queda ni rastro de la marca de InstalaCalc en las hojas
    expect(pdfDrawing(all)).not.toContain(hex("InstalaCalc"));
    expect(pdfDrawing(none)).toContain(hex("Hecho con InstalaCalc"));
    expect((await PDFDocument.load(all)).getCreator() ?? "").not.toContain("InstalaCalc");
  });

  it("un logo estropeado no impide descargar: el PDF sale sin él", async () => {
    const broken = { src: "data:image/png;base64,AAAA", width: 10, height: 10 };
    const set = buildDocuments(dossier, { logo: broken });
    const bytes = await renderPdf([set.calculations], noTemplate, { date: NOW });
    expect(await pdfImageCount(bytes)).toBe(0);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(set.calculations.pages.length);
  });
});

describe("membrete y marca en presupuestos, actas y partes", () => {
  const own: PdfBranding = { brand: BRAND, own: true };
  const free: PdfBranding = { brand: BRAND, own: false };

  const makers: Array<[string, (branding?: PdfBranding, issuer?: string) => Promise<Uint8Array>]> = [
    ["acta de pruebas", (branding, issuer) => testReportPdf({ ...emptyReport(DATE), title: "Obra de prueba" }, issuer, branding)],
    ["parte de trabajo", (branding, issuer) => workOrderPdf({ ...emptyWorkOrder([], DATE), client: "Cliente de prueba", work: "Trabajo" }, issuer, branding)],
  ];

  it.each(makers)("%s con marca propia: logo, datos de la empresa y sin marca de InstalaCalc", async (_name, make) => {
    const bytes = await make(own);
    const drawing = pdfDrawing(bytes);
    expect(await pdfImageCount(bytes)).toBeGreaterThan(0);
    expect(drawing).toContain(hex("Instalaciones Ejemplo, S.L."));
    expect(drawing).toContain(hex("NIF B00000000"));
    expect(drawing).toContain(hex("Tel. 600 000 000"));
    expect(drawing).not.toContain(hex("InstalaCalc"));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getCreator() ?? "").not.toContain("InstalaCalc");
    expect(pdf.getAuthor()).toBe("Instalaciones Ejemplo, S.L.");
  });

  it.each(makers)("%s en el plan gratuito: datos de la empresa, sin logo y con la marca al pie", async (_name, make) => {
    const bytes = await make(free);
    const drawing = pdfDrawing(bytes);
    expect(await pdfImageCount(bytes)).toBe(0);
    expect(drawing).toContain(hex("Instalaciones Ejemplo, S.L."));
    expect(drawing).toContain(hex(FREE_MARK));
    expect((await PDFDocument.load(bytes)).getCreator()).toBe("InstalaCalc");
  });

  it.each(makers)("%s sin cuenta: como antes, con la empresa que se le pase y la marca al pie", async (_name, make) => {
    const bytes = await make(undefined, "Empresa a mano");
    const drawing = pdfDrawing(bytes);
    expect(drawing).toContain(hex("Empresa a mano"));
    expect(drawing).toContain(hex(FREE_MARK));
    expect(await pdfImageCount(bytes)).toBe(0);
  });

  it("con membrete no se repite la empresa en la fila «Empresa»", async () => {
    const drawing = pdfDrawing(await testReportPdf({ ...emptyReport(DATE), title: "Obra" }, "Empresa a mano", own));
    expect(drawing).not.toContain(hex("Empresa a mano"));
  });

  it("solo hay membrete si hay algo que poner", () => {
    expect(hasLetterhead(undefined)).toBe(false);
    expect(hasLetterhead({ brand: null, own: true })).toBe(false);
    expect(hasLetterhead({ brand: emptyBrand(), own: true })).toBe(false);
    // Solo logo: sale con marca propia; en el plan gratuito no hay nada que poner
    expect(hasLetterhead({ brand: { ...emptyBrand(), logo: { ...TEST_LOGO } }, own: true })).toBe(true);
    expect(hasLetterhead({ brand: { ...emptyBrand(), logo: { ...TEST_LOGO } }, own: false })).toBe(false);
    expect(hasLetterhead(free)).toBe(true);
  });

  it("presupuesto: con marca propia lleva el logo y no el símbolo ni la marca; gratis, la marca", async () => {
    const settings = { ...parseBudgetSettings(null), client: "Cliente de prueba", reference: "P-001" };
    const extract = (await import("../presupuesto/extracto-de-prueba")).TEST_EXTRACT;
    const budget = buildBudget(extract, settings);
    const paid = await budgetPdf({ budget, settings, extract, date: NOW, branding: own });
    const gratis = await budgetPdf({ budget, settings, extract, date: NOW, branding: free });
    expect(await pdfImageCount(paid)).toBeGreaterThan(0);
    expect(pdfDrawing(paid)).not.toContain(hex("InstalaCalc"));
    expect(pdfDrawing(paid)).toContain(hex("Instalaciones Ejemplo, S.L."));
    expect(await pdfImageCount(gratis)).toBe(0);
    expect(pdfDrawing(gratis)).toContain(hex(FREE_MARK));
    // El símbolo de InstalaCalc son trazos: el PDF gratuito dibuja más que el de pago
    expect((await PDFDocument.load(paid)).getPageCount()).toBe((await PDFDocument.load(gratis)).getPageCount());
  });
});
