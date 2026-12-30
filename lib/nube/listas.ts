// Sincroniza con la cuenta una lista guardada en este aparato (actas de
// pruebas, partes de trabajo, presupuestos): baja lo nuevo de otros aparatos,
// sube lo de este y propaga los borrados. La lista del aparato sigue siendo la
// que usan las herramientas, así que todo funciona igual sin cobertura.

import { storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, cloud, stamp, type CloudApi, type DocKind } from "./api";
import { downloadsThatFit, isoAt, planListSync } from "./fusion";

/** Aviso (en `window`) de que la sincronización ha cambiado una lista de este aparato. */
export const LIST_SYNC_EVENT = "instalacalc:nube:lista";

/** Lo que lleva ese aviso: qué lista y qué elementos han cambiado en este aparato. */
export interface ListSyncDetail {
  kind: ListKind;
  /** Elementos que han llegado de la cuenta (nuevos o más recientes que los de aquí). */
  updated: string[];
  /** Elementos borrados desde otro aparato, que se han quitado de este. */
  removed: string[];
}

export type ListKind = Extract<DocKind, "acta" | "parte" | "presupuesto">;

/** Cómo es una lista concreta: dónde se guarda y cómo se lee cada elemento. */
export interface ListAdapter<T> {
  kind: ListKind;
  /** Clave de la lista en el almacenamiento del navegador. */
  storageKey: string;
  parseList(raw: string | null): T[];
  /** Lee un elemento bajado de la cuenta; null si no vale. */
  parseItem(value: unknown): T | null;
  id(item: T): string;
  /** Fecha ISO del último cambio. */
  at(item: T): string;
  /** El mismo elemento con otra fecha de último cambio. */
  withAt(item: T, at: string): T;
  /** Proyecto al que pertenece, si pertenece a alguno. */
  projectId(item: T): string | null;
  /**
   * Cuántos se traen de la cuenta como mucho (los más recientes). Solo limita
   * lo que se baja: de la lista de este aparato no se quita nada por ser muchos.
   */
  maxDownloads: number;
  /** Lo que cuelga de un elemento y no está en la lista (sus fotos), cuando se borra desde otro aparato. */
  onRemoved?(id: string): void;
}

interface SyncState {
  /** Cuenta con la que se sincroniza esta lista en este aparato. */
  owner: string | null;
  /** Borrados hechos aquí que aún no se han dicho a la cuenta: id → fecha. */
  deleted: Record<string, string>;
}

const stateKey = (kind: ListKind) => `instalacalc:nube:${kind}:v1`;

function readState(kind: ListKind): SyncState {
  try {
    const parsed = JSON.parse(localStorage.getItem(stateKey(kind)) ?? "null") as Partial<SyncState> | null;
    const deleted: Record<string, string> = {};
    if (parsed?.deleted && typeof parsed.deleted === "object") {
      for (const [id, at] of Object.entries(parsed.deleted)) if (typeof at === "string") deleted[id] = at;
    }
    return { owner: typeof parsed?.owner === "string" ? parsed.owner : null, deleted };
  } catch {
    return { owner: null, deleted: {} };
  }
}

function writeState(kind: ListKind, state: SyncState): void {
  try {
    localStorage.setItem(stateKey(kind), JSON.stringify(state));
  } catch {
    // Sin sitio: en la próxima vuelta se vuelve a calcular
  }
}

/**
 * Apunta que un elemento se ha borrado en este aparato, para borrarlo también
 * de la cuenta en la próxima sincronización. Se llama al borrar, haya o no
 * conexión. `lastAt` es la fecha de la versión que se borra: el borrado queda
 * siempre después de ella, aunque el reloj de otro aparato fuera adelantado.
 */
export function noteDeletion(kind: ListKind, id: string, lastAt?: string | null): void {
  const state = readState(kind);
  // Sin cuenta asociada a esta lista no hay nada que borrar en ningún otro sitio
  if (!state.owner) return;
  state.deleted[id] = stamp(lastAt);
  writeState(kind, state);
}

/**
 * Borrados pendientes tal como están AHORA en el aparato (mientras se hablaba
 * con la cuenta se ha podido borrar algo más con `noteDeletion`).
 */
function pendingDeletions(kind: ListKind, state: SyncState): Record<string, string> {
  const latest = readState(kind);
  return latest.owner === state.owner ? { ...state.deleted, ...latest.deleted } : state.deleted;
}

/**
 * Guarda cómo queda la sincronización sin perder lo apuntado durante la
 * vuelta: se parte de lo que hay ahora en el aparato y solo se olvidan los
 * borrados ya resueltos (`forget`) que siguen siendo los mismos que al
 * empezar (si se volvió a borrar después, ese borrado nuevo se conserva).
 */
function saveState(kind: ListKind, state: SyncState, forget: ReadonlyArray<string>): void {
  const latest = readState(kind);
  const deleted = latest.owner === state.owner ? { ...state.deleted, ...latest.deleted } : { ...state.deleted };
  for (const id of forget) {
    if (deleted[id] === state.deleted[id]) delete deleted[id];
  }
  writeState(kind, { owner: state.owner, deleted });
}

export type ListSyncStatus =
  /** Todo al día. */
  | "synced"
  /** No hay nadie dentro. */
  | "guest"
  /** Sin conexión: se reintenta al volver. */
  | "offline"
  /** La cuenta ha dado un error. */
  | "error"
  /** La lista de este aparato es de otra cuenta: no se mezcla sola. */
  | "other-account";

export interface ListSyncOutcome {
  status: ListSyncStatus;
  /** La lista de este aparato ha cambiado (se ha bajado o quitado algo). */
  changed: boolean;
  uploaded: number;
  downloaded: number;
  /** Elementos que el plan no deja guardar en la cuenta: siguen solo en este aparato. */
  localOnly: string[];
  /** Elementos que la cuenta ha rechazado por otra cosa (pesan demasiado, cuenta llena...). */
  refused: string[];
}

export interface ListSyncOptions<T> {
  api?: CloudApi;
  /** ¿El plan deja guardar este elemento en la cuenta? (La base lo vuelve a comprobar.) */
  canStore: (item: T) => boolean;
  /** Usar con esta cuenta la lista que había en el aparato, aunque fuera de otra. */
  adopt?: boolean;
}

function outcome(status: ListSyncStatus, rest: Partial<ListSyncOutcome> = {}): ListSyncOutcome {
  return { status, changed: false, uploaded: 0, downloaded: 0, localOnly: [], refused: [], ...rest };
}

/** Una vuelta de sincronización de una lista. No lanza errores: el resultado dice qué ha pasado. */
export async function syncList<T>(adapter: ListAdapter<T>, options: ListSyncOptions<T>): Promise<ListSyncOutcome> {
  const user = storedUser();
  if (!user) return outcome("guest");
  const api = options.api ?? cloud();
  const { kind } = adapter;

  let state = readState(kind);
  if (state.owner !== null && state.owner !== user.id) {
    if (!options.adopt) return outcome("other-account");
    // Los borrados pendientes eran de la otra cuenta: no se aplican a esta
    state = { owner: user.id, deleted: {} };
  } else if (state.owner === null) {
    state = { owner: user.id, deleted: {} };
  }

  const read = (): T[] => {
    try {
      return adapter.parseList(localStorage.getItem(adapter.storageKey));
    } catch {
      return [];
    }
  };

  try {
    // Las fechas se comparan como texto: todas en el mismo formato
    const manifest = (await api.manifest(kind)).map((entry) => ({ ...entry, at: isoAt(entry.at) }));
    if (storedUser()?.id !== user.id) return outcome("guest");
    const local = read();
    const dated = local.map((item) => ({ id: adapter.id(item), at: isoAt(adapter.at(item)) }));
    const plan = planListSync(dated, state.deleted, manifest);
    const byId = new Map(local.map((item) => [adapter.id(item), item]));
    const localOnly: string[] = [];
    const refused: string[] = [];
    let uploaded = 0;

    for (const id of plan.upload) {
      const item = byId.get(id);
      if (!item) continue;
      if (!options.canStore(item)) {
        localOnly.push(id);
        continue;
      }
      const result = await api.put(kind, id, item, isoAt(adapter.at(item)), { projectId: adapter.projectId(item) });
      if (result.ok) uploaded += 1;
      else if (result.reason === "plan") localOnly.push(id);
      // `stale`: en la cuenta hay algo más nuevo; se baja en la próxima vuelta
      else if (result.reason !== "stale") refused.push(id);
    }

    for (const removal of plan.removeRemote) {
      // Si allí se cambió después de borrarlo aquí, responde `stale` y se bajará: en ambos casos el borrado ya está resuelto
      await api.remove(kind, removal.id, removal.at);
      plan.forget.push(removal.id);
    }

    const wanted = downloadsThatFit(plan, dated, manifest, adapter.maxDownloads);
    const docs = wanted.length > 0 ? await api.get(kind, wanted) : [];
    if (storedUser()?.id !== user.id) return outcome("guest");

    // Se aplica todo de una vez sobre lo que haya AHORA en el aparato: mientras
    // se hablaba con la cuenta, la herramienta abierta puede haber guardado algo.
    const fresh = read();
    const current = new Map(fresh.map((item) => [adapter.id(item), item]));
    const remoteAt = new Map(manifest.map((entry) => [entry.id, entry.at]));
    const updated: string[] = [];
    const removed: string[] = [];

    // Lo borrado aquí MIENTRAS se hablaba con la cuenta no se vuelve a traer
    const deletedNow = pendingDeletions(kind, state);
    for (const doc of docs) {
      if (doc.deleted) continue;
      if (deletedNow[doc.id] !== undefined && !current.has(doc.id) && deletedNow[doc.id] >= isoAt(doc.at)) continue;
      const parsed = adapter.parseItem(doc.data);
      if (!parsed || adapter.id(parsed) !== doc.id) continue;
      const at = isoAt(doc.at);
      const mine = current.get(doc.id);
      if (mine && isoAt(adapter.at(mine)) >= at) continue;
      current.set(doc.id, adapter.withAt(parsed, at));
      updated.push(doc.id);
    }
    for (const id of plan.removeLocal) {
      const mine = current.get(id);
      const deletedAt = remoteAt.get(id);
      if (!mine || deletedAt === undefined || isoAt(adapter.at(mine)) > deletedAt) continue;
      current.delete(id);
      removed.push(id);
    }

    let changed = updated.length > 0 || removed.length > 0;
    if (changed) {
      const when = (item: T) => isoAt(adapter.at(item));
      const next = [...current.values()].sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0));
      try {
        localStorage.setItem(adapter.storageKey, JSON.stringify(next));
      } catch {
        // No cabe en el aparato: lo bajado sigue en la cuenta y se reintenta
        changed = false;
      }
    }

    saveState(kind, state, plan.forget);
    if (changed && typeof window !== "undefined") {
      for (const id of removed) adapter.onRemoved?.(id);
      const detail: ListSyncDetail = { kind, updated, removed };
      window.dispatchEvent(new CustomEvent(LIST_SYNC_EVENT, { detail }));
    }
    return { status: "synced", changed, uploaded, downloaded: changed ? updated.length : 0, localOnly, refused };
  } catch (error) {
    // Lo que se haya llegado a subir queda subido; la cuenta asociada se recuerda para la próxima
    saveState(kind, state, []);
    if (error instanceof CloudError && error.code === "guest") return outcome("guest");
    return outcome(error instanceof CloudError && error.code === "offline" ? "offline" : "error");
  }
}

/**
 * Qué ha cambiado en la lista entre dos textos guardados: lo nuevo o más
 * reciente y lo que ya no está. Con esto, lo que se guarda en otra pestaña se
 * trata aquí igual que lo que llega de la cuenta. `null` si no cambia nada (el
 * orden de la lista no cuenta).
 */
export function listChanges<T>(adapter: ListAdapter<T>, before: string | null, after: string | null): ListSyncDetail | null {
  const old = new Map(adapter.parseList(before).map((item) => [adapter.id(item), isoAt(adapter.at(item))]));
  const now = new Map(adapter.parseList(after).map((item) => [adapter.id(item), isoAt(adapter.at(item))]));
  const updated = [...now].filter(([id, at]) => at > (old.get(id) ?? "")).map(([id]) => id);
  const removed = [...old.keys()].filter((id) => !now.has(id));
  return updated.length + removed.length > 0 ? { kind: adapter.kind, updated, removed } : null;
}

/** Cuenta con la que se sincroniza esa lista en este aparato (null si con ninguna todavía). */
export function listOwner(kind: ListKind): string | null {
  return readState(kind).owner;
}
