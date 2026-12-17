// Dónde vive la marca (logo y empresa): una copia en este aparato, para que
// salga al instante y sin cobertura, y otra en la cuenta, para tenerla en
// todos los aparatos. Gana siempre el cambio más nuevo.

import { SESSION_CHANGE_EVENT, SESSION_STORAGE_KEY, storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, cloud, stamp, type CloudApi, type PutRefusal } from "@/lib/nube/api";
import { clampBrand, parseBrand, type Brand } from "./marca";

export const BRAND_STORAGE_KEY = "instalacalc:marca:v1";

interface Stored {
  brand: Brand;
  /** Cuenta a la que pertenece esta copia. */
  owner: string | null;
  /** true si hay cambios que aún no están en la cuenta. */
  dirty: boolean;
}

export type BrandSyncStatus = "idle" | "saving" | "saved" | "offline" | "error";

export interface BrandSnapshot {
  /** La marca de quien ha entrado; null si no tiene o no hay nadie dentro. */
  brand: Brand | null;
  status: BrandSyncStatus;
  /** true cuando ya se ha mirado en la cuenta en esta visita. */
  checked: boolean;
}

const EMPTY: BrandSnapshot = { brand: null, status: "idle", checked: false };

let snapshot: BrandSnapshot = EMPTY;
let loadedFor: string | null | undefined;
let queue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function emit(next: BrandSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(BRAND_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { brand?: unknown; owner?: unknown; dirty?: unknown } | null;
    const brand = parseBrand(parsed?.brand);
    if (!brand) return null;
    return { brand, owner: typeof parsed?.owner === "string" ? parsed.owner : null, dirty: parsed?.dirty === true };
  } catch {
    return null;
  }
}

function write(stored: Stored | null): boolean {
  try {
    if (stored) localStorage.setItem(BRAND_STORAGE_KEY, JSON.stringify(stored));
    else localStorage.removeItem(BRAND_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copia en memoria de lo guardado para quien ha entrado. Manda sobre el
 * almacenamiento: si el aparato está lleno y no se puede escribir, la marca
 * sigue aquí y sube a la cuenta igual.
 */
let cache: Stored | null = null;

/** La copia de este aparato, si es de quien ha entrado. */
function localBrand(userId: string | null): Stored | null {
  return userId && cache && cache.owner === userId ? cache : null;
}

function persist(stored: Stored): boolean {
  cache = stored;
  return write(stored);
}

/** Carga la copia de este aparato para quien ha entrado ahora (si ha cambiado, o si se fuerza). */
function load(force = false, silent = false): void {
  const userId = storedUser()?.id ?? null;
  if (!force && loadedFor === userId) return;
  loadedFor = userId;
  const stored = userId ? read() : null;
  cache = stored && stored.owner === userId ? stored : null;
  const next: BrandSnapshot = { brand: cache?.brand ?? null, status: "idle", checked: false };
  // En la primera lectura (mientras se pinta) no se avisa a nadie: solo se deja puesto
  if (silent) snapshot = next;
  else emit(next);
}

const REFUSAL_STATUS: Record<PutRefusal, BrandSyncStatus> = {
  plan: "error",
  limit: "error",
  conflict: "error",
  size: "error",
  full: "error",
  clock: "error",
  // En la cuenta hay algo más nuevo: se baja en la siguiente vuelta
  stale: "saved",
};

async function run(api: CloudApi): Promise<void> {
  const user = storedUser();
  if (!user) {
    load();
    return;
  }
  load();
  const local = localBrand(user.id);
  emit({ ...snapshot, status: local?.dirty ? "saving" : snapshot.status });
  try {
    const [remote] = await api.get("marca", ["marca"]);
    if (storedUser()?.id !== user.id) return;
    const remoteBrand = remote && !remote.deleted ? parseBrand(remote.data) : null;
    const current = localBrand(user.id);

    // Lo de la cuenta es más nuevo (o aquí no hay nada): se trae
    if (remote && remoteBrand && (!current || remote.at > current.brand.updatedAt)) {
      const brand = { ...remoteBrand, updatedAt: remote.at };
      persist({ brand, owner: user.id, dirty: false });
      emit({ brand, status: "saved", checked: true });
      return;
    }
    // Lo de aquí es más nuevo: se sube
    if (current && (current.dirty || !remote || remote.deleted || current.brand.updatedAt > remote.at)) {
      const result = await api.put("marca", "marca", current.brand, current.brand.updatedAt);
      if (storedUser()?.id !== user.id) return;
      if (result.ok) {
        // Si mientras tanto se ha vuelto a cambiar, lo nuevo sigue pendiente
        const latest = localBrand(user.id);
        if (latest && latest.brand.updatedAt === current.brand.updatedAt) persist({ ...latest, dirty: false });
        emit({ brand: latest?.brand ?? current.brand, status: latest && latest.brand.updatedAt !== current.brand.updatedAt ? "saving" : "saved", checked: true });
      } else {
        emit({ ...snapshot, status: REFUSAL_STATUS[result.reason], checked: true });
      }
      return;
    }
    emit({ ...snapshot, status: current ? "saved" : "idle", checked: true });
  } catch (error) {
    if (storedUser()?.id !== user.id) return;
    emit({ ...snapshot, status: error instanceof CloudError && error.code === "offline" ? "offline" : "error" });
  }
}

/** Pone al día la marca con la cuenta. Las vueltas van de una en una, en orden. */
export function syncBrand(api: CloudApi = cloud()): Promise<void> {
  queue = queue.then(
    () => run(api),
    () => run(api),
  );
  return queue;
}

/** Guarda la marca en este aparato y la manda a la cuenta. Devuelve false si no ha cabido en el aparato. */
export function saveBrand(brand: Brand, api: CloudApi = cloud()): boolean {
  const user = storedUser();
  if (!user) return false;
  load();
  const next: Brand = { ...clampBrand(brand), updatedAt: stamp(snapshot.brand?.updatedAt) };
  const stored = persist({ brand: next, owner: user.id, dirty: true });
  emit({ brand: next, status: "saving", checked: snapshot.checked });
  void syncBrand(api);
  return stored;
}

let started = false;

/** Para `useSyncExternalStore`: al suscribirse por primera vez se mira en la cuenta. */
export function subscribeBrand(listener: () => void): () => void {
  listeners.add(listener);
  if (!started && typeof window !== "undefined") {
    started = true;
    const refresh = () => {
      load();
      void syncBrand();
    };
    // Al entrar o salir (en esta pestaña o en otra) cambia de quién es la marca
    window.addEventListener(SESSION_CHANGE_EVENT, refresh);
    window.addEventListener("storage", (event) => {
      // Otra pestaña ha entrado, ha salido o ha cambiado la marca: se vuelve a leer
      if (event.key === SESSION_STORAGE_KEY || event.key === BRAND_STORAGE_KEY || event.key === null) {
        load(true);
        void syncBrand();
      }
    });
    window.addEventListener("online", () => void syncBrand());
    refresh();
  }
  return () => listeners.delete(listener);
}

export function brandSnapshot(): BrandSnapshot {
  // La copia de este aparato sale desde el primer pintado, sin esperar a la cuenta
  if (loadedFor === undefined && typeof window !== "undefined") load(false, true);
  return snapshot;
}

export function serverBrandSnapshot(): BrandSnapshot {
  return EMPTY;
}

/** La marca de quien ha entrado, leída de este aparato (para usarla fuera de React). */
export function currentBrand(): Brand | null {
  if (typeof window !== "undefined") load();
  return localBrand(storedUser()?.id ?? null)?.brand ?? null;
}

/** Solo para las pruebas: deja el almacén como al abrir la web. */
export function resetBrandStore(): void {
  snapshot = EMPTY;
  loadedFor = undefined;
  cache = null;
  queue = Promise.resolve();
  started = false;
}
