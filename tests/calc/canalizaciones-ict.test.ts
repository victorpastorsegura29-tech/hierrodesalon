import { describe, expect, it } from "vitest";
import {
  calculateIctConduits,
  ictConduitInputSchema,
  intermediateRegisters,
  mainConduits,
  secondaryConduits,
  type IctConduitInput,
} from "@/lib/calc/canalizaciones-ict";

type Flats = Extract<IctConduitInput, { building: "flats" }>;
type Houses = Extract<IctConduitInput, { building: "houses" }>;

const flats: Flats = {
  building: "flats",
  pau: 14,
  floors: 5,
  pauPerFloor: 3,
  verticals: 1,
  externalM: 10,
  linkM: 12,
  linkMounting: "embedded",
  secondaryM: 8,
};
const houses: Houses = {
  building: "houses",
  pau: 12,
  pauPerRegister: 2,
  commonAreas: true,
  externalM: 10,
  linkM: 10,
  linkMounting: "buried",
  secondaryM: 20,
};
const calcFlats = (changes: Partial<Flats> = {}) => calculateIctConduits(ictConduitInputSchema.parse({ ...flats, ...changes }));
const calcHouses = (changes: Partial<Houses> = {}) => calculateIctConduits(ictConduitInputSchema.parse({ ...houses, ...changes }));
const item = (result: ReturnType<typeof calculateIctConduits>, id: string) => result.items.find((candidate) => candidate.id === id);

describe("canalización principal (Anexo III, apdo. 5.7.1)", () => {
  it.each([
    [1, 5], [10, 5], [11, 6], [20, 6], [21, 7], [30, 7],
    // Más de 30: 1 RTV + 1 cada 20 + 1 + 1 + 1 cada 15 (mínimo 3)
    [31, 8], [40, 8], [45, 9], [46, 10], [80, 13],
  ])("%i usuarios: %i tubos", (pau, total) => {
    const main = mainConduits(pau);
    expect(main.total).toBe(total);
    expect(main.rtv + main.pairs + main.coax + main.fiber + main.spare).toBe(total);
  });

  it("con varias verticales, cada una lleva la suya", () => {
    const result = calcFlats({ pau: 40, verticals: 2, pauPerFloor: 4 });
    expect(result.pauPerVertical).toBe(20);
    expect(result.value).toBe(6);
    expect(item(result, "main")!.name).toContain("en cada vertical");
  });

  it("escaleras desiguales: manda la que más usuarios tiene", () => {
    // 30 usuarios en 22 y 8: por igual saldrían 15 (6 tubos), pero la de 22 pide 7
    expect(calcFlats({ pau: 30, verticals: 2 }).value).toBe(6);
    const result = calcFlats({ pau: 30, verticals: 2, pauLargestVertical: 22 });
    expect([result.pauPerVertical, result.value]).toEqual([22, 7]);
    expect(result.warnings.map((warning) => warning.code)).not.toContain("largest-vertical-mismatch");
  });

  it("un dato imposible de la escalera mayor se corrige y se avisa", () => {
    const low = calcFlats({ pau: 30, verticals: 2, pauLargestVertical: 10 });
    expect(low.pauPerVertical).toBe(15);
    expect(low.warnings.map((warning) => warning.code)).toContain("largest-vertical-mismatch");
    expect(calcFlats({ pau: 30, verticals: 2, pauLargestVertical: 40 }).pauPerVertical).toBe(30);
    // Con una sola vertical no se usa
    expect(calcFlats({ pau: 14, pauLargestVertical: 3 }).pauPerVertical).toBe(14);
  });
});

describe("arqueta de entrada y canalización externa (apdos. 5.1 y 5.2)", () => {
  it.each([
    [4, 3, "400 × 400 × 600 mm"],
    [5, 4, "400 × 400 × 600 mm"],
    [20, 4, "400 × 400 × 600 mm"],
    [21, 5, "600 × 600 × 800 mm"],
    [40, 5, "600 × 600 × 800 mm"],
    [41, 6, "600 × 600 × 800 mm"],
    [101, 6, "800 × 700 × 820 mm"],
  ])("%i usuarios", (pau, conduits, chamber) => {
    const result = calcFlats({ pau, floors: 20, pauPerFloor: 8 });
    expect(result.externalConduits).toBe(conduits);
    expect(item(result, "entry")!.minimum).toBe(chamber);
    // La de enlace inferior lleva los mismos tubos
    expect(item(result, "link")!.minimum).toBe(`${conduits} tubos de 40 a 63 mm`);
  });
});

describe("recintos (apdos. 4.5.3, 4.5.4 y 5.5.1)", () => {
  it("bloque bajo de hasta 16 usuarios: los dos recintos o uno único", () => {
    const { rooms } = calcFlats({ pau: 12, floors: 4 });
    expect(rooms.double).toEqual([2000, 1000, 500]);
    expect(rooms.single).toEqual([2000, 1000, 500]);
    expect(rooms.extended).toBeNull();
    expect(rooms.modularAllowed).toBe(true);
  });

  it("con más de tres alturas o de 16 usuarios, el ampliado", () => {
    expect(calcFlats({ pau: 12, floors: 5 }).rooms).toMatchObject({ single: null, extended: [2000, 2000, 500] });
    expect(calcFlats({ pau: 17, floors: 3, pauPerFloor: 6 }).rooms).toMatchObject({ single: null, extended: [2000, 2000, 500] });
    expect(calcFlats({ pau: 25, floors: 8 }).rooms).toMatchObject({ double: [2000, 1500, 500], single: null, extended: [2000, 3000, 500] });
    expect(calcFlats({ pau: 31, floors: 8 }).rooms).toMatchObject({ single: null, extended: null });
  });

  it("el ampliado mide el doble de ancho que uno de los recintos a los que sustituye", () => {
    for (const pau of [12, 17, 20, 21, 30]) {
      const { double, extended } = calcFlats({ pau, floors: 12, pauPerFloor: 4 }).rooms;
      expect(extended![1]).toBe(2 * double![1]);
    }
  });

  it("edificios grandes, sin armario modular desde 46", () => {
    expect(calcFlats({ pau: 45 }).rooms.modularAllowed).toBe(true);
    expect(calcFlats({ pau: 46 }).rooms).toMatchObject({ double: [2300, 2000, 1000], modularAllowed: false });
    expect(calcFlats({ pau: 75 }).rooms.double).toEqual([2300, 2000, 2000]);
  });

  it("unifamiliares: siempre recinto único", () => {
    expect(calcHouses({ pau: 5 }).rooms).toEqual({ double: null, single: [1000, 1000, 500], extended: null, modularAllowed: true });
    expect(calcHouses({ pau: 5, commonAreas: false }).rooms.single).toEqual([1000, 500, 300]);
    expect(calcHouses({ pau: 40 }).rooms).toMatchObject({ single: [2000, 2000, 1500], modularAllowed: false });
  });
});

describe("registros secundarios (apdo. 5.8)", () => {
  const size = (changes: Partial<Flats>) => calcFlats(changes).secondaryRegister;
  it("según los usuarios", () => {
    expect(size({ pau: 20, pauPerFloor: 3, floors: 7 })).toEqual([450, 450, 150]);
    expect(size({ pau: 20, pauPerFloor: 4, floors: 5 })).toEqual([450, 450, 150]);
    expect(size({ pau: 20, pauPerFloor: 4, floors: 6 })).toEqual([500, 700, 150]);
    expect(size({ pau: 16, pauPerFloor: 5, floors: 4 })).toEqual([500, 700, 150]);
    expect(size({ pau: 21, pauPerFloor: 3, floors: 7 })).toEqual([500, 700, 150]);
    expect(size({ pau: 31 })).toEqual([550, 1000, 150]);
  });
  it("cuenta los usuarios por planta de todas las escaleras", () => {
    expect(size({ pau: 18, pauPerFloor: 3, floors: 3, verticals: 2 })).toEqual([500, 700, 150]);
  });
  it("en unifamiliares, el pequeño", () => {
    expect(calcHouses({ pau: 60 }).secondaryRegister).toEqual([450, 450, 150]);
  });
});

describe("canalización secundaria (apdo. 5.9)", () => {
  it("el tubo más pequeño que llega a todos", () => {
    expect(secondaryConduits(2, false)).toEqual({
      pairs: { conduits: 1, diameterMm: 25 },
      fiber: { conduits: 1, diameterMm: 25 },
      tba: { conduits: 1, diameterMm: 25 },
      rtv: { conduits: 1, diameterMm: 25 },
    });
    expect(secondaryConduits(3, false).pairs.diameterMm).toBe(25);
    expect(secondaryConduits(3, false).tba.diameterMm).toBe(32);
    expect(secondaryConduits(3, true).pairs.diameterMm).toBe(32);
    expect(secondaryConduits(8, false).pairs).toEqual({ conduits: 1, diameterMm: 40 });
    expect(secondaryConduits(9, false).rtv).toEqual({ conduits: 2, diameterMm: 40 });
  });

  it("nunca menos de cuatro tubos, y se dice para qué es cada diámetro", () => {
    expect(item(calcFlats({ pauPerFloor: 2 }), "secondary")!.minimum).toBe("4 tubos de 25 mm");
    expect(item(calcFlats({ pauPerFloor: 3 }), "secondary")!.minimum).toBe("2 de 32 mm (TBA y RTV) y 2 de 25 mm (pares y fibra)");
  });

  it("registro de paso tipo A: con seis viviendas por planta o más de 15 m", () => {
    const note = (result: ReturnType<typeof calculateIctConduits>) => item(result, "dwelling")!.note;
    expect(note(calcFlats({ pauPerFloor: 5, secondaryM: 15 }))).toContain("Directos");
    // Cuentan las viviendas de la planta entera: 4 por vertical en 2 verticales son 8
    expect(note(calcFlats({ pau: 40, pauPerFloor: 4, verticals: 2 }))).toContain("registro de paso tipo A");
    expect(note(calcFlats({ pau: 20, pauPerFloor: 2, verticals: 2 }))).toContain("Directos");
    expect(note(calcFlats({ pauPerFloor: 6 }))).toContain("tipo A");
    expect(note(calcFlats({ secondaryM: 16 }))).toContain("tipo A");
    expect(note(calcHouses({ secondaryM: 15, pauPerRegister: 8 }))).toContain("Directos");
  });
});

describe("registros intermedios y avisos", () => {
  it("cada tantos metros", () => {
    expect([0, 30, 30.5, 60, 61].map((lengthM) => intermediateRegisters(lengthM, 30))).toEqual([0, 0, 1, 1, 2]);
    expect(item(calcFlats({ externalM: 120 }), "external")!.note).toContain("2 arquetas de paso");
    expect(item(calcFlats({ linkM: 45 }), "link")!.note).toContain("(1 en 45 m)");
    expect(item(calcFlats({ linkM: 45, linkMounting: "surface" }), "link")!.note).not.toContain("en 45 m");
  });

  it("avisa si los datos no cuadran o hay demasiados por planta", () => {
    const codes = (changes: Partial<Flats>) => calcFlats(changes).warnings.map((warning) => warning.code);
    expect(codes({})).toEqual([]);
    expect(codes({ pau: 20, pauPerFloor: 3, floors: 5 })).toEqual(["pau-mismatch"]);
    expect(codes({ pau: 40, pauPerFloor: 10, floors: 5 })).toEqual(["too-many-per-floor"]);
  });

  it("no acepta datos imposibles", () => {
    for (const changes of [{ pau: 0 }, { pau: 2.5 }, { floors: 0 }, { linkM: -1 }, { verticals: 0 }]) {
      expect(ictConduitInputSchema.safeParse({ ...flats, ...changes }).success).toBe(false);
    }
  });
});
