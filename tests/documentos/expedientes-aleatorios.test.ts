// Expedientes al azar por los dieciséis modelos: nada puede reventar, ni
// salirse de la hoja, ni quedar escrito encima de otra cosa. Para una pasada
// larga: EXPEDIENTES_DESDE=1 EXPEDIENTES_HASTA=400 npx vitest run tests/documentos/expedientes-aleatorios.test.ts

import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments, REGIONS } from "@/lib/documentos/documentos";
import type { DocFile, DocPage, TextItem } from "@/lib/documentos/pagina";
import { textWidth } from "@/lib/documentos/texto";
import { drawUnifilar, splitUnifilarGroups, unifilarCapacity, unifilarGroups } from "@/lib/documentos/unifilar";
import { randomDossier } from "./aleatorio";

const from = Number(process.env.EXPEDIENTES_DESDE ?? 1);
const until = Number(process.env.EXPEDIENTES_HASTA ?? from + 5);

interface Placed {
  item: TextItem;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/** Hueco que ocupa de verdad un renglón: de la altura de las mayúsculas a la línea base. */
function placed(item: TextItem): Placed {
  const width = textWidth(item.text, item.size, item.font ?? "regular");
  const start = item.align === "center" ? width / 2 : item.align === "right" ? width : 0;
  const cap = item.size * 0.7;
  if (item.vertical) return { item, x1: item.x - cap, x2: item.x, y1: item.y - width + start, y2: item.y + start };
  return { item, x1: item.x - start, x2: item.x - start + width, y1: item.y - cap, y2: item.y };
}

function pageProblems(page: DocPage): string[] {
  const problems: string[] = [];
  const texts = page.items.filter((item): item is TextItem => item.kind === "text" && item.text.trim() !== "").map(placed);
  for (const { item, x1, x2, y1, y2 } of texts) {
    if (/undefined|\bNaN\b|\bnull\b|Infinity|\[object/.test(item.text)) problems.push(`escribe «${item.text}»`);
    if (!Number.isFinite(x1 + x2 + y1 + y2)) problems.push(`sin sitio: «${item.text}»`);
    if (x1 < 0 || y1 < 0 || x2 > page.width + 0.5 || y2 > page.height) problems.push(`fuera de la hoja: «${item.text}» (${x1.toFixed(0)} a ${x2.toFixed(0)}, ${y2.toFixed(0)})`);
  }
  for (let a = 0; a < texts.length; a++) {
    for (let b = a + 1; b < texts.length; b++) {
      const wide = Math.min(texts[a].x2, texts[b].x2) - Math.max(texts[a].x1, texts[b].x1);
      const tall = Math.min(texts[a].y2, texts[b].y2) - Math.max(texts[a].y1, texts[b].y1);
      if (wide > 1 && tall > 1) problems.push(`«${texts[a].item.text}» encima de «${texts[b].item.text}» (${wide.toFixed(1)} × ${tall.toFixed(1)})`);
    }
  }
  return problems;
}

function fileProblems(name: string, file: DocFile): string[] {
  return file.pages.flatMap((page, index) => pageProblems(page).map((problem) => `${name}, hoja ${index + 1} (${page.label}): ${problem}`));
}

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
