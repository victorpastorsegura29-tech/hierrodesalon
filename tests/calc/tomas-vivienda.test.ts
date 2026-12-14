// Tests de T2 · Registros de toma por vivienda, local u oficina (ICT).
// Cada ejemplo está resuelto a mano en el comentario.
//
// Reglas en VIVIENDAS (RD 346/2011, Anexo III, apdo. 5.13.a, redacción de la Orden
// ECE/983/2019, y Anexo I, apdo. 3.5.1). Las estancias se cuentan sin baños ni trasteros:
//   En cada una de las 2 estancias principales: 2 pares trenzados + 1 coaxial TBA + 1 coaxial RTV
//   En una de ellas (el salón): 1 de fibra óptica
//   En cada una del resto: 1 pares trenzados + 1 coaxial RTV
//   Junto al PAU: 1 registro configurable
//   Tomas de RTV: mínimo 2 en la vivienda
// Locales y oficinas con distribución definida: 1 de pares por estancia (Anexo II 3.5.1.b)
// + 1 coaxial TBA + 1 coaxial RTV (VERIFICAR); sin distribución, ninguno (3.5.1.c).

import { describe, expect, it } from "vitest";
import { calculateOutlets, outletsInputSchema, type OutletsResult } from "@/lib/calc/tomas-vivienda";

function dwelling(rooms: number): OutletsResult {
  return calculateOutlets({ propertyType: "dwelling", rooms }).result;
}

describe("calculateOutlets · viviendas, ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · vivienda de 3 estancias (salón, cocina y un dormitorio)", () => {
    // Principales = mín(3; 2) = 2 · resto = 1
    // Pares = 2·2 + 1·1 = 5 · TBA = 1·2 = 2 · RTV = máx(2 + 1; 2) = 3 · fibra = 1 · configurable = 1
    // Total = 5 + 2 + 3 + 1 + 1 = 12
    const result = dwelling(3);
    expect(result.mainRooms).toBe(2);
    expect(result.otherRooms).toBe(1);
    expect(result.twistedPairRegisters).toBe(5);
    expect(result.tbaRegisters).toBe(2);
    expect(result.rtvRegisters).toBe(3);
    expect(result.fiberRegisters).toBe(1);
    expect(result.configurableRegisters).toBe(1);
    expect(result.totalRegisters).toBe(12);
    expect(result.value).toBe(12);
    expect(result.status).toBe("informativo");
    expect(result.warnings).toEqual([]);
    expect(result.steps).toHaveLength(6);
  });

  it("Ejemplo 2 · vivienda de 5 estancias (salón, cocina y tres dormitorios)", () => {
    // Principales 2 · resto 3
    // Pares = 4 + 3 = 7 · TBA = 2 · RTV = 2 + 3 = 5 · fibra 1 · configurable 1 · Total = 16
    const result = dwelling(5);
    expect([result.twistedPairRegisters, result.tbaRegisters, result.rtvRegisters, result.fiberRegisters]).toEqual([7, 2, 5, 1]);
    expect(result.totalRegisters).toBe(16);
  });

  it("Ejemplo 3 · 2 estancias: solo las principales", () => {
    // Pares = 4 · TBA = 2 · RTV = máx(2; 2) = 2 · fibra 1 · configurable 1 · Total = 10
    const result = dwelling(2);
    expect([result.twistedPairRegisters, result.tbaRegisters, result.rtvRegisters]).toEqual([4, 2, 2]);
    expect(result.otherRooms).toBe(0);
    expect(result.totalRegisters).toBe(10);
  });

  it("Ejemplo 4 · estudio de 1 estancia: manda el mínimo de 2 tomas de RTV y avisa", () => {
    // Principales = 1 · resto 0
    // Pares = 2 · TBA = 1 · RTV = máx(1; 2) = 2 · fibra 1 · configurable 1 · Total = 7
    const result = dwelling(1);
    expect([result.twistedPairRegisters, result.tbaRegisters, result.rtvRegisters]).toEqual([2, 1, 2]);
    expect(result.totalRegisters).toBe(7);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["single-room"]);
  });

  it("Ejemplo 5 · cada estancia más allá de la segunda suma 2 registros (pares + RTV)", () => {
    // 2 → 10 · 3 → 12 · 4 → 14 · 6 → 18 · 8 → 22
    expect([2, 3, 4, 6, 8].map((rooms) => dwelling(rooms).totalRegisters)).toEqual([10, 12, 14, 18, 22]);
  });
});

describe("calculateOutlets · locales y oficinas", () => {
  it("local con la distribución definida y 3 estancias: 3 de pares + 1 TBA + 1 RTV = 5", () => {
    const result = calculateOutlets({ propertyType: "premises", layoutDefined: true, rooms: 3 }).result;
    expect([result.twistedPairRegisters, result.tbaRegisters, result.rtvRegisters]).toEqual([3, 1, 1]);
    expect(result.fiberRegisters).toBe(0);
    expect(result.configurableRegisters).toBe(0);
    expect(result.totalRegisters).toBe(5);
    expect(result.warnings).toEqual([]);
  });

  it("oficina diáfana definida como 1 estancia: 1 + 1 + 1 = 3", () => {
    expect(calculateOutlets({ propertyType: "office", layoutDefined: true, rooms: 1 }).result.totalRegisters).toBe(3);
  });

  it("sin la distribución definida: ningún registro y aviso", () => {
    const result = calculateOutlets({ propertyType: "office", layoutDefined: false }).result;
    expect(result.totalRegisters).toBe(0);
    expect(result.rooms).toBeNull();
    expect(result.warnings.map((warning) => warning.code)).toEqual(["layout-undefined"]);
  });
});

describe("calculateOutlets · casos límite", () => {
  it("avisa si el número de estancias es muy alto", () => {
    const result = dwelling(20);
    expect(result.warnings.map((warning) => warning.code)).toEqual(["rooms-very-many"]);
    expect(result.rtvRegisters).toBe(20);
  });

  it("la validación rechaza 0 estancias, decimales, locales sin indicar la distribución y distribución definida sin estancias", () => {
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 3 }).success).toBe(true);
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 0 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "dwelling", rooms: 2.5 }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "premises" }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "office", layoutDefined: true }).success).toBe(false);
    expect(outletsInputSchema.safeParse({ propertyType: "office", layoutDefined: true, rooms: 4 }).success).toBe(true);
    expect(outletsInputSchema.safeParse({ propertyType: "office", layoutDefined: false }).success).toBe(true);
    expect(outletsInputSchema.safeParse({ propertyType: "garage", rooms: 2 }).success).toBe(false);
  });
});
