// Convierte las páginas de un documento en un archivo PDF con pdf-lib.
// Funciona igual en el navegador y en Node (los tests lo usan): solo necesita
// una función que le dé los bytes del impreso oficial que sirve de fondo.
//
// El PDF sale «plano»: sin casillas editables, con los datos ya dibujados.

import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { parseImageDataUrl } from "@/lib/marca/imagen";
import { BLACK, type DocFile, type PageItem, type Rgb } from "./pagina";
import { sanitizeText, textRuns, type FontStyle } from "./texto";

/** Devuelve los bytes del PDF de un impreso a partir de su dirección. */
export type TemplateLoader = (url: string) => Promise<Uint8Array | ArrayBuffer>;

export interface PdfMeta {
  author?: string;
  subject?: string;
  /** Fecha de creación; si no se da, la de ahora. */
  date?: Date;
  /** Sin la marca «Hecho con InstalaCalc» (planes de pago y documentos sueltos). */
  unbranded?: boolean;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  symbol: PDFFont;
}

function color(value: Rgb | undefined) {
  const [r, g, b] = value ?? BLACK;
  return rgb(r, g, b);
}

/**
 * Incrusta una imagen «data:» (PNG o JPEG) en el PDF; cada imagen distinta
 * entra una sola vez aunque salga en todas las hojas. Si no se puede leer,
 * devuelve null y el documento sale sin ella.
 */
export async function embedDataImage(pdf: PDFDocument, src: string, cache: Map<string, PDFImage | null>): Promise<PDFImage | null> {
  const known = cache.get(src);
  if (known !== undefined) return known;
  let image: PDFImage | null = null;
  const parsed = parseImageDataUrl(src);
  if (parsed) {
    try {
      image = parsed.mime === "image/png" ? await pdf.embedPng(parsed.bytes) : await pdf.embedJpg(parsed.bytes);
    } catch {
      image = null;
    }
  }
  cache.set(src, image);
  return image;
}

function drawItem(page: PDFPage, item: PageItem, fonts: Fonts, images: ReadonlyMap<string, PDFImage | null>): void {
  const height = page.getHeight();
  switch (item.kind) {
    case "image": {
      const image = images.get(item.src);
      if (!image) break;
      // Entera dentro de su caja, centrada y sin deformar
      const scale = Math.min(item.w / image.width, item.h / image.height);
      const width = image.width * scale;
      const drawnHeight = image.height * scale;
      page.drawImage(image, { x: item.x + (item.w - width) / 2, y: height - item.y - (item.h + drawnHeight) / 2, width, height: drawnHeight });
      break;
    }
    case "text": {
      const style: FontStyle = item.font ?? "regular";
      const runs = textRuns(sanitizeText(item.text), item.size, style);
      const total = runs.reduce((sum, run) => sum + run.width, 0);
      const shift = item.align === "center" ? total / 2 : item.align === "right" ? total : 0;
      // El texto en vertical avanza hacia arriba; el normal, hacia la derecha
      let advance = -shift;
      for (const run of runs) {
        page.drawText(run.text, {
          x: item.vertical ? item.x : item.x + advance,
          y: item.vertical ? height - item.y + advance : height - item.y,
          size: item.size,
          font: run.symbol ? fonts.symbol : fonts[style],
          color: color(item.color),
          rotate: item.vertical ? degrees(90) : undefined,
        });
        advance += run.width;
      }
      break;
    }
    case "line":
      page.drawLine({
        start: { x: item.x1, y: height - item.y1 },
        end: { x: item.x2, y: height - item.y2 },
        thickness: item.width ?? 0.7,
        color: color(item.color),
        dashArray: item.dash ? [...item.dash] : undefined,
      });
      break;
    case "rect":
      page.drawRectangle({
        x: item.x,
        y: height - item.y - item.h,
        width: item.w,
        height: item.h,
        color: item.fill ? color(item.fill) : undefined,
        borderColor: item.stroke ? color(item.stroke) : undefined,
        borderWidth: item.stroke ? (item.width ?? 0.7) : 0,
      });
      break;
    case "circle":
      page.drawCircle({
        x: item.cx,
        y: height - item.cy,
        size: item.r,
        color: item.fill ? color(item.fill) : undefined,
        borderColor: item.stroke ? color(item.stroke) : undefined,
        borderWidth: item.stroke ? (item.width ?? 0.7) : 0,
      });
      break;
    case "polyline": {
      const points = item.points;
      let path = "";
      for (let index = 0; index + 1 < points.length; index += 2) {
        path += `${index === 0 ? "M" : "L"} ${points[index]} ${points[index + 1]} `;
      }
      if (item.closed) path += "Z";
      // drawSvgPath usa coordenadas de SVG (la «y» hacia abajo) desde el punto que se le da
      page.drawSvgPath(path, {
        x: 0,
        y: height,
        color: item.fill ? color(item.fill) : undefined,
        borderColor: item.stroke ? color(item.stroke) : undefined,
        borderWidth: item.stroke ? (item.width ?? 0.7) : 0,
      });
      break;
    }
  }
}

/** Genera el PDF de uno o varios documentos, uno detrás de otro. */
export async function renderPdf(files: ReadonlyArray<DocFile>, loadTemplate: TemplateLoader, meta: PdfMeta = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    symbol: await pdf.embedFont(StandardFonts.Symbol),
  };

  // Las páginas de cada impreso de fondo se copian todas de una vez: así lo
  // que comparten (tipos de letra, logotipo) entra una sola vez en el PDF.
  const uses = new Map<string, number[]>();
  for (const file of files) {
    for (const docPage of file.pages) {
      if (!docPage.template) continue;
      const list = uses.get(docPage.template.pdf) ?? [];
      list.push(docPage.template.pageIndex);
      uses.set(docPage.template.pdf, list);
    }
  }
  const copies = new Map<string, PDFPage[]>();
  for (const [url, indices] of uses) {
    const source = await PDFDocument.load(await loadTemplate(url));
    let pending = indices;
    while (pending.length > 0) {
      // Una misma página solo puede ir una vez en cada copia; las repetidas, en otra pasada
      const unique = [...new Set(pending)];
      const copied = await pdf.copyPages(source, unique);
      unique.forEach((pageIndex, position) => {
        const key = `${url}#${pageIndex}`;
        copies.set(key, [...(copies.get(key) ?? []), copied[position]]);
      });
      const seen = new Set<number>();
      pending = pending.filter((pageIndex) => (seen.has(pageIndex) ? true : (seen.add(pageIndex), false)));
    }
  }

  const images = new Map<string, PDFImage | null>();
  for (const file of files) {
    for (const docPage of file.pages) {
      for (const item of docPage.items) {
        if (item.kind === "image") await embedDataImage(pdf, item.src, images);
      }
    }
  }

  for (const file of files) {
    for (const docPage of file.pages) {
      let page: PDFPage;
      const copied = docPage.template ? copies.get(`${docPage.template.pdf}#${docPage.template.pageIndex}`)?.shift() : undefined;
      if (copied) {
        page = pdf.addPage(copied);
      } else {
        page = pdf.addPage([docPage.width, docPage.height]);
      }
      for (const item of docPage.items) {
        const shown = meta.unbranded && item.kind === "text" && item.unbranded !== undefined ? { ...item, text: item.unbranded } : item;
        drawItem(page, shown, fonts, images);
      }
    }
  }

  const date = meta.date ?? new Date();
  pdf.setTitle(files.map((file) => file.title).join(" · "));
  if (meta.author) pdf.setAuthor(meta.author);
  if (meta.subject) pdf.setSubject(meta.subject);
  if (!meta.unbranded) pdf.setCreator("InstalaCalc");
  pdf.setProducer("InstalaCalc (pdf-lib)");
  pdf.setLanguage("es-ES");
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  return pdf.save();
}
