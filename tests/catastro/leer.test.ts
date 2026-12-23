import { describe, expect, it } from "vitest";
import { readStreets, readTowns, readUnits, unitAddress, wholeBuilding, type CadastralUnit } from "@/lib/catastro/leer";
import { BLOCK, FLAT, HOUSE, MALFORMED, NO_NUMBER, NO_PROPERTY, NO_STREET, NO_TOWN, PUBLIC_BUILDING, RUSTIC, STREETS_ALCALA, TOWNS_SEU } from "./datos/respuestas";

function unitsOf(answer: unknown): CadastralUnit[] {
  const read = readUnits(answer);
  if (!read.ok) throw new Error(`no se ha leído: ${read.code}`);
  return read.value;
}

describe("respuestas del Catastro", () => {
  it("una casa: referencia, dirección, superficie y reparto", () => {
    const [unit, ...others] = unitsOf(HOUSE);
    expect(others).toEqual([]);
    expect(unit).toEqual({
      reference: "9872023VH5797S0001WX",
      rustic: false,
      street: { type: "CL", name: "GLORIA" },
      number: "51",
      plot: "",
      interior: "",
      postalCode: "13730",
      town: "SANTA CRUZ DE MUDELA",
      province: "Ciudad Real",
      use: "Residencial",
      builtM2: 308,
      sharedM2: null,
      parts: [
        { name: "vivienda", m2: 109 },
        { name: "almacén", m2: 187 },
        { name: "otros usos", m2: 12 },
      ],
      year: 1980,
    });
    expect(unitAddress(unit)).toBe("Calle Gloria, 51");
  });

  it("un edificio buscado por la dirección, con las tildes de quien la escribe", () => {
    const [unit] = unitsOf(PUBLIC_BUILDING);
    expect(unit.reference).toBe("0945401VK4704F0001RE");
    expect(unitAddress(unit)).toBe("Calle Alcala, 42");
    expect(unitAddress(unit, { street: "de Alcalá", streetType: "Calle" })).toBe("Calle de Alcalá, 42");
  });

  it("una finca rústica: polígono, parcela y paraje", () => {
    const [unit] = unitsOf(RUSTIC);
    expect(unit).toMatchObject({ reference: "13077A018000390000MS", rustic: true, number: "", postalCode: "13730", province: "Ciudad Real", builtM2: 161, year: 1990 });
    expect(unitAddress(unit)).toBe("Polígono 18, parcela 39, El Tiradero");
  });

  it("un bloque: la lista de pisos y el edificio entero", () => {
    const units = unitsOf(BLOCK);
    expect(units.map((unit) => unit.interior)).toEqual(["esc. 1, planta baja, pta. B", "esc. 1, sótano 1, pta. 3", "esc. 1, planta 7, pta. DR"]);
    expect(unitAddress(units[2])).toBe("Calle Inventada, 100, esc. 1, planta 7, pta. DR");
    expect(units[2]).toMatchObject({ use: "Residencial", builtM2: 67, sharedM2: null, parts: [] });
    const whole = wholeBuilding(units);
    expect(whole).toMatchObject({ reference: "1234567AB1234C", interior: "", use: "", builtM2: null });
    expect(unitAddress(whole!)).toBe("Calle Inventada, 100");
    expect(wholeBuilding(units.slice(0, 1))).toBeNull();
    expect(wholeBuilding([units[0], { ...units[1], reference: "7654321AB1234C0002XX" }])).toBeNull();
  });

  it("un piso: las zonas comunes van aparte", () => {
    expect(unitsOf(FLAT)[0]).toMatchObject({ builtM2: 67, sharedM2: 7, parts: [{ name: "vivienda", m2: 60 }] });
  });

  it("las vías y los municipios", () => {
    expect(readStreets(STREETS_ALCALA)).toMatchObject({ ok: true, value: expect.arrayContaining([{ type: "CL", name: "ALCALA" }, { type: "AV", name: "NICETO ALCALA ZAMORA" }]) });
    expect(readTowns(TOWNS_SEU)).toEqual({ ok: true, value: ["LA SEU D'URGELL"] });
  });

  it("los errores llegan con HTTP 200 y en dos formas", () => {
    expect(readStreets(NO_TOWN)).toMatchObject({ ok: false, code: "22" });
    expect(readStreets(NO_STREET)).toMatchObject({ ok: false, code: "10" });
    expect(readUnits(NO_NUMBER)).toMatchObject({ ok: false, code: "43" });
    expect(readUnits(NO_PROPERTY)).toMatchObject({ ok: false, code: "5" });
    expect(readUnits(MALFORMED)).toMatchObject({ ok: false, code: "4" });
  });

  it("no se rompe con respuestas raras", () => {
    for (const odd of [null, undefined, "", [], {}, { a: 1 }, { a: { control: {} } }, { a: { bico: { bi: { idbi: { rc: { pc1: "1" } } } } } }, { a: { lrcdnp: { rcdnp: [null, 3, {}] } } }]) {
      expect(readUnits(odd)).toEqual({ ok: false, code: "", message: "" });
      expect(readStreets(odd).ok).toBe(false);
      expect(readTowns(odd).ok).toBe(false);
    }
  });
});
