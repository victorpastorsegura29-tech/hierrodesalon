import { describe, expect, it } from "vitest";
import { savedLineOptions, savedLineQuery } from "@/lib/enlaces/linea-guardada";

const query = savedLineQuery({ lineType: "singlePhase", lengthM: 25, sectionMm2: 2.5, stretch: "dwelling" }, { amp: "16", cos: "0,9", mat: "copper", ais: "XLPE" });

describe("volver a abrir una línea con todos sus datos", () => {
  it("desde el historial", () => {
    expect(savedLineOptions(new URLSearchParams(query))).toMatchObject({ current: "16", factor: "0,9", insulation: "XLPE", length: "25", section: "2,5" });
  });

  it("desde un informe PDF, también de los ya emitidos", () => {
    const params = new URLSearchParams(query);
    params.set("de", "informe PDF");
    expect(savedLineOptions(new URLSearchParams(params.toString()))).toEqual(savedLineOptions(new URLSearchParams(query)));
  });

  it("lo que viene de otra calculadora no trae esos datos", () => {
    const params = new URLSearchParams(query);
    params.set("de", "circuitos de vivienda");
    expect(savedLineOptions(params)).toBeUndefined();
  });
});
