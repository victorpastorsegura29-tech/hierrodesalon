// Enviar un archivo hecho en el navegador (el PDF del presupuesto, del parte,
// del acta, de la memoria o del cuadro) con el menú de compartir del móvil:
// WhatsApp, correo, Telegram... sin descargarlo y adjuntarlo a mano.
//
// Dos cosas de Safari (iPhone, iPad y Mac) que aquí se tienen en cuenta:
// - Si junto al archivo se pasa un texto, en algunas apps el archivo no llega
//   (WebKit, error 251500). En los navegadores de Apple se comparte solo el archivo.
// - El menú solo se abre «al pulsar». Si preparar el PDF tarda, el navegador
//   puede dar por perdido el toque y negarse (NotAllowedError): entonces el
//   archivo ya está hecho y basta con un segundo toque («needs-tap»).

import { countUse } from "@/lib/medida/cliente";

export type ShareFileOutcome = "shared" | "cancelled" | "needs-tap" | "failed";

type ShareNavigator = Pick<Navigator, "share" | "canShare" | "vendor">;

/** true en los navegadores de Apple (en iPhone y iPad lo son todos, también Chrome). */
export function isAppleWebKit(nav: Pick<Navigator, "vendor"> = navigator): boolean {
  return nav.vendor === "Apple Computer, Inc.";
}

/** ¿Este navegador puede abrir el menú de compartir con un PDF? */
export function canShareFiles(nav: Partial<ShareNavigator> = navigator): boolean {
  if (typeof nav.share !== "function" || typeof nav.canShare !== "function") return false;
  try {
    const probe = new File([new Uint8Array([37, 80, 68, 70])], "prueba.pdf", { type: "application/pdf" });
    return nav.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

/** Un PDF listo para compartir o descargar. */
export function pdfFile(bytes: Uint8Array, fileName: string): File {
  return new File([bytes.slice().buffer as ArrayBuffer], fileName, { type: "application/pdf" });
}

/**
 * Abre el menú de compartir con el archivo. `text` acompaña al archivo donde
 * no se pierde (fuera de los navegadores de Apple).
 */
export async function shareFile(file: File, text?: string, nav: ShareNavigator = navigator): Promise<ShareFileOutcome> {
  const data: ShareData = { files: [file] };
  if (text && !isAppleWebKit(nav)) data.text = text;
  try {
    if (!nav.canShare(data)) return "failed";
    await nav.share(data);
    countUse("descargar");
    return "shared";
  } catch (error) {
    const name = error instanceof DOMException || error instanceof Error ? error.name : "";
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "needs-tap";
    return "failed";
  }
}
