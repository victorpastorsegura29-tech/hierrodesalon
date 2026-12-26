import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { guides } from "@/content/guias/guias";
import { guideTexts } from "@/content/guias/textos";

describe("textos de las guías", () => {
  it("cada guía de la lista tiene su texto y cada texto, su guía", () => {
    expect(Object.keys(guideTexts).sort()).toEqual(guides.map((guide) => guide.slug).sort());
  });

  it("títulos de menos de 60 letras con « | InstalaCalc» y descripciones de 160 como mucho", () => {
    for (const guide of guides) {
      expect(`${guide.metaTitle} | InstalaCalc`.length, guide.slug).toBeLessThanOrEqual(60);
      expect(guide.description.length, guide.slug).toBeLessThanOrEqual(160);
    }
  });

  it("el índice de una guía lleva, en orden, a todos sus apartados y con sus mismos títulos", () => {
    const withIndex: string[] = [];
    for (const guide of guides) {
      const html = renderToStaticMarkup(createElement(guideTexts[guide.slug].Content));
      const nav = html.match(/<nav aria-label="En esta guía"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      if (nav === undefined) continue;
      withIndex.push(guide.slug);
      const links = [...nav.matchAll(/<a href="#([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((match) => ({ id: match[1], title: match[2] }));
      const headings = [...html.matchAll(/<h2 id="([^"]+)"[^>]*>([^<]+)<\/h2>/g)].map((match) => ({ id: match[1], title: match[2] }));
      expect(links.length, guide.slug).toBeGreaterThan(2);
      expect(links, guide.slug).toEqual(headings);
      // Ningún apartado se queda fuera del índice, ni dos comparten identificador.
      expect(html.match(/<h2[ >]/g), guide.slug).toHaveLength(headings.length);
      expect(new Set(links.map((link) => link.id)).size, guide.slug).toBe(links.length);
    }
    // La de la ICT, que es la más larga, lo lleva.
    expect(withIndex).toContain("como-se-hace-una-ict-paso-a-paso");
  });
});
