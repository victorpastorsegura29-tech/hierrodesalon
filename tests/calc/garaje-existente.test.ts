// Garaje de un edificio ya construido. La previsión del 10 % de las plazas es
// de la ITC-BT-10, apdo. 5: «viviendas de nueva construcción». En uno existente
// cuenta la suma de las estaciones y se calcula cuántas caben en la línea
// general (ITC-BT-52, apdos. 4.1 y 5), descontando el resto del edificio.

import { describe, expect, it } from "vitest";
import { buildingEvSchema, calculateEvCharging, type BuildingEvInput } from "@/lib/calc/recarga-ve";

const garage: BuildingEvInput = {
  mode: "building",
  existingBuilding: true,
  spaces: 100, // el 10 % serían 36.800 W
  unassignedSpaces: 0,
  scheme: "collective",
  plannedEvPowerW: null,
  restOfBuildingW: 50000,
  stationsToInstall: 2, // 2 · 3.680 = 7.360 W
  stationPowerW: 3680,
  collectiveBreakerA: 16,
  lgaLimitW: 60000, // caben (60.000 − 50.000) / 3.680 = 2
};
const run = (changes: Partial<BuildingEvInput> = {}) => calculateEvCharging({ ...garage, ...changes });
const check = (code: string, changes: Partial<BuildingEvInput> = {}) => run(changes).checks.find((item) => item.code === code)?.ok;
const codes = (changes: Partial<BuildingEvInput> = {}) => run(changes).warnings.map((warning) => warning.code);
const valid = (changes: Partial<BuildingEvInput> = {}) => buildingEvSchema.safeParse({ ...garage, ...changes }).success;

describe("edificio existente: cuentan las estaciones, no el 10 % de las plazas", () => {
  it("2 estaciones de 3.680 W que caben en la LGA: cumple", () => {
    expect(run().evPowerW).toBeCloseTo(7360, 6);
    expect(run().buildingW).toBeCloseTo(57360, 6);
    expect(run().maxStationsByLga).toBe(2);
    expect(check("lga-limit")).toBe(true);
    expect(run().status).toBe("cumple");
  });

  it("con 3 no caben: no cumple", () => {
    expect(run({ stationsToInstall: 3 }).status).toBe("no-cumple");
    expect(check("lga-limit", { stationsToInstall: 3 })).toBe(false);
    expect(check("lga-stations", { stationsToInstall: 3 })).toBe(false);
  });

  it("no habla de una previsión mínima", () => {
    const text = JSON.stringify([run({ plannedEvPowerW: 9000 }).steps, run({ plannedEvPowerW: 9000 }).warnings]);
    expect(text.toLowerCase().includes("mínima")).toBe(false);
    expect(codes({ plannedEvPowerW: 5000 })).toContain("planned-below-stations");
    expect(run({ plannedEvPowerW: 5000 }).evPowerW).toBeCloseTo(7360, 6);
    expect(run({ plannedEvPowerW: 9000 }).evPowerW).toBe(9000);
  });

  it("con SPL cuenta el 30 %", () => {
    expect(run({ scheme: "collective-spl" }).evLoadW).toBeCloseTo(2208, 6);
  });

  it("si falta todavía decir las estaciones, el resultado es cuántas caben", () => {
    const capacity = run({ stationsToInstall: 0 });
    expect(capacity.value).toBe(2);
    expect(capacity.unit).toBe("estaciones");
    // No hay recarga que comprobar: no puede decir «Cumple»
    expect(capacity.status).toBe("informativo");
    expect(run({ stationsToInstall: 0, restOfBuildingW: 55000 }).value).toBe(1);
    expect(run({ stationsToInstall: 0, restOfBuildingW: 55000 }).unit).toBe("estación");
    // El edificio ya pasa de lo que admite la LGA
    expect(run({ stationsToInstall: 0, restOfBuildingW: 70000 }).value).toBe(0);
    expect(run({ stationsToInstall: 0, restOfBuildingW: 70000 }).status).toBe("no-cumple");
  });

  it("sin estaciones ni potencia, pide la LGA y el resto del edificio", () => {
    expect(valid({ stationsToInstall: 0 })).toBe(true);
    expect(valid({ stationsToInstall: 0, lgaLimitW: null })).toBe(false);
    expect(valid({ stationsToInstall: 0, restOfBuildingW: 0 })).toBe(false);
    expect(valid({ stationsToInstall: 0, lgaLimitW: null, plannedEvPowerW: 9000 })).toBe(true);
  });
});

describe("edificio nuevo: sigue el mínimo del 10 %", () => {
  it.each([undefined, false])("existingBuilding = %s: 36.800 W", (existingBuilding) => {
    expect(run({ existingBuilding }).evPowerW).toBeCloseTo(36800, 6);
    expect(run({ existingBuilding }).status).toBe("no-cumple");
  });

  it("si solo falla por ese mínimo, dice que en uno existente no se aplica", () => {
    expect(codes({ existingBuilding: false })).toContain("minimum-only-new");
    // Aquí tampoco caben las estaciones: el mínimo no es el problema
    expect(codes({ existingBuilding: false, stationsToInstall: 3 })).not.toContain("minimum-only-new");
    expect(codes({ existingBuilding: false, lgaLimitW: 90000 })).not.toContain("minimum-only-new");
    expect(codes()).not.toContain("minimum-only-new");
  });
});

describe("LGA escrita sin el resto del edificio", () => {
  it.each([true, false])("no dice «Cumple» ni cuántas caben (existente: %s)", (existingBuilding) => {
    const missing = run({ existingBuilding, restOfBuildingW: 0 });
    expect(missing.status).toBe("informativo");
    // `pending` se enseña como «Cumple, falta un dato», y aquí no hay nada comprobado
    expect(missing.pending).toBeUndefined();
    expect(missing.maxStationsByLga).toBeNull();
    expect(missing.warnings.map((warning) => warning.code)).toContain("rest-missing");
  });

  it("si la recarga sola ya no cabe, no cumple", () => {
    expect(run({ restOfBuildingW: 0, lgaLimitW: 7000 }).status).toBe("no-cumple");
  });
});
