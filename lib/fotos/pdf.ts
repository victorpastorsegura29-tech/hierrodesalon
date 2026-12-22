// Hojas de fotos al final del PDF de un parte o de un acta: dos por fila, con
// su pie. Van en hoja aparte para no separar el trabajo de la firma.

import { rgb, type PDFDocument, type PDFFont } from "pdf-lib";
import { sanitizeText, textRuns, truncateText } from "@/lib/documentos/texto";

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const GAP = 16;
const ROWS = 3;
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.87);
const INK = rgb(0.1, 0.11, 0.13);

/** Foto lista para el PDF: la imagen JPEG y su pie. */
export interface PdfPhoto {
  bytes: ArrayBuffer | Uint8Array;
  caption: string;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  symbol: PDFFont;
}

/** Añade las hojas de fotos. `title` es «Fotos del parte P-2026-007». */
export async function drawPhotoSheets(pdf: PDFDocument, fonts: Fonts, title: string, photos: ReadonlyArray<PdfPhoto>): Promise<void> {
  if (photos.length === 0) return;
  const cellWidth = (A4.width - 2 * MARGIN - GAP) / 2;
  const top = A4.height - MARGIN - 34;
  const cellHeight = (top - MARGIN - 20) / ROWS;
  const imageHeight = cellHeight - 26;
  const perPage = ROWS * 2;
  const sheets = Math.ceil(photos.length / perPage);

  for (let sheet = 0; sheet < sheets; sheet += 1) {
    const page = pdf.addPage([A4.width, A4.height]);
    const write = (content: string, x: number, y: number, size: number, bold = false, color = INK) => {
      let cursor = x;
      for (const run of textRuns(sanitizeText(content), size, bold ? "bold" : "regular")) {
        page.drawText(run.text, { x: cursor, y, size, font: run.symbol ? fonts.symbol : bold ? fonts.bold : fonts.regular, color });
        cursor += run.width;
      }
    };
    write(truncateText(sanitizeText(sheets > 1 ? `${title} (${sheet + 1} de ${sheets})` : title), A4.width - 2 * MARGIN, 12, "bold"), MARGIN, A4.height - MARGIN - 8, 12, true);
    page.drawLine({ start: { x: MARGIN, y: A4.height - MARGIN - 16 }, end: { x: A4.width - MARGIN, y: A4.height - MARGIN - 16 }, thickness: 0.5, color: LINE });

    for (const [index, photo] of photos.slice(sheet * perPage, (sheet + 1) * perPage).entries()) {
      const x = MARGIN + (index % 2) * (cellWidth + GAP);
      const cellTop = top - Math.floor(index / 2) * cellHeight;
      const image = await pdf.embedJpg(photo.bytes);
      const scale = Math.min(cellWidth / image.width, imageHeight / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      // Arriba a la izquierda de su hueco, con el pie pegado debajo
      page.drawImage(image, { x, y: cellTop - height, width, height });
      const number = sheet * perPage + index + 1;
      const caption = photo.caption.trim();
      write(truncateText(sanitizeText(caption ? `${number}. ${caption}` : `Foto ${number}`), cellWidth, 9), x, cellTop - height - 12, 9, false, GREY);
    }
  }
}
