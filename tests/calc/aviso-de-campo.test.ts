import { describe, expect, it } from "vitest";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { conduitInputSchema } from "@/lib/calc/diametro-tubo";
import { compensationInputSchema } from "@/lib/calc/factor-potencia";
import { earthInputSchema } from "@/lib/calc/puesta-a-tierra";
import { ictConduitInputSchema } from "@/lib/calc/canalizaciones-ict";

describe("aviso bajo la casilla que falla", () => {
  const earth = (rods: number | null, lengthM: number | null) =>
    earthInputSchema.safeParse({ terrain: { kind: "resistivity", ohmM: 100 }, rods: { count: rods, lengthM }, target: { kind: "custom", ohm: 20 } });

  it("dice qué le pasa al dato, con el mismo límite que usa el cálculo", () => {
    expect(fieldIssue(earth(0, 2), "rods.count")).toBe("Como mínimo, 1.");
    expect(fieldIssue(earth(2.5, 2), "rods.count")).toBe("Tiene que ser un número entero.");
    expect(fieldIssue(earth(501, 2), "rods.count")).toBe("Como máximo, 500.");
    expect(fieldIssue(earth(4, 0), "rods.lengthM")).toBe("Tiene que ser mayor que cero.");
    expect(fieldIssue(earth(4, -5), "rods.lengthM")).toBe("Tiene que ser mayor que cero.");
  });

  it("solo señala la que falla, y de una vacía no dice nada", () => {
    expect(fieldIssue(earth(0, 2), "rods.lengthM")).toBeUndefined();
    expect(fieldIssue(earth(null, 2), "rods.count")).toBeUndefined();
    expect(earth(4, 2).success).toBe(true);
    expect(fieldIssue(earth(4, 2), "rods.count")).toBeUndefined();
    expect(fieldIssue(null, "rods.count")).toBeUndefined();
  });

  it("también en listas y en datos que pueden ser cero", () => {
    const conduit = conduitInputSchema.safeParse({ mode: "fill", mounting: "surface", cables: [{ outerDiameterMm: 10, count: 2 }, { outerDiameterMm: 0, count: 2 }] });
    expect(fieldIssue(conduit, "cables.0.outerDiameterMm")).toBeUndefined();
    expect(fieldIssue(conduit, "cables.1.outerDiameterMm")).toBe("Tiene que ser mayor que cero.");
    const bill = compensationInputSchema.safeParse({ lineType: "threePhase", load: { kind: "bill", activeKwh: 100, reactiveKvarh: -5, hours: 176 }, targetPowerFactor: 0.95, stepKvar: 2.5 });
    expect(fieldIssue(bill, "load.reactiveKvarh")).toBe("No puede ser menor que cero.");
    const ict = ictConduitInputSchema.safeParse({ building: "flats", pau: 20, externalM: -5, linkM: 10, linkMounting: "embedded", secondaryM: 999_999, floors: 5, pauPerFloor: 4, verticals: 1 });
    expect(fieldIssue(ict, "externalM")).toBe("No puede ser menor que cero.");
    expect(fieldIssue(ict, "secondaryM")).toBe("Como máximo, 1.000.");
  });
});
