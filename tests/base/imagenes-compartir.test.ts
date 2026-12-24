import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { guideImagePath, guides } from "@/content/guias/guias";
import { calculatorPath, calculators } from "@/lib/calculadoras";

// Si falla: npx next build && node scripts/og/generar-og.cjs (ver el script).
const ROOT = path.resolve(__dirname, "../..");
const TOOLS = ["/planos", "/planos/dibujar", "/planos/bloques", "/documentos", "/presupuesto", "/cuadro", "/acta-pruebas", "/partes"];

describe("imagen al compartir de cada página", () => {
  it("cada calculadora publicada y cada herramienta tiene su opengraph-image.png con su texto alternativo", () => {
    const routes = [...calculators.filter((entry) => entry.available).map(calculatorPath), ...TOOLS];
    for (const route of routes) {
      const image = path.join(ROOT, "app", route, "opengraph-image.png");
      expect(existsSync(image), route).toBe(true);
      expect(existsSync(image.replace(/\.png$/, ".alt.txt")), route).toBe(true);
    }
  });

  it("cada guía tiene su imagen en public/og/guias", () => {
    for (const guide of guides) {
      expect(existsSync(path.join(ROOT, "public", guideImagePath(guide))), guide.slug).toBe(true);
    }
  });
});
