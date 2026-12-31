// Modelos oficiales de Cataluña de la memoria técnica de diseño: ELEC-3 y ELEC-2.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { ELEC3_TABLE } from "@/lib/documentos/modelos/cataluna/casillas";
import { buildMtdCataluna, CATALUNA_MAX_CIRCUITS, conduitColumn, splitAddress } from "@/lib/documentos/modelos/cataluna/mtd";
import { ELEC1_FILES, ELEC2_FILES, ELEC3_FILES, MTD_CATALUNA_SOURCE } from "@/lib/documentos/modelos/cataluna/origen";
import type { DocFile, DocPage } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function cataluna(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "cataluna" };
}

function texts(file: DocFile, page?: number): string[] {
  return file.pages.filter((_, index) => page === undefined || index === page - 1).flatMap((item) => item.items.flatMap((entry) => (entry.kind === "text" ? [entry.text] : [])));
}

function expectInsidePage(page: DocPage) {
  for (const item of page.items) {
    if (item.kind !== "text") continue;
    expect(item.x >= 0 && item.x <= page.width && item.y >= 0 && item.y <= page.height, `${page.label}: «${item.text}» fuera`).toBe(true);
  }
}

/** Textos de la fila `row` (0 = derivación individual) de la tabla del ELEC-3. */
function rowTexts(file: DocFile, row: number): string[] {
  const top = row === 0 ? ELEC3_TABLE.diRow.top : ELEC3_TABLE.rows[row - 1];
  const bottom = row === 0 ? ELEC3_TABLE.diRow.bottom : ELEC3_TABLE.rows[row];
  return file.pages[0].items.flatMap((item) => (item.kind === "text" && item.y > top && item.y < bottom && item.x > ELEC3_TABLE.labelCode.x ? [item.text] : []));
}

describe("modelos de Cataluña (ELEC-3 y ELEC-2)", () => {
  it("los impresos guardados tienen las hojas y el tamaño de origen.ts", async () => {
    const elec3 = await PDFDocument.load(readFileSync(join(process.cwd(), "public", ELEC3_FILES.pdf)));
    expect(elec3.getPageCount()).toBe(MTD_CATALUNA_SOURCE.elec3.pages);
    for (const page of elec3.getPages()) {
      expect(page.getSize().width).toBeCloseTo(MTD_CATALUNA_SOURCE.elec3.pageSize.width, 0);
      expect(page.getSize().height).toBeCloseTo(MTD_CATALUNA_SOURCE.elec3.pageSize.height, 0);
    }
    const elec2 = await PDFDocument.load(readFileSync(join(process.cwd(), "public", ELEC2_FILES.pdf)));
    expect(elec2.getPageCount()).toBe(1);
    expect(elec2.getPage(0).getSize()).toEqual(MTD_CATALUNA_SOURCE.elec2.pageSize);
    for (const image of [ELEC3_FILES.image(1), ELEC3_FILES.image(2), ELEC2_FILES.image(1)]) {
      expect(readFileSync(join(process.cwd(), "public", image)).length).toBeGreaterThan(10_000);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se salga ni se corte", (name) => {
    const dossier = cataluna(name);
    const built = buildMtdCataluna(dossier, calculateDossier(dossier));
    expect(built.file.pages).toHaveLength(3);
    expect(built.file.pages.map((page) => page.template?.pdf)).toEqual([ELEC3_FILES.pdf, ELEC3_FILES.pdf, ELEC2_FILES.pdf]);
    built.file.pages.forEach(expectInsidePage);
    expect(built.overflow).toEqual([]);
    expect(built.descriptionCut).toBe(false);
    expect(built.annexCodes).toEqual([]);
    expect(texts(built.file, 2)).toContain(dossier.holder.name);
    expect(texts(built.file, 3)).toContain(dossier.holder.name);
  });

  it("vivienda: derivación individual y circuitos en las filas de la tabla", () => {
    const dossier = cataluna("dwelling");
    const result = calculateDossier(dossier);
    const built = buildMtdCataluna(dossier, result);
    const di = rowTexts(built.file, 0);
    expect(di).toContain("9,2"); // kW
    expect(di).toContain("16"); // mm²
    expect(di).toContain("Ø 40");
    // Primer tramo (C — D): el primer circuito, con su nombre al lado de la letra
    const first = rowTexts(built.file, 1);
    expect(first).toContain(result.circuits[0].circuit.code);
    expect(first).toContain("450/750 V");
    // Diferenciales iguales juntos y en orden
    expect(texts(built.file, 2).join(" ")).toContain("C1, C2, C3");
  });

  it("local trifásico: tensión de 400 V en la hoja 2 y el tipo de cable sin repetir la tensión", () => {
    const dossier = cataluna("premises");
    const built = buildMtdCataluna(dossier, calculateDossier(dossier));
    expect(texts(built.file, 2)).toContain("400");
    const di = rowTexts(built.file, 0);
    expect(di).toContain("RZ1-K (AS)");
    expect(di).toContain("0,6/1 kV");
    expect(texts(built.file, 3)).toContain("230/400 V");
  });

  it("más de 12 circuitos: los que sobran van a la hoja de cálculos y se avisa", () => {
    const dossier = cataluna("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: CATALUNA_MAX_CIRCUITS + 2 }, (_, index) => ({ ...base, id: `x${index}`, code: `A${index + 1}` }));
    const set = buildDocuments(dossier);
    expect(set.notes.find((note) => note.code === "circuits-in-annex")?.message).toContain("A13, A14");
  });

  it("dirección partida en calle, número, piso y puerta solo cuando está clara", () => {
    expect(splitAddress("Calle de la Prueba, 1, 2.º A")).toEqual({ street: "Calle de la Prueba", number: "1", floor: "2.º", door: "A" });
    expect(splitAddress("Avenida del Ejemplo, 12, bajo")).toEqual({ street: "Avenida del Ejemplo", number: "12", floor: "bajo", door: "" });
    expect(splitAddress("Polígono Industrial Norte, nave 4")).toEqual({ street: "Polígono Industrial Norte, nave 4", number: "", floor: "", door: "" });
  });

  it("columna de la canalización", () => {
    expect(conduitColumn({ method: "B", system: "Tubo empotrado en obra" }, false)).toBe("embedded");
    expect(conduitColumn({ method: "B", system: "Tubo en superficie" }, false)).toBe("surface");
    expect(conduitColumn({ method: "B" }, true)).toBe("surface");
    expect(conduitColumn({ method: "A" }, true)).toBe("embedded");
    expect(conduitColumn({ method: "E", system: "Bandeja perforada" }, false)).toBe("free");
    expect(conduitColumn({ method: "B", system: "Enterrada bajo tubo" }, false)).toBe("buried");
  });

  it("el certificado sale sobre el modelo ELEC-1", () => {
    const set = buildDocuments(cataluna("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(ELEC1_FILES.pdf);
  });
});
