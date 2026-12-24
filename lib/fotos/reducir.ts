// Reduce una foto en el propio dispositivo antes de guardarla: la gira como
// toca, la deja en PHOTO_MAX_SIDE puntos y la vuelve a escribir en JPEG. Al
// escribirla de nuevo se quitan los datos ocultos de la cámara (la ubicación
// GPS, el modelo del móvil): no van en el PDF que recibe el cliente.

import { fitPhoto, PHOTO_QUALITY } from "./fotos";

export class PhotoReadError extends Error {}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

/** Abre una imagen ya girada como toca. Quien la pide la cierra. */
export async function decodePhoto(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Safari abre con <img> formatos que createImageBitmap no admite (HEIC): se prueba así
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoReadError("No se ha podido abrir esa foto. Prueba con una en JPG o PNG.");
  }
}

export async function reducePhoto(file: Blob): Promise<{ bytes: ArrayBuffer; width: number; height: number }> {
  const decoded = await decodePhoto(file);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw new PhotoReadError("Esa foto está vacía.");
    const size = fitPhoto(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new PhotoReadError("Este navegador no puede reducir la foto.");
    // Un PNG con transparencia sale sobre blanco, como en el papel
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY));
    // Safari no suelta la memoria del lienzo hasta que se vacía
    canvas.width = 0;
    canvas.height = 0;
    if (!blob || blob.type !== "image/jpeg") throw new PhotoReadError("No se ha podido preparar la foto.");
    return { bytes: await blob.arrayBuffer(), ...size };
  } finally {
    decoded.close();
  }
}
