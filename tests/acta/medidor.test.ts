import { describe, expect, it } from "vitest";
import { emptyReport, lastMeasurer } from "@/lib/acta/acta";

describe("técnico y aparato de medida de la última acta", () => {
  it("salen en el acta nueva y el acta sigue sin guardarse hasta que se toca", () => {
    const old = { ...emptyReport("2026-12-01"), tester: "Juan", instrument: "Fluke 1664 FC n.º 123", updatedAt: "2026-12-01T10:00:00.000Z" };
    const newer = { ...emptyReport("2026-12-05"), tester: "Juan", instrument: "Megger MFT1741 n.º 9, calibrado 03/2026", updatedAt: "2026-12-05T10:00:00.000Z" };
    const blank = { ...emptyReport("2026-12-09"), updatedAt: "2026-12-09T10:00:00.000Z" };
    const measurer = lastMeasurer([old, blank, newer]);
    expect(measurer).toEqual({ tester: "Juan", instrument: "Megger MFT1741 n.º 9, calibrado 03/2026" });
    const report = emptyReport("2026-12-22", measurer);
    expect(report.instrument).toBe(measurer?.instrument);
    expect(report.updatedAt).toBe(new Date(0).toISOString());
  });

  it("sin actas anteriores, en blanco", () => {
    expect(lastMeasurer([])).toBeNull();
    expect(emptyReport("2026-12-22").tester).toBe("");
  });
});
