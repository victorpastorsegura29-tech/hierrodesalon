import { describe, expect, it } from "vitest";
import { AIR_WIDTHS_CM, DEFAULT_CHOICE, MAX_ITEMS, MECHANISM_KINDS, PIECE_KINDS, pieceTitle, RADIATOR_ELEMENTS, readChoice, writeChoice, type PieceChoice } from "@/lib/pared/catalogo";

describe("lo elegido cabe en la dirección", () => {
  const samples: PieceChoice[] = [
    DEFAULT_CHOICE,
    { ...DEFAULT_CHOICE, items: ["socket", "doubleSwitch", "tv", "fibre"], finish: "black" },
    { ...DEFAULT_CHOICE, kind: "panel", panelId: "c_40_40_1_1*Ático nº 2*1_C1_10_.0", mounting: "surface", door: true },
    { ...DEFAULT_CHOICE, kind: "air", airCm: AIR_WIDTHS_CM[2] },
    { ...DEFAULT_CHOICE, kind: "radiator", elements: RADIATOR_ELEMENTS[4] },
    { ...DEFAULT_CHOICE, kind: "thermostat" },
    { ...DEFAULT_CHOICE, kind: "charger" },
  ];
  it.each(samples)("y se vuelve a leer igual (%o)", (choice) => {
    expect(readChoice(`#${writeChoice(choice)}`)).toEqual(choice);
  });

  it("solo lleva lo de esa pieza", () => {
    expect(writeChoice({ ...DEFAULT_CHOICE, kind: "thermostat" })).toBe("pieza=termostato");
    expect(writeChoice(DEFAULT_CHOICE)).toBe("pieza=enchufes&marco=enchufe&color=blanco");
  });

  it("si no se entiende, lo de siempre", () => {
    expect(readChoice("")).toEqual(DEFAULT_CHOICE);
    expect(readChoice("#pieza=lampara")).toEqual(DEFAULT_CHOICE);
    expect(readChoice("#pieza=aire&ancho=5000")).toEqual({ ...DEFAULT_CHOICE, kind: "air" });
    expect(readChoice("#pieza=enchufes&marco=nada.enchufe.toString&color=rosa").items).toEqual(["socket"]);
    expect(readChoice(`#pieza=enchufes&marco=${Array(9).fill("red").join(".")}`).items).toHaveLength(MAX_ITEMS);
  });
});

describe("nombres", () => {
  it("de una pieza sola y de un marco", () => {
    expect(pieceTitle({ kind: "mechanisms", items: ["socket"] })).toBe("Enchufe");
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "tv", "data"] })).toBe("Marco de 3: enchufe, antena y red");
    expect(pieceTitle({ kind: "mechanisms", items: ["cooker", "socket"] })).toBe("Marco de 2: enchufe de cocina y enchufe");
    expect(pieceTitle({ kind: "air", items: ["socket"] })).toBe("Aire acondicionado");
  });
  it("los que se repiten, contados", () => {
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "socket"] })).toBe("Marco de 2 enchufes");
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "tv", "socket", "data"] })).toBe("Marco de 4: 2 enchufes, antena y red");
    expect(pieceTitle({ kind: "mechanisms", items: ["data", "data", "data"] })).toBe("Marco de 3 tomas de red");
  });
  it("delante de «interruptor» va «e», y no «y»", () => {
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "switch"] })).toBe("Marco de 2: enchufe e interruptor");
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "socket", "doubleSwitch"] })).toBe("Marco de 3: 2 enchufes e interruptor doble");
    expect(pieceTitle({ kind: "mechanisms", items: ["socket", "switch", "switch"] })).toBe("Marco de 3: enchufe y 2 interruptores");
  });
  it("todas las piezas y todos los mecanismos tienen el suyo", () => {
    expect(new Set(PIECE_KINDS.map((kind) => writeChoice({ ...DEFAULT_CHOICE, kind }))).size).toBe(PIECE_KINDS.length);
    expect(new Set(MECHANISM_KINDS.map((item) => writeChoice({ ...DEFAULT_CHOICE, items: [item] }))).size).toBe(MECHANISM_KINDS.length);
  });
});
