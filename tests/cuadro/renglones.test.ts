// Rótulos en renglones: dónde se parten para que quepan debajo de su salida.

import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { setupOf } from "@/lib/cuadro/diseno";
import { captionWidth, syllables, wrapCaption } from "@/lib/cuadro/renglones";

describe("sílabas", () => {
  it.each([
    ["lavadora", "la-va-do-ra"],
    ["lavavajillas", "la-va-va-ji-llas"],
    ["acondicionado", "a-con-di-cio-na-do"],
    ["alumbrado", "a-lum-bra-do"],
    ["emergencia", "e-mer-gen-cia"],
    ["electrodomésticos", "e-lec-tro-do-més-ti-cos"],
    ["carro", "ca-rro"],
    ["luz", "luz"],
    ["C10", "C10"],
  ])("%s", (word, split) => {
    expect(syllables(word).join("-")).toBe(split);
  });
});

describe("renglones", () => {
  it("si cabe en uno, se queda en uno", () => {
    expect(wrapCaption("Horno", 60, 3)).toEqual(["Horno"]);
    expect(wrapCaption("  Horno  ", 60, 3)).toEqual(["Horno"]);
    expect(wrapCaption("", 60, 3)).toEqual([]);
  });

  it("parte por los espacios antes que con un guion", () => {
    expect(wrapCaption("Tomas de uso general", 56, 3)).toEqual(["Tomas", "de uso", "general"]);
    expect(wrapCaption("Cocina y horno", 48, 3)).toEqual(["Cocina", "y horno"]);
  });

  it("parte por sílabas la palabra que no cabe, con tres letras como poco a cada lado", () => {
    const lines = wrapCaption("Climatización", 46, 3);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("").replaceAll("-", "")).toBe("Climatización");
    for (const line of lines) expect(line.replace("-", "").length).toBeGreaterThanOrEqual(3);
    for (const line of lines.slice(0, -1)) expect(line.endsWith("-")).toBe(true);
  });

  it("lo que no cabe acaba en puntos suspensivos, sin pasar del ancho", () => {
    const lines = wrapCaption("Alumbrado de emergencia de la planta baja y del almacén del fondo", 50, 3);
    expect(lines).toHaveLength(3);
    expect(lines[2].endsWith("…")).toBe(true);
    for (const line of lines) expect(captionWidth(line)).toBeLessThanOrEqual(50.01);
  });

  it("los usos de todas las plantillas salen enteros y caben en su columna", () => {
    for (const template of TEMPLATES)
      for (const { use } of setupOf(template.build()).circuits)
        for (const width of [46, 50, 58]) {
          const lines = wrapCaption(use, width, width < 50 ? 4 : 3);
          expect(lines.some((line) => line.endsWith("…")), `${use} en ${width}`).toBe(false);
          for (const line of lines) expect(captionWidth(line), `«${line}» de «${use}» en ${width}`).toBeLessThanOrEqual(width * 1.14 + 0.01);
        }
  });
});
