import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { guideTexts } from "@/content/guias/textos";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { VOLTAGE_DROP_LIMITS } from "@/lib/normativa/rebt";

const decode = (html: string) => html.replace(/<[^>]+>/g, "");
const rows = (html: string) =>
  [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((row) => [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => decode(cell[1])));
const render = (slug: string) => {
  const { Content } = guideTexts[slug];
  return renderToStaticMarkup(createElement(Content));
};
const number = (text: string) => Number(text.replace(/[^\d,]/g, "").replace(",", "."));

describe("cifras de las guías", () => {
  it("sección según la potencia: cada casilla de vivienda cumple el 3 % con la intensidad del automático", () => {
    const table = rows(render("seccion-de-cable-segun-potencia"));
    const lengths = table[0].slice(3).map((head) => number(head));
    const firstTable = table.slice(1, table.findIndex((row) => row[0] === "Circuito"));
    expect(firstTable.length).toBeGreaterThan(5);
    for (const [power, , breaker, ...sections] of firstTable) {
      sections.forEach((section, index) => {
        const drop = calculateVoltageDrop({
          lineType: "singlePhase",
          load: { kind: "current", currentA: number(breaker), powerFactor: 1 },
          lengthM: lengths[index],
          sectionMm2: number(section.replace("mm²", "")),
          material: "copper",
          insulation: "PVC",
          stretch: "dwelling",
        });
        expect(drop.dropPercent, `${power} a ${lengths[index]} m`).toBeLessThanOrEqual(VOLTAGE_DROP_LIMITS.dwelling.percent + 1e-6);
      });
    }
  });

  it("toma de tierra: con más picas baja la resistencia y se usa el terreno más desfavorable", () => {
    const row = rows(render("toma-de-tierra-vivienda-ohmios-picas")).find((cells) => cells[0].startsWith("Margas y arcillas compactas"))!;
    // 200 Ω·m, picas de 2 m: 200 / 2 / número de picas
    expect(row.slice(1).map(number)).toEqual([100, 50, 25, 16.7]);
  });
});
