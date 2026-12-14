// Lectura de DXF «de verdad»: los mismos planos de prueba, pero escritos por
// ezdxf (otro programa, ver fixtures/generar.py) con la estructura completa
// de cada versión del formato, de R12 a R2018. Así el lector no se examina
// solo con archivos escritos por nuestro propio código.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { decodeDxfBytes, parseDxf } from "@/lib/planos/dxf";
import { generatePlan } from "@/lib/planos/generador";
import { randomPlanSpec } from "./aleatorio";
import { checkAnalysis } from "./comprobar";
import { FIXTURES } from "./fixtures/lista";

function read(file: string): string {
  const bytes = readFileSync(fileURLToPath(new URL(`./fixtures/${file}`, import.meta.url)));
  return decodeDxfBytes(new Uint8Array(bytes));
}

describe("planos escritos con ezdxf", () => {
  it.each(FIXTURES)("$file ($version)", (fixture) => {
    const spec = randomPlanSpec(fixture.seed, { naming: fixture.naming, wallM: fixture.wallM });
    const generated = generatePlan(spec);
    const analysis = analyzePlan(read(fixture.file));
    // El formato R12 no guarda la unidad del dibujo: ahí siempre hay que deducirla.
    const declareUnit = fixture.version === "R12" ? false : spec.declareUnit;
    const result = checkAnalysis({ ...spec, declareUnit }, generated, analysis);
    expect(result.problems).toEqual([]);
    expect(analysis.circuits.length).toBeGreaterThan(0);
  });

  it("los nombres con acentos se leen bien en las dos codificaciones", () => {
    // R2007 guarda el texto en UTF-8; R2000, en la página de códigos de Windows.
    for (const file of ["con-acentos-r2007.dxf", "con-acentos-r2000.dxf"]) {
      const document = parseDxf(read(file));
      expect([...document.layers.keys()], file).toContain("Tabiquería");
      expect([...document.blocks.keys()], file).toContain("Cuadro eléctrico");
    }
  });

  it("ezdxf escribe cosas que nuestro escritor no: se leen sin tropezar", () => {
    const document = parseDxf(read("por-atributos-r2018.dxf"));
    // Los bloques del espacio modelo y del espacio papel existen, pero están vacíos.
    expect(document.blocks.has("*Model_Space")).toBe(true);
    expect(document.blocks.get("*Model_Space")?.entities).toEqual([]);
    expect(document.version).toBe("AC1032");
  });
});
