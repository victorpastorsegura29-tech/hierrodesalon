"use client";

import { useSyncExternalStore } from "react";

// Modo obra: contraste alto para el sol, letra y botones más grandes y, en
// pantallas táctiles, un teclado numérico grande propio en las calculadoras.
// Se guarda en el dispositivo y se aplica antes de pintar (theme-script.tsx)
// con el atributo <html data-obra>.

export const OBRA_STORAGE_KEY = "modo-obra";

function subscribe(callback: () => void): () => void {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-obra"] });
  return () => observer.disconnect();
}

function isOn(): boolean {
  return document.documentElement.hasAttribute("data-obra");
}

/** `true` con el modo obra puesto. En el servidor, siempre `false`. */
export function useObraMode(): boolean {
  return useSyncExternalStore(subscribe, isOn, () => false);
}

export function setObraMode(on: boolean): void {
  const root = document.documentElement;
  if (on) root.setAttribute("data-obra", "");
  else root.removeAttribute("data-obra");
  try {
    if (on) localStorage.setItem(OBRA_STORAGE_KEY, "1");
    else localStorage.removeItem(OBRA_STORAGE_KEY);
  } catch {
    // Sin almacenamiento: vale para esta visita
  }
}

const COARSE = "(pointer: coarse)";

function subscribeCoarse(callback: () => void): () => void {
  const media = window.matchMedia(COARSE);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

/** `true` en pantallas táctiles (móvil, tableta): ahí se usa el teclado propio. */
export function useTouchScreen(): boolean {
  return useSyncExternalStore(subscribeCoarse, () => window.matchMedia(COARSE).matches, () => false);
}
