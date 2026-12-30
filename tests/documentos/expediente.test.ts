import { describe, expect, it } from "vitest";
import {
  assignDwellingRcds,
  dossierSchema,
  dwellingCircuit,
  dwellingStarter,
  emptyDossier,
  exampleDossier,
  gradeDefaults,
  parseDossier,
  setInsulation,
  setMeasuredEarth,
} from "@/lib/documentos/expediente";

const DATE = "2026-12-14";

describe("expedientes de partida", () => {
  it("el vacío y los ejemplos cumplen la forma de los borradores", () => {
    expect(dossierSchema.safeParse(emptyDossier(DATE)).success).toBe(true);
    expect(dossierSchema.safeParse(exampleDossier("dwelling", DATE)).success).toBe(true);
    expect(dossierSchema.safeParse(exampleDossier("premises", DATE)).success).toBe(true);
  });

  it("los ejemplos llevan datos que se ven inventados", () => {
    for (const name of ["dwelling", "premises"] as const) {
      const dossier = exampleDossier(name, DATE);
      expect(dossier.holder.name).toContain("Ejemplo");
      expect(dossier.installer.company).toContain("Ejemplo");
      expect(dossier.installer.installerName).toContain("Ejemplo");
      expect(dossier.holder.idNumber).toBe("00000000T");
      expect(dossier.signature.date).toBe(DATE);
    }
  });

  it("potencia e interruptor general de cada electrificación (ITC-BT-10)", () => {
    expect(gradeDefaults("basic")).toEqual({ plannedPowerW: 5750, mainBreakerA: 25 });
    expect(gradeDefaults("high")).toEqual({ plannedPowerW: 9200, mainBreakerA: 40 });
  });

  it("circuito de vivienda con los mínimos de la ITC-BT-25", () => {
    const c2 = dwellingCircuit("C2", { id: "x" });
    expect(c2).toMatchObject({ id: "x", code: "C2", dwellingCode: "C2", points: 18, sectionMm2: 2.5, protectionA: 16, conduitMm: 20, use: "power" });
    expect(c2.powerW).toBeCloseTo(3105, 6);
    expect(dwellingCircuit("C1").use).toBe("lighting");
    // Sin potencia por toma: se parte de una potencia típica
    expect(dwellingCircuit("C9")).toMatchObject({ points: null, powerW: 3500, sectionMm2: 6, protectionA: 25 });
    expect(dwellingCircuit("C2", { points: 10 }).powerW).toBeCloseTo(10 * 3450 * 0.2 * 0.25, 6);
  });

  it("circuitos de partida con un diferencial por cada cinco circuitos", () => {
    const basic = dwellingStarter([], 25, (index) => `c${index}`);
    expect(basic.circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
    expect(basic.rcds).toHaveLength(1);
    expect(basic.rcds[0]).toMatchObject({ id: "id1", ratedA: 40, sensitivityMa: 30 });

    const high = dwellingStarter(["C9", "C10", "C1"], 63, (index) => `c${index}`);
    expect(high.circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C3", "C4", "C5", "C9", "C10"]);
    expect(high.rcds.map((rcd) => rcd.id)).toEqual(["id1", "id2"]);
    // El diferencial no puede ser menor que el interruptor general
    expect(high.rcds.every((rcd) => rcd.ratedA === 63)).toBe(true);
    const ids = new Set(high.rcds.map((rcd) => rcd.id));
    expect(high.circuits.every((circuit) => ids.has(circuit.rcdId))).toBe(true);
    // Lavadora, aire y secadora juntos detrás del segundo diferencial; luz y tomas en el primero
    const byRcd = (rcdId: string) => high.circuits.filter((circuit) => circuit.rcdId === rcdId).map((circuit) => circuit.code);
    expect(byRcd("id1")).toEqual(["C1", "C2", "C3", "C5"]);
    expect(byRcd("id2")).toEqual(["C4", "C9", "C10"]);
  });

  it("separa los circuitos conflictivos en el último diferencial sin pasar de cinco por diferencial", () => {
    const ids = ["id1", "id2", "id3"];
    // Un solo diferencial: todos en él
    expect(assignDwellingRcds(["C1", "C9"], ["id1"])).toEqual(["id1", "id1"]);
    // Con calefacción también
    expect(assignDwellingRcds(["C1", "C2", "C3", "C4", "C5", "C8"], ["id1", "id2"])).toEqual(["id1", "id1", "id1", "id2", "id1", "id2"]);
    // Muchos generales: se reparten por turnos en los primeros y los conflictivos van al último
    // Los adicionales (C6, C7, C12) llegan con el código de su circuito base
    const codes = ["C1", "C2", "C3", "C4", "C5", "C1", "C2", "C8", "C9", "C10", "C11", "C5"] as const;
    const result = assignDwellingRcds(codes, ids);
    const on = (id: string) => codes.filter((_, index) => result[index] === id);
    expect(on("id3")).toEqual(["C4", "C8", "C9", "C10"]);
    expect([...on("id1"), ...on("id2")].sort()).toEqual(["C1", "C1", "C11", "C2", "C2", "C3", "C5", "C5"]);
    expect(ids.every((id) => on(id).length <= 5)).toBe(true);
    // Si no caben, ninguno pasa de cinco: los que sobran van donde haya sitio
    const crowded = ["C1", "C2", "C3", "C5", "C1", "C2", "C11", "C5", "C4", "C10"] as const;
    const placed = assignDwellingRcds(crowded, ["id1", "id2"]);
    expect(placed.filter((id) => id === "id1")).toHaveLength(5);
    expect(placed.filter((id) => id === "id2")).toHaveLength(5);
    expect(placed.slice(-2)).toEqual(["id2", "id2"]);
  });
});

describe("borradores guardados", () => {
  it("se guardan y se leen sin perder nada", () => {
    for (const name of ["dwelling", "premises"] as const) {
      const dossier = exampleDossier(name, DATE);
      expect(parseDossier(JSON.stringify(dossier))).toEqual(dossier);
    }
  });

  it("un borrador antiguo al que le faltan campos se completa", () => {
    const raw = JSON.parse(JSON.stringify(exampleDossier("dwelling", DATE)));
    delete raw.ev;
    delete raw.verification.notes;
    delete raw.site.parkingSpaces;
    const parsed = parseDossier(JSON.stringify(raw));
    expect(parsed).not.toBeNull();
    expect(parsed!.ev).toEqual(emptyDossier(DATE).ev);
    expect(parsed!.verification.notes).toBe("");
    expect(parsed!.site.parkingSpaces).toBeNull();
    expect(parsed!.holder.name).toBe("María Ejemplo García");
  });

  it("lo que no es un expediente no se acepta", () => {
    expect(parseDossier("esto no es JSON")).toBeNull();
    const wrongKind = { ...exampleDossier("dwelling", DATE), kind: "castillo" };
    expect(parseDossier(JSON.stringify(wrongKind))).toBeNull();
    const wrongVersion = { ...exampleDossier("dwelling", DATE), version: 2 };
    expect(parseDossier(JSON.stringify(wrongVersion))).toBeNull();
    const textAsNumber = exampleDossier("dwelling", DATE) as unknown as { circuits: Array<Record<string, unknown>> };
    textAsNumber.circuits[0].lengthM = "veinte";
    expect(parseDossier(JSON.stringify(textAsNumber))).toBeNull();
  });

  it("guarda de qué plano sale; los borradores de antes salen sin plano", () => {
    const dossier = emptyDossier("2026-12-18");
    expect(dossier.plan).toBeNull();
    dossier.plan = { createdAt: "2026-12-18T07:00:00.000Z", unitName: "Vivienda", files: "piso.dxf" };
    expect(parseDossier(JSON.stringify(dossier))?.plan).toEqual(dossier.plan);
    const old: Record<string, unknown> = { ...emptyDossier("2026-12-18") };
    delete old.plan;
    expect(parseDossier(JSON.stringify(old))?.plan).toBeNull();
  });

  it("los fusibles escritos en la línea general pasan a la CGP, sin pisar los que ya tuviera", () => {
    const old = (fuseA: number | null, protectionA: number | null) => {
      const dossier = exampleDossier("premises", DATE);
      dossier.link.lga = { ...dossier.link.lga, present: true, protectionA };
      dossier.link.cgp.fuseA = fuseA;
      const { cgp, lga } = parseDossier(JSON.stringify(dossier))!.link;
      return [cgp.fuseA, lga.protectionA];
    };
    expect(old(null, 100)).toEqual([100, null]);
    expect(old(125, 100)).toEqual([125, null]);
    expect(old(125, null)).toEqual([125, null]);
  });

  it("los borradores de antes no traen los límites del acta y se abren igual", () => {
    const raw = exampleDossier("dwelling", DATE) as unknown as { verification: Record<string, unknown> };
    delete raw.verification.reportLimits;
    const parsed = parseDossier(JSON.stringify(raw))!;
    expect(parsed.verification.reportLimits).toBeNull();
    expect(parsed.verification.insulationMohm).toBe(150);
  });
});

describe("medidas escritas a mano sobre las del acta", () => {
  const fromReport = () => ({ ...exampleDossier("dwelling", DATE).verification, reportLimits: { insulationMohm: 1, earthOhm: 80, unmeasuredCircuits: 2 } });

  it("cambiar una medida no quita el límite con el que se juzga; borrar la casilla, sí", () => {
    const verification = fromReport();
    setInsulation(verification, 0.7);
    setMeasuredEarth(verification, 100);
    expect(verification.reportLimits).toEqual({ insulationMohm: 1, earthOhm: 80, unmeasuredCircuits: 0 });
    setMeasuredEarth(verification, null);
    expect(verification.reportLimits).toMatchObject({ insulationMohm: 1, earthOhm: null });
    setInsulation(verification, null);
    expect(verification.reportLimits).toBeNull();
  });
});
