import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFCheckBox, PDFDocument, PDFTextField } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { renderPdf, type TemplateLoader } from "@/lib/documentos/pdf";
import type { RegionCode } from "@/lib/documentos/tipos";

// Las casillas de los impresos oficiales salen como campos editables.
// Para comparar a ojo (o píxel a píxel) el PDF editable con el dibujado:
//   DOCUMENTOS_COMPARAR=/tmp/comparar npx vitest run tests/documentos/editable.test.ts

const loadTemplate: TemplateLoader = async (url) => new Uint8Array(readFileSync(join(process.cwd(), "public", url)));
const compare = process.env.DOCUMENTOS_COMPARAR;
const DATE = new Date("2026-12-17T12:00:00Z");

const REGIONS: ReadonlyArray<RegionCode> = ["valencia", "andalucia", "madrid", "cataluna", "baleares", "aragon", "asturias", "galicia", "canarias", "castilla-la-mancha", "euskadi", "navarra", "cantabria", "murcia", "la-rioja", "extremadura", "melilla"];

describe("casillas editables en el PDF", () => {
  it.each(REGIONS)("el impreso de %s sale con campos de texto y casillas marcadas", async (region) => {
    const dossier = { ...exampleDossier("dwelling", "2026-12-17"), region };
    const set = buildDocuments(dossier);
    const files = [set.mtd, set.unifilar, set.calculations, set.certificate];
    const bytes = await renderPdf(files, loadTemplate, { date: DATE });
    if (compare) {
      mkdirSync(compare, { recursive: true });
      writeFileSync(join(compare, `${region}-editable.pdf`), bytes);
      writeFileSync(join(compare, `${region}-plano.pdf`), await renderPdf(files, loadTemplate, { date: DATE, editable: false }));
    }
    const pdf = await PDFDocument.load(bytes);
    const fields = pdf.getForm().getFields();
    const texts = fields.filter((field): field is PDFTextField => field instanceof PDFTextField);
    const checks = fields.filter((field): field is PDFCheckBox => field instanceof PDFCheckBox);
    const items = files.flatMap((file) => file.pages.flatMap((page) => page.items));
    const boxed = items.filter((item) => item.kind === "text" && item.box);
    const crosses = items.filter((item) => item.kind === "line" && item.check);
    expect(texts.length).toBeGreaterThan(20);
    // Casi todos los renglones de las casillas son campos (los que llevan Ω, ≥… se dibujan)
    expect(texts.length).toBeGreaterThan(boxed.length * 0.9);
    expect(texts.length).toBeLessThanOrEqual(boxed.length);
    // Cada cruz es una casilla marcada
    expect(checks).toHaveLength(crosses.length);
    expect(checks.every((checkBox) => checkBox.isChecked())).toBe(true);
    // Cada campo lleva el mismo texto que se dibujaría
    const drawn = new Set(boxed.map((item) => (item.kind === "text" ? item.text : "")));
    expect(texts.every((field) => drawn.has(field.getText() ?? ""))).toBe(true);
    // Nombres únicos
    expect(new Set(fields.map((field) => field.getName())).size).toBe(fields.length);
  });

  it("con editable: false sale sin campos", async () => {
    const set = buildDocuments({ ...exampleDossier("dwelling", "2026-12-17"), region: "murcia" });
    const bytes = await renderPdf([set.mtd], loadTemplate, { date: DATE, editable: false });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getForm().getFields()).toHaveLength(0);
  });
});
