// Guardar en el dispositivo la imagen de un modelo en 3D (planos o cuadro) o de
// una foto con piezas puestas.

import { saveFile } from "@/app/documentos/descargar";

/** En iPhone y iPad las imágenes se guardan en Fotos desde el menú de compartir; en los demás se descargan. */
function sharesToSave(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Guarda la imagen. Devuelve `false` si quien la pide se ha echado atrás. */
export async function saveImage(fileName: string, blob: Blob): Promise<boolean> {
  if (sharesToSave() && typeof navigator.canShare === "function") {
    const file = new File([blob], fileName, { type: blob.type || "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return false;
        // Si el menú falla por otra cosa, se descarga.
      }
    }
  }
  await saveFile(fileName, blob);
  return true;
}
