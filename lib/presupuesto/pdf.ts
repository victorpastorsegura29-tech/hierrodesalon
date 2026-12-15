// PDF del presupuesto con pdf-lib: una o varias hojas A4 con la cabecera, las
// partidas por capítulos y el total con IVA. Funciona en el navegador y en Node.

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { sanitizeText } from "@/lib/documentos/texto";
import { formatNumber } from "@/lib/formato";
import type { PlanExtract } from "@/lib/planos/extracto";
import { BUDGET_CHAPTER_NAMES, type Budget, type BudgetSettings } from "./presupuesto";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.87);
const INK = rgb(0.1, 0.11, 0.13);

/** Columnas: descripción, cantidad, unidad, precio e importe (x de su borde derecho, salvo la descripción). */
const COLUMNS = { description: MARGIN, quantity: 380, unit: 392, price: 470, amount: A4.width - MARGIN };

const euros = (value: number) => `${formatNumber(value, 2)} €`;

export interface BudgetPdfInput {
  budget: Budget;
  settings: BudgetSettings;
  extract: PlanExtract;
  /** Fecha del presupuesto. */
  date: Date;
  /** Nombre de la empresa o del instalador, si se conoce. */
  issuer?: string;
}

export async function budgetPdf({ budget, settings, extract, date, issuer }: BudgetPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Presupuesto ${settings.reference || extract.unitName}`);
  pdf.setCreator("InstalaCalc");
  pdf.setCreationDate(date);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;

  const text = (value: string, x: number, size: number, font: PDFFont = regular, color = INK, align: "left" | "right" = "left") => {
    const clean = sanitizeText(value);
    const width = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: align === "right" ? x - width : x, y, size, font, color });
  };
  /** Corta un texto en líneas que caben en `width`. */
  const wrap = (value: string, width: number, size: number, font: PDFFont = regular): string[] => {
    const words = sanitizeText(value).split(" ");
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && current) {
        lines.push(current);
        current = word;
      } else current = next;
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
  text("PRESUPUESTO", MARGIN, 18, bold);
  text(date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }), A4.width - MARGIN, 10, regular, GREY, "right");
  y -= 16;
  if (settings.reference) text(`Referencia: ${settings.reference}`, A4.width - MARGIN, 10, regular, GREY, "right");
  y -= 22;
  const header: Array<[string, string]> = [
    ["Empresa", issuer ?? ""],
    ["Cliente", settings.client],
    ["Obra", settings.site || extract.unitName],
    ["Instalación", `${extract.unitName}, ${formatNumber(extract.areaM2, 2)} m²${extract.dwelling ? `, electrificación ${extract.dwelling.gradeName.toLowerCase()}` : ""}`],
    ["Plano", extract.files.join(", ")],
  ];
  for (const [label, value] of header) {
    if (!value) continue;
    text(label, MARGIN, 9, bold, GREY);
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
    text(BUDGET_CHAPTER_NAMES[chapter], COLUMNS.description, 10, bold);
    text(euros(amount), COLUMNS.amount, 10, bold, INK, "right");
    y -= 15;
    for (const line of budget.lines.filter((item) => item.chapter === chapter)) {
      const pieces = wrap(line.description, COLUMNS.quantity - COLUMNS.description - 50, 9);
      ensure(pieces.length * 12 + 4);
      pieces.forEach((piece, index) => {
        text(piece, COLUMNS.description + 8, 9);
        if (index === 0) {
          text(formatNumber(line.quantity, Number.isInteger(line.quantity) ? 0 : 2), COLUMNS.quantity, 9, regular, INK, "right");
          text(line.unit, COLUMNS.unit, 9, regular, GREY);
          text(euros(line.price), COLUMNS.price, 9, regular, INK, "right");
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

  // ----- Pie -----
  y -= 10;
  ensure(40);
  for (const piece of wrap(
    `Cantidades medidas sobre el plano con un margen del ${formatNumber(extract.marginPercent, 0)} % para puntas y conexiones. Oferta válida durante ${settings.validityDays} días. No incluye ayudas de albañilería ni lo que no figure en este presupuesto.`,
    A4.width - 2 * MARGIN,
    8,
  )) {
    text(piece, MARGIN, 8, regular, GREY);
    y -= 11;
  }

  return pdf.save();
}
