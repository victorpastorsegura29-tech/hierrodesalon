// Tarifas importadas guardadas en este dispositivo. Pueden tener decenas de
// miles de artículos, así que van en IndexedDB (localStorage se quedaría sin
// sitio) y no se suben a la cuenta: lo que se usa de ellas en un presupuesto
// pasa al catálogo propio, que sí se guarda en la cuenta.

import { newOwnArticleId, MAX_OWN_ARTICLES, type CatalogData, type OwnArticle } from "./catalogo";
import { netCost, MAX_TARIFFS, type ImportedItem, type ImportedTariff, type TariffMeta } from "./importar/tarifa-importada";

const DB_NAME = "instalacalc-tarifas";
const DB_VERSION = 1;
const META = "meta";
const ITEMS = "items";

/** Aviso (en `window`) de que las tarifas importadas han cambiado. */
export const IMPORTED_TARIFFS_EVENT = "instalacalc:tarifas-importadas";

export class TariffStoreError extends Error {}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new TariffStoreError("Este navegador no deja guardar tarifas."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: "id" });
      if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new TariffStoreError("No se han podido abrir las tarifas guardadas en este dispositivo."));
    request.onblocked = () => reject(new TariffStoreError("Cierra las otras pestañas de InstalaCalc y vuelve a probar."));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (meta: IDBObjectStore, items: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction([META, ITEMS], mode);
      const request = work(transaction.objectStore(META), transaction.objectStore(ITEMS));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      const fail = () => {
        const name = transaction.error?.name;
        reject(new TariffStoreError(name === "QuotaExceededError" ? "No queda sitio en este dispositivo para guardar la tarifa." : "No se ha podido guardar la tarifa en este dispositivo."));
      };
      transaction.onerror = fail;
      transaction.onabort = fail;
    });
  } finally {
    db.close();
  }
}

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(IMPORTED_TARIFFS_EVENT));
}

const byDate = (a: TariffMeta, b: TariffMeta) => (a.importedAt < b.importedAt ? 1 : -1);

/** Las tarifas guardadas (sin sus artículos), la más reciente primero. */
export async function listImportedTariffs(): Promise<TariffMeta[]> {
  const metas = (await run("readonly", (meta) => meta.getAll() as IDBRequest<TariffMeta[]>)) ?? [];
  return metas.sort(byDate);
}

/** Las tarifas guardadas con todos sus artículos (para buscar en ellas). */
export async function loadImportedTariffs(): Promise<ImportedTariff[]> {
  const db = await openDb();
  try {
    return await new Promise<ImportedTariff[]>((resolve, reject) => {
      const transaction = db.transaction([META, ITEMS], "readonly");
      const metaRequest = transaction.objectStore(META).getAll() as IDBRequest<TariffMeta[]>;
      const itemsRequest = transaction.objectStore(ITEMS).getAll() as IDBRequest<ImportedItem[][]>;
      const keysRequest = transaction.objectStore(ITEMS).getAllKeys();
      transaction.oncomplete = () => {
        const lists = new Map<string, ImportedItem[]>();
        keysRequest.result.forEach((key, index) => lists.set(String(key), itemsRequest.result[index] ?? []));
        resolve(metaRequest.result.sort(byDate).map((meta) => ({ ...meta, items: lists.get(meta.id) ?? [] })));
      };
      transaction.onerror = () => reject(new TariffStoreError("No se han podido leer las tarifas guardadas en este dispositivo."));
    });
  } finally {
    db.close();
  }
}

/** Guarda una tarifa (si ya hay una con ese nombre, la sustituye). */
export async function saveImportedTariff(tariff: ImportedTariff): Promise<void> {
  const current = await listImportedTariffs();
  const replaced = current.find((item) => item.name.toLowerCase() === tariff.name.toLowerCase());
  if (!replaced && current.length >= MAX_TARIFFS) throw new TariffStoreError(`Ya hay ${MAX_TARIFFS} tarifas guardadas. Borra alguna que ya no uses.`);
  const { items, ...meta } = tariff;
  await run("readwrite", (metaStore, itemStore) => {
    if (replaced && replaced.id !== tariff.id) {
      metaStore.delete(replaced.id);
      itemStore.delete(replaced.id);
    }
    metaStore.put({ ...meta, count: items.length });
    return itemStore.put(items, tariff.id);
  });
  announce();
}

/** Cambia el nombre o el descuento de una tarifa guardada. */
export async function updateImportedTariff(id: string, changes: Partial<Pick<TariffMeta, "name" | "discountPercent">>): Promise<void> {
  await run("readwrite", (meta) => {
    const request = meta.get(id) as IDBRequest<TariffMeta | undefined>;
    request.onsuccess = () => {
      if (request.result) meta.put({ ...request.result, ...changes });
    };
    return request;
  });
  announce();
}

export async function deleteImportedTariff(id: string): Promise<void> {
  await run("readwrite", (meta, items) => {
    items.delete(id);
    return meta.delete(id);
  });
  announce();
}

// ---------------------------------------------------------------------------
// Del catálogo de una tarifa al catálogo propio
// ---------------------------------------------------------------------------

/**
 * Pasa a los artículos propios uno de una tarifa (al usarlo en un
 * presupuesto): así queda guardado en la cuenta y a mano para la próxima vez.
 * Si ya estaba (misma tarifa y referencia), se pone al día su precio de
 * compra. Devuelve null si el catálogo propio ya está lleno.
 */
export function adoptImported(catalog: CatalogData, item: ImportedItem, tariff: Pick<TariffMeta, "name" | "discountPercent">, now: string): { catalog: CatalogData; article: OwnArticle } | null {
  const cost = netCost(item, tariff.discountPercent);
  const existing = catalog.items.find((own) => own.source === tariff.name && (item.code !== "" ? own.code === item.code : own.description === item.description));
  if (existing) {
    if (existing.cost === cost && existing.unit === item.unit) return { catalog, article: existing };
    // La unidad va con el precio: el mismo cable puede haber entrado antes como «ud»
    const article = { ...existing, cost, unit: item.unit, updatedAt: now };
    return { catalog: { ...catalog, items: catalog.items.map((own) => (own.id === existing.id ? article : own)) }, article };
  }
  if (catalog.items.length >= MAX_OWN_ARTICLES) return null;
  const article: OwnArticle = {
    id: newOwnArticleId(),
    family: item.family,
    description: item.description,
    unit: item.unit,
    code: item.code,
    cost,
    price: null,
    source: tariff.name,
    updatedAt: now,
  };
  return { catalog: { ...catalog, items: [article, ...catalog.items] }, article };
}

/**
 * Al importar una tarifa nueva (o cambiar su descuento), los artículos propios
 * que salieron de ella toman el nuevo precio de compra. Los que tienen precio
 * de venta puesto a mano lo conservan. Devuelve cuántos han cambiado.
 */
export function refreshFromTariff(catalog: CatalogData, tariff: Pick<ImportedTariff, "name" | "discountPercent" | "items">, now: string): { catalog: CatalogData; updated: number } {
  const byCode = new Map<string, ImportedItem>();
  const byDescription = new Map<string, ImportedItem>();
  for (const item of tariff.items) {
    if (item.code !== "" && !byCode.has(item.code)) byCode.set(item.code, item);
    if (!byDescription.has(item.description)) byDescription.set(item.description, item);
  }
  let updated = 0;
  const items = catalog.items.map((own) => {
    if (own.source.toLowerCase() !== tariff.name.toLowerCase()) return own;
    const match = own.code !== "" ? byCode.get(own.code) : byDescription.get(own.description);
    if (!match) return own;
    const cost = netCost(match, tariff.discountPercent);
    if (cost === own.cost && match.unit === own.unit && own.source === tariff.name) return own;
    updated += 1;
    return { ...own, cost, unit: match.unit, source: tariff.name, updatedAt: now };
  });
  return { catalog: updated > 0 ? { ...catalog, items } : catalog, updated };
}
