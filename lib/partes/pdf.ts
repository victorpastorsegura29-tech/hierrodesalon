// PDF del parte de trabajo con pdf-lib: cabecera, obra, horas, trabajo hecho,
// material y la firma del cliente.

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { sanitizeText, textRuns } from "@/lib/documentos/texto";
import { formatCompact } from "@/lib/formato";
import { drawPhotoSheets, type PdfPhoto } from "@/lib/fotos/pdf";
import { hasLetterhead, type PdfBranding } from "@/lib/marca/membrete";
import { drawFreeMark, drawLetterhead, setPdfCreator } from "@/lib/marca/pdf";
import { workedHours, type WorkOrder } from "./partes";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.87);
const INK = rgb(0.1, 0.11, 0.13);

/**
 * `issuer`: nombre de la empresa, si se conoce y no hay membrete.
 * `branding`: logo y datos de la empresa guardados en la cuenta.
 * `photos`: las fotos del parte que haya en este dispositivo; van en hojas aparte, al final.
 */
export async function workOrderPdf(order: WorkOrder, issuer?: string, branding?: PdfBranding, photos: ReadonlyArray<PdfPhoto> = []): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Parte de trabajo ${order.number}`);
  setPdfCreator(pdf, branding);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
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
    for (const paragraph of content.split(/\n+/)) {
      let current = "";
      for (const word of sanitizeText(paragraph).split(" ")) {
        const next = current ? `${current} ${word}` : word;
        if (regular.widthOfTextAtSize(next.replace(/[^\x20-\x7e\xa0-\xff]/g, "x"), size) > width && current) {
          lines.push(current);
          current = word;
        } else current = next;
      }
      lines.push(current);
    }
    return lines;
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
  write("PARTE DE TRABAJO", MARGIN, 16, bold);
  write(order.number, A4.width - MARGIN, 12, bold, INK, "right");
  y -= 16;
  write(order.date.split("-").reverse().join("/"), A4.width - MARGIN, 10, regular, GREY, "right");
  y -= 20;
  const hours = workedHours(order);
  const header: Array<[string, string]> = [
    ["Empresa", hasLetterhead(branding) ? "" : (issuer ?? "")],
    ["Cliente", order.client],
    ["Dirección", order.address],
    ["Teléfono", order.phone],
    ["Presupuesto", order.budgetReference],
    [
      "Horario",
      order.start && order.end
        ? `${order.start} a ${order.end} · ${order.workers} ${order.workers === 1 ? "operario" : "operarios"}${hours !== null ? ` · ${formatCompact(hours, 2)} h` : ""}`
        : "",
    ],
  ];
  for (const [label, content] of header) {
    if (!content) continue;
    write(label, MARGIN, 9, bold, GREY);
    write(content, MARGIN + 80, 10);
    y -= 14;
  }

  heading("Trabajo realizado");
  for (const line of wrap(order.work || "—", A4.width - 2 * MARGIN, 10)) {
    ensure(14);
    write(line, MARGIN, 10);
    y -= 13;
  }

  if (order.materials.length > 0) {
    heading("Material");
    write("Descripción", MARGIN, 8, bold, GREY);
    write("Cantidad", A4.width - MARGIN, 8, bold, GREY, "right");
    y -= 14;
    for (const material of order.materials) {
      // La descripción larga sigue en la línea de abajo, sin meterse en la cantidad
      for (const [index, line] of wrap(material.description || "—", A4.width - 2 * MARGIN - 90, 9).entries()) {
        ensure(14);
        write(line, MARGIN, 9);
        if (index === 0) {
          write(
            material.quantity === null ? "—" : `${formatCompact(material.quantity, 2)} ${material.unit}`.trim(),
            A4.width - MARGIN,
            9,
            regular,
            INK,
            "right",
          );
        }
        y -= 13;
      }
    }
  }

  heading("Estado");
  write(order.finished ? "Trabajo terminado." : "Queda trabajo pendiente.", MARGIN, 10, bold);
  y -= 14;
  if (!order.finished && order.pending) {
    for (const line of wrap(order.pending, A4.width - 2 * MARGIN, 10)) {
      ensure(14);
      write(line, MARGIN, 10);
      y -= 13;
    }
  }

  // ----- Firma -----
  ensure(150);
  y -= 20;
  write("Conforme, el cliente:", MARGIN, 10, bold);
  y -= 10;
  if (order.signature) {
    const image = await pdf.embedPng(order.signature.image);
    const scale = Math.min(220 / image.width, 90 / image.height);
    page.drawImage(image, { x: MARGIN, y: y - image.height * scale, width: image.width * scale, height: image.height * scale });
    y -= image.height * scale + 14;
    const signedAt = new Date(order.signature.signedAt);
    write(
      `${order.signature.signer}${Number.isNaN(signedAt.getTime()) ? "" : ` · firmado el ${signedAt.toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}`}`,
      MARGIN,
      9,
      regular,
      GREY,
    );
  } else {
    y -= 70;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + 220, y }, thickness: 0.5, color: GREY });
    y -= 12;
    write("Sin firmar", MARGIN, 9, regular, GREY);
  }

  await drawPhotoSheets(pdf, { regular, bold, symbol }, `Fotos del parte ${order.number}`, photos);
  drawFreeMark(pdf, { regular, bold, symbol }, branding, MARGIN);
  return pdf.save();
}
