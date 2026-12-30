import { describe, expect, it } from "vitest";
import { calculateDocRequirement, type DocRequirementInput } from "@/lib/calc/mtd-proyecto";

const base: DocRequirementInput = {
  kind: "dwelling",
  work: "new",
  hadProject: null,
  previousProjectKw: null,
  majorModification: null,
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

  describe("ampliaciones (ITC-BT-04, apdo. 3.2)", () => {
    const industry = (powerKw: number | null, more: Partial<DocRequirementInput> = {}) =>
      calculateDocRequirement({ ...base, kind: "industry", work: "extension", powerKw, ...more });

    it("con proyecto anterior: otro solo si se amplía más del 50 % de su potencia", () => {
      const over = (powerKw: number, previousProjectKw: number) => industry(powerKw, { hadProject: true, previousProjectKw });
      expect(over(105, 100)).toMatchObject({ document: "mtd", undecided: false, pending: [expect.stringContaining("inspección inicial")] });
      expect(over(45, 30)).toMatchObject({ document: "mtd", undecided: false, pending: [], inspection: { required: false, unsure: false } });
      expect(over(45.1, 30).document).toBe("project");
      expect(over(45, 30).summary).toContain("50 %");
      expect(over(30.3, 20.2).document).toBe("mtd");
    });

    it("sin proyecto anterior, cuenta el total: proyecto si pasa el límite", () => {
      expect(industry(25, { hadProject: false }).document).toBe("project");
      expect(industry(20, { hadProject: false })).toMatchObject({ document: "mtd", undecided: false });
    });

    it("sin saberlo, lo más exigente y se pregunta", () => {
      const result = industry(105);
      expect(result.document).toBe("project");
      expect(result.pending.join(" ")).toContain("se hizo con proyecto");
      expect(industry(15)).toMatchObject({ document: "mtd", undecided: false, pending: [] });
    });

    it("si se escribe solo lo ampliado, pide la potencia total", () => {
      const result = industry(5, { hadProject: true, previousProjectKw: 100 });
      expect(result.undecided).toBe(true);
      expect(result.pending.join(" ")).toContain("escribe la total");
      // Con locales húmedos el proyecto se pide igual, pero la inspección depende de la potencia
      const humid = industry(10, { hadProject: true, previousProjectKw: 200, humidOrDusty: true });
      expect(humid).toMatchObject({ document: "project", inspection: { required: false, unsure: true } });
      expect(humid.pending.join(" ")).toContain("escribe la total");
    });

    it("la potencia del proyecto anterior solo se pide si el total pasa del límite", () => {
      expect(industry(15, { hadProject: true })).toMatchObject({ document: "mtd", undecided: false, pending: [] });
      expect(industry(30, { hadProject: true }).pending.join(" ")).toContain("Falta la potencia prevista en el proyecto anterior");
    });

    it("un proyecto que no hacía falta no obliga a hacer otro", () => {
      const flat = (kind: DocRequirementInput["kind"], previousProjectKw: number, powerKw: number) => industry(powerKw, { kind, hadProject: true, previousProjectKw });
      expect(flat("dwelling", 5.75, 9.2)).toMatchObject({ document: "mtd", undecided: false, pending: [] });
      expect(flat("detachedDwelling", 25, 40).document).toBe("mtd");
      expect(flat("detachedDwelling", 45, 55).document).toBe("project");
    });

    it("con una potencia menor que la del proyecto, la inspección queda por confirmar", () => {
      expect(industry(10, { hadProject: true, previousProjectKw: 200 }).inspection).toMatchObject({ required: false, unsure: true });
    });

    it("si otra cosa pide proyecto, no se dice que basta la memoria", () => {
      const result = industry(260, { hadProject: true, previousProjectKw: 200, pool: "pool", poolKw: 6 });
      expect(result).toMatchObject({ document: "project", pending: [], inspection: { required: true, unsure: false } });
    });

    it("añadir placas no es ampliar una instalación generadora: vale el límite de 10 kW", () => {
      const solar = (generatorsKw: number) => industry(9.2, { kind: "dwelling", generators: true, generatorsKw });
      expect(solar(3)).toMatchObject({ document: "mtd", undecided: false });
      expect(solar(3).pending.join(" ")).toContain("precisa proyecto siempre");
      expect(solar(11).document).toBe("project");
    });

    it("pública concurrencia y locales húmedos: siempre, aunque tuvieran proyecto", () => {
      const more = { hadProject: true, previousProjectKw: 100 };
      expect(industry(101, { ...more, kind: "publicPremises" }).document).toBe("project");
      expect(industry(101, { ...more, humidOrDusty: true }).document).toBe("project");
    });
  });

  describe("modificaciones (ITC-BT-04, apdo. 3.2 a, y REBT, art. 2.2)", () => {
    const bar = (majorModification: boolean | null, more: Partial<DocRequirementInput> = {}) =>
      calculateDocRequirement({ ...base, kind: "publicPremises", work: "modification", majorModification, ...more });

    it("en un bar: proyecto e inspección solo si es de importancia", () => {
      expect(bar(true)).toMatchObject({ document: "project", inspection: { required: true } });
      expect(bar(false)).toMatchObject({ document: "mtd", undecided: false, pending: [], inspection: { required: false, unsure: false } });
      expect(bar(null).document).toBe("project");
      expect(bar(null).pending.join(" ")).toContain("de importancia");
    });

    it("de importancia, pero en una instalación que no precisa proyecto: memoria", () => {
      expect(bar(true, { kind: "dwelling" }).document).toBe("mtd");
    });

    it("una pequeña no pide datos que ya no hacen falta", () => {
      expect(bar(false, { kind: "garageNatural", powerKw: null })).toMatchObject({ document: "mtd", undecided: false, pending: [] });
    });

    it("lo que se añade se cuenta como nuevo", () => {
      const result = bar(false, { generators: true, generatorsKw: 15 });
      expect(result.document).toBe("project");
      expect(result.pending.join(" ")).toContain("se cuentan como nuevas");
      expect(bar(false, { pool: "pool", poolKw: 12 }).inspection.reasons).toEqual([expect.stringMatching(/^e\)/)]);
      expect(bar(false, { ev: { powerKw: 60, outdoor: false, mode4: false, existingResidentialGarage: false } }).inspection.reasons).toEqual([
        expect.stringMatching(/^h\)/),
      ]);
    });
  });
});
