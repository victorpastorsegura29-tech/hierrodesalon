import { describe, expect, it } from "vitest";
import { calculateEarth, earthInputSchema, rodsThatFit, type EarthInput } from "@/lib/calc/puesta-a-tierra";
import { EARTH_TARGETS, TERRAIN_MEANS, TERRAIN_RANGES } from "@/lib/normativa/itc-bt-18";

const base: EarthInput = {
  terrain: { kind: "type", id: "poor" },
  conductor: { lengthM: 40, ring: true },
  rods: { count: 2, lengthM: 2 },
  target: { kind: "reference", id: "building" },
};
const calc = (changes: Partial<EarthInput>) => calculateEarth(earthInputSchema.parse({ ...base, ...changes }))!;

describe("resistencia de tierra (ITC-BT-18, tabla 5)", () => {
  it("una pica: R = ρ / L", () => {
    const result = calc({ conductor: undefined, rods: { count: 1, lengthM: 2 } });
    expect(result.resistanceOhm).toBeCloseTo(250, 6);
    expect(result.status).toBe("no-cumple");
    expect(result.rodSpacingM).toBeNull();
  });

  it("conductor enterrado: R = 2 · ρ / L", () => {
    expect(calc({ rods: undefined }).resistanceOhm).toBeCloseTo(25, 6);
  });

  it("placa vertical 0,8 · ρ / P y horizontal, el doble", () => {
    const plates = { count: 1, widthM: 1, heightM: 0.5 };
    const vertical = calc({ rods: undefined, conductor: undefined, plates: { ...plates, position: "vertical" } });
    const horizontal = calc({ rods: undefined, conductor: undefined, plates: { ...plates, position: "horizontal" } });
    expect(vertical.resistanceOhm).toBeCloseTo((0.8 * 500) / 3, 6);
    expect(horizontal.resistanceOhm).toBeCloseTo(2 * vertical.resistanceOhm, 6);
  });

  it("varios electrodos unidos van en paralelo", () => {
    // 1/R = 1/25 + 1/125
    const result = calc({});
    expect(result.resistanceOhm).toBeCloseTo(1 / (1 / 25 + 1 / 125), 6);
    expect(result.status).toBe("cumple");
    expect(result.limit?.value).toBe(37);
  });

  it("como en la tabla A de la GUÍA-BT-26, una pica de 2 m equivale a 4 m de conductor", () => {
    const withRod = calc({ conductor: { lengthM: 40, ring: true }, rods: { count: 1, lengthM: 2 } });
    const withCable = calc({ conductor: { lengthM: 44, ring: true }, rods: undefined });
    expect(withRod.resistanceOhm).toBeCloseTo(withCable.resistanceOhm, 6);
  });
});

describe("separación entre picas", () => {
  it("caben las que quedan a dos veces su longitud", () => {
    expect(rodsThatFit({ lengthM: 40, ring: true }, 2)).toBe(10);
    expect(rodsThatFit({ lengthM: 40, ring: false }, 2)).toBe(11);
    expect(rodsThatFit({ lengthM: 3, ring: true }, 2)).toBe(1);
    expect(rodsThatFit({ lengthM: 3, ring: false }, 2)).toBe(1);
  });

  it("las que no caben no se cuentan y se avisa", () => {
    const crowded = calc({ conductor: { lengthM: 12, ring: true }, rods: { count: 8, lengthM: 2 } });
    const fits = calc({ conductor: { lengthM: 12, ring: true }, rods: { count: 3, lengthM: 2 } });
    expect(crowded.effectiveRods).toBe(3);
    expect(crowded.resistanceOhm).toBeCloseTo(fits.resistanceOhm, 9);
    expect(crowded.warnings.map((warning) => warning.code)).toContain("rods-too-close");
    expect(fits.warnings).toEqual([]);
  });

  it("sin conductor entre ellas se da por hecha la separación, y se dice cuál es", () => {
    const result = calc({ conductor: undefined, rods: { count: 5, lengthM: 2 } });
    expect(result.effectiveRods).toBe(5);
    expect(result.rodSpacingM).toBe(4);
  });
});

describe("terreno", () => {
  it("con una horquilla se calcula con el peor valor y se da el margen", () => {
    const result = calc({ terrain: { kind: "type", id: "clayeySand" } });
    expect(result.resistivityOhmM).toBe(500);
    expect(result.rangeOhm!.max).toBeCloseTo(result.resistanceOhm, 9);
    expect(result.rangeOhm!.min).toBeCloseTo(result.resistanceOhm / 10, 9);
  });

  it("con una pica de prueba, ρ = R · L", () => {
    const result = calc({ terrain: { kind: "testRod", ohm: 60, lengthM: 2 } });
    expect(result.resistivityOhmM).toBe(120);
    expect(result.rangeOhm).toBeNull();
    // La misma pica debe dar otra vez lo medido
    expect(calc({ terrain: { kind: "testRod", ohm: 60, lengthM: 2 }, conductor: undefined, rods: { count: 1, lengthM: 2 } }).resistanceOhm).toBeCloseTo(60, 9);
  });

  it("un terreno que no está en las tablas no se inventa", () => {
    expect(calculateEarth({ ...base, terrain: { kind: "type", id: "otro" } })).toBeNull();
  });

  it("las tablas están bien formadas y sin identificadores repetidos", () => {
    const all = [...TERRAIN_MEANS, ...TERRAIN_RANGES];
    expect(new Set(all.map((terrain) => terrain.id)).size).toBe(all.length);
    for (const terrain of all) {
      expect(terrain.minOhmM).toBeGreaterThan(0);
      expect(terrain.maxOhmM).toBeGreaterThanOrEqual(terrain.minOhmM);
    }
  });
});

describe("valor con el que se compara", () => {
  it("según el diferencial: RA · IΔn ≤ 50 V, o 24 V en local conductor", () => {
    expect(calc({ target: { kind: "rcd", sensitivityMa: 30, conductive: false } }).limitOhm).toBeCloseTo(1666.67, 1);
    expect(calc({ target: { kind: "rcd", sensitivityMa: 300, conductive: true } }).limitOhm).toBeCloseTo(80, 6);
  });

  it("alumbrado exterior: 30 Ω con 300 mA y 24 V caben (9 V)", () => {
    expect((EARTH_TARGETS.outdoorLighting.ohm * 300) / 1000).toBeLessThanOrEqual(24);
  });

  it("dice con qué diferencial basta", () => {
    const result = calc({});
    expect(result.maxSensitivityMa.normal).toBeCloseTo(50_000 / result.resistanceOhm, 6);
    expect(result.maxSensitivityMa.conductive).toBeCloseTo(24_000 / result.resistanceOhm, 6);
  });
});

describe("qué poner para llegar", () => {
  const apply = (input: EarthInput) => {
    const before = calculateEarth(input)!;
    const suggestion = before.suggestion;
    if (!suggestion) return null;
    const next = structuredClone(input);
    if (suggestion.field === "rods") next.rods!.count = suggestion.value;
    if (suggestion.field === "conductor") next.conductor!.lengthM = suggestion.value;
    if (suggestion.field === "plates") next.plates!.count = suggestion.value;
    return { before, after: calculateEarth(next)!, suggestion, next };
  };

  it("más picas, si caben", () => {
    const applied = apply({ ...base, rods: { count: 2, lengthM: 2 }, target: { kind: "reference", id: "lightningBuilding" } })!;
    // 500/15 = 33,33; el anillo pone 20 y faltan 13,33 m de pica: 7 picas
    expect(applied.suggestion).toMatchObject({ field: "rods", value: 7 });
    expect(applied.after.status).not.toBe("no-cumple");
  });

  it("más conductor si las picas ya no caben", () => {
    const applied = apply({ ...base, conductor: { lengthM: 12, ring: true }, rods: { count: 2, lengthM: 2 }, target: { kind: "reference", id: "ict" } })!;
    expect(applied.suggestion.field).toBe("conductor");
    expect(applied.after.status).not.toBe("no-cumple");
  });

  it("si cumple no propone nada, y si es disparatado tampoco", () => {
    expect(calc({}).suggestion).toBeNull();
    expect(calc({ terrain: { kind: "resistivity", ohmM: 10_000 }, conductor: undefined, rods: { count: 1, lengthM: 2 } }).suggestion).toBeNull();
  });

  it("lo que propone siempre cumple, y con una unidad menos no", () => {
    let checked = 0;
    for (const ohmM of [30, 80, 150, 500, 900, 3000]) {
      for (const id of ["building", "lightningBuilding", "ict", "outdoorLighting"] as const) {
        const shapes: Partial<EarthInput>[] = [
          { conductor: undefined, rods: { count: 1, lengthM: 2 } },
          { conductor: undefined, rods: { count: 1, lengthM: 1.5 } },
          { conductor: { lengthM: 8, ring: true }, rods: { count: 1, lengthM: 2 } },
          { conductor: { lengthM: 60, ring: false }, rods: { count: 3, lengthM: 2 } },
          { conductor: { lengthM: 5, ring: true }, rods: undefined },
          { conductor: undefined, rods: undefined, plates: { count: 1, widthM: 1, heightM: 0.5, position: "vertical" } },
        ];
        for (const shape of shapes) {
          const applied = apply({ ...base, terrain: { kind: "resistivity", ohmM }, target: { kind: "reference", id }, ...shape });
          if (!applied) continue;
          checked += 1;
          expect(applied.after.status).not.toBe("no-cumple");
          expect(applied.after.suggestion).toBeNull();
          const less = structuredClone(applied.next);
          if (applied.suggestion.field === "rods") less.rods!.count -= 1;
          if (applied.suggestion.field === "conductor") less.conductor!.lengthM -= 1;
          if (applied.suggestion.field === "plates") less.plates!.count -= 1;
          expect(calculateEarth(less)!.status).toBe("no-cumple");
        }
      }
    }
    expect(checked).toBeGreaterThan(60);
  });
});

describe("distancia al centro de transformación (ITC-BT-18, apdo. 11)", () => {
  it("15 m con menos de 100 Ω·m", () => {
    expect(calc({ terrain: { kind: "resistivity", ohmM: 80 }, transformer: { faultCurrentA: 500, slowClearing: true } }).transformerDistanceM).toBe(15);
  });

  it("D = ρ · Id / (2π · U) en los demás, nunca menos de 15 m", () => {
    const at = (ohmM: number, slowClearing: boolean) =>
      calc({ terrain: { kind: "resistivity", ohmM }, transformer: { faultCurrentA: 500, slowClearing } }).transformerDistanceM!;
    expect(at(500, false)).toBeCloseTo((500 * 500) / (2 * Math.PI * 1200), 6);
    expect(at(500, true)).toBeCloseTo((500 * 500) / (2 * Math.PI * 250), 6);
    expect(at(120, false)).toBe(15);
  });

  it("si no se pide, no sale", () => {
    expect(calc({}).transformerDistanceM).toBeNull();
  });
});

describe("datos que no valen", () => {
  it.each([
    [{ rods: undefined, conductor: undefined }],
    [{ rods: { count: 0, lengthM: 2 } }],
    [{ rods: { count: 1.5, lengthM: 2 } }],
    [{ conductor: { lengthM: -3, ring: true } }],
    [{ terrain: { kind: "resistivity", ohmM: 0 } }],
    [{ target: { kind: "custom", ohm: null } }],
  ])("%j", (changes) => {
    expect(earthInputSchema.safeParse({ ...base, ...changes }).success).toBe(false);
  });
});
