import { describe, expect, it } from "vitest";
import { calculateDossier, loopResistance20Ohm, simplifiedShortCircuitA } from "@/lib/documentos/calculo";
import { exampleDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";

// Ejemplo de la Guía Técnica de Aplicación del REBT, Anexo 3 (ed. sep 03, rev. 1):
// vivienda con DI de cobre de 10 mm² y 15 m, y LGA de 95 mm² y 25 m.
//   R(DI) = 0,018 · 2 · 15 / 10 = 0,054 Ω; R(LGA) = 0,018 · 2 · 25 / 95 = 0,0095 Ω
//   Icc = 0,8 · 230 / 0,0635 ≈ 2898 A

function guideExample(): Dossier {
  const dossier = exampleDossier("dwelling", "2026-12-17");
  dossier.link.lga.present = true;
  Object.assign(dossier.link.lga, { lengthM: 25, sectionMm2: 95, material: "copper" });
  Object.assign(dossier.link.di, { lengthM: 15, sectionMm2: 10, material: "copper" });
  return dossier;
}

describe("cortocircuito por el método simplificado (Guía-BT, Anexo 3)", () => {
  it("resistencia de ida y vuelta a 20 °C", () => {
    expect(loopResistance20Ohm({ lengthM: 15, sectionMm2: 10, material: "copper" })).toBeCloseTo(0.054, 6);
    expect(loopResistance20Ohm({ lengthM: 25, sectionMm2: 95, material: "copper" })).toBeCloseTo(0.009474, 5);
    expect(loopResistance20Ohm({ lengthM: 10, sectionMm2: 16, material: "aluminium" })).toBeCloseTo(0.03625, 6);
    expect(loopResistance20Ohm({ lengthM: null, sectionMm2: 10, material: "copper" })).toBeNull();
  });

  it("da el resultado del ejemplo de la Guía en el cuadro", () => {
    const result = calculateDossier(guideExample());
    // La Guía redondea R(LGA) a 0,0095 Ω y obtiene 2898 A; sin redondear sale 2899 A
    expect(result.shortCircuit.boardA).toBeGreaterThan(2890);
    expect(result.shortCircuit.boardA).toBeLessThan(2905);
    expect(result.shortCircuit.diOriginA).toBeCloseTo((0.8 * 230) / ((0.018 * 2 * 25) / 95), 3);
    expect(simplifiedShortCircuitA(0.0635)).toBeCloseTo(2897.6, 1);
  });

  it("sin LGA la resistencia es la de la derivación individual y al principio de la DI no se da", () => {
    const dossier = guideExample();
    dossier.link.lga.present = false;
    const result = calculateDossier(dossier);
    expect(result.shortCircuit.boardA).toBeCloseTo((0.8 * 230) / 0.054, 3);
    expect(result.shortCircuit.diOriginA).toBeNull();
  });

  it("avisa si el poder de corte del interruptor general es menor que la Icc del cuadro", () => {
    const dossier = guideExample();
    Object.assign(dossier.link.di, { lengthM: 2, sectionMm2: 16 });
    dossier.link.lga.present = false;
    // R = 0,018 · 4 / 16 = 0,0045 Ω → Icc ≈ 40,9 kA
    dossier.board.mainBreakingKa = 6;
    const result = calculateDossier(dossier);
    const check = result.checks.find((item) => item.code === "main-breaking");
    expect(check?.status).toBe("no-cumple");
    expect(check?.message).toContain("cortocircuito");
    expect(result.checks.find((item) => item.code === "short-circuit")?.status).toBe("informativo");
  });

  it("cumple cuando el poder de corte supera la Icc y los 4,5 kA", () => {
    const dossier = guideExample();
    dossier.board.mainBreakingKa = 6;
    const result = calculateDossier(dossier);
    expect(result.checks.find((item) => item.code === "main-breaking")?.status).toBe("cumple");
  });

  it("sin longitud de la derivación no hay Icc ni comprobación nueva", () => {
    const dossier = guideExample();
    dossier.link.di.lengthM = null;
    const result = calculateDossier(dossier);
    expect(result.shortCircuit.boardA).toBeNull();
    expect(result.checks.some((item) => item.code === "short-circuit")).toBe(false);
  });
});
