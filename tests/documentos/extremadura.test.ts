// Impreso de Extremadura: memoria técnica de diseño (anexo IV).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, regionExample } from "@/lib/documentos/expediente";
import { CALC, P1, P2, P3, P4, P5, P6, P7, PAGE_NUMBERS } from "@/lib/documentos/modelos/extremadura/casillas";
import { buildMtdExtremadura, dwellingLoad } from "@/lib/documentos/modelos/extremadura/mtd";
import { MTD_EXTREMADURA_FILES, MTD_EXTREMADURA_SOURCE } from "@/lib/documentos/modelos/extremadura/origen";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";
const dwelling = (): Dossier => regionExample("extremadura", DATE);
const premises = (): Dossier => ({ ...exampleDossier("premises", DATE), region: "extremadura" });

function mtd(dossier: Dossier) {
  const result = calculateDossier(dossier);
  return buildMtdExtremadura(dossier, result, documentationFor(dossier, result.installedPowerW));
}

function inField(file: DocFile, field: FormField): string {
  return file.pages[field.page - 1].items
    .flatMap((item) => (item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : []))
    .join(" ");
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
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

describe("impreso de Extremadura (memoria técnica de diseño)", () => {
  it("el fondo tiene las hojas de la memoria, sin formulario, con sus imágenes y la 5 apaisada", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_EXTREMADURA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    // La última del modelo son las instrucciones: no se entrega
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(MTD_EXTREMADURA_SOURCE.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(MTD_EXTREMADURA_SOURCE.sha256);
    for (let page = 1; page <= MTD_EXTREMADURA_SOURCE.pages; page++) expect(readFileSync(join(process.cwd(), "public", MTD_EXTREMADURA_FILES.image(page))).length).toBeGreaterThan(5_000);
    const { file } = mtd(dwelling());
    expect(file.pages.map((page) => page.width > page.height)).toEqual([false, false, false, false, true, false, false]);
  });

  it("las tablas tienen todas sus filas y las casillas caben sin pisarse", () => {
    expect(P1.receivers).toHaveLength(17);
    expect(P1.receivers.every((row) => row.length === 6)).toBe(true);
    expect(P5.rows).toHaveLength(22);
    expect(P5.rows.every((row) => row.length === 15)).toBe(true);
    // Cada fila está a una sola altura y por debajo de la anterior
    for (const rows of [P1.receivers, P5.rows]) {
      rows.forEach((row, index) => {
        const middles = row.map((field) => field.y + field.h / 2);
        expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
        if (index > 0) expect(Math.min(...middles)).toBeGreaterThan(Math.max(...rows[index - 1].map((field) => field.y + field.h / 2)));
      });
    }
    const fields = allFields({ P1, P2, P3, P4, P5, P6, P7, PAGE_NUMBERS });
    const { width, height } = MTD_EXTREMADURA_SOURCE.pageSize;
    for (const field of fields) {
      const landscape = field.page === MTD_EXTREMADURA_SOURCE.landscapePage;
      expect(field.x + field.w).toBeLessThanOrEqual(landscape ? height : width);
      expect(field.y + field.h).toBeLessThanOrEqual(landscape ? width : height);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        if (a.page !== b.page) continue;
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(w > 3 && h > 3, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("vivienda: titular, redactor, electrificación, enlace, cálculos y firma", () => {
    const dossier = dwelling();
    const { file, overflow, blockDiagram, annexCodes } = mtd(dossier);
    expect(overflow).toEqual([]);
    expect(blockDiagram).toBe(false);
    expect(annexCodes).toEqual([]);
    expect(inField(file, P1.holderName)).toBe(dossier.holder.name);
    expect(crossed(file, P1.byInstaller)).toBe(true);
    expect(crossed(file, P1.byDesigner)).toBe(false);
    expect(inField(file, P1.installationType)).toBe("e) Vivienda");
    // Los receptores son para lo que no es vivienda
    expect(inField(file, P1.receivers[0][1])).toBe("");
    expect(crossed(file, P2.high)).toBe(true);
    expect(crossed(file, P2.basic)).toBe(false);
    expect(crossed(file, P2.climateYes)).toBe(true);
    expect(inField(file, P2.powerKw)).toBe("9,2");
    expect(inField(file, P3.connection)).toBe("R.D.D.");
    expect(inField(file, P3.diSection)).toBe("16/16/16");
    expect(crossed(file, P3.rcd30)).toBe(true);
    expect(crossed(file, P3.rcd10)).toBe(false);
    expect(inField(file, P5.rows[0][CALC.name])).toBe("D.I.");
    expect(inField(file, P5.rows[1][CALC.name])).toBe("C1");
    expect(inField(file, P5.rows[1][CALC.section])).toBe("1,5 Cu");
    expect(inField(file, P7.date)).toBe("14 de diciembre de 2026");
    PAGE_NUMBERS.forEach((field, index) => expect([inField(file, field.number), inField(file, field.total)]).toEqual([String(index + 1), "7"]));
  });

  it("la potencia de los circuitos de vivienda se separa en n · Pa y Fs · Fu (nota 4)", () => {
    const dossier = dwelling();
    const c1 = dossier.circuits[0];
    // 22 puntos de 200 W, con 0,75 · 0,5 de la ITC-BT-25
    expect(dwellingLoad({ ...c1, dwellingCode: "C1", points: 22, powerW: 1650 })).toEqual({ powerW: 4400, factor: 0.375 });
    expect(dwellingLoad({ ...c1, dwellingCode: "C1", points: 22, powerW: 2000 })).toBeNull();
    expect(dwellingLoad({ ...c1, dwellingCode: "C9" })).toBeNull();
    const { file } = mtd(dossier);
    expect([CALC.powerW, CALC.factor, CALC.designW].map((column) => inField(file, P5.rows[1][column]))).toEqual(["4.400", "0,375", "1.650"]);
  });

  it("local: receptores por columnas con sus totales, y «Resto» si no caben", () => {
    const dossier = premises();
    const { file, overflow } = mtd(dossier);
    expect(overflow).toEqual([]);
    expect(inField(file, P1.receivers[0][1])).toMatch(/^A1 /);
    expect(inField(file, P1.receivers[0][4])).toMatch(/^F1 /);
    expect(inField(file, P1.total)).toBe("13,66");
    expect(crossed(file, P2.basic) || crossed(file, P2.high)).toBe(false);
    const power = dossier.circuits.find((circuit) => circuit.use === "power")!;
    dossier.circuits = [...dossier.circuits, ...Array.from({ length: 24 }, (_, index) => ({ ...power, id: `z${index}`, code: `Z${index}` }))];
    const many = mtd(dossier);
    expect(many.receiversGrouped).toBe(12);
    expect(inField(many.file, P1.receivers[16][4])).toMatch(/^Resto/);
    // D.I. y 21 circuitos en la tabla de cálculos; los demás, en el anexo
    expect(many.annexCodes).toHaveLength(dossier.circuits.length - 21);
    expect(buildDocuments(dossier).notes.map((note) => note.code)).toEqual(expect.arrayContaining(["circuits-in-annex", "receivers-grouped"]));
  });

  it("servicios generales de un edificio: cada circuito en su fila", () => {
    const dossier = premises();
    dossier.kind = "commonServices";
    const [first] = dossier.circuits;
    const names = ["Ascensor", "Alumbrado de la escalera", "Grupo de presión", "Portero", "Alumbrado del hueco del ascensor", "Tomas del cuarto de ascensores"];
    dossier.circuits = names.map((name, index) => ({ ...first, use: "power" as const, id: `s${index}`, code: `S${index}`, name, points: name === "Grupo de presión" ? null : 1, powerW: 1000 * (index + 1) }));
    const { file } = mtd(dossier);
    expect(inField(file, P2.services.lifts.total)).toBe("1");
    expect(inField(file, P2.services.lighting.total)).toBe("7");
    expect(inField(file, P2.services.pumps.total)).toBe("3");
    expect(inField(file, P2.services.others.total)).toBe("10");
    expect(inField(file, P2.servicesTotal)).toBe("21");
    expect(inField(file, P2.services.lifts.count)).toBe("1");
    expect(inField(file, P2.services.pumps.count)).toBe("");
    expect(inField(file, P1.receivers[0][1])).toBe("");
  });

  it("un expediente que era trifásico y pasa a monofásico no arrastra la fase de la derivación", () => {
    const dossier = dwelling();
    dossier.link.di.lineType = "threePhase";
    const { file } = mtd(dossier);
    expect([CALC.phases, CALC.factor, CALC.designW].map((column) => inField(file, P5.rows[0][column]))).toEqual(["II", "1", "9.200"]);
  });

  it("la bomba de calor también es climatización; sin ella, «NO»", () => {
    const dossier = dwelling();
    dossier.circuits = dossier.circuits.filter((circuit) => circuit.dwellingCode !== "C9");
    expect(crossed(mtd(dossier).file, P2.climateNo)).toBe(true);
    dossier.circuits[0].name = "Bomba de calor";
    expect(crossed(mtd(dossier).file, P2.climateYes)).toBe(true);
  });

  it("los fusibles de la caja van también si solo se hace la línea general", () => {
    const dossier = dwelling();
    dossier.link.lga.present = true;
    dossier.link.cgp = { ...dossier.link.cgp, present: false, fuseA: 100 };
    const { file } = mtd(dossier);
    expect(inField(file, P3.cgpFuseA)).toBe("100");
    expect(crossed(file, P3.fuses)).toBe(true);
  });

  it("si firma un técnico, va como redactor y se tacha «instalador»", () => {
    const dossier = dwelling();
    dossier.designer = { ...dossier.designer, signs: true, name: "Técnica Ejemplo", collegiateNumber: "1234", college: "Colegio de Ejemplo" };
    const strike = (file: DocFile) => file.pages[6].items.flatMap((item) => (item.kind === "line" && item.y1 === item.y2 && item.y1 > 590 && item.y1 < 605 ? [item.x1] : []));
    const { file } = mtd(dossier);
    expect(inField(file, P1.authorName)).toBe("Técnica Ejemplo");
    expect(inField(file, P1.authorNumber)).toBe("1234");
    expect(strike(file)[0]).toBeLessThan(100);
    expect(strike(mtd(dwelling()).file)[0]).toBeGreaterThan(240);
  });

  it("buildDocuments pone los dos impresos oficiales", () => {
    const set = buildDocuments(dwelling());
    expect(set.officialForm).toBe(true);
    expect(set.officialCertificate).toBe(true);
    expect(set.mtd.pages).toHaveLength(7);
    expect(set.notes.map((note) => note.code)).toContain("extremadura-blanks");
  });
});
