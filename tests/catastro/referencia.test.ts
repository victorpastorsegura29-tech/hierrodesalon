import { describe, expect, it } from "vitest";
import { checkReference, cleanReference, controlLetters, referenceProblem } from "@/lib/catastro/referencia";

// Referencias que devolvió el servicio del Catastro el 23-dic-2026: una casa
// de su documentación, dos edificios públicos y una finca rústica.
const REAL = ["9872023VH5797S0001WX", "1446401VK4714E0001HZ", "0945401VK4704F0001RE", "13077A018000390000MS"];

describe("referencia catastral", () => {
  it.each(REAL)("las letras de control de %s cuadran", (reference) => {
    expect(controlLetters(reference)).toBe(reference.slice(18));
    expect(checkReference(reference)).toEqual({ ok: true, reference });
    expect(referenceProblem(reference)).toBeNull();
  });

  it("ve una errata: el Catastro rechazó la rústica con las letras cambiadas", () => {
    expect(checkReference("13077A018000390000FP")).toMatchObject({ ok: false, reason: "control" });
    expect(checkReference("1446401VK4714E0001WZ")).toMatchObject({ ok: false, reason: "control" });
    expect(referenceProblem("9872023VH5797S0001XW")).toContain("letras finales");
  });

  it("cualquier carácter cambiado de los 18 primeros se nota", () => {
    const [reference] = REAL;
    for (let position = 0; position < 18; position++) {
      const other = /\d/.test(reference[position]) ? String((Number(reference[position]) + 1) % 10) : reference[position] === "A" ? "B" : "A";
      expect(checkReference(reference.slice(0, position) + other + reference.slice(position + 1)).ok, `posición ${position + 1}`).toBe(false);
    }
  });

  it("admite espacios, guiones y minúsculas, y la finca de 14", () => {
    expect(cleanReference(" 9872023 vh5797s 0001-wx ")).toBe(REAL[0]);
    expect(checkReference("9872023 VH5797S")).toEqual({ ok: true, reference: "9872023VH5797S" });
  });

  it("dice cuántos caracteres hay si no son 14 ni 20", () => {
    expect(referenceProblem("9872023VH5797S0001W")).toContain("Tiene 19 caracteres");
    expect(referenceProblem("9")).toContain("Tiene 1 carácter,");
    expect(referenceProblem("  ")).toBeNull();
  });
});
