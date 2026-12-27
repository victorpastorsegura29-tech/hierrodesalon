// En los circuitos de una vivienda, la caída de tensión se calcula con la
// intensidad nominal del automático y no con la de la carga (ITC-BT-25, apdo. 3).
// Cada ejemplo está resuelto a mano en el comentario.

import { describe, expect, it } from "vitest";
import { breakerForCurrent, calculateMaxLength, calculateMaxPower, calculateVoltageDrop, type VoltageDropInput } from "@/lib/calc/caida-tension";
import { calculateCableSection, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { cableSectionHandoff, voltageDropHandoff } from "@/lib/documentos/traer";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { DWELLING_CIRCUITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";

const line: VoltageDropInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  lengthM: 30,
  sectionMm2: 2.5,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
};

const cable: CableSectionInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  powerFactor: 1,
  lengthM: 30,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
};

const section = (changes: Partial<CableSectionInput>) => {
  const outcome = calculateCableSection({ ...cable, ...changes }, NORMATIVE_AMPACITY_DATA);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome.result;
};

describe("caída de tensión con el automático (E1)", () => {
  it("3.000 W a 30 m con 2,5 mm²: con la carga cumple, con sus 16 A no", () => {
    // Carga: 2 · 30 · 3.000 / (48 · 2,5 · 230) = 6,522 V → 2,836 %
    expect(calculateVoltageDrop(line).dropPercent).toBeCloseTo(2.836, 3);
    // Automático: 2 · 30 · 16 / (48 · 2,5) = 8 V → 3,478 %
    const result = calculateVoltageDrop({ ...line, breakerA: 16 });
    expect(result.dropPercent).toBeCloseTo(3.478, 3);
    expect(result.loadDropPercent).toBeCloseTo(2.836, 3);
    expect(result.status).toBe("no-cumple");
    // 4 mm²: 2 · 30 · 16 / (48 · 4) = 5 V → 2,174 %
    expect(result.minimumSection).toMatchObject({ sectionMm2: 4 });
    expect(result.minimumSection?.dropPercent).toBeCloseTo(2.174, 3);
  });

  it("no depende del cos φ de la carga", () => {
    const at = (powerFactor: number) => calculateVoltageDrop({ ...line, load: { kind: "current", currentA: 13, powerFactor }, breakerA: 16 }).dropPercent;
    expect(at(0.8)).toBe(at(1));
  });

  it("fuera de una vivienda el automático no cuenta", () => {
    const other = calculateVoltageDrop({ ...line, stretch: "otherPower", breakerA: 16 });
    expect(other.dropPercent).toBeCloseTo(2.836, 3);
    expect(other.dropBreakerA).toBeNull();
  });

  it("avisa si la carga pasa del automático", () => {
    const codes = (breakerA: number) => calculateVoltageDrop({ ...line, breakerA }).warnings.map((warning) => warning.code);
    expect(codes(10)).toContain("breaker-below-load");
    expect(codes(16)).not.toContain("breaker-below-load");
  });

  it("longitud máxima: a esa longitud, la caída es justo el límite", () => {
    // 6,9 · 48 · 2,5 / (2 · 16) = 25,875 m
    const { maxLengthM } = calculateMaxLength({ ...line, breakerA: 16 });
    expect(maxLengthM).toBeCloseTo(25.875, 3);
    expect(calculateVoltageDrop({ ...line, lengthM: maxLengthM, breakerA: 16 }).dropPercent).toBeCloseTo(3, 9);
  });

  it("potencia máxima: la del mayor automático con el que cumple", () => {
    const input = { ...line, lengthM: 25, powerFactor: 1, byBreaker: true };
    // I máx = 6,9 · 48 · 2,5 / (2 · 25) = 16,56 A → automático de 16 A → 3.680 W
    expect(calculateMaxPower(input)).toMatchObject({ maxBreakerA: 16, maxPowerW: 3680 });
    // Con cos φ 0,9, los mismos 16 A son 3.312 W
    expect(calculateMaxPower({ ...input, powerFactor: 0.9 }).maxPowerW).toBeCloseTo(3312, 6);
    // Fuera de una vivienda, la de la caída: 16,56 · 230 = 3.808,8 W
    expect(calculateMaxPower({ ...input, stretch: "otherPower" }).maxBreakerA).toBeNull();
    // A 100 m, ni con 6 A: avisa
    const far = calculateMaxPower({ ...input, lengthM: 100 });
    expect(far.maxBreakerA).toBeNull();
    expect(far.warnings.map((warning) => warning.code)).toContain("no-breaker-complies");
  });
});

describe("sección con el automático (E2)", () => {
  it("3.000 W a 30 m: 4 mm² y 16 A", () => {
    expect(section({})).toMatchObject({ sectionMm2: 4, breakerA: 16, dropBreakerA: 16, governing: "voltageDrop" });
    expect(section({}).voltageDropPercent).toBeCloseTo(2.174, 3);
  });

  it("fuera de una vivienda sigue con la carga", () => {
    expect(section({ stretch: "otherPower" }).dropBreakerA).toBeNull();
    expect(section({ stretch: "diSingleUser", lengthM: 10 }).dropBreakerA).toBeNull();
  });

  it("con el automático ya decidido, se respeta aunque la carga pida menos", () => {
    // C2 con 1.000 W: 16 A a 30 m → 4 mm²; con el que toca (6 A) bastaría 1,5 mm²
    expect(section({ load: { kind: "power", powerW: 1000 }, breakerA: 16 })).toMatchObject({ sectionMm2: 4, breakerA: 16 });
    expect(section({ load: { kind: "power", powerW: 1000 } })).toMatchObject({ sectionMm2: 1.5, breakerA: 6 });
  });

  it("si la carga pasa del automático, la línea se calcula para el automático y avisa", () => {
    const result = section({ load: { kind: "power", powerW: 5123 }, breakerA: 20, lengthM: 10 });
    expect(result).toMatchObject({ designCurrentA: 20, breakerA: 20 });
    expect(result.warnings.map((warning) => warning.code)).toContain("breaker-below-load");
  });

  it("la sección elegida cumple siempre con su automático, y coincide con la calculadora de caída", () => {
    for (let powerW = 500; powerW <= 9200; powerW += 300) {
      for (const lengthM of [5, 12, 20, 30, 45, 60]) {
        const result = section({ load: { kind: "power", powerW }, lengthM });
        const breakerA = breakerForCurrent(powerW / 230)!;
        expect(result.breakerA).toBe(breakerA);
        const drop = calculateVoltageDrop({ ...line, load: { kind: "power", powerW }, lengthM, sectionMm2: result.sectionMm2, breakerA });
        expect(drop.compliant).toBe(true);
        expect(drop.dropPercent).toBeCloseTo(result.voltageDropPercent, 9);
        expect(result.breakerA!).toBeLessThanOrEqual(result.correctedAmpacityA);
      }
    }
  });

  it("los circuitos de la tabla 1 de la ITC-BT-25, a 10 m, no pasan de su sección mínima por la caída", () => {
    for (const code of Object.keys(DWELLING_CIRCUITS) as DwellingCircuitCode[]) {
      const { breakerA, sectionMm2 } = DWELLING_CIRCUITS[code];
      expect(calculateVoltageDrop({ ...line, load: { kind: "current", currentA: breakerA, powerFactor: 1 }, lengthM: 10, sectionMm2, breakerA }).compliant).toBe(true);
    }
  });
});

describe("motor, reactancia y traspaso a la memoria", () => {
  it("motor de 20 A con un automático de 16 A: el cable sigue saliendo del 125 % de sus 20 A", () => {
    // 1,25 · 20 = 25 A → 4 mm² (27 A en B1 con PVC)
    const result = section({ load: { kind: "current", currentA: 20 }, loadRule: "motor", breakerA: 16, lengthM: 5 });
    expect(result.cableCurrentA).toBeCloseTo(25, 9);
    expect(result.sectionMm2).toBe(4);
  });

  it("potencia máxima con más de 120 mm²: el automático se calcula con cos φ 1, sin reactancia", () => {
    // 6,9 · 48 · 150 / (2 · 198) = 125,5 A → 125 A
    expect(calculateMaxPower({ ...line, sectionMm2: 150, lengthM: 198, powerFactor: 0.8, byBreaker: true }).maxBreakerA).toBe(125);
  });

  it("la caída lleva su automático a la memoria", () => {
    expect(voltageDropHandoff({ ...line, breakerA: 16 }).line).toMatchObject({ powerW: 3000, protectionA: 16 });
    expect(voltageDropHandoff({ ...line, stretch: "otherPower", breakerA: 16 }).line.protectionA).toBeNull();
  });

  it("si la carga pasa del automático, a la memoria va lo que deja pasar", () => {
    // C5: 4.140 W con 16 A y cos φ 0,9 → 230 · 16 · 0,9 = 3.312 W
    const input: CableSectionInput = { ...cable, load: { kind: "power", powerW: 4140 }, powerFactor: 0.9, breakerA: 16, lengthM: 10 };
    expect(cableSectionHandoff(input, section(input)).line).toMatchObject({ powerW: 3312, protectionA: 16 });
    const auto: CableSectionInput = { ...input, breakerA: undefined };
    expect(cableSectionHandoff(auto, section(auto)).line.powerW).toBe(4140);
  });
});
