// Guardado de la agenda en el navegador del dispositivo, con copia de seguridad
// en un archivo. Con Pro se guarda además en la cuenta (lib/agenda/nube.ts),
// pero la de este dispositivo sigue siendo la que usa la página.

import { agendaSchema, emptyAgenda, type AgendaData } from "./tipos";

export const STORAGE_KEY = "instalacalc:agenda:v1";

export type ParseResult = { ok: true; data: AgendaData } | { ok: false; error: string };

/** Lee y valida una agenda guardada (texto JSON). */
export function parseAgenda(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "El archivo no es una copia de la agenda (no se puede leer)." };
  }
  return parseAgendaValue(raw);
}

/** Valida una agenda ya leída (de un archivo o de la cuenta). */
export function parseAgendaValue(raw: unknown): ParseResult {
  const parsed = agendaSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "El archivo no es una copia válida de la agenda de InstalaCalc." };
  }
  // Quita referencias rotas (una instalación cuyo cliente ya no existe).
  const data = parsed.data;
  const clientIds = new Set(data.clients.map((client) => client.id));
  const installations = data.installations.filter((installation) => clientIds.has(installation.clientId));
  const installationIds = new Set(installations.map((installation) => installation.id));
  const appointments = data.appointments.map((appointment) => ({
    ...appointment,
    clientId: appointment.clientId && clientIds.has(appointment.clientId) ? appointment.clientId : null,
    installationId: appointment.installationId && installationIds.has(appointment.installationId) ? appointment.installationId : null,
  }));
  return { ok: true, data: { ...data, installations, appointments } };
}

export function serializeAgenda(data: AgendaData): string {
  return JSON.stringify(data, null, 2);
}

/** Carga la agenda del navegador; si no hay o está rota, una vacía. */
export function loadAgenda(storage: Pick<Storage, "getItem"> | null): { data: AgendaData; error: string | null } {
  if (!storage) return { data: emptyAgenda(), error: null };
  let text: string | null = null;
  try {
    text = storage.getItem(STORAGE_KEY);
  } catch {
    return { data: emptyAgenda(), error: "El navegador no deja guardar datos (¿modo privado?)." };
  }
  if (!text) return { data: emptyAgenda(), error: null };
  const result = parseAgenda(text);
  return result.ok ? { data: result.data, error: null } : { data: emptyAgenda(), error: "La agenda guardada estaba dañada y no se ha podido leer." };
}

/** Guarda la agenda. Devuelve false si el navegador no lo permite. */
export function saveAgenda(storage: Pick<Storage, "setItem"> | null, data: AgendaData): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, serializeAgenda(data));
    return true;
  } catch {
    return false;
  }
}

/** Identificador corto y único para clientes, instalaciones y citas. */
export function newId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}
