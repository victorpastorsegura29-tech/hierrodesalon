import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";
import {
  emptyReport,
  evaluateReport,
  findReportForDossier,
  parseReport,
  parseReports,
  reportFromDossier,
  reportIssues,
  reportToVerification,
  testReportSchema,
  upsertReport,
  type TestReport,
} from "@/lib/acta/acta";
import { testReportPdf } from "@/lib/acta/pdf";

function filled(): TestReport {
  const report = emptyReport("2026-12-15");
  report.title = "Piso 2.º A";
  report.instrument = "Medidor X serie 123";
  report.circuits = report.circuits.map((circuit, index) => ({ ...circuit, insulationMohm: 200 + index, continuity: "ok" }));
  report.earthOhm = 25;
  report.rcds = [{ ...report.rcds[0], sensitivityMa: 30, tripTimeMs: 22, tripCurrentMa: 21, testButton: "ok" }];
  return report;
}

describe("acta de pruebas", () => {
  it("todo medido y bien: cumple", () => {
    const evaluation = evaluateReport(filled());
    expect(evaluation.status).toBe("cumple");
    // ITC-BT-19 tabla 3: ≤ 500 V → 0,5 MΩ a 500 V
    expect(evaluation.minInsulationMohm).toBe(0.5);
    expect(evaluation.testVoltageV).toBe(500);
    // 50 V / 0,03 A
    expect(evaluation.maxEarthOhm).toBeCloseTo(1666.67, 1);
  });

  it("en blanco queda pendiente", () => {
    expect(evaluateReport(emptyReport("2026-12-15")).status).toBe("pendiente");
  });

  it("sin la sensibilidad de un diferencial, o sin circuitos, no se da por buena", () => {
    // 900 Ω valen con 30 mA (1.667 Ω), pero no con 300 mA (167 Ω): si falta el dato, queda pendiente
    const earthOf = (sensitivityMa: number | null, earthOhm = 900) => {
      const report = filled();
      report.earthOhm = earthOhm;
      report.rcds = [report.rcds[0], { ...report.rcds[0], id: "otro", name: "ID general", sensitivityMa, tripCurrentMa: null }];
      const evaluation = evaluateReport(report);
      return { status: evaluation.status, earth: evaluation.checks.find((check) => check.subject === "Resistencia de tierra")! };
    };
    expect(earthOf(300).status).toBe("no-cumple");
    for (const missing of [null, 0]) {
      expect(earthOf(missing).status).toBe("pendiente");
      expect(earthOf(missing).earth.message).toBe("900 Ω medidos. Falta la sensibilidad de ID general para compararla.");
      // Si ya no vale con el que se conoce, no cumple
      expect(earthOf(missing, 1800).earth.status).toBe("no-cumple");
    }
    expect(evaluateReport({ ...filled(), circuits: [] }).status).toBe("pendiente");
  });

  it("aislamiento bajo, tierra alta o diferencial lento: no cumple", () => {
    const low = filled();
    low.circuits[1].insulationMohm = 0.3;
    expect(evaluateReport(low).status).toBe("no-cumple");

    const earth = filled();
    earth.conductiveLocation = true; // 24 V / 0,03 A = 800 Ω
    earth.earthOhm = 900;
    const evaluation = evaluateReport(earth);
    expect(evaluation.maxEarthOhm).toBeCloseTo(800);
    expect(evaluation.status).toBe("no-cumple");

    const slow = filled();
    slow.rcds[0].tripTimeMs = 350;
    expect(evaluateReport(slow).status).toBe("no-cumple");

    const early = filled();
    early.rcds[0].tripCurrentMa = 10; // por debajo de 0,5 × 30 mA
    expect(evaluateReport(early).status).toBe("no-cumple");
  });

  it("al comparar, los números que enseña no se contradicen", () => {
    const messageOf = (change: (report: TestReport) => void, field: string) => {
      const report = filled();
      change(report);
      const check = evaluateReport(report).checks.find((item) => item.field === (field === "tierra" ? field : `${field.startsWith("ais") ? report.circuits[0].id : report.rcds[0].id}:${field}`))!;
      return `${check.status} | ${check.message}`;
    };
    expect(messageOf((report) => (report.circuits[0].insulationMohm = 0.499), "aislamiento")).toBe("no-cumple | 0,499 MΩ < 0,5 MΩ (ensayo a 500 V c.c.)");
    expect(messageOf((report) => (report.circuits[0].insulationMohm = 0.5), "aislamiento")).toBe("cumple | 0,5 MΩ ≥ 0,5 MΩ (ensayo a 500 V c.c.)");
    expect(messageOf((report) => (report.earthOhm = 1666.7), "tierra")).toBe("no-cumple | 1.666,7 Ω > 1.666,67 Ω (RA · IΔn ≤ 50 V con 30 mA)");
    expect(messageOf((report) => (report.earthOhm = 25), "tierra")).toBe("cumple | 25 Ω ≤ 1.667 Ω (RA · IΔn ≤ 50 V con 30 mA)");
    expect(messageOf((report) => (report.rcds[0].tripCurrentMa = 15), "corriente")).toBe("no-cumple | 15 mA: con 15 mA o menos no debe saltar");
    expect(messageOf((report) => (report.rcds[0].tripCurrentMa = 30.04), "corriente")).toBe("no-cumple | 30,04 mA > 30 mA");
  });

  it("0 ms no es un tiempo medido: queda pendiente", () => {
    const report = filled();
    report.rcds[0].tripTimeMs = 0;
    expect(evaluateReport(report).status).toBe("pendiente");
    expect(reportToVerification(report, emptyDossier().verification).rcdTripOk).toBe(false);
  });

  it("pasa a las verificaciones del expediente", () => {
    const verification = reportToVerification(filled(), emptyDossier().verification);
    expect(verification.insulationMohm).toBe(200);
    expect(verification.earthResistanceOhm).toBe(25);
    expect(verification.rcdTripOk).toBe(true);
    expect(verification.continuityOk).toBe(true);
    expect(verification.notes).toContain("Acta de pruebas del 15/12/2026");
    // Aplicarla dos veces no repite la nota
    expect(reportToVerification(filled(), verification).notes).toBe(verification.notes);
  });

  it("si falta algo, el certificado no da por buenos diferenciales ni continuidad", () => {
    const report = filled();
    report.rcds[0].testButton = "pending";
    report.circuits[0].continuity = "fail";
    const verification = reportToVerification(report, emptyDossier().verification);
    expect(verification.rcdTripOk).toBe(false);
    expect(verification.continuityOk).toBe(false);
  });

  /** Lo que dice la memoria de las medidas que le llegan del acta. */
  const inDossier = (report: TestReport) => {
    const dossier = exampleDossier("dwelling", "2026-12-15");
    dossier.verification = reportToVerification(report, dossier.verification);
    const status = (code: string) => calculateDossier(dossier).checks.find((check) => check.code === code)?.status;
    return { insulation: status("insulation"), pending: status("insulation-pending"), earth: status("earth-measured") };
  };

  it("una medida que no cumple en el acta no sale «cumple» en la memoria", () => {
    expect(inDossier(filled())).toEqual({ insulation: "cumple", pending: undefined, earth: "cumple" });

    // Más de 500 V: el mínimo es 1 MΩ, no 0,5
    const high: TestReport = { ...filled(), insulationClass: 2 };
    high.circuits = high.circuits.map((circuit) => ({ ...circuit, insulationMohm: 0.7 }));
    expect(evaluateReport(high).status).toBe("no-cumple");
    expect(inDossier(high).insulation).toBe("no-cumple");

    // Emplazamiento conductor y diferencial de 300 mA: 24 V / 0,3 A = 80 Ω
    const wet = { ...filled(), conductiveLocation: true, earthOhm: 100 };
    wet.rcds = [{ ...wet.rcds[0], sensitivityMa: 300 }];
    expect(evaluateReport(wet).maxEarthOhm).toBeCloseTo(80, 6);
    expect(inDossier(wet).earth).toBe("no-cumple");
  });

  it("los circuitos sin medir se dicen en la memoria, y lo que falla va a «Revisa»", () => {
    const report = filled();
    report.circuits[0].insulationMohm = null;
    report.rcds[0].tripTimeMs = 900;
    expect(inDossier(report).pending).toBe("limite");
    const issues = reportIssues(report);
    expect(issues.some((line) => line.startsWith("En el acta de pruebas no cumple"))).toBe(true);
    expect(issues.some((line) => line.startsWith("En el acta de pruebas falta por probar"))).toBe(true);
    expect(reportIssues(filled())).toEqual([]);
  });

  it("se guarda y se lee", () => {
    const report = filled();
    expect(parseReport(JSON.stringify(report))).toEqual(report);
    expect(parseReport("roto")).toBeNull();
    const list = upsertReport(upsertReport([], report), { ...report, title: "Otro" });
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("Otro");
  });

  it("guardar una nueva no quita las antiguas, por muchas que haya", () => {
    const report = filled();
    const many = Array.from({ length: 300 }, (_, index) => ({ ...report, id: `acta-${index}` }));
    const read = parseReports(JSON.stringify(upsertReport(many, { ...report, id: "nueva" })));
    expect(read).toHaveLength(301);
    expect([read[0].id, read[300].id]).toEqual(["nueva", "acta-299"]);
  });

  it("hace el PDF con Ω y Δ", async () => {
    const bytes = await testReportPdf(filled(), "Instalaciones Ejemplo");
    expect(bytes.length).toBeGreaterThan(1000);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

describe("corriente de disparo en el borde", () => {
  it("saltar justo con la mitad de IΔn no cumple", () => {
    const report = emptyReport("2026-12-16");
    report.rcds = [{ ...report.rcds[0], sensitivityMa: 30, tripTimeMs: 20, tripCurrentMa: 15, testButton: "ok" }];
    const check = evaluateReport(report).checks.find((item) => item.subject.startsWith("Corriente de disparo"));
    expect(check?.status).toBe("no-cumple");
  });
});

describe("acta hecha desde un expediente", () => {
  const NOW = "2026-12-18T10:00:00.000Z";

  it("trae la derivación, los circuitos y los diferenciales con los suyos", () => {
    const dossier = exampleDossier("dwelling", "2026-12-18");
    const report = reportFromDossier(dossier, "2026-12-18", NOW);
    expect(testReportSchema.safeParse(report).success).toBe(true);
    expect(report.title).toBe(dossier.holder.name);
    expect(report.address).toContain(dossier.site.address);
    expect(report.address).toContain(dossier.site.postalCode);
    expect(report.circuits[0].name).toBe("Derivación individual");
    expect(report.circuits.slice(1).map((circuit) => circuit.name)).toEqual(dossier.circuits.map((circuit) => `${circuit.code} ${circuit.name}`));
    expect(report.circuits.every((circuit) => circuit.insulationMohm === null && circuit.continuity === "pending")).toBe(true);
    expect(report.rcds).toHaveLength(dossier.board.rcds.length);
    // Cada diferencial dice qué circuitos protege, para encontrarlo en el cuadro
    const first = dossier.circuits.filter((circuit) => circuit.rcdId === dossier.board.rcds[0].id).map((circuit) => circuit.code);
    expect(report.rcds[0].name).toBe(`Diferencial 1 (${first.join(", ")})`);
    expect(report.rcds[0].sensitivityMa).toBe(dossier.board.rcds[0].sensitivityMa);
    expect(report.tester).toBe(dossier.installer.installerName);
    // Tiene contenido: se guarda al abrirla
    expect(report.updatedAt).toBe(NOW);
    expect(evaluateReport(report).status).toBe("pendiente");
  });

  it("copia el aparato de medida del acta anterior y añade el diferencial general", () => {
    const dossier = exampleDossier("premises", "2026-12-18");
    dossier.board.mainRcd = { present: true, ratedA: 63, sensitivityMa: 300 };
    const previous = { ...filled(), instrument: "Comprobador MI 3155, n.º 123" };
    const report = reportFromDossier(dossier, "2026-12-18", NOW, { previous, projectId: "proyecto-abc" });
    expect(report.instrument).toBe("Comprobador MI 3155, n.º 123");
    expect(report.projectId).toBe("proyecto-abc");
    expect(report.rcds[0]).toMatchObject({ name: "Diferencial general", sensitivityMa: 300 });
    expect(report.rcds).toHaveLength(dossier.board.rcds.length + 1);
  });

  it("sin titular usa el uso o la unidad del plano", () => {
    const dossier = emptyDossier("2026-12-18");
    dossier.plan = { createdAt: NOW, unitName: "Vivienda 1.º A", files: "edificio.dxf" };
    expect(reportFromDossier(dossier, "2026-12-18", NOW).title).toBe("Vivienda");
    dossier.site.use = "";
    expect(reportFromDossier(dossier, "2026-12-18", NOW).title).toBe("Vivienda 1.º A");
  });

  it("la que ya se hizo para ese expediente se encuentra; la de otra obra no", () => {
    const dossier = exampleDossier("dwelling", "2026-12-18");
    const report = reportFromDossier(dossier, "2026-12-18", NOW);
    const other = { ...filled(), id: "acta-otra" };
    expect(findReportForDossier([other, report], dossier)?.id).toBe(report.id);
    // Con las medidas ya apuntadas sigue siendo la misma
    const measured = { ...report, earthOhm: 20, circuits: report.circuits.map((circuit) => ({ ...circuit, insulationMohm: 300 })) };
    expect(findReportForDossier([measured], dossier)?.id).toBe(report.id);
    // Otro circuito en el expediente: es otra acta
    const changed = structuredClone(dossier);
    changed.circuits.pop();
    expect(findReportForDossier([report], changed)).toBeNull();
    expect(findReportForDossier([], dossier)).toBeNull();
  });
});
