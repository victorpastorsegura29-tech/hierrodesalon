// Guardado de la agenda en el navegador del dispositivo, con copia de seguridad
// en un archivo. Con Pro se guarda además en la cuenta (lib/agenda/nube.ts),
// pero la de este dispositivo sigue siendo la que usa la página.

import type { z } from "zod";
import { agendaSchema, AGENDA_VERSION, appointmentSchema, clientSchema, emptyAgenda, installationSchema, settingsSchema, type AgendaData } from "./tipos";

export const STORAGE_KEY = "instalacalc:agenda:v1";
/** Copia tal cual de una agenda que no se pudo leer entera, para no perderla al guardar encima. */
export const DAMAGED_COPY_KEY = "instalacalc:agenda:danada:v1";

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
  return { ok: true, data: withoutBrokenLinks(parsed.data) };
}

/** Quita referencias rotas (una instalación cuyo cliente ya no existe). */
function withoutBrokenLinks(data: AgendaData): AgendaData {
  const clientIds = new Set(data.clients.map((client) => client.id));
  const installations = data.installations.filter((installation) => clientIds.has(installation.clientId));
  const installationIds = new Set(installations.map((installation) => installation.id));
  const appointments = data.appointments.map((appointment) => ({
    ...appointment,
    clientId: appointment.clientId && clientIds.has(appointment.clientId) ? appointment.clientId : null,
    installationId: appointment.installationId && installationIds.has(appointment.installationId) ? appointment.installationId : null,
  }));
  return { ...data, installations, appointments };
}

/**
 * Lee una agenda ficha a ficha: las que están bien y cuántas no se han
 * podido leer. `null` si no se salva ninguna.
 */
export function salvageAgenda(text: string): { data: AgendaData; lost: number } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  if (source.version !== AGENDA_VERSION) return null;
  const valid = <T>(schema: z.ZodType<T>, list: unknown): T[] =>
    (Array.isArray(list) ? list : []).flatMap((item) => {
      const parsed = schema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
  const settings = settingsSchema.safeParse(source.settings);
  const data = withoutBrokenLinks({
    ...emptyAgenda(),
    clients: valid(clientSchema, source.clients),
    installations: valid(installationSchema, source.installations),
    appointments: valid(appointmentSchema, source.appointments),
    ...(settings.success ? { settings: settings.data } : {}),
  });
  if (data.clients.length + data.appointments.length === 0) return null;
  const lost = (["clients", "installations", "appointments"] as const).reduce((sum, key) => {
    const list = source[key];
    return sum + (Array.isArray(list) ? list.length : 0) - data[key].length;
  }, 0);
  return { data, lost };
}

export function serializeAgenda(data: AgendaData): string {
  return JSON.stringify(data, null, 2);
}

/** Carga la agenda del navegador; si no hay, una vacía, y si está dañada, lo que se pueda salvar. */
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
  if (result.ok) return { data: result.data, error: null };
  const salvaged = salvageAgenda(text);
  return salvaged
    ? { data: salvaged.data, error: "Una parte de la agenda guardada estaba dañada. Se ha recuperado el resto: revisa que no falte nada." }
    : { data: emptyAgenda(), error: "La agenda guardada estaba dañada y no se ha podido leer." };
}

/** Guarda la agenda. Devuelve false si el navegador no lo permite. */
export function saveAgenda(storage: Pick<Storage, "setItem"> & Partial<Pick<Storage, "getItem">> | null, data: AgendaData): boolean {
  if (!storage) return false;
  try {
    keepDamagedCopy(storage);
    storage.setItem(STORAGE_KEY, serializeAgenda(data));
    return true;
  } catch {
    return false;
  }
}

/** Si lo que hay guardado no se puede leer entero, lo aparta antes de escribir encima. */
function keepDamagedCopy(storage: Pick<Storage, "setItem"> & Partial<Pick<Storage, "getItem">>): void {
  try {
    const current = storage.getItem?.(STORAGE_KEY);
    if (current && !parseAgenda(current).ok) storage.setItem(DAMAGED_COPY_KEY, current);
  } catch {
    // Sin sitio para la copia: se guarda la agenda igualmente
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
