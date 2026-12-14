import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, type ExampleName } from "@/lib/documentos/expediente";
import { renderPdf, type TemplateLoader } from "@/lib/documentos/pdf";

// El PDF se genera de verdad, con el impreso oficial de fondo. Para verlo a ojo:
//   DOCUMENTOS_SALIDA=/tmp/salida npx vitest run tests/documentos/pdf.test.ts
// deja un PDF por ejemplo en esa carpeta.

/** Lee el impreso de `public/`, como hace el navegador con `fetch`. */
const loadTemplate: TemplateLoader = async (url) => new Uint8Array(readFileSync(join(process.cwd(), "public", url)));

const FIXED_DATE = "2026-12-14";
const output = process.env.DOCUMENTOS_SALIDA;

async function examplePdf(name: ExampleName, region: "valencia" | "general" = "valencia"): Promise<{ bytes: Uint8Array; pages: number }> {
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

  it("genera el PDF del modelo general, sin impreso de fondo", async () => {
    const { bytes } = await examplePdf("dwelling", "general");
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeLessThan(100_000);
  });
});
