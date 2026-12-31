// Impreso oficial de la Comunidad de Madrid de la memoria técnica de diseño.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { descriptiveText } from "@/lib/documentos/modelos/descripcion";
import { bt20Code, buildMtdMadrid, cableRatedKv, P4_LAYOUT, P5_LAYOUT, tableRows } from "@/lib/documentos/modelos/madrid/mtd";
import { MTD_MADRID_FIELDS } from "@/lib/documentos/modelos/madrid/mtd-campos";
import { CERT_MADRID_FILES, MTD_MADRID_FILES, MTD_MADRID_SOURCE } from "@/lib/documentos/modelos/madrid/origen";
import type { DocFile, DocPage } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function madrid(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "madrid" };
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

describe("impreso de la Comunidad de Madrid", () => {
  it("el impreso guardado es el que se describe en origen.ts, con la página 4 apaisada", async () => {
    const pdf = await PDFDocument.load(readFileSync(join(process.cwd(), "public", MTD_MADRID_FILES.pdf)));
    expect(pdf.getPageCount()).toBe(MTD_MADRID_SOURCE.pages);
    pdf.getPages().forEach((page, index) => {
      const landscape = index === 3;
      expect(page.getSize()).toEqual(landscape ? { width: 822, height: 595 } : { width: 595, height: 822 });
      expect(page.getRotation().angle).toBe(0);
    });
    for (let page = 1; page <= MTD_MADRID_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_MADRID_FILES.image(page))).length).toBeGreaterThan(20_000);
    }
    for (const [name, field] of Object.entries(MTD_MADRID_FIELDS)) {
      const width = field.page === 4 ? 822 : 595;
      const height = field.page === 4 ? 595 : 822;
      expect(field.w > 0 && field.h > 0, name).toBe(true);
      expect(field.x + field.w <= width + 1 && field.y + field.h <= height + 1, name).toBe(true);
    }
  });

  it("las tablas de las páginas 4 y 5 tienen las filas y columnas del impreso", () => {
    const p4 = tableRows(4, P4_LAYOUT.minX, P4_LAYOUT.columns);
    expect(p4).toHaveLength(P4_LAYOUT.rows);
    for (const row of p4) expect(row.cells).toHaveLength(P4_LAYOUT.columns);
    // Las derivaciones tipo, los locales y las otras instalaciones tienen casilla para su nombre
    expect(p4.filter((row) => row.label !== null)).toHaveLength(6 + 6 + 6 + 6);
    const p5 = tableRows(5, P5_LAYOUT.minX, P5_LAYOUT.columns);
    expect(p5).toHaveLength(P5_LAYOUT.rows);
    for (const row of p5) expect(row.cells).toHaveLength(P5_LAYOUT.columns);
    // Ninguna casilla en dos filas a la vez
    const all = [...p4, ...p5].flatMap((row) => row.cells);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se salga ni se corte", (name) => {
    const dossier = madrid(name);
    const built = buildMtdMadrid(dossier, calculateDossier(dossier));
    expect(built.file.pages).toHaveLength(6);
    built.file.pages.forEach((page, index) => {
      expect(page.template).toEqual({ pdf: MTD_MADRID_FILES.pdf, pageIndex: index, image: MTD_MADRID_FILES.image(index + 1) });
      expectInsidePage(page);
    });
    expect(built.overflow).toEqual([]);
    expect(built.descriptionCut).toBe(false);
    expect(texts(built.file, 1)).toContain(dossier.holder.name);
  });

  it("vivienda: cada circuito en la fila de su número y la DI en «Elevada»", () => {
    const dossier = madrid("dwelling");
    const result = calculateDossier(dossier);
    const built = buildMtdMadrid(dossier, result);
    expect(built.circuitsOnlyInAnnex).toBe(0);
    const p5 = tableRows(5, P5_LAYOUT.minX, P5_LAYOUT.columns);
    const page5 = built.file.pages[4].items;
    // C4 (fila 4 del bloque de electrificación elevada): potencia de 5,123 kW en su primera casilla
    const c4 = MTD_MADRID_FIELDS[p5[P5_LAYOUT.block.high.first + 3].cells[0] as keyof typeof MTD_MADRID_FIELDS];
    const inC4 = page5.filter((item) => item.kind === "text" && item.y > c4.y && item.y < c4.y + c4.h && item.x >= c4.x && item.x <= c4.x + c4.w);
    expect(inC4.map((item) => (item.kind === "text" ? item.text : ""))).toEqual(["5,123"]);
    const all = texts(built.file);
    expect(all).toContain("Elevada");
    expect(all).toContain("9,2"); // potencia prevista
    expect(all).toContain("2×16+T16");
    expect(all).toContain("diciembre");
  });

  it("local: suministro trifásico de menos de 15 kW, circuitos en «Circuito 1...5» y el resto anotado", () => {
    const set = buildDocuments(madrid("premises"));
    expect(set.officialForm).toBe(true);
    const all = texts(set.mtd);
    expect(all).toContain("3×230/400");
    expect(all).toContain("17,32"); // potencia máxima admisible con el IGA de 25 A
    expect(set.notes.find((note) => note.code === "industrial-rows")?.message).toContain("A1, A2, A3, F1, F2");
    expect(set.notes.find((note) => note.code === "circuits-in-annex")?.message).toContain("F3, F4");
    // Sin inventar el reparto de la potencia: ni W/m² ni «otros sistemas»
    expect(all).not.toContain("394,7");
  });

  it("memoria descriptiva en frases, sin repetir el uso", () => {
    const dossier = madrid("dwelling");
    const sentences = descriptiveText(dossier, calculateDossier(dossier));
    expect(sentences[0]).toBe("Instalación eléctrica de baja tensión (nueva) de vivienda, situada en Calle de la Prueba, 1, 2.º A, València.");
    expect(sentences.some((sentence) => sentence.startsWith("Derivación individual ES07Z1-K (AS), 2×16+T16 mm² Cu"))).toBe(true);
    expect(sentences.at(-1)).toBe("Esquema unifilar y cálculos justificativos en las hojas adjuntas.");
  });

  it("tensión del cable y siglas de la ITC-BT-20", () => {
    expect(cableRatedKv("RZ1-K (AS) 0,6/1 kV")).toBe("0,6/1");
    expect(cableRatedKv("ES07Z1-K (AS)")).toBe("0,45/0,75");
    expect(cableRatedKv("H07V-K")).toBe("0,45/0,75");
    expect(cableRatedKv("")).toBe("");
    expect(bt20Code({ system: "Tubo empotrado", method: "B" })).toBe("T.P.");
    expect(bt20Code({ system: "Bandeja perforada", method: "E" })).toBe("BANDJ.");
    expect(bt20Code({ system: "Canal protectora", method: "B2" })).toBe("C.P.");
    expect(bt20Code({ system: "Canalización enterrada bajo tubo", method: "D1" })).toBe("ENTR.");
    expect(bt20Code({ system: "Canaleta de PVC", method: "B" })).toBe("C.P.");
    expect(bt20Code({ system: "", method: "C" })).toBe("F.D.P.");
    expect(bt20Code({ system: "", method: "E" })).toBe("");
  });

  it("el certificado sale sobre el modelo oficial de 2022", () => {
    const set = buildDocuments(madrid("dwelling"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(CERT_MADRID_FILES.pdf);
  });
});
