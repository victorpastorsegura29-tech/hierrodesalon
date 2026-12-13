// Tests de E5 · Circuitos mínimos de una vivienda (ITC-BT-25).
// Cada ejemplo está resuelto a mano en el comentario.
//
// Valores normativos usados (pendientes de VERIFICAR en lib/normativa/rebt.ts):
//   C1 10 A · 1,5 mm² · 30 puntos      C2 16 A · 2,5 mm² · 20 tomas      C3 25 A · 6 mm² · 2 tomas
//   C4 20 A · 4 mm² · 3 tomas          C5 16 A · 2,5 mm² · 6 tomas
//   C6 = adicional de C1 por cada 30 puntos de luz
//   C7 = adicional de C2 por cada 20 tomas, o si la superficie útil supera 160 m²
//   C8 calefacción · C9 aire acondicionado · C10 secadora · C11 automatización
//   C12 = adicional de C5 cuando sus tomas exceden de 6
//   Un diferencial de 30 mA, como mínimo, por cada 5 circuitos
//   Básica 5.750 W (25 A a 230 V) · Elevada 9.200 W (40 A a 230 V)

import { describe, expect, it } from "vitest";
import {
  calculateDwellingCircuits,
  dwellingCircuitsInputSchema,
  type DwellingCircuitsInput,
} from "@/lib/calc/circuitos-vivienda";

/** Vivienda de partida: 90 m², sin equipos especiales. */
const base: DwellingCircuitsInput = {
  surfaceM2: 90,
  lightPoints: 20,
  generalSockets: 18,
  wetSockets: 5,
  electricHeating: false,
  airConditioning: false,
  dryer: false,
  automation: false,
  evCharging: false,
};

const codes = (input: DwellingCircuitsInput) =>
  calculateDwellingCircuits(input).circuits.map((circuit) => (circuit.count > 1 ? `${circuit.count}x${circuit.code}` : circuit.code));

describe("calculateDwellingCircuits · ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · vivienda básica: los cinco circuitos obligatorios", () => {
    // 20 puntos de luz ≤ 30 · 18 tomas ≤ 20 · 5 tomas de baño y cocina ≤ 6 · 90 m² ≤ 160 m²
    // → C1 a C5 = 5 circuitos · electrificación básica · ⌈5 / 5⌉ = 1 diferencial
    const result = calculateDwellingCircuits(base);
    expect(codes(base)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
    expect(result.totalCircuits).toBe(5);
    expect(result.value).toBe(5);
    expect(result.grade).toBe("basic");
    expect(result.minPowerW).toBe(5750);
    expect(result.mainBreakerA).toBeCloseTo(25, 9);
    expect(result.rcdCount).toBe(1);
    expect(result.rcdSensitivityMa).toBe(30);
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 2 · con aire acondicionado y secadora: elevada y dos diferenciales", () => {
    // C1 a C5 + C9 + C10 = 7 circuitos · ⌈7 / 5⌉ = 2 diferenciales · elevada: 9.200 W → 40 A
    const input = { ...base, airConditioning: true, dryer: true };
    const result = calculateDwellingCircuits(input);
    expect(codes(input)).toEqual(["C1", "C2", "C3", "C4", "C5", "C9", "C10"]);
    expect(result.totalCircuits).toBe(7);
    expect(result.grade).toBe("high");
    expect(result.reasons).toEqual(["airConditioning", "dryer"]);
    expect(result.minPowerW).toBe(9200);
    expect(result.mainBreakerA).toBeCloseTo(40, 9);
    expect(result.rcdCount).toBe(2);
  });

  it("Ejemplo 3 · 35 puntos de luz: hace falta un C6", () => {
    // C6 = ⌈35 / 30⌉ − 1 = 2 − 1 = 1  →  6 circuitos · elevada · ⌈6 / 5⌉ = 2 diferenciales
    const input = { ...base, lightPoints: 35 };
    const result = calculateDwellingCircuits(input);
    expect(codes(input)).toEqual(["C1", "C2", "C3", "C4", "C5", "C6"]);
    expect(result.grade).toBe("high");
    expect(result.reasons).toEqual(["manyLightPoints"]);
    expect(result.rcdCount).toBe(2);
    // El C6 tiene las mismas características que el C1
    const c6 = result.circuits.find((circuit) => circuit.code === "C6");
    expect(c6).toMatchObject({ breakerA: 10, sectionMm2: 1.5, maxPoints: 30, conduitMm: 16 });
  });

  it("Ejemplo 4 · vivienda de 180 m² con 15 tomas: C7 por superficie", () => {
    // 15 tomas ≤ 20, pero 180 m² > 160 m²  →  C7 = máx(0; 1) = 1
    const input = { ...base, surfaceM2: 180, generalSockets: 15 };
    const result = calculateDwellingCircuits(input);
    expect(codes(input)).toEqual(["C1", "C2", "C3", "C4", "C5", "C7"]);
    expect(result.reasons).toEqual(["largeSurface"]);
    expect(result.circuits.find((circuit) => circuit.code === "C7")?.reason).toBe("Superficie útil mayor de 160 m²");
  });

  it("Ejemplo 5 · vivienda grande con todo", () => {
    // 200 m² · 70 puntos de luz · 45 tomas · 14 tomas de baño y cocina · los cuatro equipos
    //   C6  = ⌈70 / 30⌉ − 1 = 3 − 1 = 2
    //   C7  = máx(⌈45 / 20⌉ − 1; 1) = máx(2; 1) = 2
    //   C12 = ⌈14 / 6⌉ − 1 = 3 − 1 = 2
    //   Total = 5 + 2 + 2 + 4 (C8, C9, C10, C11) + 2 = 15 circuitos  →  ⌈15 / 5⌉ = 3 diferenciales
    const input: DwellingCircuitsInput = {
      surfaceM2: 200,
      lightPoints: 70,
      generalSockets: 45,
      wetSockets: 14,
      electricHeating: true,
      airConditioning: true,
      dryer: true,
      automation: true,
      evCharging: false,
    };
    const result = calculateDwellingCircuits(input);
    expect(codes(input)).toEqual(["C1", "C2", "C3", "C4", "C5", "2xC6", "2xC7", "C8", "C9", "C10", "C11", "2xC12"]);
    expect(result.totalCircuits).toBe(15);
    expect(result.rcdCount).toBe(3);
    expect(result.reasons).toHaveLength(8);
  });

  it("características de los circuitos básicos según la tabla de normativa", () => {
    const result = calculateDwellingCircuits(base);
    const byCode = Object.fromEntries(result.circuits.map((circuit) => [circuit.code, circuit]));
    expect(byCode.C1).toMatchObject({ breakerA: 10, sectionMm2: 1.5, maxPoints: 30 });
    expect(byCode.C2).toMatchObject({ breakerA: 16, sectionMm2: 2.5, maxPoints: 20 });
    expect(byCode.C3).toMatchObject({ breakerA: 25, sectionMm2: 6, maxPoints: 2 });
    expect(byCode.C4).toMatchObject({ breakerA: 20, sectionMm2: 4, maxPoints: 3 });
    expect(byCode.C5).toMatchObject({ breakerA: 16, sectionMm2: 2.5, maxPoints: 6 });
  });
});

describe("calculateDwellingCircuits · casos límite", () => {
  it("justo en el máximo no hace falta circuito adicional; con uno más, sí", () => {
    // 30 puntos → ⌈30 / 30⌉ − 1 = 0 · 31 → 1 · 60 → 1 · 61 → 2
    const c6 = (lightPoints: number) =>
      calculateDwellingCircuits({ ...base, lightPoints }).circuits.find((circuit) => circuit.code === "C6")?.count ?? 0;
    expect([30, 31, 60, 61].map(c6)).toEqual([0, 1, 1, 2]);
    // 20 tomas → 0 · 21 → 1 · 45 → 2
    const c7 = (generalSockets: number) =>
      calculateDwellingCircuits({ ...base, generalSockets }).circuits.find((circuit) => circuit.code === "C7")?.count ?? 0;
    expect([20, 21, 45].map(c7)).toEqual([0, 1, 2]);
    // 6 tomas → 0 · 7 → 1 · 13 → 2
    const c12 = (wetSockets: number) =>
      calculateDwellingCircuits({ ...base, wetSockets }).circuits.find((circuit) => circuit.code === "C12")?.count ?? 0;
    expect([6, 7, 13].map(c12)).toEqual([0, 1, 2]);
  });

  it("160 m² justos no obligan a C7; 160,5 m² sí", () => {
    expect(calculateDwellingCircuits({ ...base, surfaceM2: 160 }).grade).toBe("basic");
    expect(calculateDwellingCircuits({ ...base, surfaceM2: 160.5 }).grade).toBe("high");
  });

  it("diferenciales: 10 circuitos → 2, 11 circuitos → 3", () => {
    // 5 básicos + C6 + C8 + C9 + C10 + C11 = 10      y con un C12 más = 11
    const ten = { ...base, lightPoints: 31, electricHeating: true, airConditioning: true, dryer: true, automation: true };
    expect(calculateDwellingCircuits(ten).totalCircuits).toBe(10);
    expect(calculateDwellingCircuits(ten).rcdCount).toBe(2);
    expect(calculateDwellingCircuits({ ...ten, wetSockets: 7 }).totalCircuits).toBe(11);
    expect(calculateDwellingCircuits({ ...ten, wetSockets: 7 }).rcdCount).toBe(3);
  });

  it("avisa de datos poco habituales sin bloquear", () => {
    expect(calculateDwellingCircuits({ ...base, surfaceM2: 5 }).warnings.map((w) => w.code)).toEqual(["surface-unusual"]);
    expect(calculateDwellingCircuits({ ...base, lightPoints: 0 }).warnings.map((w) => w.code)).toEqual(["no-points"]);
    expect(calculateDwellingCircuits({ ...base, generalSockets: 400 }).warnings.map((w) => w.code)).toEqual(["points-very-many"]);
    // Con 0 puntos de luz siguen saliendo los cinco circuitos básicos
    expect(calculateDwellingCircuits({ ...base, lightPoints: 0 }).totalCircuits).toBe(5);
  });

  it("la validación rechaza superficies de 0, negativos y números de tomas con decimales", () => {
    expect(dwellingCircuitsInputSchema.safeParse(base).success).toBe(true);
    expect(dwellingCircuitsInputSchema.safeParse({ ...base, surfaceM2: 0 }).success).toBe(false);
    expect(dwellingCircuitsInputSchema.safeParse({ ...base, lightPoints: -1 }).success).toBe(false);
    expect(dwellingCircuitsInputSchema.safeParse({ ...base, generalSockets: 12.5 }).success).toBe(false);
    expect(dwellingCircuitsInputSchema.safeParse({ ...base, wetSockets: null }).success).toBe(false);
  });

  it("recarga de vehículo eléctrico en unifamiliar: electrificación elevada y aviso del C13", () => {
    // Vivienda básica + recarga de VE → elevada (ITC-BT-10, apdo. 2.1.2), 9.200 W.
    // El C13 no se añade a la tabla: se avisa de que va aparte, con su propio diferencial (ITC-BT-52).
    const result = calculateDwellingCircuits({ ...base, evCharging: true });
    expect(result.grade).toBe("high");
    expect(result.minPowerW).toBe(9200);
    expect(result.reasons).toEqual(["evCharging"]);
    expect(result.totalCircuits).toBe(5);
    expect(result.warnings.map((warning) => warning.code)).toContain("c13-not-included");
  });
});
