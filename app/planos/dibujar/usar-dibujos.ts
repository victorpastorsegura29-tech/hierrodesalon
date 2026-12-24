"use client";

// Los planos dibujados que hay guardados en este dispositivo.

import { useSyncExternalStore } from "react";
import { newId } from "@/lib/agenda/almacen";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { DRAWINGS_STORAGE_KEY, isBlank, parseDrawings, withDrawing, withoutDrawing } from "@/lib/planos/dibujo/guardar";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";

const NONE: PlanDrawing[] = [];
let known: { raw: string | null; list: PlanDrawing[] } = { raw: null, list: NONE };
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(DRAWINGS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function read(): PlanDrawing[] {
  const raw = readRaw();
  if (raw !== known.raw) known = { raw, list: parseDrawings(raw) };
  return known.list;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === DRAWINGS_STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(list: PlanDrawing[]): LocalSaveProblem | null {
  const problem = saveLocal(DRAWINGS_STORAGE_KEY, JSON.stringify(list));
  if (!problem) listeners.forEach((listener) => listener());
  return problem;
}

/** Los dibujos guardados, el más reciente primero. */
export const useDrawings = (): PlanDrawing[] => useSyncExternalStore(subscribe, read, () => NONE);

export const loadDrawing = (id: string): PlanDrawing | null => read().find((drawing) => drawing.id === id) ?? null;

/** Guarda un dibujo con la fecha de ahora. Devuelve por qué no se ha podido, o `null`. */
export const storeDrawing = (drawing: PlanDrawing): LocalSaveProblem | null => write(withDrawing(read(), { ...drawing, updatedAt: new Date().toISOString() }));

export const deleteDrawing = (id: string): LocalSaveProblem | null => write(withoutDrawing(read(), id));

/** Los que se abrieron y se dejaron en blanco no se quedan en la lista. `open`: el que se tiene delante. */
export function forgetBlanks(open: string | null): void {
  const list = read();
  const kept = list.filter((drawing) => drawing.id === open || !isBlank(drawing));
  if (kept.length < list.length) write(kept);
}

export const newDrawingId = (): string => newId("plano");

/** «Mi plano», «Mi plano 2»...: el primero que no esté cogido. */
export function freeDrawingName(base = "Mi plano"): string {
  const taken = new Set(read().map((drawing) => drawing.name.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let number = 2; ; number++) if (!taken.has(`${base} ${number}`.toLowerCase())) return `${base} ${number}`;
}
