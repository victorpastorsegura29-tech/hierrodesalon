// Tests de las etiquetas del cuadro. Cada ejemplo está resuelto a mano.

import { describe, expect, it } from "vitest";
import { calculateDwellingCircuits } from "@/lib/calc/circuitos-vivienda";
import {
  buildInstallerPlate,
  buildPanelLayout,
  circuitsFromDwellingTable,
  DEFAULT_DEVICE_MODULES,
  describeRange,
  minimumRcdCount,
  splitIntoRcdGroups,
  type LabelCircuit,
  type PanelInput,
} from "@/lib/etiquetas/cuadro";
import {
  DEFAULT_DWELLING,
  dwellingFromQuery,
  dwellingToQuery,
} from "@/lib/etiquetas/enlace";

const dwelling = (
  overrides: Partial<Parameters<typeof calculateDwellingCircuits>[0]> = {},
) =>
  calculateDwellingCircuits({
    surfaceM2: 90,
    lightPoints: 20,
    generalSockets: 18,
    wetSockets: 5,
    electricHeating: false,
    airConditioning: false,
    dryer: false,
    automation: false,
    evCharging: false,
    ...overrides,
  });

const panel = (circuits: LabelCircuit[], overrides: Partial<PanelInput> = {}) =>
  buildPanelLayout({
    circuits,
    mainBreakerA: 25,
    rcdCount: 1,
    rcdRatingA: 40,
    rcdSensitivityMa: 30,
    modules: { ...DEFAULT_DEVICE_MODULES },
    rowModules: 12,
    ...overrides,
  });

describe("circuitsFromDwellingTable", () => {
  it("vivienda básica: C1 a C5 con sus calibres y secciones", () => {
    const circuits = circuitsFromDwellingTable(dwelling().circuits);
    expect(circuits.map((c) => c.code)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
    expect(circuits[0]).toMatchObject({
      label: "Iluminación",
      breakerA: 10,
      sectionMm2: 1.5,
    });
    expect(circuits[2]).toMatchObject({ breakerA: 25, sectionMm2: 6 });
  });

  it("70 puntos de luz: ⌈70/30⌉ − 1 = 2 circuitos C6, que salen como C6-1 y C6-2", () => {
    const circuits = circuitsFromDwellingTable(
      dwelling({ lightPoints: 70 }).circuits,
    );
    expect(circuits.map((c) => c.code)).toEqual([
      "C1",
      "C2",
      "C3",
      "C4",
      "C5",
      "C6-1",
      "C6-2",
    ]);
  });
});

describe("diferenciales", () => {
  it("uno por cada cinco circuitos: 5 → 1, 6 → 2, 11 → 3", () => {
    expect(minimumRcdCount(5)).toBe(1);
    expect(minimumRcdCount(6)).toBe(2);
    expect(minimumRcdCount(11)).toBe(3);
    expect(minimumRcdCount(0)).toBe(1);
  });

  it("7 circuitos en 2 diferenciales: 4 y 3, en orden", () => {
    const circuits = circuitsFromDwellingTable(
      dwelling({ lightPoints: 70 }).circuits,
    );
    const groups = splitIntoRcdGroups(circuits, 2);
    expect(groups.map((g) => g.circuits.length)).toEqual([4, 3]);
    expect(describeRange(groups[0].circuits)).toBe("C1 a C4");
    expect(describeRange(groups[1].circuits)).toBe("C5 a C6-2");
  });
});

describe("buildPanelLayout", () => {
  it("vivienda básica: IGA + ID + 5 PIA = 2 + 2 + 5 = 9 módulos en una fila", () => {
    const layout = panel(circuitsFromDwellingTable(dwelling().circuits));
    expect(layout.devices.map((d) => d.heading)).toEqual([
      "IGA",
      "ID",
      "C1",
      "C2",
      "C3",
      "C4",
      "C5",
    ]);
    expect(layout.totalModules).toBe(9);
    expect(layout.rows).toHaveLength(1);
    expect(layout.devices[1]).toMatchObject({
      title: "C1 a C5",
      detail: "40 A · 30 mA",
    });
    expect(layout.devices[2].detail).toBe("10 A · 1,5 mm²");
    expect(layout.warnings).toEqual([]);
  });

  it("8 circuitos con 1 diferencial pedido: sube a 2 y avisa; 2+2+4+2+4 = 14 módulos en 2 filas de 12", () => {
    const circuits = circuitsFromDwellingTable(
      dwelling({ electricHeating: true, airConditioning: true, dryer: true })
        .circuits,
    );
    expect(circuits).toHaveLength(8);
    const layout = panel(circuits, { mainBreakerA: 40 });
    expect(layout.groups).toHaveLength(2);
    expect(layout.warnings.map((w) => w.code)).toContain("rcd-raised");
    expect(layout.totalModules).toBe(14);
    // Fila 1: IGA(2) ID1(2) C1..C4(4) ID2(2) C5,C8(2) = 12; fila 2: C9, C10
    expect(layout.rows.map((row) => row.map((d) => d.heading))).toEqual([
      ["IGA", "ID 1", "C1", "C2", "C3", "C4", "ID 2", "C5", "C8"],
      ["C9", "C10"],
    ]);
  });

  it("no corta un aparato entre dos filas", () => {
    const circuits = circuitsFromDwellingTable(dwelling().circuits);
    const layout = panel(circuits, { rowModules: 4 });
    for (const row of layout.rows) {
      expect(row.reduce((sum, d) => sum + d.modules, 0)).toBeLessThanOrEqual(4);
    }
  });

  it("avisa de un magnetotérmico mayor que el IGA y de códigos repetidos", () => {
    const circuits: LabelCircuit[] = [
      { id: "a", code: "C3", label: "Cocina", breakerA: 32, sectionMm2: 6 },
      { id: "b", code: "C3", label: "Horno", breakerA: 25, sectionMm2: 6 },
    ];
    const codes = panel(circuits).warnings.map((w) => w.code);
    expect(codes).toContain("breaker-above-main");
    expect(codes).toContain("repeated-code");
  });
});

describe("placa del instalador (ITC-BT-26, apdo. 5)", () => {
  it("pone nombre, fecha en DD/MM/AAAA e intensidad del IGA", () => {
    const plate = buildInstallerPlate({
      installer: "Electricidad Pérez",
      registration: "",
      date: "2026-12-15",
      mainBreakerA: 40,
    });
    expect(plate.missing).toEqual([]);
    expect(plate.lines).toEqual([
      { label: "Instalador", value: "Electricidad Pérez" },
      { label: "Fecha de la instalación", value: "15/12/2026" },
      { label: "Interruptor general automático", value: "40 A" },
    ]);
  });

  it("avisa si falta el nombre o la fecha", () => {
    const plate = buildInstallerPlate({
      installer: " ",
      registration: "",
      date: "",
      mainBreakerA: 25,
    });
    expect(plate.missing).toHaveLength(2);
  });
});

describe("enlace desde E5", () => {
  it("ida y vuelta con equipos", () => {
    const input = {
      ...DEFAULT_DWELLING,
      surfaceM2: 120.5,
      airConditioning: true,
      evCharging: true,
    };
    const query = dwellingToQuery(input);
    expect(query).toBe("sup=120.5&luz=20&tg=18&tbc=5&eq=aa%2Cve");
    expect(dwellingFromQuery(query)).toEqual(input);
  });

  it("sin datos o con datos malos devuelve null", () => {
    expect(dwellingFromQuery("")).toBeNull();
    expect(dwellingFromQuery("sup=90&luz=abc&tg=1&tbc=1")).toBeNull();
    expect(dwellingFromQuery("sup=90&luz=2.5&tg=1&tbc=1")).toBeNull();
  });
});
