// Convierte las páginas de un documento en un archivo PDF con pdf-lib.
// Funciona igual en el navegador y en Node (los tests lo usan): solo necesita
// una función que le dé los bytes del impreso oficial que sirve de fondo.
//
// En los impresos oficiales, lo que va dentro de cada casilla sale como campo
// de formulario: se ve igual que el texto dibujado y se puede corregir en
// cualquier lector de PDF (Acrobat, el navegador, Vista Previa…). Las cruces
// salen como casillas marcables. El resto (anexos, unifilar) va dibujado.

import {
  degrees,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineCap,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  LineCapStyle,
  PDFDocument,
  PDFName,
  StandardFonts,
  TextAlignment,
  type AppearanceProviderFor,
  type PDFCheckBox,
  type PDFForm,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import { parseImageDataUrl } from "@/lib/marca/imagen";
import { BLACK, CROSS_INSET, CROSS_WIDTH, INK, type DocFile, type LineItem, type PageItem, type Rgb, type TextItem } from "./pagina";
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
  /** false: todo dibujado, sin campos de formulario. Por defecto, casillas editables. */
  editable?: boolean;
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

/** Contador de campos para que cada uno tenga un nombre distinto. */
interface FieldContext {
  form: PDFForm;
  fonts: Fonts;
  pageNumber: number;
  count: number;
}

/** Cruz de las casillas marcadas, con el mismo trazo que la dibujada. */
function crossAppearance(colour: Rgb): AppearanceProviderFor<PDFCheckBox> {
  return (_checkBox, widget) => {
    const { width, height } = widget.getRectangle();
    const inset = Math.min(width, height) * CROSS_INSET;
    const [r, g, b] = colour;
    const on = [
      pushGraphicsState(),
      setStrokingRgbColor(r, g, b),
      setLineWidth(CROSS_WIDTH),
      setLineCap(LineCapStyle.Butt),
      moveTo(inset, inset),
      lineTo(width - inset, height - inset),
      moveTo(inset, height - inset),
      lineTo(width - inset, inset),
      stroke(),
      popGraphicsState(),
    ];
    return { normal: { on, off: [] }, down: { on, off: [] } };
  };
}

/**
 * Pone un renglón de una casilla como campo de texto. Devuelve false si no se
 * puede (letras que Helvetica no tiene, como Ω o ≥): entonces se dibuja.
 */
function addTextField(page: PDFPage, item: TextItem & { box: NonNullable<TextItem["box"]> }, context: FieldContext): boolean {
  if (item.vertical) return false;
  const text = sanitizeText(item.text);
  const style: FontStyle = item.font ?? "regular";
  if (textRuns(text, item.size, style).some((run) => run.symbol)) return false;
  const font = context.fonts[style];
  try {
    font.encodeText(text);
  } catch {
    return false;
  }
  context.count += 1;
  const field = context.form.createTextField(`hoja${context.pageNumber}_casilla${context.count}`);
  field.setText(text);
  field.setAlignment(item.align === "center" ? TextAlignment.Center : item.align === "right" ? TextAlignment.Right : TextAlignment.Left);
  field.disableScrolling();
  field.disableSpellChecking();
  const { box } = item;
  field.addToPage(page, {
    x: box.x,
    y: page.getHeight() - box.y - box.h,
    width: box.w,
    height: box.h,
    font,
    textColor: color(item.color),
    // Sin fondo ni borde: solo el texto, encima del impreso
    backgroundColor: undefined,
    borderColor: undefined,
    borderWidth: 0,
  });
  // El tamaño va en la apariencia por defecto (/DA), que crea addToPage
  field.setFontSize(item.size);
  field.updateAppearances(font);
  return true;
}

/** Pone la cruz de una casilla como casilla marcable (ya marcada). */
function addCheckBox(page: PDFPage, item: LineItem & { check: NonNullable<LineItem["check"]> }, context: FieldContext): void {
  context.count += 1;
  const checkBox = context.form.createCheckBox(`hoja${context.pageNumber}_marca${context.count}`);
  const { check } = item;
  checkBox.addToPage(page, {
    x: check.x,
    y: page.getHeight() - check.y - check.h,
    width: check.w,
    height: check.h,
    textColor: color(item.color),
    backgroundColor: undefined,
    borderColor: undefined,
    borderWidth: 0,
  });
  checkBox.check();
  checkBox.updateAppearances(crossAppearance(item.color ?? INK));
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

  const editable = meta.editable !== false;
  const fieldContext: FieldContext | null = editable ? { form: pdf.getForm(), fonts, pageNumber: 0, count: 0 } : null;

  for (const file of files) {
    for (const docPage of file.pages) {
      let page: PDFPage;
      const copied = docPage.template ? copies.get(`${docPage.template.pdf}#${docPage.template.pageIndex}`)?.shift() : undefined;
      if (copied) {
        page = pdf.addPage(copied);
      } else {
        page = pdf.addPage([docPage.width, docPage.height]);
      }
      if (fieldContext) fieldContext.pageNumber += 1;
      for (const item of docPage.items) {
        const shown = meta.unbranded && item.kind === "text" && item.unbranded !== undefined ? { ...item, text: item.unbranded } : item;
        if (fieldContext && shown.kind === "text" && shown.box && addTextField(page, { ...shown, box: shown.box }, fieldContext)) continue;
        if (fieldContext && shown.kind === "line" && shown.check) {
          addCheckBox(page, { ...shown, check: shown.check }, fieldContext);
          continue;
        }
        if (fieldContext && shown.kind === "line" && shown.checkPart) continue;
        drawItem(page, shown, fonts, images);
      }
    }
  }

  if (fieldContext && fieldContext.count > 0) {
    // Letras por defecto del formulario (/DR): las que nombran los campos en su
    // /DA, para que el lector pueda rehacer el texto cuando se corrige una casilla
    const fontDict: Record<string, PDFFont["ref"]> = {};
    for (const font of [fonts.regular, fonts.bold, fonts.italic, fonts.boldItalic]) fontDict[font.name] = font.ref;
    fieldContext.form.acroForm.dict.set(PDFName.of("DR"), pdf.context.obj({ Font: fontDict }));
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
  // Las apariencias ya están hechas campo a campo (con su letra y su cruz): no se rehacen al guardar
  return pdf.save({ updateFieldAppearances: false });
}
