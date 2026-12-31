// Impreso de Melilla: memoria técnica de diseño (ID 0321-08).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, regionExample } from "@/lib/documentos/expediente";
import { BLOCKS, cupsTail, DWELLINGS, P1, P2, P3, P7, PREMISES, type CircuitTable } from "@/lib/documentos/modelos/melilla/casillas";
import { buildMtdMelilla } from "@/lib/documentos/modelos/melilla/mtd";
import { MTD_MELILLA_FILES, MTD_MELILLA_SOURCE } from "@/lib/documentos/modelos/melilla/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Circuit, Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";
const dwelling = (): Dossier => regionExample("melilla", DATE);
const premises = (): Dossier => ({ ...exampleDossier("premises", DATE), region: "melilla" });
const mtd = (dossier: Dossier) => buildMtdMelilla(dossier, calculateDossier(dossier));
const note = (dossier: Dossier, code: string) => buildDocuments(dossier).notes.find((item) => item.code === code)?.message ?? "";

/** Hoja entregada que va sobre la hoja `page` del impreso. */
const sheet = (file: DocFile, page: number) => file.pages.find((item) => item.template?.pageIndex === page - 1);

function inField(file: DocFile, field: FormField): string {
  return (sheet(file, field.page)?.items ?? [])
    .flatMap((item) => (item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : []))
    .join(" ");
}

function crossed(file: DocFile, field: FormField): boolean {
  return (sheet(file, field.page)?.items ?? []).some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

/** Lo escrito en una fila de una tabla de circuitos, de izquierda a derecha. */
function row(file: DocFile, table: CircuitTable, index: number): string[] {
  const top = table.top + index * table.pitch;
  return (sheet(file, table.page)?.items ?? [])
    .flatMap((item) => (item.kind === "text" && item.x > table.name[0] - 2 && item.y > top && item.y <= top + table.pitch ? [item] : []))
    .sort((a, b) => a.x - b.x)
    .map((item) => item.text);
}

function allFields(cells: unknown): FormField[] {
  const out: FormField[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("page" in value && "x" in value) out.push(value as FormField);
    else Object.values(value).forEach(walk);
  };
  walk(cells);
  return out;
}

const copyOf = (circuit: Circuit, id: string, change: Partial<Circuit>): Circuit => ({ ...circuit, id, ...change });

describe("impreso de Melilla (memoria técnica de diseño)", () => {
  it("el fondo tiene sus siete hojas, sin formulario y con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_MELILLA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_MELILLA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_MELILLA_SOURCE.sha256);
    for (let page = 1; page <= MTD_MELILLA_SOURCE.pages; page++) expect(readFileSync(join(process.cwd(), "public", MTD_MELILLA_FILES.image(page))).length).toBeGreaterThan(5_000);
  });

  it("las casillas caben en su hoja y no se pisan", () => {
    const fields = allFields({ P1, P2, P3, P7 });
    const { width, height } = MTD_MELILLA_SOURCE.pageSize;
    for (const field of fields) expect(field.x >= 0 && field.y >= 0 && field.w > 0 && field.x + field.w <= width && field.y + field.h <= height, JSON.stringify(field)).toBe(true);
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        if (a.page !== b.page) continue;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapX > 2 && overlapY > 2, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("vivienda: datos, previsión, derivación y protecciones", () => {
    const dossier = dwelling();
    const { file, overflow, annexCodes } = mtd(dossier);
    expect(overflow).toEqual([]);
    expect(annexCodes).toEqual([]);
    expect(file.pages.map((page) => page.template?.pageIndex)).toEqual([0, 1, 2, 3, 6]);
    expect(inField(file, P1.holderName)).toBe(dossier.holder.name);
    expect(inField(file, P1.installationType)).toBe("VIVIENDA EN BLOQUE");
    expect(inField(file, P1.reason)).toBe("NUEVA INSTALACIÓN");
    expect(inField(file, P1.solar)).toBe("NO EXISTE");
    expect(crossed(file, P1.byInstaller)).toBe(true);
    expect(crossed(file, P1.byDesigner)).toBe(false);
    // Un interruptor general de 40 A es la primera fila de electrificación elevada
    expect(P2.dwellings.map((item) => inField(file, item.count))).toEqual(["", "", "1", "", ""]);
    expect(inField(file, P2.dwellingsTotal)).toBe("9,2");
    expect(P3.di.sections.map((field) => inField(file, field))).toEqual(["16", "16", "16"]);
    expect(inField(file, P3.devices[0].type)).toBe("Viv. Elec. Elevada");
    expect(inField(file, P3.devices[0].ratedA)).toBe("40");
    expect(inField(file, P3.devices[0].rcdPoles)).toBe("2-2");
    expect(inField(file, P3.devices[0].surgeType)).toBe("Tipo 2");
    expect(inField(file, BLOCKS.high.count)).toBe("1");
    expect(crossed(file, P7.unifilar)).toBe(true);
    expect(crossed(file, P7.sketch)).toBe(false);
  });

  it("cada circuito va en la fila de su nombre, y los demás en las libres", () => {
    const dossier = dwelling();
    const [c1] = dossier.circuits;
    dossier.circuits = [
      ...dossier.circuits,
      copyOf(c1, "x1", { code: "C6", name: "Iluminación de la planta alta" }),
      copyOf(c1, "x2", { code: "C12", name: "Tomas de cocina", dwellingCode: "C5" }),
      copyOf(c1, "x3", { code: "C13", name: "Recarga del coche", dwellingCode: null }),
    ];
    const { file, annexCodes } = mtd(dossier);
    const first = BLOCKS.high.first;
    expect(annexCodes).toEqual([]);
    expect(row(file, DWELLINGS, first)[0]).toBe("10");
    // C6, adicional de alumbrado; C12, sin nombre impreso; C13, recarga
    expect(row(file, DWELLINGS, first + 7)[0]).toBe("10");
    expect(row(file, DWELLINGS, first + 13)[0]).toBe("C12 Tomas de cocina");
    expect(row(file, DWELLINGS, first + 14)[0]).toBe("10");
  });

  it("si no caben en el bloque corto van en el largo, y si no, en la hoja 5", () => {
    const dossier = dwelling();
    const [c1] = dossier.circuits;
    const extra = (count: number) => Array.from({ length: count }, (_, index) => copyOf(c1, `x${index}`, { code: `X${index}`, name: "Alumbrado exterior", dwellingCode: null }));
    const base = dossier.circuits;
    dossier.circuits = [...base, ...extra(5)];
    expect(inField(mtd(dossier).file, BLOCKS.highLong.count)).toBe("1");
    dossier.circuits = [...base, ...extra(20)];
    const large = mtd(dossier);
    expect(inField(large.file, BLOCKS.large.count)).toBe("1");
    expect(large.file.pages.slice(0, 5).map((page) => page.template?.pageIndex)).toEqual([0, 1, 2, 4, 6]);
    expect(large.annexCodes).toEqual([]);
    dossier.supply.grade = "basic";
    expect(mtd(dossier).annexCodes.length).toBeGreaterThan(0);
    expect(note(dossier, "circuits-in-annex")).toContain("X0");
  });

  it("local trifásico: previsión, diferenciales por grupos y su tabla de circuitos", () => {
    const dossier = premises();
    const { file } = mtd(dossier);
    expect(P2.premises.map((field) => inField(file, field))).toEqual(["Comercial", "100 (Com. y Ofic.)", "1", "38", "15", "15"]);
    expect(P3.devices.slice(0, 3).map((item) => inField(file, item.rcdPoles))).toEqual(["2-2", "1-4", ""]);
    expect(inField(file, P3.devices[0].poles)).toBe("4");
    expect(file.pages.map((page) => page.template?.pageIndex)).toEqual([0, 1, 2, 5, 6]);
    expect(row(file, PREMISES, 0)[0]).toBe("A1 Alumbrado de la sala");
    expect(row(file, PREMISES, 0).at(-1)).toBe("0,9");
  });

  it("la previsión no baja del mínimo de la ITC-BT-10", () => {
    const dossier = premises();
    dossier.site.surfaceM2 = 200;
    expect(inField(mtd(dossier).file, P2.premisesTotal)).toBe("20");
  });

  it("servicios generales: cada receptor en su columna, y se avisa de los que no la tienen", () => {
    const dossier = premises();
    dossier.kind = "commonServices";
    dossier.circuits = [
      copyOf(dossier.circuits[0], "a", { code: "S1", name: "Ascensor", use: "power", powerW: 4500 }),
      copyOf(dossier.circuits[0], "b", { code: "S2", name: "Alumbrado de escalera", use: "lighting", powerW: 600 }),
      copyOf(dossier.circuits[0], "c", { code: "S3", name: "Tomas de limpieza", use: "power", powerW: 1500 }),
    ];
    const { file, servicesOut } = mtd(dossier);
    expect(P2.services.slice(0, 7).map((field) => inField(file, field))).toEqual(["4,5", "", "", "", "0,6", "", ""]);
    expect(servicesOut).toEqual(["S3"]);
    expect(note(dossier, "melilla-services")).toContain("S3");
  });

  it("fotovoltaica: hasta 10 kW va en su casilla; más, en blanco y se avisa", () => {
    const dossier = dwelling();
    dossier.supply.inverterKw = 5;
    dossier.supply.cups = "ES0134000000000000AA";
    const small = mtd(dossier).file;
    expect(inField(small, P1.solar)).toMatch(/^EXISTE/);
    expect(inField(small, P1.solarKw)).toBe("5");
    expect(inField(small, P1.solarCups)).toBe("000000000000AA");
    dossier.supply.inverterKw = 15;
    expect(inField(mtd(dossier).file, P1.solar)).toBe("");
    expect(note(dossier, "melilla-blanks")).toContain("10 kW");
    dossier.supply.inverterKw = 5;
    expect(note(dossier, "melilla-blanks")).toContain("Adjunta la ficha técnica");
    expect([cupsTail("es 0134 1234"), cupsTail("ES0021123"), cupsTail("")]).toEqual(["1234", "", ""]);
  });

  it("los circuitos C4.1 a C4.3 van en la fila de su número, y el que lleva otro código lo dice", () => {
    const dossier = dwelling();
    const c4 = dossier.circuits.find((circuit) => circuit.dwellingCode === "C4")!;
    const first = BLOCKS.high.first;
    expect(row(mtd(dossier).file, DWELLINGS, first + 3)[0]).toBe("20");
    dossier.circuits = [copyOf(c4, "b", { code: "C4.2", lengthM: 5 }), copyOf(c4, "c", { code: "C4.3", lengthM: 9 }), copyOf(c4, "a", { code: "C4.1", lengthM: 17 })];
    const { file } = mtd(dossier);
    expect([3, 4, 5].map((index) => row(file, DWELLINGS, first + index).find((value) => ["17", "5", "9"].includes(value)))).toEqual(["17", "5", "9"]);
    dossier.circuits = [copyOf(c4, "b", { code: "L7" })];
    expect(row(mtd(dossier).file, DWELLINGS, first + 3)[0]).toBe("(L7)");
  });

  it("no declara lo que el expediente no dice", () => {
    const dossier = premises();
    dossier.kind = "commonServices";
    dossier.circuits = [
      copyOf(dossier.circuits[0], "a", { name: "Alumbrado de escalera", use: "lighting", powerW: null }),
      copyOf(dossier.circuits[0], "b", { name: "Ascensor de emergencia", use: "power", powerW: 4500 }),
    ];
    dossier.link.cgp = { ...dossier.link.cgp, present: true, scheme: "CGP-7" };
    dossier.link.meters = { ...dossier.link.meters, inScope: true, placement: "cpm", otherPlace: "Hueco de escalera" };
    dossier.board.surge = "Tipo 1+2, Uc 0,275 kV, Up 1,5 kV";
    dossier.otherInstallations = [{ type: "generating", description: "", powerKw: 5 }];
    const { file } = mtd(dossier);
    expect(P2.services.slice(0, 5).map((field) => inField(file, field))).toEqual(["4,5", "", "", "", ""]);
    expect(inField(file, P1.cgpType)).toBe("CGP");
    expect(inField(file, P1.metersPlace)).toBe("");
    expect(inField(file, P3.devices[0].surgeKv)).toBe("1,5");
    expect(inField(file, P1.solar)).toBe("");
    expect(note(dossier, "melilla-blanks")).toContain("di aquí si es fotovoltaica");
  });

  it("vivienda: trifásica en su hoja, y aviso si el interruptor no es de su grado", () => {
    const dossier = dwelling();
    dossier.supply.grade = "basic";
    expect(note(dossier, "melilla-blanks")).toContain("n.º de viviendas de la hoja 2");
    dossier.supply.lineType = "threePhase";
    const { file } = mtd(dossier);
    expect(inField(file, P2.threePhase.count)).toBe("1");
    expect(inField(file, BLOCKS.largeThreePhase.power)).toBe("9.200 W");
    expect(sheet(file, 4)).toBeUndefined();
  });

  it("técnico titulado: marca su casilla y no pone los datos del instalador", () => {
    const dossier = dwelling();
    dossier.designer = { ...dossier.designer, signs: true, name: "Técnica Ejemplo", college: "COITI", collegiateNumber: "123" };
    const { file } = mtd(dossier);
    expect(crossed(file, P1.byDesigner)).toBe(true);
    expect(inField(file, P1.designerName)).toBe("Técnica Ejemplo");
    expect(inField(file, P1.installerName)).toBe("");
    expect(note(dossier, "melilla-blanks")).toContain("titulación del técnico");
  });

  it("la memoria descriptiva larga sigue en una hoja adicional", () => {
    const dossier = dwelling();
    dossier.layoutNote = "Canalización empotrada en tabique con cajas de registro a cada estancia. ".repeat(25);
    const { file, descriptionSheet } = mtd(dossier);
    expect(descriptionSheet).toBe(true);
    expect(file.pages.length).toBeGreaterThan(5);
    expect(note(dossier, "description-sheet")).toContain("hoja adicional");
  });
});
