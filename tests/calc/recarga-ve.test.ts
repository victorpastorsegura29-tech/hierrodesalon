// Tests de E10 · Recarga de vehículo eléctrico (ITC-BT-52 e ITC-BT-10 apdo. 5).
// Cada ejemplo está resuelto a mano en el comentario.
//
// Valores normativos usados (comprobados en boe.es el 15/12/2026):
//   Tabla 1 (C13): mono 10/16/20/32/40 A → 2.300/3.680/4.600/7.360/9.200 W, 1 estación;
//                  tri 16/20/32/40 A → 11.085/13.856/22.170/27.713 W, hasta 3/4/6/8 estaciones.
//   Tabla 2 (colectivos): 16/32/50/63 A → 11.085/22.170/34.641/43.647 W, 3/6/9/12 estaciones.
//   C13 monofásico máx. 9.200 W · caída máx. 5 % · Cu mín. 2,5 mm².
//   Previsión en garajes: 3.680 W · 10 % de las plazas · SPL 0,3, sin SPL 1.
//   Módulos de reserva: 20 % de las plazas sin vivienda, mínimo 1.

import { describe, expect, it } from "vitest";
import {
  calculateEvCharging,
  connectorFor,
  dwellingStep,
  evChargingInputSchema,
  stationsPerStep,
  type BuildingEvInput,
  type DwellingEvInput,
} from "@/lib/calc/recarga-ve";
import { COLLECTIVE_EV_STEPS } from "@/lib/normativa/itc-bt-52";

const dwelling: DwellingEvInput = {
  mode: "dwelling",
  supply: "singlePhase",
  stationPowerW: 7360,
  stations: 1,
  dwellingPowerW: 9200,
  supplyLimitW: null,
  cable: null,
};

const building: BuildingEvInput = {
  mode: "building",
  spaces: 50,
  unassignedSpaces: 12,
  scheme: "collective-spl",
  plannedEvPowerW: null,
  restOfBuildingW: 100000,
  stationsToInstall: 10,
  stationPowerW: 3680,
  collectiveBreakerA: 32,
  lgaLimitW: null,
};

describe("escalones de la tabla 1", () => {
  it("monofásico: el primer escalón con potencia suficiente", () => {
    expect(dwellingStep("singlePhase", 3680, 1)?.breakerA).toBe(16);
    expect(dwellingStep("singlePhase", 7360, 1)?.breakerA).toBe(32);
    // 7.400 W no cabe en 7.360 → 40 A
    expect(dwellingStep("singlePhase", 7400, 1)?.breakerA).toBe(40);
    expect(dwellingStep("singlePhase", 9300, 1)).toBeNull();
    // Dos estaciones nunca en un C13 monofásico
    expect(dwellingStep("singlePhase", 2300, 2)).toBeNull();
  });

  it("trifásico con estaciones de 3.680 W: el número máximo de la tabla", () => {
    // 4 estaciones: 4 · 3.680 = 14.720 W > 13.856, pero la tabla admite 4 en 20 A
    expect(dwellingStep("threePhase", 3680, 4)?.breakerA).toBe(20);
    expect(dwellingStep("threePhase", 3680, 7)?.breakerA).toBe(40);
    expect(dwellingStep("threePhase", 3680, 9)).toBeNull();
  });

  it("trifásico con otra potencia: las que caben enteras", () => {
    // 11.000 W: cabe 1 en 11.085 W
    expect(dwellingStep("threePhase", 11000, 1)?.breakerA).toBe(16);
    // 7.360 · 3 = 22.080 ≤ 22.170 → 32 A
    expect(dwellingStep("threePhase", 7360, 3)?.breakerA).toBe(32);
  });

  it("estaciones por circuito colectivo", () => {
    const c32 = COLLECTIVE_EV_STEPS.find((step) => step.breakerA === 32)!;
    const c63 = COLLECTIVE_EV_STEPS.find((step) => step.breakerA === 63)!;
    expect(stationsPerStep(c32, 3680)).toBe(6);
    // 63 A: la tabla dice 12 aunque 12 · 3.680 = 44.160 > 43.647
    expect(stationsPerStep(c63, 3680)).toBe(12);
    // 22.170 / 7.360 = 3,01 → 3
    expect(stationsPerStep(c32, 7360)).toBe(3);
  });
});

describe("toma según la potencia (apdo. 5.4)", () => {
  it("hasta 3,7 kW monofásico admite la base doméstica; por encima, tipo 2", () => {
    expect(connectorFor(3680, "singlePhase")).toContain("UNE 20315");
    expect(connectorFor(7360, "singlePhase")).not.toContain("UNE 20315");
    expect(connectorFor(22000, "threePhase")).toContain("Base o conector tipo 2");
    expect(connectorFor(43000, "threePhase")).toMatch(/^Conector tipo 2/);
  });
});

describe("vivienda unifamiliar (C13)", () => {
  it("wallbox de 7,36 kW: 32 A, 32 A de intensidad y 16.560 W en la DI", () => {
    const result = calculateEvCharging(dwelling);
    expect(result.breakerA).toBe(32);
    expect(result.installedPowerW).toBe(7360);
    expect(result.currentA).toBeCloseTo(32, 6);
    // 9.200 + 7.360 = 16.560 W
    expect(result.totalW).toBe(16560);
    expect(result.status).toBe("cumple");
  });

  it("caída de tensión: 20 m de 6 mm² Cu XLPE → 2,108 %", () => {
    // e = 2 · 20 · 7.360 / (44 · 6 · 230) = 4,8485 V → 2,108 %
    const result = calculateEvCharging({
      ...dwelling,
      cable: { lengthM: 20, sectionMm2: 6, material: "copper", insulation: "XLPE" },
    });
    expect(result.dropPercent).toBeCloseTo(2.108, 3);
    expect(result.status).toBe("cumple");
  });

  it("caída de tensión mayor del 5 % → no cumple", () => {
    // 50 m de 2,5 mm²: e = 2 · 50 · 7.360 / (44 · 2,5 · 230) = 29,09 V → 12,65 %
    const result = calculateEvCharging({
      ...dwelling,
      cable: { lengthM: 50, sectionMm2: 2.5, material: "copper", insulation: "XLPE" },
    });
    expect(result.dropPercent).toBeCloseTo(12.648, 2);
    expect(result.status).toBe("no-cumple");
  });

  it("aluminio en vivienda → no cumple", () => {
    const result = calculateEvCharging({
      ...dwelling,
      cable: { lengthM: 5, sectionMm2: 16, material: "aluminium", insulation: "XLPE" },
    });
    expect(result.checks.find((check) => check.code === "aluminium-dwelling")?.ok).toBe(false);
    expect(result.status).toBe("no-cumple");
  });

  it("la DI no aguanta vivienda + recarga → no cumple", () => {
    // 16.560 W > 14.490 W
    const result = calculateEvCharging({ ...dwelling, supplyLimitW: 14490 });
    expect(result.status).toBe("no-cumple");
    expect(result.warnings.map((warning) => warning.code)).toContain("supply-limit-exceeded");
  });

  it("más de 9.200 W en monofásico → no cumple", () => {
    const result = calculateEvCharging({ ...dwelling, stationPowerW: 11000 });
    expect(result.step).toBeNull();
    expect(result.status).toBe("no-cumple");
  });

  it("trifásico por encima de la tabla: lo justifica el proyectista, sin suspender", () => {
    // 9 · 3.680 = 33.120 W, más que 27.713
    const result = calculateEvCharging({ ...dwelling, supply: "threePhase", stationPowerW: 3680, stations: 9 });
    expect(result.step).toBeNull();
    expect(result.installedPowerW).toBe(33120);
    expect(result.warnings.map((warning) => warning.code)).toContain("above-table-1");
    expect(result.status).toBe("informativo");
  });

  it("avisa si la vivienda no llega a electrificación elevada", () => {
    const result = calculateEvCharging({ ...dwelling, dwellingPowerW: 5750 });
    expect(result.warnings.map((warning) => warning.code)).toContain("dwelling-below-high");
  });
});

describe("garaje de un edificio de viviendas", () => {
  it("50 plazas con SPL: P5 = 18.400 W, 5.520 W en la LGA", () => {
    // P5 = 3.680 · 0,1 · 50 = 18.400 W · 0,3 = 5.520 W; edificio = 100.000 + 5.520
    const result = calculateEvCharging(building);
    expect(result.minimumEvPowerW).toBeCloseTo(18400, 6);
    expect(result.evLoadW).toBeCloseTo(5520, 6);
    expect(result.buildingW).toBeCloseTo(105520, 6);
    expect(result.value).toBeCloseTo(105.52, 6);
  });

  it("sin SPL la recarga cuenta entera", () => {
    const result = calculateEvCharging({ ...building, scheme: "collective" });
    expect(result.evLoadW).toBeCloseTo(18400, 6);
  });

  it("el 10 % no se redondea: 25 plazas → 9.200 W", () => {
    const result = calculateEvCharging({ ...building, spaces: 25, unassignedSpaces: 0 });
    expect(result.minimumEvPowerW).toBeCloseTo(9200, 6);
  });

  it("la potencia del proyectista solo cuenta si es mayor", () => {
    expect(calculateEvCharging({ ...building, plannedEvPowerW: 30000 }).evPowerW).toBe(30000);
    expect(calculateEvCharging({ ...building, plannedEvPowerW: 1000 }).evPowerW).toBeCloseTo(18400, 6);
  });

  it("módulos de reserva: 20 % de las plazas sin vivienda hacia arriba, mínimo 1", () => {
    // 12 · 0,2 = 2,4 → 3
    expect(calculateEvCharging(building).reserveModules).toBe(3);
    expect(calculateEvCharging({ ...building, unassignedSpaces: 0 }).reserveModules).toBe(1);
    // 10 · 0,2 = 2 exactos → 2
    expect(calculateEvCharging({ ...building, unassignedSpaces: 10 }).reserveModules).toBe(2);
  });

  it("10 estaciones de 3.680 W en circuitos de 32 A → 2 circuitos y aviso de armónicos", () => {
    const result = calculateEvCharging(building);
    expect(result.collective?.stationsPerCircuit).toBe(6);
    expect(result.collective?.circuits).toBe(2);
    expect(result.warnings.map((warning) => warning.code)).toContain("harmonics");
  });

  it("una estación que no cabe en el circuito colectivo → no cumple", () => {
    const result = calculateEvCharging({ ...building, stationPowerW: 22000, collectiveBreakerA: 16 });
    expect(result.collective).toBeNull();
    expect(result.status).toBe("no-cumple");
  });

  it("esquema individual: sin circuitos colectivos y simultaneidad 1", () => {
    const result = calculateEvCharging({ ...building, scheme: "individual" });
    expect(result.collective).toBeNull();
    expect(result.simultaneity).toBe(1);
  });

  it("edificio existente: estaciones que caben en la LGA", () => {
    // (110.000 − 100.000) / (3.680 · 0,3 = 1.104) = 9,06 → 9; se quieren 10 → no cumple
    const result = calculateEvCharging({ ...building, lgaLimitW: 110000 });
    expect(result.maxStationsByLga).toBe(9);
    expect(result.status).toBe("no-cumple");
    const ok = calculateEvCharging({ ...building, lgaLimitW: 110000, stationsToInstall: 9 });
    expect(ok.status).toBe("cumple");
  });
});

describe("validación", () => {
  it("rechaza más plazas sin vivienda que plazas", () => {
    expect(evChargingInputSchema.safeParse({ ...building, unassignedSpaces: 60 }).success).toBe(false);
  });
  it("rechaza un magnetotérmico colectivo fuera de la tabla 2", () => {
    expect(evChargingInputSchema.safeParse({ ...building, collectiveBreakerA: 40 }).success).toBe(false);
  });
  it("rechaza 0 estaciones en vivienda", () => {
    expect(evChargingInputSchema.safeParse({ ...dwelling, stations: 0 }).success).toBe(false);
  });
});
