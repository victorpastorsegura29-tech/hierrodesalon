// Impreso de Castilla-La Mancha del certificado de instalación eléctrica (SJE4_29581.DOCX).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { buildCertificateClm, CERT_CLM_CELLS, isLegalEntityId, splitFullName } from "@/lib/documentos/modelos/castilla-la-mancha/certificado";
import { CERT_CLM_FILES, CERT_CLM_SOURCE } from "@/lib/documentos/modelos/castilla-la-mancha/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";
const C = CERT_CLM_CELLS;

function clm(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "castilla-la-mancha" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildCertificateClm(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso de Castilla-La Mancha (certificado de instalación)", () => {
  it("el fondo tiene las 2 hojas (certificado e instrucciones), sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_CLM_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_CLM_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_CLM_SOURCE.sha256);
    for (let page = 1; page <= CERT_CLM_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", CERT_CLM_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en la hoja y no se pisan entre sí", () => {
    const fields = Object.values(C) as FormField[];
    for (const field of fields) {
      expect(field.x + field.w).toBeLessThanOrEqual(CERT_CLM_SOURCE.pageSize.width);
      expect(field.y + field.h).toBeLessThanOrEqual(CERT_CLM_SOURCE.pageSize.height);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        const overlap = a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
        expect(overlap, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("parte el nombre de una persona en nombre y dos apellidos, con sus partículas", () => {
    expect(splitFullName("María José García de la Fuente")).toEqual({ firstName: "María José", surname1: "García", surname2: "de la Fuente" });
    expect(splitFullName("Pedro Ejemplo Martí")).toEqual({ firstName: "Pedro", surname1: "Ejemplo", surname2: "Martí" });
    expect(splitFullName("Ana López")).toEqual({ firstName: "Ana", surname1: "López", surname2: "" });
    expect(isLegalEntityId("B12345678")).toBe(true);
    expect(isLegalEntityId("12345678Z")).toBe(false);
    expect(isLegalEntityId("X1234567L")).toBe(false);
  });

  it("vivienda: titular partido, vía, datos de la instalación, medidas, documentación e instalador", () => {
    const dossier = clm("dwelling");
    dossier.holder.name = "María José García de la Fuente";
    dossier.holder.idNumber = "12345678Z";
    dossier.site.address = "Calle Mayor, 12, 2.º A";
    const result = calculateDossier(dossier);
    const { file, overflow, useNumber } = build(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(2);
    expect(file.pages[1].items).toEqual([]);
    expect(inField(file, C.holderName)).toEqual(["María José"]);
    expect(inField(file, C.holderSurname1)).toEqual(["García"]);
    expect(inField(file, C.holderSurname2)).toEqual(["de la Fuente"]);
    expect(inField(file, C.streetType)).toEqual(["Calle"]);
    expect(inField(file, C.street)).toEqual(["Mayor"]);
    expect(inField(file, C.number)).toEqual(["12"]);
    expect(inField(file, C.floor)).toEqual(["2.º"]);
    expect(inField(file, C.door)).toEqual(["A"]);
    expect(crossed(file, C.workNew)).toBe(true);
    expect(crossed(file, C.workExtension)).toBe(false);
    expect(useNumber).toBeNull();
    expect(inField(file, C.use).join(" ")).toBe(dossier.site.use);
    expect(inField(file, C.powerW)[0].replace(".", "")).toBe(String(Math.round(result.installedPowerW)));
    expect(inField(file, C.voltageV)).toEqual(["230"]);
    expect(crossed(file, C.efficiencyNo)).toBe(true);
    expect(crossed(file, C.selfConsumptionNo)).toBe(true);
    expect(inField(file, C.insulationEarth)).toEqual(["150 M"]);
    expect(inField(file, C.insulationConductors)).toEqual([]);
    expect(inField(file, C.earthOhm)).toEqual(["18"]);
    expect(crossed(file, C.mtd)).toBe(true);
    expect(crossed(file, C.project)).toBe(false);
    expect(inField(file, C.company).join(" ")).toBe(dossier.installer.company);
    expect(inField(file, C.installerName)).toEqual(["Pedro"]);
    expect(inField(file, C.installerSurname2)).toEqual(["Martí"]);
    expect(inField(file, C.dateLine).join(" ")).toBe(`${dossier.signature.place}, a 14 de diciembre de 2026`);
  });

  it("una sociedad va entera en «Nombre o razón social» y una unifamiliar lleva el número 1 de la lista de usos", () => {
    const dossier = clm("dwelling");
    dossier.kind = "detachedDwelling";
    dossier.holder.name = "Construcciones Ejemplo, S.L.";
    dossier.holder.idNumber = "B12345678";
    const { file, useNumber } = build(dossier);
    expect(inField(file, C.holderName).join(" ")).toBe("Construcciones Ejemplo, S.L.");
    expect(inField(file, C.holderSurname1)).toEqual([]);
    expect(useNumber).toBe(1);
    expect(inField(file, C.use).join(" ")).toMatch(/^1\. Viviendas unifamiliares/);
  });

  it("autoconsumo y trifásico", () => {
    const dossier = clm("premises");
    dossier.supply.lineType = "threePhase";
    dossier.supply.inverterKw = 3.6;
    const { file } = build(dossier);
    expect(crossed(file, C.selfConsumptionYes)).toBe(true);
    expect(inField(file, C.selfConsumptionW)).toEqual(["3.600"]);
    expect(inField(file, C.voltageV)).toEqual(["400"]);
  });

  it("buildDocuments pone el certificado oficial con sus avisos", () => {
    const set = buildDocuments(clm("premises"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(CERT_CLM_FILES.pdf);
    expect(set.certificateNotes.map((note) => note.code)).toContain("clm-certificate-blanks");
  });
});
