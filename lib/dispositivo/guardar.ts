// Guardar en el dispositivo (localStorage) sabiendo por qué falla, si falla.
//
// Hay dos motivos con arreglo distinto: el navegador no deja guardar nada
// (algunos modos privados o el almacenamiento desactivado) o no le queda sitio
// (muchas actas o partes firmados: las firmas y los logos son imágenes).

import { persistQuietly } from "./persistir";

/** Lo que ha pasado al guardar: `null` si se ha guardado. */
export type LocalSaveProblem = "lleno" | "bloqueado";

/** Guarda `value` en `key`. Devuelve `null` si ha ido bien o el motivo del fallo. */
export function saveLocal(key: string, value: string): LocalSaveProblem | null {
  try {
    window.localStorage.setItem(key, value);
    // Con trabajo guardado, se pide al navegador que no lo borre por su cuenta
    persistQuietly();
    return null;
  } catch (error) {
    return isQuotaError(error) ? "lleno" : "bloqueado";
  }
}

/** El navegador no tiene más sitio (cada navegador lo dice a su manera). */
export function isQuotaError(error: unknown): boolean {
  if (typeof DOMException === "undefined" || !(error instanceof DOMException)) return false;
  return error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED" || error.code === 22 || error.code === 1014;
}
