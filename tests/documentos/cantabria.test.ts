// Impreso cántabro de la memoria técnica de diseño (Mod. MTD-BT, anexo II).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3 } from "@/lib/documentos/modelos/cantabria/casillas";
import { buildMtdCantabria, cantabriaAddress } from "@/lib/documentos/modelos/cantabria/mtd";
import { MTD_CANTABRIA_FILES, MTD_CANTABRIA_SOURCE } from "@/lib/documentos/modelos/cantabria/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function cantabria(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "cantabria" };
}

function build(dossier: Dossier) {
  return buildMtdCantabria(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso de Cantabria (memoria técnica de diseño)", () => {
  it("el fondo tiene las 3 hojas y las casillas caben en la hoja, sin pisarse", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_CANTABRIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_CANTABRIA_SOURCE.pages);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_CANTABRIA_SOURCE.sha256);
    for (let page = 1; page <= MTD_CANTABRIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_CANTABRIA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    const fields: FormField[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        if ("page" in value && "x" in value) fields.push(value as FormField);
        else Object.values(value).forEach(walk);
      }
    };
    [P1, P2, P3].forEach(walk);
    for (const field of fields) {
      expect(field.w > 5 && field.h > 5, JSON.stringify(field)).toBe(true);
      expect(field.x >= 40 && field.x + field.w <= 555 && field.y >= 40 && field.y + field.h <= 800, JSON.stringify(field)).toBe(true);
    }
    // Dentro de una misma hoja, dos casillas no se solapan
    for (const a of fields) {
      for (const b of fields) {
        if (a === b || a.page !== b.page) continue;
        const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
        expect(overlap, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(false);
      }
    }
    expect(P2.table).toHaveLength(7);
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = cantabria(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(3);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_CANTABRIA_FILES.pdf, pageIndex: index, image: MTD_CANTABRIA_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(inField(built.file, P1.holderId)).toEqual([dossier.holder.idNumber]);
    expect(crossed(built.file, P1.byInstaller)).toBe(!dossier.designer.signs);
    expect(inField(built.file, P2.table[0].receivers)).toEqual(["Derivación individual"]);
    expect(inField(built.file, P2.table[1].code)).toEqual([dossier.circuits[0].code]);
    expect(crossed(built.file, P3.unifilarAnnex)).toBe(true);
    expect(inField(built.file, P3.month)).toEqual(["diciembre"]);
    expect(inField(built.file, P3.year)).toEqual(["2026"]);
  });

  it("vivienda: grado marcado, una vivienda y la carga prevista; local: superficie y carga de locales", () => {
    const dwelling = build(cantabria("dwelling"));
    const dossier = cantabria("dwelling");
    expect(crossed(dwelling.file, dossier.supply.grade === "basic" ? P2.basic : P2.elevated)).toBe(true);
    expect(inField(dwelling.file, P2.dwellings)).toEqual(["1"]);
    expect(inField(dwelling.file, P1.voltage)).toEqual(["230"]);
    // Siete circuitos y la derivación: el que sobra se dice en observaciones
    expect(dwelling.annexCodes).toHaveLength(Math.max(0, dossier.circuits.length - 6));
    if (dwelling.annexCodes.length > 0) expect(inField(dwelling.file, P2.remarks).join(" ")).toContain("hoja de cálculos adjunta");
    const premises = build(cantabria("premises"));
    expect(inField(premises.file, P2.premisesW)).toHaveLength(1);
    expect(inField(premises.file, P2.dwellingsW)).toEqual([]);
    expect(inField(premises.file, P1.voltage)).toEqual(["400"]);
  });

  it("separa el tipo de vía del nombre de la calle", () => {
    expect(cantabriaAddress("Calle de la Prueba, 1, 2.º A")).toEqual({ streetType: "Calle", street: "de la Prueba", number: "1", floor: "2.º", door: "A" });
    expect(cantabriaAddress("Camino Real s/n").streetType).toBe("Camino");
    expect(cantabriaAddress("Mayor, 3").streetType).toBe("");
  });

  it("se elige en el expediente y el certificado explica el trámite cántabro", () => {
    const set = buildDocuments(cantabria("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("cantabria-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("CI-BT");
  });
});
