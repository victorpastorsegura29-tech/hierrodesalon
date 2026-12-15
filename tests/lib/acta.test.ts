import { describe, expect, it } from "vitest";
import { emptyDossier } from "@/lib/documentos/expediente";
import { emptyReport, evaluateReport, parseReport, reportToVerification, upsertReport, type TestReport } from "@/lib/acta/acta";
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

  it("se guarda y se lee", () => {
    const report = filled();
    expect(parseReport(JSON.stringify(report))).toEqual(report);
    expect(parseReport("roto")).toBeNull();
    const list = upsertReport(upsertReport([], report), { ...report, title: "Otro" });
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe("Otro");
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
