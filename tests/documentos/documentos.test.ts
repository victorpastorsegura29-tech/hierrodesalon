import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { dwellingCircuit, exampleDossier, newCircuit, newRcd } from "@/lib/documentos/expediente";
import { buildMtdValencia } from "@/lib/documentos/modelos/valencia/mtd";
import { MTD_VALENCIA_FIELDS } from "@/lib/documentos/modelos/valencia/mtd-campos";
import { MTD_VALENCIA_FILES, MTD_VALENCIA_SOURCE } from "@/lib/documentos/modelos/valencia/origen";
import { A4, type DocFile, type DocPage } from "@/lib/documentos/pagina";
import type { Dossier, OtherInstallationType, SpecialPremisesType } from "@/lib/documentos/tipos";
import { compactUnifilarFits, conductorsText, splitUnifilarGroups, unifilarColumns, unifilarGroups } from "@/lib/documentos/unifilar";

const DATE = "2026-12-14";

function texts(file: DocFile): string[] {
  return file.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
}

/** Todo lo dibujado queda dentro de la hoja. */
function expectInsidePage(page: DocPage) {
  const inside = (x: number, y: number) => x >= -0.5 && x <= page.width + 0.5 && y >= -0.5 && y <= page.height + 0.5;
  for (const item of page.items) {
    if (item.kind === "text") expect(inside(item.x, item.y), `${page.label}: «${item.text}» fuera de la hoja`).toBe(true);
    else if (item.kind === "line") expect(inside(item.x1, item.y1) && inside(item.x2, item.y2), `${page.label}: línea fuera`).toBe(true);
    else if (item.kind === "rect") expect(inside(item.x, item.y) && inside(item.x + item.w, item.y + item.h), `${page.label}: rectángulo fuera`).toBe(true);
    else if (item.kind === "circle") expect(inside(item.cx, item.cy), `${page.label}: círculo fuera`).toBe(true);
  }
}

/** Expediente que usa casi todas las casillas del impreso: enlace completo, locales especiales, piscina, recarga... */
function fullDossier(circuitCount: number): Dossier {
  const dossier = exampleDossier("premises", DATE);
  dossier.kind = "industry";
  dossier.representative = { name: "Representante Ejemplo", idNumber: "00000002W" };
  dossier.supply.inverterKw = 10;
  dossier.supply.solarModules = "24 módulos de 450 W";
  dossier.link.cgp = { present: true, location: "Fachada principal", feed: "underground", mounting: "niche", scheme: "Esquema 9", ratedA: 160, fuseA: 125 };
  dossier.link.lga = { ...dossier.link.lga, present: true, powerW: 60000, lengthM: 25, sectionMm2: 35, insulation: "XLPE", method: "B", system: "Tubo empotrado", conduitMm: 63, cable: "RZ1-K (AS)" };
  dossier.link.meters = { inScope: true, placement: "concentratedRoom", otherPlace: "", centralisations: 1, totalMeters: 6, mainSwitchA: 160, extinguisher: "Eficacia 21B" };
  dossier.board.mainRcd = { present: true, ratedA: 40, sensitivityMa: 300 };
  dossier.bathroom.present = true;
  const specialTypes: SpecialPremisesType[] = ["humid", "wet", "highTemperature", "lowTemperature", "corrosion", "dusty", "batteries", "electricService"];
  dossier.specialPremises = specialTypes.map((type) => ({ type, description: `Zona ${type}` }));
  const otherTypes: OtherInstallationType[] = [
    "outdoorLighting",
    "extraLowVoltage",
    "luminousSigns",
    "fairs",
    "agricultural",
    "generating",
    "caravans",
    "marinas",
    "heatingCables",
    "waterPumps",
    "saunas",
    "homeAutomation",
  ];
  dossier.otherInstallations = otherTypes.map((type, index) => ({ type, description: `Instalación ${type}`, powerKw: index + 1 }));
  dossier.pool = { ...dossier.pool, present: true, kind: "fountain", equipotential: "Conductor de 4 mm²", accessibleParts: "Barandilla", powerKw: 3 };
  dossier.pool.volumes = dossier.pool.volumes.map((volume, index) => ({ mechanisms: `Mecanismos ${index}`, devices: `Aparatos ${index}` }));
  dossier.ev = { present: true, powerKw: 22, schemes: ["1a", "2", "3a", "4b"], outdoor: false, mode4: false, existingResidentialGarage: false };
  dossier.designer = { signs: true, name: "Técnica Ejemplo", collegiateNumber: "0000", college: "Colegio de ejemplo" };
  dossier.installer.category = "IBTE";
  dossier.installer.specialities = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const base = dossier.circuits;
  dossier.circuits = Array.from({ length: circuitCount }, (_, index) => ({
    ...base[index % base.length],
    id: `x${index}`,
    code: `F${index + 1}`,
    rcdId: dossier.board.rcds[index % dossier.board.rcds.length].id,
  }));
  return dossier;
}

describe("impreso oficial valenciano de la MTD", () => {
  it("el impreso guardado es el que se describe en origen.ts", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", MTD_VALENCIA_FILES.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(MTD_VALENCIA_SOURCE.pages);
    for (let page = 1; page <= MTD_VALENCIA_SOURCE.pages; page++) {
      expect(readFileSync(join(process.cwd(), "public", MTD_VALENCIA_FILES.image(page))).length).toBeGreaterThan(10_000);
    }
    // Las casillas tienen tamaño y caen dentro de su página
    for (const [name, field] of Object.entries(MTD_VALENCIA_FIELDS)) {
      expect(field.page, name).toBeGreaterThanOrEqual(1);
      expect(field.page, name).toBeLessThanOrEqual(MTD_VALENCIA_SOURCE.pages);
      expect(field.w > 0 && field.h > 0, name).toBe(true);
      expect(field.x + field.w <= A4.width + 1 && field.y + field.h <= A4.height + 1, name).toBe(true);
    }
  });

  it.each(["dwelling", "premises"] as const)("rellena el ejemplo %s sin que nada se salga de su casilla", (name) => {
    const dossier = exampleDossier(name, DATE);
    const built = buildMtdValencia(dossier, calculateDossier(dossier));
    expect(built.file.pages).toHaveLength(6);
    built.file.pages.forEach((page, index) => {
      expect(page.template).toEqual({ pdf: MTD_VALENCIA_FILES.pdf, pageIndex: index, image: MTD_VALENCIA_FILES.image(index + 1) });
      expectInsidePage(page);
    });
    expect(built.overflow).toEqual([]);
    expect(built.blockDiagram).toBe(false);
    expect(built.circuitsOnlyInAnnex).toBe(0);
    const all = texts(built.file);
    expect(all).toContain(dossier.holder.name);
    expect(all).toContain("IA - 23167 - 01 - E");
    expect(all).toContain("IA - 23167 - 06 - E");
  });

  it("vivienda: potencia instalada, DI y circuitos en las tablas D y E", () => {
    const dossier = exampleDossier("dwelling", DATE);
    const all = texts(buildMtdValencia(dossier, calculateDossier(dossier)).file);
    expect(all).toContain("9,2"); // potencia prevista o instalada, en kW
    expect(all).toContain("Electrificación elevada");
    expect(all).toContain("Iluminación (22 puntos)");
    expect(all).toContain("5,123"); // C4 con 3 tomas
    expect(all).toContain("0,63"); // caída de la DI
    expect(all).toContain("66"); // Iz de la DI
    expect(all).toContain("diciembre");
  });

  it("usa todas las casillas de un expediente completo sin pedir ninguna que no exista", () => {
    const dossier = fullDossier(7);
    const built = buildMtdValencia(dossier, calculateDossier(dossier));
    built.file.pages.forEach(expectInsidePage);
    const all = texts(built.file);
    expect(all).toContain("Representante Ejemplo");
    expect(all).toContain("Eficacia 21B");
    expect(all.some((value) => value.includes("Zona wet"))).toBe(true);
    expect(all).toContain("Instalación homeAutomation");
    expect(all.some((value) => value.includes("Esquema 1a, 2, 3a, 4b"))).toBe(true);
    expect(all).toContain("0000"); // número de colegiada del técnico que firma
  });

  it("con muchos circuitos: los de mayor caída en el impreso y el resto en la hoja adjunta", () => {
    const dossier = fullDossier(12);
    const result = calculateDossier(dossier);
    const built = buildMtdValencia(dossier, result);
    expect(built.circuitsOnlyInAnnex).toBe(12 - 8);
    const all = texts(built.file);
    expect(all).toContain("Resto: 4 circuitos");
    expect(all.some((value) => value.startsWith("Otros 5 circuitos"))).toBe(true);
    // El circuito de alumbrado con más caída siempre está en la tabla E.2
    const worst = result.circuits.find((entry) => entry.circuit.id === result.worstLightingId)!;
    expect(all.some((value) => value.startsWith(`${worst.circuit.code} `))).toBe(true);
  });

  it("si el unifilar no cabe en el recuadro, pone un diagrama de bloques", () => {
    const dossier = fullDossier(30);
    const built = buildMtdValencia(dossier, calculateDossier(dossier));
    expect(built.blockDiagram).toBe(true);
    built.file.pages.forEach(expectInsidePage);
    const notes = buildDocuments(dossier).notes.map((note) => note.code);
    expect(notes).toContain("block-diagram");
    expect(notes).toContain("circuits-in-annex");
    expect(notes).toContain("project-needed");
  });
});

describe("esquema unifilar", () => {
  it("texto de los conductores", () => {
    expect(conductorsText("singlePhase", 2.5)).toBe("2×2,5+T");
    expect(conductorsText("singlePhase", 16)).toBe("2×16+T");
    // Por encima de 16 mm² el de protección es menor (ITC-BT-18, tabla 2)
    expect(conductorsText("threePhase", 35)).toBe("4×35+T16");
    expect(conductorsText("threePhase", 95)).toBe("4×95+T50");
    expect(conductorsText("singlePhase", null)).toBe("");
  });

  it("agrupa los circuitos por su diferencial, en el orden del cuadro", () => {
    const groups = unifilarGroups(exampleDossier("dwelling", DATE));
    expect(groups.map((group) => [group.rcdNumber, group.circuits.map((circuit) => circuit.id)])).toEqual([
      [1, ["c1", "c2", "c3", "c5"]],
      [2, ["c4", "c9", "c10"]],
    ]);
  });

  it("los circuitos sin diferencial van en un grupo aparte", () => {
    const dossier = exampleDossier("dwelling", DATE);
    dossier.circuits.push({ ...dwellingCircuit("C11", { id: "c11" }), rcdId: "no-existe" });
    const groups = unifilarGroups(dossier);
    expect(groups[groups.length - 1]).toMatchObject({ rcd: null, rcdNumber: null });
    expect(groups[groups.length - 1].circuits.map((circuit) => circuit.id)).toEqual(["c11"]);
    expect(texts(buildDocuments(dossier).unifilar)).toContain("Sin diferencial");
    dossier.board.mainRcd = { present: true, ratedA: 40, sensitivityMa: 30 };
    const labels = texts(buildDocuments(dossier).unifilar);
    expect(labels).toContain("Solo ID general");
    expect(labels).not.toContain("Sin diferencial");
  });

  it("reparte en hojas sin perder ni repetir circuitos", () => {
    const dossier = exampleDossier("dwelling", DATE);
    dossier.board.rcds = [newRcd("a"), newRcd("b"), newRcd("c")];
    dossier.circuits = Array.from({ length: 23 }, (_, index) => ({ ...newCircuit("singlePhase", `k${index}`), code: `K${index}`, rcdId: ["a", "b", "c"][index % 3] }));
    for (const capacity of [4, 7, 10, 30]) {
      const sheets = splitUnifilarGroups(unifilarGroups(dossier), capacity);
      const ids = sheets.flatMap((sheet) => sheet.flatMap((group) => group.circuits.map((circuit) => circuit.id)));
      expect(new Set(ids).size).toBe(23);
      expect(ids).toHaveLength(23);
      for (const sheet of sheets) expect(unifilarColumns(sheet)).toBeLessThanOrEqual(capacity + 1e-9);
    }
  });

  it("cabe o no cabe en el recuadro del impreso", () => {
    const box = { x: 0, y: 0, width: 520, height: 300 };
    expect(compactUnifilarFits(exampleDossier("dwelling", DATE), box)).toBe(true);
    expect(compactUnifilarFits(fullDossier(30), box)).toBe(false);
    expect(compactUnifilarFits(exampleDossier("dwelling", DATE), { ...box, height: 100 })).toBe(false);
  });

  it("las hojas del unifilar llevan todos los circuitos y nada se sale", () => {
    const dossier = fullDossier(30);
    const set = buildDocuments(dossier);
    expect(set.unifilar.pages.length).toBeGreaterThan(1);
    for (const page of set.unifilar.pages) {
      expect(page.width).toBeCloseTo(A4.height, 6); // apaisado
      expectInsidePage(page);
    }
    const all = texts(set.unifilar);
    for (const circuit of dossier.circuits) expect(all.some((value) => value.startsWith(`${circuit.code} `)), circuit.code).toBe(true);
  });
});

describe("juego de documentos", () => {
  it("modelo valenciano: impreso oficial, sin avisos con el ejemplo", () => {
    const set = buildDocuments(exampleDossier("dwelling", DATE));
    expect(set.officialForm).toBe(true);
    expect(set.documentation.document).toBe("mtd");
    expect(set.notes).toEqual([]);
    for (const file of [set.mtd, set.unifilar, set.calculations, set.certificate]) {
      expect(file.pages.length).toBeGreaterThan(0);
      file.pages.forEach(expectInsidePage);
    }
  });

  it("modelo general: sin impreso de fondo", () => {
    const set = buildDocuments({ ...exampleDossier("dwelling", DATE), region: "general" });
    expect(set.officialForm).toBe(false);
    expect(set.mtd.pages.every((page) => page.template === undefined)).toBe(true);
    const all = texts(set.mtd);
    expect(all.some((value) => value.includes("no es el impreso oficial"))).toBe(true);
    set.mtd.pages.forEach(expectInsidePage);
  });

  it("hoja de cálculos: marca la intensidad de C4 que supera el automático de la tabla", () => {
    const set = buildDocuments(exampleDossier("dwelling", DATE));
    const all = texts(set.calculations);
    expect(all.some((value) => value.endsWith(" *") && value.startsWith("22,"))).toBe(true);
    expect(all.some((value) => value.includes("Potencia prevista o instalada".toUpperCase()) || value.includes("Potencia prevista o instalada"))).toBe(true);
    expect(all).toContain("9,2 kW");
    expect(all).toContain("24,156 kW");
  });

  it("borrador del certificado con la potencia prevista e instalada", () => {
    const set = buildDocuments(exampleDossier("dwelling", DATE));
    const all = texts(set.certificate).join(" | ");
    expect(all).toContain("María Ejemplo García");
    expect(all).toContain("9,2");
    expect(all.toLowerCase()).toContain("borrador");
  });

  it("los ejemplos de local trifásico también salen enteros", () => {
    const set = buildDocuments(exampleDossier("premises", DATE));
    expect(set.notes).toEqual([]);
    expect(set.mtd.pages).toHaveLength(6);
    expect(texts(set.mtd)).toContain("Tienda de ropa");
  });
});
