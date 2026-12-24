// Lámina de «Guardar imagen»: que el pie quepa sea como sea el nombre del plano
// y los circuitos que lleve. El dibujo se comprueba en el navegador
// (`tests/navegador/probar-visor.cjs`).

import { describe, expect, it } from "vitest";
import { planTitle, wrapLegend } from "@/app/planos/visor/imagen";
import { clipText, wrapText } from "@/app/planos/visor/texto-lienzo";

/** Letra de ancho fijo: 7 píxeles por letra. */
const measure = (text: string) => text.length * 7;

describe("título de la imagen", () => {
  it("es el nombre del archivo, sin terminación y con espacios", () => {
    expect(planTitle([{ name: "piso-3-dormitorios.dxf" }])).toBe("Piso 3 dormitorios");
    expect(planTitle([{ name: "PLANTA_BAJA.DXF" }, { name: "planta_1.dxf" }])).toBe("PLANTA BAJA + Planta 1");
    // Con espacios, los guiones son de quien puso el nombre.
    expect(planTitle([{ name: "Reforma C/ Mayor 3 - 2ºB.pdf" }])).toBe("Reforma C/ Mayor 3 - 2ºB");
    expect(planTitle([])).toBe("Modelo de la instalación");
  });

  it("si es largo va en dos renglones y lo que sobra se corta", () => {
    expect(wrapText("Piso 3 dormitorios", 400, 2, measure)).toEqual(["Piso 3 dormitorios"]);
    expect(wrapText("Reforma de vivienda en la calle Mayor", 150, 2, measure)).toEqual(["Reforma de vivienda", "en la calle Mayor"]);
    const long = wrapText("Reforma integral de vivienda unifamiliar aislada en la calle Mayor", 150, 2, measure);
    expect(long).toHaveLength(2);
    expect(long[1].endsWith("…")).toBe(true);
    for (const line of long) expect(measure(line)).toBeLessThanOrEqual(150);
    // Una sola palabra más ancha que el renglón.
    expect(measure(wrapText("Reformaintegraldeviviendaunifamiliar", 100, 2, measure)[0])).toBeLessThanOrEqual(100);
  });

  it("un texto que cabe no se toca", () => {
    expect(clipText("Perspectiva", 200, measure)).toBe("Perspectiva");
    expect(clipText("Perspectiva", 50, measure)).toBe("Perspe…");
  });
});

describe("leyenda de la imagen", () => {
  const items = ["C1 Iluminación", "C2 Tomas de uso general y frigorífico", "C3 Cocina y horno", "C4 Lavadora, lavavajillas y termo eléctrico", "C5 Tomas de baño y cuarto de cocina"].map((label) => ({ label, color: "#000000" }));

  it("reparte los circuitos en filas sin salirse ni pisarse", () => {
    for (const width of [330, 520, 1100]) {
      const { items: placed, rows } = wrapLegend(items, width, measure);
      expect(placed.map((item) => item.label)).toEqual(items.map((item) => item.label));
      expect(rows).toBe(placed[placed.length - 1].row + 1);
      placed.forEach((item, i) => {
        const end = item.x + 14 + measure(item.label);
        expect(end).toBeLessThanOrEqual(width);
        const next = placed[i + 1];
        if (next && next.row === item.row) expect(next.x).toBeGreaterThan(end);
        else if (next) expect(next).toMatchObject({ x: 0, row: item.row + 1 });
      });
    }
  });

  it("sin circuitos no ocupa ninguna fila", () => {
    expect(wrapLegend([], 500, measure)).toEqual({ items: [], rows: 0 });
  });
});
