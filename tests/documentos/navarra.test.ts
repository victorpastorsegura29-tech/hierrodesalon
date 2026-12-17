// Impreso navarro de la memoria técnica de diseño (Fc7.09.008.BT rev. 7).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4, P5 } from "@/lib/documentos/modelos/navarra/casillas";
import { MTD_NAVARRA_FIELDS } from "@/lib/documentos/modelos/navarra/mtd-campos";
import { buildMtdNavarra, splitPersonName } from "@/lib/documentos/modelos/navarra/mtd";
import { MTD_NAVARRA_FILES, MTD_NAVARRA_SOURCE } from "@/lib/documentos/modelos/navarra/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function navarra(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "navarra" };
}

function build(dossier: Dossier) {
  return buildMtdNavarra(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso de Navarra (memoria técnica de diseño)", () => {
  it("el fondo tiene las 5 hojas, sin formulario, y las casillas caben en la hoja", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_NAVARRA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_NAVARRA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_NAVARRA_SOURCE.sha256);
    for (let page = 1; page <= MTD_NAVARRA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_NAVARRA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    expect(Object.keys(MTD_NAVARRA_FIELDS)).toHaveLength(562);
    const fields: FormField[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        if ("page" in value && "x" in value) fields.push(value as FormField);
        else Object.values(value).forEach(walk);
      }
    };
    [P1, P2, P3, P4, P5].forEach(walk);
    for (const field of fields) expect(field.x >= 20 && field.x + field.w <= 580 && field.y >= 20 && field.y + field.h <= 825, JSON.stringify(field)).toBe(true);
    // Las dos tablas de cálculo: 18 filas de diez columnas, sobre las rayas del impreso
    for (const table of [P3.table, P4.table]) {
      expect(table).toHaveLength(18);
      for (let index = 1; index < table.length; index++) expect(table[index].powerW.y - table[index - 1].powerW.y).toBeCloseTo(12.5, 5);
      for (const row of table) {
        const cells = [row.name, row.powerW, row.voltageV, row.lengthM, row.conductors, row.currentA, row.ampacityA, row.dropPercent, row.totalDropPercent, row.protectionA];
        for (let index = 1; index < cells.length; index++) expect(cells[index].x).toBeGreaterThan(cells[index - 1].x);
      }
    }
    expect(P4.receivers.every((row) => row.number && row.name && row.voltageV && row.powerKw)).toBe(true);
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = navarra(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(5);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_NAVARRA_FILES.pdf, pageIndex: index, image: MTD_NAVARRA_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(built.descriptionSheet).toBe(false);
    expect(inField(built.file, P1.address)).toEqual([dossier.site.address]);
    expect(inField(built.file, P1.work)).toEqual(["Nueva"]);
    expect(inField(built.file, P1.earthingSystem)).toEqual(["TT"]);
    expect(inField(built.file, P1.company)).toEqual([dossier.installer.company]);
    expect(inField(built.file, P2.memory).join(" ").length).toBeGreaterThan(100);
    // Fecha en la hoja 1 y en la 5: «de 20» ya está impreso
    for (const cells of [P1, P5]) {
      expect(inField(built.file, cells.month)).toEqual(["diciembre"]);
      expect(inField(built.file, cells.year)).toEqual(["26"]);
    }
  });

  it("vivienda: hoja 3 con el grado, las casillas de los circuitos y la tabla de cálculo", () => {
    const dossier = navarra("dwelling");
    const built = build(dossier);
    expect(inField(built.file, P1.voltage)).toEqual(["230"]);
    expect(inField(built.file, P3.grade)).toEqual([dossier.supply.grade === "basic" ? "Básica" : "Elevada"]);
    expect(crossed(built.file, P3.circuits[0])).toBe(true);
    expect(inField(built.file, P3.table[0].name)).toEqual(["Derivación individual"]);
    expect(inField(built.file, P3.table[1].name).join(" ")).toContain(dossier.circuits[0].code);
    // La hoja 4 (industrias y servicios) se queda en blanco
    expect(built.file.pages[3].items).toEqual([]);
  });

  it("local: receptores en la hoja 4 y la tabla de cálculo allí; la hoja 3 en blanco", () => {
    const dossier = navarra("premises");
    const built = build(dossier);
    expect(inField(built.file, P1.voltage)).toEqual(["230/400"]);
    expect(inField(built.file, P4.receivers[0].number)).toEqual([dossier.circuits[0].code]);
    expect(inField(built.file, P4.plannedKw)).toHaveLength(1);
    expect(inField(built.file, P4.table[0].name)).toEqual(["Derivación individual"]);
    expect(built.file.pages[2].items).toEqual([]);
  });

  it("más circuitos de los que caben: «Resto» en los receptores y aviso en «Otros cálculos»", () => {
    const dossier = navarra("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 20 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}` }));
    const built = build(dossier);
    expect(built.loadsGrouped).toBe(7);
    expect(inField(built.file, P4.receivers[13].name).join(" ")).toContain("Resto: A14");
    expect(built.annexCodes).toHaveLength(3);
    expect(inField(built.file, P4.otherCalculations).join(" ")).toContain("hoja de cálculos adjunta");
  });

  it("parte el nombre del instalador en nombre y dos apellidos", () => {
    expect(splitPersonName("Pedro Ejemplo Martí")).toEqual({ firstName: "Pedro", surnames: "Ejemplo Martí" });
    expect(splitPersonName("José Luis García Pérez")).toEqual({ firstName: "José Luis", surnames: "García Pérez" });
    expect(splitPersonName("María de la Fuente López")).toEqual({ firstName: "María", surnames: "de la Fuente López" });
    expect(splitPersonName("Ana")).toEqual({ firstName: "Ana", surnames: "" });
  });

  it("se elige en el expediente y el certificado explica el trámite navarro", () => {
    const set = buildDocuments(navarra("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("navarra-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("Fc7.09.009.BT");
  });
});
