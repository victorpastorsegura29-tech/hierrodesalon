// Abre lo que se va a calcar: una foto, una captura o la página de un PDF. Todo
// en el dispositivo.

import { decodePhoto, PhotoReadError } from "@/lib/fotos/reducir";
import { whiten } from "@/lib/planos/calco/aclarar";
import { focalOf } from "@/lib/planos/calco/focal";
import { fitInside, type Picture, type Quad } from "@/lib/planos/calco/imagen";
import { quarterTurn, straighten, straightSize } from "@/lib/planos/calco/perspectiva";
import { looksLikePdf } from "@/lib/planos/pdf";
import { loadPdfJs } from "../../leer-pdf";

/** Error con un mensaje pensado para enseñárselo tal cual al usuario. */
export class OpenImageError extends Error {}

/** Lado de la foto con la que se trabaja y de la hoja ya recta, en puntos. */
const PHOTO_SIDE = 3000;
const SHEET_SIDE = 2300;
/** Donde van los datos de la cámara dentro del archivo. */
const HEADER_BYTES = 256 * 1024;
const QUALITY = 0.86;

/** Imagen abierta: sus puntos, en JPEG y con una dirección para enseñarla. Quien la abre la suelta con `release`. */
export interface OpenImage {
  picture: Picture;
  blob: Blob;
  url: string;
  /** Focal que apunta la cámara, en tantos por uno del lado largo. */
  focal: number | null;
  /** Si es una página de PDF, puntos de la imagen por cada punto del papel. */
  pixelsPerPoint: number | null;
}

export interface OpenPdf {
  pages: number;
  page: (number: number) => Promise<OpenImage>;
  close: () => void;
}

export const release = (image: OpenImage | null): void => {
  if (image) URL.revokeObjectURL(image.url);
};

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new OpenImageError("Este navegador no puede abrir la imagen: no le queda memoria. Cierra otras pestañas y prueba otra vez.");
  return { canvas, context };
}

/** Safari no suelta la memoria del lienzo hasta que se vacía. */
function drop(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function jpegOf(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob) throw new OpenImageError("No se ha podido preparar la imagen.");
  return blob;
}

const dataOf = (picture: Picture): ImageData => new ImageData(picture.data as Uint8ClampedArray<ArrayBuffer>, picture.width, picture.height);

async function finished(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, extra: Pick<OpenImage, "focal" | "pixelsPerPoint">): Promise<OpenImage> {
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  const blob = await jpegOf(canvas);
  drop(canvas);
  return { picture, blob, url: URL.createObjectURL(blob), ...extra };
}

export async function openPhoto(file: Blob, side = PHOTO_SIDE): Promise<OpenImage> {
  let decoded: Awaited<ReturnType<typeof decodePhoto>>;
  try {
    decoded = await decodePhoto(file);
  } catch (problem) {
    throw new OpenImageError(problem instanceof PhotoReadError ? "No se ha podido abrir esa imagen. Prueba con una en JPG o PNG, o con un PDF." : "No se ha podido abrir esa imagen.");
  }
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw new OpenImageError("Esa imagen está vacía.");
    const { width, height } = fitInside(decoded.width, decoded.height, side);
    const { canvas, context } = canvasOf(width, height);
    // Un PNG con transparencia sale sobre blanco, como en el papel.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, width, height);
    const header = await file.slice(0, HEADER_BYTES).arrayBuffer();
    return await finished(canvas, context, { focal: focalOf(header, width, height), pixelsPerPoint: null });
  } finally {
    decoded.close();
  }
}

export async function isPdf(file: Blob): Promise<boolean> {
  return looksLikePdf(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
}

/** Abre un PDF para enseñar sus páginas como imágenes, también si son escaneos. */
export async function openPdf(file: Blob): Promise<OpenPdf> {
  let lib: { getDocument: (typeof import("pdfjs-dist"))["getDocument"] };
  try {
    lib = (await loadPdfJs()) as unknown as typeof lib;
  } catch {
    throw new OpenImageError("No se ha podido cargar el lector de PDF. Comprueba la conexión y vuelve a intentarlo, o usa una foto.");
  }
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    // Muchos escáneres guardan la página en JPEG 2000 o JBIG2: aquí están los que los abren.
    wasmUrl: new URL("/pdfjs/", window.location.href).href,
  });
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
  } catch (problem) {
    throw new OpenImageError(problem instanceof Error && problem.name === "PasswordException" ? "Este PDF tiene contraseña. Quítasela o usa una captura del plano." : "No se ha podido abrir ese PDF: puede estar dañado.");
  }
  return {
    pages: pdf.numPages,
    page: async (number) => {
      const page = await pdf.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const scale = SHEET_SIDE / Math.max(natural.width, natural.height);
      const viewport = page.getViewport({ scale });
      const { canvas, context } = canvasOf(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
      try {
        await page.render({ canvas, viewport }).promise;
      } catch {
        throw new OpenImageError("No se ha podido dibujar esa página del PDF. Prueba con una captura del plano.");
      }
      page.cleanup();
      return finished(canvas, context, { focal: null, pixelsPerPoint: scale });
    },
    close: () => void task.destroy(),
  };
}

async function imageFrom(picture: Picture, extra: Pick<OpenImage, "focal" | "pixelsPerPoint">): Promise<OpenImage> {
  const { canvas, context } = canvasOf(picture.width, picture.height);
  context.putImageData(dataOf(picture), 0, 0);
  try {
    const blob = await jpegOf(canvas);
    return { picture, blob, url: URL.createObjectURL(blob), ...extra };
  } finally {
    drop(canvas);
  }
}

/** La hoja que hay entre las cuatro esquinas, recta y con el papel en blanco. */
export async function flatten(photo: OpenImage, quad: Quad): Promise<OpenImage> {
  const { width, height } = photo.picture;
  const sheet = straighten(photo.picture, quad, straightSize(quad, width, height, SHEET_SIDE, photo.focal));
  if (!sheet) throw new OpenImageError("Con esas esquinas no sale una hoja. Colócalas otra vez.");
  whiten(sheet);
  return imageFrom(sheet, { focal: null, pixelsPerPoint: null });
}

export const turnImage = (image: OpenImage): Promise<OpenImage> => imageFrom(quarterTurn(image.picture), { focal: image.focal, pixelsPerPoint: image.pixelsPerPoint });

/** La misma imagen con otra altura, para corregir lo que la foto haya quedado estirada. */
export async function stretched(image: OpenImage, height: number): Promise<{ blob: Blob; width: number; height: number }> {
  const { width } = image.picture;
  if (height === image.picture.height) return { blob: image.blob, width, height };
  const source = canvasOf(width, image.picture.height);
  source.context.putImageData(dataOf(image.picture), 0, 0);
  const { canvas, context } = canvasOf(width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source.canvas, 0, 0, width, height);
  drop(source.canvas);
  try {
    return { blob: await jpegOf(canvas), width, height };
  } finally {
    drop(canvas);
  }
}
