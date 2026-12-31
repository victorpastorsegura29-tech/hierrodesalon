// Garaje de un edificio: la recarga que se suma en la línea general cuenta las
// estaciones que se instalan. ITC-BT-52, apdo. 4.1: «considerando la suma de la
// potencia instalada en todas las estaciones de recarga con el factor de
// simultaneidad que corresponda con el resto de la instalación», y entre las
// estaciones, simultaneidad 1. La previsión de la ITC-BT-10 (10 % de las plazas)
// es un mínimo.

import { describe, expect, it } from "vitest";
import { calculateEvCharging, type BuildingEvInput } from "@/lib/calc/recarga-ve";

const garage: BuildingEvInput = {
  mode: "building",
  spaces: 10, // mínimo: 3.680 · 0,1 · 10 = 3.680 W
  unassignedSpaces: 0,
  scheme: "collective",
  plannedEvPowerW: null,
  restOfBuildingW: 30000,
  stationsToInstall: 3, // 3 · 3.680 = 11.040 W
  stationPowerW: 3680,
  collectiveBreakerA: 32,
  lgaLimitW: null,
};
const run = (changes: Partial<BuildingEvInput> = {}) => calculateEvCharging({ ...garage, ...changes });
const codes = (changes: Partial<BuildingEvInput> = {}) => run(changes).warnings.map((warning) => warning.code);

describe("potencia de las estaciones que se instalan", () => {
  it("3 estaciones de 3.680 W en 10 plazas: 11.040 W y 41.040 W en el edificio", () => {
    expect(run().evPowerW).toBeCloseTo(11040, 6);
    expect(run().buildingW).toBeCloseTo(41040, 6);
    expect(run().value).toBeCloseTo(41.04, 6);
  });

  it("con SPL cuenta el 30 %: 3.312 W", () => {
    expect(run({ scheme: "collective-spl" }).evLoadW).toBeCloseTo(3312, 6);
  });

  it.each(["individual", "additional-4a", "additional-4b"] as const)("también en el esquema %s, con factor 1", (scheme) => {
    expect(run({ scheme }).evLoadW).toBeCloseTo(11040, 6);
  });

  it("manda la mayor de las tres: la mínima, la del proyectista y la de las estaciones", () => {
    expect(run({ spaces: 50 }).evPowerW).toBeCloseTo(18400, 6);
    expect(run({ plannedEvPowerW: 15000 }).evPowerW).toBe(15000);
    expect(run({ plannedEvPowerW: 9000 }).evPowerW).toBeCloseTo(11040, 6);
    expect(run({ stationsToInstall: 0 }).evPowerW).toBeCloseTo(3680, 6);
  });

  it("con la LGA justa, las dos comprobaciones dicen lo mismo", () => {
    const check = (lgaLimitW: number, code: string) => run({ lgaLimitW }).checks.find((item) => item.code === code)?.ok;
    // Caben (40.000 − 30.000) / 3.680 = 2 estaciones, no 3
    expect(run({ lgaLimitW: 40000 }).status).toBe("no-cumple");
    expect(check(40000, "lga-limit")).toBe(false);
    expect(check(40000, "lga-stations")).toBe(false);
    expect(run({ lgaLimitW: 41040 }).status).toBe("cumple");
    expect(check(41040, "lga-limit")).toBe(true);
  });

  it("dice de dónde sale la potencia y que un sistema de control puede bajarla", () => {
    expect(run().steps.some((step) => step.substitution.includes("3 · 3.680"))).toBe(true);
    expect(codes()).toContain("station-control");
    // Sin estaciones, o si manda la previsión, no viene a cuento
    expect(codes({ stationsToInstall: 0 })).not.toContain("station-control");
    expect(codes({ spaces: 50 })).not.toContain("station-control");
  });

  it("si el proyectista pone menos de lo que suman las estaciones, avisa", () => {
    expect(codes({ plannedEvPowerW: 9000 })).toContain("planned-below-stations");
    expect(codes({ plannedEvPowerW: 15000 })).not.toContain("planned-below-stations");
  });

  it("el sistema de control solo se nombra donde la norma lo prevé: circuitos colectivos (4.1 y 4b)", () => {
    for (const scheme of ["collective", "collective-spl", "additional-4b"] as const) expect(codes({ scheme })).toContain("station-control");
    for (const scheme of ["individual", "additional-4a"] as const) expect(codes({ scheme })).not.toContain("station-control");
  });

  it("si lo del proyectista tampoco llega a la mínima, un solo aviso, y dice qué se toma", () => {
    // Mínima 3.680 W; las estaciones, 11.040 W
    const planned = run({ plannedEvPowerW: 1000 }).warnings.filter((warning) => warning.code.startsWith("planned-"));
    expect(planned.map((warning) => warning.code)).toEqual(["planned-below-minimum"]);
    expect(planned[0].message).toContain("Se toma la de las estaciones");
    const without = run({ plannedEvPowerW: 1000, stationsToInstall: 0 }).warnings.find((warning) => warning.code === "planned-below-minimum");
    expect(without?.message).toContain("Se toma la mínima");
  });
});

describe("más estaciones que plazas", () => {
  const notice = (stationsToInstall: number) => run({ stationsToInstall }).warnings.find((warning) => warning.code === "stations-above-spaces")?.message;

  it("100 estaciones en 10 plazas: avisa el primero, y calcula con lo escrito", () => {
    expect(notice(100)).toContain("100 estaciones");
    expect(notice(100)).toContain("10 plazas");
    expect(codes({ stationsToInstall: 100 })[0]).toBe("stations-above-spaces");
    expect(run({ stationsToInstall: 100 }).evPowerW).toBeCloseTo(368000, 6);
  });

  it("una por plaza o menos es normal", () => {
    expect(notice(10)).toBeUndefined();
    expect(notice(3)).toBeUndefined();
  });

  it("con una sola plaza lo dice en singular", () => {
    expect(run({ spaces: 1, stationsToInstall: 2 }).warnings[0].message).toContain("1 plaza:");
  });
});
