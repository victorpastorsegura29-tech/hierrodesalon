// El piso del expediente de ejemplo se guarda ya medido en
// lib/documentos/ejemplo-plano.json. Aquí se vuelve a dibujar y a medir y se
// mira que sea el mismo. Si ha cambiado a propósito algo del dibujo o de la
// medición, se rehace con:
//   REHACER_EJEMPLO=1 npx vitest run tests/documentos/ejemplo-plano.test.ts

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDocuments, memoryFiles, REGIONS } from "@/lib/documentos/documentos";
import { withExamplePlan, type ExamplePlan } from "@/lib/documentos/ejemplo-plano";
import { EXAMPLE_PLAN_DATE, exampleDossier, regionExample } from "@/lib/documentos/expediente";
import { isExampleDossier, keepsExampleSketch } from "@/lib/documentos/huella";
import { sketchDifferences } from "@/lib/documentos/modelos/croquis";
import { drawingToDxf } from "@/lib/planos/dibujo/a-dxf";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { exportableUnits, extractUnit } from "@/lib/planos/extracto";
import { fitUnitSketches } from "@/lib/planos/lamina/boceto";
import { sketchesOfUnit } from "@/lib/planos/lamina/de-medicion";
import { fileProblems } from "./repasar-hojas";

const FILE = join(process.cwd(), "lib", "documentos", "ejemplo-plano.json");
const DRAWN_AT = new Date(EXAMPLE_PLAN_DATE);

/** El piso tipo de 3 dormitorios con aire acondicionado y secadora, medido como cualquier plano. */
function measured(): ExamplePlan {
  const template = DRAWING_TEMPLATES.find((item) => item.id === "piso-3")!;
  const drawing = placeMissing(drawingFromTemplate(template, "ejemplo", "Piso de ejemplo", DRAWN_AT), { extras: new Set(["airConditioning", "dryer"] as const) });
  const building = analyzeBuilding([{ name: "Piso de ejemplo", source: drawingToDxf(drawing) }]);
  const [unit] = exportableUnits(building);
  return { extract: extractUnit(building, unit.key, DRAWN_AT)!, sketches: fitUnitSketches(sketchesOfUnit(building, unit.key, drawing)) };
}

describe("piso del expediente de ejemplo", () => {
  it("es el que sale al dibujarlo y medirlo ahora", () => {
    const now = JSON.stringify(measured());
    if (process.env.REHACER_EJEMPLO === "1") writeFileSync(FILE, `${now}\n`);
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(JSON.parse(now));
  });

  it.each(REGIONS.map((region) => [region.name, region.code] as const))("%s: la memoria sale con su croquis y todo cuadra", (_, region) => {
    const dossier = withExamplePlan(regionExample(region, "2026-12-24"));
    expect(sketchDifferences(dossier)).toEqual({ missing: [], extra: [] });
    const set = buildDocuments(dossier);
    expect(set.sketch).not.toBeNull();
    expect(set.result.checks.filter((check) => check.status === "no-cumple")).toEqual([]);
    expect(set.notes.filter((note) => note.code.startsWith("overflow"))).toEqual([]);
    expect(memoryFiles(set).flatMap((file) => fileProblems(file.title, file))).toEqual([]);
  });

  it("conserva el titular, la obra y las pruebas del ejemplo", () => {
    const base = exampleDossier("dwelling", "2026-12-24");
    const dossier = withExamplePlan(base);
    // Sigue siendo el ejemplo: descargarlo no gasta un documento
    expect(isExampleDossier(dossier)).toBe(true);
    expect(dossier.holder).toEqual(base.holder);
    expect(dossier.site.address).toBe(base.site.address);
    expect(dossier.verification).toEqual(base.verification);
    expect(dossier.circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C3", "C4", "C5", "C9", "C10"]);
  });

  it("si se aprovecha para una obra de verdad, avisa de que el dibujo no es el suyo", () => {
    const example = withExamplePlan(exampleDossier("dwelling", "2026-12-24"));
    const codes = (dossier: typeof example) => buildDocuments(dossier).notes.map((note) => note.code);
    expect(keepsExampleSketch(example)).toBe(false);
    expect(codes(example)).not.toContain("sketch-example");
    const own = { ...example, holder: { ...example.holder, name: "Ana Ruiz Gil", idNumber: "12345678Z" } };
    expect(keepsExampleSketch(own)).toBe(true);
    expect(codes(own)).toContain("sketch-example");
    expect(codes({ ...own, sketches: [] })).not.toContain("sketch-example");
  });
});
