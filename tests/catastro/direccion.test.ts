import { describe, expect, it } from "vitest";
import { CADASTRE_PROVINCES, FORAL_PROVINCES, interiorText, plain, readAddress, readableName, sameName, streetQuery, streetTypeName, titleCase } from "@/lib/catastro/direccion";
import { allProvinces } from "@/lib/documentos/codigo-postal";

describe("provincias del Catastro", () => {
  it("todas las de la web están, o son de las que tienen catastro propio", () => {
    expect(Object.keys(CADASTRE_PROVINCES)).toHaveLength(48);
    for (const province of allProvinces()) expect(Boolean(CADASTRE_PROVINCES[province.code]) !== Boolean(FORAL_PROVINCES[province.code]), province.name).toBe(true);
  });
});

describe("leer una dirección escrita a mano", () => {
  it.each([
    ["C/ Mayor, 3", "CL", "Mayor", "3"],
    ["c/Mayor 3", "CL", "Mayor", "3"],
    ["Calle de Alcalá, n.º 42, 3.º B", "CL", "de Alcalá", "42"],
    ["Calle Alcalá nº 42", "CL", "Alcalá", "42"],
    ["Avda. Constitución 12 bajo", "AV", "Constitución", "12"],
    ["Av. de la Constitución, 12 bis", "AV", "de la Constitución", "12"],
    ["Pza. 3 de Mayo, 5", "PZ", "3 de Mayo", "5"],
    ["Calle 3 de Mayo 5", "CL", "3 de Mayo", "5"],
    ["Calle Mayor 3, 2.º B", "CL", "Mayor", "3"],
    ["Calle Mayor 3 2ºB", "CL", "Mayor", "3"],
    ["Calle Mayor 12-14", "CL", "Mayor", "12"],
    ["Calle Mayor 12B", "CL", "Mayor", "12"],
    ["Gran Vía 28", null, "Gran Vía", "28"],
    ["Gran Vía, 28", null, "Gran Vía", "28"],
    ["Gran Vía de Colón, 28", "GV", "de Colón", "28"],
    ["Paseo de la Castellana, 100", "PS", "de la Castellana", "100"],
    ["Carrera de San Jerónimo, 36", "CR", "de San Jerónimo", "36"],
    ["Camino Viejo s/n", "CM", "Viejo", ""],
    ["Mayor 3", null, "Mayor", "3"],
    ["Calle Juan XXIII, 8", "CL", "Juan XXIII", "8"],
    ["", null, "", ""],
  ])("%s", (text, type, name, number) => {
    expect(readAddress(text)).toMatchObject({ type, name, number });
  });

  it("busca sin tildes ni artículos delante, con Ñ y Ç", () => {
    expect(streetQuery("de la Constitución")).toBe("CONSTITUCION");
    expect(streetQuery("d'Aragó")).toBe("ARAGO");
    expect(streetQuery("de França")).toBe("FRANÇA");
    expect(plain("  España  y  l’Hospitalet ")).toBe("ESPAÑA Y L'HOSPITALET");
    expect(streetQuery("La")).toBe("LA");
  });

  it("dos nombres son el mismo sin tildes ni artículos", () => {
    expect(sameName("de Alcalá", "ALCALA")).toBe(true);
    expect(sameName("La Seu d'Urgell", "SEU D'URGELL, LA")).toBe(true);
    expect(sameName("Alcalá", "ALCALA DE HENARES")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});

describe("escribir lo del Catastro en un impreso", () => {
  it.each([
    ["SANTA CRUZ DE MUDELA", "Santa Cruz de Mudela"],
    ["LA SEU D'URGELL", "La Seu d'Urgell"],
    ["JUAN XXIII", "Juan XXIII"],
    ["CIVIL", "Civil"],
    ["CORUÑA (A)", "A Coruña"],
    ["PUIG MAJOR (PROLONGACIO)", "Puig Major (Prolongacio)"],
    ["M VICTORIA FDEZ-ESPAÑA", "M Victoria Fdez-España"],
    ["EL TIRADERO", "El Tiradero"],
    ["LEPANTO Y EL MAR", "Lepanto y el Mar"],
  ])("%s", (official, readable) => {
    expect(titleCase(official)).toBe(readable);
  });

  it("respeta las tildes de quien lo escribe", () => {
    expect(readableName("ALCALA", "alcalá")).toBe("Alcalá");
    expect(readableName("ALCALA", "de Alcalá")).toBe("de Alcalá");
    expect(readableName("LA SEU D'URGELL", "Seu d'Urgell")).toBe("La Seu d'Urgell");
    expect(readableName("ALCALA", "Mayor")).toBe("Alcala");
    expect(readableName("ALCALA")).toBe("Alcala");
  });

  it("no se inventa el tipo de vía cuando la sigla vale para dos", () => {
    expect(streetTypeName("CL")).toBe("Calle");
    expect(streetTypeName("CR")).toBe("Cr.");
    expect(streetTypeName("CR", "Carrera")).toBe("Carrera");
    expect(streetTypeName("CR", "Calle")).toBe("Cr.");
    expect(streetTypeName("??")).toBe("??");
  });

  it("escalera, planta y puerta en palabras", () => {
    expect(interiorText({ stair: "1", floor: "07", door: "DR" })).toBe("esc. 1, planta 7, pta. DR");
    expect(interiorText({ floor: "00", door: "01" })).toBe("planta baja, pta. 1");
    expect(interiorText({ floor: "-1", door: "03" })).toBe("sótano 1, pta. 3");
    expect(interiorText({ stair: "T", floor: "OD", door: "OS" })).toBe("");
    expect(interiorText({ stair: "S", floor: "UE", door: "LO" })).toBe("");
    expect(interiorText({})).toBe("");
  });
});
