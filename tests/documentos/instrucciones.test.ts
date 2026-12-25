import { describe, expect, it } from "vitest";
import { buildDocuments, memoryFiles } from "@/lib/documentos/documentos";
import { withExamplePlan } from "@/lib/documentos/ejemplo-plano";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import { maintenanceRows, surgeProtector } from "@/lib/documentos/modelos/instrucciones";
import type { DocFile, PageItem } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";
import { fileProblems } from "./repasar-hojas";

const DATE = "2026-12-25";
const words = (items: ReadonlyArray<PageItem>): string => items.map((item) => (item.kind === "text" ? item.text : "")).join(" ").replace(/\s+/g, " ");
const textOf = (file: DocFile): string => words(file.pages.flatMap((page) => page.items));
const change = (edit: (dossier: Dossier) => void, name: "dwelling" | "premises" = "dwelling"): Dossier => {
  const dossier = exampleDossier(name, DATE);
  edit(dossier);
  return dossier;
};
const guideOf = (dossier: Dossier) => buildDocuments(dossier).instructions();
const maintenanceOf = (dossier: Dossier): string[][] => maintenanceRows(dossier, buildDocuments(dossier).documentation);

describe("instrucciones de uso para el titular (REBT, art. 19)", () => {
  it("llevan el texto, el esquema unifilar y el croquis dibujado del plano", () => {
    const set = buildDocuments(withExamplePlan(exampleDossier("dwelling", DATE)));
    const file = set.instructions();
    const labels = file.pages.map((page) => page.label);
    expect(labels.filter((label) => label === "Instrucciones de uso y mantenimiento")).toHaveLength(2);
    expect(labels.some((label) => label.startsWith("Esquema unifilar"))).toBe(true);
    expect(words(file.pages.at(-1)!.items)).toContain("Croquis del trazado");
    expect(words(file.pages.at(-1)!.items)).toContain("Salón");
    expect(set.instructionNotes).toEqual([]);
    expect(fileProblems("instrucciones", file)).toEqual([]);
  });

  it("cuentan el cuadro de la obra: cada circuito, su diferencial, sus amperios y lo que aguanta", () => {
    const guide = textOf(guideOf(exampleDossier("dwelling", DATE)));
    expect(guide).toContain("ID1 C1 Iluminación 10 A 2,3 kW");
    expect(guide).toContain("ID2 C4 Lavadora, lavavajillas y termo eléctrico 20 A 4,6 kW");
    expect(guide).toContain("Interruptor general (IGA), de 40 A");
    expect(guide).toContain("Deja usar hasta 9,2 kW a la vez");
    // En trifásica, la potencia es la de las tres fases: √3 · 400 V · 16 A
    expect(textOf(guideOf(exampleDossier("premises", DATE)))).toContain("F3 Climatización 16 A 11,09 kW");
  });

  it("sin plano, avisan de que falta el croquis y dejan una hoja cuadriculada para hacerlo a mano", () => {
    const set = buildDocuments(exampleDossier("dwelling", DATE));
    expect(set.instructionNotes.map((note) => note.code)).toEqual(["instructions-no-sketch"]);
    const last = set.instructions().pages.at(-1)!;
    expect(words(last.items)).toContain("Croquis a mano");
    expect(words(last.items)).toContain("Cuadro general en el recibidor");
    expect(last.items.filter((item) => item.kind === "line").length).toBeGreaterThan(60);
  });

  it("dicen al titular de quién son anexo, sin tocar las hojas de la memoria", () => {
    const set = buildDocuments(withExamplePlan(exampleDossier("dwelling", DATE)));
    const guide = textOf(set.instructions());
    expect(guide).toContain("Anexo a las instrucciones de uso");
    expect(guide).not.toContain("Anexo a la memoria técnica de diseño");
    expect(textOf(set.unifilar)).toContain("Anexo a la memoria técnica de diseño");
    expect(textOf(set.sketch!)).toContain("Anexo a la memoria técnica de diseño");
    expect(memoryFiles(set)).not.toContain(set.instructions());
  });

  it("se preparan una sola vez, al pedirlas", () => {
    const set = buildDocuments(exampleDossier("dwelling", DATE));
    expect(set.instructions()).toBe(set.instructions());
  });

  it("si el protector corta por sobretensión permanente, dicen por qué baja solo el interruptor general", () => {
    expect(textOf(guideOf(exampleDossier("dwelling", DATE)))).not.toContain("la red da demasiada tensión");
    expect(textOf(guideOf(change((dossier) => void (dossier.board.surge = "Combinada, permanente y transitoria tipo 2"))))).toContain("También baja solo si la red da demasiada tensión");
  });

  it("en una ampliación completan las que ya había", () => {
    expect(textOf(guideOf(change((dossier) => void (dossier.work = "extension"))))).toContain("después de su ampliación. Estas hojas completan las instrucciones que ya tenía");
    expect(textOf(guideOf(exampleDossier("dwelling", DATE)))).not.toContain("completan las instrucciones");
  });

  it("sin la marca de InstalaCalc no queda ni rastro en el pie", () => {
    const file = guideOf(exampleDossier("dwelling", DATE));
    const shown = file.pages.flatMap((page) => page.items).map((item) => (item.kind === "text" ? (item.unbranded ?? item.text) : ""));
    expect(shown.join(" ")).not.toMatch(/InstalaCalc/i);
  });

  it("un expediente vacío no revienta ni escribe datos inventados", () => {
    const set = buildDocuments(emptyDossier(DATE));
    expect(fileProblems("instrucciones", set.instructions())).toEqual([]);
    expect(set.instructionNotes.map((note) => note.code)).toEqual(["instructions-no-sketch", "instructions-no-phone"]);
    const guide = textOf(set.instructions());
    expect(guide).not.toContain("botón de prueba");
    expect(guide).not.toContain("Ha bajado un diferencial");
  });
});

describe("mantenimiento de las instrucciones", () => {
  const inspection = (dossier: Dossier): string[] => maintenanceOf(dossier).find(([what]) => what.startsWith("Inspección periódica"))!;

  it("la toma de tierra, cada año (ITC-BT-18, apdo. 12); en un piso, la del edificio", () => {
    const earth = maintenanceOf(exampleDossier("dwelling", DATE)).find(([what]) => what.startsWith("Medir la resistencia"))!;
    expect(earth.slice(1)).toEqual(["Al menos una vez al año", "Personal técnicamente competente", "ITC-BT-18, apdo. 12"]);
    expect(earth[0]).toContain("la encarga la comunidad");
    expect(earth[0]).toContain("cada 5 años");
    expect(maintenanceOf(exampleDossier("premises", DATE)).find(([what]) => what.startsWith("Medir la resistencia"))![0]).not.toContain("comunidad");
  });

  it("la inspección, según la ITC-BT-05: cada 5 años si precisó la inicial, 10 en zonas comunes y ninguna en un piso", () => {
    expect(inspection(exampleDossier("dwelling", DATE))[1]).toBe("No obligatoria");
    // Un local de pública concurrencia precisa siempre la inicial
    expect(inspection(change((dossier) => void (dossier.kind = "publicPremises"), "premises"))[1]).toBe("Cada 5 años");
    const common = inspection(change((dossier) => void (dossier.kind = "commonServices")));
    expect(common[1]).toBe("Cada 10 años");
    expect(common[0]).toContain("pasa de 100 kW");
  });

  it("lo que no manda la norma va como recomendación, y solo si está en el cuadro", () => {
    const rows = maintenanceOf(exampleDossier("dwelling", DATE));
    expect(rows.filter((row) => row[3] === "Recomendación")).toHaveLength(2);
    expect(rows[0][1]).toBe("Al menos una vez al mes");
    const bare = maintenanceOf(change((dossier) => void (dossier.board.surge = "No se instala")));
    expect(bare.some(([what]) => what.includes("sobretensiones"))).toBe(false);
  });

  it("los paneles y el punto de recarga, con su manual", () => {
    const dossier = change((edited) => {
      edited.supply.inverterKw = 5;
      edited.ev.present = true;
    });
    expect(maintenanceOf(dossier).filter((row) => row[3] === "Manual").map(([what]) => what)).toEqual([
      "Revisar el inversor y los paneles solares como pide su fabricante.",
      "Revisar el punto de recarga del coche como pide su fabricante.",
    ]);
    expect(textOf(guideOf(dossier))).toContain("mientras haya sol, no los toque");
  });

  it("reconoce cuándo se ha escrito que no hay protector de sobretensiones", () => {
    const surge = (value: string) => surgeProtector(change((dossier) => void (dossier.board.surge = value)));
    for (const none of ["", "No", "no se instala", "Sin protección", "Ninguna", "-", "N/A"]) expect(surge(none), none).toBe("");
    for (const some of ["Tipo 2, In 20 kA", "Combinado tipo 1 + 2", "Normalizado tipo 2"]) expect(surge(some), some).toBe(some);
  });
});
