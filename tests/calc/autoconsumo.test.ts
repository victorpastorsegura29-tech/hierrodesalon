// Tests de E9 · Autoconsumo fotovoltaico y baterías.
// Cada ejemplo está resuelto a mano en el comentario, para que el titular
// pueda comprobar los resultados esperados con una calculadora.

import { describe, expect, it } from "vitest";
import {
  calculateInverterConnection,
  calculateSelfConsumption,
  inverterConnectionInputSchema,
  selfConsumptionInputSchema,
  type InverterConnectionInput,
  type SelfConsumptionInput,
} from "@/lib/calc/autoconsumo";

// Vivienda: 4.000 kWh/año, 40 % de día, 3 kWp, 1.500 kWh/kWp.
//   e = 3 · 1.500 / 365 = 12,3288 kWh/día     c_día = 1.600 / 365 = 4,3836     c_noche = 2.400 / 365 = 6,5753
//   a = 4,3836 (todo el consumo de día)        s = 12,3288 − 4,3836 = 7,9452
const house: SelfConsumptionInput = {
  annualConsumptionKWh: 4000,
  daytimeSharePercent: 40,
  pvPeakKWp: 3,
  specificYieldKWhPerKWp: 1500,
  mode: "compensation",
  batteryCapacityKWh: 0,
  batteryDepthOfDischargePercent: 90,
  batteryEfficiencyPercent: 90,
  energyPriceEurKWh: 0.15,
  surplusPriceEurKWh: 0.06,
  pvCostEur: 4500,
  batteryCostEur: 6000,
};

describe("calculateSelfConsumption · ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · sin batería, con compensación", () => {
    // Año: producción 4.500, directo 1.600, excedente 2.900, red 2.400
    // Cobertura 1.600 / 4.000 = 40 %       Tasa de autoconsumo 1.600 / 4.500 = 35,56 %
    // Ahorro 1.600 · 0,15 = 240 €   Compensación mín(2.900 · 0,06 = 174 ; 2.400 · 0,15 = 360) = 174 €   Total 414 €
    // Retorno 4.500 / 414 = 10,87 años
    const r = calculateSelfConsumption(house);
    expect(r.hasBattery).toBe(false);
    expect(r.withBattery.productionKWh).toBeCloseTo(4500, 6);
    expect(r.withBattery.directKWh).toBeCloseTo(1600, 6);
    expect(r.withBattery.surplusKWh).toBeCloseTo(2900, 6);
    expect(r.withBattery.gridKWh).toBeCloseTo(2400, 6);
    expect(r.value).toBeCloseTo(40, 6);
    expect(r.withBattery.selfConsumptionRatePercent).toBeCloseTo(35.556, 2);
    expect(r.withBattery.totalSavingEur).toBeCloseTo(414, 6);
    expect(r.compensationCapped).toBe(false);
    expect(r.paybackYears).toBeCloseTo(10.87, 2);
    // Paneles para cubrir el día: 1.600 / 1.500 = 1,067 kWp; 3 kWp es más de 1,5 veces → aviso
    expect(r.pvForDaytimeKWp).toBeCloseTo(1.0667, 4);
    expect(r.warnings.map((w) => w.code)).toContain("pv-oversized");
    // Batería recomendada: mín(7,9452 ; 6,5753 / 0,9 = 7,3059) / 0,9 = 8,1177 kWh
    expect(r.recommendedBatteryKWh).toBeCloseTo(8.1177, 3);
  });

  it("Ejemplo 2 · con batería de 10 kWh (DoD 90 %, rendimiento 90 %)", () => {
    // q = mín(7,9452 ; 10 · 0,9 = 9 ; 6,5753 / 0,9 = 7,3059) = 7,3059     b = 7,3059 · 0,9 = 6,5753 (toda la noche)
    // Año: batería 2.400, excedente (7,9452 − 7,3059) · 365 = 233,33, red 0 → cobertura 100 %
    // Ahorro 4.000 · 0,15 = 600 €; compensación con tope 0 (no se compra nada) → total 600 €, tope aplicado
    // Retorno (4.500 + 6.000) / 600 = 17,5 años; batería 6.000 / (600 − 414) = 32,26 años
    const r = calculateSelfConsumption({ ...house, batteryCapacityKWh: 10 });
    expect(r.hasBattery).toBe(true);
    expect(r.withBattery.fromBatteryKWh).toBeCloseTo(2400, 6);
    expect(r.withBattery.surplusKWh).toBeCloseTo(233.33, 2);
    expect(r.withBattery.gridKWh).toBeCloseTo(0, 6);
    expect(r.value).toBeCloseTo(100, 6);
    expect(r.withBattery.surplusValueEur).toBeCloseTo(0, 6);
    expect(r.compensationCapped).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("compensation-capped");
    expect(r.paybackYears).toBeCloseTo(17.5, 6);
    expect(r.batteryPaybackYears).toBeCloseTo(32.258, 2);
    // El escenario sin batería sigue disponible para comparar
    expect(r.withoutBattery.totalSavingEur).toBeCloseTo(414, 6);
  });

  it("Ejemplo 3 · batería pequeña limitada por su capacidad útil", () => {
    // Cap 5 kWh, DoD 80 % → útil 4 kWh; q = mín(7,9452 ; 4 ; 7,3059) = 4; b = 3,6 kWh/día = 1.314 kWh/año
    const r = calculateSelfConsumption({ ...house, batteryCapacityKWh: 5, batteryDepthOfDischargePercent: 80 });
    expect(r.withBattery.fromBatteryKWh).toBeCloseTo(1314, 6);
    // Red: 4.000 − 1.600 − 1.314 = 1.086
    expect(r.withBattery.gridKWh).toBeCloseTo(1086, 6);
  });

  it("Ejemplo 4 · sin excedentes: lo que sobra se pierde y no se paga", () => {
    const r = calculateSelfConsumption({ ...house, mode: "noSurplus" });
    expect(r.withBattery.surplusValueEur).toBe(0);
    expect(r.withBattery.totalSavingEur).toBeCloseTo(240, 6);
    expect(r.warnings.map((w) => w.code)).toContain("curtailed-energy");
  });

  it("Ejemplo 5 · venta sin tope", () => {
    // 2.900 · 0,06 = 174 € sin tope; con batería quedarían 233,33 · 0,06 = 14 € también sin tope
    const r = calculateSelfConsumption({ ...house, mode: "surplusSale", batteryCapacityKWh: 10 });
    expect(r.withBattery.surplusValueEur).toBeCloseTo(14, 6);
    expect(r.compensationCapped).toBe(false);
  });

  it("Sin precios no hay ahorro ni retorno", () => {
    const r = calculateSelfConsumption({ ...house, energyPriceEurKWh: null, surplusPriceEurKWh: null, pvCostEur: null });
    expect(r.withBattery.totalSavingEur).toBeNull();
    expect(r.paybackYears).toBeNull();
  });

  it("Con batería y sin su coste no se da el retorno: saldría como si fuera gratis", () => {
    const withBattery = { ...house, batteryCapacityKWh: 10 };
    const missing = calculateSelfConsumption({ ...withBattery, batteryCostEur: null });
    expect(missing.withBattery.totalSavingEur).toBeCloseTo(600, 6);
    expect(missing.paybackYears).toBeNull();
    expect(missing.steps.some((step) => step.title.includes("recuperar la inversión"))).toBe(false);
    expect(missing.warnings.map((w) => w.code)).toContain("battery-cost-missing");
    // Un coste de 0 € sí es un dato, y sin batería su coste no hace falta
    expect(calculateSelfConsumption({ ...withBattery, batteryCostEur: 0 }).paybackYears).toBeCloseTo(4500 / 600, 6);
    const none = calculateSelfConsumption({ ...house, batteryCostEur: null });
    expect(none.paybackYears).toBeCloseTo(10.87, 2);
    expect(none.warnings.map((w) => w.code)).not.toContain("battery-cost-missing");
  });

  it("Sin el precio de los excedentes avisa de que el ahorro no los cuenta", () => {
    const codes = (input: SelfConsumptionInput) => calculateSelfConsumption(input).warnings.map((w) => w.code);
    expect(codes({ ...house, surplusPriceEurKWh: null })).toContain("surplus-price-missing");
    expect(codes(house)).not.toContain("surplus-price-missing");
    expect(codes({ ...house, surplusPriceEurKWh: null, mode: "noSurplus" })).not.toContain("surplus-price-missing");
    expect(codes({ ...house, surplusPriceEurKWh: null, energyPriceEurKWh: null })).not.toContain("surplus-price-missing");
  });

  it("Producción menor que el consumo de día: todo se autoconsume", () => {
    // 1 kWp · 1.500 = 1.500 kWh; consumo de día 1.600 → directo 1.500, excedente 0
    const r = calculateSelfConsumption({ ...house, pvPeakKWp: 1, batteryCapacityKWh: 5 });
    expect(r.withBattery.directKWh).toBeCloseTo(1500, 6);
    expect(r.withBattery.surplusKWh).toBeCloseTo(0, 6);
    expect(r.withBattery.fromBatteryKWh).toBeCloseTo(0, 6);
    expect(r.warnings.map((w) => w.code)).toContain("battery-no-surplus");
  });

  it("El esquema rechaza porcentajes fuera de rango", () => {
    expect(selfConsumptionInputSchema.safeParse({ ...house, daytimeSharePercent: 120 }).success).toBe(false);
    expect(selfConsumptionInputSchema.safeParse({ ...house, batteryEfficiencyPercent: 0 }).success).toBe(false);
    expect(selfConsumptionInputSchema.safeParse(house).success).toBe(true);
  });
});

const inverter: InverterConnectionInput = {
  inverterPowerKW: 5,
  lineType: "singlePhase",
  supplyType: "singlePhase",
  powerFactor: 1,
  lengthM: 20,
  sectionMm2: 4,
  material: "copper",
  insulation: "PVC",
  mode: "compensation",
  urbanLand: true,
};

const check = (r: ReturnType<typeof calculateInverterConnection>, key: string) => r.checks.find((c) => c.key === key)!;

describe("calculateInverterConnection · ejemplos resueltos a mano", () => {
  it("Ejemplo 6 · inversor de 5 kW monofásico a 20 m con 4 mm²", () => {
    // I = 5.000 / (230 · 1) = 21,739 A       I_cable = 1,25 · 21,739 = 27,174 A
    // e = 2 · 20 · 5.000 / (48 · 4 · 230) = 200.000 / 44.160 = 4,5290 V = 1,969 % > 1,5 % → no cumple
    // Con 6 mm²: 200.000 / (48 · 6 · 230) = 3,0193 V = 1,313 % → cumple
    const r = calculateInverterConnection(inverter);
    expect(r.maxCurrentA).toBeCloseTo(21.739, 3);
    expect(r.designCurrentA).toBeCloseTo(27.174, 3);
    expect(r.dropV).toBeCloseTo(4.529, 3);
    expect(r.dropPercent).toBeCloseTo(1.9691, 3);
    expect(r.status).toBe("no-cumple");
    expect(r.minimumSectionMm2).toBe(6);
    expect(check(r, "phases").tone).toBe("ok");
    expect(check(r, "access-permit").verdict).toBe("Exenta");
    expect(check(r, "project").verdict).toBe("Memoria técnica de diseño");
    expect(check(r, "installer").verdict).toBe("Categoría básica");
    expect(check(r, "registry").verdict).toBe("De oficio");
  });

  it("Ejemplo 7 · con 6 mm² cumple", () => {
    const r = calculateInverterConnection({ ...inverter, sectionMm2: 6 });
    expect(r.dropPercent).toBeCloseTo(1.3127, 3);
    expect(r.status).toBe("cumple");
  });

  it("Ejemplo 8 · 20 kW trifásico a 30 m con 10 mm²", () => {
    // I = 20.000 / (1,7320508 · 400 · 1) = 28,868 A
    // e = 30 · 20.000 / (48 · 10 · 400) = 600.000 / 192.000 = 3,125 V = 0,781 %
    const r = calculateInverterConnection({
      ...inverter,
      inverterPowerKW: 20,
      lineType: "threePhase",
      supplyType: "threePhase",
      lengthM: 30,
      sectionMm2: 10,
    });
    expect(r.maxCurrentA).toBeCloseTo(28.868, 3);
    expect(r.dropPercent).toBeCloseTo(0.78125, 5);
    expect(r.status).toBe("cumple");
    // Más de 15 kW con excedentes: hay que pedir permisos; más de 10 kW: proyecto y especialista
    expect(check(r, "access-permit").verdict).toBe("Hay que pedirlos");
    expect(check(r, "project").verdict).toBe("Proyecto");
    expect(check(r, "installer").verdict).toBe("Categoría especialista");
  });

  it("Más de 15 kW en monofásica no se puede", () => {
    const r = calculateInverterConnection({ ...inverter, inverterPowerKW: 16, sectionMm2: 50 });
    expect(check(r, "phases").tone).toBe("fail");
    expect(r.status).toBe("no-cumple");
  });

  it("Con suministro trifásico la generación tiene que ser trifásica", () => {
    const r = calculateInverterConnection({ ...inverter, supplyType: "threePhase", sectionMm2: 6 });
    expect(check(r, "phases").tone).toBe("fail");
  });

  it("Sin excedentes: exenta de permisos y con antivertido", () => {
    const r = calculateInverterConnection({ ...inverter, mode: "noSurplus", urbanLand: false });
    expect(check(r, "access-permit").verdict).toBe("Exenta");
    expect(check(r, "anti-export")).toBeDefined();
  });

  it("Circuito dedicado: con excedentes siempre; sin ellos, por encima de 800 VA (ITC-BT-40, 4.3)", () => {
    const of = (changes: Partial<InverterConnectionInput>) => check(calculateInverterConnection({ ...inverter, ...changes }), "dedicated-circuit");
    expect(of({ inverterPowerKW: 0.6 }).verdict).toBe("Circuito dedicado");
    expect(of({ inverterPowerKW: 0.6 }).detail).toContain("tipo A, de 30 mA");
    expect(of({ mode: "noSurplus", inverterPowerKW: 0.8, powerFactor: 1 }).verdict).toBe("Puede compartir circuito");
    expect(of({ mode: "noSurplus", inverterPowerKW: 0.8, powerFactor: 1 }).detail).toContain("10 mA");
    expect(of({ mode: "noSurplus", inverterPowerKW: 0.8, powerFactor: 0.9 }).verdict).toBe("Circuito dedicado");
    expect(of({ mode: "noSurplus" }).verdict).toBe("Circuito dedicado");
  });

  it("Con excedentes fuera de suelo urbanizado hay que pedir permisos aunque sea pequeña", () => {
    const r = calculateInverterConnection({ ...inverter, urbanLand: false });
    expect(check(r, "access-permit").verdict).toBe("Hay que pedirlos");
  });

  it("Compensación por encima de 100 kW no se puede", () => {
    const r = calculateInverterConnection({ ...inverter, inverterPowerKW: 110, lineType: "threePhase", supplyType: "threePhase", sectionMm2: 240, lengthM: 5 });
    expect(check(r, "compensation").tone).toBe("fail");
    expect(check(r, "lv-limit").tone).toBe("fail");
    expect(check(r, "registry").verdict).toBe("Hay que tramitarlo");
  });

  it("El esquema valida los datos", () => {
    expect(inverterConnectionInputSchema.safeParse(inverter).success).toBe(true);
    expect(inverterConnectionInputSchema.safeParse({ ...inverter, powerFactor: 1.2 }).success).toBe(false);
  });
});
