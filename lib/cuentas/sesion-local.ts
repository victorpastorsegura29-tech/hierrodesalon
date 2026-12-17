// Saber si hay alguien dentro SIN cargar la librería de Supabase (pesa y no
// hace falta en las calculadoras). Supabase guarda la sesión en localStorage
// con la clave `sb-<proyecto>-auth-token`; basta con mirar si existe.

import { supabaseConfig } from "@/config/cuentas";

const projectRef = new URL(supabaseConfig.url).hostname.split(".")[0];

/** Clave de localStorage donde Supabase guarda la sesión. */
export const SESSION_STORAGE_KEY = `sb-${projectRef}-auth-token`;

/** Aviso dentro de la misma pestaña al entrar o salir (el evento `storage` solo llega a las otras). */
export const SESSION_CHANGE_EVENT = "instalacalc:sesion";

/** true si hay una sesión guardada en este navegador. */
export function hasStoredSession(): boolean {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Avisa a la cabecera de que ha cambiado la sesión. */
export function notifySessionChange(): void {
  window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
}

/** Quién ha entrado en este navegador, leído de la sesión guardada (sin cargar Supabase). */
export function storedUser(): { id: string; email: string } | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const user = (JSON.parse(raw) as { user?: { id?: unknown; email?: unknown } } | null)?.user;
    if (!user || typeof user.id !== "string" || user.id === "") return null;
    return { id: user.id, email: typeof user.email === "string" ? user.email : "" };
  } catch {
    return null;
  }
}
