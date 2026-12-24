// Dónde se guardan las imágenes que se calcan: en IndexedDB, en este
// dispositivo. No se suben a ningún sitio.
//
// Se guardan como bytes y no como `Blob` porque algunas versiones de Safari no
// dejan guardar un Blob en navegación privada.

const DB_NAME = "instalacalc-dibujos";
const DB_VERSION = 1;
const STORE = "fondos";
/** Una imagen recién puesta puede ser de un dibujo que se está guardando en otra pestaña: no se barre. */
const FRESH_MS = 60 * 60 * 1000;

export interface StoredUnderlay {
  id: string;
  /** Imagen JPEG, ya recta. */
  bytes: ArrayBuffer;
  createdAt: number;
}

export class UnderlayStoreError extends Error {}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const blocked = () => reject(new UnderlayStoreError("Este navegador no deja guardar la imagen (¿modo privado?)."));
    if (typeof indexedDB === "undefined") return blocked();
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      return blocked();
    }
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = blocked;
    request.onblocked = () => reject(new UnderlayStoreError("Cierra las otras pestañas de InstalaCalc y vuelve a probar."));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      const fail = () => reject(new UnderlayStoreError(transaction.error?.name === "QuotaExceededError" ? "No queda sitio en este dispositivo para guardar la imagen." : "No se ha podido guardar la imagen en este dispositivo."));
      transaction.onerror = fail;
      transaction.onabort = fail;
    });
  } finally {
    db.close();
  }
}

export async function putUnderlay(underlay: StoredUnderlay): Promise<void> {
  await run("readwrite", (store) => store.put(underlay));
}

export async function getUnderlay(id: string): Promise<StoredUnderlay | null> {
  return (await run<StoredUnderlay | undefined>("readonly", (store) => store.get(id))) ?? null;
}

/** Borra las imágenes que ya no usa ningún dibujo. Si algo falla, se quedan: no estorban. */
export async function sweepUnderlays(used: ReadonlySet<string>, now = Date.now()): Promise<void> {
  try {
    const ids = await run<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
    for (const id of ids.map(String)) {
      if (used.has(id)) continue;
      const stored = await getUnderlay(id);
      if (stored && now - stored.createdAt > FRESH_MS) await run("readwrite", (store) => store.delete(id) as IDBRequest<undefined>);
    }
  } catch {
    // Sin IndexedDB no hay nada que barrer.
  }
}
