// PDF del acta de pruebas con pdf-lib: datos de la obra, tabla de circuitos
// (aislamiento y continuidad), tierra, diferenciales y conclusión.

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { sanitizeText, textRuns, textWidth } from "@/lib/documentos/texto";
import { formatCompact } from "@/lib/formato";
import { drawPhotoSheets, type PdfPhoto } from "@/lib/fotos/pdf";
import { hasLetterhead, type PdfBranding } from "@/lib/marca/membrete";
import { drawFreeMark, drawLetterhead, setPdfCreator } from "@/lib/marca/pdf";
import { evaluateReport, type TestReport, type TestStatus } from "./acta";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.87);
const INK = rgb(0.1, 0.11, 0.13);
const STATUS_COLOR: Record<TestStatus, ReturnType<typeof rgb>> = {
  cumple: rgb(0.05, 0.45, 0.22),
  "no-cumple": rgb(0.7, 0.1, 0.07),
  pendiente: GREY,
};
const STATUS_TEXT: Record<TestStatus, string> = { cumple: "CUMPLE", "no-cumple": "NO CUMPLE", pendiente: "PENDIENTE" };

const value = (number: number | null, unit: string, decimals = 2) => (number === null ? "—" : `${formatCompact(number, decimals)} ${unit}`);

/**
 * `issuer`: nombre de la empresa, si se conoce y no hay membrete.
 * `branding`: logo y datos de la empresa guardados en la cuenta.
 * `photos`: las fotos del acta que haya en este dispositivo; van en hojas aparte, al final.
 */
export async function testReportPdf(report: TestReport, issuer?: string, branding?: PdfBranding, photos: ReadonlyArray<PdfPhoto> = []): Promise<Uint8Array> {
  const evaluation = evaluateReport(report);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Acta de pruebas ${report.title}`);
  setPdfCreator(pdf, branding);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Ω, Δ, ≤ y demás signos van con la fuente Symbol
  const symbol = await pdf.embedFont(StandardFonts.Symbol);

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  const write = (content: string, x: number, size: number, font: PDFFont = regular, color = INK, align: "left" | "right" = "left") => {
    const runs = textRuns(sanitizeText(content), size, font === bold ? "bold" : "regular");
    const width = runs.reduce((sum, run) => sum + run.width, 0);
    let cursor = align === "right" ? x - width : x;
    for (const run of runs) {
      page.drawText(run.text, { x: cursor, y, size, font: run.symbol ? symbol : font, color });
      cursor += run.width;
    }
  };
  const wrap = (content: string, width: number, size: number): string[] => {
    const lines: string[] = [];
    let current = "";
    for (const word of sanitizeText(content).split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (current && textWidth(next, size) > width) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    return current ? [...lines, current] : lines;
  };
  const rule = () => page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: A4.width - MARGIN, y: y + 4 }, thickness: 0.5, color: LINE });
  const ensure = (space: number) => {
    if (y - space > MARGIN + 20) return;
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };
  const heading = (content: string) => {
    ensure(40);
    y -= 8;
    write(content, MARGIN, 11, bold);
    y -= 8;
    rule();
    y -= 12;
  };

  y = await drawLetterhead(pdf, page, { regular, bold, symbol }, branding, { left: MARGIN, right: A4.width - MARGIN, top: y });
  write("ACTA DE PRUEBAS Y VERIFICACIONES", MARGIN, 16, bold);
  write(report.date.split("-").reverse().join("/"), A4.width - MARGIN, 10, regular, GREY, "right");
  y -= 24;
  const header: Array<[string, string]> = [
    ["Obra", report.title],
    ["Dirección", report.address],
    ["Empresa", hasLetterhead(branding) ? "" : (issuer ?? "")],
    ["Técnico", report.tester],
    ["Aparato", report.instrument],
  ];
  for (const [label, content] of header) {
    if (!content) continue;
    write(label, MARGIN, 9, bold, GREY);
    write(content, MARGIN + 80, 10);
    y -= 14;
  }

  heading("Aislamiento y continuidad del conductor de protección");
  write(
    `Ensayo a ${evaluation.testVoltageV} V c.c.; mínimo ${formatCompact(evaluation.minInsulationMohm)} MΩ (ITC-BT-19, apdo. 2.9, tabla 3).`,
    MARGIN,
    9,
    regular,
    GREY,
  );
  y -= 16;
  write("Circuito", MARGIN, 8, bold, GREY);
  write("Aislamiento", 380, 8, bold, GREY, "right");
  write("Continuidad PE", A4.width - MARGIN, 8, bold, GREY, "right");
  y -= 14;
  for (const circuit of report.circuits) {
    ensure(16);
    write(circuit.name || "Sin nombre", MARGIN, 9);
    write(value(circuit.insulationMohm, "MΩ"), 380, 9, regular, INK, "right");
    write(circuit.continuity === "ok" ? "Correcta" : circuit.continuity === "fail" ? "Sin continuidad" : "—", A4.width - MARGIN, 9, regular, INK, "right");
    y -= 13;
  }

  heading("Puesta a tierra");
  write(`Resistencia de tierra medida: ${value(report.earthOhm, "Ω", 1)}`, MARGIN, 10);
  y -= 14;
  if (evaluation.maxEarthOhm !== null) {
    write(
      `Máxima admisible: ${formatCompact(evaluation.maxEarthOhm, 0)} Ω (RA · IΔn ≤ ${evaluation.touchVoltageV} V con ${formatCompact(evaluation.worstSensitivityMa ?? 0)} mA; ITC-BT-24 e ITC-BT-18).`,
      MARGIN,
      9,
      regular,
      GREY,
    );
    y -= 14;
  }

  heading("Diferenciales");
  write("Diferencial", MARGIN, 8, bold, GREY);
  write("IΔn", 290, 8, bold, GREY, "right");
  write("Tiempo", 360, 8, bold, GREY, "right");
  write("Corriente", 440, 8, bold, GREY, "right");
  write("Botón", A4.width - MARGIN, 8, bold, GREY, "right");
  y -= 14;
  for (const rcd of report.rcds) {
    ensure(16);
    write(rcd.name || "Diferencial", MARGIN, 9);
    write(value(rcd.sensitivityMa, "mA", 0), 290, 9, regular, INK, "right");
    write(value(rcd.tripTimeMs, "ms", 0), 360, 9, regular, INK, "right");
    write(value(rcd.tripCurrentMa, "mA", 1), 440, 9, regular, INK, "right");
    write(rcd.testButton === "ok" ? "Dispara" : rcd.testButton === "fail" ? "No dispara" : "—", A4.width - MARGIN, 9, regular, INK, "right");
    y -= 13;
  }

  heading("Comprobaciones");
  for (const check of evaluation.checks) {
    ensure(14);
    write(check.subject, MARGIN, 8.5);
    write(STATUS_TEXT[check.status], A4.width - MARGIN, 8.5, bold, STATUS_COLOR[check.status], "right");
    y -= 12;
  }

  ensure(60);
  y -= 10;
  rule();
  y -= 16;
  write("Resultado:", MARGIN, 12, bold);
  write(STATUS_TEXT[evaluation.status], MARGIN + 70, 12, bold, STATUS_COLOR[evaluation.status]);
  y -= 18;
  if (report.notes) {
    for (const paragraph of `Observaciones: ${report.notes.trim()}`.split(/\n+/)) {
      for (const line of wrap(paragraph, A4.width - 2 * MARGIN, 9)) {
        ensure(13);
        write(line, MARGIN, 9, regular, GREY);
        y -= 12;
      }
    }
    y -= 2;
  }
  write(
    "Los límites del diferencial (tiempo y corriente de disparo) son los habituales de su norma de producto y están pendientes de comprobar.",
    MARGIN,
    7.5,
    regular,
    GREY,
  );
  y -= 40;
  ensure(40);
  write("Firma del técnico:", MARGIN, 9, regular, GREY);

  await drawPhotoSheets(pdf, { regular, bold, symbol }, `Fotos del acta${report.title.trim() ? ` de ${report.title.trim()}` : ""}`, photos);
  drawFreeMark(pdf, { regular, bold, symbol }, branding, MARGIN);
  return pdf.save();
}
