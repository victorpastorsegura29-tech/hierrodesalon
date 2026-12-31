// El ejemplo de cada comunidad que se enseña en Precios y en Memorias.

import { describe, expect, it } from "vitest";
import { provinceFromPostalCode } from "@/lib/documentos/codigo-postal";
import { buildDocuments, REGIONS } from "@/lib/documentos/documentos";
import { exampleDossier, regionExample } from "@/lib/documentos/expediente";

describe("ejemplo por comunidad", () => {
  it.each(REGIONS.map((region) => region.code))("%s: sale con su impreso, su provincia y sin nada que no quepa", (code) => {
    const dossier = regionExample(code, "2026-12-22");
    const province = provinceFromPostalCode(dossier.site.postalCode);
    expect(province?.region).toBe(code);
    expect(dossier.site.province).toBe(province?.name);
    const set = buildDocuments(dossier);
    // Ceuta tiene certificado propio, pero no memoria
    expect(set.officialForm).toBe(code !== "general" && code !== "ceuta");
    expect(set.officialCertificate).toBe(!["general", "valencia", "asturias"].includes(code));
    expect(set.notes.filter((note) => note.code.startsWith("overflow"))).toEqual([]);
    expect(set.certificateNotes.filter((note) => note.code.startsWith("overflow"))).toEqual([]);
    expect(set.result.checks.filter((check) => check.status === "no-cumple")).toEqual([]);
  });

  it("los datos siguen siendo los inventados del ejemplo", () => {
    const dossier = regionExample("galicia");
    const base = exampleDossier();
    expect(dossier.holder.name).toBe(base.holder.name);
    expect(dossier.holder.idNumber).toBe("00000000T");
    expect(dossier.site.address).toBe(base.site.address);
  });
});
