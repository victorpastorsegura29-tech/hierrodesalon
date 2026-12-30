// Lector de planos en PDF: saca de cada página los trazos (líneas y curvas),
// los textos y las capas, con la librería PDF.js de Mozilla, y los pasa a
// pdf-geometria.ts para convertirlos en un plano DXF.
//
// Solo sirven los PDF «de vectores», los que salen de un programa de CAD con
// «Imprimir» o «Exportar a PDF». Un plano escaneado o una foto es una imagen:
// no tiene líneas que medir y se avisa.
//
// La librería se recibe como parámetro: en el navegador se carga solo cuando
// se sube un PDF (pesa bastante) y en las pruebas se usa su versión para Node.

import type { Point2 } from "./dxf";
import { writeDxf } from "./escribir-dxf";
import { convertPdfPage, type PdfConversion, type SymbolRegistry, type PdfPage, type PdfPath, type PdfSegment, type PdfSubpath, type PdfText } from "./pdf-geometria";

/** Lo justo de PDF.js que se usa aquí (así no hace falta importar la librería para los tipos). */
export interface PdfJsLib {
  getDocument(source: { data: Uint8Array; standardFontDataUrl?: string; isEvalSupported?: boolean; useSystemFonts?: boolean; disableFontFace?: boolean; stopAtErrors?: boolean }): {
    promise: Promise<PdfJsDocument>;
    destroy(): Promise<void>;
  };
  OPS: Record<string, number>;
}

interface PdfJsDocument {
  numPages: number;
  getPage(number: number): Promise<PdfJsPage>;
  getOptionalContentConfig(): Promise<{ getGroup(id: string): { name: string | null; visible: boolean } | null; [Symbol.iterator](): Iterator<[string, { name: string | null; visible: boolean }]> }>;
}

interface PdfJsPage {
  view: number[];
  /** Giro con el que se enseña la página, en grados y en el sentido del reloj. */
  rotate: number;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  getAnnotations(): Promise<unknown[]>;
}

export type PdfErrorCode = "not-pdf" | "encrypted" | "no-drawing" | "scanned" | "broken";

/** Error con un mensaje pensado para enseñárselo tal cual al usuario. */
export class PdfError extends Error {
  readonly code: PdfErrorCode;

  constructor(code: PdfErrorCode, message: string) {
    super(message);
    this.name = "PdfError";
    this.code = code;
  }
}

const MESSAGES: Record<PdfErrorCode, string> = {
  "not-pdf": "El archivo no parece un PDF.",
  encrypted: "El PDF está protegido con contraseña. Pide una copia sin proteger o expórtalo de nuevo.",
  "no-drawing": "El PDF no tiene ningún plano dibujado con líneas. Si es un plano, pide el DXF o un PDF exportado desde el programa de CAD.",
  scanned:
    "Este PDF es un plano escaneado (una imagen): no tiene líneas que se puedan medir. Pide el DXF o un PDF exportado directamente desde el programa de CAD.",
  broken: "No se ha podido leer el PDF. Puede estar dañado: prueba a exportarlo de nuevo.",
};

/** `true` si los bytes empiezan como un PDF. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(1024, bytes.length)));
  return head.includes("%PDF-");
}

// ---------------------------------------------------------------------------
// Matrices 2D [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f
// ---------------------------------------------------------------------------

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Matriz que aplica primero `inner` y luego `outer`. */
function compose(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * e2 + c * f2 + e, b * e2 + d * f2 + f];
}

const apply = (m: Matrix, x: number, y: number): Point2 => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

function parseColor(value: unknown): [number, number, number] | null {
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
    return [parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255];
  }
  if (Array.isArray(value) && value.length >= 3 && value.every((item) => typeof item === "number")) {
    const [r, g, b] = value as number[];
    const max = Math.max(r, g, b) > 1 ? 255 : 1;
    return [r / max, g / max, b / max];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Una página
// ---------------------------------------------------------------------------

interface GraphicsState {
  ctm: Matrix;
  lineWidth: number;
  stroke: [number, number, number];
  fill: [number, number, number];
}

/** Nombre de la capa de un grupo de contenido opcional (o de un grupo de grupos). */
type LayerResolver = (data: unknown) => string | null;

/**
 * Lleva la hoja [x0, y0, x1, y1] a como se ve en pantalla, con el origen abajo a
 * la izquierda: hay programas que la guardan tumbada y apuntan aparte el giro.
 */
function sheetMatrix([x0, y0, x1, y1]: number[], rotate: number): Matrix {
  if (rotate === 90) return [0, -1, 1, 0, -y0, x1];
  if (rotate === 180) return [-1, 0, 0, -1, x1, y1];
  if (rotate === 270) return [0, 1, -1, 0, y1, -x0];
  return [1, 0, 0, 1, -x0, -y0];
}

async function readPage(document: PdfJsDocument, number: number, ops: Record<string, number>, layerOf: LayerResolver, layerList: PdfPage["layers"]): Promise<PdfPage> {
  const page = await document.getPage(number);
  const [x0, y0, x1, y1] = page.view;
  const list = await page.getOperatorList();
  const paths: PdfPath[] = [];
  let images = 0;

  const sheet = sheetMatrix(page.view, page.rotate);
  const lying = page.rotate === 90 || page.rotate === 270;
  let state: GraphicsState = { ctm: sheet, lineWidth: 1, stroke: [0, 0, 0], fill: [0, 0, 0] };
  const stack: GraphicsState[] = [];
  /** Capa de cada nivel de contenido marcado (`null` si ese nivel no es una capa). */
  const marked: Array<string | null> = [];
  const texts: PdfText[] = [];
  // Estado del texto (las órdenes BT, Tf, Tm, Td, Tj... de PDF).
  let textMatrix: Matrix = [...IDENTITY] as Matrix;
  let lineX = 0;
  let lineY = 0;
  let textX = 0;
  let textY = 0;
  let fontSize = 0;
  let leading = 0;
  let charSpacing = 0;
  let wordSpacing = 0;
  let hScale = 1;
  let rise = 0;
  const moveText = (x: number, y: number) => {
    textX = lineX += x;
    textY = lineY += y;
  };
  const showText = (glyphs: unknown) => {
    if (!Array.isArray(glyphs)) return;
    let advance = 0;
    let text = "";
    for (const glyph of glyphs) {
      if (typeof glyph === "number") {
        advance -= (glyph * fontSize) / 1000;
        // Un hueco grande dentro de la misma orden es un espacio.
        if (glyph < -200 && text !== "" && !text.endsWith(" ")) text += " ";
        continue;
      }
      const info = glyph as { unicode?: string; width?: number; isSpace?: boolean } | null;
      if (!info) continue;
      text += info.unicode ?? "";
      advance += ((info.width ?? 0) * fontSize) / 1000 + charSpacing + (info.isSpace ? wordSpacing : 0);
    }
    advance *= hScale;
    const matrix = compose(state.ctm, textMatrix);
    const origin = apply(matrix, textX, textY + rise);
    const xScale = Math.hypot(matrix[0], matrix[1]);
    const yScale = Math.hypot(matrix[2], matrix[3]);
    textX += advance;
    if (text.trim() === "" || fontSize === 0) return;
    texts.push({
      text,
      x: origin.x,
      y: origin.y,
      height: Math.abs(fontSize) * yScale,
      width: advance * xScale,
      angleDeg: (Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI,
      layer: currentLayer(),
    });
  };
  const currentLayer = (): string | null => {
    for (let i = marked.length - 1; i >= 0; i--) if (marked[i] !== null) return marked[i];
    return null;
  };

  for (let index = 0; index < list.fnArray.length; index++) {
    const fn = list.fnArray[index];
    const args = list.argsArray[index] as unknown[] | null;
    switch (fn) {
      case ops.save:
        stack.push({ ...state, ctm: [...state.ctm] as Matrix });
        break;
      case ops.restore:
        state = stack.pop() ?? state;
        break;
      case ops.transform:
        if (args && args.length >= 6) state.ctm = compose(state.ctm, args.slice(0, 6) as Matrix);
        break;
      case ops.paintFormXObjectBegin: {
        stack.push({ ...state, ctm: [...state.ctm] as Matrix });
        const matrix = args?.[0];
        if (Array.isArray(matrix) && matrix.length === 6) state.ctm = compose(state.ctm, matrix as Matrix);
        break;
      }
      case ops.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case ops.setLineWidth:
        if (typeof args?.[0] === "number") state.lineWidth = args[0];
        break;
      case ops.setGState:
        if (Array.isArray(args?.[0])) {
          for (const entry of args[0] as unknown[]) {
            if (Array.isArray(entry) && entry[0] === "LW" && typeof entry[1] === "number") state.lineWidth = entry[1];
          }
        }
        break;
      case ops.setStrokeRGBColor: {
        const color = parseColor(args?.[0]);
        if (color) state.stroke = color;
        break;
      }
      case ops.setFillRGBColor: {
        const color = parseColor(args?.[0]);
        if (color) state.fill = color;
        break;
      }
      case ops.beginMarkedContentProps: {
        const layer = args?.[0] === "OC" ? layerOf(args[1]) : null;
        marked.push(layer);
        break;
      }
      case ops.beginMarkedContent:
        marked.push(null);
        break;
      case ops.endMarkedContent:
        marked.pop();
        break;
      case ops.beginText:
        textMatrix = [...IDENTITY] as Matrix;
        textX = textY = lineX = lineY = 0;
        break;
      case ops.setFont:
        if (typeof args?.[1] === "number") fontSize = Math.abs(args[1]);
        break;
      case ops.setTextMatrix: {
        const first = args?.[0];
        const matrix = Array.isArray(first) || ArrayBuffer.isView(first) ? Array.from(first as ArrayLike<number>) : (args as number[] | null);
        if (matrix && matrix.length >= 6) {
          textMatrix = matrix.slice(0, 6) as Matrix;
          textX = textY = lineX = lineY = 0;
        }
        break;
      }
      case ops.moveText:
        if (typeof args?.[0] === "number" && typeof args?.[1] === "number") moveText(args[0], args[1]);
        break;
      case ops.setLeadingMoveText:
        if (typeof args?.[0] === "number" && typeof args?.[1] === "number") {
          leading = args[1];
          moveText(args[0], args[1]);
        }
        break;
      case ops.setLeading:
        if (typeof args?.[0] === "number") leading = -args[0];
        break;
      case ops.nextLine:
        moveText(0, leading);
        break;
      case ops.setCharSpacing:
        if (typeof args?.[0] === "number") charSpacing = args[0];
        break;
      case ops.setWordSpacing:
        if (typeof args?.[0] === "number") wordSpacing = args[0];
        break;
      case ops.setHScale:
        if (typeof args?.[0] === "number") hScale = args[0] / 100;
        break;
      case ops.setTextRise:
        if (typeof args?.[0] === "number") rise = args[0];
        break;
      case ops.showText:
        showText(args?.[0]);
        break;
      case ops.paintImageXObject:
      case ops.paintInlineImageXObject:
      case ops.paintImageXObjectRepeat:
        images++;
        break;
      case ops.constructPath: {
        const paint = args?.[0] as number;
        const buffers = args?.[1] as Array<ArrayLike<number> | null> | undefined;
        const buffer = buffers?.[0];
        if (!buffer) break;
        const stroke = paint === ops.stroke || paint === ops.closeStroke || paint === ops.fillStroke || paint === ops.eoFillStroke || paint === ops.closeFillStroke || paint === ops.closeEOFillStroke;
        const fill = paint === ops.fill || paint === ops.eoFill || paint === ops.fillStroke || paint === ops.eoFillStroke || paint === ops.closeFillStroke || paint === ops.closeEOFillStroke;
        if (!stroke && !fill) break;
        const closeAll = paint === ops.closeStroke || paint === ops.closeFillStroke || paint === ops.closeEOFillStroke;
        const subpaths = readPathBuffer(buffer, state.ctm, closeAll);
        if (subpaths.length === 0) break;
        // Grosor en la página: el de la orden por la escala de la matriz.
        const widthScale = Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]));
        paths.push({ subpaths, stroke, fill, lineWidth: state.lineWidth * widthScale, strokeColor: state.stroke, fillColor: state.fill, layer: currentLayer() });
        break;
      }
      default:
        break;
    }
  }

  // Textos con letra SHX de AutoCAD: el PDF los dibuja con líneas y, si se
  // exportó con PDFSHX, guarda el texto aparte como comentario «AutoCAD SHX Text».
  try {
    for (const raw of await page.getAnnotations()) {
      const annotation = raw as { rect?: number[]; contentsObj?: { str?: string }; titleObj?: { str?: string }; subject?: string };
      const text = annotation.contentsObj?.str?.trim() ?? "";
      const title = `${annotation.titleObj?.str ?? ""} ${annotation.subject ?? ""}`;
      if (!text || text.length > 80 || !/shx/i.test(title) || !annotation.rect || annotation.rect.length < 4) continue;
      const [from, to] = [apply(sheet, annotation.rect[0], annotation.rect[1]), apply(sheet, annotation.rect[2], annotation.rect[3])];
      const height = Math.abs(to.y - from.y);
      const width = Math.abs(to.x - from.x);
      // Un texto vertical deja un rectángulo más alto que ancho.
      const vertical = height > width * 1.5 && text.length > 2;
      texts.push({
        text,
        x: Math.min(from.x, to.x) + (vertical ? width * 0.9 : 0),
        y: Math.min(from.y, to.y) + (vertical ? 0 : height * 0.1),
        height: (vertical ? width : height) * 0.8,
        width: vertical ? height : width,
        angleDeg: vertical ? 90 : 0,
        layer: null,
      });
    }
  } catch {
    // Sin comentarios: no pasa nada.
  }

  return { number, width: lying ? y1 - y0 : x1 - x0, height: lying ? x1 - x0 : y1 - y0, paths, texts, layers: layerList, images };
}

/** Convierte el trazo que da PDF.js (órdenes y coordenadas seguidas) en subtrazos ya en la página. */
function readPathBuffer(buffer: ArrayLike<number>, ctm: Matrix, closeAll: boolean): PdfSubpath[] {
  // Órdenes de PDF.js: 0 mover, 1 línea, 2 curva, 3 curva cuadrática, 4 cerrar.
  const subpaths: PdfSubpath[] = [];
  let current: PdfSubpath | null = null;
  let last: Point2 = { x: 0, y: 0 };
  let i = 0;
  while (i < buffer.length) {
    const op = buffer[i++];
    if (op === 0) {
      last = apply(ctm, buffer[i], buffer[i + 1]);
      i += 2;
      current = { start: last, segments: [], closed: false };
      subpaths.push(current);
    } else if (op === 1) {
      const to = apply(ctm, buffer[i], buffer[i + 1]);
      i += 2;
      if (!current) {
        current = { start: last, segments: [], closed: false };
        subpaths.push(current);
      }
      current.segments.push({ type: "line", to });
      last = to;
    } else if (op === 2) {
      const segment: PdfSegment = {
        type: "curve",
        c1: apply(ctm, buffer[i], buffer[i + 1]),
        c2: apply(ctm, buffer[i + 2], buffer[i + 3]),
        to: apply(ctm, buffer[i + 4], buffer[i + 5]),
      };
      i += 6;
      if (!current) {
        current = { start: last, segments: [], closed: false };
        subpaths.push(current);
      }
      current.segments.push(segment);
      last = segment.to;
    } else if (op === 3) {
      // Curva cuadrática: se pasa a cúbica.
      const control = apply(ctm, buffer[i], buffer[i + 1]);
      const to = apply(ctm, buffer[i + 2], buffer[i + 3]);
      i += 4;
      if (!current) {
        current = { start: last, segments: [], closed: false };
        subpaths.push(current);
      }
      current.segments.push({
        type: "curve",
        c1: { x: last.x + (2 / 3) * (control.x - last.x), y: last.y + (2 / 3) * (control.y - last.y) },
        c2: { x: to.x + (2 / 3) * (control.x - to.x), y: to.y + (2 / 3) * (control.y - to.y) },
        to,
      });
      last = to;
    } else if (op === 4) {
      if (current) {
        current.closed = true;
        last = current.start;
        current = null;
      }
    } else {
      break;
    }
  }
  if (closeAll) for (const subpath of subpaths) subpath.closed = true;
  return subpaths.filter((subpath) => subpath.segments.length > 0);
}

// ---------------------------------------------------------------------------
// El documento entero
// ---------------------------------------------------------------------------

/** Una página del PDF ya convertida en plano DXF. */
export interface PdfPlanPage extends PdfConversion {
  page: number;
  /** El plano en DXF de texto, listo para el lector de siempre. */
  dxf: string;
}

export interface PdfPlan {
  pageCount: number;
  /** Páginas con plano (las de solo texto o imágenes se saltan). */
  pages: PdfPlanPage[];
  /** Páginas saltadas porque solo tienen texto o imágenes. */
  skipped: number[];
}

/** Una página con menos trazos que esto no es un plano (portada, memoria...). */
const MIN_PIECES = 40;

/** Lee las páginas ya extraídas: para convertirlas otra vez con otra escala sin volver a abrir el PDF. */
export interface ExtractedPdf {
  pageCount: number;
  pages: PdfPage[];
}

/** Abre el PDF y saca los trazos y textos de cada página. */
export async function extractPdf(bytes: Uint8Array, lib: PdfJsLib, standardFontDataUrl?: string, maxPages = 30): Promise<ExtractedPdf> {
  if (!looksLikePdf(bytes)) throw new PdfError("not-pdf", MESSAGES["not-pdf"]);
  // PDF.js se queda con los bytes: se le pasa una copia.
  const task = lib.getDocument({ data: bytes.slice(), standardFontDataUrl, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, stopAtErrors: false });
  let document: PdfJsDocument;
  try {
    document = await task.promise;
  } catch (problem) {
    const name = problem instanceof Error ? problem.name : "";
    if (name === "PasswordException") throw new PdfError("encrypted", MESSAGES.encrypted);
    throw new PdfError("broken", MESSAGES.broken);
  }
  try {
    // Capas del documento.
    const config = await document.getOptionalContentConfig();
    const layerList: PdfPage["layers"] = [];
    const names = new Map<string, string>();
    for (const [id, group] of config) {
      const name = (group.name ?? id).trim() || id;
      names.set(id, name);
      layerList.push({ name, visible: group.visible });
    }
    const layerOf: LayerResolver = (data) => {
      const info = data as { type?: string; id?: string; ids?: string[] } | null;
      if (!info) return null;
      if (info.type === "OCG" && info.id) return names.get(info.id) ?? null;
      if (info.type === "OCMD" && info.ids && info.ids.length > 0) return names.get(info.ids[0]) ?? null;
      return null;
    };
    const pages: PdfPage[] = [];
    const count = Math.min(document.numPages, maxPages);
    for (let number = 1; number <= count; number++) pages.push(await readPage(document, number, lib.OPS, layerOf, layerList));
    return { pageCount: document.numPages, pages };
  } finally {
    await task.destroy();
  }
}

/**
 * Convierte las páginas con plano. `scale`: denominador elegido a mano, o
 * `null` para deducirlo. `registry`: nombres de símbolos ya dados (se comparte
 * entre páginas y entre PDF para que el mismo dibujo se llame igual).
 */
export function convertPdf(extracted: ExtractedPdf, scale: number | null, registry: SymbolRegistry = []): PdfPlan {
  const pages: PdfPlanPage[] = [];
  const skipped: number[] = [];
  let scannedPages = 0;
  for (const page of extracted.pages) {
    const pieces = page.paths.reduce((sum, path) => sum + path.subpaths.reduce((inner, subpath) => inner + subpath.segments.length, 0), 0);
    if (pieces < MIN_PIECES) {
      if (page.images > 0) scannedPages++;
      skipped.push(page.number);
      continue;
    }
    const conversion = convertPdfPage(page, { scale, registry });
    pages.push({ ...conversion, page: page.number, dxf: writeDxf(conversion.drawing) });
  }
  if (pages.length === 0) {
    if (scannedPages > 0) throw new PdfError("scanned", MESSAGES.scanned);
    throw new PdfError("no-drawing", MESSAGES["no-drawing"]);
  }
  return { pageCount: extracted.pageCount, pages, skipped };
}
