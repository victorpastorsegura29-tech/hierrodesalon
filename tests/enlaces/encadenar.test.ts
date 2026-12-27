import { describe, expect, it } from "vitest";
import { calculateDwellingCircuits, type DwellingCircuitsInput } from "@/lib/calc/circuitos-vivienda";
import {
  buildingFeederLinks,
  circuitDesignLoad,
  circuitLinks,
  circuitsFromForecastQuery,
  forecastToCircuitsQuery,
  lineFromQuery,
  lineToQuery,
  toFieldText,
} from "@/lib/enlaces/encadenar";

const flat: DwellingCircuitsInput = {
  surfaceM2: 90,
  lightPoints: 20,
  generalSockets: 18,
  wetSockets: 5,
  electricHeating: false,
  airConditioning: true,
  dryer: false,
  automation: false,
  evCharging: false,
};

describe("datos de una línea en la dirección", () => {
  it("ida y vuelta sin perder nada", () => {
    const query = lineToQuery({
      lineType: "threePhase",
      powerW: 1500.4,
      lengthM: 12.5,
      sectionMm2: 2.5,
      stretch: "diConcentrated",
      origin: "Circuito C1 · Iluminación",
    });
    expect(lineFromQuery(query)).toEqual({
      lineType: "threePhase",
      powerW: 1500,
      lengthM: 12.5,
      sectionMm2: 2.5,
      stretch: "diConcentrated",
      origin: "Circuito C1 · Iluminación",
    });
  });

  it("lleva el automático del circuito, y solo si es un calibre normalizado", () => {
    expect(lineFromQuery(lineToQuery({ powerW: 3450, breakerA: 16 }))).toEqual({ powerW: 3450, breakerA: 16 });
    expect(lineFromQuery("p=3450&in=17")).toEqual({ powerW: 3450 });
  });

  it("los enlaces de cada circuito de la vivienda llevan su automático", () => {
    const { circuits } = calculateDwellingCircuits(flat);
    const c4 = circuits.find((circuit) => circuit.code === "C4")!;
    const links = circuitLinks(c4, flat, circuits)!;
    for (const link of [links.voltageDrop, links.section]) expect(lineFromQuery(link.split("?")[1])?.breakerA).toBe(20);
  });

  it("ignora lo que no es válido y devuelve null si no hay nada", () => {
    expect(lineFromQuery("p=-3&s=abc&tramo=inventado&lin=bi")).toBeNull();
    expect(lineFromQuery("")).toBeNull();
    expect(lineFromQuery("p=2300&s=abc")).toEqual({ powerW: 2300 });
  });

  it("acepta la coma decimal", () => {
    expect(lineFromQuery("s=1,5")).toEqual({ sectionMm2: 1.5 });
  });

  it("escribe los números como en los campos", () => {
    expect(toFieldText(1500)).toBe("1500");
    expect(toFieldText(5123.25)).toBe("5123,25");
    expect(toFieldText(1.5)).toBe("1,5");
  });
});

describe("potencia prevista de cada circuito (ITC-BT-25, tabla 1)", () => {
  const { circuits } = calculateDwellingCircuits(flat);
  const power = (code: string) => circuitDesignLoad({ code: code as never }, flat, circuits)?.powerW;

  it("C1 a C5 con n · Pa · Fs · Fu", () => {
    expect(power("C1")).toBeCloseTo(20 * 200 * 0.75 * 0.5); // 1.500 W
    expect(power("C2")).toBeCloseTo(18 * 3450 * 0.2 * 0.25); // 3.105 W
    expect(power("C3")).toBeCloseTo(2 * 5400 * 0.5 * 0.75); // 4.050 W
    expect(power("C4")).toBeCloseTo(3 * 3450 * 0.66 * 0.75);
    expect(power("C5")).toBeCloseTo(5 * 3450 * 0.4 * 0.5);
  });

  it("C9 usa la potencia máxima de la tabla", () => {
    expect(power("C9")).toBe(5750);
  });

  it("reparte los puntos entre el circuito básico y sus adicionales", () => {
    const many = { ...flat, lightPoints: 45 };
    const result = calculateDwellingCircuits(many);
    // 45 puntos en C1 + 1 C6: 23 por circuito como mucho
    expect(circuitDesignLoad({ code: "C1" }, many, result.circuits)?.powerW).toBeCloseTo(23 * 200 * 0.75 * 0.5);
    expect(circuitDesignLoad({ code: "C6" }, many, result.circuits)?.powerW).toBeCloseTo(23 * 200 * 0.75 * 0.5);
  });

  it("los enlaces llevan potencia, sección y tramo de vivienda; el de sección no lleva sección", () => {
    const c1 = circuits.find((circuit) => circuit.code === "C1")!;
    const links = circuitLinks(c1, flat, circuits)!;
    const drop = lineFromQuery(links.voltageDrop.split("?")[1]);
    expect(drop).toMatchObject({ lineType: "singlePhase", powerW: 1500, sectionMm2: 1.5, stretch: "dwelling" });
    expect(links.voltageDrop.startsWith("/electricidad/caida-de-tension?")).toBe(true);
    const section = lineFromQuery(links.section.split("?")[1]);
    expect(section?.sectionMm2).toBeUndefined();
    expect(section?.powerW).toBe(1500);
  });
});

describe("de la previsión de cargas a los circuitos", () => {
  it("pasa los equipos y lo que hay que revisar", () => {
    const query = forecastToCircuitsQuery({
      largeSurface: true,
      manyLightPoints: false,
      manyGeneralSockets: false,
      manyWetSockets: true,
      electricHeating: false,
      airConditioning: true,
      dryer: false,
      automation: false,
      evCharging: true,
    });
    const back = circuitsFromForecastQuery(query)!;
    expect(back.equipment).toEqual({
      electricHeating: false,
      airConditioning: true,
      dryer: false,
      automation: false,
      evCharging: true,
    });
    expect(back.review).toEqual(["sup", "tbc"]);
  });

  it("sin la marca de la previsión no hace nada", () => {
    expect(circuitsFromForecastQuery("eq=aa")).toBeNull();
  });

  it("la LGA va en trifásica con la carga total", () => {
    const links = buildingFeederLinks(120_000);
    expect(lineFromQuery(links.section.split("?")[1])).toMatchObject({
      lineType: "threePhase",
      powerW: 120000,
      stretch: "lgaConcentrated",
    });
  });
});
