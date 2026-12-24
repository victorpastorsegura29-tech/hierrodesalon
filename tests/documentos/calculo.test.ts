import { describe, expect, it } from "vitest";
import {
  calculateDossier,
  currentFromPower,
  dwellingCircuitPower,
  powerFromCurrent,
  worstStatus,
  type Check,
  type DossierResult,
} from "@/lib/documentos/calculo";
import { exampleDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";

// Los valores esperados están hechos a mano con las fórmulas de la cabecera de
// lib/documentos/calculo.ts y los datos de la norma:
//   cobre con PVC (70 °C): γ = 48; cobre con XLPE (90 °C): γ = 44
//   e = 2 · L · I · cos φ / (γ · S) en monofásica y √3 · L · I · cos φ / (γ · S) en trifásica

const DATE = "2026-12-14";

function dwelling(): Dossier {
  return exampleDossier("dwelling", DATE);
}

function premises(): Dossier {
  return exampleDossier("premises", DATE);
}

function find(result: DossierResult, code: string, circuitId?: string): Check | undefined {
  return result.checks.find((check) => check.code === code && (circuitId === undefined || check.circuitId === circuitId));
}

function circuitOf(result: DossierResult, id: string) {
  const entry = result.circuits.find((candidate) => candidate.circuit.id === id);
  if (!entry) throw new Error(`No está el circuito ${id}`);
  return entry;
}

describe("piezas sueltas", () => {
  it("potencia de los circuitos de vivienda: n · Pa · Fs · Fu (ITC-BT-25, tabla 1)", () => {
    expect(dwellingCircuitPower("C1", 22)).toBeCloseTo(22 * 200 * 0.75 * 0.5, 6); // 1.650 W
    expect(dwellingCircuitPower("C2", 18)).toBeCloseTo(3105, 6);
    expect(dwellingCircuitPower("C3", 2)).toBeCloseTo(4050, 6);
    expect(dwellingCircuitPower("C4", 3)).toBeCloseTo(5123.25, 6);
    expect(dwellingCircuitPower("C5", 6)).toBeCloseTo(4140, 6);
    expect(dwellingCircuitPower("C10", 1)).toBeCloseTo(2587.5, 6);
    // Sin potencia por toma: calefacción, aire acondicionado y domótica
    expect(dwellingCircuitPower("C8", 1)).toBeNull();
    expect(dwellingCircuitPower("C9", 1)).toBeNull();
    expect(dwellingCircuitPower("C11", 1)).toBeNull();
  });

  it("intensidad y potencia en monofásica y en trifásica", () => {
    expect(currentFromPower(1650, "singlePhase", 1)).toBeCloseTo(7.1739, 4);
    expect(currentFromPower(6000, "threePhase", 0.85)).toBeCloseTo(10.189, 3);
    expect(powerFromCurrent(40, "singlePhase")).toBeCloseTo(9200, 6);
    expect(powerFromCurrent(25, "threePhase")).toBeCloseTo(Math.sqrt(3) * 400 * 25, 6);
  });

  it("el peor estado manda", () => {
    expect(worstStatus([])).toBe("informativo");
    expect(worstStatus(["cumple", "informativo"])).toBe("cumple");
    expect(worstStatus(["cumple", "limite", "cumple"])).toBe("limite");
    expect(worstStatus(["limite", "no-cumple", "cumple"])).toBe("no-cumple");
  });
});

describe("controles de la instalación de vivienda", () => {
  it.each([["copper", 6, 10], ["aluminium", 10, 16]] as const)("C01: sección mínima de LGA en %s", (material, small, minimum) => {
    const d = dwelling();
    expect(find(calculateDossier(d), "lga-min-section")).toBeUndefined();
    Object.assign(d.link.lga, { present: true, material, sectionMm2: small, lengthM: 5, powerW: 10000 });
    d.link.cgp.fuseA = 25;
    expect(find(calculateDossier(d), "lga-min-section")?.status).toBe("no-cumple");
    d.link.lga.sectionMm2 = minimum;
    const result = calculateDossier(d);
    expect(find(result, "lga-min-section")?.status).toBe("cumple");
    expect(result.lga?.checks.some(check => check.code === "voltage-drop")).toBe(true);
    d.link.lga.sectionMm2 = null;
    expect(find(calculateDossier(d), "lga-min-section")?.status).toBe("limite");
  });

  it("C02: un diferencial vacío no cuenta y una salida sin protección falla", () => {
    const d = dwelling();
    for (const circuit of d.circuits) circuit.rcdId = d.board.rcds[0].id;
    expect(find(calculateDossier(d), "rcd-count")?.status).toBe("no-cumple");
    d.board.rcds = [];
    expect(find(calculateDossier(d), "rcd-missing")?.status).toBe("no-cumple");
    d.circuits = d.circuits.slice(0, 5);
    d.board.mainRcd = { present: true, ratedA: 40, sensitivityMa: 30 };
    expect(find(calculateDossier(d), "rcd-missing")).toBeUndefined();
    expect(find(calculateDossier(d), "rcd-count")?.status).toBe("cumple");
    d.board.mainRcd.sensitivityMa = 300;
    expect(find(calculateDossier(d), "rcd-count")?.status).toBe("no-cumple");
  });

  it("C02: pide revisar el posible desdoblamiento de C4 antes de exigir otro diferencial", () => {
    const d = dwelling();
    d.circuits = d.circuits.slice(0, 5);
    const c4 = d.circuits.find(circuit => circuit.dwellingCode === "C4")!;
    c4.points = 1;
    c4.protectionA = 16;
    d.circuits.push({ ...c4, id: "c4b" }, { ...c4, id: "c4c" });
    for (const circuit of d.circuits) circuit.rcdId = d.board.rcds[0].id;
    expect(find(calculateDossier(d), "rcd-count")?.status).toBe("limite");
  });

  it.each([["basic", 5750], ["high", 9200]] as const)("C03: potencia declarada en vivienda nueva %s", (grade, minimum) => {
    const d = dwelling();
    d.supply.grade = grade;
    d.supply.plannedPowerW = minimum - 1;
    const result = calculateDossier(d);
    expect(find(result, "main-grade-power")?.status).toBe("cumple");
    expect(find(result, "planned-min-power")?.status).toBe("no-cumple");
    d.supply.plannedPowerW = minimum;
    expect(find(calculateDossier(d), "planned-min-power")?.status).toBe("cumple");
    d.supply.plannedPowerW = null;
    expect(find(calculateDossier(d), "planned-min-power")?.status).toBe("limite");
    d.work = "modification";
    d.supply.plannedPowerW = 3000;
    expect(find(calculateDossier(d), "planned-min-power")).toBeUndefined();
  });

  it("C04: con Icc desconocida deja pendiente la comparación sin omitir el mínimo", () => {
    const d = dwelling();
    d.link.di.lengthM = null;
    d.board.mainBreakingKa = null;
    expect(find(calculateDossier(d), "main-breaking")?.status).toBe("limite");
    d.board.mainBreakingKa = 4.5;
    expect(find(calculateDossier(d), "main-breaking")?.status).toBe("limite");
    d.board.mainBreakingKa = 3;
    expect(find(calculateDossier(d), "main-breaking")?.status).toBe("no-cumple");
    d.link.di.lengthM = 10;
    d.board.mainBreakingKa = calculateDossier(d).shortCircuit.boardA! / 1000;
    expect(find(calculateDossier(d), "main-breaking")?.status).toBe("cumple");
  });
});

describe("ejemplo de vivienda (electrificación elevada, monofásica)", () => {
  const result = calculateDossier(dwelling());

  it("potencia prevista o instalada y suma de los receptores", () => {
    expect(result.voltageV).toBe(230);
    expect(result.installedPowerW).toBe(9200);
    expect(result.receiversPowerW).toBeCloseTo(1650 + 3105 + 4050 + 5123.25 + 4140 + 3500 + 2587.5, 6);
    expect(result.maxAdmissiblePowerW).toBeCloseTo(9200, 6);
    expect(result.diPowerW).toBe(9200);
  });

  it("derivación individual: 40 A, Iz 66 A y caída del 0,63 % (límite 1 %)", () => {
    const { di } = result;
    expect(di.designCurrentA).toBeCloseTo(40, 6);
    // Tabla 1 de la ITC-BT-19: método B, PVC, 2 conductores (columna 5), 16 mm²
    expect(di.tableAmpacityA).toBe(66);
    expect(di.ampacityA).toBe(66);
    expect(di.ampacitySource).toBe("table");
    expect(di.conductivity).toBe(48);
    // e = 2 · 14 · 40 / (48 · 16) = 1,4583 V → 0,634 %
    expect(di.dropV).toBeCloseTo(1.4583, 4);
    expect(di.dropPercent).toBeCloseTo(0.634, 3);
    expect(di.limitPercent).toBe(1);
    expect(di.status).toBe("cumple");
    expect(find(result, "di-min-section")?.status).toBe("cumple");
    expect(find(result, "di-conduit")?.status).toBe("cumple");
  });

  it("C1: la caída se calcula con el automático de 10 A y la distancia al punto más alejado", () => {
    const { line, totalDropPercent } = circuitOf(result, "c1");
    expect(line.designCurrentA).toBeCloseTo(7.1739, 4);
    expect(line.dropWithProtection).toBe(true);
    expect(line.dropCurrentA).toBe(10);
    // e = 2 · 22 · 10 / (48 · 1,5) = 6,111 V → 2,657 %
    expect(line.dropPercent).toBeCloseTo(2.657, 3);
    expect(line.limitPercent).toBe(3);
    expect(totalDropPercent).toBeCloseTo(2.657 + 0.634, 2);
    // 2,66 % está por debajo del 95 % del límite (2,85 %): cumple con margen
    expect(find(result, "voltage-drop", "c1")?.status).toBe("cumple");
  });

  it("C4 y C5 con las tomas máximas de la tabla: la fórmula supera el automático, pero solo se avisa", () => {
    const c4 = circuitOf(result, "c4");
    expect(c4.line.designCurrentA).toBeCloseTo(5123.25 / 230, 6); // 22,3 A > 20 A
    const check = find(result, "overload-load", "c4");
    expect(check?.status).toBe("informativo");
    expect(check?.reference).toBe("ITC-BT-25, apdo. 3 y tabla 1");
    expect(c4.line.status).not.toBe("no-cumple");
    expect(find(result, "overload-load", "c5")?.status).toBe("informativo");
  });

  it("cuadro, diferenciales y puesta a tierra", () => {
    expect(find(result, "main-breaking")?.status).toBe("cumple");
    expect(find(result, "main-min-dwelling")?.status).toBe("cumple");
    expect(find(result, "main-grade-power")?.status).toBe("cumple");
    expect(find(result, "rcd-count")?.status).toBe("cumple");
    expect(find(result, "rcd-missing")).toBeUndefined();
    // RA ≤ 50 V / 0,03 A = 1.666,7 Ω
    expect(result.earth.limitV).toBe(50);
    expect(result.earth.worstSensitivityMa).toBe(30);
    expect(result.earth.maxResistanceOhm).toBeCloseTo(1666.667, 3);
    expect(find(result, "earth-resistance")?.status).toBe("cumple");
    expect(find(result, "earth-measured")?.status).toBe("cumple");
    expect(find(result, "insulation")?.status).toBe("cumple");
  });

  it("circuitos con mayor caída para el apartado E.2", () => {
    expect(result.worstLightingId).toBe("c1");
    const power = result.circuits.filter((entry) => entry.circuit.use === "power");
    const worst = power.reduce((a, b) => ((b.line.dropPercent ?? 0) > (a.line.dropPercent ?? 0) ? b : a));
    expect(result.worstPowerId).toBe(worst.circuit.id);
  });

  it("el ejemplo no tiene ningún incumplimiento", () => {
    expect(result.checks.filter((check) => check.status === "no-cumple")).toEqual([]);
    expect(result.status).toBe("cumple");
  });
});

describe("ejemplo de local (trifásico)", () => {
  const result = calculateDossier(premises());

  it("derivación individual trifásica con XLPE", () => {
    const { di } = result;
    expect(result.voltageV).toBe(400);
    expect(di.loadedConductors).toBe(3);
    expect(di.designCurrentA).toBeCloseTo(15000 / (Math.sqrt(3) * 400), 6); // 21,65 A
    // Método B, XLPE, 3 conductores (columna 8), 10 mm²
    expect(di.ampacityA).toBe(60);
    expect(di.conductivity).toBe(44);
    // e = √3 · 12 · 21,65 / (44 · 10) = 1,0227 V → 0,256 %; contador individual: límite 1,5 %
    expect(di.dropPercent).toBeCloseTo(0.2557, 4);
    expect(di.limitPercent).toBe(1.5);
    expect(di.status).toBe("cumple");
  });

  it("circuito trifásico de climatización con cos φ 0,85", () => {
    const { line } = circuitOf(result, "f3");
    expect(line.designCurrentA).toBeCloseTo(10.189, 3);
    expect(line.dropWithProtection).toBe(false);
    // Método B, PVC, 3 conductores (columna 4), 2,5 mm²
    expect(line.ampacityA).toBe(18.5);
    // e = √3 · 16 · 10,189 · 0,85 / (48 · 2,5) = 2,000 V → 0,500 %; fuerza fuera de vivienda: 5 %
    expect(line.dropPercent).toBeCloseTo(0.5, 3);
    expect(line.limitPercent).toBe(5);
  });

  it("alumbrado con límite del 3 % y sin comprobaciones de vivienda", () => {
    const { line } = circuitOf(result, "a1");
    expect(line.limitPercent).toBe(3);
    expect(find(result, "main-min-dwelling")).toBeUndefined();
    expect(find(result, "rcd-count")).toBeUndefined();
    expect(result.checks.some((check) => check.code.startsWith("dwelling-"))).toBe(false);
  });

  it("no tiene incumplimientos", () => {
    expect(result.checks.filter((check) => check.status === "no-cumple")).toEqual([]);
  });
});

describe("casos que no cumplen", () => {
  it("caída excesiva: propone la sección que cumpliría", () => {
    const dossier = dwelling();
    const c1 = dossier.circuits.find((circuit) => circuit.id === "c1")!;
    c1.lengthM = 40; // 2 · 40 · 10 / (48 · 1,5) = 11,11 V → 4,83 %
    const result = calculateDossier(dossier);
    const { line } = circuitOf(result, "c1");
    expect(line.dropPercent).toBeCloseTo(4.831, 3);
    // Con 2,5 mm²: 6,667 V → 2,90 %
    expect(line.suggestedSectionMm2).toBe(2.5);
    const check = find(result, "voltage-drop", "c1");
    expect(check?.status).toBe("no-cumple");
    expect(check?.message).toContain("Con 2,5 mm² cumpliría");
    expect(result.status).toBe("no-cumple");
  });

  it("caída algo mayor del 3 % que se compensa con la derivación individual (ITC-BT-19, apdo. 2.2.2)", () => {
    const dossier = dwelling();
    dossier.circuits.find((circuit) => circuit.id === "c1")!.lengthM = 26; // 3,14 % + 0,63 % ≤ 4 %
    const result = calculateDossier(dossier);
    const check = find(result, "voltage-drop", "c1");
    expect(circuitOf(result, "c1").line.dropPercent).toBeCloseTo(3.14, 2);
    expect(check?.status).toBe("limite");
    expect(check?.message).toContain("se compensa con la derivación individual");
  });

  it("derivación individual demasiado larga", () => {
    const dossier = dwelling();
    dossier.link.di.lengthM = 400;
    const result = calculateDossier(dossier);
    expect(result.di.dropPercent).toBeGreaterThan(1);
    expect(result.di.status).toBe("no-cumple");
    expect(result.di.suggestedSectionMm2).not.toBeNull();
    expect(result.di.suggestedSectionMm2!).toBeGreaterThan(16);
  });

  it("automático mayor que lo que aguanta el cable y que lo que permite la tabla", () => {
    const dossier = dwelling();
    dossier.circuits.find((circuit) => circuit.id === "c2")!.protectionA = 25; // 2,5 mm² en B con PVC: Iz 21 A
    const result = calculateDossier(dossier);
    expect(find(result, "overload-cable", "c2")?.status).toBe("no-cumple");
    expect(find(result, "dwelling-breaker", "c2")?.status).toBe("no-cumple");
    // Ya no es el calibre de la tabla: si la carga lo supera, no cumple
    expect(find(result, "overload-load", "c2")?.status).toBe("cumple");
  });

  it("demasiadas tomas, sección pequeña y potencia por encima del máximo", () => {
    const dossier = dwelling();
    const c2 = dossier.circuits.find((circuit) => circuit.id === "c2")!;
    c2.points = 24; // máximo 20
    c2.sectionMm2 = 1.5; // mínimo 2,5
    const c9 = dossier.circuits.find((circuit) => circuit.id === "c9")!;
    c9.powerW = 6000; // máximo 5.750 W
    const result = calculateDossier(dossier);
    expect(find(result, "dwelling-points", "c2")?.status).toBe("no-cumple");
    expect(find(result, "dwelling-section", "c2")?.status).toBe("no-cumple");
    expect(find(result, "dwelling-max-power", "c9")?.status).toBe("no-cumple");
  });

  it.each([63, 25, 16])("orienta sobre selectividad sin predecir el disparo con fusibles de %i A", (fuse) => {
    const dossier = premises();
    dossier.link.di.protectionA = fuse;
    const check = find(calculateDossier(dossier), "di-fuse-selectivity");
    expect(check?.status).toBe(fuse > 25 ? "informativo" : "limite");
    expect(check?.message).toContain("antes del contador");
    expect(check?.message).toContain("curvas o tablas del fabricante");
    expect(check?.message).not.toMatch(/salta antes|se fundirían antes/);
    dossier.link.di.protectionA = null;
    expect(find(calculateDossier(dossier), "di-fuse-selectivity")).toBeUndefined();
  });

  it("pocos diferenciales y uno de sensibilidad excesiva", () => {
    const dossier = dwelling();
    dossier.board.rcds = [{ ...dossier.board.rcds[0], sensitivityMa: 300 }];
    const result = calculateDossier(dossier);
    expect(find(result, "rcd-count")?.status).toBe("no-cumple");
    expect(find(result, "rcd-sensitivity")?.status).toBe("no-cumple");
    // Los circuitos que colgaban del diferencial quitado se quedan sin él
    expect(find(result, "rcd-missing", "c4")?.status).toBe("no-cumple");
    // Con 300 mA la tierra máxima baja a 50 / 0,3 = 166,7 Ω
    expect(result.earth.maxResistanceOhm).toBeCloseTo(166.667, 3);
  });

  it("interruptor general pequeño para la electrificación elevada y con poco poder de corte", () => {
    const dossier = dwelling();
    dossier.board.mainBreakerA = 20;
    dossier.board.mainBreakingKa = 3;
    const result = calculateDossier(dossier);
    expect(find(result, "main-min-dwelling")?.status).toBe("no-cumple");
    expect(find(result, "main-grade-power")?.status).toBe("no-cumple");
    expect(find(result, "main-breaking")?.status).toBe("no-cumple");
    expect(find(result, "rcd-rated")).toBeUndefined();
  });

  it("diferencial de menor intensidad que el interruptor general", () => {
    const dossier = dwelling();
    dossier.board.rcds[0].ratedA = 25;
    expect(find(calculateDossier(dossier), "rcd-rated")?.status).toBe("no-cumple");
    const local = premises();
    local.board.mainBreakerA = 63;
    local.link.di.sectionMm2 = 25;
    // Fuera de vivienda solo se avisa
    expect(find(calculateDossier(local), "rcd-rated")?.status).toBe("limite");
  });

  it("un local sin ningún diferencial se avisa; con uno general, no", () => {
    const local = premises();
    expect(find(calculateDossier(local), "rcd-none")).toBeUndefined();
    local.board.rcds = [];
    local.board.mainRcd = { present: false, ratedA: null, sensitivityMa: null };
    expect(find(calculateDossier(local), "rcd-none")?.status).toBe("limite");
    local.board.mainRcd = { present: true, ratedA: 63, sensitivityMa: 30 };
    expect(find(calculateDossier(local), "rcd-none")).toBeUndefined();
  });

  it("dos diferenciales en serie con la misma sensibilidad no son selectivos (ITC-BT-17, apdo. 1.2)", () => {
    const local = premises();
    local.board.rcds = local.board.rcds.map((rcd) => ({ ...rcd, sensitivityMa: 30 }));
    local.board.mainRcd = { present: true, ratedA: 63, sensitivityMa: 30 };
    expect(find(calculateDossier(local), "rcd-series")?.status).toBe("limite");
    local.board.mainRcd.sensitivityMa = 300;
    expect(find(calculateDossier(local), "rcd-series")).toBeUndefined();
  });

  it("tierra alta en emplazamiento conductor (24 V) y aislamiento bajo", () => {
    const dossier = dwelling();
    dossier.link.earth.conductiveLocation = true;
    dossier.link.earth.resistanceOhm = 900;
    dossier.verification.insulationMohm = 0.3;
    const result = calculateDossier(dossier);
    expect(result.earth.limitV).toBe(24);
    expect(result.earth.maxResistanceOhm).toBeCloseTo(800, 6);
    expect(find(result, "earth-resistance")?.status).toBe("no-cumple");
    expect(find(result, "insulation")?.status).toBe("no-cumple");
  });

  it("sección de la derivación individual por debajo del mínimo", () => {
    const dossier = dwelling();
    dossier.link.di.sectionMm2 = 4;
    dossier.link.di.conduitMm = 25;
    const result = calculateDossier(dossier);
    expect(find(result, "di-min-section")?.status).toBe("no-cumple");
    expect(find(result, "di-conduit")?.status).toBe("no-cumple");
  });

  it("tubo más fino que el de la tabla 5 de la ITC-BT-21", () => {
    const dossier = dwelling();
    dossier.circuits.find((circuit) => circuit.id === "c2")!.conduitMm = 16; // 3 × 2,5 mm² empotrado: 20 mm
    expect(find(calculateDossier(dossier), "conduit", "c2")?.status).toBe("limite");
  });
});

describe("datos incompletos o fuera de tabla", () => {
  it("sin potencia prevista: la instalada es la suma de los receptores y la DI va con el interruptor general", () => {
    const dossier = dwelling();
    dossier.supply.plannedPowerW = null;
    const result = calculateDossier(dossier);
    expect(result.installedPowerW).toBeCloseTo(result.receiversPowerW, 6);
    expect(result.diPowerW).toBeCloseTo(9200, 6);
  });

  it("fusible de la LGA: no basta con In ≤ Iz, funde con 1,60 · In (GUÍA-BT-22)", () => {
    // LGA de 25 mm² Cu XLPE bajo tubo (fila B, 3 conductores): Iz = 106 A
    // Fusible de 100 A: 100 ≤ 106, pero 160 A > 1,45 · 106 = 153,7 A → como mucho 96 A
    const dossier = premises();
    dossier.link.lga = { ...dossier.link.lga, present: true, lineType: "threePhase", powerW: 30_000, lengthM: 5, sectionMm2: 25, material: "copper", insulation: "XLPE", method: "B", manualAmpacityA: null, correctionFactor: 1 };
    dossier.link.cgp = { ...dossier.link.cgp, fuseA: 100 };
    const failing = calculateDossier(dossier).lga!.checks.find((check) => check.code === "overload-cable")!;
    expect(failing.status).toBe("no-cumple");
    expect(failing.message).toContain("96 A como mucho");
    dossier.link.cgp = { ...dossier.link.cgp, fuseA: 80 };
    expect(calculateDossier(dossier).lga!.checks.find((check) => check.code === "overload-cable")!.status).toBe("cumple");
  });

  it("derivación individual enterrada: intensidad de la guía (bajo tubo) o de la ITC-BT-07 (sin tubo)", () => {
    const dossier = dwelling();
    dossier.link.di = { ...dossier.link.di, method: "D1", insulation: "XLPE", sectionMm2: 16, manualAmpacityA: null, correctionFactor: 1 };
    const conduit = calculateDossier(dossier).di;
    expect(conduit.ampacityA).toBe(100); // tabla D, 16 mm² Cu, dos conductores
    expect(conduit.checks.find((check) => check.code === "overload-cable")?.reference).toBe("ITC-BT-22 y GUÍA-BT-19, tabla D");
    dossier.link.di = { ...dossier.link.di, method: "D2" };
    // Tablas 4 y 5: se toma la menor, la del cable multiconductor (115 A · 1,225)
    expect(calculateDossier(dossier).di.ampacityA).toBeCloseTo(140.875, 6);
    dossier.link.di = { ...dossier.link.di, method: "D2", material: "aluminium" };
    expect(calculateDossier(dossier).di.ampacityA).toBeCloseTo(110.25, 6); // 90 A · 1,225
  });

  it("aluminio: la tabla no da valores y hay que escribir la intensidad admisible", () => {
    const dossier = dwelling();
    dossier.link.di.material = "aluminium";
    let result = calculateDossier(dossier);
    expect(result.di.ampacitySource).toBe("none");
    expect(find(result, "ampacity-missing")?.status).toBe("limite");
    dossier.link.di.manualAmpacityA = 55;
    result = calculateDossier(dossier);
    expect(result.di.ampacitySource).toBe("manual");
    expect(result.di.ampacityA).toBe(55);
    expect(find(result, "ampacity-missing")).toBeUndefined();
  });

  it("factor de corrección sobre la tabla", () => {
    const dossier = dwelling();
    dossier.link.di.correctionFactor = 0.8;
    const result = calculateDossier(dossier);
    expect(result.di.tableAmpacityA).toBe(66);
    expect(result.di.ampacityA).toBeCloseTo(52.8, 6);
  });

  it("circuito sin longitud ni potencia: no se calcula la caída y no se inventa nada", () => {
    const dossier = dwelling();
    const c9 = dossier.circuits.find((circuit) => circuit.id === "c9")!;
    c9.lengthM = null;
    c9.powerW = null;
    const result = calculateDossier(dossier);
    const { line } = circuitOf(result, "c9");
    expect(line.designCurrentA).toBeNull();
    expect(line.dropPercent).toBeNull();
    expect(find(result, "voltage-drop", "c9")).toBeUndefined();
    expect(find(result, "overload-load", "c9")).toBeUndefined();
  });

  it("expediente sin circuitos ni diferenciales", () => {
    const dossier = dwelling();
    dossier.circuits = [];
    dossier.board.rcds = [];
    const result = calculateDossier(dossier);
    expect(result.circuits).toEqual([]);
    expect(result.receiversPowerW).toBe(0);
    expect(result.worstLightingId).toBeNull();
    expect(result.earth.maxResistanceOhm).toBeNull();
    expect(find(result, "rcd-count")).toBeUndefined();
  });

  it("límites de la DI y de la LGA según dónde van los contadores", () => {
    const dossier = dwelling();
    dossier.link.meters.centralisations = 3;
    dossier.link.lga = { ...dossier.link.lga, present: true, powerW: 100000, lengthM: 20, sectionMm2: 95, insulation: "XLPE", method: "B", protectionA: 200 };
    dossier.link.cgp.fuseA = 200;
    let result = calculateDossier(dossier);
    expect(result.di.limitPercent).toBe(0.5); // centralizaciones parciales
    expect(result.lga?.limitPercent).toBe(1);
    expect(result.lga?.designCurrentA).toBeCloseTo(100000 / (Math.sqrt(3) * 400), 6);
    dossier.link.meters.centralisations = 1;
    result = calculateDossier(dossier);
    expect(result.di.limitPercent).toBe(1);
    expect(result.lga?.limitPercent).toBe(0.5);
  });
});
