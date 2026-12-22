// Dónde se guardan las fotos de partes y actas: en IndexedDB, en este
// dispositivo. No se suben a ningún sitio.
//
// Se guardan como bytes y no como `Blob` porque algunas versiones de Safari
// no dejan guardar un Blob en navegación privada.

const DB_NAME = "instalacalc-fotos";
const DB_VERSION = 1;
const STORE = "fotos";

/** A qué pertenece una foto. */
export type PhotoOwner = "parte" | "acta";

export interface StoredPhoto {
  id: string;
  owner: PhotoOwner;
  /** Parte o acta a la que pertenece. */
  ownerId: string;
  /** Imagen JPEG. */
  bytes: ArrayBuffer;
  width: number;
  height: number;
  createdAt: string;
}

export class PhotoStoreError extends Error {}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new PhotoStoreError("Este navegador no deja guardar fotos."));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      reject(new PhotoStoreError("Este navegador no deja guardar fotos (¿modo privado?)."));
      return;
    }
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("ownerId", "ownerId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new PhotoStoreError("No se han podido abrir las fotos guardadas en este dispositivo."));
    request.onblocked = () => reject(new PhotoStoreError("Cierra las otras pestañas de InstalaCalc y vuelve a probar."));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      const fail = () => {
        const name = transaction.error?.name;
        reject(new PhotoStoreError(name === "QuotaExceededError" ? "No queda sitio en este dispositivo para guardar la foto." : "No se ha podido guardar la foto en este dispositivo."));
      };
      transaction.onerror = fail;
      transaction.onabort = fail;
    });
  } finally {
    db.close();
  }
}

export async function putPhoto(photo: StoredPhoto): Promise<void> {
  await run("readwrite", (store) => store.put(photo));
}

/** Las fotos pedidas que hay en este dispositivo, por su clave. */
export async function getPhotos(ids: ReadonlyArray<string>): Promise<Map<string, StoredPhoto>> {
  const found = new Map<string, StoredPhoto>();
  if (ids.length === 0) return found;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const store = transaction.objectStore(STORE);
      for (const id of ids) {
        const request = store.get(id) as IDBRequest<StoredPhoto | undefined>;
        request.onsuccess = () => {
          if (request.result) found.set(id, request.result);
        };
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new PhotoStoreError("No se han podido leer las fotos de este dispositivo."));
    });
  } finally {
    db.close();
  }
  return found;
}

export async function deletePhoto(id: string): Promise<void> {
  await run("readwrite", (store) => store.delete(id) as IDBRequest<undefined>);
}

/** Borra las fotos de un parte o un acta que se ha borrado. */
export async function deletePhotosOf(ownerId: string): Promise<void> {
  const ids = await run("readonly", (store) => store.index("ownerId").getAllKeys(ownerId));
  for (const id of ids) await deletePhoto(String(id));
}

/** Cuántas fotos hay guardadas y lo que ocupan, en bytes. */
export async function photoTotals(): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  await eachPhoto((photo) => {
    count += 1;
    bytes += photo.bytes.byteLength;
  });
  return { count, bytes };
}

/** Recorre todas las fotos de una en una, sin tenerlas todas a la vez en memoria. */
export async function eachPhoto(visit: (photo: StoredPhoto) => void): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        visit(cursor.value as StoredPhoto);
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new PhotoStoreError("No se han podido leer las fotos de este dispositivo."));
    });
  } finally {
    db.close();
  }
}
