import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PlanMeasurePage from "@/app/planos/page";
import { ToolStructuredData } from "@/components/confianza/tool-structured-data";

const tool = { name: "Prueba", description: "Para probar", path: "/prueba", breadcrumbs: [{ label: "Prueba" }] };
const app = (free?: boolean) => {
  const html = renderToStaticMarkup(createElement(ToolStructuredData, { ...tool, free }));
  return JSON.parse(html.match(/<script[^>]*>(.*?)<\/script>/)![1]) as { "@type": string; offers?: { price: string } };
};

describe("datos estructurados de las herramientas", () => {
  it("una herramienta gratuita da el precio de 0 €; si algo de la descripción es de pago, no", () => {
    expect(app()).toMatchObject({ "@type": "SoftwareApplication", offers: { price: "0" } });
    expect(app(false).offers).toBeUndefined();
  });

  it("la medición sobre plano no se anuncia gratis: los metros son de Pro con planos", () => {
    expect((PlanMeasurePage() as unknown as { props: { free?: boolean } }).props.free).toBe(false);
  });
});
