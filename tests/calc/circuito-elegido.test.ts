// El circuito de la vivienda, fuera del camino del enlace nuevo: enlaces de
// antes, circuitos adicionales, lo que la pantalla guarda y dónde no cuenta.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator } from "@/app/electricidad/caida-de-tension/calculator";
import { CableSectionCalculator } from "@/app/electricidad/seccion-de-cable/calculator";
import { calculateMaxLength, calculateMaxPower } from "@/lib/calc/caida-tension";
import { calculateCableSection, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { lineFromQuery, type LinePrefill } from "@/lib/enlaces/encadenar";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";

// Lo que la pantalla entrega al panel del resultado, que es quien lo guarda
const panel = vi.hoisted(() => ({ reopenQuery: "" }));
vi.mock("@/components/calculadora/result-panel", () => ({
  ResultPanel: (props: { reopenQuery: string }) => {
    panel.reopenQuery = props.reopenQuery;
    return null;
  },
}));

const c4: LinePrefill = { lineType: "singlePhase", powerW: 5123, stretch: "dwelling", breakerA: 20, circuit: "C4", lengthM: 10 };

describe("enlaces de antes, sin el circuito en su propio dato", () => {
  it("lo saca del origen que ya llevaban", () => {
    expect(lineFromQuery("lin=mono&p=5123&tramo=dwelling&in=20&de=Circuito C4 · Lavadora")?.circuit).toBe("C4");
    expect(lineFromQuery("lin=mono&p=2300&tramo=dwelling&in=10&de=Circuito C11 · Automatización")?.circuit).toBe("C11");
  });

  it("los que tampoco llevaban el automático toman el de su circuito; los nuevos no", () => {
    // La caída se calcula con el automático (ITC-BT-25, apdo. 3): C3 son 25 A, aunque a 4.050 W les toquen 20
    expect(lineFromQuery("lin=mono&p=4050&tramo=dwelling&de=Circuito C3 · Cocina y horno")?.breakerA).toBe(25);
    expect(lineFromQuery("lin=mono&p=4050&tramo=dwelling&in=16&de=Circuito C3 · Cocina y horno")?.breakerA).toBe(16);
    // Con `circ` y sin `in`, el automático se dejó en «el que toca por la carga» a propósito
    expect(lineFromQuery("lin=mono&p=4050&tramo=dwelling&circ=C3&de=Cálculo guardado")?.breakerA).toBeUndefined();
  });

  it("vale en minúsculas", () => {
    expect(lineFromQuery("tramo=dwelling&circ=c4")?.circuit).toBe("C4");
  });

  it("no se inventa un circuito", () => {
    expect(lineFromQuery("tramo=dwelling&circ=C99&de=Cálculo guardado")?.circuit).toBeUndefined();
    expect(lineFromQuery("tramo=dwelling&de=Circuito C45 · Otro")?.circuit).toBeUndefined();
    expect(lineFromQuery("tramo=diConcentrated&de=Derivación individual de la previsión de cargas")?.circuit).toBeUndefined();
  });
});

describe("circuito C12", () => {
  it("dice que es el adicional de C5, y que el de un C3 o un C4 lleva el mínimo de ese", () => {
    // ITC-BT-25, apdo. 2.3.2: C12 es adicional de C3, de C4 o de C5
    const markup = renderToStaticMarkup(createElement(CableSectionCalculator, { prefill: { ...c4, circuit: "C12" } }));
    expect(markup).toContain("C12 · mín. 2,5 mm² · Adicional de C5");
    expect(markup).toContain("Si es adicional de un C3 o un C4, elige ese");
  });
});

describe("lo que la pantalla guarda", () => {
  beforeEach(() => {
    panel.reopenQuery = "";
  });

  it.each([
    ["sección de cable", () => createElement(CableSectionCalculator, { prefill: c4 })],
    ["caída de tensión", () => createElement(VoltageDropCalculator, { prefill: { ...c4, sectionMm2: 4 } })],
  ])("%s: con el circuito", (_, screen) => {
    renderToStaticMarkup(screen());
    expect(lineFromQuery(panel.reopenQuery)?.circuit).toBe("C4");
  });

  it("las dos pantallas enseñan qué circuito es", () => {
    for (const screen of [CableSectionCalculator, VoltageDropCalculator]) {
      expect(renderToStaticMarkup(createElement(screen, { prefill: c4 }))).toMatch(/<option value="C4" selected="">/);
    }
  });
});

describe("mínimo del circuito en el resto de cálculos", () => {
  const line = { lineType: "singlePhase", material: "copper", insulation: "PVC", stretch: "dwelling", sectionMm2: 2.5 } as const;
  const codes = (result: { warnings: ReadonlyArray<{ code: string }> }) => result.warnings.map((warning) => warning.code);

  it("«Metros máx.» y «Potencia máx.» avisan", () => {
    const load = { kind: "power", powerW: 3000 } as const;
    expect(codes(calculateMaxLength({ ...line, load, breakerA: 20, circuit: "C4" }))).toContain("below-stretch-minimum");
    expect(codes(calculateMaxLength({ ...line, load, breakerA: 20 }))).not.toContain("below-stretch-minimum");
    const power = { ...line, lengthM: 10, powerFactor: 1, byBreaker: true };
    expect(codes(calculateMaxPower({ ...power, circuit: "C4" }))).toContain("below-stretch-minimum");
    expect(codes(calculateMaxPower(power))).not.toContain("below-stretch-minimum");
  });

  const section = (overrides: Partial<CableSectionInput>) => {
    const outcome = calculateCableSection(
      {
        lineType: "singlePhase",
        load: { kind: "power", powerW: 1000 },
        powerFactor: 1,
        lengthM: 10,
        material: "copper",
        insulation: "PVC",
        stretch: "dwelling",
        method: "B1",
        ambientC: null,
        groupedCircuits: 1,
        circuit: "C4",
        ...overrides,
      },
      NORMATIVE_AMPACITY_DATA,
    );
    if (!outcome.ok) throw new Error(outcome.message);
    return outcome.result;
  };

  it("fuera de una vivienda no cuenta", () => {
    expect(section({}).sectionMm2).toBe(4);
    expect(section({ stretch: "otherPower" }).sectionMm2).toBe(1.5);
  });

  it("enterrado, sigue saliendo el mínimo de la ITC-BT-07, que es mayor", () => {
    expect(codes(section({ method: "D1", insulation: "XLPE" }))).toContain("buried-minimum");
  });
});
