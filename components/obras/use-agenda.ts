"use client";

// La agenda del dispositivo para las herramientas que no son /agenda
// (Memorias, Presupuesto, la ficha de obra): se lee al pintar, se entera de
// los cambios hechos en otra pestaña o al ponerse de acuerdo con la cuenta, y
// se puede escribir. Con Pro, lo escrito se manda también a la cuenta.

import { useSyncExternalStore } from "react";
import { loadAgenda, saveAgenda, STORAGE_KEY } from "@/lib/agenda/almacen";
import { todayIso } from "@/lib/agenda/fechas";
import { AGENDA_SYNC_EVENT, syncAgenda } from "@/lib/agenda/nube";
import { syncReminders } from "@/lib/agenda/recordatorios";
import type { AgendaData } from "@/lib/agenda/tipos";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import type { AccountInfo } from "@/lib/nube/api";
import { persistQuietly } from "@/lib/dispositivo/persistir";

/** Aviso de que esta pestaña ha cambiado la agenda. */
const LOCAL_EVENT = "instalacalc:agenda:local";

let cache: { raw: string | null; data: AgendaData; error: string | null } | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function snapshot(): { data: AgendaData; error: string | null } {
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache;
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  const loaded = loadAgenda(storage);
  cache = { raw, data: loaded.data, error: loaded.error };
  return cache;
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(LOCAL_EVENT, listener);
  window.addEventListener(AGENDA_SYNC_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(LOCAL_EVENT, listener);
    window.removeEventListener(AGENDA_SYNC_EVENT, listener);
  };
}

const serverSnapshot = () => null;

/**
 * La agenda guardada en este dispositivo; `null` mientras la página no está
 * en el navegador. Si estaba dañada, `error` lo dice y no se debe escribir
 * encima (se perdería lo que se pudiera recuperar).
 */
export function useAgenda(): { data: AgendaData; error: string | null } | null {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Lee la agenda ahora mismo (fuera de React). */
export function currentAgenda(): { data: AgendaData; error: string | null } {
  return snapshot();
}

/** Guarda la agenda en el dispositivo. Devuelve false si el navegador no deja. */
export function writeAgenda(data: AgendaData): boolean {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  const ok = saveAgenda(storage, data);
  if (ok) persistQuietly();
  window.dispatchEvent(new Event(LOCAL_EVENT));
  return ok;
}

/**
 * Con Pro, manda a la cuenta lo que se acaba de apuntar (y pone al día los
 * avisos por correo). Sin Pro, o sin conexión, no hace nada: la agenda se
 * pone de acuerdo con la cuenta la próxima vez que se abra.
 */
export async function pushAgendaToAccount(account: AccountInfo | null): Promise<void> {
  if (!account || !canStoreInAccount("agenda", account)) return;
  try {
    const outcome = await syncAgenda({ canStore: true });
    if (outcome.status !== "synced" && outcome.status !== "local" && outcome.status !== "size") return;
    const local = loadAgenda(window.localStorage);
    if (local.error === null) await syncReminders({ data: local.data, today: todayIso(), canSend: true });
  } catch {
    // Se intentará al abrir la agenda
  }
}
