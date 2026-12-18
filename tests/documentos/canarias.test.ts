// Impreso canario de la memoria técnica de diseño (MTD BT del trámite 3158).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { CALC, CALC_ROWS, FOOTERS, P1, P11, P2, P3, P4, P5, P7, P8, P9 } from "@/lib/documentos/modelos/canarias/casillas";
import { MTD_CANARIAS_FIELDS } from "@/lib/documentos/modelos/canarias/mtd-campos";
import { breakersText, buildMtdCanarias } from "@/lib/documentos/modelos/canarias/mtd";
import { MTD_CANARIAS_FILES, MTD_CANARIAS_SOURCE } from "@/lib/documentos/modelos/canarias/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function canarias(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "canarias" };
}

function build(dossier: Dossier) {
  return buildMtdCanarias(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

/** `true` si la casilla lleva la cruz. */
function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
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
  [FOOTERS, P1, P2, P3, P4, P5, P7, P8, P9, P11, CALC_ROWS].forEach(walk);
  return out;
}

describe("impreso de Canarias (MTD BT)", () => {
  it("el fondo tiene las 11 hojas, sin formulario, y las casillas con nombre son del impreso y caben en él", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_CANARIAS_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_CANARIAS_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_CANARIAS_SOURCE.sha256);
    for (let page = 1; page <= MTD_CANARIAS_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_CANARIAS_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    expect(Object.keys(MTD_CANARIAS_FIELDS)).toHaveLength(787);
    const fields = allFields();
    const known = new Set(Object.values(MTD_CANARIAS_FIELDS));
    for (const field of fields) {
      expect(known.has(field as never), JSON.stringify(field)).toBe(true);
      expect(field.x >= 55 && field.x + field.w <= 560 && field.y >= 100 && field.y + field.h <= 800, JSON.stringify(field)).toBe(true);
    }
    // Ninguna casilla con nombre se repite
    expect(new Set(fields).size).toBe(fields.length);
    // El cuadro de cálculo: 27 filas de 14 columnas, de arriba abajo
    expect(CALC_ROWS).toHaveLength(27);
    for (let index = 1; index < CALC_ROWS.length; index++) expect(CALC_ROWS[index].powerW.y).toBeGreaterThan(CALC_ROWS[index - 1].powerW.y);
  }, 120_000);

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = canarias(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(11);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_CANARIAS_FILES.pdf, pageIndex: index, image: MTD_CANARIAS_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(built.blockDiagram).toBe(false);
    // La vivienda de ejemplo tiene 7 circuitos y el cuadro, 5 filas de «circuitos más importantes»
    expect(built.annexCodes).toHaveLength(name === "dwelling" ? 2 : 0);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    // El pie de las hojas 1 a 10 lleva a quien firma
    for (const footer of FOOTERS) expect(inField(built.file, footer.name)).toEqual([dossier.installer.installerName]);
    expect(inField(built.file, FOOTERS[0].date)).toEqual(["14/12/2026"]);
    expect(inField(built.file, P5.memory).join(" ")).toContain("hojas adjuntas.");
    expect(inField(built.file, P11.month)).toEqual(["diciembre"]);
    expect(inField(built.file, P11.year)).toEqual(["26"]);
  });

  it("vivienda: grado, una vivienda, coeficiente 1 y circuitos en «circuitos más importantes»", () => {
    const dossier = canarias("dwelling");
    const result = calculateDossier(dossier);
    const built = buildMtdCanarias(dossier, result);
    const row = P2.dwellings[dossier.supply.grade === "basic" ? 0 : 1];
    expect(inField(built.file, row.mark)).toEqual(["X"]);
    expect(inField(built.file, row.count)).toEqual(["1"]);
    expect(inField(built.file, P2.simultaneity)).toEqual(["1"]);
    expect(crossed(built.file, P1.v230)).toBe(true);
    expect(crossed(built.file, P1.v400)).toBe(false);
    expect(crossed(built.file, P1.typeNormal)).toBe(true);
    // Derivación individual en su fila, con su caída
    const di = CALC_ROWS[CALC.di];
    expect(inField(built.file, di.lengthM)).toEqual([String(dossier.link.di.lengthM)]);
    expect(inField(built.file, di.fuseA)).toEqual(dossier.link.di.protectionA !== null ? [String(dossier.link.di.protectionA)] : []);
    // Los primeros circuitos en las cinco filas de la vivienda
    const first = CALC_ROWS[CALC.dwellingCircuits[0]];
    expect("name" in first && inField(built.file, first.name)[0]).toContain(dossier.circuits[0].code);
    expect(inField(built.file, first.breakerA)).toEqual([String(dossier.circuits[0].protectionA)]);
    // Nada en la hoja 3 (locales)
    expect(built.file.pages[2].items.filter((item) => item.kind === "text").map((item) => (item.kind === "text" ? item.text : ""))).toEqual(
      FOOTERS[2] ? inField(built.file, FOOTERS[2].name).concat(inField(built.file, FOOTERS[2].id), inField(built.file, FOOTERS[2].date), inField(built.file, FOOTERS[2].company), inField(built.file, FOOTERS[2].college)) : [],
    );
  });

  it("local: receptores de alumbrado y fuerza en la hoja 3 y tensión de 400 V", () => {
    const dossier = canarias("premises");
    const built = build(dossier);
    expect(inField(built.file, P3.premisesCount)).toEqual(["1"]);
    expect(inField(built.file, P3.lighting[0].name).length + inField(built.file, P3.power[0].name).length).toBeGreaterThan(0);
    expect(crossed(built.file, P1.v400)).toBe(true);
    expect(crossed(built.file, P11.byInstaller)).toBe(true);
  });

  it("más circuitos de los que caben: los que sobran van a la hoja de cálculos y se marca la casilla", () => {
    const dossier = canarias("dwelling");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 8 }, (_, index) => ({ ...base, id: `x${index}`, code: `C${index + 1}` }));
    const built = build(dossier);
    expect(built.annexCodes).toHaveLength(3);
    expect(crossed(built.file, CALC.moreSheets)).toBe(true);
  });

  it("magnetotérmicos como pide la hoja de instrucciones: calibres y cuántos de cada", () => {
    expect(breakersText([{ protectionA: 10 }, { protectionA: 16 }, { protectionA: 25 }, { protectionA: 16 }, { protectionA: 16 }, { protectionA: 10 }])).toBe("25-16-10 / 1-3-2");
    expect(breakersText([])).toBe("");
  });

  it("se elige en el expediente y el certificado explica el modelo canario", () => {
    const set = buildDocuments(canarias("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("canarias-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("CI BT");
  });
});
