// Impreso de la Región de Murcia del certificado de instalación (septiembre de 2020).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { exampleDossier } from "@/lib/documentos/expediente";
import { buildCertificateMurcia, CERT_MURCIA_CELLS as C } from "@/lib/documentos/modelos/murcia/certificado";
import { CERT_MURCIA_FILES, CERT_MURCIA_SOURCE } from "@/lib/documentos/modelos/murcia/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function murcia(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "murcia" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildCertificateMurcia(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso de la Región de Murcia (certificado de instalación)", () => {
  it("el fondo tiene las 2 hojas, sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_MURCIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_MURCIA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_MURCIA_SOURCE.sha256);
    for (let page = 1; page <= CERT_MURCIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", CERT_MURCIA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    const fields = Object.values(C) as FormField[];
    for (const field of fields) {
      expect(field.x >= 70 && field.x + field.w <= 520 && field.y + field.h <= 760, JSON.stringify(field)).toBe(true);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        const overlap = a.page === b.page && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
        expect(overlap, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("vivienda: instalador, memoria, titular, emplazamiento, CUPS, potencia, medidas y fecha", () => {
    const dossier = murcia("dwelling");
    dossier.supply.cups = "ES0021000000000001AB";
    dossier.verification.insulationMohm = 150;
    const { file, overflow } = build(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(2);
    file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: CERT_MURCIA_FILES.pdf, pageIndex: index, image: CERT_MURCIA_FILES.image(index + 1) }));
    expect(inField(file, C.installerName)).toEqual([dossier.installer.installerName]);
    expect(inField(file, C.company)).toEqual([dossier.installer.company]);
    expect(crossed(file, C.byMtd)).toBe(true);
    expect(crossed(file, C.certMtd)).toBe(true);
    expect(crossed(file, C.byProject)).toBe(false);
    expect(inField(file, C.group)).toEqual(["e"]);
    expect(inField(file, C.holderName)).toEqual([dossier.holder.name]);
    expect(inField(file, C.siteAddress)).toEqual([dossier.site.address]);
    expect(inField(file, C.documentDate)).toEqual(["14 de diciembre de 2026"]);
    expect(crossed(file, C.authorInstaller)).toBe(!dossier.designer.signs);
    // El CUPS, un carácter por rayita
    const cups = file.pages[0].items.flatMap((item) => (item.kind === "text" && Math.abs(item.y - 556) < 0.1 ? [item.text] : []));
    expect(cups.join("")).toBe("ES0021000000000001AB");
    expect(crossed(file, C.singlePhase)).toBe(dossier.supply.lineType === "singlePhase");
    expect(crossed(file, C.newCheck)).toBe(true);
    expect(inField(file, C.newKw)).toHaveLength(1);
    expect(inField(file, C.insulation)).toEqual(["150 M"]);
    expect(inField(file, C.month)).toEqual(["diciembre"]);
    expect(inField(file, C.year)).toEqual(["26"]);
    // Hoja 2: la vivienda en la relación
    expect(inField(file, C.unitGrade)).toEqual([dossier.supply.grade === "basic" ? "B" : "E"]);
    expect(inField(file, C.unitKw)).toHaveLength(1);
  });

  it("ampliación: potencia en su renglón; industria: sin relación de viviendas", () => {
    const extension = build({ ...murcia("premises"), work: "extension" });
    expect(crossed(extension.file, C.extensionCheck)).toBe(true);
    expect(inField(extension.file, C.extensionKw)).toHaveLength(1);
    expect(inField(extension.file, C.newKw)).toEqual([]);
    const industry = build({ ...murcia("premises"), kind: "industry" });
    expect(inField(industry.file, C.unitKw)).toEqual([]);
  });
});
