// Modelo andaluz de la memoria técnica de diseño (Resolución de 17-6-2015, BOJA n.º 121).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4 } from "@/lib/documentos/modelos/andalucia/casillas";
import { buildMtdAndalucia } from "@/lib/documentos/modelos/andalucia/mtd";
import { CERT_ANDALUCIA_FILES, MTD_ANDALUCIA_FILES, MTD_ANDALUCIA_SOURCE } from "@/lib/documentos/modelos/andalucia/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function andalucia(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "andalucia" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildMtdAndalucia(dossier, result, documentationFor(dossier, result.installedPowerW));
}

/** Textos dibujados dentro de una casilla. */
function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

/** Todas las casillas de texto de casillas.ts, para comprobar que caben en la hoja. */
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

describe("modelo de Andalucía", () => {
  it("el fondo tiene las 4 hojas del anexo y las casillas caben en ellas", async () => {
    const pdf = await PDFDocument.load(readFileSync(join(process.cwd(), "public", MTD_ANDALUCIA_FILES.pdf)));
    expect(pdf.getPageCount()).toBe(MTD_ANDALUCIA_SOURCE.pages);
    for (const page of pdf.getPages()) expect(page.getSize()).toEqual({ width: 595, height: 842 });
    for (let page = 1; page <= MTD_ANDALUCIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_ANDALUCIA_FILES.image(page))).length).toBeGreaterThan(20_000);
    }
    const fields = allFields();
    expect(fields.length).toBeGreaterThan(120);
    for (const field of fields) {
      expect(field.page >= 1 && field.page <= 4 && field.w > 0 && field.h > 0, JSON.stringify(field)).toBe(true);
      expect(field.x >= 60 && field.x + field.w <= 535 && field.y >= 100 && field.y + field.h <= 720, JSON.stringify(field)).toBe(true);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = andalucia(name);
    const built = build(dossier);
    expect(built.file.pages).toHaveLength(4);
    built.file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_ANDALUCIA_FILES.pdf, pageIndex: index, image: MTD_ANDALUCIA_FILES.image(index + 1) }));
    expect(built.overflow).toEqual([]);
    expect(built.receiversGrouped).toBe(0);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
  });

  it("vivienda: emplazamiento partido, receptores y derivación individual en G.1", () => {
    const dossier = andalucia("dwelling");
    const built = build(dossier);
    expect(inField(built.file, P1.siteAddress)).toEqual(["Calle de la Prueba"]);
    expect(inField(built.file, P1.siteNumber)).toEqual(["1"]);
    expect(inField(built.file, P1.siteDoor)).toEqual(["A"]);
    expect(inField(built.file, P3.receivers[0].code)).toEqual(["C1"]);
    expect(inField(built.file, P3.di[2])).toEqual(["Cu 2×16+T16"]);
    expect(inField(built.file, P1.month)).toEqual(["diciembre"]);
  });

  it("local: contadores en CPM marcados como individuales y G.2 con el peor alumbrado y las peores tomas", () => {
    const dossier = andalucia("premises");
    const result = calculateDossier(dossier);
    const built = buildMtdAndalucia(dossier, result, documentationFor(dossier, result.installedPowerW));
    const lighting = result.circuits.find((entry) => entry.circuit.id === result.worstLightingId);
    const power = result.circuits.find((entry) => entry.circuit.id === result.worstPowerId);
    expect(inField(built.file, P4.interior[0][0]).join(" ")).toContain(lighting?.circuit.code ?? "?");
    expect(inField(built.file, P4.interior[1][0]).join(" ")).toContain(power?.circuit.code ?? "?");
    expect(inField(built.file, P2.metersIndividual)).toEqual(["X"]);
  });

  it("más de 10 circuitos: la última fila de receptores es «Resto»", () => {
    const dossier = andalucia("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 12 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}` }));
    const built = build(dossier);
    expect(built.receiversGrouped).toBe(3);
    expect(inField(built.file, P3.receivers[9].code)).toEqual(["Resto"]);
  });

  it("se elige en el expediente y el certificado sale sobre el modelo andaluz", () => {
    const set = buildDocuments(andalucia("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("andalucia-blanks");
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(CERT_ANDALUCIA_FILES.pdf);
  });
});
