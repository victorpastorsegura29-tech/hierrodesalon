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
    const request = indexedDB.open("instalacalc-versiones", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("versions", { keyPath: "id", autoIncrement: true }).createIndex("scope", "scope");
    };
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
