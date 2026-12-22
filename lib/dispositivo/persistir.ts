// Pedir al navegador que no borre lo guardado por su cuenta.
//
// Los navegadores pueden borrar los datos de una web cuando les falta sitio
// (y Safari, además, los de las webs que no se abren en 7 días de uso). Con
// navigator.storage.persist() la web pide quedar fuera de esa limpieza:
// Chrome y Safari lo deciden solos, sin preguntar; Firefox enseña una
// pregunta, así que en Firefox solo se pide al pulsar un botón (/copia).
//
// Las apps añadidas a la pantalla de inicio del iPhone no tienen el límite
// de 7 días (MDN, «Storage quotas and eviction criteria»).

export type PersistState = "persisted" | "not-persisted" | "unsupported";

type StorageManagerLike = Partial<Pick<StorageManager, "persist" | "persisted">>;

function manager(): StorageManagerLike | null {
  return typeof navigator !== "undefined" && navigator.storage ? navigator.storage : null;
}

/** ¿Está ya protegido lo guardado? */
export async function persistState(storage: StorageManagerLike | null = manager()): Promise<PersistState> {
  if (!storage || typeof storage.persisted !== "function") return "unsupported";
  try {
    return (await storage.persisted()) ? "persisted" : "not-persisted";
  } catch {
    return "unsupported";
  }
}

/** Pide la protección (en Firefox, enseña la pregunta). */
export async function askPersist(storage: StorageManagerLike | null = manager()): Promise<PersistState> {
  if (!storage || typeof storage.persist !== "function") return "unsupported";
  try {
    return (await storage.persist()) ? "persisted" : "not-persisted";
  } catch {
    return "unsupported";
  }
}

/** Firefox pregunta al pedir la protección: ahí no se pide sin que se pulse. */
export function asksBeforePersisting(userAgent: string): boolean {
  return /Firefox\//.test(userAgent) && !/Seamonkey\//.test(userAgent);
}

/** iPhone o iPad (el iPad moderno dice ser un Mac con pantalla táctil). */
export function isAppleMobile(userAgent: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** ¿Está abierta como app de la pantalla de inicio? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
}

let asked = false;

/**
 * Pide la protección sin molestar, una vez por visita: tras guardar algo, en
 * los navegadores que no preguntan. Si ya está protegido, no hace nada.
 */
export function persistQuietly(): void {
  if (asked || typeof navigator === "undefined" || asksBeforePersisting(navigator.userAgent)) return;
  asked = true;
  void (async () => {
    if ((await persistState()) === "not-persisted") await askPersist();
  })();
}
