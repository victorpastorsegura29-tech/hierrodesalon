import { describe, expect, it } from "vitest";
import { calculateDocRequirement, type DocRequirementInput } from "@/lib/calc/mtd-proyecto";

const base: DocRequirementInput = {
  kind: "dwelling",
  work: "new",
  powerKw: 9.2,
  parkingSpaces: null,
  humidOrDusty: false,
  wet: false,
  generators: false,
  fireRisk: false,
  pool: null,
  ev: null,
};

describe("E12 · ¿MTD o proyecto? (ITC-BT-04 y 05)", () => {
  it("vivienda de 9,2 kW: memoria técnica, sin inspección", () => {
    const result = calculateDocRequirement(base);
    expect(result.document).toBe("mtd");
    expect(result.inspection.required).toBe(false);
  });

  it("unifamiliar: proyecto por encima de 50 kW", () => {
    expect(calculateDocRequirement({ ...base, kind: "detachedDwelling", powerKw: 50 }).document).toBe("mtd");
    expect(calculateDocRequirement({ ...base, kind: "detachedDwelling", powerKw: 50.1 }).document).toBe("project");
  });

  it("pública concurrencia: proyecto e inspección inicial siempre", () => {
    const result = calculateDocRequirement({ ...base, kind: "publicPremises", powerKw: 3 });
    expect(result.document).toBe("project");
    expect(result.inspection.required).toBe(true);
  });

  it("aparcamiento natural: proyecto con más de 5 plazas; inspección desde 25", () => {
    const five = calculateDocRequirement({ ...base, kind: "garageNatural", powerKw: 5, parkingSpaces: 5 });
    const six = calculateDocRequirement({ ...base, kind: "garageNatural", powerKw: 5, parkingSpaces: 6 });
    const thirty = calculateDocRequirement({ ...base, kind: "garageNatural", powerKw: 5, parkingSpaces: 30 });
    expect(five.document).toBe("mtd");
    expect(six.document).toBe("project");
    expect(six.inspection.required).toBe(false);
    expect(thirty.inspection.required).toBe(true);
  });

  it("industria de 120 kW: proyecto e inspección inicial", () => {
    const result = calculateDocRequirement({ ...base, kind: "industry", powerKw: 120 });
    expect(result.document).toBe("project");
    expect(result.inspection.required).toBe(true);
  });

  it("recarga en modo 4: proyecto e inspección", () => {
    const result = calculateDocRequirement({ ...base, ev: { powerKw: 22, outdoor: false, mode4: true } });
    expect(result.document).toBe("project");
    expect(result.inspection.reasons.join(" ")).toContain("h)");
  });

  it("sin potencia: avisa de lo que falta", () => {
    const result = calculateDocRequirement({ ...base, powerKw: null });
    expect(result.pending.length).toBeGreaterThan(0);
  });
});
