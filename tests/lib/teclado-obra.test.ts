import { describe, expect, it } from "vitest";
import { applyKey } from "@/components/calculadora/obra-keypad";

describe("teclado del modo obra", () => {
  it("la primera cifra sustituye lo que había al entrar en el campo", () => {
    expect(applyKey("25", "4", true)).toBe("4");
    expect(applyKey("4", "0", false)).toBe("40");
  });

  it("una sola coma, y delante un cero si hace falta", () => {
    expect(applyKey("", ",", false)).toBe("0,");
    expect(applyKey("2,5", ",", false)).toBe("2,5");
    expect(applyKey("2.5", ",", false)).toBe("2.5");
    expect(applyKey("25", ",", true)).toBe("0,");
  });

  it("borrar y vaciar", () => {
    expect(applyKey("2,5", "back", false)).toBe("2,");
    expect(applyKey("2,5", "back", true)).toBe("");
    expect(applyKey("2,5", "clear", false)).toBe("");
  });

  it("sin ceros de relleno a la izquierda", () => {
    expect(applyKey("0", "7", false)).toBe("7");
    expect(applyKey("0,", "7", false)).toBe("0,7");
  });
});
