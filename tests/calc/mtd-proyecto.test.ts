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
  generatorsKw: null,
  fireRisk: false,
  pool: null,
  poolKw: null,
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
    const result = calculateDocRequirement({ ...base, ev: { powerKw: 22, outdoor: false, mode4: true, existingResidentialGarage: false } });
    expect(result.document).toBe("project");
    expect(result.inspection.reasons.join(" ")).toContain("h)");
  });

  it("sin potencia: avisa de lo que falta", () => {
    const result = calculateDocRequirement({ ...base, powerKw: null });
    expect(result.pending.length).toBeGreaterThan(0);
  });

  describe("generadores: cuenta su potencia, no la de la vivienda (grupo c, P > 10 kW)", () => {
    const withGenerators = (powerKw: number, generatorsKw: number | null) => calculateDocRequirement({ ...base, powerKw, generators: true, generatorsKw });

    it("vivienda de 14,49 kW con un inversor de 5 kW: basta la memoria", () => {
      expect(withGenerators(14.49, 5).document).toBe("mtd");
      expect(withGenerators(14.49, 10).document).toBe("mtd");
    });

    it("vivienda de 9,2 kW con un generador de 15 kW: proyecto", () => {
      const result = withGenerators(9.2, 15);
      expect(result.document).toBe("project");
      expect(result.findings.find((finding) => finding.group === "c")?.reason).toContain("15 kW");
    });

    it("sin su potencia no se decide: la pide", () => {
      for (const powerKw of [5, 14.49]) {
        const result = withGenerators(powerKw, null);
        expect(result.document).toBe("mtd");
        expect(result.undecided).toBe(true);
        expect(result.pending.join(" ")).toContain("potencia de los generadores");
      }
    });
  });

  it("piscina: cuenta su potencia; sin ella, solo se decide si la prevista entera no llega a 5 kW", () => {
    const pool = (powerKw: number, poolKw: number | null) => calculateDocRequirement({ ...base, powerKw, pool: "pool", poolKw });
    expect(pool(9.2, 2)).toMatchObject({ document: "mtd", undecided: false });
    expect(pool(9.2, 6).document).toBe("project");
    expect(pool(9.2, null)).toMatchObject({ document: "mtd", undecided: true });
    expect(pool(4, null)).toMatchObject({ document: "mtd", undecided: false });
    expect(pool(14.49, null).inspection).toMatchObject({ required: false, unsure: true });
  });

  describe("recarga en un garaje que ya existe de un edificio de viviendas (ITC-BT-04, apdo. 3.1)", () => {
    const garage = (changes: Partial<NonNullable<DocRequirementInput["ev"]>>, more: Partial<DocRequirementInput> = {}) =>
      calculateDocRequirement({
        ...base,
        kind: "garageForced",
        powerKw: 7.4,
        parkingSpaces: 20,
        ev: { powerKw: 7.4, outdoor: false, mode4: false, existingResidentialGarage: true, ...changes },
        ...more,
      });

    it("un cargador de 7,4 kW: basta la memoria, con ventilación forzada o natural", () => {
      expect(garage({})).toMatchObject({ document: "mtd", undecided: false, inspection: { required: false, unsure: false } });
      expect(garage({}, { kind: "garageNatural" }).document).toBe("mtd");
      expect(garage({}, { work: "extension" }).document).toBe("mtd");
    });

    it("si el garaje es nuevo o no es de viviendas, sigue pidiendo proyecto", () => {
      expect(garage({ existingResidentialGarage: false }).document).toBe("project");
      expect(garage({ existingResidentialGarage: false }, { kind: "garageNatural" }).document).toBe("project");
    });

    it("si la recarga entra en el grupo z, proyecto", () => {
      expect(garage({ powerKw: 51 }).document).toBe("project");
      expect(garage({ powerKw: 11, outdoor: true }).document).toBe("project");
      expect(garage({ mode4: true }).document).toBe("project");
    });

    it("con 25 plazas o más, la inspección queda por confirmar", () => {
      expect(garage({}, { parkingSpaces: 24 }).inspection).toMatchObject({ required: false, unsure: false });
      const result = garage({}, { parkingSpaces: 25 });
      expect(result.inspection).toMatchObject({ required: false, unsure: true });
      expect(result.pending.join(" ")).toContain("comunidad autónoma");
    });

    it("fuera de un aparcamiento la casilla no cambia nada", () => {
      expect(garage({}, { kind: "publicPremises" }).document).toBe("project");
    });
  });
});
