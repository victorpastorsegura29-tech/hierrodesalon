// Previsión de cargas de un edificio: el 10 % de las plazas es un mínimo de
// obra nueva (ITC-BT-10, apdo. 5.2). Si las estaciones suman más, cuenta su suma
// (ITC-BT-52, apdo. 4.1), igual que en la calculadora de recarga.

import { describe, expect, it } from "vitest";
import { calculateLoadForecast, loadForecastInputSchema, type BuildingForecastInput } from "@/lib/calc/prevision-cargas";
import { calculateEvCharging } from "@/lib/calc/recarga-ve";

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
}; // 8,5 · 5.750 = 48.875 W
const run = (changes: Partial<BuildingForecastInput>) => calculateLoadForecast({ ...building, ...changes });

describe("estaciones de recarga en la previsión de un edificio", () => {
  it("si suman más que el 10 % de las plazas, cuenta su suma", () => {
    const result = run({ evSpaces: 40, evStationsPowerW: 36800 }); // mínimo 14.720 W
    expect(result.evLoadW).toBeCloseTo(36800, 6);
    expect(result.totalW).toBeCloseTo(48875 + 36800, 6);
    expect(run({ evSpaces: 40, evStationsPowerW: 36800, evSpl: true }).evLoadW).toBeCloseTo(11040, 6);
  });

  it("si suman menos, se queda el mínimo", () => {
    expect(run({ evSpaces: 40, evStationsPowerW: 7360 }).evLoadW).toBeCloseTo(14720, 6);
  });

  it("sin plazas (edificio existente), solo las estaciones", () => {
    const result = run({ evStationsPowerW: 7360 });
    expect(result.evLoadW).toBeCloseTo(7360, 6);
    expect(result.warnings.map((warning) => warning.code)).not.toContain("ev-charging-not-included");
    expect(loadForecastInputSchema.safeParse({ ...building, basicDwellings: 0, evStationsPowerW: 7360 }).success).toBe(true);
  });

  it("el aviso de que falta la recarga no pide las plazas en un edificio ya construido", () => {
    const message = run({}).warnings.find((warning) => warning.code === "ev-charging-not-included")?.message ?? "";
    expect(message.includes("ya está construido")).toBe(true);
    expect(message.includes("estaciones")).toBe(true);
  });

  it("dice si la recarga que suma es solo la mínima", () => {
    expect(run({ evSpaces: 40 }).evIsMinimum).toBe(true);
    expect(run({ evSpaces: 40, evStationsPowerW: 7360 }).evIsMinimum).toBe(true);
    expect(run({ evSpaces: 40, evStationsPowerW: 36800 }).evIsMinimum).toBe(false);
    expect(run({ evStationsPowerW: 7360 }).evIsMinimum).toBe(false);
  });

  it.each([true, false])("sale lo mismo que en la calculadora de recarga (SPL: %s)", (evSpl) => {
    for (const evSpaces of [10, 40, 200])
      for (const stations of [0, 3, 12]) {
        const ev = calculateEvCharging({
          mode: "building",
          spaces: evSpaces,
          unassignedSpaces: 0,
          scheme: evSpl ? "collective-spl" : "collective",
          plannedEvPowerW: null,
          restOfBuildingW: 48875,
          stationsToInstall: stations,
          stationPowerW: 7360,
          collectiveBreakerA: 63,
          lgaLimitW: null,
        });
        expect(run({ evSpaces, evSpl, evStationsPowerW: stations * 7360 }).totalW).toBeCloseTo(ev.buildingW, 6);
      }
  });
});
