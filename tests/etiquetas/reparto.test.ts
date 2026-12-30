import { describe, expect, it } from "vitest";
import { calculateDwellingCircuits } from "@/lib/calc/circuitos-vivienda";
import { usualRcdRating } from "@/lib/calc/reparto-diferenciales";
import { defaultDesign } from "@/lib/cuadro/diseno";
import { labelsLink } from "@/lib/cuadro/entrega";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromDwelling } from "@/lib/cuadro/origen";
import { buildPanelLayout, DEFAULT_DEVICE_MODULES, describeRange, dwellingLabelPanel, nextCircuitCode, type LabelCircuit } from "@/lib/etiquetas/cuadro";

const list = (...codes: string[]): LabelCircuit[] => codes.map((code) => ({ id: code, code, label: "", breakerA: 16, sectionMm2: 2.5 }));
const EQUIPPED = { surfaceM2: 95, lightPoints: 25, generalSockets: 18, wetSockets: 5, electricHeating: true, airConditioning: true, dryer: true, automation: false, evCharging: false };

describe("qué circuitos cuelgan de cada diferencial", () => {
  it("«C1 a C5» solo si no falta ninguno de los que hay en el cuadro", () => {
    const all = list("C1", "C2", "C3", "C4", "C5", "C9", "C10");
    const pick = (...codes: string[]) => all.filter((circuit) => codes.includes(circuit.code));
    expect(describeRange(pick("C1", "C2", "C3", "C5"), all)).toBe("C1 a C3, C5");
    expect(describeRange(pick("C1", "C2", "C3", "C4", "C5"), all)).toBe("C1 a C5");
    // En este cuadro no hay C6, C7 ni C8: de C5 a C9 no se deja ninguno fuera
    expect(describeRange(pick("C5", "C9", "C10"), all)).toBe("C5 a C10");
    expect(describeRange(pick("C4", "C9", "C10"), all)).toBe("C4, C9, C10");
  });

  it("locales por turnos: uno sí y otro no", () => {
    const all = list("L1", "L2", "L3", "L4", "L5", "L6");
    expect(describeRange([all[0], all[2], all[4]], all)).toBe("L1, L3, L5");
  });

  it("subnúmeros con guion y con punto, y nombres sueltos", () => {
    const all = list("C5", "C6-1", "C6-2", "C7.1", "C7.2");
    expect(describeRange(all, all)).toBe("C5 a C7.2");
    expect(describeRange(all.slice(1), all)).toBe("C6-1 a C7.2");
    const named = list("Cocina", "Garaje", "Jardín");
    expect(describeRange(named, named)).toBe("Cocina, Garaje, Jardín");
    expect(describeRange([])).toBe("Sin circuitos");
  });
});

describe("reparto de partida de las etiquetas", () => {
  it("lavadora, calefacción, aire y secadora juntos en el último diferencial", () => {
    const { circuits, groupSizes } = dwellingLabelPanel(calculateDwellingCircuits(EQUIPPED).circuits, false);
    expect(groupSizes).toEqual([4, 4]);
    expect(circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C3", "C5", "C4", "C8", "C9", "C10"]);
    const layout = buildPanelLayout({ circuits, groupSizes, mainBreakerA: 40, rcdCount: 2, rcdRatingA: 40, rcdSensitivityMa: 30, modules: DEFAULT_DEVICE_MODULES, rowModules: 12 });
    expect(layout.devices.filter((device) => device.kind === "rcd").map((device) => device.title)).toEqual(["C1 a C3, C5", "C4, C8 a C10"]);
    expect(layout.warnings).toEqual([]);
  });

  it("es el mismo que el de /cuadro para la misma vivienda, con la recarga de coche en el suyo", () => {
    const own = dwellingLabelPanel(calculateDwellingCircuits({ ...EQUIPPED, evCharging: true }).circuits, true);
    const base = defaultDesign().dwelling;
    const setup = setupFromDwelling({ ...base, areaM2: 95, lightPoints: 25, generalSockets: 18, wetSockets: 5, heating: true, airConditioning: true, dryer: true, ev: true });
    const link = labelsLink(buildPanel(setup, []), 1);
    expect(own.groupSizes).toEqual(link.groupSizes);
    expect(own.circuits.map(({ code, breakerA, sectionMm2 }) => ({ code, breakerA, sectionMm2 }))).toEqual(link.circuits.map(({ code, breakerA, sectionMm2 }) => ({ code, breakerA, sectionMm2 })));
  });

  it("vivienda básica: todo en un diferencial", () => {
    const { circuits, groupSizes } = dwellingLabelPanel(calculateDwellingCircuits({ ...EQUIPPED, electricHeating: false, airConditioning: false, dryer: false }).circuits, false);
    expect(groupSizes).toEqual([5]);
    expect(describeRange(circuits, circuits)).toBe("C1 a C5");
  });
});

describe("calibre habitual de los diferenciales", () => {
  it("40 A o el primero que no baje del interruptor general", () => {
    expect([null, 25, 40, 50, 63, 80, 125].map(usualRcdRating)).toEqual([40, 40, 40, 63, 63, 80, 125]);
  });
});

describe("la recarga de coche, siempre sola en su diferencial (ITC-BT-25, apdo. 2.3)", () => {
  const codes = (circuits: LabelCircuit[], rcdCount: number) => {
    const layout = buildPanelLayout({ circuits, mainBreakerA: 40, rcdCount, rcdRatingA: 40, rcdSensitivityMa: 30, modules: DEFAULT_DEVICE_MODULES, rowModules: 12 });
    return { groups: layout.groups.map((group) => group.circuits.map((circuit) => circuit.code).join("+")), layout };
  };
  const { circuits } = dwellingLabelPanel(calculateDwellingCircuits({ ...EQUIPPED, electricHeating: false, airConditioning: false, dryer: false, evCharging: true }).circuits, true);

  it("al quitar un circuito", () => {
    expect(circuits.map((circuit) => circuit.code)).toEqual(["C1", "C2", "C3", "C4", "C5", "C13"]);
    expect(codes(circuits.filter((circuit) => circuit.code !== "C3"), 2).groups).toEqual(["C1+C2+C4+C5", "C13"]);
  });

  it("al añadir uno: con seis circuitos más la recarga hacen falta tres diferenciales, y se avisa", () => {
    const { groups, layout } = codes([...circuits, { id: "nuevo", code: "C7", label: "", breakerA: 16, sectionMm2: 2.5 }], 2);
    expect(groups).toEqual(["C1+C2+C3", "C4+C5+C7", "C13"]);
    expect(layout.minRcdCount).toBe(3);
    expect(layout.warnings.find((warning) => warning.code === "rcd-raised")?.message).toContain("uno solo para la recarga de coche");
    expect(layout.devices.filter((device) => device.kind === "rcd").map((device) => device.heading)).toEqual(["ID 1", "ID 2", "ID VE"]);
  });

  it("con la recarga sola no sobra ningún diferencial", () => {
    expect(codes(circuits.filter((circuit) => circuit.code === "C13"), 1).groups).toEqual(["C13"]);
  });

  it("un circuito nuevo no se llama C13 ni repite código", () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({ code: `C${index + 1}` }) as LabelCircuit);
    expect(nextCircuitCode(twelve)).toBe("C14");
    expect(nextCircuitCode(circuits)).toBe("C7");
    expect(nextCircuitCode([{ code: "C1" }, { code: "C3" }] as LabelCircuit[])).toBe("C4");
  });
});
