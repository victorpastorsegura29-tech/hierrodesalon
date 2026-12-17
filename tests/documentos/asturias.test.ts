// Modelo asturiano de la memoria técnica de diseño (BT-03A y BT-03BC).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P5, P6, P7 } from "@/lib/documentos/modelos/asturias/casillas";
import { buildMtdAsturias } from "@/lib/documentos/modelos/asturias/mtd";
import { MTD_ASTURIAS_FILES, MTD_ASTURIAS_SOURCE } from "@/lib/documentos/modelos/asturias/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function asturias(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "asturias" };
}

function build(dossier: Dossier) {
  return buildMtdAsturias(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("modelo de Asturias (memoria técnica de diseño BT-03A y BT-03BC)", () => {
  it("el fondo tiene las 7 hojas (la 5 apaisada) y las casillas caben dentro de su hoja", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_ASTURIAS_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_ASTURIAS_SOURCE.pages);
    expect(pdf.getPage(4).getSize().width).toBeGreaterThan(pdf.getPage(4).getSize().height);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_ASTURIAS_SOURCE.sha256.word);
    const fields: FormField[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        if ("page" in value && "x" in value) fields.push(value as FormField);
        else Object.values(value).forEach(walk);
      }
    };
    [P1, P2, P3, P5, P6, P7].forEach(walk);
    for (let page = 1; page <= MTD_ASTURIAS_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_ASTURIAS_FILES.image(page))).length).toBeGreaterThan(3_000);
      const size = pdf.getPage(page - 1).getSize();
      for (const field of fields.filter((item) => item.page === page)) {
        expect(field.x >= 20 && field.x + field.w <= size.width - 20 && field.y >= 20 && field.y + field.h <= size.height - 20, JSON.stringify(field)).toBe(true);
      }
    }
    expect(P3.rows).toHaveLength(37);
    expect(P5.rows).toHaveLength(33);
    P5.rows.forEach((row, index) => {
      expect(row).toHaveLength(14);
      if (index > 0) expect(row[0].y).toBeGreaterThan(P5.rows[index - 1][0].y);
    });
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = asturias(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(7);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_ASTURIAS_FILES.pdf, pageIndex: index, image: MTD_ASTURIAS_FILES.image(index + 1) }));
    expect(built.file.pages[4].width).toBeGreaterThan(built.file.pages[4].height);
    expect(built.overflow).toEqual([]);
    expect(built.annexCodes).toEqual([]);
    expect(built.blockDiagram).toBe(false);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(crossed(built.file, P1.workNew)).toBe(true);
    expect(inField(built.file, P1.signMonth)).toEqual(["diciembre"]);
    expect(inField(built.file, P1.signYear)).toEqual(["26"]);
    // Esquema TT, aislamiento y corte automático
    expect(crossed(built.file, P2.neutral.tt)).toBe(true);
    expect(crossed(built.file, P2.direct.insulation)).toBe(true);
    expect(crossed(built.file, P2.indirect.automaticDisconnection)).toBe(true);
    // La derivación individual es la primera línea del cálculo (el ejemplo no tiene LGA)
    expect(inField(built.file, P5.rows[0][0])).toEqual(["Derivación individual"]);
    expect(inField(built.file, P5.rows[0][5])).toEqual([String(dossier.link.di.lengthM)]);
    expect(inField(built.file, P5.rows[1][0]).join(" ")).toContain(dossier.circuits[0].code);
  });

  it("vivienda: «Viviendas» y su previsión por grado de electrificación", () => {
    const dossier = asturias("dwelling");
    const built = build(dossier);
    expect(crossed(built.file, P2.classification.dwellings)).toBe(true);
    expect(crossed(built.file, P2.classification.generic)).toBe(false);
    expect(inField(built.file, P3.rows[0].receiver).join(" ")).toContain("Vivienda, electrificación");
    expect(inField(built.file, P3.rows[1].receiver)).toEqual([]);
  });

  it("local: «Genérica», 400 V y un receptor por circuito con la potencia total", () => {
    const dossier = asturias("premises");
    const built = build(dossier);
    expect(crossed(built.file, P2.classification.generic)).toBe(true);
    expect(inField(built.file, P1.voltage)).toEqual(["400 V"]);
    expect(inField(built.file, P3.rows[0].receiver).join(" ")).toContain(dossier.circuits[0].code);
    const total = dossier.circuits.reduce((sum, circuit) => sum + (circuit.powerW ?? 0), 0);
    expect(inField(built.file, P3.totalW)).toEqual([new Intl.NumberFormat("es-ES", { useGrouping: true }).format(Math.round(total)).replace(/\s/g, ".")]);
  });

  it("se elige en el expediente y el certificado explica la Plataforma CIE", () => {
    const set = buildDocuments(asturias("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("asturias-blanks");
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("Plataforma CIE");
  });
});
