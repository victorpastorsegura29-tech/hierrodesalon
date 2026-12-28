import { describe, expect, it } from "vitest";
import { roundCents, shownDecimals } from "@/lib/presupuesto/redondeo";

describe("roundCents", () => {
  it("el medio céntimo sube aunque el ordenador lo guarde un poco por debajo", () => {
    expect(roundCents(22.5 * 0.21)).toBe(4.73);
    expect(roundCents(0.3 * 0.75)).toBe(0.23);
    expect(roundCents(1.005)).toBe(1.01);
  });

  it("coincide con la cuenta hecha con enteros en todas las bases hasta 2.000 €", () => {
    for (const vat of [10, 21]) {
      for (let base = 0; base <= 200_000; base += 1) {
        // En céntimos: base · IVA / 100, con el medio hacia arriba y sin decimales por medio
        const exact = Math.floor((base * vat + 50) / 100) / 100;
        if (roundCents(((base / 100) * vat) / 100) !== exact) throw new Error(`${base / 100} € al ${vat} %`);
      }
    }
  });

  it("no toca lo que ya son céntimos, también con importes grandes o negativos", () => {
    for (const value of [0, 0.01, 19.99, 1234.56, 9_999_999.99, -12.34]) expect(roundCents(value)).toBe(value);
  });
});

describe("shownDecimals", () => {
  it("enseña los decimales que tiene el precio, entre dos y cuatro", () => {
    expect([12, 0.5, 1.21, 0.345, 0.004, 1.005, 0.0125, 1 / 3].map((value) => shownDecimals(value))).toEqual([2, 2, 2, 3, 3, 3, 4, 4]);
    // Cantidades: 1,125 h
    expect([1.5, 1.125].map((value) => shownDecimals(value, 2, 3))).toEqual([2, 3]);
  });
});
