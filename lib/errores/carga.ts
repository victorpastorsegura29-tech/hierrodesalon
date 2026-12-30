// Qué hacer cuando una página se cae. Hay dos casos muy distintos:
//
//  - No se ha podido descargar una pieza de la web: se ha perdido la cobertura
//    o se ha publicado una versión nueva con la página abierta, y la pieza que
//    pedía ya no existe. Recargar lo arregla en cuanto haya conexión.
//  - Un fallo del programa: recargar puede arreglarlo o no.

const LOAD_ERROR =
  /failed to load chunk|loading (css )?chunk [\w/-]+ failed|failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i;

/** ¿Se ha caído porque no se pudo descargar una pieza de la web? */
export function isLoadError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === "ChunkLoadError" || (typeof message === "string" && LOAD_ERROR.test(message));
}

export const RELOAD_KEY = "instalacalc:recarga-automatica";

/** Entre una recarga automática y la siguiente de la misma página pasa al menos este tiempo. */
export const RELOAD_WAIT_MS = 60_000;

/**
 * Pide turno para recargar sola la página, y lo apunta. Devuelve false si ya
 * se recargó hace poco (no ha servido: mejor que decida la persona) o si no se
 * puede apuntar, porque entonces podría recargarse sin fin.
 */
export function takeReload(storage: Pick<Storage, "getItem" | "setItem"> | null, path: string, now: number): boolean {
  if (!storage) return false;
  try {
    const last = JSON.parse(storage.getItem(RELOAD_KEY) ?? "null") as { path?: unknown; at?: unknown } | null;
    if (last && last.path === path && typeof last.at === "number" && Math.abs(now - last.at) < RELOAD_WAIT_MS) return false;
    storage.setItem(RELOAD_KEY, JSON.stringify({ path, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** Almacén de esta pestaña, o `null` si el navegador no deja usarlo: con los datos de la web bloqueados, solo nombrarlo ya falla. */
export function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** ¿Contesta la web ahora mismo? Con mala cobertura el navegador dice «conectado» sin estarlo. */
export async function serverAnswers(path: string, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): Promise<boolean> {
  try {
    // HEAD no pasa por las páginas guardadas en el dispositivo: solo contesta la web de verdad.
    const response = await fetchImpl(path, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
    return response.status < 500;
  } catch {
    return false;
  }
}
