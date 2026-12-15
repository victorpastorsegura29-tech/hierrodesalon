import { describe, expect, it } from "vitest";
import { buildShareCard } from "@/lib/compartir/tarjeta";

const base = {
  calculator: "Caída de tensión",
  label: "Caída de tensión",
  valueText: "2,36",
  unit: "%",
  status: "cumple" as const,
  limit: { valueText: "3", unit: "%", reference: "ITC-BT-19", label: "Límite en vivienda" },
  secondary: [
    { label: "Caída en voltios", value: "5,4 V" },
    { label: "Tensión al final", value: "224,6 V" },
    { label: "a", value: "1" },
    { label: "b", value: "2" },
    { label: "c", value: "3" },
  ],
  siteName: "InstalaCalc",
  siteHost: "instalacalc.com",
  date: "15/12/2026",
};

describe("imagen para compartir", () => {
  it("lleva cifra, sello, límite y la marca", () => {
    const card = buildShareCard(base);
    expect(card.stamp).toBe("CUMPLE");
    expect(card.stampTone).toBe("ok");
    expect(card.limitLine).toBe("Límite en vivienda: 3 % (ITC-BT-19)");
    expect(card.rows).toHaveLength(4);
    expect(card.footer).toBe("Calculado con InstalaCalc · instalacalc.com · 15/12/2026");
    expect(card.shareText).toBe("Caída de tensión: 2,36 % · CUMPLE. Calculado con InstalaCalc: https://instalacalc.com");
    expect(card.fileName).toBe("caida-de-tension-2-36.png");
  });

  it("sin sello en los resultados informativos", () => {
    const card = buildShareCard({ ...base, status: "informativo", limit: undefined });
    expect(card.stamp).toBeNull();
    expect(card.limitLine).toBeNull();
  });
});
