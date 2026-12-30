// PDF del presupuesto con pdf-lib: una o varias hojas A4 con la cabecera, las
// partidas por capítulos, el total con IVA, las condiciones y la aceptación del
// cliente. Si es un particular que firma fuera del local, lleva además la hoja de
// desistimiento (ver desistimiento.ts). Los costes del instalador no se dibujan nunca. Funciona en el
// navegador y en Node.

import { LineCapStyle, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { sanitizeText, textRuns } from "@/lib/documentos/texto";
import { formatNumber } from "@/lib/formato";
import { hasLetterhead, type PdfBranding } from "@/lib/marca/membrete";
import { drawFreeMark, drawLetterhead, setPdfCreator } from "@/lib/marca/pdf";
import type { PlanExtract } from "@/lib/planos/extracto";
import { CONSUMER_LAW_URL, contractName, EARLY_START_TEXT, EMPTY_TRADER, GUARANTEE_REMINDER, withdrawalForm, withdrawalNotice, type TraderDetails } from "./desistimiento";
import type { BudgetAcceptance } from "./guardados";
import { budgetChapterName, deliverableBudget, unitLabel, type Budget, type BudgetSettings } from "./presupuesto";
import { shownDecimals } from "./redondeo";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
// Tinta y grises neutros de la web (sin el tinte azul de antes).
const GREY = rgb(0.4, 0.43, 0.41);
const LINE = rgb(0.83, 0.84, 0.82);
const INK = rgb(0.055, 0.067, 0.063);

/** Columnas: descripción, cantidad, unidad, precio e importe (x de su borde derecho, salvo la descripción). */
const COLUMNS = { description: MARGIN, quantity: 380, unit: 392, price: 470, amount: A4.width - MARGIN };

const euros = (value: number) => `${formatNumber(value, 2)} €`;

export interface BudgetPdfInput {
  budget: Budget;
  settings: BudgetSettings;
  /** Resumen del plano del que sale; null si está hecho a mano. */
  extract: PlanExtract | null;
  /** Fecha del presupuesto. */
  date: Date;
  /** Nombre de la empresa o del instalador, si se conoce y no hay membrete. */
  issuer?: string;
  /** Logo y datos de la empresa guardados en la cuenta. */
  branding?: PdfBranding;
  /** Aceptación firmada por el cliente, si ya ha firmado. */
  acceptance?: BudgetAcceptance | null;
  /** Datos de la empresa para la hoja de desistimiento; firmado, valen los que se guardaron con la firma. */
  trader?: TraderDetails;
}

export async function budgetPdf({ budget: full, settings, extract, date, issuer, branding, acceptance, trader = EMPTY_TRADER }: BudgetPdfInput): Promise<Uint8Array> {
  const budget = deliverableBudget(full);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Presupuesto ${settings.reference || settings.site || extract?.unitName || settings.client}`.trim());
  setPdfCreator(pdf, branding);
  pdf.setCreationDate(date);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const symbol = await pdf.embedFont(StandardFonts.Symbol);

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;

  // Ω, ≤, Δ y demás signos van con la fuente Symbol: Helvetica no los tiene y el PDF no saldría
  const runsOf = (value: string, size: number, font: PDFFont) => textRuns(value, size, font === bold ? "bold" : "regular");
  const widthOf = (value: string, size: number, font: PDFFont) => runsOf(value, size, font).reduce((sum, run) => sum + run.width, 0);
  const text = (value: string, x: number, size: number, font: PDFFont = regular, color = INK, align: "left" | "right" = "left") => {
    const clean = sanitizeText(value);
    let cursor = align === "right" ? x - widthOf(clean, size, font) : x;
    for (const run of runsOf(clean, size, font)) {
      page.drawText(run.text, { x: cursor, y, size, font: run.symbol ? symbol : font, color });
      cursor += run.width;
    }
  };
  /** Corta un texto en líneas que caben en `width`. */
  const wrap = (value: string, width: number, size: number, font: PDFFont = regular): string[] => {
    const words = sanitizeText(value).split(" ");
    const lines: string[] = [];
    let current = "";
    for (let word of words) {
      const next = current ? `${current} ${word}` : word;
      if (widthOf(next, size, font) <= width) {
        current = next;
        continue;
      }
      if (current) lines.push(current);
      // Una palabra más ancha que la columna (una dirección web, por ejemplo) se parte
      while (widthOf(word, size, font) > width) {
        let fits = word.length - 1;
        while (fits > 1 && widthOf(word.slice(0, fits), size, font) > width) fits -= 1;
        lines.push(word.slice(0, fits));
        word = word.slice(fits);
      }
      current = word;
    }
    if (current) lines.push(current);
    return lines;
  };
  const rule = () => page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: A4.width - MARGIN, y: y + 4 }, thickness: 0.5, color: LINE });
  const ensure = (space: number) => {
    if (y - space > MARGIN + 20) return;
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };

  // ----- Cabecera -----
  y = await drawLetterhead(pdf, page, { regular, bold, symbol }, branding, { left: MARGIN, right: A4.width - MARGIN, top: y });
  text("PRESUPUESTO", MARGIN, 18, bold);
  text(date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }), A4.width - MARGIN, 10, regular, GREY, "right");
  y -= 16;
  if (settings.reference) {
    for (const [index, piece] of wrap(`Referencia: ${settings.reference}`, A4.width - 2 * MARGIN, 10).entries()) {
      if (index > 0) y -= 13;
      text(piece, A4.width - MARGIN, 10, regular, GREY, "right");
    }
  }
  y -= 22;
  const header: Array<[string, string]> = [
    ["Empresa", hasLetterhead(branding) ? "" : (issuer ?? "")],
    ["Cliente", settings.client],
    ["", clientDetailsLine(settings)],
    ["Obra", settings.site || (extract?.unitName ?? "")],
    ["Instalación", extract ? `${extract.unitName}, ${formatNumber(extract.areaM2, 2)} m²${extract.dwelling ? `, electrificación ${extract.dwelling.gradeName.toLowerCase()}` : ""}` : ""],
    ["Plano", extract ? extract.files.join(", ") : ""],
  ];
  for (const [label, value] of header) {
    if (!value) continue;
    if (label) text(label, MARGIN, 9, bold, GREY);
    for (const piece of wrap(value, A4.width - 2 * MARGIN - 80, 10)) {
      text(piece, MARGIN + 80, 10);
      y -= 14;
    }
  }
  y -= 10;

  // ----- Partidas -----
  const tableHead = () => {
    text("Descripción", COLUMNS.description, 8, bold, GREY);
    text("Cantidad", COLUMNS.quantity, 8, bold, GREY, "right");
    text("Precio", COLUMNS.price, 8, bold, GREY, "right");
    text("Importe", COLUMNS.amount, 8, bold, GREY, "right");
    y -= 6;
    rule();
    y -= 12;
  };
  tableHead();
  for (const { chapter, amount } of budget.chapters) {
    ensure(40);
    text(budgetChapterName(chapter, extract === null), COLUMNS.description, 10, bold);
    text(euros(amount), COLUMNS.amount, 10, bold, INK, "right");
    y -= 15;
    for (const line of budget.lines.filter((item) => item.chapter === chapter)) {
      const pieces = wrap(line.description, COLUMNS.quantity - COLUMNS.description - 50, 9);
      ensure(pieces.length * 12 + 4);
      pieces.forEach((piece, index) => {
        text(piece, COLUMNS.description + 8, 9);
        if (index === 0) {
          text(formatNumber(line.quantity, Number.isInteger(line.quantity) ? 0 : shownDecimals(line.quantity, 2, 3)), COLUMNS.quantity, 9, regular, INK, "right");
          text(unitLabel(line.unit), COLUMNS.unit, 9, regular, GREY);
          text(`${formatNumber(line.price, shownDecimals(line.price))} €`, COLUMNS.price, 9, regular, INK, "right");
          text(euros(line.amount), COLUMNS.amount, 9, regular, INK, "right");
        }
        y -= 12;
      });
    }
    y -= 6;
  }

  // ----- Totales -----
  ensure(70);
  rule();
  y -= 14;
  const total = (label: string, value: number, strong = false) => {
    text(label, COLUMNS.price, strong ? 11 : 10, strong ? bold : regular, INK, "right");
    text(euros(value), COLUMNS.amount, strong ? 11 : 10, strong ? bold : regular, INK, "right");
    y -= strong ? 18 : 15;
  };
  total("Base imponible", budget.subtotal);
  total(`IVA (${formatNumber(budget.vatPercent, Number.isInteger(budget.vatPercent) ? 0 : 1)} %)`, budget.vat);
  total("Total", budget.total, true);

  // ----- Validez y condiciones -----
  y -= 10;
  const small = (value: string) => {
    for (const piece of wrap(value, A4.width - 2 * MARGIN, 8)) {
      ensure(11);
      text(piece, MARGIN, 8, regular, GREY);
      y -= 11;
    }
  };
  const heading = (value: string) => {
    text(value, MARGIN, 10, bold);
    y -= 6;
    rule();
    y -= 11;
  };
  const measured = extract ? `Cantidades medidas sobre el plano con un margen del ${formatNumber(extract.marginPercent, 0)} % para puntas y conexiones. ` : "";
  const validity = `${measured}Oferta válida durante ${settings.validityDays} ${settings.validityDays === 1 ? "día" : "días"}.`;
  const conditions = settings.conditions.trim();
  if (conditions === "") {
    ensure(40);
    small(`${validity} No incluye ayudas de albañilería ni lo que no figure en este presupuesto.`);
  } else {
    ensure(54);
    heading("Condiciones");
    for (const paragraph of conditions.split(/\r?\n/)) {
      if (paragraph.trim() === "") {
        y -= 5;
        continue;
      }
      for (const piece of wrap(paragraph.trim(), A4.width - 2 * MARGIN, 9)) {
        ensure(12);
        text(piece, MARGIN, 9);
        y -= 12;
      }
      y -= 2;
    }
    y -= 4;
    small(validity);
  }

  // ----- Aceptación del cliente -----
  // Lo que se entregó y pidió al firmar; sin firmar, lo que hay que entregar
  const withdrawal = acceptance ? acceptance.withdrawal : settings.withdrawalDays ? { days: settings.withdrawalDays, earlyStart: false, trader } : null;
  const body = (value: string, indent = 0, size = 9) => {
    for (const piece of wrap(value, A4.width - 2 * MARGIN - indent, size)) {
      ensure(size + 3);
      text(piece, MARGIN + indent, size);
      y -= size + 3;
    }
  };
  y -= 16;
  ensure(withdrawal ? 190 : 128);
  heading("Aceptación del cliente");
  if (withdrawal) {
    body(`El cliente ha recibido antes de firmar la información sobre el derecho de desistimiento y el formulario, que van al final de este presupuesto${acceptance ? ", y le parece bien recibirlos en PDF" : ""}.`);
    if (!acceptance || withdrawal.earlyStart) {
      y -= 3;
      page.drawRectangle({ x: MARGIN, y: y - 1.5, width: 9, height: 9, borderColor: INK, borderWidth: 0.8 });
      if (withdrawal.earlyStart) {
        page.drawLine({ start: { x: MARGIN + 2, y: y + 3 }, end: { x: MARGIN + 4, y: y + 0.8 }, thickness: 1.2, color: INK });
        page.drawLine({ start: { x: MARGIN + 4, y: y + 0.8 }, end: { x: MARGIN + 7.5, y: y + 5.8 }, thickness: 1.2, color: INK });
      }
      body(EARLY_START_TEXT, 16);
    }
    y -= 5;
  }
  if (acceptance) {
    text(`Acepta este presupuesto por ${euros(acceptance.total)}, IVA incluido.`, MARGIN, 9);
    y -= 8;
    const image = await pdf.embedPng(acceptance.image);
    const scale = Math.min(200 / image.width, 72 / image.height);
    page.drawImage(image, { x: MARGIN, y: y - image.height * scale, width: image.width * scale, height: image.height * scale });
    y -= image.height * scale + 11;
    const signedAt = new Date(acceptance.signedAt);
    const when = Number.isNaN(signedAt.getTime()) ? "" : `Firmado el ${signedAt.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}`;
    small([acceptance.signer, when].filter(Boolean).join(" · "));
  } else {
    text("Nombre, DNI y fecha:", MARGIN, 9, regular, GREY);
    text("Firma:", MARGIN + 270, 9, regular, GREY);
    y -= 56;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + 230, y }, thickness: 0.5, color: GREY });
    page.drawLine({ start: { x: MARGIN + 270, y }, end: { x: A4.width - MARGIN, y }, thickness: 0.5, color: GREY });
    y -= 11;
  }

  // ----- Hoja de desistimiento (modelo oficial) -----
  if (withdrawal) {
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
    text("Información sobre el derecho de desistimiento", MARGIN, 14, bold);
    y -= 24;
    for (const block of withdrawalNotice(withdrawal.days, withdrawal.trader)) {
      heading(block.title);
      for (const paragraph of block.paragraphs) {
        body(paragraph);
        y -= 4;
      }
      y -= 6;
    }
    body(GUARANTEE_REMINDER);
    y -= 14;
    const form = withdrawalForm(withdrawal.trader, contractName(settings));
    ensure(210);
    page.drawLine({ start: { x: MARGIN, y: y + 6 }, end: { x: A4.width - MARGIN, y: y + 6 }, thickness: 0.8, color: GREY, dashArray: [4, 4] });
    y -= 14;
    heading(form.title);
    body(form.note);
    y -= 6;
    for (const line of form.lines) {
      body(line);
      if (line.endsWith(":")) {
        // Raya para escribir, desde donde acaba el texto hasta el margen
        let from = MARGIN + widthOf(sanitizeText(wrap(line, A4.width - 2 * MARGIN, 9).at(-1) ?? ""), 9, regular) + 6;
        if (A4.width - MARGIN - from < 160) {
          // No queda sitio para escribir: la raya va debajo
          from = MARGIN;
          y -= 22;
        }
        page.drawLine({ start: { x: from, y: y + 10 }, end: { x: A4.width - MARGIN, y: y + 10 }, thickness: 0.5, color: GREY });
      }
      y -= 10;
    }
    small(form.foot);
    small(`Textos del anexo I de la Ley General para la Defensa de los Consumidores y Usuarios (Real Decreto Legislativo 1/2007): ${CONSUMER_LAW_URL.replace("https://www.", "").replace(/#.*$/, "")}`);
  }

  // Plan gratuito: símbolo y marca de InstalaCalc al pie. Con marca propia, nada.
  if (!branding?.own) for (const sheet of pdf.getPages()) drawSymbol(sheet, A4.width - MARGIN - 14, MARGIN / 2 - 4, 14);
  drawFreeMark(pdf, { regular, bold, symbol }, branding, MARGIN);

  return pdf.save();
}

/** NIF, domicilio, teléfono y correo del cliente en una línea (vacía si no hay ninguno). */
export function clientDetailsLine(settings: Pick<BudgetSettings, "clientIdNumber" | "clientAddress" | "clientPhone" | "clientEmail">): string {
  return [settings.clientIdNumber.trim() ? `NIF ${settings.clientIdNumber.trim()}` : "", settings.clientAddress, settings.clientPhone, settings.clientEmail]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * Símbolo de InstalaCalc a una tinta (contacto abierto: línea, cuchilla y
 * punto), dibujado con trazos para no incrustar imágenes. Mismas medidas que
 * public/logo-simbolo.svg en su rejilla de 64. (x, y) es la esquina de abajo a
 * la izquierda y `size` el lado del cuadrado, en puntos.
 */
export function drawSymbol(page: PDFPage, x: number, y: number, size: number) {
  const scale = size / 64;
  const at = (gx: number, gy: number) => ({ x: x + gx * scale, y: y + (64 - gy) * scale });
  const stroke = { thickness: 9 * scale, color: INK, lineCap: LineCapStyle.Round };
  page.drawLine({ start: at(9, 40), end: at(21, 40), ...stroke });
  page.drawLine({ start: at(21, 40), end: at(40.92, 23.29), ...stroke });
  page.drawLine({ start: at(47, 40), end: at(55, 40), ...stroke });
  const dot = at(47, 40);
  page.drawCircle({ x: dot.x, y: dot.y, size: 7 * scale, color: INK });
}
