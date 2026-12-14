// Deja en dibujos.json los planos que luego escribe generar.py con ezdxf.
// No comprueba nada: solo hace falta ejecutarlo si se cambian los planos de prueba.
//   EXPORTAR=1 npx vitest run tests/planos/fixtures/exportar.test.ts

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { generatePlan } from "@/lib/planos/generador";
import { randomPlanSpec } from "../aleatorio";
import { FIXTURES } from "./lista";

it.runIf(process.env.EXPORTAR === "1")("exporta los dibujos para ezdxf", () => {
  const plans = FIXTURES.map((fixture) => ({
    file: fixture.file,
    version: fixture.version,
    mirrorArcs: fixture.mirrorArcs ?? false,
    drawing: generatePlan(randomPlanSpec(fixture.seed, { naming: fixture.naming, wallM: fixture.wallM })).drawing,
  }));
  writeFileSync(fileURLToPath(new URL("./dibujos.json", import.meta.url)), JSON.stringify(plans));
});

it.skipIf(process.env.EXPORTAR === "1")("(exportación desactivada: ver el comentario de arriba)", () => {});
