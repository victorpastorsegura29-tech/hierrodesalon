import { describe, expect, it } from "vitest";
import { circuitColor } from "@/app/planos/colores";
import { contrastRatio, countSymbols, SYMBOL_INDEX, SYMBOL_KEYS, SYMBOL_SLOTS, SYMBOLS, symbolLayers, symbolOfOutlet, symbolOfPoint, symbolPaths } from "@/app/planos/simbolos-mecanismos";
import { POINT_KIND_NAMES, type PointKind } from "@/lib/planos/clasificar";
import { PREMISES_CIRCUITS } from "@/lib/planos/parametros";

describe("símbolos de los mecanismos", () => {
  it("cada tipo de punto que se cablea tiene su símbolo, y los que no se cablean no", () => {
    for (const kind of Object.keys(POINT_KIND_NAMES) as PointKind[]) {
      const symbol = symbolOfPoint(kind);
      if (kind === "ignored") expect(symbol).toBeNull();
      else expect(symbol && SYMBOLS[symbol]).toBeTruthy();
    }
  });

  it("un enchufe de baño o cocina lleva el símbolo de los enchufes de baño y cocina", () => {
    expect(symbolOfPoint("socket", true)).toBe("wetSocket");
    expect(symbolOfPoint("socket", false)).toBe("socket");
    expect(symbolOfPoint("light", true)).toBe("light");
  });

  it("caben en la imagen del 3D y cada uno tiene su sitio", () => {
    expect(SYMBOL_KEYS.length).toBeLessThanOrEqual(SYMBOL_SLOTS);
    expect(new Set(Object.values(SYMBOL_INDEX)).size).toBe(SYMBOL_KEYS.length);
  });

  it("no hay dos símbolos iguales (forma, color y dibujo)", () => {
    const seen = new Map<string, string>();
    for (const key of SYMBOL_KEYS) {
      const spec = SYMBOLS[key];
      const paths = symbolPaths(key, 0, 0, 10);
      const signature = `${spec.shape}|${spec.fill}|${paths.stroke}|${paths.fill}`;
      expect(seen.get(signature), `${key} es igual que ${seen.get(signature)}`).toBeUndefined();
      seen.set(signature, key);
    }
  });

  it("el dibujo contrasta con el fondo (4,5:1 o más)", () => {
    for (const key of SYMBOL_KEYS) {
      const spec = SYMBOLS[key];
      expect(contrastRatio(spec.ink, spec.fill), key).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("cada símbolo tiene dibujo y nombres", () => {
    for (const key of SYMBOL_KEYS) {
      const spec = SYMBOLS[key];
      const paths = symbolPaths(key, 0, 0, 1);
      expect(paths.stroke.length + paths.fill.length, key).toBeGreaterThan(0);
      expect(spec.name.length, key).toBeGreaterThan(0);
      expect(spec.label.length, key).toBeGreaterThan(0);
    }
  });

  it("las tomas de teleco van por el servicio que llevan", () => {
    expect(symbolOfOutlet(["rtv", "data"])).toBe("telecomRtv");
    expect(symbolOfOutlet(["data"])).toBe("telecomData");
    expect(symbolOfOutlet(["tba"])).toBe("telecomTba");
    expect(symbolOfOutlet(["fiber"])).toBe("telecomFiber");
    expect(symbolOfOutlet(["configurable"])).toBe("telecomOther");
    expect(symbolOfOutlet([])).toBe("telecomOther");
  });

  it("cuenta por tipo en el orden de la leyenda", () => {
    expect(countSymbols(["socket", "light", null, "socket"])).toEqual([
      { symbol: "light", count: 1 },
      { symbol: "socket", count: 2 },
    ]);
  });

  it("agrupa los símbolos en pocas capas (una por tipo y por atenuado)", () => {
    const layers = symbolLayers(
      [
        { symbol: "light", x: 0, y: 0 },
        { symbol: "light", x: 1, y: 0 },
        { symbol: "socket", x: 2, y: 0, dim: true },
      ],
      0.2,
    );
    expect(layers.map((layer) => [layer.symbol, layer.dim])).toEqual([
      ["socket", true],
      ["light", false],
    ]);
  });
});

describe("colores de los circuitos", () => {
  it("los de vivienda no cambian", () => {
    expect(circuitColor("C1")).toBe("#e11d48");
    expect(circuitColor("C2")).toBe("#16a34a");
  });

  it("los de locales y oficinas toman el color de su familia", () => {
    for (const spec of Object.values(PREMISES_CIRCUITS)) {
      if (spec.prefix === "AE") continue;
      expect(circuitColor(`${spec.prefix}1`), spec.prefix).toBe(circuitColor(spec.basis));
    }
  });

  it("el alumbrado de emergencia se distingue del alumbrado", () => {
    expect(circuitColor("AE1")).not.toBe(circuitColor("A1"));
    expect(circuitColor("AE1")).not.toBe("#64748b");
  });

  it("varias líneas de la misma familia se distinguen entre sí", () => {
    const tones = ["A1", "A2", "A3", "A4", "A5"].map(circuitColor);
    expect(new Set(tones).size).toBe(tones.length);
    for (const tone of tones) expect(tone).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("un código escrito con algo más toma el color de su base", () => {
    expect(circuitColor("C2.1")).toBe(circuitColor("C2"));
    expect(circuitColor("XYZ")).toBe("#64748b");
  });
});
