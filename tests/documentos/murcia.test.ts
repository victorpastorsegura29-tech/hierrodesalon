// Impreso murciano de la memoria técnica de diseño (IEBT, junio de 2021).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import { P1, P2, P3, P4, P7, P8 } from "@/lib/documentos/modelos/murcia/casillas";
import { buildMtdMurcia, MURCIA_MAX_CIRCUITS, receiverRow, serviceRow } from "@/lib/documentos/modelos/murcia/mtd";
import { MTD_MURCIA_FILES, MTD_MURCIA_SOURCE } from "@/lib/documentos/modelos/murcia/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function murcia(name: "dwelling" | "premises"): Dossier {
  return { ...exampleDossier(name, DATE), region: "murcia" };
}

function build(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildMtdMurcia(dossier, result, documentationFor(dossier, result.installedPowerW));
}

/** Hoja del documento que lleva de fondo la hoja `page` del impreso. */
function sheet(file: DocFile, page: number) {
  const found = file.pages.find((candidate) => candidate.template?.pageIndex === page - 1);
  if (!found) throw new Error(`Falta la hoja ${page}`);
  return found;
}

function inField(file: DocFile, field: FormField): string[] {
  return sheet(file, field.page).items.flatMap((item) =>
    item.kind === "text" && !item.vertical && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : [],
  );
}

function crossed(file: DocFile, field: FormField): boolean {
  return sheet(file, field.page).items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

describe("impreso de la Región de Murcia (memoria técnica de diseño)", () => {
  it("el fondo tiene las 9 hojas y las casillas caben en su hoja, sin pisarse", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_MURCIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_MURCIA_SOURCE.pages);
    expect(pdf.getPage(7).getSize().width).toBeCloseTo(842.04, 0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_MURCIA_SOURCE.sha256);
    for (let page = 1; page <= MTD_MURCIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_MURCIA_FILES.image(page))).length).toBeGreaterThan(5_000);
    }
    const fields: FormField[] = [];
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        if ("page" in value && "x" in value) fields.push(value as FormField);
        else Object.values(value).forEach(walk);
      }
    };
    [P1, P2, P3, P4, P7, P8].forEach(walk);
    for (const field of fields) {
      const landscape = (MTD_MURCIA_SOURCE.landscapePages as readonly number[]).includes(field.page);
      const [width, height] = landscape ? [842, 595] : [595, 842];
      expect(field.w > 5 && field.h > 5, JSON.stringify(field)).toBe(true);
      expect(field.x >= 20 && field.x + field.w <= width - 20 && field.y >= 40 && field.y + field.h <= height - 30, JSON.stringify(field)).toBe(true);
    }
    // Dentro de una misma hoja, dos casillas no se solapan
    for (const a of fields) {
      for (const b of fields) {
        if (a === b || a.page !== b.page) continue;
        const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
        expect(overlap, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(false);
      }
    }
    expect(P7.columns).toHaveLength(MURCIA_MAX_CIRCUITS);
    expect(P8.circuits).toHaveLength(MURCIA_MAX_CIRCUITS);
    expect(P2.descriptionLines).toHaveLength(43);
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se corte", (name) => {
    const dossier = murcia(name);
    const built = build(dossier);
    // Sin alumbrado exterior no va la hoja 3
    expect(built.outdoorPage).toBe(false);
    expect(built.file.pages.map((page) => page.template?.pageIndex)).toEqual([0, 1, 3, 4, 5, 6, 7, 8]);
    expect(built.file.pages[6].width).toBeCloseTo(842.04, 1);
    expect(built.file.pages[7].label).toBe("Memoria técnica de diseño, hoja 8 de 8");
    expect(built.overflow).toEqual([]);
    expect(built.descriptionSheet).toBe(false);
    expect(inField(built.file, P1.holderName)).toEqual([dossier.holder.name]);
    expect(inField(built.file, P1.holderId)).toEqual([dossier.holder.idNumber]);
    expect(crossed(built.file, P1.byInstaller)).toBe(!dossier.designer.signs);
    expect(crossed(built.file, P1.workNew)).toBe(dossier.work === "new");
    expect(inField(built.file, P4.month)).toEqual(["diciembre"]);
    expect(inField(built.file, P4.year)).toEqual(["2026"]);
    expect(crossed(built.file, P4.byInstaller)).toBe(!dossier.designer.signs);
    // Esquema unifilar y cálculos: un circuito por columna, en el orden del cuadro
    const first = dossier.circuits[0];
    expect(inField(built.file, P8.circuits[0].lengthM)).toEqual([String(first.lengthM).replace(".", ",")]);
    expect(inField(built.file, P8.di.sectionMm2)).toEqual([String(dossier.link.di.sectionMm2).replace(".", ",")]);
    expect(built.annexCodes).toHaveLength(Math.max(0, dossier.circuits.length - MURCIA_MAX_CIRCUITS));
    expect(inField(built.file, P7.mainBreaker)).toEqual([`IGA ${dossier.board.mainBreakerA} A`]);
  });

  it("vivienda: una vivienda con su grado y la previsión (A); local: superficie, potencia específica y (C)", () => {
    const dossier = murcia("dwelling");
    const dwelling = build(dossier);
    expect(crossed(dwelling.file, P1.groupDwellings)).toBe(true);
    expect(crossed(dwelling.file, P1.groupIndustrial)).toBe(false);
    expect(inField(dwelling.file, P1.dwellingGrade)).toEqual([dossier.supply.grade === "basic" ? "B" : "E"]);
    expect(inField(dwelling.file, P1.forecastDwellings)).toEqual(["1"]);
    expect(inField(dwelling.file, P1.dwellingsKw)).toHaveLength(1);
    expect(inField(dwelling.file, P2.buildingKw)).toEqual(inField(dwelling.file, P1.dwellingsKw));
    expect(inField(dwelling.file, P1.bt04Group)).toEqual(["e"]);
    const premises = build(murcia("premises"));
    expect(inField(premises.file, P2.premisesM2)).toHaveLength(1);
    expect(inField(premises.file, P2.premisesWm2)).toHaveLength(1);
    expect(inField(premises.file, P2.premisesTotalKw)).toHaveLength(1);
    expect(inField(premises.file, P1.dwellingsKw)).toEqual([]);
    expect(crossed(premises.file, P1.voltage400)).toBe(true);
  });

  it("industria: los circuitos van a su fila de receptores y suma la potencia instalada", () => {
    const dossier: Dossier = { ...murcia("premises"), kind: "industry" };
    const built = build(dossier);
    expect(crossed(built.file, P1.groupIndustrial)).toBe(true);
    expect(inField(built.file, P2.installedKw)).toHaveLength(1);
    expect(inField(built.file, P2.finalInstallations)).toEqual(["1"]);
    expect(inField(built.file, P2.premisesTotalKw)).toEqual([]);
  });

  it("clasifica los circuitos por su nombre en las filas del impreso", () => {
    expect(receiverRow({ name: "Alumbrado nave", use: "lighting" })).toBe("lighting");
    expect(receiverRow({ name: "Alumbrado exterior fachada", use: "lighting" })).toBe("outdoorLighting");
    expect(receiverRow({ name: "Bomba de calor", use: "power" })).toBe("hvac");
    expect(receiverRow({ name: "Grupo de bombeo", use: "power" })).toBe("pumps");
    expect(receiverRow({ name: "Cámara frigorífica", use: "power" })).toBe("refrigeration");
    expect(receiverRow({ name: "Rótulo luminoso", use: "power" })).toBe("signs");
    expect(receiverRow({ name: "Tomas de corriente", use: "power" })).toBe("others");
    expect(serviceRow({ name: "Alumbrado escalera", use: "lighting" })).toBe("stairLighting");
    expect(serviceRow({ name: "Ascensor", use: "power" })).toBe("lifts");
    expect(serviceRow({ name: "Telecomunicaciones", use: "power" })).toBe("others");
  });

  it("alumbrado exterior: se añade la hoja 3 con las luminarias", () => {
    const dossier: Dossier = { ...murcia("premises"), kind: "outdoorLighting" };
    const built = build(dossier);
    expect(built.outdoorPage).toBe(true);
    expect(built.file.pages).toHaveLength(9);
    const lighting = dossier.circuits.filter((circuit) => circuit.use === "lighting");
    if (lighting.length > 0) expect(inField(built.file, P3.luminaires[0].type)).toHaveLength(1);
  });

  it("más de 12 circuitos: los que sobran se avisan y la descripción larga sigue en hoja aparte", () => {
    const base = murcia("dwelling");
    const circuits = Array.from({ length: 14 }, (_, index) => ({ ...base.circuits[index % base.circuits.length], id: `c${index}`, code: `C${index + 1}` }));
    const built = build({ ...base, circuits });
    expect(built.annexCodes).toEqual(["C13", "C14"]);
    const long = build({ ...base, layoutNote: "Canalizaciones empotradas. ".repeat(250) });
    expect(long.descriptionSheet).toBe(true);
    expect(long.file.pages.length).toBeGreaterThan(8);
  });

  it("se elige en el expediente y avisa de lo que queda en blanco", () => {
    const set = buildDocuments(murcia("dwelling"));
    expect(set.officialForm).toBe(true);
    expect(set.notes.map((note) => note.code)).toContain("murcia-blanks");
    expect(set.officialCertificate).toBe(true);
    expect(set.certificateNotes.map((note) => note.code)).toContain("murcia-certificate-blanks");
  });
});
