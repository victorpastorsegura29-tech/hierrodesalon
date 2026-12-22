"use client";

// Cuánto trabajo hay guardado en este dispositivo (presupuestos, partes...),
// al día aunque cambie en otra pestaña o al cargar una copia.

import { useSyncExternalStore } from "react";
import { summarizeStorage, type BackupSummary } from "@/lib/dispositivo/copia";

const listeners = new Set<() => void>();
let cached: BackupSummary | null = null;

function notify(): void {
  cached = null;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  // Al entrar en una página se vuelve a contar: otra página puede haber guardado algo
  if (listeners.size === 0) cached = null;
  listeners.add(listener);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", notify);
  };
}

function snapshot(): BackupSummary | null {
  if (cached) return cached;
  try {
    cached = summarizeStorage(window.localStorage);
  } catch {
    return null;
  }
  return cached;
}

const onServer = () => null;

/** Lo guardado en este dispositivo; null al pintar en el servidor o si el navegador no deja leerlo. */
export function useDeviceWork(): BackupSummary | null {
  return useSyncExternalStore(subscribe, snapshot, onServer);
}

/** Avisa de que ha cambiado lo guardado (por ejemplo, tras cargar una copia). */
export function refreshDeviceWork(): void {
  notify();
}
