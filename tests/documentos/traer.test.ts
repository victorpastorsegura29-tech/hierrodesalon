// Llevar a la memoria un circuito de E1, E2 o E10, o el cuadro de /cuadro.

import { describe, expect, it } from "vitest";
import { calculateEvCharging } from "@/lib/calc/recarga-ve";
import type { VoltageDropInput } from "@/lib/calc/caida-tension";
import { calculateCableSection, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { defaultDesign } from "@/lib/cuadro/diseno";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromDwelling } from "@/lib/cuadro/origen";
import { calculateDossier } from "@/lib/documentos/calculo";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import {
  applyHandoff,
  applyLineHandoff,
  applyPanelHandoff,
  cableSectionHandoff,
  evChargingHandoff,
  HANDOFF_MAX_AGE_MS,
  memoriaMethod,
  panelHandoff,
  parseHandoff,
  serializeHandoff,
  targetForStretch,
  voltageDropHandoff,
  type LineHandoff,
} from "@/lib/documentos/traer";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";

let counter = 0;
const makeId = (prefix: string) => `${prefix}-t${++counter}`;
const NOW = new Date("2026-12-22T10:00:00Z");

const high = buildPanel(
  setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 180, lightPoints: 34, heating: true, airConditioning: true, dryer: true, ev: true, splitC4: true }),
  [],
);

describe("de la calculadora a la memoria", () => {
  it("cada tramo va a su sitio y los métodos de la UNE se pasan a las filas de la tabla 1", () => {
    expect(targetForStretch("dwelling")).toBe("circuito");
    expect(targetForStretch("otherLighting")).toBe("circuito");
    expect(targetForStretch("diSingleUser")).toBe("di");
    expect(targetForStretch("lgaPartial")).toBe("lga");
    expect(memoriaMethod("B1")).toBe("B");
    expect(memoriaMethod("A1")).toBe("A");
    expect(memoriaMethod("E")).toBe("E");
    expect(memoriaMethod("D1")).toBe("D1");
    expect(memoriaMethod("D2")).toBe("D2");
    expect(memoriaMethod("X")).toBeNull();
  });

  it("E1 con intensidad: la potencia sale de I, la tensión y el cos φ", () => {
    const handoff = voltageDropHandoff({
      lineType: "threePhase",
      load: { kind: "current", currentA: 20, powerFactor: 0.9 },
      lengthM: 30,
      sectionMm2: 6,
      material: "copper",
      insulation: "XLPE",
      stretch: "otherPower",
    });
    expect(handoff.target).toBe("circuito");
    expect(handoff.line.powerW).toBeCloseTo(Math.sqrt(3) * 400 * 20 * 0.9, 6);
    expect(handoff.line.powerFactor).toBe(0.9);
    expect(handoff.line.method).toBeNull();
  });

  it("un circuito se añade con el siguiente código libre y avisa de lo que falta", () => {
    const dossier = emptyDossier("2026-12-22");
    const handoff = voltageDropHandoff({
      lineType: "singlePhase",
      load: { kind: "power", powerW: 2300 },
      lengthM: 18,
      sectionMm2: 2.5,
      material: "copper",
      insulation: "PVC",
      stretch: "dwelling",
    });
    const applied = applyLineHandoff(dossier, handoff, makeId);
    expect(applied.dossier.circuits).toHaveLength(dossier.circuits.length + 1);
    const added = applied.dossier.circuits.at(-1)!;
    expect(added).toMatchObject({ powerW: 2300, lengthM: 18, sectionMm2: 2.5, material: "copper", insulation: "PVC", method: "B", lineType: "singlePhase" });
    expect(added.code).toMatch(/^[CL]\d+$/);
    expect(applied.review.some((line) => line.includes("nombre"))).toBe(true);
    expect(applied.review.some((line) => line.includes("automático"))).toBe(true);
    expect(applied.sections).toEqual(["circuitos"]);
    // El expediente de partida no cambia (para «Deshacer»)
    expect(dossier.circuits).toHaveLength(applied.dossier.circuits.length - 1);
  });

  it("E2: lleva la sección elegida, el automático, el método y el factor de corrección", () => {
    const input: CableSectionInput = {
      lineType: "singlePhase",
      load: { kind: "power", powerW: 5750 },
      powerFactor: 1,
      lengthM: 20,
      material: "copper",
      insulation: "PVC",
      stretch: "dwelling",
      method: "B1",
      ambientC: null,
      groupedCircuits: 1,
    };
    const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
    if (!outcome.ok) throw new Error(outcome.message);
    const handoff = cableSectionHandoff(input, outcome.result);
    expect(handoff.line.sectionMm2).toBe(outcome.result.sectionMm2);
    expect(handoff.line.protectionA).toBe(outcome.result.breakerA);
    expect(handoff.line.method).toBe("B");
    // Sin temperatura ni agrupamiento, el factor es 1 y no se toca
    expect(handoff.line.correctionFactor).toBeNull();
    const applied = applyLineHandoff(emptyDossier("2026-12-22"), handoff, makeId);
    const added = applied.dossier.circuits.at(-1)!;
    expect(added.protectionA).toBe(outcome.result.breakerA);
    expect(applied.review.some((line) => line.includes("forma de instalación"))).toBe(false);
  });

  it("E2 hacia la derivación individual: rellena la DI, no añade circuitos", () => {
    const input: CableSectionInput = {
      lineType: "singlePhase",
      load: { kind: "power", powerW: 9200 },
      powerFactor: 1,
      lengthM: 15,
      material: "copper",
      insulation: "XLPE",
      stretch: "diSingleUser",
      method: "B1",
      ambientC: null,
      groupedCircuits: 1,
    };
    const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
    if (!outcome.ok) throw new Error(outcome.message);
    const dossier = emptyDossier("2026-12-22");
    const applied = applyLineHandoff(dossier, cableSectionHandoff(input, outcome.result), makeId);
    expect(applied.dossier.circuits).toEqual(dossier.circuits);
    expect(applied.dossier.link.di).toMatchObject({ lengthM: 15, sectionMm2: outcome.result.sectionMm2, insulation: "XLPE", powerW: 9200 });
    expect(applied.sections).toEqual(["enlace"]);
  });

  it("E2 de una línea general: los fusibles van a la CGP y no a la línea", () => {
    const input: CableSectionInput = {
      lineType: "threePhase",
      load: { kind: "power", powerW: 50_000 },
      powerFactor: 0.9,
      lengthM: 10,
      material: "copper",
      insulation: "XLPE",
      stretch: "lgaConcentrated",
      method: "B1",
      ambientC: null,
      groupedCircuits: 1,
    };
    const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
    if (!outcome.ok) throw new Error(outcome.message);
    const applied = applyLineHandoff(emptyDossier("2026-12-22"), cableSectionHandoff(input, outcome.result), makeId);
    expect(applied.dossier.link.cgp.fuseA).toBe(100);
    expect(applied.dossier.link.lga).toMatchObject({ present: true, sectionMm2: 35, method: "B", protectionA: null });
    expect(applied.filled[0]).toContain("fusibles de la CGP de 100 A");
  });

  it("E2 enterrado: bajo tubo usa la tabla de la memoria; unipolares sin tubo llevan su intensidad hecha", () => {
    const input: CableSectionInput = {
      lineType: "singlePhase",
      load: { kind: "power", powerW: 9200 },
      powerFactor: 1,
      lengthM: 20,
      material: "copper",
      insulation: "XLPE",
      stretch: "diSingleUser",
      method: "D1",
      ambientC: null,
      groupedCircuits: 1,
    };
    const carry = (data: CableSectionInput) => {
      const outcome = calculateCableSection(data, NORMATIVE_AMPACITY_DATA);
      if (!outcome.ok) throw new Error(outcome.message);
      const applied = applyLineHandoff(emptyDossier("2026-12-22"), cableSectionHandoff(data, outcome.result), makeId);
      return { result: outcome.result, applied, memoria: calculateDossier(applied.dossier) };
    };
    const conduit = carry(input);
    expect(conduit.applied.dossier.link.di).toMatchObject({ method: "D1", manualAmpacityA: null });
    expect(conduit.applied.dossier.board.mainBreakerA).toBe(conduit.result.breakerA);
    expect(conduit.memoria.di.ampacityA).toBeCloseTo(conduit.result.correctedAmpacityA, 6);

    // Sin tubo no puede ir la derivación individual (ITC-BT-15): se prueba con un circuito interior
    const direct = carry({ ...input, stretch: "otherPower", method: "D2", buriedCable: "singleCore", ambientC: 30, soilResistivityKmW: 1.2 });
    expect(direct.applied.dossier.circuits.at(-1)!.method).toBe("D2");
    expect(direct.memoria.circuits.at(-1)!.line.ampacityA).toBeCloseTo(direct.result.correctedAmpacityA, 0);
    const multi = carry({ ...input, stretch: "otherPower", method: "D2", buriedCable: "multiCore", ambientC: 30 });
    expect(multi.applied.dossier.circuits.at(-1)!.manualAmpacityA).toBeNull();
    expect(multi.memoria.circuits.at(-1)!.line.ampacityA).toBeCloseTo(multi.result.correctedAmpacityA, 1);
  });

  it("E2 con lámparas de descarga: lleva los 1,8 VA por vatio y no baja el cos φ otra vez", () => {
    const input: CableSectionInput = {
      lineType: "singlePhase",
      load: { kind: "power", powerW: 1000 },
      powerFactor: 0.9,
      lengthM: 20,
      material: "copper",
      insulation: "PVC",
      stretch: "otherLighting",
      method: "B1",
      ambientC: null,
      groupedCircuits: 1,
      loadRule: "discharge",
    };
    const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
    if (!outcome.ok) throw new Error(outcome.message);
    expect(cableSectionHandoff(input, outcome.result).line).toMatchObject({ powerW: 1800, powerFactor: 1 });
  });

  describe("con el circuito de la vivienda indicado", () => {
    const drop: VoltageDropInput = { lineType: "singlePhase", load: { kind: "power", powerW: 3000 }, lengthM: 10, sectionMm2: 2.5, material: "copper", insulation: "PVC", stretch: "dwelling", breakerA: 20, circuit: "C4" };
    const stored = (handoff: LineHandoff) => parseHandoff(serializeHandoff(handoff)) as LineHandoff;
    const carry = (handoff: LineHandoff, dossier = emptyDossier("2026-12-22")) => {
      const applied = applyLineHandoff(dossier, stored(handoff), makeId);
      return { applied, added: applied.dossier.circuits.at(-1)!, issues: calculateDossier(applied.dossier).circuits.at(-1)!.line.checks.map((check) => check.code) };
    };

    it("E1: un C4 llega como C4, y la memoria comprueba su mínimo", () => {
      const { applied, added, issues } = carry(voltageDropHandoff(drop));
      expect(added).toMatchObject({ code: "C4", name: "Lavadora, lavavajillas y termo eléctrico", dwellingCode: "C4", sectionMm2: 2.5, protectionA: 20, powerW: 3000 });
      expect(issues).toContain("dwelling-section");
      // Ya no hay código ni nombre que revisar
      expect(applied.review.some((line) => line.includes("El código y el nombre"))).toBe(false);
      expect(carry(voltageDropHandoff({ ...drop, sectionMm2: 4 })).issues).not.toContain("dwelling-section");
    });

    it("E2: también, y no se inventa los puntos", () => {
      const input: CableSectionInput = { lineType: "singlePhase", load: { kind: "power", powerW: 3000 }, powerFactor: 1, lengthM: 10, material: "copper", insulation: "PVC", stretch: "dwelling", method: "B1", ambientC: null, groupedCircuits: 1, breakerA: 20, circuit: "C4" };
      const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
      if (!outcome.ok) throw new Error(outcome.message);
      const { applied, added } = carry(cableSectionHandoff(input, outcome.result));
      expect(added).toMatchObject({ code: "C4", dwellingCode: "C4", sectionMm2: 4, points: null });
      expect(applied.review.some((line) => line.includes("puntos"))).toBe(true);
    });

    it("E2 de un motor en un C9: el tipo no quita la comprobación al 125 % (ITC-BT-47)", () => {
      const input: CableSectionInput = { lineType: "singlePhase", load: { kind: "current", currentA: 20 }, powerFactor: 0.9, lengthM: 10, material: "copper", insulation: "PVC", stretch: "dwelling", method: "B1", ambientC: null, groupedCircuits: 1, breakerA: 25, circuit: "C9", loadRule: "motor" };
      const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
      if (!outcome.ok) throw new Error(outcome.message);
      const { added, issues } = carry(cableSectionHandoff(input, outcome.result));
      expect(added).toMatchObject({ dwellingCode: "C9", load: "motor" });
      expect(issues).toContain("motor-cable");
    });

    it("los adicionales (C6, C7 y C12) llevan su código y los mínimos de su tipo", () => {
      expect(carry(voltageDropHandoff({ ...drop, circuit: "C6", breakerA: 10, sectionMm2: 1.5 })).added).toMatchObject({ code: "C6", dwellingCode: "C1", use: "lighting" });
      expect(carry(voltageDropHandoff({ ...drop, circuit: "C7", breakerA: 16 })).added).toMatchObject({ code: "C7", dwellingCode: "C2", use: "power" });
      expect(carry(voltageDropHandoff({ ...drop, circuit: "C12", breakerA: 16 })).added).toMatchObject({ code: "C12", dwellingCode: "C5" });
    });

    it("si ya hay un C4, el nuevo se distingue sin parecer de otro tipo", () => {
      const first = carry(voltageDropHandoff(drop)).applied.dossier;
      const { applied, added } = carry(voltageDropHandoff(drop), first);
      expect(added).toMatchObject({ code: "C4.2", dwellingCode: "C4" });
      expect(applied.review.some((line) => line.includes("Ya había un circuito C4"))).toBe(true);
    });

    it("en la memoria de un local no hay circuitos de vivienda", () => {
      const premises = { ...emptyDossier("2026-12-22"), kind: "premises" as const };
      const { added } = carry(voltageDropHandoff(drop), premises);
      expect(added.dwellingCode).toBeNull();
      expect(added.code).toMatch(/^L\d+$/);
    });

    it("sin indicar el circuito, la memoria avisa de que falta el tipo", () => {
      const { applied, added } = carry(voltageDropHandoff({ ...drop, circuit: undefined }));
      expect(added.dwellingCode).toBeNull();
      expect(applied.review.some((line) => line.includes("Tipo (ITC-BT-25)"))).toBe(true);
    });

    it("en un tramo que no es de vivienda, el circuito elegido antes no cuenta", () => {
      expect(carry(voltageDropHandoff({ ...drop, stretch: "otherPower" })).added.dwellingCode).toBeNull();
    });
  });

  it("E10: el C13 con su potencia, y la recarga marcada en la memoria", () => {
    const input = { mode: "dwelling", supply: "singlePhase", stationPowerW: 7360, stations: 1, dwellingPowerW: 9200, supplyLimitW: null, cable: { lengthM: 22, sectionMm2: 6, material: "copper", insulation: "PVC" } } as const;
    const result = calculateEvCharging(input);
    const handoff = evChargingHandoff(input, result);
    expect(handoff.code).toBe("C13");
    expect(handoff.evPowerKw).toBeCloseTo(7.36, 2);
    const applied = applyLineHandoff(emptyDossier("2026-12-22"), handoff, makeId);
    const added = applied.dossier.circuits.at(-1)!;
    expect(added).toMatchObject({ code: "C13", name: "Recarga del vehículo eléctrico", powerW: 7360, lengthM: 22, sectionMm2: 6 });
    expect(applied.dossier.ev).toMatchObject({ present: true, powerKw: 7.36 });
    expect(applied.sections).toContain("especiales");
    // Si ya hay un C13, el nuevo coge otro código y lo dice
    const again = applyLineHandoff(applied.dossier, handoff, makeId);
    expect(again.dossier.circuits.at(-1)!.code).not.toBe("C13");
    expect(again.review.some((line) => line.includes("Ya había un circuito C13"))).toBe(true);
  });
});

describe("del cuadro a la memoria", () => {
  it("lleva IGA, diferenciales y circuitos en el orden del carril", () => {
    const handoff = panelHandoff(high);
    expect(handoff.mainBreakerA).toBe(high.setup.mainBreakerA);
    expect(handoff.rcdCount).toBe(high.rcdCount);
    expect(handoff.circuits.map((circuit) => circuit.code)).toEqual(["C1", "C6", "C2", "C7", "C3", "C4.1", "C4.2", "C4.3", "C5", "C8", "C9", "C10", "C13"]);
    const split = handoff.circuits.find((circuit) => circuit.code === "C4.1")!;
    expect(split).toMatchObject({ dwellingCode: "C4", points: 1, breakerA: 16 });
    expect(handoff.circuits.find((circuit) => circuit.code === "C13")).toMatchObject({ dwellingCode: null, rcd: "VE", ev: true });
    expect(handoff.circuits.find((circuit) => circuit.code === "C6")).toMatchObject({ dwellingCode: "C1", use: "lighting" });
  });

  it("en la memoria: cada circuito cuelga de su diferencial y el de la recarga es de clase A", () => {
    const dossier = emptyDossier("2026-12-22");
    const applied = applyPanelHandoff(dossier, panelHandoff(high), makeId);
    const { board, circuits } = applied.dossier;
    expect(board.mainBreakerA).toBe(high.setup.mainBreakerA);
    expect(board.rcds).toHaveLength(high.rcdCount + 1);
    expect(board.rcds.at(-1)).toMatchObject({ type: "A", sensitivityMa: 30 });
    const rcdOf = (code: string) => board.rcds.findIndex((rcd) => rcd.id === circuits.find((circuit) => circuit.code === code)!.rcdId);
    expect(rcdOf("C1")).toBe(0);
    expect(rcdOf("C10")).toBe(1);
    expect(rcdOf("C13")).toBe(board.rcds.length - 1);
    expect(circuits.find((circuit) => circuit.code === "C4.2")).toMatchObject({ dwellingCode: "C4", protectionA: 16, points: 1 });
    expect(applied.dossier.ev.present).toBe(true);
    expect(applied.review.some((line) => line.includes("potencia de la recarga"))).toBe(true);
  });

  it("conserva longitud, puntos y potencia de los circuitos que ya estaban y dice cuáles desaparecen", () => {
    const base = exampleDossier("dwelling", "2026-12-22");
    const c1 = base.circuits.find((circuit) => circuit.code === "C1")!;
    const before = { ...base, circuits: [...base.circuits, { ...c1, id: "x", code: "C99" }] };
    const applied = applyPanelHandoff(before, panelHandoff(high), makeId);
    const after = applied.dossier.circuits.find((circuit) => circuit.code === "C1")!;
    expect(after).toMatchObject({ lengthM: c1.lengthM, points: c1.points, powerW: c1.powerW, method: c1.method });
    expect(applied.review.some((line) => line.includes("C99"))).toBe(true);
  });

  it("avisa si el cuadro es de vivienda y la memoria de un local", () => {
    const premises = { ...emptyDossier("2026-12-22"), kind: "premises" as const };
    const applied = applyPanelHandoff(premises, panelHandoff(high), makeId);
    expect(applied.review.some((line) => line.includes("revisa el tipo de instalación"))).toBe(true);
  });
});

describe("lo que la memoria ya tenía puesto", () => {
  it("un cuadro de electrificación elevada sube el grado y la potencia a 9.200 W", () => {
    const applied = applyPanelHandoff(emptyDossier("2026-12-22"), panelHandoff(high), makeId);
    expect(panelHandoff(high).high).toBe(true);
    expect(applied.dossier.supply).toMatchObject({ grade: "high", plannedPowerW: 9200 });
    expect(applied.filled.some((line) => line.includes("Electrificación elevada"))).toBe(true);
    expect(applied.review.some((line) => line.includes("La potencia prevista"))).toBe(true);
  });

  it("no baja ni el grado ni la potencia que ya hubiera, ni los toca en un local", () => {
    const bigger = emptyDossier("2026-12-22");
    bigger.supply = { ...bigger.supply, grade: "high", plannedPowerW: 14490 };
    expect(applyPanelHandoff(bigger, panelHandoff(high), makeId).dossier.supply).toMatchObject({ grade: "high", plannedPowerW: 14490 });
    const basic = buildPanel(setupFromDwelling({ ...defaultDesign().dwelling, areaM2: 80, heating: false, airConditioning: false, dryer: false, ev: false }), []);
    expect(panelHandoff(basic).high).toBe(false);
    expect(applyPanelHandoff(bigger, panelHandoff(basic), makeId).dossier.supply).toMatchObject({ grade: "high", plannedPowerW: 14490 });
    const premises = { ...emptyDossier("2026-12-22"), kind: "premises" as const };
    expect(applyPanelHandoff(premises, panelHandoff(high), makeId).dossier.supply).toEqual(premises.supply);
  });

  it("un cuadro guardado antes de este cambio se lee y no toca el grado", () => {
    const raw = JSON.parse(serializeHandoff(panelHandoff(high), NOW)) as Record<string, unknown>;
    delete raw.high;
    const parsed = parseHandoff(JSON.stringify(raw), NOW.getTime())!;
    expect(parsed).toMatchObject({ kind: "cuadro", high: false });
    expect(applyHandoff(emptyDossier("2026-12-22"), parsed, makeId).dossier.supply.grade).toBe("basic");
  });

  it("los circuitos nuevos del cuadro entran en monofásico aunque el suministro sea trifásico, y se dice", () => {
    const premises = exampleDossier("premises", "2026-12-22");
    expect(premises.supply.lineType).toBe("threePhase");
    const kept = premises.circuits.find((circuit) => circuit.lineType === "threePhase")!;
    const handoff = panelHandoff(high);
    handoff.circuits = [
      { ...handoff.circuits.at(-1)!, code: "F90", name: "Tomas", dwellingCode: null, ev: false, rcd: 1 },
      { ...handoff.circuits.at(-1)!, code: kept.code, name: kept.name, dwellingCode: null, ev: false, rcd: 1 },
    ];
    const applied = applyPanelHandoff(premises, handoff, makeId);
    expect(applied.dossier.circuits.map((circuit) => circuit.lineType)).toEqual(["singlePhase", "threePhase"]);
    expect(applied.review.some((line) => line.includes("monofásico"))).toBe(true);
  });

  const threePhaseDi = () =>
    voltageDropHandoff({ lineType: "threePhase", load: { kind: "power", powerW: 20000 }, lengthM: 30, sectionMm2: 16, material: "copper", insulation: "XLPE", stretch: "diSingleUser" });

  it("una derivación trifásica pone el suministro de una memoria sin empezar", () => {
    const applied = applyLineHandoff({ ...emptyDossier("2026-12-22"), kind: "premises" }, threePhaseDi(), makeId);
    expect(applied.dossier.supply).toMatchObject({ lineType: "threePhase", plannedPowerW: 20000 });
    expect(applied.filled.some((line) => line.startsWith("Suministro trifásico"))).toBe(true);
    expect(applied.review.some((line) => line.startsWith("El suministro"))).toBe(false);
    expect(calculateDossier(applied.dossier).di.voltageV).toBe(400);
  });

  it("en una memoria empezada no cambia el suministro: lo dice en «Revisa»", () => {
    const started = exampleDossier("dwelling", "2026-12-22");
    const applied = applyLineHandoff(started, threePhaseDi(), makeId);
    expect(applied.dossier.supply).toEqual(started.supply);
    expect(applied.review.some((line) => line.startsWith("El suministro") && line.includes("trifásico, 20.000 W"))).toBe(true);
  });

  it("la recarga y el motor llegan marcados, para que la memoria les pida lo suyo", () => {
    const ev = applyPanelHandoff(emptyDossier("2026-12-22"), panelHandoff(high), makeId).dossier;
    expect(calculateDossier(ev).circuits.find((entry) => entry.circuit.code === "C13")!.line.limitPercent).toBe(5);
    const input: CableSectionInput = {
      lineType: "singlePhase",
      load: { kind: "power", powerW: 4000 },
      loadRule: "motor",
      powerFactor: 0.85,
      lengthM: 10,
      material: "copper",
      insulation: "PVC",
      stretch: "otherPower",
      method: "B1",
      ambientC: null,
      groupedCircuits: 1,
    };
    const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
    if (!outcome.ok) throw new Error(outcome.message);
    const applied = applyLineHandoff({ ...emptyDossier("2026-12-22"), kind: "premises" }, cableSectionHandoff(input, outcome.result), makeId);
    expect(applied.dossier.circuits.at(-1)!.load).toBe("motor");
  });
});

describe("el encargo guardado", () => {
  it("se lee de vuelta igual y se descarta si es viejo o está roto", () => {
    const handoff = panelHandoff(high);
    const raw = serializeHandoff(handoff, NOW);
    const parsed = parseHandoff(raw, NOW.getTime() + 60_000);
    expect(parsed).toMatchObject({ ...handoff, at: NOW.toISOString() });
    expect(parseHandoff(raw, NOW.getTime() + HANDOFF_MAX_AGE_MS + 1)).toBeNull();
    expect(parseHandoff("{no", NOW.getTime())).toBeNull();
    expect(parseHandoff(JSON.stringify({ kind: "linea", at: NOW.toISOString() }), NOW.getTime())).toBeNull();
    expect(parseHandoff(null)).toBeNull();
  });

  it("applyHandoff elige cómo aplicarlo", () => {
    const line = voltageDropHandoff({ lineType: "singlePhase", load: { kind: "power", powerW: 1000 }, lengthM: 10, sectionMm2: 1.5, material: "copper", insulation: "PVC", stretch: "otherLighting" });
    const parsed = parseHandoff(serializeHandoff(line, NOW), NOW.getTime())!;
    const applied = applyHandoff(emptyDossier("2026-12-22"), parsed, makeId);
    expect(applied.dossier.circuits.at(-1)).toMatchObject({ use: "lighting", powerW: 1000 });
  });
});
