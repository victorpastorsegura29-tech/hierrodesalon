import { describe, expect, it } from "vitest";
import { matchesSearch, searchCalculators, searchTerms } from "@/lib/calculadoras";

describe("Buscador por oficio", () => {
  it.each([
    ["automático", "E2"], ["L.G.A.", "E1"], ["ICP", "E4"], ["potencia contratada", "E4"],
    ["motor", "E3"], ["aire acondicionado", "E5"], ["termo", "E5"], ["vitrocerámica", "E5"],
    ["ascensor", "E4"], ["local", "E4"], ["cable 2,5 mm²", "E2"], ["cable 2.5mm2", "E2"],
    ["fibra", "T2"], ["factura", "E9"], ["caida tension", "E1"], ["ITC-BT-19", "E2"],
  ])("%s encuentra %s", (query, code) => {
    expect(searchCalculators(query).some(entry => entry.code === code && entry.available)).toBe(true);
  });

  it("distingue códigos completos de fragmentos", () => {
    expect(searchCalculators("C.I.E.").map(entry => entry.code)).toEqual(["E12"]);
    expect(matchesSearch("superficie recientes", searchTerms("cie"))).toBe(false);
    expect(matchesSearch("cuadro Icc", searchTerms("I.C.C."))).toBe(true);
    expect(searchCalculators("C1").map(entry => entry.code)).toEqual(["E5"]);
    expect(searchCalculators("cable 2,5 inventado")).toHaveLength(0);
  });
});
