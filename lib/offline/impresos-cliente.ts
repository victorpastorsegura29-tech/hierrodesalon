// Desde la página: hablar con el service worker, y pedirle que guarde impresos
// oficiales para usarlos sin cobertura. Si no hay service worker (en desarrollo,
// o un navegador sin ellos), no hace nada.

/** Mensaje que entiende el service worker (lib/offline/service-worker.ts). */
export interface SaveFormsMessage {
  type: "guardar-impresos";
  /** Direcciones de los impresos; sin ellas, todos. */
  paths?: string[];
}

/**
 * Manda un mensaje al service worker que está en marcha. Si hay una versión nueva
 * a punto de sustituirlo, espera a que lo haga: con un mensaje al viejo en ese
 * momento, Chrome se atasca en el cambio y la página siguiente no se abre.
 */
export async function postToServiceWorker(message: unknown): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  const next = registration.waiting;
  if (next) {
    await new Promise<void>((resolve) => {
      next.addEventListener("statechange", () => {
        if (next.state === "activated" || next.state === "redundant") resolve();
      });
    });
  }
  registration.active?.postMessage(message);
}

/** Pide guardar estos impresos (o todos, sin `paths`). No espera a que acabe. */
export function keepFormsOffline(paths?: readonly string[]): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const message: SaveFormsMessage = paths ? { type: "guardar-impresos", paths: [...paths] } : { type: "guardar-impresos" };
  postToServiceWorker(message).catch(() => undefined);
}
