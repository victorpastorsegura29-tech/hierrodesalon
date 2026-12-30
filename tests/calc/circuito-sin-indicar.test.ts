// En una vivienda, sin decir qué circuito es, la calculadora de sección no
// puede comprobar su mínimo (ITC-BT-25, apdo. 3, tabla 1). El resultado no dice
// «Cumple» a secas: ni en la pantalla, ni en el PDF, ni en la imagen, ni en el
// historial.

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CableSectionCalculator } from "@/app/electricidad/seccion-de-cable/calculator";
import { calculateCableSection, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { buildShareCard } from "@/lib/compartir/tarjeta";
import type { LinePrefill } from "@/lib/enlaces/encadenar";
import { parseHistory } from "@/lib/historial/historial";
import { reportSummary, summaryConclusion, type CalcReport } from "@/lib/informes/informe";
import { calcReportPdf } from "@/lib/informes/pdf";
import { parseRegisterRequest } from "@/lib/informes/verificacion";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";

// La pantalla se pinta sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

const line: CableSectionInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3680 },
  powerFactor: 1,
  lengthM: 10,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
};

function run(changes: Partial<CableSectionInput> = {}) {
  const outcome = calculateCableSection({ ...line, ...changes }, NORMATIVE_AMPACITY_DATA);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome.result;
}

const notice = (changes: Partial<CableSectionInput>) => run(changes).warnings.find((warning) => warning.code === "circuit-minimum-unchecked")?.message;

describe("sección de cable en una vivienda, sin indicar el circuito", () => {
  it.each([
    // 1.000 W → 6 A y 3.680 W → 16 A a 10 m; 5.750 W → 25 A pide 4 mm² (21 A con 2,5)
    [1000, 1.5, "1,5 mm² solo vale para C1, C6 y C11"],
    [3680, 2.5, "2,5 mm² no vale para C3, C4, C8 y C9"],
    [5750, 4, "4 mm² no vale para C3, C8 y C9"],
  ])("%d W: %d mm², y avisa de para qué circuitos sirve", (powerW, sectionMm2, text) => {
    const result = run({ load: { kind: "power", powerW } });
    expect(result.sectionMm2).toBe(sectionMm2);
    // «informativo» y no un estado nuevo: es lo que saben leer las copias de la web guardadas sin conexión
    expect(result).toMatchObject({ status: "informativo", pending: "el mínimo del circuito" });
    expect(notice({ load: { kind: "power", powerW } })).toContain(text);
  });

  it("con 6 mm² o más no falta nada: ningún circuito pide más", () => {
    const big = { load: { kind: "power", powerW: 7360 } } as const;
    expect(run(big).sectionMm2).toBeGreaterThanOrEqual(6);
    expect(run(big).status).toBe("cumple");
    expect(run(big)).not.toMatchObject({ pending: expect.any(String) });
    expect(notice(big)).toBeUndefined();
  });

  it("con el circuito indicado, o fuera de una vivienda, sigue diciendo «Cumple»", () => {
    for (const changes of [{ circuit: "C2" }, { circuit: "C4" }, { stretch: "otherPower" }] as const) {
      expect(run(changes).status).toBe("cumple");
      expect(notice(changes)).toBeUndefined();
    }
  });
});

describe("circuito C12, que puede ser adicional de C3, de C4 o de C5 (ITC-BT-25, apdo. 2.3.2)", () => {
  const c12 = (powerW: number) => run({ circuit: "C12", load: { kind: "power", powerW } }).warnings.find((warning) => warning.code === "circuit-c12-type")?.message;

  it("sin indicar el circuito, el aviso lo nombra", () => {
    expect(notice({})).toContain("ni para un C12 adicional de C3 o C4");
    expect(notice({ load: { kind: "power", powerW: 5750 } })).toContain("ni para un C12 adicional de C3");
    expect(notice({ load: { kind: "power", powerW: 5750 } })).not.toContain("C3 o C4");
  });

  it("al elegirlo, el resultado dice que se ha contado como adicional de C5", () => {
    expect(c12(3680)).toContain("adicional de C5");
    // Con 6 mm² vale sea cual sea su tipo
    expect(c12(7360)).toBeUndefined();
  });
});

describe("lo que se lee", () => {
  const calc = run();
  const shown = { label: calc.label, valueText: "2,5", unit: calc.unit, status: calc.status, pending: "el mínimo del circuito" };

  const announced = (prefill: LinePrefill) =>
    /Sección del cable: [\d,]+ mm²\. ([^<]*)</.exec(renderToStaticMarkup(createElement(CableSectionCalculator, { prefill })))?.[1];

  it("en la pantalla", () => {
    const prefill: LinePrefill = { lineType: "singlePhase", powerW: 3680, stretch: "dwelling", lengthM: 10 };
    expect(announced(prefill)).toBe("Cumple, falta un dato");
    expect(announced({ ...prefill, circuit: "C2" })).toBe("Cumple");
  });

  it("en el informe PDF y al verificar su código", async () => {
    const report: CalcReport = {
      calculator: { code: "E2", title: "Sección de cable", description: "", norm: "REBT", path: "/electricidad/seccion-de-cable" },
      date: new Date("2026-12-30T10:00:00Z"),
      obra: { client: "", address: "", reference: "" },
      notes: "",
      inputs: [],
      result: { ...shown, limit: null },
      secondary: [],
      steps: [],
      warnings: calc.warnings.map((warning) => warning.message),
      tables: [],
      normativeVersion: calc.normativeVersion,
      reopen: null,
    };
    const page = await (await pdfjs.getDocument({ data: await calcReportPdf(report, { brand: null, own: false }, null) }).promise).getPage(1);
    const text = (await page.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("CUMPLE, FALTA UN DATO");
    expect(text).toContain("Falta comprobar el mínimo del circuito");

    // El resumen pasa por el servidor, que solo guarda los campos que conoce
    const registered = parseRegisterRequest(JSON.parse(JSON.stringify({ summary: reportSummary(report), issuer: null })))!;
    expect(summaryConclusion(registered.summary)).toContain("Falta comprobar el mínimo del circuito");
  });

  it("en la imagen para compartir", () => {
    const input = { ...shown, calculator: "Sección de cable", secondary: [], siteName: "InstalaCalc", siteHost: "instalacalc.es", date: "30/12/2026" };
    expect(buildShareCard(input)).toMatchObject({ stamp: "CUMPLE, FALTA UN DATO", stampTone: "warn" });
  });

  it("en el historial, que se sigue pudiendo leer", () => {
    const entry = { ...shown, id: "a", path: "/electricidad/seccion-de-cable", query: "", name: "Sección de cable", details: [], savedAt: "2026-12-30T10:00:00.000Z", pinned: false };
    expect(parseHistory(JSON.stringify([entry]))).toEqual([entry]);
  });
});
