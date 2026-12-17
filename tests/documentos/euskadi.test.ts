// Impreso vasco de la memoria técnica de diseño (modelo del Gobierno Vasco, mtd_c.pdf).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4 } from "@/lib/documentos/modelos/euskadi/casillas";
import { MTD_EUSKADI_FIELDS } from "@/lib/documentos/modelos/euskadi/mtd-campos";
import { buildMtdEuskadi, euskadiUseCode } from "@/lib/documentos/modelos/euskadi/mtd";
import { MTD_EUSKADI_FILES, MTD_EUSKADI_SOURCE } from "@/lib/documentos/modelos/euskadi/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function euskadi(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "euskadi" };
}

function build(dossier: Dossier) {
  return buildMtdEuskadi(dossier, calculateDossier(dossier));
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
  [P1, P2, P3, P4].forEach(walk);
  return out;
}

describe("impreso del País Vasco (memoria técnica de diseño)", () => {
  it("el fondo tiene las 4 hojas, sin formulario, y las casillas con nombre son del impreso y caben en él", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_EUSKADI_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_EUSKADI_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_EUSKADI_SOURCE.sha256);
    for (let page = 1; page <= MTD_EUSKADI_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_EUSKADI_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    expect(Object.keys(MTD_EUSKADI_FIELDS)).toHaveLength(410);
    const fields = allFields();
    const known = new Set(Object.values(MTD_EUSKADI_FIELDS));
    for (const field of fields) {
      expect(known.has(field as never), JSON.stringify(field)).toBe(true);
      expect(field.x >= 20 && field.x + field.w <= 580 && field.y >= 20 && field.y + field.h <= 825, JSON.stringify(field)).toBe(true);
    }
    // Ninguna casilla con nombre se repite
    expect(new Set(fields).size).toBe(fields.length);
    // Las filas del cuadro de cálculo van de arriba abajo y sus diez casillas, de izquierda a derecha
    const rows = [P3.service, P3.feeder, ...P3.services, ...P3.derivations, ...P3.dwellingCircuits, ...P3.common];
    for (let index = 1; index < rows.length; index++) expect(rows[index].powerW.y).toBeGreaterThan(rows[index - 1].powerW.y);
    for (const row of rows) {
      const cells = [row.powerW, row.voltageV, row.currentA, row.conductors, row.insulationV, row.installation, row.ampacityA, row.protectionA, row.lengthM, row.dropV];
      for (let index = 1; index < cells.length; index++) {
        expect(cells[index].x).toBeGreaterThan(cells[index - 1].x);
        expect(Math.abs(cells[index].y - cells[0].y)).toBeLessThan(3);
      }
      if ("name" in row) expect((row.name as FormField).x).toBeLessThan(row.powerW.x);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = euskadi(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(4);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_EUSKADI_FILES.pdf, pageIndex: index, image: MTD_EUSKADI_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(inField(built.file, P1.workCode)).toEqual([dossier.work === "new" ? "N" : "A"]);
    expect(inField(built.file, P1.useCode)).toEqual([name === "dwelling" ? "E2" : "E3"]);
    expect(inField(built.file, P2.installations)).toEqual(["1"]);
    expect(inField(built.file, P4.memory).join(" ").length).toBeGreaterThan(100);
    // Firma con lugar y fecha, año entero
    const sign = dossier.designer.signs ? { name: P1.techName, month: P1.techMonth, year: P1.techYear } : { name: P1.installerName, month: P1.installerMonth, year: P1.installerYear };
    expect(inField(built.file, sign.name)).toEqual([dossier.designer.signs ? dossier.designer.name : dossier.installer.installerName]);
    expect(inField(built.file, sign.month)).toEqual(["diciembre"]);
    expect(inField(built.file, sign.year)).toEqual(["2026"]);
  });

  it("vivienda: grado, una vivienda y circuitos en «Viviendas tipo»", () => {
    const dossier = euskadi("dwelling");
    const built = build(dossier);
    const row = P2.dwellings[0];
    expect(inField(built.file, row.grade)).toEqual([dossier.supply.grade === "basic" ? "B" : "E"]);
    expect(inField(built.file, row.count)).toEqual(["1"]);
    expect(inField(built.file, P1.voltage)).toEqual(["230"]);
    // Derivación individual en la fila de enlace
    expect(inField(built.file, P3.feeder.lengthM)).toEqual([String(dossier.link.di.lengthM).replace(".", ",")]);
    // Seis filas para siete circuitos: el que sobra va a la hoja de cálculos
    expect(built.annexCodes).toHaveLength(Math.max(0, dossier.circuits.length - 6));
    const first = P3.dwellingCircuits[0] as { name: FormField };
    expect(inField(built.file, first.name)[0]).toContain(dossier.circuits[0].code);
    // La tabla de receptores (de locales e industrias) se queda en blanco
    expect(inField(built.file, P2.lighting[0].name)).toEqual([]);
    expect(inField(built.file, P2.totalW)).toEqual([]);
  });

  it("local: receptores de alumbrado y fuerza en la hoja 2, 400 V y circuitos en «instalaciones de servicios»", () => {
    const dossier = euskadi("premises");
    const built = build(dossier);
    expect(inField(built.file, P2.lighting[0].name).length + inField(built.file, P2.power[0].name).length).toBeGreaterThan(0);
    expect(inField(built.file, P2.totalW)).toHaveLength(1);
    expect(inField(built.file, P2.dwellings[0].grade)).toEqual([]);
    expect(inField(built.file, P1.voltage)).toEqual(["400"]);
    expect(inField(built.file, (P3.services[2] as { name: FormField }).name).join(" ")).toContain(dossier.circuits[0].code);
    expect(crossed(built.file, dossier.designer.signs ? P2.byTechnician : P2.byInstaller)).toBe(true);
  });

  it("más receptores de los que caben: el último renglón los junta en «Resto»", () => {
    const dossier = euskadi("premises");
    const base = dossier.circuits.find((circuit) => circuit.use === "lighting") ?? dossier.circuits[0];
    dossier.circuits = Array.from({ length: 12 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}`, use: "lighting" as const }));
    const built = build(dossier);
    expect(built.loadsGrouped).toBe(4);
    expect(inField(built.file, P2.lighting[8].name).join(" ")).toContain("Resto: A9, A10, A11, A12");
    expect(built.annexCodes).toHaveLength(8);
  });

  it("código de uso de la tabla del Gobierno Vasco; en blanco si hay riesgo de incendio o explosión", () => {
    expect(euskadiUseCode(euskadi("dwelling"))).toBe("E2");
    expect(euskadiUseCode({ ...euskadi("premises"), fireRisk: true })).toBeNull();
  });

  it("se elige en el expediente y el certificado explica el trámite vasco", () => {
    const set = buildDocuments(euskadi("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("euskadi-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("Gobierno Vasco");
  });
});
