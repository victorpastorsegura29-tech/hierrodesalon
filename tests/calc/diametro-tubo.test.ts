import { describe, expect, it } from "vitest";
import { calculateConduit } from "@/lib/calc/diametro-tubo";

describe("E11 · diámetro de tubo (ITC-BT-21)", () => {
  it("tabla 5, empotrado: 3 conductores de 2,5 mm² → 20 mm", () => {
    const outcome = calculateConduit({ mode: "table", mounting: "embedded", sectionMm2: 2.5, conductors: 3 });
    expect(outcome.ok && outcome.result.value).toBe(20);
  });

  it("tabla 2, superficie: 5 de 6 mm² → 25 mm; 3 de 2,5 mm² → 16 mm", () => {
    const a = calculateConduit({ mode: "table", mounting: "surface", sectionMm2: 6, conductors: 5 });
    const b = calculateConduit({ mode: "table", mounting: "surface", sectionMm2: 2.5, conductors: 3 });
    expect(a.ok && a.result.value).toBe(25);
    expect(b.ok && b.result.value).toBe(16);
  });

  it("tabla 9, enterrado: hasta 6 conductores va en la primera columna", () => {
    const four = calculateConduit({ mode: "table", mounting: "buried", sectionMm2: 16, conductors: 4 });
    const seven = calculateConduit({ mode: "table", mounting: "buried", sectionMm2: 16, conductors: 7 });
    expect(four.ok && four.result.value).toBe(63);
    expect(seven.ok && seven.result.value).toBe(75);
  });

  it("fuera de tabla: dice por qué", () => {
    const many = calculateConduit({ mode: "table", mounting: "embedded", sectionMm2: 2.5, conductors: 6 });
    expect(many.ok).toBe(false);
    expect(!many.ok && many.reason).toBe("too-many-conductors");
    const odd = calculateConduit({ mode: "table", mounting: "embedded", sectionMm2: 3, conductors: 3 });
    expect(!odd.ok && odd.reason).toBe("section-not-in-table");
    const empty = calculateConduit({ mode: "table", mounting: "surface", sectionMm2: 240, conductors: 3 });
    expect(!empty.ok && empty.reason).toBe("empty-cell");
  });

  it("por sección ocupada: 3 veces en empotrado", () => {
    const outcome = calculateConduit({ mode: "fill", mounting: "embedded", cables: [{ outerDiameterMm: 10, count: 2 }] });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const occupied = 2 * Math.PI * 25;
    expect(outcome.result.occupiedMm2).toBeCloseTo(occupied);
    expect(outcome.result.requiredMm2).toBeCloseTo(occupied * 3);
    // √(4 · 3 · 2 · 25π / π) = √600
    expect(outcome.result.value).toBeCloseTo(Math.sqrt(600));
    expect(outcome.result.kind).toBe("inner");
  });
});
