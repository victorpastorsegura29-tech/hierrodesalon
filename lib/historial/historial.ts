// Últimos cálculos guardados en el propio móvil u ordenador, sin cuenta.
//
// Cada vez que una calculadora da un resultado y el usuario deja de tocar
// los datos, se apunta (o se actualiza) una entrada. Una visita a la página es
// una sola entrada: se guarda su último estado, no cada tecla. «Guardar» la
// fija para que no la empujen las nuevas. Todo vive en localStorage.
// Aquí no hay interfaz: funciones puras más la lectura y escritura del almacén.

import { z } from "zod";

export const HISTORY_STORAGE_KEY = "instalacalc:historial:v1";
/** Entradas sin fijar que se conservan; las más viejas se borran solas. */
export const MAX_RECENT = 30;
/** Entradas fijadas como máximo, para que el almacén no crezca sin fin. */
export const MAX_PINNED = 100;

const entrySchema = z.object({
  id: z.string().min(1).max(80),
  /** Dirección de la calculadora: /electricidad/caida-de-tension. */
  path: z.string().startsWith("/").max(200),
  /** Parte de la dirección (sin "?") que vuelve a abrirla con los mismos datos. Vacía si no se puede. */
  query: z.string().max(600),
  /** Nombre de la calculadora: "Caída de tensión". */
  name: z.string().max(120),
  /** Magnitud del resultado: "Caída de tensión". */
  label: z.string().max(120),
  /** Cifra ya escrita: "1,42". */
  valueText: z.string().max(40),
  unit: z.string().max(20),
  status: z.enum(["cumple", "limite", "no-cumple", "informativo"]),
  /** Lo que falta por comprobar, si todo lo demás cumple: "el mínimo del circuito". */
  pending: z.string().max(120).optional(),
  /** Otras cifras, para reconocer el cálculo: "Potencia · 3.000 W". */
  details: z.array(z.string().max(120)).max(6),
  /** Fecha y hora ISO del último cambio. */
  savedAt: z.string().max(40),
  pinned: z.boolean(),
});

export type SavedCalc = z.infer<typeof entrySchema>;

const historySchema = z.array(entrySchema).max(MAX_RECENT + MAX_PINNED + 10);

/** Lee el historial; si está roto o no existe, devuelve una lista vacía. */
export function parseHistory(text: string | null): SavedCalc[] {
  if (!text) return [];
  try {
    const parsed = historySchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** Más recientes primero. */
function sortByDate(list: SavedCalc[]): SavedCalc[] {
  return [...list].sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
}

/** Recorta: todas las fijadas (hasta MAX_PINNED) y las MAX_RECENT más recientes sin fijar. */
function trim(list: SavedCalc[]): SavedCalc[] {
  const sorted = sortByDate(list);
  const pinned = sorted.filter((entry) => entry.pinned).slice(0, MAX_PINNED);
  const recent = sorted.filter((entry) => !entry.pinned).slice(0, MAX_RECENT);
  return sortByDate([...pinned, ...recent]);
}

/**
 * Junta el historial de este dispositivo con el de una copia de seguridad: por
 * id vale la versión más reciente (y sigue fijada si lo estaba en cualquiera
 * de los dos), y se recorta como siempre (los recientes sin fijar son los
 * últimos MAX_RECENT).
 */
export function mergeHistory(local: SavedCalc[], other: SavedCalc[]): SavedCalc[] {
  const byId = new Map(local.map((entry) => [entry.id, entry]));
  for (const entry of other) {
    const mine = byId.get(entry.id);
    if (!mine) byId.set(entry.id, entry);
    else {
      const newer = entry.savedAt > mine.savedAt ? entry : mine;
      byId.set(entry.id, { ...newer, pinned: mine.pinned || entry.pinned });
    }
  }
  return trim([...byId.values()]);
}

/**
 * Apunta el cálculo. Si ya hay una entrada con el mismo `id` (la misma
 * visita a la página) se actualiza y conserva si estaba fijada.
 */
export function recordCalc(list: SavedCalc[], entry: Omit<SavedCalc, "pinned">, pin = false): SavedCalc[] {
  const previous = list.find((item) => item.id === entry.id);
  const updated: SavedCalc = { ...entry, pinned: pin || (previous?.pinned ?? false) };
  return trim([updated, ...list.filter((item) => item.id !== entry.id)]);
}

export function removeCalc(list: SavedCalc[], id: string): SavedCalc[] {
  return list.filter((item) => item.id !== id);
}

export function setPinned(list: SavedCalc[], id: string, pinned: boolean): SavedCalc[] {
  return trim(list.map((item) => (item.id === id ? { ...item, pinned } : item)));
}

/** Dirección para volver a abrir el cálculo. */
export function reopenHref(entry: Pick<SavedCalc, "path" | "query">): string {
  return entry.query ? `${entry.path}?${entry.query}` : entry.path;
}

// ---------------------------------------------------------------------------
// Almacén del navegador, con aviso a quien esté pintando la lista
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();
let cachedText: string | null | undefined;
let cachedList: SavedCalc[] = [];

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Lista actual (la misma referencia mientras no cambie, para useSyncExternalStore). */
export function readHistory(): SavedCalc[] {
  const text = storage()?.getItem(HISTORY_STORAGE_KEY) ?? null;
  if (text !== cachedText) {
    cachedText = text;
    cachedList = parseHistory(text);
  }
  return cachedList;
}

const EMPTY: SavedCalc[] = [];
/** En el servidor no hay historial. */
export function readHistoryOnServer(): SavedCalc[] {
  return EMPTY;
}

/** Guarda la lista. Devuelve `false` si el navegador no deja (modo privado, sin espacio). */
export function writeHistory(list: SavedCalc[]): boolean {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
  } catch {
    return false;
  }
  for (const listener of listeners) listener();
  return true;
}

export function updateHistory(change: (list: SavedCalc[]) => SavedCalc[]): boolean {
  return writeHistory(change(readHistory()));
}

export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  // Otra pestaña también puede cambiarlo
  const onStorage = (event: StorageEvent) => {
    if (event.key === HISTORY_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}
