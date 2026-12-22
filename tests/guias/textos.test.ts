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
});
