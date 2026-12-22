// Los precios propios de cada instalador (su tarifa) y su catálogo de
// material (margen, precios de compra y artículos propios): con ellos empieza
// cada presupuesto nuevo. Se guardan en este dispositivo y, con Pro, también
// en la cuenta, para tener lo mismo en todos los dispositivos. Las tarifas
// importadas enteras (miles de artículos) se quedan en el dispositivo: ver
// tarifas-importadas.ts.

import { storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, cloud, stamp, type CloudApi } from "@/lib/nube/api";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { canonicalPriceId, catalogKey, emptyCatalog, hasCatalogContent, mergeCatalogs, parseCatalog, type CatalogData } from "./catalogo";
import { BUDGET_STORAGE_KEY, parseBudgetSettings } from "./presupuesto";

export const TARIFF_STORAGE_KEY = "instalacalc:presupuesto:tarifa:v1";
/** Aviso (en `window`) de que la tarifa de este dispositivo ha cambiado al ponerse de acuerdo con la cuenta. */
export const TARIFF_EVENT = "instalacalc:presupuesto:tarifa";

const MAX_PRICES = 500;
/** Lo que admite la cuenta para la tarifa (supabase/migrations/0005, doc_put), con un poco de holgura. */
const MAX_ACCOUNT_BYTES = 98_000;

export type Prices = Record<string, number>;

/** Precios de venta propios y catálogo. */
export interface TariffData {
  prices: Prices;
  catalog: CatalogData;
}

interface Stored {
  prices: Prices;
  catalog: CatalogData;
  /** Fecha ISO del último cambio hecho en este dispositivo. */
  updatedAt: string;
  /** Cuenta con la que se guarda. */
  owner: string | null;
  /** Versión de la cuenta que ya está aquí (fecha de su último cambio). */
  base: string | null;
  /** Hay cambios de este dispositivo que aún no están en la cuenta. */
  dirty: boolean;
}

/**
 * Lee unos precios de cualquier sitio: se queda solo con los que valen. El
 * precio del conductor de protección, del hilo de mando o del tubo de la
 * derivación que se guardó por separado pasa a su artículo del catálogo
 * (`canonicalPriceId`), si este no tenía uno propio.
 */
export function parsePrices(value: unknown): Prices {
  const prices: Prices = {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) return prices;
  const source = value as Record<string, unknown>;
  let count = 0;
  for (const [id, price] of Object.entries(source)) {
    if (count >= MAX_PRICES) break;
    if (id.length === 0 || id.length > 80 || typeof price !== "number" || !Number.isFinite(price) || price < 0) continue;
    const canonical = canonicalPriceId(id);
    if (canonical !== id) {
      if (source[canonical] === undefined && prices[canonical] === undefined) {
        prices[canonical] = price;
        count += 1;
      }
      continue;
    }
    prices[id] = price;
    count += 1;
  }
  return prices;
}

function samePrices(a: Prices, b: Prices): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function sameData(a: TariffData, b: TariffData): boolean {
  return samePrices(a.prices, b.prices) && catalogKey(a.catalog) === catalogKey(b.catalog);
}

/** ¿Hay algo que guardar en la cuenta? */
function hasContent(data: TariffData): boolean {
  return Object.keys(data.prices).length > 0 || hasCatalogContent(data.catalog);
}

/**
 * Junta dos tarifas cambiadas por separado: manda la más nueva, y de la otra
 * se conservan los precios que la nueva no tiene.
 */
export function mergePrices(older: Prices, newer: Prices): Prices {
  return parsePrices({ ...older, ...newer });
}

/** Junta dos tarifas con su catálogo (ver `mergePrices` y `mergeCatalogs`). */
export function mergeTariffs(older: TariffData, newer: TariffData): TariffData {
  return { prices: mergePrices(older.prices, newer.prices), catalog: mergeCatalogs(older.catalog, newer.catalog) };
}

/** Lee el texto guardado (lanza si no es JSON). */
function parseStored(raw: string): Stored {
  const parsed = JSON.parse(raw) as Partial<Stored> | null;
  return {
    prices: parsePrices(parsed?.prices),
    catalog: parseCatalog(parsed?.catalog),
    updatedAt: typeof parsed?.updatedAt === "string" ? isoAt(parsed.updatedAt) : NEVER,
    owner: typeof parsed?.owner === "string" ? parsed.owner : null,
    base: typeof parsed?.base === "string" ? parsed.base : null,
    dirty: parsed?.dirty === true,
  };
}

/**
 * Suma a la tarifa guardada (`localRaw`) los precios y el catálogo de una
 * copia de seguridad (`backupRaw`); si los dos tienen el mismo precio o
 * artículo, vale el de este dispositivo. Devuelve el texto que hay que
 * guardar, o null si la copia no trae nada nuevo (o no se puede leer).
 */
export function restoreTariffText(localRaw: string | null, backupRaw: string): string | null {
  let backup: Stored;
  let local: Stored;
  try {
    backup = parseStored(backupRaw);
    local = localRaw ? parseStored(localRaw) : { prices: {}, catalog: emptyCatalog(), updatedAt: NEVER, owner: null, base: null, dirty: false };
  } catch {
    return null;
  }
  const merged = mergeTariffs(backup, local);
  if (sameData(local, merged)) return null;
  return JSON.stringify({ ...local, ...merged, updatedAt: stamp(local.updatedAt), dirty: true });
}

function read(): Stored {
  try {
    const raw = localStorage.getItem(TARIFF_STORAGE_KEY);
    if (raw) return parseStored(raw);
    // Antes los precios iban con los ajustes del único presupuesto: se traen de ahí la primera vez
    const legacy = localStorage.getItem(BUDGET_STORAGE_KEY);
    const prices = legacy ? parsePrices(parseBudgetSettings(legacy).prices) : {};
    const filled = Object.keys(prices).length > 0;
    return { prices, catalog: emptyCatalog(), updatedAt: filled ? stamp() : NEVER, owner: null, base: null, dirty: filled };
  } catch {
    return { prices: {}, catalog: emptyCatalog(), updatedAt: NEVER, owner: null, base: null, dirty: false };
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

/** Los precios propios y el catálogo guardados en este dispositivo. */
export function readTariffData(): TariffData {
  const stored = read();
  try {
    // La primera vez se deja escrita (con lo que hubiera de antes) para no repetir la búsqueda
    if (localStorage.getItem(TARIFF_STORAGE_KEY) === null) write(stored);
  } catch {
    // Sin almacenamiento: se sigue con lo leído
  }
  return { prices: stored.prices, catalog: stored.catalog };
}

/** Los precios de venta propios guardados en este dispositivo. */
export function readTariff(): Prices {
  return readTariffData().prices;
}

/**
 * Guarda los precios propios y, si se da, el catálogo en este dispositivo (se
 * mandan a la cuenta en la siguiente sincronización). Devuelve false si el
 * dispositivo no tiene sitio.
 */
export function saveTariffData(data: { prices: Prices; catalog?: CatalogData }): boolean {
  const stored = read();
  const next: TariffData = { prices: parsePrices(data.prices), catalog: data.catalog ? parseCatalog(data.catalog) : stored.catalog };
  if (sameData(stored, next)) return true;
  return write({ ...stored, ...next, updatedAt: stamp(stored.updatedAt), dirty: true });
}

/** Guarda los precios propios en este dispositivo (se mandan a la cuenta en la siguiente sincronización). */
export function saveTariff(prices: Prices): void {
  saveTariffData({ prices });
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
  | "other-account"
  /** El catálogo pesa más de lo que admite la cuenta: se queda en este dispositivo. */
  | "too-big";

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
    start = { ...start, owner: user.id, base: null, dirty: hasContent(start) };
    write(start);
  } else if (start.owner === null) {
    start = { ...start, owner: user.id };
    write(start);
  }

  try {
    const entry = (await api.manifest("tarifa")).find((item) => item.id === "tarifa" && !item.deleted) ?? null;
    if (storedUser()?.id !== user.id) return { status: "guest", changed: false };
    const remoteAt = entry ? isoAt(entry.at) : null;
    let incoming: { prices: Prices; catalog: CatalogData | null } | null = null;
    if (remoteAt !== null && remoteAt !== start.base) {
      const [doc] = await api.get("tarifa", ["tarifa"]);
      if (storedUser()?.id !== user.id) return { status: "guest", changed: false };
      const data = doc && !doc.deleted && doc.data !== null && typeof doc.data === "object" ? (doc.data as { prices?: unknown; catalog?: unknown }) : null;
      // Una versión de la web anterior al catálogo guarda solo los precios: su catálogo no se sabe (no es que esté vacío)
      incoming = data ? { prices: parsePrices(data.prices), catalog: data.catalog === undefined ? null : parseCatalog(data.catalog) } : null;
    }

    // Se decide sobre lo que haya AHORA en el dispositivo: mientras tanto se puede haber cambiado un precio
    const now = read();
    if (now.owner !== user.id) return { status: "other-account", changed: false };
    let next: Stored = now;
    let changed = false;
    if (incoming !== null && remoteAt !== null) {
      // En la cuenta hay una versión que aquí no estaba
      const mine: TariffData = { prices: now.prices, catalog: now.catalog };
      const theirs: TariffData = { prices: incoming.prices, catalog: incoming.catalog ?? now.catalog };
      const data = !now.dirty ? theirs : now.updatedAt > remoteAt ? mergeTariffs(theirs, mine) : mergeTariffs(mine, theirs);
      changed = !sameData(data, mine);
      // Si en la cuenta no estaba el catálogo (lo guardó una versión anterior de la web), se vuelve a mandar
      const needsUpload =
        (now.dirty && !sameData(data, { prices: incoming.prices, catalog: incoming.catalog ?? emptyCatalog() })) || (incoming.catalog === null && hasCatalogContent(data.catalog));
      next = { ...now, ...data, base: remoteAt, dirty: needsUpload, updatedAt: needsUpload ? stamp(remoteAt > now.updatedAt ? remoteAt : now.updatedAt) : remoteAt };
      write(next);
      // La página se entera YA, antes de subir nada: un precio cambiado
      // mientras se sube parte de los precios ya juntados y no de los viejos.
      if (changed && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(TARIFF_EVENT));
    }

    let status: TariffSyncStatus = "synced";
    const worthSaving = next.dirty && (hasContent(next) || next.base !== null);
    const payload = { prices: next.prices, catalog: next.catalog };
    if (worthSaving) {
      if (!options.canStore) status = "local";
      else if (new TextEncoder().encode(JSON.stringify(payload)).length > MAX_ACCOUNT_BYTES) status = "too-big";
      else {
        const at = next.base !== null && next.updatedAt <= next.base ? stamp(next.base) : next.updatedAt;
        const result = await api.put("tarifa", "tarifa", { ...payload, updatedAt: at }, at);
        if (storedUser()?.id !== user.id) return { status: "guest", changed };
        if (result.ok) {
          const latest = read();
          // Si mientras se subía se ha cambiado otro precio, eso sigue pendiente
          const untouched = latest.updatedAt === next.updatedAt && sameData(latest, next);
          write({ ...latest, base: at, dirty: !untouched, updatedAt: untouched ? at : latest.updatedAt });
        } else if (result.reason === "plan") status = "local";
        else if (result.reason === "size") status = "too-big";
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
