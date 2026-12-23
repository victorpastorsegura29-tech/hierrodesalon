import { describe, expect, it } from "vitest";
import { readUnits } from "@/lib/catastro/leer";
import { applyPatch, ownSurface, patchNames, planFill, surfaceText, undoPatch, unitValues, readableUse } from "@/lib/catastro/rellenar";
import { dossierIdentity } from "@/lib/documentos/huella";
import { emptyDossier } from "@/lib/documentos/expediente";
import { BLOCK, FLAT, HOUSE } from "./datos/respuestas";

function first(answer: unknown) {
  const read = readUnits(answer);
  if (!read.ok) throw new Error("no se ha leído");
  return read.value[0];
}

describe("rellenar el emplazamiento con el Catastro", () => {
  it("rellena lo que está en blanco y deja la superficie para quien la pida", () => {
    const { site } = emptyDossier("2026-12-23");
    const { fill, differ } = planFill(site, unitValues(first(HOUSE)));
    expect(fill).toEqual({ cadastralRef: "9872023VH5797S0001WX", address: "Calle Gloria, 51", postalCode: "13730", town: "Santa Cruz de Mudela", province: "Ciudad Real" });
    // «Vivienda» ya estaba, y es lo que dice el Catastro
    expect(differ).toEqual({});
    expect(patchNames(fill)).toBe("referencia catastral, emplazamiento, código postal, localidad y provincia");
  });

  it("no cambia lo escrito: lo que dice lo mismo se deja, lo distinto se avisa", () => {
    const { site } = emptyDossier("2026-12-23");
    Object.assign(site, { address: "C/ de la Gloria, n.º 51, bajo", town: "Santa Cruz de Múdela", postalCode: "13731", use: "Peluquería" });
    const { fill, differ } = planFill(site, unitValues(first(HOUSE)));
    expect(Object.keys(fill).sort()).toEqual(["cadastralRef", "province"]);
    expect(differ).toEqual({ postalCode: "13730", use: "Vivienda" });
  });

  it("otra calle, otro número u otro tipo de vía son otra dirección", () => {
    const values = unitValues(first(HOUSE));
    for (const address of ["Calle Gloria, 52", "Plaza Gloria, 51", "Calle Mayor, 51"]) {
      const { site } = emptyDossier("2026-12-23");
      site.address = address;
      expect(planFill(site, values).differ.address, address).toBe("Calle Gloria, 51");
    }
  });

  it("una referencia escrita con espacios es la misma", () => {
    const { site } = emptyDossier("2026-12-23");
    site.cadastralRef = "9872023 VH5797S 0001 WX";
    expect(planFill(site, unitValues(first(HOUSE)))).toMatchObject({ differ: {} });
  });

  it("deshacer vuelve a como estaba, sin pisar lo escrito después", () => {
    const { site } = emptyDossier("2026-12-23");
    const before = { ...site };
    const applied = applyPatch(site, unitValues(first(HOUSE), {}, 109));
    expect(site).toMatchObject({ address: "Calle Gloria, 51", surfaceM2: 109 });
    site.town = "Otro sitio";
    undoPatch(site, applied);
    expect(site).toEqual({ ...before, town: "Otro sitio" });
  });

  it("superficie: la de la vivienda si lo es, y si no la construida sin zonas comunes", () => {
    expect(ownSurface(first(HOUSE), true)).toBe(109);
    expect(ownSurface(first(HOUSE), false)).toBe(308);
    expect(ownSurface(first(FLAT), true)).toBe(60);
    expect(ownSurface(first(FLAT), false)).toBe(60);
    expect(ownSurface(first(BLOCK), false)).toBe(41);
    expect(surfaceText(first(HOUSE))).toBe("308 m² construidos (vivienda 109, almacén 187, otros usos 12)");
    expect(surfaceText(first(FLAT))).toBe("67 m² construidos (vivienda 60, zonas comunes 7)");
    expect(surfaceText(first(BLOCK))).toBe("41 m² construidos");
  });

  it("el uso, con palabras de impreso", () => {
    expect(readableUse("Residencial")).toBe("Vivienda");
    expect(readableUse("Ocio y Hosteleria")).toBe("Ocio y hostelería");
    expect(readableUse("Oficinas")).toBe("Oficinas");
    expect(readableUse("")).toBe("");
  });

  it("poner solo la referencia no cuenta como otra obra", () => {
    const dossier = emptyDossier("2026-12-23");
    Object.assign(dossier.holder, { idNumber: "12345678Z" });
    Object.assign(dossier.site, { address: "Calle Gloria, 51", postalCode: "13730" });
    const before = dossierIdentity(dossier);
    applyPatch(dossier.site, planFill(dossier.site, unitValues(first(HOUSE))).fill);
    expect(dossier.site.cadastralRef).toBe("9872023VH5797S0001WX");
    expect(dossierIdentity(dossier)).toBe(before);
  });
});
