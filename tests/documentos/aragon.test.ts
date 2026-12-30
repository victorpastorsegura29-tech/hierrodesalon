// Modelo aragonés C0001 de la memoria técnica de diseño (versión 2).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2 } from "@/lib/documentos/modelos/aragon/casillas";
import { aragonUse, buildMtdAragon } from "@/lib/documentos/modelos/aragon/mtd";
import { MTD_ARAGON_FILES, MTD_ARAGON_SOURCE } from "@/lib/documentos/modelos/aragon/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function aragon(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "aragon" };
}

function build(dossier: Dossier) {
  return buildMtdAragon(dossier, calculateDossier(dossier));
}

/** Textos dibujados dentro de una casilla. */
function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

/** `true` si la casilla de marcar lleva la cruz (dos líneas dentro de ella). */
function crossed(file: DocFile, field: FormField): boolean {
  return (
    file.pages[field.page - 1].items.filter(
      (item) => item.kind === "line" && Math.min(item.x1, item.x2) >= field.x && Math.max(item.x1, item.x2) <= field.x + field.w && Math.min(item.y1, item.y2) >= field.y && Math.max(item.y1, item.y2) <= field.y + field.h,
    ).length === 2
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
  [P1, P2].forEach(walk);
  return out;
}

describe("modelo de Aragón (C0001)", () => {
  it("el fondo tiene las 2 hojas A4 y las casillas caben en ellas", async () => {
    const pdf = await PDFDocument.load(readFileSync(join(process.cwd(), "public", MTD_ARAGON_FILES.pdf)));
    expect(pdf.getPageCount()).toBe(MTD_ARAGON_SOURCE.pages);
    for (const page of pdf.getPages()) {
      expect(page.getSize().width).toBeCloseTo(595.3, 0);
      expect(page.getSize().height).toBeCloseTo(841.89, 0);
    }
    expect(pdf.getForm().getFields()).toHaveLength(0);
    for (let page = 1; page <= MTD_ARAGON_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_ARAGON_FILES.image(page))).length).toBeGreaterThan(20_000);
    }
    const fields = allFields();
    expect(fields.length).toBeGreaterThan(200);
    for (const field of fields) {
      expect(field.w > 0 && field.h > 0 && field.x >= 25 && field.x + field.w <= 575 && field.y >= 90 && field.y + field.h <= 790, JSON.stringify(field)).toBe(true);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = aragon(name);
    const built = build(dossier);
    expect(built.file.pages.slice(0, 2).map((page) => page.template?.pageIndex)).toEqual([0, 1]);
    expect(built.overflow).toEqual([]);
    expect(built.annexCodes).toEqual([]);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(crossed(built.file, P1.workNew)).toBe(true);
    expect(crossed(built.file, P1.workModification)).toBe(false);
    expect(crossed(built.file, P2.byCompany)).toBe(true);
    expect(inField(built.file, P1.extendedKw)).toEqual(["0"]);
  });

  it("vivienda: carga por grado de electrificación y unifilar en su recuadro", () => {
    const dossier = aragon("dwelling");
    const built = build(dossier);
    expect(inField(built.file, P1.dwellings[0].grade)).toEqual(["Elevado"]);
    expect(inField(built.file, P1.dwellings[0].count)).toEqual(["1"]);
    expect(inField(built.file, P1.voltage)).toEqual(["230"]);
    expect(inField(built.file, P1.street)).toEqual(["Calle de la Prueba"]);
    expect(inField(built.file, P1.numberFloor)).toEqual(["1, 2.º A"]);
    // La tierra del ejemplo es la línea principal del edificio: va en su casilla, no en la de enlace
    expect(inField(built.file, P1.mainEarthSection)).toEqual(["16"]);
    expect(inField(built.file, P1.bondSection)).toEqual([]);
    expect(inField(built.file, P2.rows[0].name)).toEqual(["Derivación individual"]);
    expect(built.blockDiagram).toBe(false);
    // Sin código de uso: una vivienda en un edificio no tiene fila propia en la tabla 1
    expect(built.useCode).toBeNull();
  });

  it("modificación: marca su casilla, y la de importancia si lo es", () => {
    const boxes = (majorModification: boolean | null) => {
      const { file } = build({ ...aragon("premises"), work: "modification", existing: { hadProject: null, projectKw: null, majorModification } });
      return [crossed(file, P1.workModification), crossed(file, P1.workMajorModification)];
    };
    expect(boxes(null)).toEqual([true, false]);
    expect(boxes(false)).toEqual([true, false]);
    expect(boxes(true)).toEqual([false, true]);
  });

  it("local: uso 1C y receptores de alumbrado y fuerza con sus totales", () => {
    const dossier = aragon("premises");
    const result = calculateDossier(dossier);
    const built = buildMtdAragon(dossier, result);
    expect(built.useCode).toBe("1C");
    expect(inField(built.file, P1.use).join(" ")).toContain("1C · Local u oficina");
    const lighting = result.circuits.filter((entry) => entry.circuit.use === "lighting");
    expect(inField(built.file, P1.lighting[0].name).join(" ")).toContain(lighting[0].circuit.code);
    const total = lighting.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
    expect(total).toBe(1660);
    expect(inField(built.file, P1.totalLighting)).toEqual(["1.660"]);
    expect(inField(built.file, P1.phases)).toEqual(["3"]);
  });

  it("muchos circuitos: «Resto» en la previsión, hojas adicionales de justificación y unifilar", () => {
    const dossier = aragon("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 24 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}` }));
    const built = build(dossier);
    expect(built.loadsGrouped).toBe(24 - 5);
    expect(inField(built.file, P1.lighting[5].name).join(" ")).toMatch(/^Resto: A6, A7/);
    expect(built.annexCodes).toHaveLength(24 + 1 - 13);
    expect(crossed(built.file, P2.moreCalculations)).toBe(true);
    expect(built.blockDiagram).toBe(true);
    expect(crossed(built.file, P2.moreUnifilar)).toBe(true);
  });

  it("la memoria descriptiva que no cabe va entera en una hoja adicional", () => {
    const dossier = aragon("dwelling");
    const built = build(dossier);
    expect(built.descriptionSheet).toBe(true);
    expect(crossed(built.file, P2.moreDescription)).toBe(true);
    const extra = built.file.pages.slice(2);
    expect(extra.length).toBeGreaterThan(0);
    expect(extra[0].template).toBeUndefined();
    expect(extra.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("Esquema unifilar y cálculos justificativos");
  });

  it("uso según la tabla 1: garaje pequeño sin código", () => {
    const dossier = aragon("premises");
    expect(aragonUse({ ...dossier, kind: "garageNatural", site: { ...dossier.site, parkingSpaces: 4 } }).code).toBeNull();
    expect(aragonUse({ ...dossier, kind: "garageNatural", site: { ...dossier.site, parkingSpaces: 12 } }).code).toBe("3D");
    expect(aragonUse({ ...dossier, kind: "industry" }).code).toBe("14A");
  });

  it("se elige en el expediente y el certificado explica el modelo aragonés", () => {
    const set = buildDocuments(aragon("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toEqual(expect.arrayContaining(["aragon-blanks", "description-sheet"]));
    expect(set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ")).toContain("C0004");
  });
});
