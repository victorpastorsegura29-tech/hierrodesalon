import { describe, expect, it } from "vitest";
import { emptyDossier, exampleDossier, parseDossier } from "@/lib/documentos/expediente";
import { documentationFor, generatorKw, inspectionSummary } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";

// Proyecto o memoria (ITC-BT-04, apdo. 3.1) e inspección inicial (ITC-BT-05, apdo. 4.1).

const DATE = "2026-12-14";

function dossierOf(kind: Dossier["kind"], change: (dossier: Dossier) => void = () => {}): Dossier {
  const dossier = emptyDossier(DATE);
  dossier.kind = kind;
  change(dossier);
  return dossier;
}

const kw = (value: number) => value * 1000;

describe("proyecto o memoria técnica de diseño", () => {
  it("una vivienda normal: basta la memoria y no hay inspección", () => {
    const result = documentationFor(exampleDossier("dwelling", DATE), kw(9.2));
    expect(result.document).toBe("mtd");
    expect(result.findings.map((finding) => finding.group)).toEqual(["e"]);
    expect(result.summary).toContain("Basta la memoria técnica de diseño");
    expect(result.inspection.required).toBe(false);
    expect(result.pending).toEqual([]);
  });

  it("grupo e: más de 100 kW precisa proyecto", () => {
    expect(documentationFor(dossierOf("dwelling"), kw(100)).document).toBe("mtd");
    const result = documentationFor(dossierOf("dwelling"), kw(101));
    expect(result.document).toBe("project");
    expect(result.summary).toContain("grupo e");
  });

  it("vivienda unifamiliar: el límite es de 50 kW (grupo f)", () => {
    expect(documentationFor(dossierOf("detachedDwelling"), kw(50)).document).toBe("mtd");
    const result = documentationFor(dossierOf("detachedDwelling"), kw(55));
    expect(result.document).toBe("project");
    expect(result.findings[0].group).toBe("f");
  });

  it("industria: proyecto por encima de 20 kW e inspección por encima de 100 kW", () => {
    expect(documentationFor(dossierOf("industry"), kw(15)).document).toBe("mtd");
    const medium = documentationFor(dossierOf("industry"), kw(30));
    expect(medium.document).toBe("project");
    expect(medium.inspection.required).toBe(false);
    const large = documentationFor(dossierOf("industry"), kw(150));
    expect(large.inspection.reasons.some((reason) => reason.startsWith("a)"))).toBe(true);
  });

  it("local de pública concurrencia: proyecto siempre e inspección (b)", () => {
    const result = documentationFor(dossierOf("publicPremises"), kw(5));
    expect(result.document).toBe("project");
    expect(result.findings[0].group).toBe("i");
    expect(result.inspection.reasons).toContain("b) Local de pública concurrencia.");
  });

  it("garaje con ventilación forzada: proyecto siempre", () => {
    expect(documentationFor(dossierOf("garageForced", (d) => (d.site.parkingSpaces = 3)), kw(3)).document).toBe("project");
  });

  it("garaje con ventilación natural: proyecto con más de 5 plazas e inspección desde 25", () => {
    const garage = (spaces: number | null) => dossierOf("garageNatural", (d) => (d.site.parkingSpaces = spaces));
    expect(documentationFor(garage(5), kw(3)).document).toBe("mtd");
    expect(documentationFor(garage(6), kw(3)).document).toBe("project");
    expect(documentationFor(garage(24), kw(3)).inspection.required).toBe(false);
    expect(documentationFor(garage(25), kw(3)).inspection.reasons[0]).toContain("c) Aparcamiento de 25 plazas");
    const unknown = documentationFor(garage(null), kw(3));
    expect(unknown.pending.length).toBeGreaterThanOrEqual(2);
  });

  it("local mojado: proyecto por encima de 10 kW e inspección por encima de 25 kW", () => {
    const wet = () => dossierOf("premises", (d) => (d.specialPremises = [{ type: "wet", description: "Lavadero" }]));
    expect(documentationFor(wet(), kw(8)).document).toBe("mtd");
    const project = documentationFor(wet(), kw(12));
    expect(project.document).toBe("project");
    expect(project.findings.some((finding) => finding.group === "c" && finding.requiresProject)).toBe(true);
    expect(project.inspection.required).toBe(false);
    expect(documentationFor(wet(), kw(30)).inspection.reasons.some((reason) => reason.startsWith("d)"))).toBe(true);
  });

  it("ampliación de un local húmedo: proyecto siempre (apdo. 3.2 a)", () => {
    const humid = dossierOf("premises", (d) => {
      d.work = "extension";
      d.specialPremises = [{ type: "humid", description: "Almacén" }];
    });
    const result = documentationFor(humid, kw(5));
    expect(result.document).toBe("project");
    expect(result.findings.find((finding) => finding.group === "b")?.reason).toContain("apdo. 3.2 a");
  });

  it("riesgo de incendio o explosión: proyecto e inspección (c)", () => {
    const result = documentationFor(dossierOf("premises", (d) => (d.fireRisk = true)), kw(5));
    expect(result.document).toBe("project");
    expect(result.findings.some((finding) => finding.group === "l")).toBe(true);
    expect(result.inspection.reasons.some((reason) => reason.startsWith("c)"))).toBe(true);
  });

  it("alumbrado exterior: proyecto e inspección por encima de 5 kW", () => {
    const small = documentationFor(dossierOf("outdoorLighting"), kw(4));
    expect(small.document).toBe("mtd");
    expect(small.inspection.required).toBe(false);
    const large = documentationFor(dossierOf("outdoorLighting"), kw(6));
    expect(large.document).toBe("project");
    expect(large.inspection.reasons.some((reason) => reason.startsWith("g)"))).toBe(true);
  });

  it("otra instalación con su propia potencia: se compara la suya", () => {
    const withSign = dossierOf("premises", (d) => (d.otherInstallations = [{ type: "outdoorLighting", description: "Fachada", powerKw: 7 }]));
    const result = documentationFor(withSign, kw(10));
    const finding = result.findings.find((item) => item.group === "k");
    expect(finding?.requiresProject).toBe(true);
    expect(finding?.powerKw).toBe(7);
    expect(result.inspection.reasons.some((reason) => reason.startsWith("g)"))).toBe(true);
  });

  it("inversor de autoconsumo: cuenta aunque no se marquen los generadores", () => {
    const house = (inverterKw: number, change: (dossier: Dossier) => void = () => {}) =>
      dossierOf("detachedDwelling", (d) => {
        d.supply.inverterKw = inverterKw;
        change(d);
      });
    expect(documentationFor(house(10), kw(14.49)).findings.map((finding) => finding.group)).toEqual(["f"]);
    const result = documentationFor(house(12), kw(9.2));
    expect(result.document).toBe("project");
    expect(result.findings.find((finding) => finding.group === "c")?.powerKw).toBe(12);
    // Marcados sin potencia: vale la del inversor
    const marked = house(6, (d) => (d.otherInstallations = [{ type: "generating", description: "Placas", powerKw: null }]));
    expect(documentationFor(marked, kw(14.49))).toMatchObject({ document: "mtd", undecided: false });
  });

  it("dos instalaciones del mismo grupo: queda la que más pide", () => {
    const both = (heatingKw: number) =>
      dossierOf("premises", (d) => {
        d.otherInstallations = [
          { type: "generating", description: "", powerKw: null },
          { type: "heatingCables", description: "", powerKw: heatingKw },
        ];
      });
    expect(documentationFor(both(3), kw(20))).toMatchObject({ document: "mtd", undecided: true });
    expect(documentationFor(both(11), kw(20))).toMatchObject({ document: "project", undecided: false });
  });

  it("piscina: proyecto por encima de 5 kW e inspección por encima de 10 kW", () => {
    const pool = (powerKw: number) =>
      dossierOf("detachedDwelling", (d) => {
        d.pool.present = true;
        d.pool.powerKw = powerKw;
      });
    expect(documentationFor(pool(3), kw(9.2)).document).toBe("mtd");
    const result = documentationFor(pool(6), kw(9.2));
    expect(result.document).toBe("project");
    expect(result.inspection.required).toBe(false);
    expect(documentationFor(pool(12), kw(20)).inspection.reasons.some((reason) => reason.startsWith("e)"))).toBe(true);
  });

  describe("recarga del vehículo eléctrico (grupo z)", () => {
    const ev = (values: Partial<Dossier["ev"]>) => dossierOf("dwelling", (d) => (d.ev = { ...d.ev, present: true, ...values }));

    it("7,4 kW en el garaje: basta la memoria", () => {
      expect(documentationFor(ev({ powerKw: 7.4 }), kw(9.2)).document).toBe("mtd");
    });

    it("más de 50 kW: proyecto e inspección (h)", () => {
      const result = documentationFor(ev({ powerKw: 60 }), kw(70));
      expect(result.document).toBe("project");
      expect(result.inspection.reasons).toContain("h) Recarga del vehículo eléctrico que requiere proyecto.");
    });

    it("en el exterior el límite baja a 10 kW", () => {
      expect(documentationFor(ev({ powerKw: 12, outdoor: true }), kw(20)).document).toBe("project");
      expect(documentationFor(ev({ powerKw: 12, outdoor: false }), kw(20)).document).toBe("mtd");
    });

    it("modo de carga 4: proyecto siempre", () => {
      expect(documentationFor(ev({ powerKw: 3, mode4: true }), kw(9.2)).document).toBe("project");
    });

    it("sin potencia: queda pendiente", () => {
      expect(documentationFor(ev({ powerKw: null }), kw(9.2)).pending).toContain("Falta la potencia de la recarga del vehículo eléctrico.");
    });
  });

  it("local grande: avisa de que podría ser de pública concurrencia por su ocupación", () => {
    const large = documentationFor(dossierOf("premises", (d) => (d.site.surfaceM2 = 60)), kw(10));
    expect(large.document).toBe("mtd");
    // 60 m² / 0,8 m² por persona = 75 personas > 50
    expect(large.pending.some((note) => note.includes("la ocupación prevista sería de 75 personas"))).toBe(true);
    // El ejemplo del local (38 m², 47 personas) no llega
    expect(documentationFor(exampleDossier("premises", DATE), kw(15)).pending).toEqual([]);
  });

  it("lo contestado de la instalación existente se conserva al guardar y abrir", () => {
    const dossier = dossierOf("publicPremises", (d) => {
      d.work = "modification";
      d.existing = { hadProject: true, projectKw: 12.5, majorModification: false };
      d.ev.existingResidentialGarage = true;
    });
    const opened = parseDossier(JSON.stringify(dossier))!;
    expect(opened.existing).toEqual(dossier.existing);
    expect(opened.ev.existingResidentialGarage).toBe(true);
    expect(documentationFor(opened, kw(5)).document).toBe("mtd");
    // Un borrador de antes de estas preguntas
    const { existing, ...old } = dossier;
    expect(existing).toBeDefined();
    expect(parseDossier(JSON.stringify(old))!.existing).toEqual({ hadProject: null, projectKw: null, majorModification: null });
  });

  it("un borrador de vivienda no arrastra el riesgo de incendio de un local", () => {
    const open = (kind: Dossier["kind"]) => parseDossier(JSON.stringify(dossierOf(kind, (d) => (d.fireRisk = true))))!.fireRisk;
    expect(open("dwelling")).toBe(false);
    expect(open("premises")).toBe(true);
  });

  it("clase «Otra» ampliada: si precisó proyecto y pasa del 50 %, falta un dato", () => {
    const other = (plannedKw: number) =>
      documentationFor(
        dossierOf("other", (d) => {
          d.work = "extension";
          d.existing = { hadProject: true, projectKw: 20, majorModification: null };
        }),
        kw(plannedKw),
      );
    expect(other(60)).toMatchObject({ document: "mtd", undecided: true });
    expect(other(60).pending.join(" ")).toContain("3.2 c");
    expect(other(30)).toMatchObject({ undecided: false, pending: [] });
  });

  it("modificación: avisa de las modificaciones de importancia", () => {
    const result = documentationFor(dossierOf("dwelling", (d) => (d.work = "modification")), kw(9.2));
    expect(result.document).toBe("mtd");
    expect(result.summary).toContain("modificación de importancia");
  });

  it("sin potencia: no se decide a ciegas", () => {
    const result = documentationFor(dossierOf("industry"), 0);
    expect(result.document).toBe("mtd");
    expect(result.pending.some((note) => note.includes("grupo a"))).toBe(true);
  });
});

describe("inspección inicial sin poder descartarla", () => {
  it("sin la potencia no se dice que no procede (ITC-BT-05, apdo. 4.1 a, d, e y g)", () => {
    const cases: Array<[Dossier, number]> = [
      [dossierOf("industry"), 0],
      [dossierOf("outdoorLighting"), 0],
      [dossierOf("premises", (d) => (d.specialPremises = [{ type: "wet", description: "" }])), 0],
      [dossierOf("premises", (d) => (d.otherInstallations = [{ type: "outdoorLighting", description: "", powerKw: null }])), 20],
      [dossierOf("premises", (d) => (d.pool.present = true)), 30],
    ];
    for (const [dossier, power] of cases) {
      const { inspection } = documentationFor(dossier, kw(power));
      expect(inspection).toMatchObject({ required: false, unsure: true });
      expect(inspectionSummary(inspection)).toContain("por confirmar");
    }
    expect(inspectionSummary(documentationFor(dossierOf("dwelling"), kw(9.2)).inspection)).toContain("No pasa inspección");
  });

  it("generador pequeño e inversor grande: manda el mayor", () => {
    const dossier = dossierOf("premises", (d) => {
      d.supply.inverterKw = 15;
      d.otherInstallations = [{ type: "generating", description: "Grupo", powerKw: 3 }];
    });
    expect(generatorKw(dossier)).toBe(15);
    expect(documentationFor(dossier, kw(20)).document).toBe("project");
  });

  it("los cables calefactores de una vivienda no entran en el grupo c", () => {
    const heating = (kind: Dossier["kind"]) => dossierOf(kind, (d) => (d.otherInstallations = [{ type: "heatingCables", description: "", powerKw: 12 }]));
    expect(documentationFor(heating("detachedDwelling"), kw(20)).document).toBe("mtd");
    expect(documentationFor(heating("premises"), kw(20)).document).toBe("project");
  });
});
