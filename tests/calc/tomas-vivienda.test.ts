// Tests de T2 · Tomas y registros por vivienda (ICT, RD 346/2011).
// Cada ejemplo está resuelto a mano en el comentario.
//
// Reglas usadas en VIVIENDAS (pendientes de VERIFICAR en lib/normativa/ict.ts).
// Las estancias se cuentan sin baños ni trasteros:
//   RTV: una toma por estancia, mínimo 2
//   Pares trenzados: un registro de toma por estancia, mínimo 2; dos de ellos con base doble (2 RJ45)
//   Coaxial: una toma por cada 2 estancias o fracción, mínimo 2
//   Un registro de terminación de red por vivienda
// Las reglas de locales y oficinas NO están cargadas.

import { describe, expect, it } from "vitest";
import { applyOutletRule, calculateOutlets, outletsInputSchema, type OutletsResult } from "@/lib/calc/tomas-vivienda";

function solve(rooms: number): OutletsResult {
  const outcome = calculateOutlets({ propertyType: "dwelling", rooms });
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.result;
}

describe("calculateOutlets · viviendas, ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · vivienda de 3 estancias (salón y dos dormitorios)", () => {
    // RTV = máx(3; 2) = 3 tomas
    // Pares trenzados = máx(3; 2) = 3 registros, 2 de ellos dobles  →  3 + 2 = 5 conectores RJ45
    // Coaxial = máx(⌈3 / 2⌉; 2) = máx(2; 2) = 2 tomas
    // Registros de toma = 3 + 3 + 2 = 8 · Registro de terminación de red: 1
    const result = solve(3);
    expect(result.rtvOutlets).toBe(3);
    expect(result.twistedPairRegisters).toBe(3);
    expect(result.twistedPairDoubleRegisters).toBe(2);
    expect(result.rj45Connectors).toBe(5);
    expect(result.coaxialOutlets).toBe(2);
    expect(result.outletRegisters).toBe(8);
    expect(result.value).toBe(8);
    expect(result.networkTerminationRegisters).toBe(1);
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
    expect(result.steps).toHaveLength(5);
  });

  it("Ejemplo 2 · estudio de 1 estancia: mandan los mínimos", () => {
    // RTV = máx(1; 2) = 2 · Pares = máx(1; 2) = 2 registros, los 2 dobles → 4 RJ45 · Coaxial = máx(1; 2) = 2
    // Registros de toma = 2 + 2 + 2 = 6
    const result = solve(1);
    expect(result.rtvOutlets).toBe(2);
    expect(result.twistedPairRegisters).toBe(2);
    expect(result.rj45Connectors).toBe(4);
    expect(result.coaxialOutlets).toBe(2);
    expect(result.outletRegisters).toBe(6);
  });

  it("Ejemplo 3 · vivienda de 5 estancias", () => {
    // RTV = 5 · Pares = 5 registros → 5 + 2 = 7 RJ45 · Coaxial = máx(⌈5 / 2⌉; 2) = 3
    // Registros de toma = 5 + 5 + 3 = 13
    const result = solve(5);
    expect(result.rtvOutlets).toBe(5);
    expect(result.rj45Connectors).toBe(7);
    expect(result.coaxialOutlets).toBe(3);
    expect(result.outletRegisters).toBe(13);
  });

  it("Ejemplo 4 · coaxial: una toma por cada dos estancias o fracción", () => {
    // 2 → 2 (mínimo) · 4 → 2 · 5 → 3 · 6 → 3 · 7 → 4
    expect([2, 4, 5, 6, 7].map((rooms) => solve(rooms).coaxialOutlets)).toEqual([2, 2, 3, 3, 4]);
  });

  it("Ejemplo 5 · 2 estancias: todo coincide con el mínimo", () => {
    const result = solve(2);
    expect([result.rtvOutlets, result.twistedPairRegisters, result.coaxialOutlets]).toEqual([2, 2, 2]);
    expect(result.outletRegisters).toBe(6);
  });

  it("applyOutletRule: redondea hacia arriba y respeta el mínimo", () => {
    expect(applyOutletRule(7, { roomsPerOutlet: 2, minimum: 2 })).toBe(4);
    expect(applyOutletRule(1, { roomsPerOutlet: 1, minimum: 2 })).toBe(2);
    expect(applyOutletRule(9, { roomsPerOutlet: 3, minimum: 1 })).toBe(3);
  });
});

describe("calculateOutlets · casos límite", () => {
  it("locales y oficinas: la regla está pendiente y no se inventa ningún resultado", () => {
    const premises = calculateOutlets({ propertyType: "premises", rooms: 2, surfaceM2: 80 });
    const office = calculateOutlets({ propertyType: "office", rooms: 4, surfaceM2: 120 });
    expect(premises.ok).toBe(false);
    expect(office.ok).toBe(false);
    if (!premises.ok) expect(premises.code).toBe("rules-pending");
  });

  it("avisa si el número de estancias es muy alto", () => {
    expect(solve(20).warnings.map((warning) => warning.code)).toEqual(["rooms-very-many"]);
    expect(solve(20).rtvOutlets).toBe(20);
  });

  it("la validación rechaza 0 estancias, decimales y locales sin superficie", () => {
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 3 }).success).toBe(true);
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 0 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 2.5 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "premises", rooms: 2 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "office", rooms: 2, surfaceM2: 0 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "garage", rooms: 2 }).success).toBe(false);
  });
});
