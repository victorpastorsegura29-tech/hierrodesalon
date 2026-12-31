// Croquis del trazado: del plano al impreso de cada comunidad o a su hoja
// aparte. Se mira que esté donde toca, que diga lo mismo que el resto de la
// memoria y que no se salga ni se pise, con pisos tipo, casas de dos plantas,
// un edificio y viviendas al azar.

import { describe, expect, it } from "vitest";
import { dossierFromPlan } from "@/lib/documentos/desde-plano";
import { buildDocuments, memoryFiles, REGIONS } from "@/lib/documentos/documentos";
import { exampleDossier, parseDossier } from "@/lib/documentos/expediente";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import { P7 as ASTURIAS } from "@/lib/documentos/modelos/asturias/casillas";
import { P7 as CANARIAS } from "@/lib/documentos/modelos/canarias/casillas";
import { P2 as LA_MANCHA } from "@/lib/documentos/modelos/castilla-la-mancha/casillas";
import { buildSketchSheets, dossierSketches, sketchDifferences, sketchInField } from "@/lib/documentos/modelos/croquis";
import { P7 as EXTREMADURA } from "@/lib/documentos/modelos/extremadura/casillas";
import { P5 as GALICIA } from "@/lib/documentos/modelos/galicia/casillas";
import { SKETCH_BOX as LA_RIOJA } from "@/lib/documentos/modelos/la-rioja/casillas";
import { P6 as MURCIA } from "@/lib/documentos/modelos/murcia/casillas";
import { MTD_VALENCIA_FIELDS } from "@/lib/documentos/modelos/valencia/mtd-campos";
import type { DocFile, FormField, PageItem, TextItem } from "@/lib/documentos/pagina";
import type { Dossier, RegionCode } from "@/lib/documentos/tipos";
import { drawingToDxf } from "@/lib/planos/dibujo/a-dxf";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { placeDoors, placeWindows } from "@/lib/planos/dibujo/puertas";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { exportableUnits, extractUnit, type PlanExtract } from "@/lib/planos/extracto";
import { countNumbers, fitUnitSketches, MAX_UNIT_SKETCHES, readUnitSketches, writeUnitSketches, type PlanSketch } from "@/lib/planos/lamina/boceto";
import { sketchesOfUnit } from "@/lib/planos/lamina/de-medicion";
import { overallDimensions, roomSize } from "@/lib/planos/lamina/medidas";
import { randomDrawing } from "../dibujo/aleatorio";
import { randomBuilding } from "../planos/edificio-aleatorio";
import { fileProblems, placed } from "./repasar-hojas";

const NOW = new Date("2026-12-24T10:00:00Z");
const DATE = "2026-12-24";

/** Impresos con sitio para el croquis entero, y su recuadro. */
const IN_FORM: Partial<Record<RegionCode, FormField>> = {
  canarias: CANARIAS.layout,
  galicia: GALICIA.layout,
  "castilla-la-mancha": LA_MANCHA.layout,
  asturias: ASTURIAS.sketch,
  "la-rioja": LA_RIOJA,
  murcia: MURCIA.plan,
  extremadura: EXTREMADURA.layout,
};
const FORMS = Object.entries(IN_FORM) as Array<[RegionCode, FormField]>;

interface Case {
  extract: PlanExtract;
  sketches: PlanSketch[];
}

function caseOf(building: BuildingAnalysis, drawing: PlanDrawing | null, unit = 0): Case {
  const units = exportableUnits(building);
  const { key } = units[Math.min(unit, units.length - 1)];
  return { extract: extractUnit(building, key, NOW)!, sketches: sketchesOfUnit(building, key, drawing) };
}

const drawnCase = (drawing: PlanDrawing): Case => caseOf(analyzeBuilding([{ name: "plano.dxf", source: drawingToDxf(drawing) }]), drawing);

/** Expediente de la vivienda de ejemplo con ese plano dentro. */
const dossierOf = ({ extract, sketches }: Case, region: RegionCode = "general"): Dossier => ({ ...dossierFromPlan(extract, { ...exampleDossier("dwelling", DATE), layoutNote: "" }, { sketches }).dossier, region });

const template = (id: string): PlanDrawing => {
  const found = DRAWING_TEMPLATES.find((item) => item.id === id)!;
  return placeMissing(drawingFromTemplate(found, found.id, found.name, NOW), { extras: new Set(["telecom"] as const) });
};

const house = (seed: number): Case =>
  caseOf(analyzeBuilding(randomBuilding(seed, { kind: "house" }).generated.files.map((file) => ({ name: file.name, source: writeDxf(file.drawing) }))), null);

const flat = drawnCase(template("piso-2"));
const twoFloors = house(3);
const premises = caseOf(analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]), null);

const textsOf = (items: ReadonlyArray<PageItem>): string[] => items.flatMap((item) => (item.kind === "text" ? [item.text] : []));
const fileTexts = (file: DocFile): string[] => file.pages.flatMap((page) => textsOf(page.items));

/** Lo que se sale de una casilla: letras y trazos (con 1,5 puntos de margen, el grosor de una línea). */
function outsideField(items: ReadonlyArray<PageItem>, field: FormField): string[] {
  const [x0, y0, x1, y1] = [field.x - 1.5, field.y - 1.5, field.x + field.w + 1.5, field.y + field.h + 1.5];
  const bad = (left: number, top: number, right: number, bottom: number): boolean => !(left >= x0 && top >= y0 && right <= x1 && bottom <= y1);
  return items.flatMap((item) => {
    if (item.kind === "text") {
      const spot = placed(item);
      return bad(spot.x1, spot.y1, spot.x2, spot.y2) ? [`texto «${item.text}»`] : [];
    }
    if (item.kind === "line") return bad(Math.min(item.x1, item.x2), Math.min(item.y1, item.y2), Math.max(item.x1, item.x2), Math.max(item.y1, item.y2)) ? ["línea"] : [];
    if (item.kind === "circle") return bad(item.cx - item.r, item.cy - item.r, item.cx + item.r, item.cy + item.r) ? ["círculo"] : [];
    if (item.kind === "polyline") {
      const xs = item.points.filter((_, index) => index % 2 === 0);
      const ys = item.points.filter((_, index) => index % 2 === 1);
      return bad(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)) ? ["línea quebrada"] : [];
    }
    return bad(item.x, item.y, item.x + item.w, item.y + item.h) ? [item.kind] : [];
  });
}

describe("del plano al expediente", () => {
  it("trae el dibujo, lo dice y lo quita cuando el plano es otro", () => {
    const { dossier, filled } = dossierFromPlan(flat.extract, exampleDossier("dwelling", DATE), { sketches: flat.sketches });
    expect(dossier.sketches).toHaveLength(1);
    expect(filled.some((line) => line.startsWith("Croquis del trazado"))).toBe(true);
    // El mismo plano otra vez, sin dibujo (el dispositivo no lo pudo guardar): se queda el que había
    expect(dossierFromPlan(flat.extract, dossier).dossier.sketches).toEqual(dossier.sketches);
    // Otro plano sin dibujo: el anterior ya no vale
    const other = dossierFromPlan({ ...flat.extract, createdAt: "2026-12-25T09:00:00.000Z" }, dossier);
    expect(other.dossier.sketches).toEqual([]);
    expect(other.filled.some((line) => line.startsWith("Croquis"))).toBe(false);
  });

  it("se guarda en el borrador, y uno antiguo o con el dibujo roto se abre igual", () => {
    const dossier = dossierOf(flat);
    expect(parseDossier(JSON.stringify(dossier))).toEqual(dossier);
    const { sketches, ...old } = dossier;
    expect(sketches).toHaveLength(1);
    expect(parseDossier(JSON.stringify(old))).toEqual({ ...dossier, sketches: [] });
    expect(parseDossier(JSON.stringify({ ...dossier, sketches: [{ version: 9 }] }))).toEqual({ ...dossier, sketches: [] });
  });

  it("no cambia de qué obra es el expediente: descargarlo otra vez no gasta otro documento", () => {
    const dossier = dossierOf(flat);
    expect(dossierIdentity(dossier)).toBe(dossierIdentity({ ...dossier, sketches: [] }));
    const example = exampleDossier("dwelling");
    expect(isExampleDossier({ ...example, sketches: flat.sketches })).toBe(isExampleDossier(example));
  });

  it("pasa de una página a otra con el resumen de su plano, y con otro no", () => {
    const raw = writeUnitSketches(flat.extract.createdAt, flat.sketches);
    expect(readUnitSketches(raw, flat.extract.createdAt)).toEqual(flat.sketches);
    expect(readUnitSketches(raw, "2026-12-25T09:00:00.000Z")).toEqual([]);
    for (const broken of [null, "", "{}", "no es json", JSON.stringify({ createdAt: flat.extract.createdAt, sketches: [{}] })]) expect(readUnitSketches(broken, flat.extract.createdAt)).toEqual([]);
  });

  it("ocupa poco: cabe en el expediente aunque la casa tenga muchas plantas", () => {
    const heavy = Array.from({ length: 9 }, () => ({ ...flat.sketches[0], walls: Array.from({ length: 3000 }, (_, index) => [index, 0, index + 40, 900]) }));
    const kept = fitUnitSketches(heavy);
    expect(kept).toHaveLength(MAX_UNIT_SKETCHES);
    expect(kept.reduce((sum, sketch) => sum + countNumbers(sketch), 0)).toBeLessThanOrEqual(12_000);
    expect(JSON.stringify(flat.sketches).length).toBeLessThan(20_000);
  });
});

describe("el croquis dice lo mismo que la memoria", () => {
  it("si se cambia una sección, un automático o un nombre, la leyenda cambia con él", () => {
    const dossier = dossierOf(flat);
    const kitchen = dossier.circuits.find((circuit) => circuit.code === "C2")!;
    Object.assign(kitchen, { name: "Enchufes de la casa", sectionMm2: 4, protectionA: 20, conduitMm: 25 });
    const drawn = dossierSketches(dossier)[0].circuits.find((circuit) => circuit.id === "C2")!;
    expect(drawn).toMatchObject({ name: "Enchufes de la casa", sectionMm2: 4, breakerA: 20, conduitMm: 25 });
    const words = fileTexts(buildSketchSheets(dossier)!);
    expect(words).toContain("Enchufes de la casa");
    expect(words.some((word) => word.startsWith("20 A · 4 mm² · tubo Ø 25"))).toBe(true);
  });

  it("no lleva las tomas de telecomunicaciones, que son de otro reglamento", () => {
    expect(flat.sketches[0].points.some((point) => point.block.startsWith("IC_TEL_"))).toBe(true);
    const words = fileTexts(buildSketchSheets(dossierOf(flat))!);
    expect(words.some((word) => /RJ45|televisión|coaxial|fibra/i.test(word))).toBe(false);
  });

  it("avisa de los circuitos que están en un papel y no en el otro", () => {
    const dossier = dossierOf(flat);
    expect(sketchDifferences(dossier)).toEqual({ missing: [], extra: [] });
    const c3 = dossier.circuits.find((circuit) => circuit.code === "C3")!;
    const changed = { ...dossier, circuits: [...dossier.circuits.filter((circuit) => circuit !== c3), { ...c3, id: "otro", code: "C9", name: "Aire acondicionado" }] };
    expect(sketchDifferences(changed)).toEqual({ missing: ["C9"], extra: ["C3"] });
    const codes = buildDocuments(changed).notes.map((note) => note.code);
    expect(codes).toContain("sketch-missing");
    expect(codes).toContain("sketch-extra");
    expect(buildDocuments(dossier).notes.some((note) => note.code === "sketch-missing" || note.code === "sketch-extra")).toBe(false);
  });
});

describe("medidas del croquis", () => {
  it("cada estancia rectangular del plano dibujado mide lo que se dibujó", () => {
    const { rooms } = DRAWING_TEMPLATES.find((item) => item.id === "piso-2")!;
    const [sketch] = flat.sketches;
    expect(sketch.rooms).toHaveLength(rooms.length);
    for (const { box } of rooms) {
      const [w, h] = [Math.round(box[2] * 1000), Math.round(box[3] * 1000)];
      expect(sketch.rooms.some((room) => {
        const size = roomSize(sketch, room);
        return size !== null && Math.abs(size[0] - w) <= 1 && Math.abs(size[1] - h) <= 1;
      }), `${w} × ${h}`).toBe(true);
    }
    // Por fuera, con sus muros: de 8,1 m útiles de ancho a 8,6
    const [wide] = overallDimensions(sketch);
    expect(Math.hypot(wide.b.x - wide.a.x, wide.b.y - wide.a.y)).toBeCloseTo(8600, -1);
  });

  it("de una estancia en L no se inventa un ancho: se dice su superficie", () => {
    const [sketch] = flat.sketches;
    const room = { name: "Salón", areaM2: 12, open: false, outline: [0, 0, 4000, 0, 4000, 2000, 2000, 2000, 2000, 4000, 0, 4000] };
    expect(roomSize(sketch, room)).toBeNull();
    // Una esquina de más en mitad de una pared no la hace menos rectangular
    expect(roomSize(sketch, { ...room, outline: [0, 0, 2000, 0, 4000, 0, 4000, 3000, 0, 3000] })).toEqual([4000, 3000]);
  });

  it("en un plano que ya venía dibujado se mide entre las líneas de sus muros", () => {
    const { sketches } = caseOf(analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]), null);
    const sizes = sketches[0].rooms.map((room) => ({ room, size: roomSize(sketches[0], room) }));
    const known = sizes.filter((item) => item.size !== null);
    expect(known.length).toBeGreaterThanOrEqual(4);
    // La superficie medida en la cuadrícula y la de las dos medidas cuadran
    for (const { room, size } of known) expect((size![0] * size![1]) / 1e6 / room.areaM2, room.name).toBeGreaterThan(0.94);
    for (const { room, size } of known) expect((size![0] * size![1]) / 1e6 / room.areaM2, room.name).toBeLessThan(1.08);
    // Sin muros macizos no se sabe dónde acaban por fuera
    expect(overallDimensions(sketches[0])).toEqual([]);
  });
});

describe("en los impresos", () => {
  it.each(REGIONS.map((region) => [region.name, region.code] as const))("%s: va en el impreso o en hoja adjunta, y nada se pisa", (_, region) => {
    for (const plan of [flat, twoFloors]) {
      const dossier = dossierOf(plan, region);
      const set = buildDocuments(dossier);
      const whole = IN_FORM[region] !== undefined;
      expect(set.sketch!.pages).toHaveLength(plan.sketches.length);
      if (plan === flat) expect(set.sketchInForm).toBe(whole);
      // Si no está entero en el impreso, va detrás del unifilar; si lo está, no se repite
      const files = memoryFiles(set);
      expect(files.includes(set.sketch!)).toBe(!set.sketchInForm);
      expect(files[0]).toBe(set.mtd);
      if (!set.sketchInForm) expect(files.indexOf(set.sketch!)).toBe(files.indexOf(set.unifilar) + 1);
      expect(fileProblems("memoria", set.mtd)).toEqual([]);
      expect(fileProblems("croquis", set.sketch!)).toEqual([]);
      // Ningún aviso dice que falte el dibujo
      expect(set.notes.filter((note) => /croquis[^.]*(solo van? tus? notas?|los pones tú)/.test(note.message) && !/situación|emplazamiento/.test(note.message))).toEqual([]);
    }
  });

  it.each(REGIONS.map((region) => [region.name, region.code] as const))("%s: sin plano, todo sigue como estaba", (_, region) => {
    const set = buildDocuments({ ...exampleDossier("dwelling", DATE), region });
    expect(set.sketch).toBeNull();
    expect(set.sketchInForm).toBe(false);
    expect(memoryFiles(set)).toEqual([set.mtd, set.unifilar, set.calculations]);
    expect(set.notes.some((note) => note.code.startsWith("sketch"))).toBe(false);
    expect(fileProblems("memoria", set.mtd)).toEqual([]);
  });

  it.each(FORMS)("%s: el dibujo queda dentro de su recuadro, con escala, medidas y leyenda", (region, field) => {
    const dossier = dossierOf(flat, region);
    const { items, whole, partial, note } = sketchInField(dossier, field, "Trazado: por el techo.");
    expect({ whole, partial }).toEqual({ whole: true, partial: false });
    expect(outsideField(items, field)).toEqual([]);
    expect(note.y + note.h).toBeLessThan(field.y + field.h / 4);
    const words = textsOf(items);
    expect(words.some((word) => /^Escala 1:\d+ en A4$/.test(word))).toBe(true);
    for (const expected of ["Cocina", "Salón", "2,60 × 3,70 m", "8,60", "MECANISMOS", "CIRCUITOS Y TRAZADO"]) expect(words, expected).toContain(expected);
    for (const circuit of dossier.circuits) expect(words).toContain(circuit.code);
    // Y está de verdad en la hoja del impreso
    const page = buildDocuments(dossier).mtd.pages.find((candidate) => textsOf(candidate.items).includes("2,60 × 3,70 m"));
    expect(page).toBeDefined();
  });

  it("casa de dos plantas: cada planta con su nombre y la leyenda una sola vez", () => {
    const { items } = sketchInField(dossierOf(twoFloors, "canarias"), CANARIAS.layout, "");
    const words = textsOf(items);
    for (const { floor } of twoFloors.sketches) expect(words).toContain(floor);
    expect(words.filter((word) => word === "CIRCUITOS Y TRAZADO")).toHaveLength(1);
    expect(outsideField(items, CANARIAS.layout)).toEqual([]);
  });

  it("si no cabe entero, el impreso lo dice y la hoja aparte se adjunta", () => {
    const many: Case = { ...twoFloors, sketches: Array.from({ length: 6 }, (_, index) => ({ ...twoFloors.sketches[index % 2], floor: `Planta ${index}` })) };
    const set = buildDocuments(dossierOf(many, "castilla-la-mancha"));
    expect(set.sketchInForm).toBe(false);
    expect(memoryFiles(set)).toContain(set.sketch);
    expect(set.sketch!.pages).toHaveLength(6);
    expect(set.notes.some((note) => note.code === "sketch-sheet")).toBe(true);
    expect(fileProblems("memoria", set.mtd)).toEqual([]);
  });

  it("Comunitat Valenciana: en su recuadro, dónde está el cuadro; la planta entera, en hoja adjunta", () => {
    const set = buildDocuments(dossierOf(flat, "valencia"));
    const field = MTD_VALENCIA_FIELDS.H_CT1 as FormField;
    const inside = set.mtd.pages[field.page - 1].items.filter((item): item is TextItem => item.kind === "text" && item.x >= field.x && item.x <= field.x + field.w && item.y >= field.y && item.y <= field.y + field.h);
    const words = textsOf(inside);
    expect(words).toContain("Cuadro general");
    expect(words).toContain("Recibidor");
    expect(set.sketchInForm).toBe(false);
    expect(memoryFiles(set)).toContain(set.sketch);
  });
});

describe("la hoja aparte", () => {
  it("lleva cajetín con el titular, la obra, la empresa, la escala y la nota del trazado", () => {
    const dossier = dossierOf(flat);
    dossier.layoutNote = "Cuadro en el recibidor y tubos por el falso techo.";
    const file = buildSketchSheets(dossier)!;
    expect(file.fileName).toBe("croquis-del-trazado");
    const words = fileTexts(file).join(" ");
    for (const expected of ["Croquis del trazado", dossier.holder.name, "Calle de la Prueba", dossier.installer.company.split(",")[0], "24/12/2026", "Anexo a la memoria técnica de diseño", "Cuadro en el recibidor", "OBSERVACIONES", "1:75 (A4)"]) expect(words, expected).toContain(expected);
  });

  it("vale también para una unidad de un edificio", () => {
    const set = buildDocuments(dossierOf(premises));
    expect(set.sketch).not.toBeNull();
    expect(fileProblems("croquis", set.sketch!)).toEqual([]);
  });
});

describe("viviendas al azar en todos los recuadros", () => {
  const from = Number(process.env.CROQUIS_DESDE ?? 1);
  const until = Number(process.env.CROQUIS_HASTA ?? from + 7);

  const problemsOf = (plan: Case, name: string): string[] =>
    FORMS.flatMap(([region, field]) => {
      const dossier = dossierOf(plan, region);
      const set = buildDocuments(dossier);
      return [...outsideField(sketchInField(dossier, field, dossier.layoutNote).items, field).map((problem) => `fuera del recuadro: ${problem}`), ...fileProblems("memoria", set.mtd), ...fileProblems("croquis", set.sketch!)]
        .slice(0, 5)
        .map((problem) => `${name}, ${region}: ${problem}`);
    });

  it("dibujadas aquí", { timeout: 600_000 }, () => {
    const problems: string[] = [];
    for (let seed = from; seed <= until; seed++) {
      problems.push(...problemsOf(drawnCase(placeMissing(placeWindows(placeDoors(randomDrawing(seed))), { extras: new Set(["airConditioning"] as const) })), `vivienda ${seed}`));
    }
    expect(problems).toEqual([]);
  });

  it("casas con varias plantas traídas de un DXF", { timeout: 600_000 }, () => {
    const problems: string[] = [];
    for (let seed = from; seed <= Math.min(until, from + 3); seed++) problems.push(...problemsOf(house(seed), `casa ${seed}`));
    expect(problems).toEqual([]);
  });
});
