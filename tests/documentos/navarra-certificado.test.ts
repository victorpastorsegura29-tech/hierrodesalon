// Impreso de Navarra del certificado de instalación (Fc7.09.009.BT).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { buildCertificateNavarra, CERT_NAVARRA_CELLS as C } from "@/lib/documentos/modelos/navarra/certificado";
import { CERT_NAVARRA_FILES, CERT_NAVARRA_SOURCE } from "@/lib/documentos/modelos/navarra/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function navarra(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "navarra" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildCertificateNavarra(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

function allFields(): FormField[] {
  return Object.values(C) as FormField[];
}

describe("impreso de Navarra (certificado Fc7.09.009.BT)", () => {
  it("el fondo tiene las 2 hojas, sin formulario ni botones de macros, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_NAVARRA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_NAVARRA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_NAVARRA_SOURCE.sha256);
    for (let page = 1; page <= CERT_NAVARRA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", CERT_NAVARRA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    const fields = allFields();
    for (const field of fields) {
      expect(field.x >= 17 && field.x + field.w <= 536.5, JSON.stringify(field)).toBe(true);
      expect(field.y + field.h).toBeLessThanOrEqual(CERT_NAVARRA_SOURCE.pageSize.height);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        const overlap = a.page === b.page && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
        expect(overlap, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("vivienda: emplazamiento, desplegables, derivación, empresa, instalador y fecha", () => {
    const dossier = navarra("dwelling");
    const { file, overflow, group } = build(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(2);
    file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: CERT_NAVARRA_FILES.pdf, pageIndex: index, image: CERT_NAVARRA_FILES.image(index + 1) }));
    expect(inField(file, C.address)).toEqual([dossier.site.address]);
    expect(inField(file, C.connection)).toEqual(["Normal"]);
    expect(inField(file, C.work)).toEqual(["Nueva"]);
    expect(inField(file, C.buildingClass)).toEqual(["Principalmente viviendas"]);
    expect(inField(file, C.use)).toEqual(["Vivienda"]);
    expect(inField(file, C.classification)).toEqual(["M"]);
    expect(group).toBe("e-1");
    expect(inField(file, C.group)).toEqual(["e-1"]);
    expect(inField(file, C.system)).toEqual([dossier.supply.lineType === "singlePhase" ? "Monofásico" : "Trifásico"]);
    expect(inField(file, C.earthing)).toEqual(["TT"]);
    expect(inField(file, C.mainBreakerA)).toEqual([String(dossier.board.mainBreakerA)]);
    expect(inField(file, C.grade)).toEqual([dossier.supply.grade === "basic" ? "Básica" : "Elevada"]);
    expect(inField(file, C.circuits)).toEqual([String(dossier.circuits.length)]);
    expect(inField(file, C.company)).toEqual([dossier.installer.company]);
    expect(inField(file, C.installerFirstName).length + inField(file, C.installerSurnames).length).toBeGreaterThan(0);
    expect(inField(file, C.date)).toEqual(["14 de diciembre de 2026"]);
  });

  it("local y obra: uso y enganche según la clase de instalación; sin desplegable seguro, en blanco", () => {
    const premises = build(navarra("premises"));
    expect(inField(premises.file, C.use)).toEqual(["Local comercial"]);
    expect(inField(premises.file, C.buildingClass)).toEqual([]);
    expect(inField(premises.file, C.grade)).toEqual([]);
    const works = build({ ...navarra("premises"), kind: "temporaryWorks" });
    expect(inField(works.file, C.connection)).toEqual(["Obras"]);
    expect(inField(works.file, C.use)).toEqual(["Suministro de obras"]);
    const industry = build({ ...navarra("premises"), kind: "industry" });
    expect(inField(industry.file, C.use)).toEqual([]);
    expect(inField(industry.file, C.buildingClass)).toEqual(["Industrial"]);
  });

  it("inspección inicial marcada si hace falta o hay certificado del organismo de control; medidas en observaciones", () => {
    const dossier = navarra("dwelling");
    dossier.verification.inspectionReference = "OCA-123";
    dossier.verification.insulationMohm = 150;
    const { file } = build(dossier);
    expect(crossed(file, C.inspectionCheck)).toBe(true);
    expect(inField(file, C.inspectionNumber)).toEqual(["OCA-123"]);
    expect(inField(file, C.remarks).join(" ")).toContain("150 MΩ");
  });

  it("se elige en el expediente y es el certificado oficial", () => {
    const set = buildDocuments(navarra("dwelling"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages).toHaveLength(2);
  });
});
