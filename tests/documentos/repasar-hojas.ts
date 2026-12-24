// Repaso de una hoja terminada: que nada se salga, que no haya un texto encima de
// otro y que no se escriba un «undefined». Lo usan las pruebas de los impresos.

import type { DocFile, DocPage, TextItem } from "@/lib/documentos/pagina";
import { textWidth } from "@/lib/documentos/texto";

export interface Placed {
  item: TextItem;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

/** Hueco que ocupa de verdad un renglón: de la altura de las mayúsculas a la línea base. */
export function placed(item: TextItem): Placed {
  const width = textWidth(item.text, item.size, item.font ?? "regular");
  const start = item.align === "center" ? width / 2 : item.align === "right" ? width : 0;
  const cap = item.size * 0.7;
  if (item.vertical) return { item, x1: item.x - cap, x2: item.x, y1: item.y - width + start, y2: item.y + start };
  return { item, x1: item.x - start, x2: item.x - start + width, y1: item.y - cap, y2: item.y };
}

export function pageProblems(page: DocPage): string[] {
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

export function fileProblems(name: string, file: DocFile): string[] {
  return file.pages.flatMap((page, index) => pageProblems(page).map((problem) => `${name}, hoja ${index + 1} (${page.label}): ${problem}`));
}
