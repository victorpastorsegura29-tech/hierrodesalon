import { describe, expect, it } from "vitest";
import { formatCompact, formatNumber, formatPrice, parseDecimal } from "@/lib/formato";

describe("parseDecimal", () => {
  it("acepta coma y punto como separador decimal", () => {
    expect(parseDecimal("2,5")).toBe(2.5);
    expect(parseDecimal("2.5")).toBe(2.5);
  });

  it("acepta enteros, espacios y decimales sin cero delante o detrás", () => {
    expect(parseDecimal("3000")).toBe(3000);
    expect(parseDecimal(" 25 ")).toBe(25);
    expect(parseDecimal(",5")).toBe(0.5);
    expect(parseDecimal("2,")).toBe(2);
  });

  it("devuelve null si está vacío o no es un número", () => {
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal(",")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("1,2,3")).toBeNull();
    expect(parseDecimal("12a")).toBeNull();
  });

  it("lee el punto siempre como decimal, no como separador de miles", () => {
    expect(parseDecimal("1.500")).toBe(1.5);
  });
});

describe("formatNumber", () => {
  it("redondea con decimales fijos y coma decimal", () => {
    expect(formatNumber(2.3567, 2)).toBe("2,36");
    expect(formatNumber(5.4348, 1)).toBe("5,4");
    expect(formatNumber(3, 2)).toBe("3,00");
  });

  it("pone separador de miles también en números de cuatro cifras", () => {
    expect(formatNumber(3000, 0)).toBe("3.000");
    expect(formatNumber(12500.5, 1)).toBe("12.500,5");
  });
});

describe("formatCompact", () => {
  it("no añade ceros de relleno", () => {
    expect(formatCompact(2.5)).toBe("2,5");
    expect(formatCompact(25)).toBe("25");
    expect(formatCompact(3000)).toBe("3.000");
  });
});

describe("formatPrice", () => {
  it("escribe precios en euros", () => {
    expect(formatPrice(0)).toBe("0 €");
    expect(formatPrice(9.9)).toBe("9,90 €");
    expect(formatPrice(99)).toBe("99 €");
  });
});
