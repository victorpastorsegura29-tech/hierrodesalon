// Impreso vasco del certificado de instalación eléctrica en baja tensión (boletin-v5.pdf).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { CERT_EUSKADI_FIELDS } from "@/lib/documentos/modelos/euskadi/cert-campos";
import { buildCertificateEuskadi, CERT_CELLS } from "@/lib/documentos/modelos/euskadi/certificado";
import { CERT_EUSKADI_FILES, CERT_EUSKADI_SOURCE } from "@/lib/documentos/modelos/euskadi/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function euskadi(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "euskadi" };
}

function build(dossier: Dossier) {
  return buildCertificateEuskadi(dossier, calculateDossier(dossier));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso del País Vasco (certificado de instalación)", () => {
  it("el fondo es una hoja sin formulario, distinto del original, y tiene su imagen", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_EUSKADI_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_EUSKADI_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_EUSKADI_SOURCE.sha256);
    expect(readFileSync(join(process.cwd(), "public", CERT_EUSKADI_FILES.image(1))).length).toBeGreaterThan(5_000);
  });

  it("las casillas con nombre son del impreso y caben en la hoja", () => {
    const all = Object.values(CERT_EUSKADI_FIELDS) as FormField[];
    for (const field of Object.values(CERT_CELLS)) {
      expect(all).toContain(field);
      expect(field.x + field.w).toBeLessThanOrEqual(CERT_EUSKADI_SOURCE.pageSize.width);
      expect(field.y + field.h).toBeLessThanOrEqual(CERT_EUSKADI_SOURCE.pageSize.height);
    }
  });

  it("vivienda: titular, emplazamiento partido, código E2, 230 V, potencia instalada, tierra y fecha", () => {
    const dossier = euskadi("dwelling");
    dossier.site.address = "Calle Mayor, 12, 2.º A";
    dossier.installer.registration = "48/EIBT/1234";
    dossier.verification.notes = "Sin incidencias.";
    const result = calculateDossier(dossier);
    const { file, overflow } = build(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(1);
    expect(inField(file, CERT_CELLS.holderName).join(" ")).toBe(dossier.holder.name);
    expect(inField(file, CERT_CELLS.street)).toEqual(["Calle Mayor"]);
    expect(inField(file, CERT_CELLS.number)).toEqual(["12"]);
    expect(inField(file, CERT_CELLS.floor)).toEqual(["2.º"]);
    expect(inField(file, CERT_CELLS.door)).toEqual(["A"]);
    expect(inField(file, CERT_CELLS.companyPrefix)).toEqual(["48"]);
    expect(inField(file, CERT_CELLS.companySuffix)).toEqual(["1234"]);
    expect(inField(file, CERT_CELLS.useCode)).toEqual(["E2"]);
    expect(crossed(file, CERT_CELLS.singlePhase)).toBe(true);
    expect(crossed(file, CERT_CELLS.threePhase)).toBe(false);
    expect(Number(inField(file, CERT_CELLS.installedKw)[0].replace(",", "."))).toBeCloseTo(result.installedPowerW / 1000, 2);
    expect(inField(file, CERT_CELLS.earthOhm)).toEqual(["18"]);
    expect(inField(file, CERT_CELLS.remarks).join(" ")).toBe("Resistencia de aislamiento medida: 150 MΩ. Sin incidencias.");
    expect(inField(file, CERT_CELLS.day)).toEqual(["14"]);
    expect(inField(file, CERT_CELLS.month)).toEqual(["diciembre"]);
    expect(inField(file, CERT_CELLS.year)).toEqual(["2026"]);
    // Solo pública concurrencia y garajes
    expect(inField(file, CERT_CELLS.publicSurface)).toEqual([]);
    expect(inField(file, CERT_CELLS.parkingSpaces)).toEqual([]);
  });

  it("trifásico: marca 400/230", () => {
    const dossier = euskadi("premises");
    dossier.supply.lineType = "threePhase";
    const { file } = build(dossier);
    expect(crossed(file, CERT_CELLS.threePhase)).toBe(true);
    expect(crossed(file, CERT_CELLS.singlePhase)).toBe(false);
  });

  it("quién certifica: la empresa y, si no hay, el instalador", () => {
    const dossier = euskadi("dwelling");
    expect(inField(build(dossier).file, CERT_CELLS.certifies).join(" ")).toBe(dossier.installer.company);
    dossier.installer.company = "";
    expect(inField(build(dossier).file, CERT_CELLS.certifies).join(" ")).toBe(dossier.installer.installerName);
  });

  it("buildDocuments pone el certificado oficial con sus avisos y las otras comunidades siguen con el borrador", () => {
    const set = buildDocuments(euskadi("dwelling"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[0].template?.pdf).toBe(CERT_EUSKADI_FILES.pdf);
    expect(set.certificateNotes.map((note) => note.code)).toContain("euskadi-certificate-blanks");
    const other = buildDocuments({ ...exampleDossier("dwelling", DATE), region: "valencia" });
    expect(other.officialCertificate).toBe(false);
    expect(other.certificate.pages[0].template).toBeUndefined();
  });
});
