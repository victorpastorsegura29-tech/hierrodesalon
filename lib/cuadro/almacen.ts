// Los cuadros guardados en el dispositivo: varios, cada uno con su nombre.
//
// Reglas para no perder trabajo:
// - Nunca se escribe un cuadro que luego no se pueda leer.
// - Lo que esta versión no sabe leer no se borra: se devuelve tal cual al
//   guardar, y si no se entiende nada se aparta una copia entera.
// - El cuadro de la versión anterior (una sola clave) se trae la primera vez y
//   su clave se deja como estaba.

import { calmDesign, defaultDesign, isSavable, readDesign, type CuadroDesign } from "./diseno";

export const CUADROS_STORAGE_KEY = "instalacalc.cuadros.v2";
/** Copia de lo guardado cuando no se ha podido leer, por si hay que recuperarlo. */
export const CUADROS_BACKUP_KEY = "instalacalc.cuadros.copia";

/** Cuadros que se guardan como mucho (criterio: lo que ocupa poco en el dispositivo). */
export const MAX_CUADROS = 30;
const NAME_MAX = 60;
const ID_PATTERN = /^c\d{1,6}$/;

export interface SavedCuadro {
  id: string;
  /** Nombre puesto a mano; vacío = el que sale de la instalación. */
  name: string;
  /** Último cambio, en ISO. */
  updatedAt: string;
  design: CuadroDesign;
}

export interface CuadroStore {
  version: 2;
  /** Id del cuadro abierto. */
  current: string;
  items: SavedCuadro[];
  /** Cuadros guardados que esta versión no entiende: se conservan sin tocar. */
  unreadable: unknown[];
}

/** Lo que ha pasado al leer lo guardado, para contárselo a la persona. */
export type StoreProblem =
  /** No se entendía nada: se ha apartado una copia y se empieza con el ejemplo. */
  | "ilegible"
  /** Algún cuadro no se entendía: sigue guardado, pero no se puede abrir. */
  | "parcial"
  /** Algún cuadro tenía más circuitos, aparatos o cables de los que caben y se ha recortado. */
  | "recortado";

export interface StoreRead {
  store: CuadroStore;
  problem: StoreProblem | null;
  /** Texto que hay que apartar en `CUADROS_BACKUP_KEY` antes de guardar nada. */
  backup: string | null;
  /** Se ha traído el cuadro de la versión anterior. */
  migrated: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function freshStore(now: Date, design: CuadroDesign = defaultDesign()): CuadroStore {
  return { version: 2, current: "c1", items: [{ id: "c1", name: "", updatedAt: now.toISOString(), design }], unreadable: [] };
}

/** Id libre: el número siguiente al mayor que haya. */
function nextId(store: CuadroStore): string {
  const highest = store.items.reduce((max, item) => Math.max(max, Number(item.id.slice(1)) || 0), 0);
  return `c${highest + 1}`;
}

/**
 * Lee los cuadros guardados. `raw` es lo que hay en la clave nueva y
 * `legacyRaw` lo que dejó la versión anterior (un solo cuadro).
 */
export function readStore(raw: string | null, legacyRaw: string | null, now: Date): StoreRead {
  if (raw) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (isRecord(parsed) && Array.isArray(parsed.items)) {
      const items: SavedCuadro[] = [];
      const unreadable: unknown[] = Array.isArray(parsed.unreadable) ? [...parsed.unreadable] : [];
      let trimmed = false;
      const seen = new Set<string>();
      for (const entry of parsed.items) {
        const read = isRecord(entry) ? readDesign(entry.design) : null;
        const id = isRecord(entry) && typeof entry.id === "string" && ID_PATTERN.test(entry.id) && !seen.has(entry.id) ? entry.id : null;
        if (!read || !id || !isRecord(entry) || items.length >= MAX_CUADROS) {
          unreadable.push(entry);
          continue;
        }
        seen.add(id);
        trimmed = trimmed || read.trimmed;
        items.push({
          id,
          name: typeof entry.name === "string" ? entry.name.slice(0, NAME_MAX) : "",
          updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt.slice(0, 40) : now.toISOString(),
          design: read.design,
        });
      }
      if (items.length > 0) {
        const current = typeof parsed.current === "string" && items.some((item) => item.id === parsed.current) ? parsed.current : items[0].id;
        const lost = unreadable.length > (Array.isArray(parsed.unreadable) ? parsed.unreadable.length : 0);
        return { store: { version: 2, current, items, unreadable: unreadable.slice(0, MAX_CUADROS) }, problem: lost ? "parcial" : trimmed ? "recortado" : null, backup: null, migrated: false };
      }
      if (unreadable.length > 0) return { store: { ...freshStore(now), unreadable: unreadable.slice(0, MAX_CUADROS) }, problem: "parcial", backup: null, migrated: false };
      return { store: freshStore(now), problem: null, backup: null, migrated: false };
    }
    // No se entiende: se aparta entero y se mira si queda el de la versión anterior
    const legacy = readLegacy(legacyRaw, now);
    return { store: legacy?.store ?? freshStore(now), problem: "ilegible", backup: raw, migrated: legacy !== null };
  }
  if (legacyRaw) {
    const legacy = readLegacy(legacyRaw, now);
    if (legacy) return { store: legacy.store, problem: legacy.trimmed ? "recortado" : null, backup: null, migrated: true };
    return { store: freshStore(now), problem: "ilegible", backup: legacyRaw, migrated: false };
  }
  return { store: freshStore(now), problem: null, backup: null, migrated: false };
}

function readLegacy(legacyRaw: string | null, now: Date): { store: CuadroStore; trimmed: boolean } | null {
  if (!legacyRaw) return null;
  try {
    const read = readDesign(JSON.parse(legacyRaw));
    return read ? { store: freshStore(now, read.design), trimmed: read.trimmed } : null;
  } catch {
    return null;
  }
}

/**
 * Texto para guardar. `null` si algún cuadro no se podría volver a leer: en ese
 * caso no se escribe nada y lo último guardado bien sigue en el dispositivo.
 */
export function serializeStore(store: CuadroStore): string | null {
  if (store.items.length === 0 || store.items.length > MAX_CUADROS) return null;
  if (!store.items.every((item) => ID_PATTERN.test(item.id) && isSavable(item.design))) return null;
  return JSON.stringify({ ...store, items: store.items.map((item) => ({ ...item, design: calmDesign(item.design) })) });
}

export function currentCuadro(store: CuadroStore): SavedCuadro {
  return store.items.find((item) => item.id === store.current) ?? store.items[0];
}

/** Nombre que sale de la instalación: «Vivienda de 85 m²», el del plano o «Local u oficina». */
export function autoName(design: CuadroDesign): string {
  if (design.source === "plan" && design.plan) return design.plan.unitName.trim() || "Plano";
  if (design.source === "premises") return "Local u oficina";
  return `Vivienda de ${design.dwelling.areaM2.toLocaleString("es-ES", { maximumFractionDigits: 1 })} m²`;
}

export function cuadroName(item: SavedCuadro): string {
  return item.name.trim() || autoName(item.design);
}

/** Deja en el cuadro abierto el diseño que se está editando. */
export function putDesign(store: CuadroStore, design: CuadroDesign, now: Date): CuadroStore {
  const open = currentCuadro(store);
  if (open.design === design) return store;
  return { ...store, items: store.items.map((item) => (item.id === open.id ? { ...item, design, updatedAt: now.toISOString() } : item)) };
}

export function canAddCuadro(store: CuadroStore): boolean {
  return store.items.length < MAX_CUADROS;
}

/** Añade un cuadro y lo abre. Devuelve `null` si ya hay el máximo. */
export function addCuadro(store: CuadroStore, design: CuadroDesign, name: string, now: Date): CuadroStore | null {
  if (!canAddCuadro(store)) return null;
  const id = nextId(store);
  return { ...store, current: id, items: [...store.items, { id, name: name.trim().slice(0, NAME_MAX), updatedAt: now.toISOString(), design }] };
}

/** Copia un cuadro entero, con sus cables, y abre la copia. */
export function duplicateCuadro(store: CuadroStore, id: string, now: Date): CuadroStore | null {
  const source = store.items.find((item) => item.id === id);
  if (!source) return store;
  return addCuadro(store, structuredClone(source.design), `${cuadroName(source)} (copia)`.slice(0, NAME_MAX), now);
}

/** Borra un cuadro. Si era el único, queda el de ejemplo. */
export function removeCuadro(store: CuadroStore, id: string, now: Date): CuadroStore {
  const index = store.items.findIndex((item) => item.id === id);
  if (index < 0) return store;
  const items = store.items.filter((item) => item.id !== id);
  if (items.length === 0) {
    const fresh = nextId(store);
    return { ...store, current: fresh, items: [{ id: fresh, name: "", updatedAt: now.toISOString(), design: defaultDesign() }] };
  }
  const current = store.current === id ? items[Math.min(index, items.length - 1)].id : store.current;
  return { ...store, current, items };
}

export function renameCuadro(store: CuadroStore, id: string, name: string): CuadroStore {
  return { ...store, items: store.items.map((item) => (item.id === id ? { ...item, name: name.trim().slice(0, NAME_MAX) } : item)) };
}

export function selectCuadro(store: CuadroStore, id: string): CuadroStore {
  return store.items.some((item) => item.id === id) && store.current !== id ? { ...store, current: id } : store;
}

/** Cuadro que ya tiene ese plano (por la fecha en que se midió). */
export function findPlanCuadro(store: CuadroStore, createdAt: string): SavedCuadro | null {
  return store.items.find((item) => item.design.plan?.createdAt === createdAt) ?? null;
}

// ---------------------------------------------------------------------------
// La web abierta en dos pestañas
// ---------------------------------------------------------------------------

/** Texto que solo cambia si cambia el contenido: con las claves en orden, para comparar lo leído con lo que se está editando. */
function stableText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableText).join(",")}]`;
  if (isRecord(value)) {
    const entries = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return `{${entries.map((key) => `${JSON.stringify(key)}:${stableText(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const designKeys = new WeakMap<CuadroDesign, string>();

/**
 * Lo que la persona ha hecho en un cuadro: circuitos, aparatos, cables y
 * nombre. No cuentan las palancas y los relojes, que cambian solos al simular,
 * ni el color elegido para el próximo cable.
 */
function workKey(item: SavedCuadro): string {
  let key = designKeys.get(item.design);
  if (key === undefined) {
    key = stableText({ ...item.design, states: null, color: null });
    designKeys.set(item.design, key);
  }
  return `${item.name}\n${key}`;
}

export interface StoreMerge {
  store: CuadroStore;
  /** El cuadro abierto se había tocado también en la otra pestaña: aquí se sigue en una copia. */
  copied: boolean;
}

/**
 * Junta los cuadros de esta pestaña con los que otra haya guardado mientras
 * tanto. `base` es lo último que esta pestaña leyó o escribió: así se sabe
 * quién ha cambiado qué, y un cuadro borrado no vuelve a aparecer. Si las dos
 * han cambiado el mismo, se quedan los dos. Devuelve el mismo `mine` si no hay
 * nada que traer.
 */
export function mergeStores(base: CuadroStore, mine: CuadroStore, disk: CuadroStore): StoreMerge {
  const baseKeys = new Map(base.items.map((item) => [item.id, workKey(item)]));
  const theirs = new Map(disk.items.map((item) => [item.id, item]));
  const known = new Set(mine.items.map((item) => item.id));
  let highest = [...base.items, ...mine.items, ...disk.items].reduce((max, item) => Math.max(max, Number(item.id.slice(1)) || 0), 0);
  let { current } = mine;
  let copied = false;
  const items: SavedCuadro[] = [];
  for (const item of mine.items) {
    const other = theirs.get(item.id);
    const before = baseKeys.get(item.id);
    const key = workKey(item);
    if (!other) {
      // Borrado en la otra pestaña: solo se queda si aquí es nuevo o se ha cambiado
      if (before === undefined || before !== key) items.push(item);
      continue;
    }
    const otherKey = workKey(other);
    if (otherKey === key || otherKey === before) items.push(item);
    else if (key === before) items.push(other);
    else {
      highest += 1;
      const id = `c${highest}`;
      items.push(other, { ...item, id });
      if (item.id === mine.current) {
        current = id;
        copied = true;
      }
    }
  }
  for (const other of disk.items) {
    // Lo que falta aquí y estaba en la base se borró en esta pestaña: vuelve solo si la otra lo ha cambiado después
    if (!known.has(other.id) && baseKeys.get(other.id) !== workKey(other)) items.push(other);
  }
  if (items.length === 0) items.push(...disk.items);
  const same = items.length === mine.items.length && items.every((item, index) => item === mine.items[index]);
  if (same && stableText(mine.unreadable) === stableText(disk.unreadable)) return { store: mine, copied: false };
  if (!items.some((item) => item.id === current)) current = items[0].id;
  return { store: { ...mine, current, items, unreadable: disk.unreadable }, copied };
}
