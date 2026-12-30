// La calculadora de caída de tensión no dice «Cumple» si la sección escrita no
// llega al mínimo del reglamento, aunque la caída salga bien; y en una vivienda,
// sin decir qué circuito es, dice que falta comprobarlo.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator, type DropQuestion } from "@/app/electricidad/caida-de-tension/calculator";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import type { LinePrefill } from "@/lib/enlaces/encadenar";
import { conclusionText, type CalcReport } from "@/lib/informes/informe";

// La pantalla se pinta sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

const dwelling: LinePrefill = { lineType: "singlePhase", powerW: 3000, lengthM: 3, sectionMm2: 2.5, stretch: "dwelling" };
const paint = (prefill: LinePrefill, question?: DropQuestion, material?: "aluminium") =>
  renderToStaticMarkup(
    createElement(VoltageDropCalculator, { prefill, question, ...(material ? { saved: { material, power: "3000", length: "3", section: String(prefill.sectionMm2) } as never } : {}) }),
  );
/** `true` si la pantalla lo dice (sin volcar el HTML entero cuando falla). */
const says = (text: string | RegExp, ...args: Parameters<typeof paint>) => new RegExp(text).test(paint(...args));
/** Lo que oye un lector de pantalla: la cifra y si cumple. */
const announced = (...args: Parameters<typeof paint>) => /Caída de tensión: [\d,]+ %\. ([^<]*)</.exec(paint(...args))?.[1];

describe("caída de tensión con una sección menor que el mínimo", () => {
  it("C3 con 2,5 mm² a 3 m: la caída sale bien, pero no cumple", () => {
    expect(announced({ ...dwelling, circuit: "C3", breakerA: 25 })).toBe("No cumple");
    expect(announced({ ...dwelling, circuit: "C3", breakerA: 25, sectionMm2: 6 })).toBe("Cumple");
    expect(announced({ ...dwelling, circuit: "C2", breakerA: 16 })).toBe("Cumple");
  });

  it("derivación individual y línea general: igual con el mínimo del tramo", () => {
    // ITC-BT-15, apdo. 3: 6 mm²; ITC-BT-14, apdo. 3: 10 mm² de cobre
    expect(announced({ ...dwelling, stretch: "diSingleUser", sectionMm2: 4 })).toBe("No cumple");
    expect(announced({ ...dwelling, stretch: "diSingleUser", sectionMm2: 6 })).toBe("Cumple");
    expect(announced({ ...dwelling, stretch: "lgaConcentrated", sectionMm2: 6 })).toBe("No cumple");
    expect(announced({ ...dwelling, stretch: "lgaConcentrated", sectionMm2: 10 })).toBe("Cumple");
  });

  it("aluminio en una vivienda: no se admite (ITC-BT-25, apdo. 3)", () => {
    expect(announced({ ...dwelling, circuit: "C2", breakerA: 16, sectionMm2: 6 }, "drop", "aluminium")).toBe("No cumple");
  });

  it("el desarrollo del cálculo enseña la comprobación del mínimo", () => {
    expect(says(/Sección mínima[^<]*C3[^<]*ITC-BT-25/, { ...dwelling, circuit: "C3", breakerA: 25 })).toBe(true);
  });
});

describe("el motivo va con el «No cumple»", () => {
  /** Los datos bajo el resultado: van también al copiar, a la imagen, al historial y al PDF. */
  it("la sección mínima sale entre los datos del resultado", () => {
    expect(says(/Sección mínima \(ITC-BT-25\)<[^]{0,120}>6 mm²</, { ...dwelling, circuit: "C3", breakerA: 25 })).toBe(true);
    expect(says(/Sección mínima \(ITC-BT-15\)<[^]{0,120}>6 mm²</, { ...dwelling, stretch: "diSingleUser", sectionMm2: 4 })).toBe(true);
    expect(says(/Sección mínima \(ITC-BT-25\)</, { ...dwelling, circuit: "C2", breakerA: 16 })).toBe(false);
  });

  it("con aluminio en una vivienda, el desarrollo enseña qué falla", () => {
    expect(says(/Material del conductor \(ITC-BT-25, apdo\. 3\)/, { ...dwelling, circuit: "C2", breakerA: 16, sectionMm2: 6 }, "drop", "aluminium")).toBe(true);
  });
});

describe("caída de tensión en una vivienda, sin indicar el circuito", () => {
  it("dice que falta un dato y para qué circuitos no vale", () => {
    expect(announced(dwelling)).toBe("Cumple, falta un dato");
    expect(says("2,5 mm² no vale para C3, C4, C8 y C9", dwelling)).toBe(true);
  });

  it("con 6 mm² no falta nada, y si la caída no cumple, no cumple", () => {
    expect(announced({ ...dwelling, sectionMm2: 6 })).toBe("Cumple");
    expect(announced({ ...dwelling, lengthM: 60 })).toBe("No cumple");
  });

  it("fuera de una vivienda sigue igual", () => {
    expect(announced({ ...dwelling, stretch: "otherPower" })).toBe("Cumple");
  });

  it("«Metros máx.» y «Potencia máx.» también avisan", () => {
    for (const question of ["length", "power"] as const) {
      expect(says("Falta comprobar la sección mínima del circuito", dwelling, question)).toBe(true);
      expect(says("Falta comprobar la sección mínima del circuito", { ...dwelling, circuit: "C2" }, question)).toBe(false);
    }
  });

  it("la conclusión del informe conserva el límite de la caída", () => {
    const result: CalcReport["result"] = {
      label: "Caída de tensión", valueText: "0,35", unit: "%", status: "informativo", pending: "el mínimo del circuito",
      limit: { valueText: "3", unit: "%", label: "vivienda", reference: "ITC-BT-25" },
    };
    const text = conclusionText({ result });
    expect(text).toContain("3 %");
    expect(text).toContain("Falta comprobar el mínimo del circuito");
  });
});

it("los planos, la memoria y la portada siguen recibiendo solo la caída", () => {
  const drop = calculateVoltageDrop({ lineType: "singlePhase", load: { kind: "power", powerW: 3000 }, lengthM: 3, sectionMm2: 2.5, material: "copper", insulation: "PVC", stretch: "dwelling", breakerA: 16 });
  expect(drop.status).toBe("cumple");
  expect(drop).not.toHaveProperty("pending");
});
