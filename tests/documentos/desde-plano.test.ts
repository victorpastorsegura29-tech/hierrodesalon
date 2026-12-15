import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { dossierFromPlan } from "@/lib/documentos/desde-plano";
import { buildDocuments } from "@/lib/documentos/documentos";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { exportableUnits, extractUnit, parsePlanExtract, type PlanExtract } from "@/lib/planos/extracto";

const NOW = new Date("2026-12-15T10:00:00Z");
const DATE = "2026-12-15";

const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
const building = analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);

function extractOf(analysis: typeof flat, type: PlanExtract["unitType"]): PlanExtract {
  const unit = exportableUnits(analysis).find((item) => item.type === type);
  if (!unit) throw new Error(`No hay ${type}`);
  return extractUnit(analysis, unit.key, NOW)!;
}

describe("resumen del plano", () => {
  it("de un piso suelto copia superficie, grado y circuitos sin derivación", () => {
    const extract = extractOf(flat, "dwelling");
    const unit = flat.floors[0].analysis;
    expect(extract.areaM2).toBeCloseTo(unit.usefulAreaM2, 1);
    expect(extract.dwelling?.grade).toBe(unit.dwelling?.grade);
    expect(extract.circuits.map((circuit) => circuit.code)).toEqual(unit.circuits.map((circuit) => circuit.code));
    expect(extract.individualLine).toBeNull();
    // Los puntos de cada circuito suman los de la unidad (cuadro y teleco aparte)
    const perCircuit = extract.circuits.reduce((sum, circuit) => sum + Object.values(circuit.pointKinds).reduce((a, b) => a + (b ?? 0), 0), 0);
    const wired = Object.entries(extract.counts).filter(([kind]) => !["panel", "telecom", "ev", "ignored"].includes(kind)).reduce((sum, [, value]) => sum + (value ?? 0), 0);
    expect(perCircuit).toBe(wired);
  });

  it("de un edificio trae la derivación individual de la unidad y nombres de circuito sin la unidad", () => {
    for (const unit of exportableUnits(building)) {
      const extract = extractUnit(building, unit.key, NOW)!;
      expect(extract.circuits.length).toBe(unit.circuitIds.length);
      for (const circuit of extract.circuits) expect(circuit.code).not.toContain("·");
      expect(extract.individualLine?.lengthM ?? 0).toBeGreaterThan(0);
    }
  });

  it("se guarda y se lee igual, y rechaza lo que no lo es", () => {
    const extract = extractOf(building, "premises");
    expect(parsePlanExtract(JSON.stringify(extract))).toEqual(extract);
    expect(parsePlanExtract("{}")).toBeNull();
    expect(parsePlanExtract("no es json")).toBeNull();
    expect(parsePlanExtract(null)).toBeNull();
  });

  it("no saca nada de las zonas comunes ni de una unidad que no existe", () => {
    expect(exportableUnits(building).some((unit) => unit.type === "common")).toBe(false);
    expect(extractUnit(building, "no-existe")).toBeNull();
  });
});

describe("del plano a la memoria", () => {
  it("rellena la vivienda y respeta lo que no sale del plano", () => {
    const base = exampleDossier("dwelling", DATE);
    const extract = extractOf(flat, "dwelling");
    const { dossier, filled } = dossierFromPlan(extract, base);
    expect(dossier.holder).toEqual(base.holder);
    expect(dossier.installer).toEqual(base.installer);
    expect(dossier.link.earth).toEqual(base.link.earth);
    expect(dossier.site.address).toBe(base.site.address);
    expect(dossier.site.surfaceM2).toBeCloseTo(extract.areaM2, 2);
    expect(dossier.supply.grade).toBe(extract.dwelling!.grade);
    expect(dossier.supply.plannedPowerW).toBe(extract.dwelling!.minPowerW);
    expect(dossier.board.mainBreakerA).toBe(extract.dwelling!.mainBreakerA);
    expect(dossier.board.rcds).toHaveLength(extract.dwelling!.rcdCount);
    expect(dossier.circuits).toHaveLength(extract.circuits.length);
    dossier.circuits.forEach((circuit, index) => {
      const source = extract.circuits[index];
      expect(circuit.code).toBe(source.code);
      expect(circuit.lengthM).toBe(source.farthestM);
      expect(circuit.sectionMm2).toBe(source.sectionMm2);
      expect(circuit.protectionA).toBe(source.breakerA);
      expect(circuit.conduitMm).toBe(source.conduitMm);
      expect(circuit.dwellingCode).toBe(source.baseCode);
      expect(dossier.board.rcds.some((rcd) => rcd.id === circuit.rcdId)).toBe(true);
      expect(circuit.powerW ?? 0).toBeGreaterThan(0);
    });
    expect(dossier.bathroom.present).toBe(true);
    // La nota del croquis escrita a mano se respeta; en un borrador vacío se escribe la del plano
    expect(dossier.layoutNote).toBe(base.layoutNote);
    expect(dossierFromPlan(extract, emptyDossier(DATE)).dossier.layoutNote).toContain("«piso.dxf»");
    expect(filled.length).toBeGreaterThan(4);
    // El borrador de partida no cambia
    expect(base.circuits).toEqual(exampleDossier("dwelling", DATE).circuits);
  });

  it("la caída de tensión de cada circuito sale como en el plano", () => {
    const extract = extractOf(flat, "dwelling");
    const result = calculateDossier(dossierFromPlan(extract, emptyDossier(DATE)).dossier);
    result.circuits.forEach((item, index) => {
      expect(item.line.dropPercent).not.toBeNull();
      expect(item.line.dropPercent!).toBeCloseTo(extract.circuits[index].dropPercent, 1);
    });
  });

  it("un local de pública concurrencia del edificio lleva su derivación y cable sin humos", () => {
    const extract = extractOf(building, "premises");
    expect(extract.publicConcurrence).toBe(true);
    const { dossier, review } = dossierFromPlan(extract, emptyDossier(DATE));
    expect(dossier.kind).toBe("publicPremises");
    expect(dossier.site.use).toBe("Local comercial");
    expect(dossier.link.di.lengthM).toBe(extract.individualLine!.lengthM);
    expect(dossier.link.di.sectionMm2).toBe(extract.individualLine!.sectionMm2);
    expect(dossier.circuits.every((circuit) => circuit.cable === "ES07Z1-K (AS)" && circuit.dwellingCode === null)).toBe(true);
    expect(dossier.bathroom.present).toBe(false); // «Aseo» sin ducha
    expect(review.some((item) => item.includes("receptores reales"))).toBe(true);
  });

  it("todas las unidades del edificio dan documentos sin romperse", () => {
    for (const unit of exportableUnits(building)) {
      const { dossier } = dossierFromPlan(extractUnit(building, unit.key, NOW)!, exampleDossier("dwelling", DATE));
      const set = buildDocuments(dossier);
      expect(set.mtd.pages.length).toBeGreaterThan(0);
      expect(set.unifilar.pages.length).toBeGreaterThan(0);
      expect(set.result.circuits).toHaveLength(dossier.circuits.length);
    }
  });

  it("un uso escrito a mano no se pisa; uno automático sí", () => {
    const extract = extractOf(building, "office");
    const base = emptyDossier(DATE);
    base.site.use = "Gestoría";
    expect(dossierFromPlan(extract, base).dossier.site.use).toBe("Gestoría");
    base.site.use = "Vivienda";
    expect(dossierFromPlan(extract, base).dossier.site.use).toBe("Oficina");
  });
});
