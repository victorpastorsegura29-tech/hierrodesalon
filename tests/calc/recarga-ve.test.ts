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
  unbalancedCurrents,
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

  it("trifásico con cargadores monofásicos: manda la fase más cargada", () => {
    // 7.360 W son 32 A en una fase, aunque quepan en los 11.085 W del escalón de 16 A
    expect(dwellingStep("threePhase", 7360, 1)?.breakerA).toBe(32);
    // 4.600 W son 20 A: 1 a 3 cargadores, uno por fase
    expect(dwellingStep("threePhase", 4600, 1)?.breakerA).toBe(20);
    expect(dwellingStep("threePhase", 4600, 2)?.breakerA).toBe(20);
    expect(dwellingStep("threePhase", 4600, 3)?.breakerA).toBe(20);
    // El cuarto repite fase: 40 A
    expect(dwellingStep("threePhase", 4600, 4)?.breakerA).toBe(40);
    // 4 de 7.360 W: 64 A en una fase, fuera de la tabla
    expect(dwellingStep("threePhase", 7360, 4)).toBeNull();
  });

  it("trifásico con cargadores trifásicos: la potencia se reparte sola", () => {
    expect(dwellingStep("threePhase", 7360, 1, "threePhase")?.breakerA).toBe(16);
    expect(dwellingStep("threePhase", 4600, 2, "threePhase")?.breakerA).toBe(16);
    expect(dwellingStep("threePhase", 22000, 1, "threePhase")?.breakerA).toBe(32);
  });

  it("un cargador más pequeño que el de referencia nunca admite menos que la tabla", () => {
    for (const step of COLLECTIVE_EV_STEPS) {
      for (const powerW of [1400, 2300, 3000, 3600]) expect(stationsPerStep(step, powerW)).toBeGreaterThanOrEqual(step.maxStations);
    }
  });

  it("ningún escalón deja una fase por encima de su automático (más de 3.680 W)", () => {
    for (const powerW of [3700, 4600, 5750, 7360, 7400, 9200]) {
      for (let stations = 1; stations <= 8; stations += 1) {
        const step = dwellingStep("threePhase", powerW, stations);
        if (step) expect((Math.ceil(stations / 3) * powerW) / 230).toBeLessThanOrEqual(step.breakerA + 1e-6);
      }
    }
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
    // Solo la preinstalación: con estaciones cuenta su suma (recarga-garaje.test.ts)
    const result = calculateEvCharging({ ...building, stationsToInstall: 0 });
    expect(result.minimumEvPowerW).toBeCloseTo(18400, 6);
    expect(result.evLoadW).toBeCloseTo(5520, 6);
    expect(result.buildingW).toBeCloseTo(105520, 6);
    expect(result.value).toBeCloseTo(105.52, 6);
  });

  it("sin SPL la recarga cuenta entera", () => {
    const result = calculateEvCharging({ ...building, scheme: "collective", stationsToInstall: 0 });
    expect(result.evLoadW).toBeCloseTo(18400, 6);
  });

  it("el 10 % no se redondea: 25 plazas → 9.200 W", () => {
    const result = calculateEvCharging({ ...building, spaces: 25, unassignedSpaces: 0 });
    expect(result.minimumEvPowerW).toBeCloseTo(9200, 6);
  });

  it("la potencia del proyectista solo cuenta si es mayor", () => {
    expect(calculateEvCharging({ ...building, stationsToInstall: 0, plannedEvPowerW: 30000 }).evPowerW).toBe(30000);
    expect(calculateEvCharging({ ...building, stationsToInstall: 0, plannedEvPowerW: 1000 }).evPowerW).toBeCloseTo(18400, 6);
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

describe("cargadores monofásicos en un circuito trifásico", () => {
  const threePhase: DwellingEvInput = { ...dwelling, supply: "threePhase" };

  it("caída con las fases sin equilibrar: un cargador cae como en monofásica", () => {
    const cable = { lengthM: 20, sectionMm2: 6, material: "copper", insulation: "XLPE" } as const;
    // Un solo cargador de 7.360 W: 2 · 20 · 32 / (44 · 6) = 4,848 V → 2,108 % de 230 V
    expect(calculateEvCharging({ ...threePhase, cable }).dropPercent).toBeCloseTo(2.108, 3);
    // Tres, equilibrados: la del circuito a plena carga, 20 · 22.170 / (44 · 6 · 400) = 4,199 V → 1,050 %
    expect(calculateEvCharging({ ...threePhase, stations: 3, cable }).dropPercent).toBeCloseTo(1.05, 3);
    // Uno trifásico de la misma potencia: escalón de 16 A, 20 · 11.085 / (44 · 6 · 400) = 2,099 V → 0,525 %
    expect(calculateEvCharging({ ...threePhase, stationSupply: "threePhase", cable }).dropPercent).toBeCloseTo(0.525, 3);
  });

  it("por encima de la tabla, la intensidad es la de la fase más cargada", () => {
    const result = calculateEvCharging({ ...threePhase, stations: 4 });
    expect(result.breakerA).toBeNull();
    expect(result.currentA).toBeCloseTo(64, 6);
  });

  it("circuito colectivo: 7.360 W no caben en 16 A y son 3 por circuito de 32 A", () => {
    const collective = (collectiveBreakerA: number, stationSupply?: "singlePhase" | "threePhase") =>
      calculateEvCharging({ ...building, stationPowerW: 7360, collectiveBreakerA, stationSupply });
    expect(collective(16).collective).toBeNull();
    expect(collective(16).status).toBe("no-cumple");
    expect(collective(16, "threePhase").collective?.stationsPerCircuit).toBe(1);
    expect(collective(32).collective).toMatchObject({ stationsPerCircuit: 3, circuits: 4 });
    // 63 A por fase: cabe un cargador de 32 A por fase, no los 5 que salían por potencia
    expect(collective(63).collective?.stationsPerCircuit).toBe(3);
  });
});

describe("reparto entre fases", () => {
  it("ninguna fase pasa de su automático al calcular la caída", () => {
    // 4 de 3.680 W en el escalón de 20 A: 2 en una fase serían 32 A, pero no pasan más de 20
    expect(unbalancedCurrents(3680, 4, 20)).toEqual({ phaseA: 20, neutralA: 4 });
    expect(unbalancedCurrents(3680, 4, null)).toEqual({ phaseA: 32, neutralA: 16 });
  });

  it("coincide con la suma de fasores en la fase más cargada", () => {
    for (let stations = 1; stations <= 9; stations += 1) {
      const loads = [0, 1, 2].map((phase) => 16 * Math.floor((stations + 2 - phase) / 3));
      const projected = loads.reduce((sum, current, phase) => sum + current * Math.cos((2 * Math.PI * phase) / 3), 0);
      const { phaseA, neutralA } = unbalancedCurrents(3680, stations, null);
      expect(phaseA + neutralA).toBeCloseTo(loads[0] + projected, 9);
    }
  });

  it("avisa si con una sola fase cargando se pasa del 5 %", () => {
    // 3 de 7.360 W a 55 m con 6 mm² de PVC: 2,65 % con las tres; con una, 2 · 55 · 32 / (48 · 6 · 230) = 5,31 %
    const result = calculateEvCharging({ ...dwelling, supply: "threePhase", stations: 3, cable: { lengthM: 55, sectionMm2: 6, material: "copper", insulation: "PVC" } });
    expect(result.status).toBe("cumple");
    expect(result.warnings.find((warning) => warning.code === "single-phase-loaded")?.message).toContain("5,31 %");
  });
});
