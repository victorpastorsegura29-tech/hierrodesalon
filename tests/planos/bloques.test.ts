// La biblioteca de bloques gratis: cada bloque se lee siempre como lo que es,
// en cualquier capa y en cualquier unidad, y un plano dibujado solo con ellos
// se mide igual de bien que con los nombres de siempre.

import { describe, expect, it } from "vitest";
import {
  blockSvg,
  findLibraryBlock,
  LIBRARY_BLOCKS,
  LIBRARY_LAYERS,
  LIBRARY_UNITS,
  libraryDxf,
  libraryDxfBytes,
  type LibraryUnit,
} from "@/lib/planos/bloques";
import { classifySymbol } from "@/lib/planos/clasificar";
import { decodeDxfBytes, parseDxf } from "@/lib/planos/dxf";
import type { DrawItem, Drawing } from "@/lib/planos/escribir-dxf";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { analyzePlan } from "@/lib/planos/analizar";
import { generateBuilding, type SymbolNames } from "@/lib/planos/generador-edificio";
import { generatePlan, NAMING_STYLES, type NamingStyle, type SpecKind } from "@/lib/planos/generador";
import { EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import { classifyBuildingSymbol, classifyTelecomSymbol, isEmergencySymbol } from "@/lib/planos/simbolos-edificio";
import { checkAnalysis } from "./comprobar";
import { checkBuilding } from "./comprobar-edificio";
import { randomPlanSpec } from "./aleatorio";
import { randomBuilding } from "./edificio-aleatorio";

/** Capas en las que alguien podría colocar los bloques (también las «equivocadas»). */
const LAYERS = ["0", LIBRARY_LAYERS.electricidad, LIBRARY_LAYERS.teleco, LIBRARY_LAYERS.edificio, "ELECTRICIDAD", "TELECOMUNICACIONES", "ALUMBRADO", "E-FUERZA", "MUROS", "CAPA SIN NOMBRE"];

describe("biblioteca de bloques: cada bloque se reconoce", () => {
  it("los nombres no se repiten y no llevan código de circuito", () => {
    const names = LIBRARY_BLOCKS.map((block) => block.name);
    expect(new Set(names).size).toBe(names.length);
    // Un «C2» en el nombre mandaría sobre el circuito que decide la herramienta.
    for (const name of names) expect(name).not.toMatch(/(^|_)C\d/);
  });

  for (const block of LIBRARY_BLOCKS) {
    it(block.name, () => {
      for (const layer of LAYERS) {
        const match = classifySymbol(block.name, layer);
        const meaning = block.meaning;
        if ("point" in meaning) {
          expect(match?.kind, `${block.name} en ${layer}`).toBe(meaning.point);
          expect(classifyBuildingSymbol(block.name, layer)).toBeNull();
          expect(isEmergencySymbol(block.name, layer), `${block.name} en ${layer}`).toBe(meaning.emergency === true);
        } else if ("telecom" in meaning) {
          expect(match?.kind, `${block.name} en ${layer}`).toBe("telecom");
          const telecom = classifyTelecomSymbol(block.name, layer);
          if (meaning.telecom === "pau") expect(telecom).toEqual({ kind: "pau" });
          else expect(telecom).toEqual({ kind: "outlet", services: meaning.services });
        } else {
          // Los de edificio no son puntos de la vivienda, en ninguna capa.
          expect(match, `${block.name} en ${layer}`).toBeNull();
          expect(classifyBuildingSymbol(block.name, layer)).toBe(meaning.building);
        }
      }
    });
  }

  it("se reconocen con el prefijo de una referencia externa o en minúsculas", () => {
    expect(findLibraryBlock("PLANTA_BAJA|IC_ELEC_BASE_16A")?.name).toBe("IC_ELEC_BASE_16A");
    expect(findLibraryBlock("plano$0$ic_elec_punto_luz")?.name).toBe("IC_ELEC_PUNTO_LUZ");
    expect(findLibraryBlock("IC-TEL-TOMA-RTV")?.name).toBe("IC_TEL_TOMA_RTV");
    expect(findLibraryBlock("ENCHUFE")).toBeUndefined();
    expect(classifySymbol("Proyecto|ic_elec_toma_termo", "0")?.kind).toBe("washer");
  });

  it("en una capa de mobiliario sigue sin contar (es un dibujo de mueble)", () => {
    expect(classifySymbol("IC_ELEC_BASE_16A", "MOBILIARIO")).toBeNull();
  });
});

describe("biblioteca de bloques: el archivo DXF", () => {
  for (const unit of Object.keys(LIBRARY_UNITS) as LibraryUnit[]) {
    it(`en ${LIBRARY_UNITS[unit].name} se abre con todos los bloques a su escala`, () => {
      const document = parseDxf(libraryDxf(unit));
      // R12: lo abre cualquier CAD; no guarda las unidades (van en el nombre del archivo).
      expect(document.version).toBe("AC1009");
      for (const block of LIBRARY_BLOCKS) {
        const read = document.blocks.get(block.name);
        expect(read, block.name).toBeDefined();
        expect(read!.entities.length).toBeGreaterThan(0);
      }
      // El punto de luz mide 24 cm de diámetro en cualquier unidad.
      const light = document.blocks.get("IC_ELEC_PUNTO_LUZ")!.entities.find((entity) => entity.type === "CIRCLE");
      expect(light && "radius" in light ? light.radius : 0).toBeCloseTo(0.12 * LIBRARY_UNITS[unit].perMeter, 6);
      // La hoja de leyenda inserta cada bloque una vez.
      const inserts = document.entities.filter((entity) => entity.type === "INSERT");
      expect(inserts).toHaveLength(LIBRARY_BLOCKS.length);
    });
  }

  it("el archivo de la biblioteca, abierto en la medición, no se toma por un plano", () => {
    const analysis = analyzePlan(libraryDxf("mm"));
    expect(analysis.rooms).toHaveLength(0);
  }, 120_000);

  it("cada bloque tiene vista previa", () => {
    for (const block of LIBRARY_BLOCKS) {
      const svg = blockSvg(block);
      expect(svg.paths.length, block.name).toBe(block.items.length);
      expect(svg.box.width, block.name).toBeGreaterThan(0.05);
      expect(svg.box.height, block.name).toBeGreaterThan(0.05);
      // Los de pared nacen en la cara del muro y van hacia la estancia.
      if (block.mount === "pared") {
        expect(svg.box.y + svg.box.height, block.name).toBeCloseTo(0, 6);
      }
      for (const path of svg.paths) expect(path).not.toMatch(/NaN|Infinity/);
    }
  });
});

// ---------------------------------------------------------------------------
// Planos dibujados con la biblioteca
// ---------------------------------------------------------------------------

const LIBRARY_POINT_BLOCKS: Record<SpecKind, string> = {
  panel: "IC_ELEC_CUADRO_GENERAL",
  light: "IC_ELEC_PUNTO_LUZ",
  switch: "IC_ELEC_INTERRUPTOR",
  socket: "IC_ELEC_BASE_16A",
  cooker: "IC_ELEC_TOMA_COCINA_HORNO",
  washer: "IC_ELEC_TOMA_LAVADORA",
  dryer: "IC_ELEC_TOMA_SECADORA",
  heating: "IC_ELEC_TOMA_CALEFACCION",
  airConditioning: "IC_ELEC_TOMA_AIRE_ACONDICIONADO",
  telecom: "IC_TEL_TOMA_RTV",
};

const LIBRARY_SYMBOLS: SymbolNames = {
  layer: LIBRARY_LAYERS.teleco,
  emergencyLayer: LIBRARY_LAYERS.electricidad,
  names: {
    emergency: "IC_ELEC_EMERGENCIA",
    pau: "IC_TEL_PAU",
    data: "IC_TEL_TOMA_RJ45",
    rtv: "IC_TEL_TOMA_RTV",
    tba: "IC_TEL_TOMA_TBA",
    fiber: "IC_TEL_TOMA_FIBRA",
    configurable: "IC_TEL_TOMA_CONFIGURABLE",
    meters: "IC_EDIF_CONTADORES",
    cgp: "IC_EDIF_CGP",
    riti: "IC_EDIF_RITI",
    rits: "IC_EDIF_RITS",
    ritu: "IC_EDIF_RITU",
  },
};

/** Nombres de la biblioteca sobre un estilo de capas existente; los puntos, en la capa que se diga. */
function libraryNaming(base: NamingStyle, pointLayer: string | null): NamingStyle {
  const points = { ...base.layers.points };
  if (pointLayer !== null) for (const kind of Object.keys(points) as SpecKind[]) points[kind] = pointLayer;
  return { ...base, id: `biblioteca-${base.id}`, layers: { ...base.layers, points }, blocks: { ...LIBRARY_POINT_BLOCKS }, attributes: undefined };
}

/** Cambia el dibujo de los bloques de la biblioteca por el de verdad, a la escala del plano. */
function withLibraryDrawings(drawing: Drawing, perMeter: number): Drawing {
  const scale = (item: DrawItem): DrawItem => {
    const p = (point: { x: number; y: number }) => ({ x: point.x * perMeter, y: point.y * perMeter });
    switch (item.type) {
      case "line":
        return { ...item, a: p(item.a), b: p(item.b) };
      case "polyline":
        return { ...item, points: item.points.map((vertex) => ({ ...vertex, ...p(vertex) })) };
      case "arc":
      case "circle":
        return { ...item, center: p(item.center), radius: item.radius * perMeter };
      default:
        return item;
    }
  };
  return {
    ...drawing,
    blocks: drawing.blocks.map((block) => {
      const library = findLibraryBlock(block.name);
      return library ? { ...block, items: library.items.map(scale) } : block;
    }),
  };
}

const PER_METER = { mm: 1000, cm: 100, m: 1 } as const;

describe("planos dibujados con la biblioteca", () => {
  // Capa de los puntos: la del estilo, la capa 0 y la que propone la biblioteca.
  const pointLayers: Array<string | null> = [null, "0", LIBRARY_LAYERS.electricidad];

  for (const example of EXAMPLE_PLANS) {
    pointLayers.forEach((pointLayer) => {
      it(`${example.name}, puntos en la capa ${pointLayer ?? "del estilo"}`, () => {
        const spec = { ...example.spec, naming: libraryNaming(example.spec.naming, pointLayer) };
        const generated = generatePlan(spec);
        const drawing = withLibraryDrawings(generated.drawing, PER_METER[spec.unit]);
        const dxf = writeDxf(drawing);
        const result = checkAnalysis(spec, { ...generated, drawing }, analyzePlan(dxf), dxf);
        expect(result.problems).toEqual([]);
        expect(result.analysis.points.every((point) => point.block === null || findLibraryBlock(point.block))).toBe(true);
      });
    });
  }

  it("planos al azar (semillas 1 a 60, normales y difíciles)", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      for (const hard of [false, true]) {
        const base = randomPlanSpec(seed, { hard });
        const naming = libraryNaming(base.naming, seed % 3 === 0 ? "0" : seed % 3 === 1 ? LIBRARY_LAYERS.electricidad : null);
        const spec = { ...base, naming };
        const generated = generatePlan(spec);
        const drawing = withLibraryDrawings(generated.drawing, PER_METER[spec.unit]);
        const dxf = writeDxf(drawing);
        const result = checkAnalysis(spec, { ...generated, drawing }, analyzePlan(dxf), dxf);
        if (result.problems.length > 0) failures.push(`${hard ? "difícil" : "normal"} ${seed}: ${result.problems.slice(0, 3).join(" | ")}`);
      }
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it("edificios al azar con los símbolos de edificio y de teleco de la biblioteca (semillas 1 a 12)", () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const original = randomBuilding(seed);
      const layout = { ...original.layout, naming: libraryNaming(original.layout.naming, null), symbols: LIBRARY_SYMBOLS };
      const generated = generateBuilding(layout);
      const files = generated.files.map((file) => ({ ...file, drawing: withLibraryDrawings(file.drawing, PER_METER[layout.unit]) }));
      const result = checkBuilding({ ...original, layout, generated: { ...generated, files } });
      if (result.problems.length > 0) failures.push(`${seed}: ${result.problems.slice(0, 3).join(" | ")}`);
    }
    expect(failures).toEqual([]);
  }, 600_000);
});

// Que la biblioteca no toque el resto: un estilo de los de siempre sigue igual.
it("los estilos de nombres de siempre no usan bloques de la biblioteca", () => {
  for (const style of NAMING_STYLES) for (const name of Object.values(style.blocks)) expect(findLibraryBlock(name)).toBeUndefined();
});

it("el archivo de la biblioteca va en Windows-1252 y los acentos se leen bien", () => {
  const source = libraryDxf("cm");
  expect(source).toMatch(/^[\x09\x0a\x0d\x20-\x7e\xa0-\xff]*$/);
  expect(source).toContain("ANSI_1252");
  const bytes = libraryDxfBytes("cm");
  expect(bytes.length).toBe(source.length);
  // Como lo abriría alguien que suba este mismo archivo a la medición.
  const texts = parseDxf(decodeDxfBytes(bytes)).entities.filter((entity) => entity.type === "TEXT").map((entity) => ("text" in entity ? entity.text : ""));
  expect(texts).toContain("Toma de calefacción eléctrica");
  expect(texts).toContain("Toma doble de datos (2 × RJ45)");
});
