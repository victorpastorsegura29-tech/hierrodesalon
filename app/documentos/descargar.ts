// Guarda en el dispositivo un archivo hecho en el navegador (el PDF o la copia
// del expediente). Está aparte para que una versión de la página que funcione
// fuera de la web pueda cambiar solo esta pieza por su forma de guardar.

import { countUse } from "@/lib/medida/cliente";

/** Error con un mensaje que se puede enseñar tal cual a quien usa la página. */
export class SaveError extends Error {}

/** Ofrece el archivo para descargar. */
export async function saveFile(fileName: string, blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  countUse("descargar");
  // El navegador necesita un momento para empezar la descarga antes de soltar la dirección
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
