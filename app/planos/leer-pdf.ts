// Lectura de PDF en el navegador. La librería PDF.js pesa bastante, así que
// solo se descarga la primera vez que alguien sube un PDF. Abre el archivo en
// su propio trabajador (la página no se queda parada) y en el propio
// dispositivo: el plano no se envía a ningún sitio.

import { extractPdf, PdfError, type ExtractedPdf, type PdfJsLib } from "@/lib/planos/pdf";

let loading: Promise<PdfJsLib> | null = null;

/** Carga PDF.js una sola vez. */
export function loadPdfJs(): Promise<PdfJsLib> {
  loading ??= import("pdfjs-dist").then((module) => {
    const lib = module as unknown as PdfJsLib & { GlobalWorkerOptions: { workerPort: Worker | null } };
    if (typeof Worker !== "undefined" && !lib.GlobalWorkerOptions.workerPort) {
      lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    }
    return lib;
  });
  // Si falla la carga (sin conexión), se puede volver a intentar.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Saca los trazos y textos de cada página del PDF. Lanza `PdfError` con un mensaje para el usuario. */
export async function readPdf(bytes: Uint8Array): Promise<ExtractedPdf> {
  let lib: PdfJsLib;
  try {
    lib = await loadPdfJs();
  } catch {
    throw new PdfError("broken", "No se ha podido cargar el lector de PDF. Comprueba la conexión y vuelve a intentarlo, o usa el plano en DXF.");
  }
  return extractPdf(bytes, lib);
}
