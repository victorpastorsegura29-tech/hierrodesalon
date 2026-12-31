// PDF del informe de una calculadora, con pdf-lib (igual en el navegador y en
// las pruebas). Lo que lleva cada apartado está en lib/informes/informe.ts.

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { encode } from "uqr";
import { DISCLAIMER, siteConfig } from "@/config/sitio";
import { sanitizeText, textRuns, textWidth, wrapText, type FontStyle } from "@/lib/documentos/texto";
import { hasLetterhead, type PdfBranding } from "@/lib/marca/membrete";
import { drawLetterhead, FREE_MARK, setPdfCreator } from "@/lib/marca/pdf";
import { issuerName } from "@/lib/marca/marca";
import { conclusionText, verdictText, type CalcReport, type ReportTable } from "./informe";
import { formatReportCode, verifyUrl } from "./verificacion";

const A4 = { width: 595.28, height: 841.89 };
/** 20 mm de margen, como pide la especificación. */
const MARGIN = 56.7;
const RIGHT = A4.width - MARGIN;
const WIDTH = RIGHT - MARGIN;
/** Donde acaba el cuerpo: debajo va el pie. */
const BOTTOM = 62;

const INK = rgb(0.055, 0.067, 0.063);
const GREY = rgb(0.4, 0.43, 0.41);
const LINE = rgb(0.83, 0.84, 0.82);
const SOFT = rgb(0.955, 0.958, 0.95);

const STATUS_COLORS: Record<CalcReport["result"]["status"], { ink: RGB; soft: RGB }> = {
  cumple: { ink: rgb(0.05, 0.42, 0.21), soft: rgb(0.9, 0.96, 0.92) },
  limite: { ink: rgb(0.6, 0.38, 0.02), soft: rgb(0.99, 0.95, 0.85) },
  "no-cumple": { ink: rgb(0.68, 0.1, 0.07), soft: rgb(0.99, 0.91, 0.9) },
  informativo: { ink: INK, soft: SOFT },
};

/** Código de verificación del informe (null si se generó sin conexión). */
export interface ReportVerification {
  code: string;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  symbol: PDFFont;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Madrid" });
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
}

/**
 * Dibuja el informe. `branding`: membrete y si sale con logo propio y sin la
 * marca de InstalaCalc. `verification`: código para el QR (null = sin él).
 */
export async function calcReportPdf(report: CalcReport, branding: PdfBranding | undefined, verification: ReportVerification | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Informe de cálculo: ${report.calculator.title}`);
  pdf.setSubject(report.calculator.norm);
  pdf.setCreationDate(report.date);
  setPdfCreator(pdf, branding);

  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    symbol: await pdf.embedFont(StandardFonts.Symbol),
  };
  const fontFor = (style: FontStyle) => (style === "bold" ? fonts.bold : style === "italic" ? fonts.italic : fonts.regular);

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;

  /** Escribe una línea (ya cortada) en la «y» actual. */
  const write = (content: string, x: number, size: number, style: FontStyle = "regular", color: RGB = INK, align: "left" | "right" | "center" = "left") => {
    const runs = textRuns(sanitizeText(content), size, style);
    const total = runs.reduce((sum, run) => sum + run.width, 0);
    let cursor = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
    for (const run of runs) {
      page.drawText(run.text, { x: cursor, y, size, font: run.symbol ? fonts.symbol : fontFor(style), color });
      cursor += run.width;
    }
  };
  const newPage = () => {
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };
  /** Salta de hoja si no caben `space` puntos más. */
  const ensure = (space: number) => {
    if (y - space < BOTTOM) newPage();
  };
  /** Párrafo cortado en líneas; devuelve cuántas ocupó. */
  const paragraph = (content: string, x: number, width: number, size: number, style: FontStyle = "regular", color: RGB = INK, leading = size * 1.35) => {
    const lines = wrapText(content, width, size, style);
    for (const line of lines) {
      ensure(leading);
      write(line, x, size, style, color);
      y -= leading;
    }
    return lines.length;
  };
  let section = 0;
  /** Título de apartado. `keep`: puntos que tienen que caber debajo en la misma hoja, para no dejarlo solo al pie. */
  const heading = (title: string, keep = 16) => {
    section += 1;
    // Los títulos largos (los de algunas tablas) siguen en otra línea
    const lines = wrapText(`${section}. ${title}`, WIDTH, 11.5, "bold");
    ensure(32 + keep + (lines.length - 1) * 14);
    y -= 10;
    lines.forEach((line, index) => {
      if (index > 0) y -= 14;
      write(line, MARGIN, 11.5, "bold");
    });
    y -= 7;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: RIGHT, y }, thickness: 0.6, color: LINE });
    y -= 15;
  };
  /** Fila de dos columnas (etiqueta y valor) con el valor a la derecha. */
  const pairRow = (label: string, value: string, size = 9.5, valueStyle: FontStyle = "bold") => {
    const valueWidth = Math.min(WIDTH * 0.45, textWidth(sanitizeText(value), size, valueStyle) + 2);
    const labelLines = wrapText(label, WIDTH - valueWidth - 16, size);
    const valueLines = wrapText(value, WIDTH * 0.45, size, valueStyle);
    const rows = Math.max(labelLines.length, valueLines.length);
    const leading = size * 1.35;
    ensure(rows * leading + 4);
    const top = y;
    labelLines.forEach((line, index) => {
      y = top - index * leading;
      write(line, MARGIN, size, "regular", GREY);
    });
    valueLines.forEach((line, index) => {
      y = top - index * leading;
      write(line, RIGHT, size, valueStyle, INK, "right");
    });
    y = top - rows * leading - 3;
    page.drawLine({ start: { x: MARGIN, y: y + 5 }, end: { x: RIGHT, y: y + 5 }, thickness: 0.3, color: LINE, dashArray: [1, 2] });
    y -= 2;
  };

  // ---- 1. Membrete, título, número y fecha ----
  y = await drawLetterhead(pdf, page, fonts, branding, { left: MARGIN, right: RIGHT, top: y });
  const code = verification ? formatReportCode(verification.code) : null;
  write("INFORME DE CÁLCULO", MARGIN, 8.5, "bold", GREY);
  write(code ? `Nº ${code}` : "Sin código de verificación", RIGHT, 8.5, "bold", GREY, "right");
  y -= 19;
  const titleLines = wrapText(report.calculator.title, WIDTH - 110, 17, "bold");
  titleLines.forEach((line, index) => {
    write(line, MARGIN, 17, "bold");
    if (index === 0) write(`${formatDate(report.date)} · ${formatTime(report.date)}`, RIGHT, 9, "regular", GREY, "right");
    y -= 21;
  });
  write(report.calculator.norm, MARGIN, 9.5, "regular", GREY);
  y -= 8;

  // Empresa (si no hay membrete) y datos de la obra
  const obraRows: Array<[string, string]> = [];
  if (!hasLetterhead(branding) && branding?.brand && issuerName(branding.brand)) obraRows.push(["Empresa", issuerName(branding.brand)]);
  if (report.obra.client) obraRows.push(["Cliente u obra", report.obra.client]);
  if (report.obra.address) obraRows.push(["Dirección", report.obra.address]);
  if (report.obra.reference) obraRows.push(["Referencia", report.obra.reference]);
  if (obraRows.length > 0) {
    y -= 8;
    const boxTop = y + 4;
    y -= 10;
    for (const [label, value] of obraRows) {
      write(label, MARGIN + 10, 8.5, "bold", GREY);
      const lines = wrapText(value, WIDTH - 120, 9.5);
      lines.forEach((line, index) => {
        write(line, MARGIN + 105, 9.5);
        if (index < lines.length - 1) y -= 12.5;
      });
      y -= 14;
    }
    const boxBottom = y + 6;
    page.drawRectangle({ x: MARGIN, y: boxBottom, width: WIDTH, height: boxTop - boxBottom, borderColor: LINE, borderWidth: 0.6 });
    y -= 4;
  }

  // ---- 2. Objeto y normativa ----
  heading("Objeto del cálculo y normativa");
  paragraph(report.calculator.description, MARGIN, WIDTH, 9.5);
  y -= 2;
  paragraph(`Normativa aplicada: ${report.calculator.norm}.`, MARGIN, WIDTH, 9.5);
  if (report.result.limit) {
    paragraph(
      `Límite con el que se compara: ${report.result.limit.label}, ${report.result.limit.valueText} ${report.result.limit.unit} (${report.result.limit.reference}).`,
      MARGIN,
      WIDTH,
      9.5,
    );
  }

  // ---- 3. Datos de entrada ----
  if (report.inputs.length > 0) {
    heading("Datos de entrada");
    for (const input of report.inputs) {
      if (input.kind === "heading") {
        ensure(30);
        y -= 4;
        write(input.label, MARGIN, 9, "bold");
        y -= 14;
        continue;
      }
      pairRow(input.label, `${input.value}${input.unit ? ` ${input.unit}` : ""}`);
    }
  }

  // ---- 4. Desarrollo ----
  if (report.steps.length > 0) {
    heading("Desarrollo del cálculo");
    report.steps.forEach((step, index) => {
      const formula = wrapText(step.formula, WIDTH - 20, 9.5);
      const substitution = step.substitution ? wrapText(step.substitution, WIDTH - 20, 9.5) : [];
      ensure(16 + (formula.length + substitution.length) * 13 + 18);
      write(`${index + 1}. ${step.title}`, MARGIN, 9.5, "bold");
      y -= 14;
      const blockTop = y + 10;
      for (const line of formula) {
        write(line, MARGIN + 12, 9.5);
        y -= 13;
      }
      for (const line of substitution) {
        write(line, MARGIN + 12, 9.5, "regular", GREY);
        y -= 13;
      }
      write(step.result, RIGHT, 10, "bold", INK, "right");
      y -= 8;
      page.drawLine({ start: { x: MARGIN + 4, y: blockTop }, end: { x: MARGIN + 4, y: y + 6 }, thickness: 1.2, color: LINE });
      y -= 6;
    });
  }

  // ---- 5. Resultado y conclusión ----
  {
    const colors = STATUS_COLORS[report.result.pending ? "limite" : report.result.status];
    const verdict = verdictText(report.result);
    const value = `${report.result.valueText} ${report.result.unit}`.trim();
    const conclusion = wrapText(conclusionText(report), WIDTH - 24, 9.5);
    const boxHeight = 58 + conclusion.length * 13;
    heading("Resultado y conclusión", boxHeight + 10);
    const top = y + 6;
    page.drawRectangle({ x: MARGIN, y: top - boxHeight, width: WIDTH, height: boxHeight, color: colors.soft, borderColor: colors.ink, borderWidth: 1.2 });
    y = top - 22;
    write(verdict, MARGIN + 12, 15, "bold", colors.ink);
    write(value, RIGHT - 12, 15, "bold", INK, "right");
    y -= 14;
    write(report.result.label, RIGHT - 12, 8.5, "regular", GREY, "right");
    y -= 15;
    for (const line of conclusion) {
      write(line, MARGIN + 12, 9.5);
      y -= 13;
    }
    y = top - boxHeight - 14;
  }
  for (const item of report.secondary) pairRow(item.label, item.value);
  if (report.warnings.length > 0) {
    y -= 6;
    ensure(30);
    write("Avisos", MARGIN, 9.5, "bold", STATUS_COLORS.limite.ink);
    y -= 14;
    for (const warning of report.warnings) {
      const lines = wrapText(warning, WIDTH - 14, 9);
      ensure(lines.length * 12.5);
      write("•", MARGIN + 2, 9, "bold", STATUS_COLORS.limite.ink);
      for (const line of lines) {
        write(line, MARGIN + 14, 9);
        y -= 12.5;
      }
      y -= 2;
    }
  }

  // ---- 6. Tablas de detalle ----
  for (const table of report.tables) {
    if (table.rows.length === 0) continue;
    heading(table.caption || "Detalle", 44);
    drawTable(table);
  }

  // ---- 7. Observaciones ----
  if (report.notes.trim()) {
    heading("Observaciones del instalador");
    paragraph(report.notes.trim(), MARGIN, WIDTH, 9.5);
  }

  // ---- Verificación ----
  {
    const qrSize = 74;
    // Sin código solo hay dos renglones: no hace falta el hueco del QR
    ensure(verification ? qrSize + 30 : 50);
    y -= 14;
    const top = y;
    if (verification) {
      const url = verifyUrl(siteConfig.url, verification.code);
      drawQr(page, url, MARGIN, top - qrSize, qrSize);
      const x = MARGIN + qrSize + 16;
      y = top - 12;
      write("Código de verificación", x, 8.5, "bold", GREY);
      y -= 18;
      write(formatReportCode(verification.code), x, 15, "bold");
      y -= 16;
      for (const line of wrapText(
        `Escanea el código o entra en ${siteConfig.url.replace(/^https?:\/\//, "")}/verificar y escríbelo: verás los datos y el resultado con los que se hizo este informe, para comprobar que nadie los ha cambiado.`,
        RIGHT - x,
        8.5,
      )) {
        write(line, x, 8.5, "regular", GREY);
        y -= 11.5;
      }
      y = Math.min(y, top - qrSize) - 16;
    } else {
      paragraph(
        "Este informe no lleva código de verificación: al descargarlo no se pudo guardar en la web. Prueba a descargarlo otra vez con conexión.",
        MARGIN,
        WIDTH,
        8.5,
        "regular",
        GREY,
      );
    }
    paragraph(`Datos normativos: versión ${report.normativeVersion}.`, MARGIN, WIDTH, 7.5, "regular", GREY);
  }

  // ---- Pie de todas las hojas ----
  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    page = current;
    page.drawLine({ start: { x: MARGIN, y: 46 }, end: { x: RIGHT, y: 46 }, thickness: 0.5, color: LINE });
    y = 36;
    for (const line of wrapText(DISCLAIMER, WIDTH, 7)) {
      write(line, MARGIN, 7, "regular", GREY);
      y -= 9;
    }
    y = Math.min(y, 25);
    write(`${code ? `Informe ${code} · ` : ""}Página ${index + 1} de ${pages.length}`, RIGHT, 7.5, "regular", GREY, "right");
    if (!branding?.own) write(FREE_MARK, MARGIN, 7, "regular", GREY);
  });

  return pdf.save();

  /** Tabla con cabecera gris; cada columna, tan ancha como pide su texto. */
  function drawTable(table: ReportTable): void {
    const size = 8.5;
    const columns = table.headers.length || (table.rows[0]?.length ?? 1);
    const texts = (column: number) => [table.headers[column] ?? "", ...table.rows.map((row) => row[column] ?? "")];
    const width = (content: string, style: FontStyle) => textWidth(sanitizeText(content), size, style) + 10;
    // Lo mínimo: que quepa la palabra más larga (la de la cabecera va en negrita)
    const minimum = Array.from({ length: columns }, (_, column) =>
      Math.max(
        28,
        ...texts(column).flatMap((content, row) =>
          sanitizeText(content)
            .split(" ")
            .map((word) => width(word, row === 0 ? "bold" : "regular")),
        ),
      ),
    );
    // Lo natural: el texto más largo en una línea, hasta un tope
    const natural = Array.from({ length: columns }, (_, column) =>
      Math.min(200, Math.max(minimum[column], ...texts(column).map((content, row) => width(content, row === 0 ? "bold" : "regular")))),
    );
    const totalMinimum = minimum.reduce((sum, value) => sum + value, 0);
    const extra = natural.reduce((sum, value, column) => sum + (value - minimum[column]), 0);
    const widths =
      totalMinimum >= WIDTH
        ? minimum.map((value) => (value / totalMinimum) * WIDTH)
        : minimum.map((value, column) =>
            extra > 0 ? value + ((natural[column] - value) / extra) * (WIDTH - totalMinimum) : value + (WIDTH - totalMinimum) / columns,
          );
    const xs = widths.map((_, column) => MARGIN + widths.slice(0, column).reduce((sum, width) => sum + width, 0));

    const drawRow = (cells: string[], style: FontStyle, color: RGB, fill: RGB | null) => {
      const lines = cells.map((cell, column) => wrapText(cell ?? "", widths[column] - 8, size, style));
      const rows = Math.max(1, ...lines.map((cellLines) => cellLines.length));
      const height = rows * 11 + 6;
      if (y - height < BOTTOM) {
        newPage();
        if (style !== "bold") drawRow(table.headers, "bold", GREY, SOFT);
      }
      if (fill) page.drawRectangle({ x: MARGIN, y: y - height + 9, width: WIDTH, height, color: fill });
      const top = y;
      lines.forEach((cellLines, column) => {
        cellLines.forEach((line, index) => {
          y = top - index * 11;
          write(line, xs[column] + 4, size, style, color);
        });
      });
      y = top - height;
      page.drawLine({ start: { x: MARGIN, y: y + 9 }, end: { x: RIGHT, y: y + 9 }, thickness: 0.3, color: LINE });
    };

    ensure(40);
    if (table.headers.length > 0) drawRow(table.headers, "bold", GREY, SOFT);
    for (const row of table.rows) drawRow(row, "regular", INK, null);
    y -= 6;
  }
}

/** Dibuja el QR con cuadrados negros (sin imagen: queda nítido a cualquier tamaño). */
function drawQr(page: PDFPage, text: string, x: number, y: number, size: number): void {
  const qr = encode(text, { ecc: "M", border: 0 });
  const cell = size / qr.size;
  for (let row = 0; row < qr.size; row += 1) {
    for (let column = 0; column < qr.size; column += 1) {
      if (!qr.data[row][column]) continue;
      // Un poco más ancho que la celda para que no queden rayas entre cuadros
      page.drawRectangle({ x: x + column * cell, y: y + (qr.size - 1 - row) * cell, width: cell + 0.15, height: cell + 0.15, color: INK });
    }
  }
}
