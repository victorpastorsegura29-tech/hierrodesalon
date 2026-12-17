// Prepara el logo que sube el usuario: lo pasa a PNG (o a JPEG si pesa mucho)
// con unas medidas razonables, para que no engorde los PDF ni la cuenta. La
// imagen se prepara en el navegador; a la cuenta solo llega el resultado.

import { LOGO_MAX_CHARS, LOGO_MAX_PX, logoSchema, type BrandLogo } from "./marca";

/** Formatos que se pueden subir. */
export const LOGO_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";
/** Tamaño máximo del archivo original (10 MB). */
export const LOGO_MAX_FILE_BYTES = 10 * 1024 * 1024;

export class LogoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogoError";
  }
}

/** Bytes y formato de una imagen escrita como «data:image/...;base64,...»; null si no lo es. */
export function parseImageDataUrl(src: string): { mime: "image/png" | "image/jpeg"; bytes: Uint8Array } | null {
  const match = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match) return null;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    // Se comprueba la firma del archivo: que sea de verdad lo que dice ser
    const png = bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const jpeg = bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if ((match[1] === "image/png" && !png) || (match[1] === "image/jpeg" && !jpeg)) return null;
    return { mime: match[1] as "image/png" | "image/jpeg", bytes };
  } catch {
    return null;
  }
}

/** Medidas a las que se reduce una imagen para que quepa en el máximo (nunca se agranda). */
export function targetSize(width: number, height: number, max: { width: number; height: number } = LOGO_MAX_PX): { width: number; height: number } {
  const scale = Math.min(1, max.width / width, max.height / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new LogoError("No se ha podido leer esa imagen. Prueba con un PNG o un JPG."));
    image.src = url;
  });
}

/**
 * Convierte el archivo elegido en el logo que se guarda. Solo funciona en el
 * navegador. Lanza `LogoError` con un mensaje para enseñar si no se puede.
 */
export async function fileToLogo(file: File): Promise<BrandLogo> {
  if (!LOGO_ACCEPT.split(",").includes(file.type)) throw new LogoError("Ese archivo no es una imagen PNG, JPG, WebP o SVG.");
  if (file.size > LOGO_MAX_FILE_BYTES) throw new LogoError("La imagen pesa más de 10 MB. Usa una más pequeña.");

  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    // Un SVG sin medidas se dibuja al tamaño máximo
    const naturalWidth = image.naturalWidth || LOGO_MAX_PX.width;
    const naturalHeight = image.naturalHeight || LOGO_MAX_PX.height;
    let size = targetSize(naturalWidth, naturalHeight);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new LogoError("Este navegador no puede preparar la imagen.");
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, size.width, size.height);
      const png = canvas.toDataURL("image/png");
      if (png.length <= LOGO_MAX_CHARS) return checked({ src: png, width: size.width, height: size.height });

      // Demasiado pesado en PNG (una foto, por ejemplo): en JPEG sobre fondo blanco
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, size.width, size.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.86);
      if (jpeg.startsWith("data:image/jpeg") && jpeg.length <= LOGO_MAX_CHARS) return checked({ src: jpeg, width: size.width, height: size.height });

      size = { width: Math.max(1, Math.round(size.width * 0.75)), height: Math.max(1, Math.round(size.height * 0.75)) };
    }
    throw new LogoError("No se ha podido reducir la imagen lo suficiente. Prueba con otra más sencilla.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function checked(logo: BrandLogo): BrandLogo {
  const parsed = logoSchema.safeParse(logo);
  if (!parsed.success || !parseImageDataUrl(parsed.data.src)) throw new LogoError("No se ha podido preparar la imagen. Prueba con un PNG o un JPG.");
  return parsed.data;
}
