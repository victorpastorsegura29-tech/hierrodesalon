import { describe, expect, it } from "vitest";
import { readSavedFields, savedFieldsQuery, savedOption } from "@/lib/enlaces/campos-guardados";

describe("volver a abrir un cálculo con sus campos", () => {
  it("vuelven tal como se escribieron", () => {
    const fields = { terreno: "siliceousSand", picas: "4", largo: "2,5" };
    expect(readSavedFields(new URLSearchParams(savedFieldsQuery(fields)))).toEqual(fields);
  });

  it("los vacíos no se guardan y sin la marca no se lee nada", () => {
    expect(savedFieldsQuery({ a: "", b: "1" })).toBe("guardado=1&b=1");
    expect(readSavedFields(new URLSearchParams("a=1"))).toBeUndefined();
  });

  it("no deja pasar textos raros de una dirección manipulada", () => {
    const params = new URLSearchParams({ guardado: "1", a: "<b>hola</b>", b: "x".repeat(200), c: "3" });
    expect(readSavedFields(params)).toEqual({ c: "3" });
  });

  it("una opción que no existe vuelve a la de partida", () => {
    expect(savedOption("dos", ["uno", "dos"], "uno")).toBe("dos");
    expect(savedOption("tres", ["uno", "dos"], "uno")).toBe("uno");
    expect(savedOption(undefined, ["uno", "dos"], "uno")).toBe("uno");
  });
});
