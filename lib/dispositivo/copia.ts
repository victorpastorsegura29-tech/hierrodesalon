// Copia de todo el trabajo guardado en este dispositivo, en un archivo, y
// vuelta a cargarla sin perder nada.
//
// Por qué: casi todo se guarda en el navegador (localStorage). Si se borra
// (Safari borra lo de las webs que no se abren en 7 días de uso, se limpia el
// navegador, se cambia de móvil...), se pierde. Con la copia se recupera.
//
// Reglas:
// - En la copia va solo el trabajo: presupuestos, partes, actas, agenda,
//   cuadros, planos dibujados, cálculos guardados, tarifa propia y el
//   expediente de Memorias.
//   Nunca la sesión, la cuenta ni el estado de la sincronización (son
//   credenciales o se rehacen solos). Las fotos de partes y actas van si se
//   piden, detrás de lo demás (lib/fotos/copia.ts). El historial de versiones
//   va siempre (lib/dispositivo/versiones.ts).
// - Cargar una copia nunca borra nada de lo que hay: se suma. Si algo está en
//   los dos sitios, vale lo más reciente (listas) o lo de este dispositivo
//   (agenda, tarifa). El expediente de Memorias solo se carga si aquí no hay
//   otro empezado; si lo hay, se ofrece aparte.
// - Si algo de la copia no se entiende, se salta y se dice.
//
// Funciones puras sobre un almacenamiento que se pasa (en la web,
// window.localStorage), para poder probarlas.

import { reportsAdapter } from "@/lib/acta/nube";
import { mergeAgenda, isBlankAgenda } from "@/lib/agenda/fusion";
import type { AgendaData } from "@/lib/agenda/tipos";
import { parseAgenda, salvageAgenda, serializeAgenda, STORAGE_KEY as AGENDA_STORAGE_KEY } from "@/lib/agenda/almacen";
import { CUADROS_STORAGE_KEY, MAX_CUADROS, readStore, serializeStore, type CuadroStore } from "@/lib/cuadro/almacen";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { isExampleDossier } from "@/lib/documentos/huella";
import type { Dossier } from "@/lib/documentos/tipos";
import { readBackupPhotos, type BackupPhoto } from "@/lib/fotos/copia";
import { readBackupVersions, type BackupVersion } from "./versiones";
import { HISTORY_STORAGE_KEY, mergeHistory, parseHistory } from "@/lib/historial/historial";
import { isoAt } from "@/lib/nube/fusion";
import type { ListAdapter } from "@/lib/nube/listas";
import { workOrdersAdapter } from "@/lib/partes/nube";
import { drawingsBackup } from "@/lib/planos/dibujo/copia";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { OBRA_DOSSIERS_KEY, parseObraDossiers, serializeObraDossiers } from "@/lib/obras/memorias";
import { restoreTariffText, TARIFF_STORAGE_KEY } from "@/lib/presupuesto/tarifa";

export const BACKUP_KIND = "instalacalc-copia";
export const BACKUP_VERSION = 1;

/** Cada parte del trabajo que va en la copia. */
export type BackupPart = "presupuestos" | "partes" | "actas" | "agenda" | "cuadros" | "planos" | "calculos" | "tarifa" | "memoria" | "obras";

/** Orden en que se enseñan y se cargan. */
export const BACKUP_PARTS: ReadonlyArray<BackupPart> = ["presupuestos", "partes", "actas", "agenda", "cuadros", "planos", "calculos", "tarifa", "memoria", "obras"];

/** Clave de cada parte en el almacenamiento del navegador. */
export const BACKUP_KEYS: Readonly<Record<BackupPart, string>> = {
  presupuestos: savedBudgetsAdapter.storageKey,
  partes: workOrdersAdapter.storageKey,
  actas: reportsAdapter.storageKey,
  agenda: AGENDA_STORAGE_KEY,
  cuadros: CUADROS_STORAGE_KEY,
  planos: drawingsBackup.storageKey,
  calculos: HISTORY_STORAGE_KEY,
  tarifa: TARIFF_STORAGE_KEY,
  memoria: DOSSIER_DRAFT_KEY,
  obras: OBRA_DOSSIERS_KEY,
};

export interface BackupFile {
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  /** Fecha ISO en que se hizo. */
  createdAt: string;
  /** El texto guardado de cada parte, tal cual. */
  data: Partial<Record<BackupPart, string>>;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "getItem" | "setItem">;

function get(storage: ReadStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** Lo que hay guardado, contado para enseñarlo («3 presupuestos, 1 acta...»). */
export type BackupSummary = Record<BackupPart, number>;

function cuadrosIn(raw: string | null): CuadroStore | null {
  if (!raw) return null;
  const read = readStore(raw, null, new Date(0));
  return read.problem === "ilegible" ? null : read.store;
}

/** ¿El expediente tiene trabajo de verdad? (Ni en blanco ni uno de los ejemplos.) */
export function isRealDossier(dossier: Dossier): boolean {
  if (isExampleDossier(dossier)) return false;
  return [dossier.holder.name, dossier.holder.idNumber, dossier.site.address, dossier.site.postalCode].some((value) => value.trim() !== "");
}

/** La agenda guardada; si una ficha está mal, las demás. `null` si no se salva ninguna. */
function readableAgenda(raw: string): AgendaData | null {
  const parsed = parseAgenda(raw);
  return parsed.ok ? parsed.data : (salvageAgenda(raw)?.data ?? null);
}

/** Cuántas cosas trae la copia que no se entienden (se saltan al cargarla). Solo salen las partes en las que falta algo. */
export function unreadableIn(backup: BackupFile): Partial<Record<BackupPart, number>> {
  const missing: Partial<Record<BackupPart, number>> = {};
  const listed = (raw: string): number => {
    try {
      const value: unknown = JSON.parse(raw);
      return Array.isArray(value) ? value.length : 0;
    } catch {
      return 0;
    }
  };
  const { presupuestos, partes, actas, planos, agenda, memoria } = backup.data;
  if (presupuestos) missing.presupuestos = listed(presupuestos) - savedBudgetsAdapter.parseList(presupuestos).length;
  if (partes) missing.partes = listed(partes) - workOrdersAdapter.parseList(partes).length;
  if (actas) missing.actas = listed(actas) - reportsAdapter.parseList(actas).length;
  if (planos) missing.planos = listed(planos) - drawingsBackup.parseList(planos).length;
  if (agenda && !parseAgenda(agenda).ok) missing.agenda = salvageAgenda(agenda)?.lost ?? 1;
  if (memoria && !parseDossier(memoria)) missing.memoria = 1;
  for (const part of BACKUP_PARTS) if (!missing[part] || missing[part] < 0) delete missing[part];
  return missing;
}

/** Cuánto hay de cada cosa en un almacenamiento (o en una copia). */
export function summarize(read: (part: BackupPart) => string | null): BackupSummary {
  const agenda = read("agenda");
  const parsedAgenda = agenda ? readableAgenda(agenda) : null;
  const tariff = read("tarifa");
  let tariffCount = 0;
  if (tariff) {
    try {
      const parsed = JSON.parse(tariff) as { prices?: unknown; catalog?: { items?: unknown } } | null;
      tariffCount = Object.keys(parsed?.prices && typeof parsed.prices === "object" ? parsed.prices : {}).length + (Array.isArray(parsed?.catalog?.items) ? parsed.catalog.items.length : 0);
    } catch {
      tariffCount = 0;
    }
  }
  const dossier = read("memoria");
  const parsedDossier = dossier ? parseDossier(dossier) : null;
  return {
    presupuestos: savedBudgetsAdapter.parseList(read("presupuestos")).length,
    partes: workOrdersAdapter.parseList(read("partes")).length,
    actas: reportsAdapter.parseList(read("actas")).length,
    agenda: parsedAgenda ? parsedAgenda.clients.length + parsedAgenda.appointments.length : 0,
    cuadros: cuadrosIn(read("cuadros"))?.items.length ?? 0,
    planos: drawingsBackup.parseList(read("planos")).length,
    calculos: parseHistory(read("calculos")).length,
    tarifa: tariffCount,
    memoria: parsedDossier && isRealDossier(parsedDossier) ? 1 : 0,
    obras: parseObraDossiers(read("obras")).length,
  };
}

/** Lo que hay guardado en este dispositivo. */
export function summarizeStorage(storage: ReadStorage): BackupSummary {
  return summarize((part) => get(storage, BACKUP_KEYS[part]));
}

/** ¿Hay algo que merezca una copia? */
export function hasWork(summary: BackupSummary): boolean {
  return BACKUP_PARTS.some((part) => summary[part] > 0);
}

/** Hace la copia de todo lo que hay. */
export function buildBackup(storage: ReadStorage, now: Date): BackupFile {
  const data: Partial<Record<BackupPart, string>> = {};
  for (const part of BACKUP_PARTS) {
    const raw = get(storage, BACKUP_KEYS[part]);
    if (raw !== null) data[part] = raw;
  }
  return { kind: BACKUP_KIND, version: BACKUP_VERSION, createdAt: now.toISOString(), data };
}

/** Nombre del archivo: instalacalc-copia-2026-12-22.json */
export function backupFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `instalacalc-copia-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export type ReadBackupResult = { ok: true; backup: BackupFile; photos: BackupPhoto[]; versions: BackupVersion[] } | { ok: false; error: string };

/** Lee un archivo de copia. */
export function readBackup(text: string): ReadBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ese archivo no es una copia de InstalaCalc (no se puede leer)." };
  }
  if (!parsed || typeof parsed !== "object" || (parsed as { kind?: unknown }).kind !== BACKUP_KIND) {
    return { ok: false, error: "Ese archivo no es una copia de todo lo guardado en InstalaCalc. Si es la copia de la agenda o de un expediente, cárgala en la Agenda o en Memorias." };
  }
  const { version, createdAt, data, photos, versions } = parsed as { version?: unknown; createdAt?: unknown; data?: unknown; photos?: unknown; versions?: unknown };
  if (typeof version !== "number" || version > BACKUP_VERSION) {
    return { ok: false, error: "Esta copia es de una versión más nueva de InstalaCalc. Recarga la página y vuelve a probar." };
  }
  const clean: Partial<Record<BackupPart, string>> = {};
  if (data && typeof data === "object") {
    for (const part of BACKUP_PARTS) {
      const value = (data as Record<string, unknown>)[part];
      if (typeof value === "string") clean[part] = value;
    }
  }
  return { ok: true, backup: { kind: BACKUP_KIND, version: BACKUP_VERSION, createdAt: typeof createdAt === "string" ? createdAt : "", data: clean }, photos: readBackupPhotos(photos), versions: readBackupVersions(versions) };
}

/** Lo que ha pasado con cada parte al cargar la copia. */
export interface PartResult {
  /** Nuevos en este dispositivo. */
  added: number;
  /** Ya estaban, pero la copia tenía una versión más reciente. */
  updated: number;
  /** No han cabido (los cuadros tienen un máximo por dispositivo). */
  skipped: number;
  /** No se ha podido guardar (dispositivo lleno o bloqueado). */
  failed: boolean;
}

export interface RestoreReport {
  parts: Partial<Record<BackupPart, PartResult>>;
  /** Expediente de Memorias de la copia que no se ha cargado porque aquí hay otro empezado. */
  otherDossier: Dossier | null;
}

const none = (): PartResult => ({ added: 0, updated: 0, skipped: 0, failed: false });

function write(storage: WriteStorage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** Lo que hace falta saber de una lista para juntarla con la de la copia. */
type MergeAdapter<T> = Pick<ListAdapter<T>, "storageKey" | "parseList" | "id" | "at">;

/**
 * Junta dos listas por id: vale la versión más reciente. Nada de lo que hay
 * aquí se quita ni se queda nada de la copia fuera. Más recientes primero, como
 * las guardan las herramientas.
 */
export function mergeList<T>(adapter: MergeAdapter<T>, local: ReadonlyArray<T>, incoming: ReadonlyArray<T>): { list: T[]; result: PartResult } {
  const result = none();
  const byId = new Map(local.map((item) => [adapter.id(item), item]));
  for (const item of incoming) {
    const id = adapter.id(item);
    const mine = byId.get(id);
    if (mine === undefined) {
      byId.set(id, item);
      result.added += 1;
    } else if (isoAt(adapter.at(item)) > isoAt(adapter.at(mine))) {
      byId.set(id, item);
      result.updated += 1;
    }
  }
  const newestFirst = (a: T, b: T) => (isoAt(adapter.at(a)) < isoAt(adapter.at(b)) ? 1 : isoAt(adapter.at(a)) > isoAt(adapter.at(b)) ? -1 : 0);
  return { list: [...byId.values()].sort(newestFirst), result };
}

function restoreList<T>(storage: WriteStorage, adapter: MergeAdapter<T>, raw: string): PartResult {
  const incoming = adapter.parseList(raw);
  const { list, result } = mergeList(adapter, adapter.parseList(get(storage, adapter.storageKey)), incoming);
  if (result.added + result.updated === 0) return result;
  return write(storage, adapter.storageKey, JSON.stringify(list)) ? result : { ...none(), failed: true };
}

function restoreAgenda(storage: WriteStorage, raw: string): PartResult {
  const incoming = readableAgenda(raw);
  if (!incoming) return none();
  const localRaw = get(storage, AGENDA_STORAGE_KEY);
  const local = localRaw ? parseAgenda(localRaw) : null;
  const result = none();
  let next = incoming;
  if (local?.ok && !isBlankAgenda(local.data)) {
    // Si una ficha está en los dos sitios, vale la de este dispositivo
    next = mergeAgenda(null, incoming, local.data);
    const known = new Set([...local.data.clients, ...local.data.installations, ...local.data.appointments].map((item) => item.id));
    result.added = [...next.clients, ...next.appointments].filter((item) => !known.has(item.id)).length;
    if (next.clients.length + next.installations.length + next.appointments.length === local.data.clients.length + local.data.installations.length + local.data.appointments.length) return none();
  } else {
    if (local !== null && !local.ok && localRaw) {
      // Lo de aquí no se entiende: no se pisa
      return { ...none(), skipped: incoming.clients.length + incoming.appointments.length };
    }
    result.added = incoming.clients.length + incoming.appointments.length;
    if (isBlankAgenda(incoming)) return none();
  }
  return write(storage, AGENDA_STORAGE_KEY, serializeAgenda(next)) ? result : { ...none(), failed: true };
}

/** Memorias de cada obra: por obra, vale la más reciente; nunca se quita ninguna de aquí. */
function restoreObraDossiers(storage: WriteStorage, raw: string): PartResult {
  const result = none();
  let list = parseObraDossiers(get(storage, OBRA_DOSSIERS_KEY));
  for (const entry of parseObraDossiers(raw)) {
    const mine = list.find((item) => item.installationId === entry.installationId);
    if (!mine) result.added += 1;
    else if (isoAt(entry.at) > isoAt(mine.at)) result.updated += 1;
    else continue;
    list = mine ? list.map((item) => (item.installationId === entry.installationId ? entry : item)) : [...list, entry];
  }
  if (result.added + result.updated === 0) return result;
  return write(storage, OBRA_DOSSIERS_KEY, serializeObraDossiers(list)) ? result : { ...none(), failed: true };
}

function sameDesign(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Cuadros: los números (c1, c2...) se repiten entre dispositivos, así que no
 * sirven para saber si es el mismo. Si aquí no hay ninguno guardado, se cargan
 * tal cual; si los hay, se añaden los de la copia que no estén ya iguales.
 */
function restoreCuadros(storage: WriteStorage, raw: string, now: Date): PartResult {
  const incoming = cuadrosIn(raw);
  if (!incoming) return none();
  const localRaw = get(storage, CUADROS_STORAGE_KEY);
  const result = none();
  if (localRaw === null) {
    const text = serializeStore(incoming);
    if (text === null) return none();
    result.added = incoming.items.length;
    return write(storage, CUADROS_STORAGE_KEY, text) ? result : { ...none(), failed: true };
  }
  const local = readStore(localRaw, null, now);
  if (local.problem === "ilegible") return { ...none(), skipped: incoming.items.length };
  const items = [...local.store.items];
  let highest = items.reduce((max, item) => Math.max(max, Number(item.id.slice(1)) || 0), 0);
  for (const item of incoming.items) {
    if (items.some((mine) => mine.name === item.name && sameDesign(mine.design, item.design))) continue;
    if (items.length >= MAX_CUADROS) {
      result.skipped += 1;
      continue;
    }
    highest += 1;
    items.push({ ...item, id: `c${highest}` });
    result.added += 1;
  }
  if (result.added === 0) return result;
  const text = serializeStore({ ...local.store, items });
  if (text === null) return { ...none(), skipped: result.added + result.skipped };
  return write(storage, CUADROS_STORAGE_KEY, text) ? result : { ...none(), failed: true };
}

function restoreHistory(storage: WriteStorage, raw: string): PartResult {
  const local = parseHistory(get(storage, HISTORY_STORAGE_KEY));
  const merged = mergeHistory(local, parseHistory(raw));
  const known = new Set(local.map((entry) => entry.id));
  const result = { ...none(), added: merged.filter((entry) => !known.has(entry.id)).length };
  if (JSON.stringify(merged) === JSON.stringify(local)) return none();
  return write(storage, HISTORY_STORAGE_KEY, JSON.stringify(merged)) ? result : { ...none(), failed: true };
}

function restoreTariff(storage: WriteStorage, raw: string): PartResult {
  const text = restoreTariffText(get(storage, TARIFF_STORAGE_KEY), raw);
  if (text === null) return none();
  return write(storage, TARIFF_STORAGE_KEY, text) ? { ...none(), added: 1 } : { ...none(), failed: true };
}

function restoreDossier(storage: WriteStorage, raw: string): { result: PartResult; other: Dossier | null } {
  const incoming = parseDossier(raw);
  if (!incoming || !isRealDossier(incoming)) return { result: none(), other: null };
  const localRaw = get(storage, DOSSIER_DRAFT_KEY);
  const local = localRaw ? parseDossier(localRaw) : null;
  if (local && isRealDossier(local)) {
    if (JSON.stringify(local) === JSON.stringify(incoming)) return { result: none(), other: null };
    return { result: { ...none(), skipped: 1 }, other: incoming };
  }
  if (localRaw && !local) return { result: { ...none(), skipped: 1 }, other: incoming };
  return write(storage, DOSSIER_DRAFT_KEY, JSON.stringify(incoming)) ? { result: { ...none(), added: 1 }, other: null } : { result: { ...none(), failed: true }, other: incoming };
}

/** Carga la copia en este dispositivo, sumándola a lo que hay. */
export function restoreBackup(storage: WriteStorage, backup: BackupFile, now: Date): RestoreReport {
  const parts: Partial<Record<BackupPart, PartResult>> = {};
  let otherDossier: Dossier | null = null;
  for (const part of BACKUP_PARTS) {
    const raw = backup.data[part];
    if (raw === undefined) continue;
    switch (part) {
      case "presupuestos":
        parts[part] = restoreList(storage, savedBudgetsAdapter, raw);
        break;
      case "partes":
        parts[part] = restoreList(storage, workOrdersAdapter, raw);
        break;
      case "actas":
        parts[part] = restoreList(storage, reportsAdapter, raw);
        break;
      case "agenda":
        parts[part] = restoreAgenda(storage, raw);
        break;
      case "cuadros":
        parts[part] = restoreCuadros(storage, raw, now);
        break;
      case "planos":
        parts[part] = restoreList(storage, drawingsBackup, raw);
        break;
      case "calculos":
        parts[part] = restoreHistory(storage, raw);
        break;
      case "tarifa":
        parts[part] = restoreTariff(storage, raw);
        break;
      case "memoria": {
        const { result, other } = restoreDossier(storage, raw);
        parts[part] = result;
        otherDossier = other;
        break;
      }
      case "obras":
        parts[part] = restoreObraDossiers(storage, raw);
        break;
    }
  }
  return { parts, otherDossier };
}
