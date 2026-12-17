// Membrete y pie comunes de los PDF de presupuestos, actas de pruebas y partes
// de trabajo: los datos de la empresa arriba (con su logo en los planes de
// pago) y, en el plan gratuito, la marca «Hecho con InstalaCalc» abajo.

import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { embedDataImage } from "@/lib/documentos/pdf";
import { sanitizeText, textRuns, truncateText } from "@/lib/documentos/texto";
import { siteConfig } from "@/config/sitio";
import { fitLogo, hasCompanyData, issuerLines, issuerName, type Brand } from "./marca";

/** Con qué marca sale un PDF. */
export interface PdfBranding {
  /** Datos de la empresa guardados en la cuenta (null si no hay). */
  brand: Brand | null;
  /** true = con el logo propio y sin la marca de InstalaCalc (Pro, o proyecto con el expediente pagado). */
  own: boolean;
}

export interface PdfFonts {
  regular: PDFFont;
  bold: PDFFont;
  /** Letras griegas y signos que Helvetica no tiene. */
  symbol: PDFFont;
}

const INK = rgb(0.055, 0.067, 0.063);
const GREY = rgb(0.4, 0.43, 0.41);
const LINE = rgb(0.83, 0.84, 0.82);

/** Texto de la marca del plan gratuito, al pie de cada hoja. */
export const FREE_MARK = `Hecho con ${siteConfig.name} · ${siteConfig.url.replace(/^https?:\/\//, "")}`;

function write(page: PDFPage, fonts: PdfFonts, content: string, x: number, y: number, size: number, options: { bold?: boolean; color?: ReturnType<typeof rgb>; align?: "left" | "right" } = {}): void {
  const runs = textRuns(sanitizeText(content), size, options.bold ? "bold" : "regular");
  const width = runs.reduce((sum, run) => sum + run.width, 0);
  let cursor = options.align === "right" ? x - width : x;
  for (const run of runs) {
    page.drawText(run.text, { x: cursor, y, size, font: run.symbol ? fonts.symbol : options.bold ? fonts.bold : fonts.regular, color: options.color ?? INK });
    cursor += run.width;
  }
}

/** true si hay algo que poner en el membrete. */
export function hasLetterhead(branding: PdfBranding | undefined): boolean {
  if (!branding?.brand) return false;
  return hasCompanyData(branding.brand) || (branding.own && branding.brand.logo !== null);
}

/**
 * Dibuja el membrete en lo alto de la hoja: el logo a la izquierda (solo con
 * marca propia) y, a la derecha, la empresa con su NIF, dirección y contacto.
 * `top` es la «y» de pdf-lib (desde abajo) donde empieza. Devuelve la «y» donde
 * sigue el documento; la misma `top` si no había nada que poner.
 */
export async function drawLetterhead(
  pdf: PDFDocument,
  page: PDFPage,
  fonts: PdfFonts,
  branding: PdfBranding | undefined,
  box: { left: number; right: number; top: number },
): Promise<number> {
  if (!branding?.brand || !hasLetterhead(branding)) return box.top;
  const { brand } = branding;
  const width = box.right - box.left;

  let image: PDFImage | null = null;
  let logo = { width: 0, height: 0 };
  if (branding.own && brand.logo) {
    image = await embedDataImage(pdf, brand.logo.src, new Map());
    if (image) logo = fitLogo({ width: image.width, height: image.height }, 140, 48);
  }

  const name = issuerName(brand);
  const lines = issuerLines(brand);
  const room = width - (image ? logo.width + 18 : 0);
  const textHeight = (name ? 13 : 0) + lines.length * 10.5;
  const height = Math.max(logo.height, textHeight);

  if (image) page.drawImage(image, { x: box.left, y: box.top - (height + logo.height) / 2, width: logo.width, height: logo.height });

  // El bloque de texto, centrado en vertical con el logo y pegado a la derecha
  let cursor = box.top - (height - textHeight) / 2;
  if (name) {
    write(page, fonts, truncateText(sanitizeText(name), room, 11, "bold"), box.right, cursor - 10, 11, { bold: true, align: "right" });
    cursor -= 13;
  }
  for (const line of lines) {
    write(page, fonts, truncateText(sanitizeText(line), room, 8), box.right, cursor - 8, 8, { color: GREY, align: "right" });
    cursor -= 10.5;
  }

  const bottom = box.top - height - 8;
  page.drawLine({ start: { x: box.left, y: bottom }, end: { x: box.right, y: bottom }, thickness: 0.5, color: LINE });
  return bottom - 22;
}

/** Marca del plan gratuito al pie de todas las hojas. Con marca propia no se dibuja nada. */
export function drawFreeMark(pdf: PDFDocument, fonts: PdfFonts, branding: PdfBranding | undefined, margin: number): void {
  if (branding?.own) return;
  for (const page of pdf.getPages()) write(page, fonts, FREE_MARK, margin, margin / 2 - 2, 7, { color: GREY });
}

/** Quién firma el PDF en sus propiedades: InstalaCalc, salvo con marca propia. */
export function setPdfCreator(pdf: PDFDocument, branding: PdfBranding | undefined): void {
  if (!branding?.own) pdf.setCreator(siteConfig.name);
  else if (branding.brand && issuerName(branding.brand)) pdf.setAuthor(issuerName(branding.brand));
}
