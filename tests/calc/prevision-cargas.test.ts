// Tests de E4 · Previsión de cargas (ITC-BT-10).
// Cada ejemplo está resuelto a mano en el comentario.
//
// Valores normativos usados (pendientes de VERIFICAR en lib/normativa/rebt.ts):
//   Básica 5.750 W · Elevada 9.200 W (a 230 V)
//   Simultaneidad (tabla 1): 1→1 · 4→3,8 · 10→8,5 · 16→12,5 · 21→15,3 · más de 21: 15,3 + (n − 21) · 0,5
//   Locales: 100 W/m², mínimo 3.450 W por local · Garaje: 10 W/m² (natural) o 20 W/m² (forzada), mínimo 3.450 W

import { describe, expect, it } from "vitest";
import {
  calculateLoadForecast,
  loadForecastInputSchema,
  simultaneityCoefficient,
  type BuildingForecastInput,
  type DwellingForecastInput,
  type WorkplaceForecastInput,
} from "@/lib/calc/prevision-cargas";
import { calculateEvCharging } from "@/lib/calc/recarga-ve";

const nothing = {
  largeSurface: false,
  manyLightPoints: false,
  manyGeneralSockets: false,
  manyWetSockets: false,
  electricHeating: false,
  airConditioning: false,
  dryer: false,
  automation: false,
  evCharging: false,
};

const dwelling: DwellingForecastInput = { mode: "dwelling", checklist: nothing, plannedPowerW: null };

const building: BuildingForecastInput = {
  mode: "building",
  basicDwellings: 10,
  highDwellings: 0,
  basicPowerW: 5750,
  highPowerW: 9200,
  commonServicesW: 0,
  premisesSurfacesM2: [],
  garageSurfaceM2: 0,
  garageVentilation: "natural",
};

describe("calculateLoadForecast · vivienda", () => {
  it("Ejemplo 1 · sin ninguna condición: electrificación básica", () => {
    // Potencia mínima 5.750 W  →  I = 5.750 / 230 = 25 A
    const result = calculateLoadForecast(dwelling);
    expect(result.grade).toBe("basic");
    expect(result.reasons).toEqual([]);
    expect(result.powerW).toBe(5750);
    expect(result.currentA).toBeCloseTo(25, 9);
    expect(result.value).toBe(5750);
    expect(result.unit).toBe("W");
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · con aire acondicionado: electrificación elevada", () => {
    // Potencia mínima 9.200 W  →  I = 9.200 / 230 = 40 A
    const result = calculateLoadForecast({ ...dwelling, checklist: { ...nothing, airConditioning: true } });
    expect(result.grade).toBe("high");
    expect(result.reasons).toEqual(["airConditioning"]);
    expect(result.powerW).toBe(9200);
    expect(result.currentA).toBeCloseTo(40, 9);
  });

  it("cada condición de la lista obliga, por sí sola, a electrificación elevada", () => {
    for (const condition of Object.keys(nothing) as Array<keyof typeof nothing>) {
      const result = calculateLoadForecast({ ...dwelling, checklist: { ...nothing, [condition]: true } });
      expect(result.grade, condition).toBe("high");
      expect(result.reasons).toEqual([condition]);
    }
  });

  it("Ejemplo 3 · el promotor prevé más potencia que la mínima", () => {
    // máx(9.200; 11.500) = 11.500 W  →  I = 11.500 / 230 = 50 A
    const result = calculateLoadForecast({ ...dwelling, checklist: { ...nothing, electricHeating: true }, plannedPowerW: 11500 });
    expect(result.minPowerW).toBe(9200);
    expect(result.powerW).toBe(11500);
    expect(result.currentA).toBeCloseTo(50, 9);
    expect(result.warnings).toEqual([]);
  });

  it("una potencia prevista menor que la mínima no se acepta: se toma la mínima y se avisa", () => {
    const result = calculateLoadForecast({ ...dwelling, plannedPowerW: 3450 });
    expect(result.powerW).toBe(5750);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["planned-below-minimum"]);
  });
});

describe("simultaneityCoefficient · tabla 1 de la ITC-BT-10", () => {
  it("valores de la tabla y fórmula para más de 21 viviendas", () => {
    expect(simultaneityCoefficient(0)).toBe(0);
    expect(simultaneityCoefficient(1)).toBe(1);
    expect(simultaneityCoefficient(4)).toBe(3.8);
    expect(simultaneityCoefficient(10)).toBe(8.5);
    expect(simultaneityCoefficient(16)).toBe(12.5);
    expect(simultaneityCoefficient(21)).toBe(15.3);
    // 15,3 + (22 − 21) · 0,5 = 15,8      15,3 + (30 − 21) · 0,5 = 19,8
    expect(simultaneityCoefficient(22)).toBeCloseTo(15.8, 9);
    expect(simultaneityCoefficient(30)).toBeCloseTo(19.8, 9);
  });
});

describe("calculateLoadForecast · edificio", () => {
  it("Ejemplo 4 · 10 viviendas de electrificación básica", () => {
    // Pm = 5.750 W · c(10) = 8,5  →  Pv = 5.750 · 8,5 = 48.875 W = 48,875 kW
    const result = calculateLoadForecast(building);
    expect(result.meanDwellingPowerW).toBe(5750);
    expect(result.simultaneity).toBe(8.5);
    expect(result.dwellingsLoadW).toBeCloseTo(48875, 6);
    expect(result.totalW).toBeCloseTo(48875, 6);
    expect(result.value).toBeCloseTo(48.875, 9);
    expect(result.unit).toBe("kW");
  });

  it("Ejemplo 5 · edificio completo: viviendas de dos grados, servicios, locales y garaje", () => {
    // Viviendas: 12 básicas + 4 elevadas = 16
    //   Pm = (12 · 5.750 + 4 · 9.200) / 16 = (69.000 + 36.800) / 16 = 6.612,5 W
    //   c(16) = 12,5  →  Pv = 6.612,5 · 12,5 = 82.656,25 W
    // Servicios generales: 15.000 W
    // Locales: 80 m² → máx(8.000; 3.450) = 8.000 W · 20 m² → máx(2.000; 3.450) = 3.450 W  →  11.450 W
    // Garaje de 300 m² con ventilación forzada: máx(20 · 300; 3.450) = 6.000 W
    // Total = 82.656,25 + 15.000 + 11.450 + 6.000 = 115.106,25 W = 115,11 kW
    const result = calculateLoadForecast({
      ...building,
      basicDwellings: 12,
      highDwellings: 4,
      commonServicesW: 15000,
      premisesSurfacesM2: [80, 20],
      garageSurfaceM2: 300,
      garageVentilation: "forced",
    });
    expect(result.dwellings).toBe(16);
    expect(result.meanDwellingPowerW).toBeCloseTo(6612.5, 6);
    expect(result.simultaneity).toBe(12.5);
    expect(result.dwellingsLoadW).toBeCloseTo(82656.25, 6);
    expect(result.premisesLoadW).toBe(11450);
    expect(result.garageLoadW).toBe(6000);
    expect(result.totalW).toBeCloseTo(115106.25, 6);
    expect(result.steps).toHaveLength(7);
  });

  it("Ejemplo 6 · más de 21 viviendas: 30 viviendas básicas", () => {
    // c = 15,3 + (30 − 21) · 0,5 = 19,8  →  Pv = 5.750 · 19,8 = 113.850 W
    const result = calculateLoadForecast({ ...building, basicDwellings: 30 });
    expect(result.simultaneity).toBeCloseTo(19.8, 9);
    expect(result.totalW).toBeCloseTo(113850, 6);
  });

  it("Ejemplo 7 · garaje pequeño con ventilación natural: manda el mínimo", () => {
    // máx(10 · 100; 3.450) = 3.450 W
    const result = calculateLoadForecast({ ...building, basicDwellings: 0, garageSurfaceM2: 100 });
    expect(result.garageLoadW).toBe(3450);
    expect(result.dwellingsLoadW).toBe(0);
    expect(result.simultaneity).toBe(0);
    expect(result.totalW).toBe(3450);
  });

  it("una sola vivienda: la simultaneidad es 1", () => {
    const result = calculateLoadForecast({ ...building, basicDwellings: 0, highDwellings: 1 });
    expect(result.totalW).toBe(9200);
  });

  it("avisa siempre de que no incluye la recarga de vehículo eléctrico, y de potencias por debajo del mínimo", () => {
    expect(calculateLoadForecast(building).warnings.map((warning) => warning.code)).toEqual(["ev-charging-not-included"]);
    const low = calculateLoadForecast({ ...building, basicPowerW: 3450 });
    expect(low.warnings.map((warning) => warning.code)).toEqual(["basic-power-below-minimum", "ev-charging-not-included"]);
    // Se calcula con el dato escrito: 3.450 · 8,5 = 29.325 W
    expect(low.totalW).toBeCloseTo(29325, 6);
  });

  it("la validación rechaza un edificio vacío, decimales en el número de viviendas y negativos", () => {
    expect(loadForecastInputSchema.safeParse(building).success).toBe(true);
    expect(loadForecastInputSchema.safeParse({ ...building, basicDwellings: 0 }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse({ ...building, basicDwellings: 2.5 }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse({ ...building, commonServicesW: -1 }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse({ ...building, premisesSurfacesM2: [0] }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse({ ...dwelling, plannedPowerW: 0 }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse(dwelling).success).toBe(true);
  });
});

describe("calculateLoadForecast · tarifa nocturna y recarga", () => {
  it("con tarifa nocturna las viviendas se suman sin reducción", () => {
    // 10 · 5.750 = 57.500 W (sin ella serían 8,5 · 5.750 = 48.875 W)
    const result = calculateLoadForecast({ ...building, nightTariff: true });
    expect(result.simultaneity).toBe(10);
    expect(result.dwellingsLoadW).toBeCloseTo(57500, 6);
  });

  it("recarga: 3.680 W por el 10 % de las plazas, entera sin SPL y al 30 % con SPL", () => {
    // 40 plazas: 3.680 · 0,1 · 40 = 14.720 W; con SPL, 14.720 · 0,3 = 4.416 W
    const without = calculateLoadForecast({ ...building, evSpaces: 40 });
    expect(without.evLoadW).toBeCloseTo(14720, 6);
    expect(without.totalW).toBeCloseTo(48875 + 14720, 6);
    expect(without.warnings).toEqual([]);
    const withSpl = calculateLoadForecast({ ...building, evSpaces: 40, evSpl: true });
    expect(withSpl.evLoadW).toBeCloseTo(4416, 6);
    expect(withSpl.totalW).toBeCloseTo(48875 + 4416, 6);
  });

  it("la recarga sale igual que en la calculadora de recarga (E10)", () => {
    for (const [scheme, evSpl] of [["collective-spl", true], ["collective", false]] as const) {
      const ev = calculateEvCharging({
        mode: "building",
        spaces: 55,
        unassignedSpaces: 0,
        scheme,
        plannedEvPowerW: null,
        restOfBuildingW: 0,
        stationsToInstall: 0,
        stationPowerW: 3680,
        collectiveBreakerA: 16,
        lgaLimitW: null,
      });
      expect(calculateLoadForecast({ ...building, evSpaces: 55, evSpl }).evLoadW).toBeCloseTo(ev.evLoadW, 6);
    }
  });
});

describe("calculateLoadForecast · oficinas y naves (ITC-BT-10, apdo. 4)", () => {
  const offices: WorkplaceForecastInput = { mode: "workplace", kind: "offices", surfacesM2: [120, 30], commonServicesW: 0 };

  it("oficinas: 100 W/m² con un mínimo de 3.450 W por local", () => {
    // 120 · 100 = 12.000 W; 30 · 100 = 3.000 W → 3.450 W. Total 15.450 W
    const result = calculateLoadForecast(offices);
    expect(result.premisesLoadW).toBeCloseTo(15450, 6);
    expect(result.value).toBeCloseTo(15.45, 9);
    expect(result.unit).toBe("kW");
  });

  it("industrias: 125 W/m² con un mínimo de 10.350 W por local, más los servicios comunes", () => {
    // 200 · 125 = 25.000 W; 50 · 125 = 6.250 W → 10.350 W; servicios 5.000 W. Total 40.350 W
    const result = calculateLoadForecast({ mode: "workplace", kind: "industrial", surfacesM2: [200, 50], commonServicesW: 5000 });
    expect(result.premisesLoadW).toBeCloseTo(35350, 6);
    expect(result.totalW).toBeCloseTo(40350, 6);
  });

  it("no admite una lista vacía ni superficies en blanco", () => {
    expect(loadForecastInputSchema.safeParse({ ...offices, surfacesM2: [] }).success).toBe(false);
    expect(loadForecastInputSchema.safeParse({ ...offices, surfacesM2: [null] }).success).toBe(false);
  });
});
