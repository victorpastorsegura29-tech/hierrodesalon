import { describe, expect, it } from "vitest";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";

describe("huella del expediente", () => {
  it("no cambia con los datos técnicos ni con mayúsculas, acentos o signos", () => {
    const a = exampleDossier("dwelling", "2026-12-16");
    const b = structuredClone(a);
    b.circuits = [];
    b.site.address = b.site.address.toLowerCase().replace(/,/g, " ");
    expect(dossierIdentity(b)).toBe(dossierIdentity(a));
  });

  it("no cambia al completar después la referencia catastral o el CUPS (no se cobra otra vez)", () => {
    const a = exampleDossier("dwelling", "2026-12-16");
    a.site.cadastralRef = "";
    a.supply.cups = "";
    const b = structuredClone(a);
    b.site.cadastralRef = "9872023VH5797S0001WX";
    b.supply.cups = "ES0021000000000000AA";
    expect(dossierIdentity(b)).toBe(dossierIdentity(a));
  });

  it("cambia con otro titular u otra obra", () => {
    const a = exampleDossier("dwelling", "2026-12-16");
    const b = structuredClone(a);
    b.holder.idNumber = "12345678Z";
    expect(dossierIdentity(b)).not.toBe(dossierIdentity(a));
    const c = structuredClone(a);
    c.site.address = "Otra calle, 5";
    expect(dossierIdentity(c)).not.toBe(dossierIdentity(a));
  });

  it("un borrador sin datos de la obra cuenta cada versión aparte", () => {
    const a = emptyDossier("2026-12-16");
    const b = structuredClone(a);
    b.holder.name = "Otro";
    expect(dossierIdentity(a)).toMatch(/^borrador:/);
    expect(dossierIdentity(b)).not.toBe(dossierIdentity(a));
  });

  it("un borrador de antes de guardar los límites del acta sigue siendo el mismo", () => {
    const now = emptyDossier("2026-12-16");
    const before = structuredClone(now) as unknown as { verification: Record<string, unknown> };
    delete before.verification.reportLimits;
    expect(dossierIdentity(now)).toBe(dossierIdentity(before as unknown as typeof now));
  });

  it("sin datos, un borrador de antes de preguntar por la instalación que ya existía sigue siendo el mismo", () => {
    const now = emptyDossier("2026-12-20");
    const before = structuredClone(now) as unknown as { existing?: unknown; ev: { existingResidentialGarage?: boolean } };
    delete before.existing;
    delete before.ev.existingResidentialGarage;
    expect(dossierIdentity(now)).toBe(dossierIdentity(before as unknown as typeof now));
  });

  it("reconoce los ejemplos, pero no si se les pone otra obra", () => {
    expect(isExampleDossier(exampleDossier("dwelling"))).toBe(true);
    expect(isExampleDossier(exampleDossier("premises"))).toBe(true);
    const real = exampleDossier("dwelling");
    real.site.address = "Calle Real, 8";
    expect(isExampleDossier(real)).toBe(false);
    expect(isExampleDossier(emptyDossier("2026-12-16"))).toBe(false);
  });
});
