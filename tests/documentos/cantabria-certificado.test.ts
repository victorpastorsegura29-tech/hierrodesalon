// Impreso de Cantabria del certificado de instalación (Mod. CI-BT, Anexo IV).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { buildCertificateCantabria, CERT_CANTABRIA_CELLS as C } from "@/lib/documentos/modelos/cantabria/certificado";
import { CERT_CANTABRIA_FILES, CERT_CANTABRIA_SOURCE } from "@/lib/documentos/modelos/cantabria/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function cantabria(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "cantabria" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildCertificateCantabria(dossier, result, documentationFor(dossier, result.installedPowerW));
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
  const out: FormField[] = [];
  const walk = (value: unknown) => {
    if (value && typeof value === "object") {
      if ("page" in value && "x" in value) out.push(value as FormField);
      else Object.values(value).forEach(walk);
    }
  };
  walk(C);
  return out;
}

describe("impreso de Cantabria (certificado CI-BT)", () => {
  it("el fondo tiene las 2 hojas, sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_CANTABRIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_CANTABRIA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_CANTABRIA_SOURCE.sha256);
    for (let page = 1; page <= CERT_CANTABRIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", CERT_CANTABRIA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    const fields = allFields();
    for (const field of fields) {
      expect(field.x + field.w).toBeLessThanOrEqual(CERT_CANTABRIA_SOURCE.pageSize.width);
      expect(field.y + field.h).toBeLessThanOrEqual(CERT_CANTABRIA_SOURCE.pageSize.height);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        const overlap = a.page === b.page && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
        expect(overlap, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("vivienda: titular, emplazamiento, objeto, características, memoria, empresa y fecha", () => {
    const dossier = cantabria("dwelling");
    dossier.site.address = "Calle Mayor, 12, 2.º A";
    const { file, overflow } = build(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(2);
    expect(inField(file, C.holderName).join(" ")).toBe(dossier.holder.name);
    expect(inField(file, C.address.streetType)).toEqual(["Calle"]);
    expect(inField(file, C.address.street)).toEqual(["Mayor"]);
    expect(inField(file, C.address.number)).toEqual(["12"]);
    expect(crossed(file, C.newInstallation)).toBe(true);
    expect(crossed(file, C.otherWorkCheck)).toBe(false);
    expect(inField(file, C.voltage)).toEqual(["230"]);
    expect(inField(file, C.earthOhm)).toEqual(["18"]);
    expect(inField(file, C.dwellings)).toEqual(["1"]);
    expect(crossed(file, C.mtd)).toBe(true);
    expect(crossed(file, C.declarationMtd)).toBe(true);
    expect(crossed(file, C.declarationProject)).toBe(false);
    expect(inField(file, C.company).join(" ")).toBe(dossier.installer.company);
    expect(inField(file, C.installerName).join(" ")).toBe(dossier.installer.installerName);
    expect(inField(file, C.day)).toEqual(["14"]);
    expect(inField(file, C.month)).toEqual(["diciembre"]);
    expect(inField(file, C.year)).toEqual(["2026"]);
  });

  it("una ampliación va en «Otras» con palabras", () => {
    const dossier = cantabria("premises");
    dossier.work = "extension";
    const { file } = build(dossier);
    expect(crossed(file, C.newInstallation)).toBe(false);
    expect(crossed(file, C.otherWorkCheck)).toBe(true);
    expect(inField(file, C.otherWork)).toEqual(["Ampliación"]);
    expect(inField(file, C.dwellings)).toEqual([]);
  });

  it("buildDocuments pone el certificado oficial con sus avisos", () => {
    const set = buildDocuments(cantabria("dwelling"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[1].template?.pdf).toBe(CERT_CANTABRIA_FILES.pdf);
    expect(set.certificateNotes.map((note) => note.code)).toContain("cantabria-certificate-blanks");
  });
});
