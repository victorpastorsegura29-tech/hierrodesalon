// Impreso gallego de la memoria técnica de diseño (anexo del procedimiento IN614C).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4, P5 } from "@/lib/documentos/modelos/galicia/casillas";
import { buildMtdGalicia } from "@/lib/documentos/modelos/galicia/mtd";
import { MTD_GALICIA_FILES, MTD_GALICIA_SOURCE } from "@/lib/documentos/modelos/galicia/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function galicia(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "galicia" };
}

function build(dossier: Dossier) {
  return buildMtdGalicia(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function allFields(): FormField[] {
  const out: FormField[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      if ("page" in value && "x" in value) out.push(value as FormField);
      else Object.values(value).forEach(walk);
    }
  };
  [P1, P2, P3, P4, P5].forEach(walk);
  return out;
}

describe("impreso de Galicia (IN614C)", () => {
  it("el fondo tiene las 5 hojas, sin formulario, y las casillas caben en ellas", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_GALICIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_GALICIA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_GALICIA_SOURCE.sha256);
    for (let page = 1; page <= MTD_GALICIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_GALICIA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    const fields = allFields();
    expect(fields.length).toBe(9 + 20 + 70 + 4 + 49 + 1 + 1 + 2 + 2);
    for (const field of fields) {
      expect(field.x >= 35 && field.x + field.w <= 560 && field.y >= 60 && field.y + field.h <= 832, JSON.stringify(field)).toBe(true);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = galicia(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(5);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_GALICIA_FILES.pdf, pageIndex: index, image: MTD_GALICIA_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(built.blockDiagram).toBe(false);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(inField(built.file, P1.company)).toEqual([dossier.installer.company]);
    expect(inField(built.file, P1.circuits[0].number)).toEqual([dossier.circuits[0].code]);
    // La memoria entera en la hoja 3
    expect(inField(built.file, P3.memory).join(" ")).toContain("hojas adjuntas.");
  });

  it("vivienda: fila de viviendas, derivación individual y peores circuitos en el resumen", () => {
    const dossier = galicia("dwelling");
    const result = calculateDossier(dossier);
    const built = buildMtdGalicia(dossier, result);
    expect(inField(built.file, P1.buildings[0].count)).toEqual(["1"]);
    expect(inField(built.file, P1.buildings[1].count)).toEqual([]);
    expect(inField(built.file, P2.summary[2].section)).toEqual(["16"]);
    expect(inField(built.file, P2.summary[2].mounting)).toEqual(["Tubo empotrado"]);
    expect(inField(built.file, P2.summary[0].lengthM)).toEqual([]);
    const worst = result.circuits.find((entry) => entry.circuit.id === result.worstLightingId);
    expect(inField(built.file, P2.summary[4].lengthM)).toEqual([String(worst?.circuit.lengthM)]);
    expect(inField(built.file, P1.month)).toEqual(["diciembre"]);
  });

  it("local: fila de locales comerciales y circuito trifásico a 400 V", () => {
    const built = build(galicia("premises"));
    expect(inField(built.file, P1.buildings[1].count)).toEqual(["1"]);
    expect(built.file.pages[0].items.some((item) => item.kind === "text" && item.text === "400")).toBe(true);
  });

  it("más de 10 circuitos: los que no caben van a la hoja de cálculos", () => {
    const dossier = galicia("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 13 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}` }));
    const built = build(dossier);
    expect(built.annexCodes).toEqual(["A11", "A12", "A13"]);
  });

  it("se elige en el expediente y el certificado explica el modelo gallego", () => {
    const set = buildDocuments(galicia("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("galicia-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("IN614C");
  });
});
