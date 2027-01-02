// Cada circuito de la vivienda lleva el interruptor automático de la tabla 1 de
// la ITC-BT-25 (apdo. 3): C2, 16 A; C4, 20 A; C3, 25 A… Con uno mayor, las
// calculadoras no dicen «Cumple», igual que la memoria (`dwelling-breaker`).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator } from "@/app/electricidad/caida-de-tension/calculator";
import { CableSectionCalculator } from "@/app/electricidad/seccion-de-cable/calculator";
import { calculateMaxLength } from "@/lib/calc/caida-tension";
import { calculateCableSection, type CableSectionInput } from "@/lib/calc/seccion-cable";
import { calculateDossier } from "@/lib/documentos/calculo";
import { emptyDossier } from "@/lib/documentos/expediente";
import { applyLineHandoff, cableSectionHandoff } from "@/lib/documentos/traer";
import type { LinePrefill } from "@/lib/enlaces/encadenar";
import { NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { DWELLING_CIRCUIT_CODES, dwellingCircuitSpec, STANDARD_BREAKER_RATINGS_A } from "@/lib/normativa/rebt";

// La pantalla se pinta sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

const screens = { "sección de cable": CableSectionCalculator, "caída de tensión": VoltageDropCalculator } as const;
type Screen = keyof typeof screens;
const c2: LinePrefill = { lineType: "singlePhase", powerW: 2000, lengthM: 5, sectionMm2: 10, stretch: "dwelling", circuit: "C2" };
const paint = (name: Screen, prefill: LinePrefill) => renderToStaticMarkup(createElement(screens[name], { prefill }));
/** Lo que oye un lector de pantalla: si cumple o no. */
const announced = (name: Screen, prefill: LinePrefill) => /(?:Sección del cable|Caída de tensión): [\d,]+ (?:mm²|%)\. ([^<]*)</.exec(paint(name, prefill))?.[1];
/** `true` si la pantalla lo dice (sin volcar el HTML entero cuando falla). */
const says = (name: Screen, text: RegExp, prefill: LinePrefill) => text.test(paint(name, prefill));

describe.each(["sección de cable", "caída de tensión"] as const)("%s, con un automático mayor que el del circuito", (name) => {
  it("C2 con 25 A: no cumple; con 16 A o menos, sí", () => {
    expect(announced(name, { ...c2, breakerA: 25 })).toBe("No cumple");
    expect(announced(name, { ...c2, breakerA: 20 })).toBe("No cumple");
    expect(announced(name, { ...c2, breakerA: 16 })).toBe("Cumple");
    expect(announced(name, { ...c2, breakerA: 10 })).toBe("Cumple");
  });

  it("dice por qué: en el aviso, entre los datos y en el desarrollo", () => {
    const wrong = { ...c2, breakerA: 25 };
    expect(says(name, /Un circuito C2 lleva un automático de 16 A como máximo \(ITC-BT-25, tabla 1\)/, wrong)).toBe(true);
    expect(says(name, /Automático máximo \(ITC-BT-25\)<[^]{0,400}>16 A</, wrong)).toBe(true);
    expect(says(name, /Automático del C2 \(ITC-BT-25, tabla 1\)/, wrong)).toBe(true);
    expect(says(name, /Automático máximo \(ITC-BT-25\)</, { ...c2, breakerA: 16 })).toBe(false);
  });

  it("propone el del circuito", () => {
    expect(says(name, />Usar 16 A</, { ...c2, breakerA: 25 })).toBe(true);
  });

  it("si el que toca por la carga ya pasa, tampoco cumple", () => {
    // 5.000 W son 21,7 A: el que toca es de 25 A
    expect(announced(name, { ...c2, powerW: 5000 })).toBe("No cumple");
  });

  it("aunque la carga no quepa, también ofrece el del circuito: con él cumple, y avisa de que puede saltar", () => {
    // La potencia de un C4 lleno en «Circuitos de vivienda»: 22,3 A, con su automático de 20 A
    const full = { ...c2, circuit: "C4", powerW: 5123 } as const;
    expect(says(name, />Usar 20 A</, full)).toBe(true);
    expect(says(name, /salta/, full)).toBe(true);
    expect(announced(name, { ...full, breakerA: 20 })).toBe("Cumple");
  });

  it("C4 y C3 tienen el suyo, y sin circuito o fuera de una vivienda no cuenta", () => {
    expect(announced(name, { ...c2, circuit: "C4", breakerA: 20 })).toBe("Cumple");
    expect(announced(name, { ...c2, circuit: "C4", breakerA: 25 })).toBe("No cumple");
    expect(announced(name, { ...c2, circuit: "C3", breakerA: 25 })).toBe("Cumple");
    expect(announced(name, { ...c2, circuit: undefined, breakerA: 25 })).not.toBe("No cumple");
    expect(announced(name, { ...c2, stretch: "otherPower", breakerA: 25 })).toBe("Cumple");
  });

  it("un C12 con 20 A puede ser adicional de un C4: lo dice", () => {
    expect(announced(name, { ...c2, circuit: "C12", breakerA: 20 })).toBe("No cumple");
    expect(says(name, /Si lo es de un C3 o un C4, elige ese/, { ...c2, circuit: "C12", breakerA: 20 })).toBe(true);
  });
});

it("«Metros máx.» también avisa", () => {
  const line = { lineType: "singlePhase", load: { kind: "power", powerW: 2000 }, sectionMm2: 4, material: "copper", insulation: "PVC", stretch: "dwelling", circuit: "C2" } as const;
  const codes = (breakerA: number) => calculateMaxLength({ ...line, breakerA }).warnings.map((warning) => warning.code);
  expect(codes(25)).toContain("circuit-breaker-maximum");
  expect(codes(16)).not.toContain("circuit-breaker-maximum");
});

it("la calculadora y la memoria dicen lo mismo del automático, en todos los circuitos y calibres", () => {
  const input: CableSectionInput = { lineType: "singlePhase", load: { kind: "power", powerW: 1000 }, powerFactor: 1, lengthM: 5, material: "copper", insulation: "PVC", stretch: "dwelling", method: "B1", ambientC: null, groupedCircuits: 1 };
  let id = 0;
  for (const circuit of DWELLING_CIRCUIT_CODES) {
    for (const breakerA of STANDARD_BREAKER_RATINGS_A.filter((rating) => rating <= 40)) {
      const data = { ...input, circuit, breakerA };
      const outcome = calculateCableSection(data, NORMATIVE_AMPACITY_DATA);
      if (!outcome.ok) throw new Error(outcome.message);
      const { dossier } = applyLineHandoff(emptyDossier("2027-01-02"), cableSectionHandoff(data, outcome.result), () => `c${++id}`);
      const memoria = calculateDossier(dossier).circuits.at(-1)!.line.checks.some((check) => check.code === "dwelling-breaker");
      expect([circuit, breakerA, outcome.result.status === "no-cumple"]).toEqual([circuit, breakerA, memoria]);
      expect(memoria).toBe(breakerA > dwellingCircuitSpec(circuit).breakerA);
    }
  }
});
