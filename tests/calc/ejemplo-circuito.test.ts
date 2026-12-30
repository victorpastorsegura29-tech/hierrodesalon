// Las dos calculadoras de línea se abren con un ejemplo de vivienda. El ejemplo
// dice qué circuito es, un C2, para que el primer resultado no sea «falta un
// dato». Con los datos de otro sitio no se supone ninguno.
// Lo que pasa al cambiar un dato se prueba en tests/navegador/probar-circuito.cjs.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VoltageDropCalculator } from "@/app/electricidad/caida-de-tension/calculator";
import { CableSectionCalculator } from "@/app/electricidad/seccion-de-cable/calculator";
import type { LinePrefill } from "@/lib/enlaces/encadenar";

// La pantalla se pinta sin navegador: el router de Next no está montado
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {} }) }));

const screens = { "sección de cable": CableSectionCalculator, "caída de tensión": VoltageDropCalculator };
const paint = (name: keyof typeof screens, prefill?: LinePrefill) => renderToStaticMarkup(createElement(screens[name], { prefill }));
/** Circuito elegido en el desplegable, por su código. */
const chosen = (html: string) => /<option value="(C\d+)" selected="">/.exec(html)?.[1];

describe.each(["sección de cable", "caída de tensión"] as const)("ejemplo de %s", (name) => {
  it("es un C2 con su automático", () => {
    const html = paint(name);
    expect(html).toContain("Datos de ejemplo");
    expect(chosen(html)).toBe("C2");
    expect(html).toContain('<option value="16" selected="">');
    expect(html).not.toContain("falta un dato");
  });

  it("con datos traídos sin circuito no se supone ninguno", () => {
    expect(chosen(paint(name, { lineType: "singlePhase", powerW: 3680, stretch: "dwelling", lengthM: 10, sectionMm2: 2.5 }))).toBeUndefined();
  });
});
