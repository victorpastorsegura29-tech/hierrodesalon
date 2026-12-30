// Sección mínima de los circuitos de una vivienda. ITC-BT-25, apdo. 3: «su
// sección será como mínimo la indicada en la Tabla 1», aunque la intensidad y
// la caída de tensión permitan menos.
//
// Se sigue el camino del instalador: el enlace que da «Circuitos de vivienda»,
// abierto en la calculadora de verdad, con una longitud corta. Probar solo el
// cálculo con datos sueltos no detecta que el enlace o la pantalla pierdan el
// circuito.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator } from "@/app/electricidad/caida-de-tension/calculator";
import { CableSectionCalculator } from "@/app/electricidad/seccion-de-cable/calculator";
import { calculateDwellingCircuits, type DwellingCircuitsInput } from "@/lib/calc/circuitos-vivienda";
import { circuitLinks, lineFromQuery, type LinePrefill } from "@/lib/enlaces/encadenar";
import { savedLineOptions, savedLineQuery } from "@/lib/enlaces/linea-guardada";

// Las pantallas se pintan sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

/** Vivienda con todos los circuitos de la tabla 1 y los adicionales C6, C7 y C12. */
const home: DwellingCircuitsInput = {
  surfaceM2: 200,
  lightPoints: 40,
  generalSockets: 30,
  wetSockets: 9,
  electricHeating: true,
  airConditioning: true,
  dryer: true,
  automation: true,
  evCharging: false,
};
const { circuits } = calculateDwellingCircuits(home);

/** Lo que recibe la calculadora al abrir el enlace del circuito. */
function received(code: string, target: "section" | "voltageDrop"): LinePrefill {
  const circuit = circuits.find((candidate) => candidate.code === code)!;
  return lineFromQuery(circuitLinks(circuit, home, circuits)![target].split("?")[1])!;
}

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** Sección que enseña la pantalla de sección de cable. */
function shownSection(markup: string): string | undefined {
  return /Sección (?:recomendada|mínima|del cable|de cable|necesaria)[^0-9]{0,40}([\d,]+) mm²/.exec(textOf(markup))?.[1];
}

const sectionAt = (code: string, lengthM: number) =>
  shownSection(renderToStaticMarkup(createElement(CableSectionCalculator, { prefill: { ...received(code, "section"), lengthM } })));

describe("sección mínima del circuito (ITC-BT-25, tabla 1)", () => {
  it.each([
    ["C1", "1,5"],
    ["C2", "2,5"],
    ["C3", "6"],
    ["C4", "4"],
    ["C5", "2,5"],
    ["C6", "1,5"],
    ["C7", "2,5"],
    ["C8", "6"],
    ["C9", "6"],
    ["C10", "2,5"],
    ["C11", "1,5"],
    ["C12", "2,5"],
  ])("%s a 10 m desde su enlace: %s mm²", (code, expected) => {
    expect(sectionAt(code, 10)).toBe(expected);
  });

  it("si la caída pide más que el mínimo, manda la caída", () => {
    // C4, 20 A: 4 mm² → 2 · 40 · 20 / (48 · 4) = 8,33 V = 3,62 % ; 6 mm² → 5,56 V = 2,42 %
    expect(sectionAt("C4", 40)).toBe("6");
  });

  it("un cálculo guardado se vuelve a abrir con el mismo mínimo", () => {
    const params = new URLSearchParams(savedLineQuery({ ...received("C4", "section"), lengthM: 10 }, {}));
    const reopened = createElement(CableSectionCalculator, { prefill: lineFromQuery(params), saved: savedLineOptions(params) });
    expect(shownSection(renderToStaticMarkup(reopened))).toBe("4");
  });

  it("en caída de tensión, una sección menor que la del circuito avisa aunque la caída salga bien", () => {
    const at = (sectionMm2: number) =>
      textOf(renderToStaticMarkup(createElement(VoltageDropCalculator, { prefill: { ...received("C4", "voltageDrop"), lengthM: 10, sectionMm2 } })));
    expect(at(2.5)).toContain("La ITC-BT-25 pide 4 mm² como mínimo");
    expect(at(4)).not.toContain("como mínimo en");
  });
});
