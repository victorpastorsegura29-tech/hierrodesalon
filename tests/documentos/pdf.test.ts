import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, type ExampleName } from "@/lib/documentos/expediente";
import { renderPdf, type TemplateLoader } from "@/lib/documentos/pdf";
import type { Dossier } from "@/lib/documentos/tipos";

// El PDF se genera de verdad, con el impreso oficial de fondo. Para verlo a ojo:
//   DOCUMENTOS_SALIDA=/tmp/salida npx vitest run tests/documentos/pdf.test.ts
// deja un PDF por ejemplo en esa carpeta.

/** Lee el impreso de `public/`, como hace el navegador con `fetch`. */
const loadTemplate: TemplateLoader = async (url) => new Uint8Array(readFileSync(join(process.cwd(), "public", url)));

const FIXED_DATE = "2026-12-14";
const output = process.env.DOCUMENTOS_SALIDA;

async function examplePdf(name: ExampleName, region: Dossier["region"] = "valencia"): Promise<{ bytes: Uint8Array; pages: number }> {
  const dossier = { ...exampleDossier(name, FIXED_DATE), region };
  const set = buildDocuments(dossier);
  const files = [set.mtd, set.unifilar, set.calculations, set.certificate];
  const bytes = await renderPdf(files, loadTemplate, { author: dossier.installer.company, date: new Date("2026-12-14T12:00:00Z") });
  if (output) {
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, `${name}-${region}.pdf`), bytes);
  }
  return { bytes, pages: files.reduce((sum, file) => sum + file.pages.length, 0) };
}

describe("PDF de los documentos", () => {
  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso valenciano", async (name) => {
    const { bytes, pages } = await examplePdf(name);
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(pages).toBeGreaterThanOrEqual(6 + 3);
    expect(bytes.length).toBeGreaterThan(120_000);
    // Una hoja del PDF por cada hoja de la vista previa, con su tamaño
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    const first = pdf.getPage(0).getSize();
    expect(first.width).toBeCloseTo(595.28, 1);
    expect(first.height).toBeCloseTo(841.89, 1);
    expect(pdf.getAuthor()).toBe("Instalaciones Eléctricas Ejemplo, S.L.");
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso de Madrid, con la página 4 apaisada", async (name) => {
    const { bytes, pages } = await examplePdf(name, "madrid");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595, height: 822 });
    expect(pdf.getPage(3).getSize()).toEqual({ width: 822, height: 595 });
    expect(pdf.getPage(3).getRotation().angle).toBe(0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso balear", async (name) => {
    const { bytes, pages } = await examplePdf(name, "baleares");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.28, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre los modelos catalanes ELEC-3 y ELEC-2", async (name) => {
    const { bytes, pages } = await examplePdf(name, "cataluna");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(841.89, 0);
    expect(pdf.getPage(1).getSize().height).toBeCloseTo(595.3, 0);
    expect(pdf.getPage(2).getSize()).toEqual({ width: 586, height: 836 });
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el modelo andaluz", async (name) => {
    const { bytes, pages } = await examplePdf(name, "andalucia");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el modelo aragonés C0001", async (name) => {
    const { bytes, pages } = await examplePdf(name, "aragon");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.3, 0);
    expect(pdf.getPage(1).getSize().height).toBeCloseTo(841.89, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso gallego", async (name) => {
    const { bytes, pages } = await examplePdf(name, "galicia");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(594.935, 1);
    expect(pdf.getPage(4).getSize().height).toBeCloseTo(841.969, 1);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso canario", async (name) => {
    const { bytes, pages } = await examplePdf(name, "canarias");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.32, 1);
    expect(pdf.getPage(10).getSize().height).toBeCloseTo(841.92, 1);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso vasco", async (name) => {
    const { bytes, pages } = await examplePdf(name, "euskadi");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(596, 0);
    expect(pdf.getPage(3).getSize().height).toBeCloseTo(842, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso de Castilla-La Mancha", async (name) => {
    const { bytes, pages } = await examplePdf(name, "castilla-la-mancha");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.3, 0);
    // La hoja 3 es apaisada
    expect(pdf.getPage(2).getSize().width).toBeCloseTo(841.89, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso asturiano", async (name) => {
    const { bytes, pages } = await examplePdf(name, "asturias");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.3, 0);
    // La hoja 5 (cálculo de líneas) es apaisada
    expect(pdf.getPage(4).getSize().width).toBeCloseTo(841.89, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso navarro", async (name) => {
    const { bytes, pages } = await examplePdf(name, "navarra");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.22, 0);
    expect(pdf.getPage(4).getSize().height).toBeCloseTo(842, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso cántabro", async (name) => {
    const { bytes, pages } = await examplePdf(name, "cantabria");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.3, 0);
    expect(pdf.getPage(2).getSize().height).toBeCloseTo(841.89, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso murciano", async (name) => {
    const { bytes, pages } = await examplePdf(name, "murcia");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.32, 0);
    // Sin alumbrado exterior no va la hoja 3: la de cálculos (8 del impreso) es la 7.ª y es apaisada
    expect(pdf.getPage(6).getSize().width).toBeCloseTo(842.04, 0);
  });

  it.each(["dwelling", "premises"] as const)("genera el PDF del ejemplo %s sobre el impreso riojano", async (name) => {
    const { bytes, pages } = await examplePdf(name, "la-rioja");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(pages);
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(595.3, 0);
    expect(pdf.getPage(3).getSize().height).toBeCloseTo(841.89, 0);
  });

  it("genera el PDF del modelo general, sin impreso de fondo", async () => {
    const { bytes } = await examplePdf("dwelling", "general");
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeLessThan(100_000);
  });
});

describe("marca de InstalaCalc en el PDF", () => {
  // pdf-lib escribe el texto en hexadecimal (WinAnsi): se busca así en el archivo
  const hex = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()).join("");
  const render = async (unbranded: boolean) => {
    const set = buildDocuments(exampleDossier("dwelling", FIXED_DATE));
    const bytes = await renderPdf([set.calculations], loadTemplate, { date: new Date("2026-12-14T12:00:00Z"), unbranded });
    // Las hojas van comprimidas: se descomprime cada «stream» para leer lo que se dibuja
    const raw = Buffer.from(bytes);
    const parts: string[] = [];
    let at = 0;
    for (;;) {
      const start = raw.indexOf("stream", at);
      if (start < 0) break;
      const dataStart = start + (raw[start + 6] === 0x0d ? 8 : 7);
      const end = raw.indexOf("endstream", dataStart);
      if (end < 0) break;
      try {
        parts.push(inflateSync(raw.subarray(dataStart, end)).toString("latin1"));
      } catch {
        // no es un stream comprimido
      }
      at = end + 9;
    }
    return parts.join("\n");
  };

  it("el plan gratis lleva «Hecho con InstalaCalc» al pie", async () => {
    expect(await render(false)).toContain(hex("Hecho con InstalaCalc"));
  });

  it("los de pago salen sin la marca, pero con la versión de los datos normativos", async () => {
    const text = await render(true);
    expect(text).not.toContain(hex("Hecho con InstalaCalc"));
    expect(text).toContain(hex("Datos normativos"));
  });
});
