import { describe, expect, it } from "vitest";
import { provinceFromPostalCode, provinceToFill } from "@/lib/documentos/codigo-postal";
import { dossierFromPlan } from "@/lib/documentos/desde-plano";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import { missingData, missingFor } from "@/lib/documentos/pendientes";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { exportableUnits, extractUnit } from "@/lib/planos/extracto";

const DATE = "2026-12-18";

describe("lo que falta para el papeleo", () => {
  it("los expedientes de ejemplo están completos", () => {
    expect(missingData(exampleDossier("dwelling", DATE))).toEqual([]);
    expect(missingData(exampleDossier("premises", DATE))).toEqual([]);
  });

  it("de un plano recién traído falta lo que el plano no sabe", () => {
    const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
    const extract = extractUnit(flat, exportableUnits(flat)[0].key, new Date("2026-12-18T10:00:00Z"))!;
    const { dossier } = dossierFromPlan(extract, emptyDossier(DATE));
    const keys = missingData(dossier).map((item) => item.key);
    // El titular, la dirección, la empresa, la derivación de un piso suelto y las pruebas
    expect(keys).toEqual(
      expect.arrayContaining(["holder.name", "holder.idNumber", "site.address", "site.postalCode", "installer.company", "di.lengthM", "di.sectionMm2", "verification.insulation", "verification.earth", "signature.place"]),
    );
    // Lo que sale del plano no
    expect(keys).not.toContain("circuits");
    expect(keys).not.toContain("board.mainBreakerA");
    expect(keys).not.toContain("supply.plannedPowerW");
  });

  it("las mediciones solo las pide el boletín", () => {
    const items = missingData(emptyDossier(DATE));
    const measurements = items.filter((item) => item.measurement);
    expect(measurements.map((item) => item.key)).toEqual(["verification.insulation", "verification.earth", "verification.rcd", "verification.continuity"]);
    for (const item of measurements) expect(item.docs).toEqual(["cie"]);
    expect(missingFor(items, "mtd").some((item) => item.measurement)).toBe(false);
    // El electrodo lo describe la memoria; el NIF del instalador lo pide el certificado
    expect(missingFor(items, "mtd").map((item) => item.key)).toContain("earth.electrode");
    expect(missingFor(items, "cie").map((item) => item.key)).not.toContain("earth.electrode");
    expect(missingFor(items, "cie").map((item) => item.key)).toContain("installer.installerId");
  });

  it("cada dato dice en qué apartado y campo está", () => {
    for (const item of missingData(emptyDossier(DATE))) {
      expect(item.section).toMatch(/^(tipo|titular|emplazamiento|instalador|enlace|cuadro|circuitos|especiales|verificaciones|firma)$/);
      expect(item.label.length).toBeGreaterThan(3);
    }
  });

  it("avisa si el impreso no es el de la comunidad del código postal", () => {
    const dossier = exampleDossier("dwelling", DATE);
    dossier.site.postalCode = "28004";
    const item = missingData(dossier).find((candidate) => candidate.key === "region");
    expect(item?.label).toBe("Impreso de Comunidad de Madrid (la instalación está en Madrid)");
    dossier.region = "madrid";
    expect(missingData(dossier).some((candidate) => candidate.key === "region")).toBe(false);
  });

  it("con inspección inicial pide la referencia del organismo de control", () => {
    const dossier = exampleDossier("premises", DATE);
    dossier.verification.inspectionReference = "";
    expect(missingData(dossier).map((item) => item.key)).not.toContain("verification.inspection");
    expect(missingData(dossier, { inspectionRequired: true }).map((item) => item.key)).toContain("verification.inspection");
  });
});

describe("provincia por el código postal", () => {
  it("las dos primeras cifras son la provincia", () => {
    expect(provinceFromPostalCode("46001")).toEqual({ code: "46", name: "Valencia", community: "Comunitat Valenciana", region: "valencia" });
    expect(provinceFromPostalCode(" 03502 ")?.name).toBe("Alicante");
    expect(provinceFromPostalCode("28004")?.region).toBe("madrid");
    expect(provinceFromPostalCode("01001")?.region).toBe("euskadi");
    expect(provinceFromPostalCode("38001")?.region).toBe("canarias");
    expect(provinceFromPostalCode("26001")?.region).toBe("la-rioja");
    expect(provinceFromPostalCode("06001")?.region).toBe("extremadura");
    // Sin impreso propio: modelo general
    expect(provinceFromPostalCode("47001")).toMatchObject({ name: "Valladolid", community: "Castilla y León", region: "general" });
    expect(provinceFromPostalCode("51001")).toMatchObject({ name: "Ceuta", region: "ceuta" });
    expect(provinceFromPostalCode("52001")).toMatchObject({ name: "Melilla", region: "melilla" });
  });

  it("lo que no es un código postal no da provincia", () => {
    for (const value of ["", "4600", "460011", "00123", "53000", "99999", "46 001", "ABCDE"]) expect(provinceFromPostalCode(value)).toBeNull();
  });

  it("solo cambia la provincia vacía o la que puso la web", () => {
    expect(provinceToFill("46001", "")).toBe("Valencia");
    expect(provinceToFill("28004", "Valencia")).toBe("Madrid");
    expect(provinceToFill("46001", "Valencia")).toBeNull();
    expect(provinceToFill("46001", "València")).toBeNull();
    expect(provinceToFill("460", "")).toBeNull();
  });

  it("hay una provincia por cada código del 01 al 52", () => {
    const names = new Set<string>();
    for (let code = 1; code <= 52; code++) {
      const province = provinceFromPostalCode(`${String(code).padStart(2, "0")}001`);
      expect(province?.code).toBe(String(code).padStart(2, "0"));
      names.add(province!.name);
    }
    expect(names.size).toBe(52);
  });
});
