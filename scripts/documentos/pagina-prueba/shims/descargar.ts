// Guardar archivos en la página de prueba: dentro de claude.ai el marco no
// deja descargar directamente y se usa la capacidad «downloads»; fuera (al
// probarla en local) se descarga como en la web.

export class SaveError extends Error {}

interface DownloadsApi {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}

interface ClaudeRuntime {
  use(name: "downloads"): Promise<DownloadsApi | null>;
}

function anchorDownload(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function saveFile(fileName: string, blob: Blob): Promise<void> {
  const runtime = (window as unknown as { claude?: ClaudeRuntime }).claude;
  if (!runtime || typeof runtime.use !== "function") {
    anchorDownload(fileName, blob);
    return;
  }
  const downloads = await runtime.use("downloads");
  if (!downloads) throw new SaveError("Aquí no se pueden descargar archivos. Abre la página en claude.ai desde el navegador.");
  try {
    await downloads.save({ filename: fileName, data: blob });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "declined") return;
    if (code === "rate_limited") throw new SaveError("Hay otra descarga esperando tu confirmación. Acéptala o cancélala y vuelve a probar.");
    if (code === "host_unavailable") throw new SaveError("Esta app no puede guardar archivos. Abre la página en un navegador o en el ordenador para descargar el PDF.");
    throw new SaveError("No se ha podido descargar el archivo en esta vista.");
  }
}
