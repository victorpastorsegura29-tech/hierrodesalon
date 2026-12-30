// Impresos de La Rioja: memoria técnica de diseño (Mod. BT-21) y certificado de instalación (Mod. BT-20).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3 } from "@/lib/documentos/modelos/la-rioja/casillas";
import { buildCertificateLaRioja, CERT_LA_RIOJA_CELLS as C } from "@/lib/documentos/modelos/la-rioja/certificado";
import { buildMtdLaRioja, laRiojaItcs } from "@/lib/documentos/modelos/la-rioja/mtd";
import { CERT_LA_RIOJA_FILES, CERT_LA_RIOJA_SOURCE, MTD_LA_RIOJA_FILES, MTD_LA_RIOJA_SOURCE } from "@/lib/documentos/modelos/la-rioja/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function rioja(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "la-rioja" };
}

function mtd(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildMtdLaRioja(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function certificate(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildCertificateLaRioja(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function inField(file: DocFile, field: FormField): string[] {
  return file.pages[field.page - 1].items.flatMap((item) =>
    item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

function allFields(cells: unknown): FormField[] {
  const out: FormField[] = [];
  const walk = (value: unknown) => {
    if (value && typeof value === "object") {
      if ("page" in value && "x" in value) out.push(value as FormField);
      else Object.values(value).forEach(walk);
    }
  };
  walk(cells);
  return out;
}

function expectInsideAndApart(fields: FormField[], size: { width: number; height: number }) {
  for (const field of fields) {
    expect(field.x + field.w).toBeLessThanOrEqual(size.width);
    expect(field.y + field.h).toBeLessThanOrEqual(size.height);
  }
  for (const [i, a] of fields.entries()) {
    for (const b of fields.slice(i + 1)) {
      const overlap = a.page === b.page && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
      expect(overlap, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
    }
  }
}

describe("impreso de La Rioja (memoria técnica de diseño BT-21)", () => {
  it("el fondo tiene las 4 hojas, sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_LA_RIOJA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_LA_RIOJA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    // El fondo es el PDF preparado, no el .doc descargado
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_LA_RIOJA_SOURCE.sha256);
    for (let page = 1; page <= MTD_LA_RIOJA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_LA_RIOJA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    expectInsideAndApart(allFields({ P1, P2, P3 }), MTD_LA_RIOJA_SOURCE.pageSize);
  });

  it("vivienda: titular, instalador, instalación, uso en su fila, receptores, memoria, cálculos, fecha y unifilar", () => {
    const dossier = rioja("dwelling");
    const { file, overflow, blockDiagram, receiversGrouped } = mtd(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(4);
    file.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: MTD_LA_RIOJA_FILES.pdf, pageIndex: index, image: MTD_LA_RIOJA_FILES.image(index + 1) }));
    expect(inField(file, P1.holderName).join(" ")).toBe(dossier.holder.name);
    expect(inField(file, P1.holderStreet)).toEqual(["Calle de la Prueba"]);
    expect(inField(file, P1.holderNumber)).toEqual(["1, 2.º, A"]);
    expect(inField(file, P1.installerName).join(" ")).toBe(dossier.installer.installerName);
    expect(inField(file, P1.installerCapacity)).toEqual(["Instalador habilitado, categoría básica"]);
    // Una vivienda en un edificio entra en el grupo e) de la ITC-BT-04: el uso va en esa fila y en ninguna otra
    expect(inField(file, P1.use.building)).toEqual(["Vivienda"]);
    expect(inField(file, P1.use.detached)).toEqual([]);
    expect(inField(file, P1.use.other)).toEqual([]);
    // Un receptor por circuito, con su potencia en kW
    const circuits = dossier.circuits.length;
    expect(receiversGrouped).toBe(0);
    expect(inField(file, P1.receivers[0].receiver)[0]).toMatch(/^C1 /);
    expect(inField(file, P1.receivers[0].powerKw)).toEqual([String((dossier.circuits[0].powerW ?? 0) / 1000).replace(".", ",")]);
    expect(inField(file, P1.receivers[circuits].receiver)).toEqual([]);
    // Hoja 2
    expect(inField(file, P2.itcs).join(" ")).toContain("25, 26 y 27");
    expect(inField(file, P2.maxAdmissible)).toEqual(["9.200 W"]);
    expect(inField(file, P2.dwellings).join(" ")).toContain("Electrificación elevada");
    expect(inField(file, P2.di).join(" ")).toMatch(/caída 0,\d+ % \(máx\. 1 %\)/);
    expect(inField(file, P2.protection).join(" ")).toMatch(/Icc máx\. \d+,\d+ kA en el cuadro/);
    expect(crossed(file, P2.attachTables)).toBe(true);
    expect(crossed(file, P2.attachResults)).toBe(true);
    expect(crossed(file, P2.attachFormulas)).toBe(false);
    expect(crossed(file, P2.garageNatural)).toBe(false);
    expect(inField(file, P2.day)).toEqual(["14"]);
    expect(inField(file, P2.month)).toEqual(["diciembre"]);
    expect(inField(file, P2.year)).toEqual(["2026"]);
    // Hoja 3: la nota del trazado; hoja 4: el unifilar entero
    expect(inField(file, P3.layout).join(" ")).toContain("Trazado:");
    expect(blockDiagram).toBe(false);
    expect(file.pages[3].items.length).toBeGreaterThan(40);
  });

  it("local: va en la fila del grupo e) y sin la línea de viviendas", () => {
    const dossier = rioja("premises");
    const { file, overflow } = mtd(dossier);
    expect(overflow).toEqual([]);
    expect(inField(file, P1.use.building)).toEqual([dossier.site.use]);
    expect(inField(file, P2.dwellings)).toEqual([]);
    expect(inField(file, P2.itcs).join(" ")).not.toContain("25");
  });

  it("más de 10 circuitos: los que sobran van juntos en la última fila de receptores", () => {
    const dossier = rioja("premises");
    const base = dossier.circuits[0];
    dossier.circuits = Array.from({ length: 13 }, (_, index) => ({ ...base, id: `c${index}`, code: `F${index + 1}`, name: `Circuito ${index + 1}`, powerW: 1000 }));
    const { file, receiversGrouped } = mtd(dossier);
    expect(receiversGrouped).toBe(4);
    expect(inField(file, P1.receivers[9].receiver).join(" ")).toBe("Resto: F10, F11, F12, F13");
    expect(inField(file, P1.receivers[9].powerKw)).toEqual(["4"]);
  });

  it("recarga del vehículo eléctrico: esquema y variante marcados, y su fila en el tipo de instalación", () => {
    const dossier = rioja("dwelling");
    dossier.ev = { present: true, powerKw: 7.4, schemes: ["4b"], outdoor: false, mode4: false, existingResidentialGarage: false };
    const { file } = mtd(dossier);
    expect(crossed(file, P2.evScheme["4"])).toBe(true);
    expect(crossed(file, P2.evVariant["4b"])).toBe(true);
    expect(crossed(file, P2.evScheme["1"])).toBe(false);
    expect(inField(file, P1.use.evCharging)).toEqual(["Recarga de vehículo eléctrico"]);
    expect(laRiojaItcs(dossier)).toMatch(/ y 52$/);
  });

  it("garaje con ventilación natural: su fila con las plazas y su casilla", () => {
    const dossier = rioja("premises");
    dossier.kind = "garageNatural";
    dossier.site.use = "Garaje";
    dossier.site.parkingSpaces = 4;
    const { file } = mtd(dossier);
    expect(inField(file, P1.use.garageNatural)).toEqual(["Garaje (4 plazas)"]);
    expect(crossed(file, P2.garageNatural)).toBe(true);
  });

  it("buildDocuments pone la memoria oficial con sus avisos", () => {
    const set = buildDocuments(rioja("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.mtd.pages).toHaveLength(4);
    expect(set.notes.map((note) => note.code)).toContain("la-rioja-blanks");
  });
});

describe("impreso de La Rioja (certificado de instalación BT-20)", () => {
  it("el fondo tiene las 2 hojas, sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", CERT_LA_RIOJA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(CERT_LA_RIOJA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(CERT_LA_RIOJA_SOURCE.sha256);
    for (let page = 1; page <= CERT_LA_RIOJA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", CERT_LA_RIOJA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    expectInsideAndApart(allFields(C), CERT_LA_RIOJA_SOURCE.pageSize);
  });

  it("vivienda: nueva, titular, potencias, tipo y uso, memoria, empresa, fecha y su tramo en el reverso", () => {
    const dossier = rioja("dwelling");
    const { file, overflow } = certificate(dossier);
    expect(overflow).toEqual([]);
    expect(file.pages).toHaveLength(2);
    expect(crossed(file, C.newInstallation)).toBe(true);
    expect(crossed(file, C.extension)).toBe(false);
    expect(inField(file, C.holderName).join(" ")).toBe(dossier.holder.name);
    expect(inField(file, C.maxAdmissibleW)).toEqual(["9.200"]);
    expect(inField(file, C.installedW)).toEqual(["9.200"]);
    expect(inField(file, C.voltage)).toEqual(["230"]);
    expect(inField(file, C.type)).toEqual(["e) Vivienda"]);
    expect(inField(file, C.author).join(" ")).toBe(dossier.installer.installerName);
    expect(crossed(file, C.attachMtd)).toBe(true);
    expect(crossed(file, C.attachProject)).toBe(false);
    expect(inField(file, C.company).join(" ")).toBe(dossier.installer.company);
    expect(inField(file, C.date)).toEqual(["14 de diciembre de 2026"]);
    // Grupo e), hasta 100 kW por caja general: el primer tramo, y nada más
    expect(crossed(file, C.groupRows.e[0])).toBe(true);
    expect(crossed(file, C.groupRows.e[1])).toBe(false);
    expect(crossed(file, C.groupRows.other[0])).toBe(false);
  });

  it("una ampliación marca su casilla y la potencia actual en el reverso", () => {
    const dossier = rioja("premises");
    dossier.work = "extension";
    const { file } = certificate(dossier);
    expect(crossed(file, C.newInstallation)).toBe(false);
    expect(crossed(file, C.extension)).toBe(true);
    expect(inField(file, C.extensionCurrentW)).toEqual(["15.000"]);
  });

  it("vivienda unifamiliar de más de 50 kW: el segundo tramo del grupo f)", () => {
    const dossier = rioja("dwelling");
    dossier.kind = "detachedDwelling";
    dossier.supply.plannedPowerW = 60_000;
    const { file } = certificate(dossier);
    expect(crossed(file, C.groupRows.f[1])).toBe(true);
    expect(crossed(file, C.groupRows.f[0])).toBe(false);
  });

  it("buildDocuments pone el certificado oficial con sus avisos", () => {
    const set = buildDocuments(rioja("dwelling"));
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages[1].template?.pdf).toBe(CERT_LA_RIOJA_FILES.pdf);
    expect(set.certificateNotes.map((note) => note.code)).toContain("la-rioja-certificate-blanks");
  });
});
