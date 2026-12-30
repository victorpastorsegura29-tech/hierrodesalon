import { describe, expect, it } from "vitest";
import { formatCompact, formatNumber, formatPrice, parseDecimal, thousandsNotice } from "@/lib/formato";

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

  it("lee los puntos como de miles cuando no pueden ser otra cosa", () => {
    expect(parseDecimal("1.500,00")).toBe(1500);
    expect(parseDecimal("1.278,6")).toBe(1278.6);
    expect(parseDecimal("-1.500,5")).toBe(-1500.5);
    expect(parseDecimal("1.500.000")).toBe(1500000);
    expect(parseDecimal("1.234.567,89")).toBe(1234567.89);
    // Mal agrupados: no se adivina
    expect(parseDecimal("1.50,00")).toBeNull();
    expect(parseDecimal("0.500,00")).toBeNull();
    expect(parseDecimal("1500.000,5")).toBeNull();
    expect(parseDecimal("1,500.00")).toBeNull();
  });
});

describe("thousandsNotice", () => {
  it("avisa de que «1.500» se lee como 1,5 y dice cómo escribir el otro número", () => {
    expect(thousandsNotice("1.500")).toBe("«1.500» se lee como 1,5: el punto separa los decimales. Si querías poner 1.500, escribe 1500.");
    expect(thousandsNotice("9.200")).toContain("se lee como 9,2");
    expect(thousandsNotice("12.345")).toContain("escribe 12345");
  });

  it("calla cuando no hay duda", () => {
    for (const text of ["", "1500", "1,500", "1.5", "1.50", "0.038", "1.5000", "1500.000", "1.500,00", "1.500.000", "abc"]) expect(thousandsNotice(text)).toBeNull();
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
