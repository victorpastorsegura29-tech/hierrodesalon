import { describe, expect, it } from "vitest";
import {
  buildingFiberInputSchema,
  calculateBuildingFiber,
  calculateFiberCount,
  calculateFiberLink,
  fiberCountInputSchema,
  fiberLinkInputSchema,
  splitterLossDb,
  type BuildingFiberInput,
  type FiberCountInput,
  type FiberLinkInput,
} from "@/lib/calc/fibra-optica";

const path: BuildingFiberInput = { lengthM: 60, attenuationDbPerKm: 0.4, connections: 2, connectionDb: 0.3, splices: 2, spliceDb: 0.1 };
const building = (changes: Partial<BuildingFiberInput> = {}) => calculateBuildingFiber(buildingFiberInputSchema.parse({ ...path, ...changes }));

describe("red de fibra del edificio (Anexo II, apdo. 6.6.2)", () => {
  it("suma fibra, conexiones y empalmes", () => {
    const result = building();
    expect(result.loss).toMatchObject({ fiberDb: 0.024, connectionsDb: 0.6, splicesDb: 0.2, splittersDb: 0 });
    expect(result.value).toBeCloseTo(0.824, 9);
    expect(result.worstDb).toBeCloseTo(0.024 + 1.2 + 0.2, 9);
    expect(result.status).toBe("cumple");
    expect(result.limit).toMatchObject({ value: 2, unit: "dB" });
  });

  it("hasta 1,55 dB cumple, hasta 2 va al límite y por encima no cumple", () => {
    const status = (total: number) => building({ lengthM: 0, connections: 0, splices: 1, spliceDb: total }).status;
    expect(status(1.55)).toBe("cumple");
    expect(status(1.56)).toBe("limite");
    expect(status(2)).toBe("limite");
    expect(status(2.01)).toBe("no-cumple");
  });

  it("avisa de una conexión fuera de lo que admite el reglamento", () => {
    expect(building({ connectionDb: 0.7 }).warnings.map((warning) => warning.code)).toEqual(["connection-too-lossy"]);
  });
});

describe("enlace con divisores", () => {
  const link: FiberLinkInput = {
    ...path,
    lengthM: 10_000,
    connections: 4,
    splices: 6,
    splittersDb: [splitterLossDb(4), splitterLossDb(16)],
    transmitterDbm: 3,
    sensitivityDbm: -27,
    overloadDbm: -8,
    marginDb: 3,
  };
  const calc = (changes: Partial<FiberLinkInput> = {}) => calculateFiberLink(fiberLinkInputSchema.parse({ ...link, ...changes }));

  it("divisor: 10 · log N más el exceso", () => {
    expect(splitterLossDb(1)).toBe(0);
    expect(splitterLossDb(2)).toBeCloseTo(3.0103 + 0.5, 4);
    expect(splitterLossDb(64)).toBeCloseTo(18.0618 + 3, 4);
    // Dos niveles pierden lo mismo que uno de tantas salidas como su producto
    expect(splitterLossDb(4) + splitterLossDb(16)).toBeCloseTo(splitterLossDb(64), 9);
  });

  it("potencia recibida y margen", () => {
    const result = calc();
    const total = 4 + 1.2 + 0.6 + splitterLossDb(64);
    expect(result.receivedDbm).toBeCloseTo(3 - total, 9);
    expect(result.slackDb).toBeCloseTo(30 - total, 9);
    expect(result.status).toBe("cumple");
  });

  it("sin margen va al límite, y sin potencia no cumple", () => {
    expect(calc({ lengthM: 15_000 }).status).toBe("limite");
    expect(calc({ lengthM: 25_000 }).status).toBe("no-cumple");
  });

  it("si llega demasiada potencia, dice qué atenuador falta", () => {
    const result = calc({ splittersDb: [], lengthM: 1000 });
    expect(result.status).toBe("no-cumple");
    expect(result.attenuatorDb).toBeCloseTo(3 - 0.4 - 1.2 - 0.6 + 8, 9);
  });

  it("la saturación tiene que estar por encima de la sensibilidad", () => {
    expect(fiberLinkInputSchema.safeParse({ ...link, overloadDbm: -30 }).success).toBe(false);
  });
});

describe("número de fibras (Anexo II, apdos. 3.1.4 y 3.3.4)", () => {
  const count = (changes: Partial<FiberCountInput>) =>
    calculateFiberCount(fiberCountInputSchema.parse({ dwellings: 0, premises: 0, undefinedPremisesM2: 0, commonAreas: false, ...changes }));

  it("dos por acometida y un 20 % de reserva", () => {
    expect(count({ dwellings: 20 })).toMatchObject({ drops: 20, demand: 40, fibers: 48, directDrops: true });
    expect(count({ dwellings: 24, premises: 1, commonAreas: true })).toMatchObject({ drops: 27, demand: 54, fibers: 65, directDrops: false });
  });

  it("local sin distribución: una acometida cada 33 m² o fracción", () => {
    // Con una vivienda (1 acometida): es un edificio de viviendas
    expect(count({ dwellings: 1, undefinedPremisesM2: 33 }).drops).toBe(1 + 1);
    expect(count({ dwellings: 1, undefinedPremisesM2: 34 }).drops).toBe(1 + 2);
    expect(count({ dwellings: 1, undefinedPremisesM2: 100 }).drops).toBe(1 + 4);
  });

  it("la fracción se cuenta en cada planta", () => {
    // 80 m² en una planta: 80 / 33 → 3 · en dos plantas de 40 m²: 2 + 2
    expect(count({ dwellings: 1, undefinedPremisesM2: 80 }).drops).toBe(1 + 3);
    expect(count({ dwellings: 1, undefinedPremisesM2: 80, undefinedFloors: 2 }).drops).toBe(1 + 4);
  });

  it("edificio de locales u oficinas: 2 por local y 2 cada 100 m² o fracción (apdo. 3.1.4.a.iii)", () => {
    // 10 · 2 + 2 comunes = 22 acometidas · 2 = 44 fibras · 1,2 = 52,8 → 53
    expect(count({ premises: 10, commonAreas: true })).toMatchObject({ offices: true, drops: 22, demand: 44, fibers: 53 });
    expect(count({ undefinedPremisesM2: 1000, commonAreas: true })).toMatchObject({ drops: 22, fibers: 53 });
    expect(count({ undefinedPremisesM2: 101 }).drops).toBe(4);
    expect(count({ dwellings: 1, premises: 10, commonAreas: true })).toMatchObject({ offices: false, drops: 13 });
  });

  it("sin usuarios no hay resultado", () => {
    expect(fiberCountInputSchema.safeParse({ dwellings: 0, premises: 0, undefinedPremisesM2: 0, commonAreas: true }).success).toBe(false);
  });
});
