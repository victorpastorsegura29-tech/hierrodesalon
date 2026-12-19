// Desde la página: pedir al service worker que guarde impresos oficiales para
// usarlos sin cobertura. Si no hay service worker (en desarrollo, o un
// navegador sin ellos), no hace nada.

/** Mensaje que entiende el service worker (lib/offline/service-worker.ts). */
export interface SaveFormsMessage {
  type: "guardar-impresos";
  /** Direcciones de los impresos; sin ellas, todos. */
  paths?: string[];
}

/** Pide guardar estos impresos (o todos, sin `paths`). No espera a que acabe. */
export function keepFormsOffline(paths?: readonly string[]): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const message: SaveFormsMessage = paths ? { type: "guardar-impresos", paths: [...paths] } : { type: "guardar-impresos" };
  navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage(message)).catch(() => undefined);
}
