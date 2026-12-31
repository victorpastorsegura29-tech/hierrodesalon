// Expedientes al azar por los diecinueve modelos: nada puede reventar, ni
// salirse de la hoja, ni quedar escrito encima de otra cosa. Para una pasada
// larga: EXPEDIENTES_DESDE=1 EXPEDIENTES_HASTA=400 npx vitest run tests/documentos/expedientes-aleatorios.test.ts

import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments, REGIONS } from "@/lib/documentos/documentos";
import type { DocPage, TextItem } from "@/lib/documentos/pagina";
import { drawUnifilar, splitUnifilarGroups, unifilarCapacity, unifilarGroups } from "@/lib/documentos/unifilar";
import { randomDossier } from "./aleatorio";
import { fileProblems, pageProblems, placed } from "./repasar-hojas";

const from = Number(process.env.EXPEDIENTES_DESDE ?? 1);
const until = Number(process.env.EXPEDIENTES_HASTA ?? from + 5);

describe("expedientes al azar por todos los impresos", () => {
  it.each(REGIONS.map((region) => [region.name, region.code] as const))("%s", (_, region) => {
    const problems: string[] = [];
    for (let seed = from; seed <= until; seed++) {
      const dossier = randomDossier(seed, region);
      const set = buildDocuments(dossier);
      const own = [
        ...fileProblems("memoria", set.mtd),
        ...fileProblems("unifilar", set.unifilar),
        ...fileProblems("cálculos", set.calculations),
        ...fileProblems("certificado", set.certificate),
        ...fileProblems("instrucciones", set.instructions()),
      ];
      problems.push(...own.slice(0, 6).map((problem) => `semilla ${seed}: ${problem}`));
    }
    expect(problems).toEqual([]);
  }, 600_000);
});

describe("el esquema unifilar no se sale de su recuadro", () => {
  it.each([
    { width: 280, height: 190, compact: true },
    { width: 520, height: 260, compact: true },
    { width: 420, height: 420, compact: false },
    { width: 520, height: 600, compact: false },
  ])("$width × $height, reducido: $compact", ({ width, height, compact }) => {
    const box = { x: 40, y: 60, width, height };
    const problems: string[] = [];
    for (let seed = from; seed <= Math.max(until, from + 40); seed++) {
      const dossier = randomDossier(seed, "general");
      const result = calculateDossier(dossier);
      splitUnifilarGroups(unifilarGroups(dossier), unifilarCapacity(width)).forEach((groups, sheet) => {
        const items = drawUnifilar(dossier, result, box, { compact, groups, continuation: sheet > 0 });
        const page: DocPage = { label: "recuadro", width: 1000, height: 1000, items };
        problems.push(...pageProblems(page).map((problem) => `semilla ${seed}: ${problem}`));
        for (const { item, x1, x2 } of items.filter((item): item is TextItem => item.kind === "text").map(placed)) {
          if (x1 < box.x - 1 || x2 > box.x + box.width + 1) problems.push(`semilla ${seed}: se sale «${item.text}» (${x1.toFixed(0)} a ${x2.toFixed(0)})`);
          // El calibre y la sensibilidad de los diferenciales se leen enteros
          if (/^(2P|4P|Sin|Solo|\d|tipo)(?!.*mm²).*…$/.test(item.text) && !item.vertical) problems.push(`semilla ${seed}: cortado «${item.text}»`);
        }
      });
    }
    expect(problems.slice(0, 12)).toEqual([]);
  }, 60_000);
});
