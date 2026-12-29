import { describe, expect, it } from "vitest";
import { numberCharacters } from "@/app/documentos/campos";
import { parseDecimal } from "@/lib/formato";

describe("campos numéricos de las memorias y los presupuestos", () => {
  it("no admiten el signo menos: ni una tierra de −5 Ω ni una línea de −12 m", () => {
    expect(numberCharacters("-")).toBe("");
    expect(parseDecimal(numberCharacters("-5"))).toBe(5);
    expect(parseDecimal(numberCharacters("\u221212"))).toBe(12);
  });

  it("siguen admitiendo coma, punto y espacios", () => {
    expect(numberCharacters("2,5")).toBe("2,5");
    expect(numberCharacters("1 200.5")).toBe("1 200.5");
    expect(numberCharacters("25 mm²")).toBe("25 ");
  });
});
