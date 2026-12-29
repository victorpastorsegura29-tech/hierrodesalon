// Registra el service worker y, si se corta mientras guarda la web, lo vuelve a
// intentar: el navegador solo lo haría al abrir otra página.

/** Esperas antes de cada intento, con la página abierta. */
const RETRY_MS = [30_000, 120_000, 600_000];

export function keepWebSaved(): () => void {
  const container = navigator.serviceWorker;
  const watched = new WeakSet<object>();
  let failed = false;
  let retries = 0;
  let timer: number | undefined;

  function fail() {
    failed = true;
    window.clearTimeout(timer);
    // Sin red no se gasta un intento: se espera a que vuelva (onOnline).
    if (navigator.onLine && retries < RETRY_MS.length) timer = window.setTimeout(start, RETRY_MS[retries++]);
  }

  function watchInstall(registration: ServiceWorkerRegistration) {
    const worker = registration.installing;
    if (!worker || watched.has(worker)) return;
    watched.add(worker);
    let installed = false;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") installed = true;
      else if (worker.state === "redundant" && !installed) fail();
    });
  }

  async function start() {
    failed = false;
    try {
      // Si ya hay una versión funcionando, registrar otra vez no busca la nueva: hay que pedirlo.
      const current = retries > 0 ? await container.getRegistration() : undefined;
      const registration = current?.active ? await current.update() : await container.register("/sw.js", { scope: "/", updateViaCache: "none" });
      if (!watched.has(registration)) {
        watched.add(registration);
        registration.addEventListener("updatefound", () => watchInstall(registration));
      }
      watchInstall(registration);
    } catch (error) {
      console.warn("[sin conexión] no se pudo instalar", error);
      fail();
    }
  }

  function onOnline() {
    if (!failed) return;
    window.clearTimeout(timer);
    retries = Math.max(retries, 1);
    void start();
  }

  window.addEventListener("online", onOnline);
  void start();
  return () => {
    window.removeEventListener("online", onOnline);
    window.clearTimeout(timer);
  };
}
