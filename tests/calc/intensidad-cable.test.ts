import { describe, expect, it } from "vitest";
import { calculateInverterConnection, type InverterConnectionInput } from "@/lib/calc/autoconsumo";
import { cableCapacity, cableCurrentVerdict, minimumSectionInConduit } from "@/lib/calc/intensidad-cable";
import { calculateEvCharging, type DwellingEvInput } from "@/lib/calc/recarga-ve";
import { bt19Ampacity } from "@/lib/normativa/itc-bt-19";

const charger = (stationPowerW: number, sectionMm2: number, insulation: "PVC" | "XLPE" = "PVC", lengthM = 15): DwellingEvInput => ({
  mode: "dwelling",
  supply: "singlePhase",
  stationPowerW,
  stations: 1,
  dwellingPowerW: 9200,
  supplyLimitW: null,
  cable: { lengthM, sectionMm2, material: "copper", insulation },
});

const inverter: InverterConnectionInput = {
  inverterPowerKW: 10,
  lineType: "singlePhase",
  supplyType: "singlePhase",
  powerFactor: 1,
  lengthM: 5,
  sectionMm2: 4,
  material: "copper",
  insulation: "PVC",
  mode: "compensation",
  urbanLand: true,
};

describe("lo que aguanta un cable sin saber cómo va instalado", () => {
  it("en tubo son los valores de la tabla 1 de la ITC-BT-19 (B1, 2 conductores, PVC): 21, 27 y 36 A", () => {
    expect([2.5, 4, 6].map((section) => cableCapacity("copper", "PVC", 2, section).conduitA)).toEqual([21, 27, 36]);
    expect(cableCapacity("copper", "XLPE", 3, 10).conduitA).toBe(bt19Ampacity("B", "XLPE", 3, 10));
  });

  it("una sección que no está en la tabla toma la de debajo", () => {
    expect(cableCapacity("copper", "PVC", 2, 5).conduitA).toBe(27);
  });

  it("el aluminio al aire no tiene tabla: no se da por bueno, pero sí se descarta lo que ni el cobre aguanta", () => {
    expect(cableCurrentVerdict(20, cableCapacity("aluminium", "XLPE", 2, 16))).toBe("unknown");
    expect(cableCurrentVerdict(500, cableCapacity("aluminium", "XLPE", 2, 16))).toBe("too-small");
  });

  it("sección mínima en tubo para 32 y 40 A con PVC", () => {
    expect(minimumSectionInConduit(32, "PVC", 2)).toBe(6);
    expect(minimumSectionInConduit(40, "PVC", 2)).toBe(10);
  });
});

describe("recarga: el cable tiene que aguantar el automático", () => {
  it("7.400 W con 2,5 mm²: la caída cumple, pero 40 A no caben en ese cable", () => {
    const result = calculateEvCharging(charger(7400, 2.5));
    if (result.mode !== "dwelling") throw new Error("modo");
    expect(result.dropPercent!).toBeLessThan(5);
    expect(result.breakerA).toBe(40);
    expect(result.status).toBe("no-cumple");
    expect(result.checks.find((check) => check.code === "ampacity")).toMatchObject({ ok: false });
  });

  it("7.360 W y 32 A: 4 mm² no vale y 6 mm² sí", () => {
    expect(calculateEvCharging(charger(7360, 4)).status).toBe("no-cumple");
    expect(calculateEvCharging(charger(7360, 6)).status).toBe("cumple");
  });

  it("6 mm² con 40 A: en tubo con PVC no llega (36 A) y dice qué sección hace falta", () => {
    const result = calculateEvCharging(charger(7400, 6));
    if (result.mode !== "dwelling") throw new Error("modo");
    expect(result.status).toBe("no-cumple");
    expect(result.checks.find((check) => check.code === "ampacity")!.label).toContain("En tubo hacen falta 10 mm²");
    // El mismo cable con XLPE sí
    expect(calculateEvCharging(charger(7400, 6, "XLPE")).status).toBe("cumple");
  });
});

describe("inversor: el cable tiene que aguantar 1,25 veces su intensidad", () => {
  it("10 kW con 4 mm²: 0,98 % de caída, pero 54,3 A no caben", () => {
    const result = calculateInverterConnection(inverter);
    expect(result.dropPercent).toBeLessThan(1.5);
    expect(result.status).toBe("no-cumple");
    // La sección que propone cumple las dos cosas (16 mm²: 66 A en tubo)
    expect(result.suggestedSectionMm2).toBe(16);
    expect(calculateInverterConnection({ ...inverter, sectionMm2: 16 }).status).toBe("cumple");
  });

  it("con aluminio no dice que cumple: el reglamento no da su intensidad al aire", () => {
    const result = calculateInverterConnection({ ...inverter, material: "aluminium", insulation: "XLPE", sectionMm2: 50 });
    expect(result.status).toBe("informativo");
    expect(result.suggestedSectionMm2).toBeNull();
  });

  it("un inversor trifásico no se puede conectar a un suministro monofásico", () => {
    const result = calculateInverterConnection({ ...inverter, inverterPowerKW: 6, lineType: "threePhase", sectionMm2: 6 });
    expect(result.checks.find((check) => check.key === "phases")!.tone).toBe("fail");
    expect(result.status).toBe("no-cumple");
  });
});
