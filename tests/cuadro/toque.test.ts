import { describe, expect, it } from "vitest";
import { doubtfulTerminals } from "@/lib/cuadro/toque";

// Tres bornas de la barra de tierra, a 20 px una de otra.
const bar = [0, 20, 40].map((x, index) => ({ id: `t${index}`, x, y: 0 }));

describe("toque entre bornas", () => {
  it("en el centro de una borna no pregunta", () => {
    expect(doubtfulTerminals({ x: 20, y: 0 }, bar)).toBeNull();
    expect(doubtfulTerminals({ x: 24, y: 2 }, bar)).toBeNull();
  });

  it("entre dos pregunta, de izquierda a derecha", () => {
    expect(doubtfulTerminals({ x: 31, y: 3 }, bar)).toEqual(["t1", "t2"]);
  });

  it("con las bornas separadas no pregunta", () => {
    const apart = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 46, y: 0 }];
    expect(doubtfulTerminals({ x: 12, y: 0 }, apart)).toBeNull();
  });

  it("en pleno centro no pregunta aunque estén muy juntas", () => {
    const tight = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 9.6, y: 0 }];
    expect(doubtfulTerminals({ x: 0.5, y: 0 }, tight)).toBeNull();
    expect(doubtfulTerminals({ x: 4.8, y: 0 }, tight)).toEqual(["a", "b"]);
  });

  it("con la página ampliada cuenta lo que se ve", () => {
    expect(doubtfulTerminals({ x: 27, y: 0 }, bar, 3)).toBeNull();
  });

  it("con una sola borna no hay duda", () => {
    expect(doubtfulTerminals({ x: 0, y: 0 }, [bar[0]!])).toBeNull();
  });
});
