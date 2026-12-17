// Los precios propios de cada instalador (su tarifa): con ellos empieza cada
// presupuesto nuevo. Se guardan en este dispositivo y, con Pro, también en la
// cuenta, para tener los mismos precios en todos los dispositivos.

import { storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, cloud, stamp, type CloudApi } from "@/lib/nube/api";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { BUDGET_STORAGE_KEY, parseBudgetSettings } from "./presupuesto";

export const TARIFF_STORAGE_KEY = "instalacalc:presupuesto:tarifa:v1";
/** Aviso (en `window`) de que la tarifa de este dispositivo ha cambiado al ponerse de acuerdo con la cuenta. */
export const TARIFF_EVENT = "instalacalc:presupuesto:tarifa";

const MAX_PRICES = 500;

export type Prices = Record<string, number>;

interface Stored {
  prices: Prices;
  /** Fecha ISO del último cambio hecho en este dispositivo. */
  updatedAt: string;
  /** Cuenta con la que se guarda. */
  owner: string | null;
  /** Versión de la cuenta que ya está aquí (fecha de su último cambio). */
  base: string | null;
  /** Hay cambios de este dispositivo que aún no están en la cuenta. */
  dirty: boolean;
}

/** Lee unos precios de cualquier sitio: se queda solo con los que valen. */
export function parsePrices(value: unknown): Prices {
  const prices: Prices = {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) return prices;
  let count = 0;
  for (const [id, price] of Object.entries(value)) {
    if (count >= MAX_PRICES) break;
    if (id.length === 0 || id.length > 80 || typeof price !== "number" || !Number.isFinite(price) || price < 0) continue;
    prices[id] = price;
    count += 1;
  }
  return prices;
}

function samePrices(a: Prices, b: Prices): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Junta dos tarifas cambiadas por separado: manda la más nueva, y de la otra
 * se conservan los precios que la nueva no tiene.
 */
export function mergePrices(older: Prices, newer: Prices): Prices {
  return parsePrices({ ...older, ...newer });
}

function read(): Stored {
  try {
    const raw = localStorage.getItem(TARIFF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stored> | null;
      return {
        prices: parsePrices(parsed?.prices),
        updatedAt: typeof parsed?.updatedAt === "string" ? isoAt(parsed.updatedAt) : NEVER,
        owner: typeof parsed?.owner === "string" ? parsed.owner : null,
        base: typeof parsed?.base === "string" ? parsed.base : null,
        dirty: parsed?.dirty === true,
      };
    }
    // Antes los precios iban con los ajustes del único presupuesto: se traen de ahí la primera vez
    const legacy = localStorage.getItem(BUDGET_STORAGE_KEY);
    const prices = legacy ? parsePrices(parseBudgetSettings(legacy).prices) : {};
    const filled = Object.keys(prices).length > 0;
    return { prices, updatedAt: filled ? stamp() : NEVER, owner: null, base: null, dirty: filled };
  } catch {
    return { prices: {}, updatedAt: NEVER, owner: null, base: null, dirty: false };
  }
}

function write(stored: Stored): boolean {
  try {
    localStorage.setItem(TARIFF_STORAGE_KEY, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

/** Los precios propios guardados en este dispositivo. */
export function readTariff(): Prices {
  const stored = read();
  try {
    // La primera vez se deja escrita (con lo que hubiera de antes) para no repetir la búsqueda
    if (localStorage.getItem(TARIFF_STORAGE_KEY) === null) write(stored);
  } catch {
    // Sin almacenamiento: se sigue con lo leído
  }
  return stored.prices;
}

/** Guarda los precios propios en este dispositivo (se mandan a la cuenta en la siguiente sincronización). */
export function saveTariff(prices: Prices): void {
  const stored = read();
  const next = parsePrices(prices);
  if (samePrices(stored.prices, next)) return;
  write({ ...stored, prices: next, updatedAt: stamp(stored.updatedAt), dirty: true });
}

export type TariffSyncStatus =
  | "synced"
  /** Nadie ha entrado. */
  | "guest"
  /** El plan no guarda la tarifa en la cuenta: se queda en este dispositivo. */
  | "local"
  | "offline"
  | "error"
  /** La tarifa de este dispositivo es de otra cuenta: no se mezcla sola. */
  | "other-account";

export interface TariffSyncOutcome {
  status: TariffSyncStatus;
  /** Los precios de este dispositivo han cambiado (han llegado de la cuenta). */
  changed: boolean;
}

export interface TariffSyncOptions {
  api?: CloudApi;
  /** ¿El plan deja guardar la tarifa en la cuenta? (La base lo vuelve a comprobar.) */
  canStore: boolean;
  /** Usar con esta cuenta la tarifa que había en el dispositivo, aunque fuera de otra. */
  adopt?: boolean;
}

/** Una vuelta de sincronización de la tarifa. No lanza errores: el resultado dice qué ha pasado. */
export async function syncTariff(options: TariffSyncOptions): Promise<TariffSyncOutcome> {
  const user = storedUser();
  if (!user) return { status: "guest", changed: false };
  const api = options.api ?? cloud();

  let start = read();
  if (start.owner !== null && start.owner !== user.id) {
    if (!options.adopt) return { status: "other-account", changed: false };
    start = { ...start, owner: user.id, base: null, dirty: Object.keys(start.prices).length > 0 };
    write(start);
  } else if (start.owner === null) {
    start = { ...start, owner: user.id };
    write(start);
  }

  try {
    const entry = (await api.manifest("tarifa")).find((item) => item.id === "tarifa" && !item.deleted) ?? null;
    if (storedUser()?.id !== user.id) return { status: "guest", changed: false };
    const remoteAt = entry ? isoAt(entry.at) : null;
    let incoming: Prices | null = null;
    if (remoteAt !== null && remoteAt !== start.base) {
      const [doc] = await api.get("tarifa", ["tarifa"]);
      if (storedUser()?.id !== user.id) return { status: "guest", changed: false };
      const data = doc && !doc.deleted && doc.data !== null && typeof doc.data === "object" ? (doc.data as { prices?: unknown }) : null;
      incoming = data ? parsePrices(data.prices) : null;
    }

    // Se decide sobre lo que haya AHORA en el dispositivo: mientras tanto se puede haber cambiado un precio
    const now = read();
    if (now.owner !== user.id) return { status: "other-account", changed: false };
    let next: Stored = now;
    let changed = false;
    if (incoming !== null && remoteAt !== null) {
      // En la cuenta hay una versión que aquí no estaba
      const prices = !now.dirty ? incoming : now.updatedAt > remoteAt ? mergePrices(incoming, now.prices) : mergePrices(now.prices, incoming);
      changed = !samePrices(prices, now.prices);
      const needsUpload = now.dirty && !samePrices(prices, incoming);
      next = { ...now, prices, base: remoteAt, dirty: needsUpload, updatedAt: needsUpload ? stamp(remoteAt > now.updatedAt ? remoteAt : now.updatedAt) : remoteAt };
      write(next);
      // La página se entera YA, antes de subir nada: un precio cambiado
      // mientras se sube parte de los precios ya juntados y no de los viejos.
      if (changed && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TARIFF_EVENT));
    }

    let status: TariffSyncStatus = "synced";
    const worthSaving = next.dirty && (Object.keys(next.prices).length > 0 || next.base !== null);
    if (worthSaving) {
      if (!options.canStore) status = "local";
      else {
        const at = next.base !== null && next.updatedAt <= next.base ? stamp(next.base) : next.updatedAt;
        const result = await api.put("tarifa", "tarifa", { prices: next.prices, updatedAt: at }, at);
        if (storedUser()?.id !== user.id) return { status: "guest", changed };
        if (result.ok) {
          const latest = read();
          // Si mientras se subía se ha cambiado otro precio, eso sigue pendiente
          const untouched = latest.updatedAt === next.updatedAt && samePrices(latest.prices, next.prices);
          write({ ...latest, base: at, dirty: !untouched, updatedAt: untouched ? at : latest.updatedAt });
        } else if (result.reason === "plan") status = "local";
        // `stale`: en la cuenta hay algo más nuevo; se junta en la próxima vuelta
        else if (result.reason !== "stale") status = "error";
      }
    } else if (next.dirty) {
      // Una tarifa vacía que nunca estuvo en la cuenta: no hay nada que mandar
      write({ ...next, dirty: false });
    }

    return { status, changed };
  } catch (error) {
    if (error instanceof CloudError && error.code === "guest") return { status: "guest", changed: false };
    return { status: error instanceof CloudError && error.code === "offline" ? "offline" : "error", changed: false };
  }
}
