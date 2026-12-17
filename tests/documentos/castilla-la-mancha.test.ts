// Modelo de Castilla-La Mancha de la memoria técnica de diseño (sede electrónica de la JCCM).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4, P5, P6 } from "@/lib/documentos/modelos/castilla-la-mancha/casillas";
import { buildMtdCastillaLaMancha } from "@/lib/documentos/modelos/castilla-la-mancha/mtd";
import { MTD_CLM_FILES, MTD_CLM_SOURCE } from "@/lib/documentos/modelos/castilla-la-mancha/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function clm(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "castilla-la-mancha" };
}

function build(dossier: Dossier) {
  return buildMtdCastillaLaMancha(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("modelo de Castilla-La Mancha (memoria técnica de diseño)", () => {
  it("el fondo tiene las 7 hojas (la 3 apaisada) y las casillas caben dentro de su hoja", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_CLM_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_CLM_SOURCE.pages);
    expect(pdf.getPage(2).getSize().width).toBeGreaterThan(pdf.getPage(2).getSize().height);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_CLM_SOURCE.sha256);
    for (let page = 1; page <= MTD_CLM_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_CLM_FILES.image(page))).length).toBeGreaterThan(5_000);
      const size = pdf.getPage(page - 1).getSize();
      const fields: FormField[] = [];
      const walk = (value: unknown) => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === "object") {
          if ("page" in value && "x" in value) fields.push(value as FormField);
          else Object.values(value).forEach(walk);
        }
      };
      [P1, P2, P3, P4, P5, P6].forEach(walk);
      for (const field of fields.filter((item) => item.page === page)) {
        expect(field.x >= 20 && field.x + field.w <= size.width - 20 && field.y >= 20 && field.y + field.h <= size.height - 20, JSON.stringify(field)).toBe(true);
      }
    }
    // Filas de las tablas: 14 columnas en la de enlace y 12 en la de circuitos, de arriba abajo
    const linkRows = [P3.service, ...P3.lga, ...P3.basic, ...P3.high, ...P3.services, ...P3.garage, ...P3.premises, ...P3.other];
    expect(linkRows).toHaveLength(31);
    linkRows.forEach((row, index) => {
      expect(row.cells).toHaveLength(14);
      if (index > 0) expect(row.cells[0].y).toBeGreaterThan(linkRows[index - 1].cells[0].y);
    });
    const circuitRows = [...P4.basic.flatMap((block) => block.rows), ...P4.high.flatMap((block) => block.rows), ...P4.services, ...P4.industrial];
    expect(circuitRows).toHaveLength(54);
    circuitRows.forEach((row, index) => {
      expect(row.cells).toHaveLength(12);
      if (index > 0) expect(row.cells[0].y).toBeGreaterThan(circuitRows[index - 1].cells[0].y);
    });
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = clm(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(5);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_CLM_FILES.pdf, pageIndex: index, image: MTD_CLM_FILES.image(index + 1) }));
    expect(built.file.pages[2].width).toBeGreaterThan(built.file.pages[2].height);
    expect(built.overflow).toEqual([]);
    expect(built.blockDiagram).toBe(false);
    expect(built.descriptionSheet).toBe(false);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(inField(built.file, P1.workCode)).toEqual(["N"]);
    expect(inField(built.file, P1.signDate).join(" ")).toContain("14 de diciembre de 2026");
    expect(crossed(built.file, dossier.designer.signs ? P1.byTechnician : P1.byInstaller)).toBe(true);
    expect(inField(built.file, P2.receivers).join(" ")).toContain(dossier.circuits[0].code);
    expect(inField(built.file, P2.description).join(" ").length).toBeGreaterThan(100);
    // El esquema unifilar se dibuja en la hoja 5
    expect(built.file.pages[4].items.length).toBeGreaterThan(20);
  });

  it("vivienda: derivación en su fila de grado y cada circuito en la fila de su número", () => {
    const dossier = clm("dwelling");
    const built = build(dossier);
    const derivation = (dossier.supply.grade === "basic" ? P3.basic : P3.high)[0];
    expect(inField(built.file, derivation.label!)).toEqual(["A"]);
    expect(inField(built.file, derivation.cells[7])).toEqual([String(dossier.link.di.lengthM)]);
    const block = (dossier.supply.grade === "basic" ? P4.basic : P4.high)[0];
    for (const circuit of dossier.circuits) {
      const n = Number(/^C(\d+)$/.exec(circuit.code)?.[1]);
      if (n >= 1 && n <= block.rows.length) expect(inField(built.file, block.rows[n - 1].cells[11])).toEqual([String(circuit.protectionA)]);
    }
    expect(built.annexCodes).toEqual([]);
  });

  it("local: derivación en «Locales» y los cinco circuitos más significativos en «Circuito 1...5»", () => {
    const dossier = clm("premises");
    const result = calculateDossier(dossier);
    const built = buildMtdCastillaLaMancha(dossier, result);
    expect(inField(built.file, P3.premises[0].label!)).toEqual(["A"]);
    expect(inField(built.file, P1.voltage)).toEqual(["400"]);
    expect(built.annexCodes).toHaveLength(Math.max(0, dossier.circuits.length - 5));
    for (const id of [result.worstLightingId, result.worstPowerId]) {
      const circuit = dossier.circuits.find((entry) => entry.id === id);
      if (circuit) expect(built.annexCodes).not.toContain(circuit.code);
    }
  });

  it("alumbrado exterior: añade las hojas 6 y 7 con las luminarias por circuito", () => {
    const dossier: Dossier = { ...clm("premises"), kind: "outdoorLighting" };
    const built = build(dossier);
    expect(built.outdoorPages).toBe(true);
    expect(built.file.pages).toHaveLength(7);
    expect(inField(built.file, P6.totalKw)).toHaveLength(1);
  });

  it("se elige en el expediente y el certificado explica el modelo de la Junta", () => {
    const set = buildDocuments(clm("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("clm-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("Castilla-La Mancha");
  });
});
