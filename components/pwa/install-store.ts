"use client";

// Guarda el aviso de "instalar app" que da Chrome/Edge en Android y
// escritorio (evento beforeinstallprompt). Llega una sola vez al cargar,
// así que se recoge aquí y lo usa el botón cuando se pinta.

import { useSyncExternalStore } from "react";

/** Evento de Chrome todavía sin tipo oficial en TypeScript. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type InstallState =
  /** Aún no se sabe (servidor o primer pintado). */
  | "unknown"
  /** Ya se está usando como app instalada. */
  | "installed"
  /** El navegador deja instalarla con un botón. */
  | "available"
  /** iPhone/iPad: se instala a mano desde "Compartir". */
  | "ios"
  /** Otro navegador: se explica cómo hacerlo desde su menú. */
  | "manual";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/** Se llama una vez al arrancar (desde PwaProvider). */
export function listenForInstallPrompt(): () => void {
  const onPrompt = (event: Event) => {
    event.preventDefault(); // se enseña nuestro botón en vez del aviso del navegador
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  };
  const onInstalled = () => {
    deferredPrompt = null;
    installedNow = true;
    notify();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // Safari en iPhone usa esta propiedad propia.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  // Los iPad modernos se presentan como Mac, pero con pantalla táctil.
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function getSnapshot(): InstallState {
  if (installedNow || isStandalone()) return "installed";
  if (deferredPrompt) return "available";
  if (isIos()) return "ios";
  return "manual";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, getSnapshot, () => "unknown");
}

/** Abre el aviso de instalación del navegador. Devuelve true si se aceptó. */
export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  const prompt = deferredPrompt;
  deferredPrompt = null;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  notify();
  return outcome === "accepted";
}
