import { describe, expect, it } from "vitest";
import { fieldText } from "@/lib/documentos/pagina";
import { fitText, sanitizeText, textRuns, textWidth, truncateText, wrapText } from "@/lib/documentos/texto";

// La vista previa y el PDF miden con estas funciones: si fallan, los textos se
// salen de su casilla o se cortan en sitios distintos en cada uno.

describe("medida de textos (métricas de Helvetica y Symbol)", () => {
  it("ancho con Helvetica normal y negrita", () => {
    // H 722 + o 556 + l 222 + a 556 = 2.056 milésimas
    expect(textWidth("Hola", 10)).toBeCloseTo(20.56, 6);
    // H 722 + o 611 + l 278 + a 556 = 2.167 milésimas
    expect(textWidth("Hola", 10, "bold")).toBeCloseTo(21.67, 6);
    expect(textWidth("", 10)).toBe(0);
  });

  it("las letras griegas y los signos matemáticos van con Symbol", () => {
    const runs = textRuns("ΔU ≤ 3 %", 10);
    expect(runs.map((run) => [run.text, run.symbol])).toEqual([
      ["Δ", true],
      ["U ", false],
      ["≤", true],
      [" 3 %", false],
    ]);
    const total = runs.reduce((sum, run) => sum + run.width, 0);
    expect(total).toBeCloseTo(textWidth("ΔU ≤ 3 %", 10), 6);
  });

  it("deja el texto en una línea y con caracteres que existen en las fuentes", () => {
    expect(sanitizeText("Línea 1\nLínea 2")).toBe("Línea 1 Línea 2");
    // Signo de ohmio → omega; emoji → «?»
    expect(sanitizeText("18 Ω 😀")).toBe("18 Ω ?");
    expect(sanitizeText("2×2,5 mm² − IΔn")).toBe("2×2,5 mm² - IΔn");
    expect(sanitizeText("Pça. Ñandú · València")).toBe("Pça. Ñandú · València");
  });
});

describe("corte de líneas", () => {
  const sample = "Cuadro general en el recibidor, a 1,6 m del suelo. Canalizaciones empotradas en tabiques y falso techo.";

  it("ninguna línea pasa del ancho y no se pierde ninguna palabra", () => {
    for (const width of [40, 80, 150, 300]) {
      const lines = wrapText(sample, width, 8);
      for (const line of lines) expect(textWidth(line, 8)).toBeLessThanOrEqual(width + 1e-6);
      // A 40 puntos alguna palabra no cabe entera y se parte: se compara sin espacios
      expect(lines.join("").replaceAll(" ", "")).toBe(sample.replaceAll(" ", ""));
      if (width >= 150) expect(lines.join(" ")).toBe(sample);
    }
  });

  it("respeta los saltos de línea del usuario", () => {
    expect(wrapText("Primera\nSegunda", 500, 8)).toEqual(["Primera", "Segunda"]);
  });

  it("parte las palabras más anchas que la línea", () => {
    const lines = wrapText("ES07Z1-K(AS)ES07Z1-K(AS)", 30, 10);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(textWidth(line, 10)).toBeLessThanOrEqual(30 + 1e-6);
    expect(lines.join("")).toBe("ES07Z1-K(AS)ES07Z1-K(AS)");
  });

  it("recorta con puntos suspensivos", () => {
    const cut = truncateText(sample, 60, 8);
    expect(cut.endsWith("…")).toBe(true);
    expect(textWidth(cut, 8)).toBeLessThanOrEqual(60);
    expect(truncateText("Corto", 60, 8)).toBe("Corto");
  });
});

describe("encaje en una casilla", () => {
  it("si cabe, se queda con la letra de la casilla", () => {
    expect(fitText("María Ejemplo García", { width: 200, height: 12 }, { size: 9 })).toEqual({ lines: ["María Ejemplo García"], size: 9, truncated: false });
  });

  it("si no cabe, baja la letra hasta que quepa", () => {
    const text = "Instalaciones Eléctricas Ejemplo, S.L.";
    const fitted = fitText(text, { width: 120, height: 12 }, { size: 9, minSize: 5 });
    expect(fitted.truncated).toBe(false);
    expect(fitted.size).toBeLessThan(9);
    expect(textWidth(text, fitted.size)).toBeLessThanOrEqual(120);
  });

  it("si no cabe ni con la letra mínima, recorta y lo dice", () => {
    const fitted = fitText("Un texto larguísimo que de ninguna manera cabe en una casilla tan estrecha", { width: 50, height: 10 }, { size: 9, minSize: 6 });
    expect(fitted.truncated).toBe(true);
    expect(fitted.size).toBe(6);
    expect(fitted.lines[0].endsWith("…")).toBe(true);
  });

  it("en casillas de varias líneas reparte el texto en las que quepan", () => {
    const text = "Edificio de viviendas con acceso por la calle de la Prueba, portal 1. Vivienda en la segunda planta, puerta A.";
    const fitted = fitText(text, { width: 200, height: 40 }, { size: 9, multiline: true });
    expect(fitted.truncated).toBe(false);
    expect(fitted.lines.length).toBeGreaterThan(1);
    expect(fitted.lines.length * fitted.size * 1.15).toBeLessThanOrEqual(40 + 1e-6);
    const tooLong = fitText(text.repeat(6), { width: 200, height: 20 }, { size: 9, minSize: 6, multiline: true });
    expect(tooLong.truncated).toBe(true);
    expect(tooLong.lines.length).toBeLessThanOrEqual(Math.floor(20 / (6 * 1.15)));
  });
});

describe("texto en una casilla del impreso", () => {
  // Casilla «Deriv. individual» de los conductores en la memoria de Navarra: 29 × 13 puntos
  const narrow = { page: 1, x: 0, y: 0, w: 29.06, h: 13.04, kind: "text" as const, size: 9 };

  it("no parte una cifra en dos líneas: «2×10+T10» va entero, más pequeño", () => {
    const drawn = fieldText(narrow, "2×10+T10", { size: 7 });
    expect(drawn.items.map((item) => (item.kind === "text" ? item.text : ""))).toEqual(["2×10+T10"]);
    expect(drawn.truncated).toBe(false);
  });

  it("sí parte por un espacio si así se lee mejor", () => {
    const drawn = fieldText({ ...narrow, w: 40 }, "Dos picas de cobre", { size: 7 });
    expect(drawn.items.length).toBe(2);
    expect(drawn.items.map((item) => (item.kind === "text" ? item.text : "")).join(" ")).toBe("Dos picas de cobre");
  });
});
