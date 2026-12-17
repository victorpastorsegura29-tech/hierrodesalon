// Lo mínimo de un navegador para probar lo que se guarda en la cuenta sin
// abrir uno: almacenamiento del aparato, avisos de la ventana y una sesión
// iniciada. Cada «aparato» tiene su propio almacenamiento.

import { vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/lib/cuentas/sesion-local";
import { createCloudApi, CloudError, type CloudApi } from "@/lib/nube/api";
import type { TestDatabase } from "../base/base";

export class MemoryStorage {
  private readonly map = new Map<string, string>();
  /** Si es true, escribir falla (aparato lleno o modo privado). */
  full = false;

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new Error("QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  get length(): number {
    return this.map.size;
  }
}

export interface Device {
  storage: MemoryStorage;
  /** Pone este aparato como «el navegador» de la prueba. */
  use(): void;
  signIn(userId: string, email?: string): void;
  signOut(): void;
}

/** Un aparato con su almacenamiento. `use()` lo pone como navegador actual. */
export function createDevice(): Device {
  const storage = new MemoryStorage();
  const target = new EventTarget();
  const windowStub = {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    localStorage: storage,
    setTimeout,
    clearTimeout,
  };
  return {
    storage,
    use() {
      vi.stubGlobal("localStorage", storage);
      vi.stubGlobal("window", windowStub);
      vi.stubGlobal("navigator", { onLine: true });
    },
    signIn(userId, email = "prueba@ejemplo.es") {
      storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ access_token: "x", user: { id: userId, email } }));
    },
    signOut() {
      storage.removeItem(SESSION_STORAGE_KEY);
    },
  };
}

export interface TestCloud {
  api: CloudApi;
  /** Corta o devuelve la conexión. */
  setOnline(online: boolean): void;
  /** Llamadas hechas a la base, por nombre de función. */
  calls: string[];
}

/** Las funciones de la cuenta contra la base de prueba, como ese usuario. */
export function testCloud(database: TestDatabase, userId: () => string | null): TestCloud {
  let online = true;
  const calls: string[] = [];
  const api = createCloudApi(async (fn, args) => {
    const id = userId();
    if (!id) throw new CloudError("guest");
    if (!online) throw new CloudError("offline");
    calls.push(fn);
    try {
      return await database.rpc(id, fn, args);
    } catch (error) {
      throw new CloudError("server", error instanceof Error ? error.message : String(error));
    }
  });
  return {
    api,
    setOnline(value) {
      online = value;
    },
    calls,
  };
}
