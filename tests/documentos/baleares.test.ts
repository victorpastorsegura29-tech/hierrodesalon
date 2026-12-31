// Impreso oficial de las Illes Balears de la memoria técnica de diseño (02.035).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { buildMtdBaleares } from "@/lib/documentos/modelos/baleares/mtd";
import { MTD_BALEARES_FIELDS } from "@/lib/documentos/modelos/baleares/mtd-campos";
import { CERT_BALEARES_FILES, MTD_BALEARES_FILES, MTD_BALEARES_SOURCE } from "@/lib/documentos/modelos/baleares/origen";
import type { DocFile } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function baleares(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "baleares" };
}

function texts(file: DocFile): string[] {
  return file.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
}

/** Textos que caen dentro de una casilla del impreso. */
function inField(file: DocFile, name: keyof typeof MTD_BALEARES_FIELDS): string[] {
  const field = MTD_BALEARES_FIELDS[name];
  return file.pages[0].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y < field.y + field.h + 1 ? [item.text] : [],
  );
}

describe("impreso de las Illes Balears", () => {
  it("el impreso guardado es una hoja A4 y las casillas caben en ella", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_BALEARES_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_BALEARES_SOURCE.pages);
    const size = pdf.getPage(0).getSize();
    expect(size.width).toBeCloseTo(595.28, 0);
    expect(size.height).toBeCloseTo(841.89, 0);
    // Sin formulario: las casillas se escriben encima, no en campos que se puedan borrar
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(readFileSync(join(process.cwd(), "public", MTD_BALEARES_FILES.image(1))).length).toBeGreaterThan(20_000);
    for (const [name, field] of Object.entries(MTD_BALEARES_FIELDS)) {
      expect(field.x >= 0 && field.y >= 0 && field.x + field.w <= 596 && field.y + field.h <= 842, name).toBe(true);
    }
    expect(MTD_BALEARES_SOURCE.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_BALEARES_SOURCE.sha256); // el de public/ ya no lleva formulario
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = baleares(name);
    const built = buildMtdBaleares(dossier, calculateDossier(dossier));
    expect(built.file.pages).toHaveLength(1);
    expect(built.file.pages[0].template).toEqual({ pdf: MTD_BALEARES_FILES.pdf, pageIndex: 0, image: MTD_BALEARES_FILES.image(1) });
    expect(built.overflow).toEqual([]);
    expect(inField(built.file, "NOM / RAÓ SOCIAL")).toEqual([dossier.holder.name]);
    expect(inField(built.file, "LOCALITAT")).toEqual([dossier.site.town]);
    expect(inField(built.file, "POBLACIÓ")).toEqual([dossier.site.town]);
    // La memoria descriptiva acaba remitiendo a las hojas adjuntas
    expect(texts(built.file).join(" ")).toContain("hojas adjuntas.");
  });

  it("vivienda monofásica: tensión, polos del IGA y derivación individual", () => {
    const dossier = baleares("dwelling");
    const built = buildMtdBaleares(dossier, calculateDossier(dossier));
    expect(inField(built.file, "tension")).toEqual(["230"]);
    expect(inField(built.file, "num pols")).toEqual(["2"]);
    expect(inField(built.file, " base")).toEqual([String(dossier.board.mainBreakerA)]);
    expect(inField(built.file, "secció")).toEqual([String(dossier.link.di.sectionMm2)]);
    expect(inField(built.file, "ANY")).toEqual(["26"]);
    expect(inField(built.file, "MES")).toEqual(["diciembre"]);
    // Firma el instalador: un solo círculo marcado
    expect(built.file.pages[0].items.filter((item) => item.kind === "circle")).toHaveLength(1);
  });

  it("local trifásico", () => {
    const dossier = baleares("premises");
    const built = buildMtdBaleares(dossier, calculateDossier(dossier));
    expect(inField(built.file, "tension")).toEqual(["3×230/400"]);
    expect(inField(built.file, "num pols")).toEqual(["4"]);
  });

  it("se elige en el expediente y avisa de los planos y el certificado sale sobre el 02.030", () => {
    const set = buildDocuments(baleares("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("baleares-attachments");
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(CERT_BALEARES_FILES.pdf);
  });
});
