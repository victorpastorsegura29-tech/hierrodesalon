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

  it("diferenciales de una vivienda: el C13 va aparte y partir el C4 no pide otro (ITC-BT-25, apdo. 2.3.2 y nota 8 de la tabla 1)", () => {
    const html = render("cuadro-electrico-vivienda-que-lleva");
    const text = decode(html);
    expect(text).toContain("Con 9 circuitos y además el C13 hacen falta 2 para los 9 y otro para el C13: 3 en total");
    expect(text).toContain("El C4 partido cuenta como un solo circuito");
    const table = rows(html);
    const counts = table.slice(table.findIndex((row) => row[0] === "Circuitos") + 1);
    expect(counts).toEqual([["5", "1"], ["7", "2"], ["10", "2"], ["12", "3"]]);
    for (const slug of ["cuadro-electrico-vivienda-que-lleva", "circuitos-vivienda-electrificacion-basica-elevada"]) {
      expect(guideTexts[slug].faqs!.find((faq) => faq.question.startsWith("¿Cuántos diferenciales"))!.answer, slug).toMatch(/C13.* no entra en la cuenta/);
    }
  });

  it("ICT paso a paso: plazos, límites y medidas son los del reglamento y de su orden", () => {
    const html = render("como-se-hace-una-ict-paso-a-paso");
    const text = decode(html);
    // Papeles: RD 346/2011, art. 8.5, y Orden ITC/1644/2011, art. 6.
    expect(text).toContain("Tienen 30 días para contestar");
    expect(text).toContain("se presenta en 15 días naturales desde su firma");
    expect(text).toContain("sube o baja más de un 12 %");
    expect(text).toContain("más del 3 % del ancho de banda");
    expect(text).toContain("Edificios o conjuntos de más de 20 viviendas.");
    expect(text).toContain("un seguro de 300.000 € por siniestro");
    expect(text).toContain("son el A y el F;");
    // Montaje: RD 346/2011, anexos I y III.
    expect(text).toContain("400 × 400 × 600 mm como mínimo hasta 20 PAU, 600 × 600 × 800 mm hasta 100 y 800 × 700 × 820 mm con más");
    expect(text).toContain("A cada usuario le llegan 2 cables");
    expect(text).toContain("se cierran con una carga de 75 Ω");
    expect(text).toContain("alambre de acero galvanizado de 2 mm o cuerda plástica de 5 mm, que sobresalga 200 mm");
    // Anexo II, 6.1.1, y anexo III, 6.2.1: con cables dentro, la guía no puede ser metálica.
    expect(text).toContain("El de acero vale solo para los tubos vacíos: en los que ya llevan cables, el hilo guía no puede ser metálico.");
    // Medidas: la tabla, fila a fila.
    const measures = new Map(rows(html).map((cells) => [cells[0], cells[1]]));
    expect(measures.get("Nivel de TDT")).toBe("47 a 70 dBµV");
    expect(measures.get("Portadora/ruido de TDT")).toBe("25 dB o más");
    expect(measures.get("MER de TDT")).toBe("21 dB o más");
    expect(measures.get("MER de TDT en DVB-T2")).toBe("22 dB o más");
    expect(measures.get("Nivel de radio FM")).toBe("40 a 70 dBµV");
    expect(measures.get("Nivel de radio DAB")).toBe("30 a 70 dBµV");
    expect(measures.get("Atenuación de la fibra")).toBe("2 dB o menos");
    expect(text).toContain("se recomienda que no pase de 1,55 dB");
    expect(measures.get("Resistencia de tierra")).toBe("10 Ω o menos");
  });

  it("toma de tierra: con más picas baja la resistencia y se usa el terreno más desfavorable", () => {
    const row = rows(render("toma-de-tierra-vivienda-ohmios-picas")).find((cells) => cells[0].startsWith("Margas y arcillas compactas"))!;
    // 200 Ω·m, picas de 2 m: 200 / 2 / número de picas
    expect(row.slice(1).map(number)).toEqual([100, 50, 25, 16.7]);
  });
});
