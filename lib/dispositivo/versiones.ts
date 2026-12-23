// Historial de versiones guardado en este navegador (IndexedDB). Aquí está
// también lo que necesita la copia de seguridad (lib/dispositivo/copia.ts) y el
// borrado de las versiones cuando se borra su presupuesto o su proyecto.

import { storedUser } from "@/lib/cuentas/sesion-local";

export interface Version {
  id: number;
  scope: string;
  name: string;
  date: number;
  data: string;
}

export function versionScope(documentId: string) {
  return JSON.stringify([storedUser()?.id ?? null, documentId]);
}

// Una transacción por operación. La copia de seguridad debe estar confirmada
// antes de aplicar la versión elegida, incluso si hay dos pestañas abiertas.
export function versions(scope: string, action?: { save: Omit<Version, "id"> } | { remove: number }): Promise<Version[]> {
  return new Promise((resolve, reject) => {
    const request = openDb();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("versions", action ? "readwrite" : "readonly");
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore("versions");
        if (action && "save" in action) store.add(action.save);
        if (action && "remove" in action) store.delete(action.remove);
        const rows = store.index("scope").getAll(scope);
        tx.oncomplete = () => resolve((rows.result as Version[]).sort((a, b) => b.date - a.date || b.id - a.id));
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function openDb(): IDBOpenDBRequest {
  const request = indexedDB.open("instalacalc-versiones", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("versions", { keyPath: "id", autoIncrement: true }).createIndex("scope", "scope");
  };
  return request;
}

/** Abre, hace una transacción y cierra; se resuelve cuando la transacción queda confirmada. */
function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = openDb();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("versions", mode);
        const result = work(tx.objectStore("versions"));
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(result());
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

/** Quién y de qué documento es una versión; null si el ámbito no se entiende. */
function parseScope(scope: string): [string | null, string] | null {
  try {
    const value: unknown = JSON.parse(scope);
    if (!Array.isArray(value) || typeof value[1] !== "string") return null;
    return [typeof value[0] === "string" ? value[0] : null, value[1]];
  } catch {
    return null;
  }
}

/** Una versión dentro de la copia de seguridad. No lleva el identificador de la cuenta. */
export interface BackupVersion {
  documentId: string;
  /** Era de la cuenta que hizo la copia (si no, de cuando no había nadie dentro). */
  own: boolean;
  name: string;
  date: number;
  data: string;
}

/** Las que entran en la copia: las de quien está dentro y las de invitado, nunca las de otra cuenta. */
export function toBackupVersions(rows: ReadonlyArray<Omit<Version, "id">>, userId: string | null): BackupVersion[] {
  return rows.flatMap((row) => {
    const scope = parseScope(row.scope);
    if (!scope || (scope[0] !== null && scope[0] !== userId)) return [];
    return [{ documentId: scope[1], own: scope[0] !== null, name: row.name, date: row.date, data: row.data }];
  });
}

/** Las versiones de una copia, sin las que no se entienden. */
export function readBackupVersions(value: unknown): BackupVersion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: Partial<BackupVersion> | null) => {
    const { documentId, own, name, date, data } = item ?? {};
    if (typeof documentId !== "string" || typeof name !== "string" || typeof date !== "number" || typeof data !== "string") return [];
    return [{ documentId, own: own === true, name, date, data }];
  });
}

/**
 * Las de la copia que faltan aquí. Las de un presupuesto solo si ese
 * presupuesto está en el dispositivo.
 */
export function versionsToRestore(
  incoming: ReadonlyArray<BackupVersion>,
  existing: ReadonlyArray<Omit<Version, "id">>,
  userId: string | null,
  budgetIds: ReadonlySet<string>,
): Array<Omit<Version, "id">> {
  const key = (row: Omit<Version, "id">) => JSON.stringify([row.scope, row.date, row.name, row.data]);
  const known = new Set(existing.map(key));
  return incoming.flatMap(({ documentId, own, name, date, data }) => {
    if (documentId.startsWith("presupuesto:") && !budgetIds.has(documentId.slice("presupuesto:".length))) return [];
    const row = { scope: JSON.stringify([own ? userId : null, documentId]), name, date, data };
    if (known.has(key(row))) return [];
    known.add(key(row));
    return [row];
  });
}

function allVersions(): Promise<Version[]> {
  return transact("readonly", (store) => {
    const rows = store.getAll();
    return () => rows.result as Version[];
  });
}

/** Lo que hay en este dispositivo para meter en la copia. */
export async function versionsForBackup(): Promise<BackupVersion[]> {
  return toBackupVersions(await allVersions(), storedUser()?.id ?? null);
}

/** Guarda las versiones de una copia que faltan. Devuelve cuántas. */
export async function restoreVersions(incoming: ReadonlyArray<BackupVersion>, budgetIds: ReadonlySet<string>): Promise<number> {
  const rows = versionsToRestore(incoming, await allVersions(), storedUser()?.id ?? null, budgetIds);
  if (rows.length === 0) return 0;
  return transact("readwrite", (store) => {
    for (const row of rows) store.add(row);
    return () => rows.length;
  });
}

/** Borra el historial de un documento que se ha borrado. */
export function deleteVersionsOf(documentId: string): Promise<void> {
  return transact("readwrite", (store) => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      if (parseScope((row.value as Version).scope)?.[1] === documentId) row.delete();
      row.continue();
    };
    return () => undefined;
  });
}

/**
 * Ámbito que le queda a una versión cuando su dueño borra la cuenta: pasa a ser
 * de invitado, como el resto de lo que hay en el dispositivo. Sus proyectos ya
 * no existen, así que las de un proyecto van con los borradores de Memorias.
 * Null si la versión no es suya.
 */
export function scopeWithoutAccount(scope: string, userId: string): string | null {
  const parsed = parseScope(scope);
  if (!parsed || parsed[0] !== userId) return null;
  return JSON.stringify([null, parsed[1].startsWith("memoria:proyecto-") ? "memoria:local" : parsed[1]]);
}

/** Al borrar la cuenta, sus versiones siguen a la vista en este dispositivo (y se pueden borrar). */
export function releaseVersions(userId: string): Promise<void> {
  return transact("readwrite", (store) => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      const version = row.value as Version;
      const scope = scopeWithoutAccount(version.scope, userId);
      if (scope) row.update({ ...version, scope });
      row.continue();
    };
    return () => undefined;
  });
}
