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
