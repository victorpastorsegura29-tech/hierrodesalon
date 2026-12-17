// Junta la agenda de este dispositivo con la de la cuenta cuando las dos han
// cambiado por separado (se apuntó una cita en el móvil y un cliente en el
// ordenador). Se compara cada una con la última versión que tenían en común
// (`base`) para saber qué cambió cada dispositivo, y se quedan los dos cambios.
//
// Reglas:
//  · Lo que solo cambió un dispositivo, se queda como lo dejó.
//  · Si los dos cambiaron la misma ficha, se mira dato a dato; si es el mismo
//    dato, vale el de este dispositivo.
//  · Si uno borró algo que el otro cambió, se conserva (mejor de más que perder
//    un dato).
//  · Sin versión común (primera vez en un dispositivo que ya tenía agenda), se
//    suman las dos y, si una ficha está en ambas, vale la de la cuenta.
//
// Funciones puras: no tocan nada de lo que reciben.

import type { AgendaData, Appointment, Client, Inspection, Installation } from "./tipos";

/** ¿Son iguales dos valores sacados de JSON? (No depende del orden de las claves.) */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  if (keys.length !== Object.keys(right).filter((key) => right[key] !== undefined).length) return false;
  return keys.every((key) => sameValue(left[key], right[key]));
}

/** ¿La agenda no tiene nada apuntado? (Los ajustes no cuentan.) */
export function isBlankAgenda(data: AgendaData): boolean {
  return data.clients.length === 0 && data.installations.length === 0 && data.appointments.length === 0;
}

type WithId = { id: string };

/** Dato a dato: lo que cambió este dispositivo vale; lo demás, como esté en la cuenta. */
function mergeFields<T extends object>(base: T, local: T, remote: T): T {
  const merged: Record<string, unknown> = { ...(remote as Record<string, unknown>) };
  const source = { base: base as Record<string, unknown>, local: local as Record<string, unknown> };
  for (const key of new Set([...Object.keys(source.base), ...Object.keys(source.local)])) {
    if (sameValue(source.local[key], source.base[key])) continue;
    if (key in source.local) merged[key] = source.local[key];
    else delete merged[key];
  }
  return merged as T;
}

/**
 * Junta dos listas de fichas con identificador. El orden: primero las de este
 * dispositivo como estaban, después las que solo tiene la cuenta.
 */
function mergeList<T extends WithId>(
  base: ReadonlyArray<T> | null,
  local: ReadonlyArray<T>,
  remote: ReadonlyArray<T>,
  mergeItem: (base: T, local: T, remote: T) => T,
): T[] {
  const inBase = new Map((base ?? []).map((item) => [item.id, item]));
  const inRemote = new Map(remote.map((item) => [item.id, item]));
  const merged: T[] = [];
  const seen = new Set<string>();

  for (const mine of local) {
    if (seen.has(mine.id)) continue;
    seen.add(mine.id);
    const before = inBase.get(mine.id);
    const theirs = inRemote.get(mine.id);
    if (theirs === undefined) {
      // No está en la cuenta: o es nueva de aquí, o la borraron allí. Si aquí se cambió, se conserva.
      if (before === undefined || !sameValue(mine, before)) merged.push(mine);
      continue;
    }
    if (before === undefined) merged.push(theirs);
    else if (sameValue(mine, before)) merged.push(theirs);
    else if (sameValue(theirs, before)) merged.push(mine);
    else merged.push(mergeItem(before, mine, theirs));
  }
  for (const theirs of remote) {
    if (seen.has(theirs.id)) continue;
    seen.add(theirs.id);
    const before = inBase.get(theirs.id);
    // No está aquí: o es nueva de la cuenta, o se borró aquí. Si allí se cambió, se conserva.
    if (before === undefined || !sameValue(theirs, before)) merged.push(theirs);
  }
  return merged;
}

function mergeInstallation(base: Installation, local: Installation, remote: Installation): Installation {
  const merged = mergeFields(base, local, remote);
  // Las inspecciones se juntan una a una: apuntar una en cada dispositivo no pierde ninguna
  const inspections = mergeList<Inspection>(base.inspections, local.inspections, remote.inspections, mergeFields);
  return { ...merged, inspections };
}

/**
 * La agenda que resulta de juntar la de este dispositivo (`local`) con la de la
 * cuenta (`remote`). `base` es la última versión que las dos tenían en común;
 * null si nunca la hubo.
 */
export function mergeAgenda(base: AgendaData | null, local: AgendaData, remote: AgendaData): AgendaData {
  let clients = mergeList<Client>(base?.clients ?? null, local.clients, remote.clients, mergeFields);
  let installations = mergeList<Installation>(base?.installations ?? null, local.installations, remote.installations, mergeInstallation);
  const appointments = mergeList<Appointment>(base?.appointments ?? null, local.appointments, remote.appointments, mergeFields);

  // Una instalación que se conserva necesita a su cliente: si el otro
  // dispositivo lo borró, vuelve (se cambió algo suyo después de ese borrado).
  const clientIds = new Set(clients.map((client) => client.id));
  const lost = new Map<string, Client>();
  for (const client of [...remote.clients, ...local.clients]) lost.set(client.id, client);
  const restored: Client[] = [];
  installations = installations.filter((installation) => {
    if (clientIds.has(installation.clientId)) return true;
    const client = lost.get(installation.clientId);
    if (!client) return false;
    clientIds.add(client.id);
    restored.push(client);
    return true;
  });
  clients = [...clients, ...restored];

  // Las citas de un cliente o una instalación que ya no están se quedan sin ellos, como al borrarlos a mano
  const installationIds = new Set(installations.map((installation) => installation.id));
  const tidy = appointments.map((appointment) => {
    const clientId = appointment.clientId && clientIds.has(appointment.clientId) ? appointment.clientId : null;
    const installationId = appointment.installationId && installationIds.has(appointment.installationId) ? appointment.installationId : null;
    return clientId === appointment.clientId && installationId === appointment.installationId ? appointment : { ...appointment, clientId, installationId };
  });

  const settings = base ? mergeFields(base.settings, local.settings, remote.settings) : remote.settings;
  return { version: remote.version, clients, installations, appointments: tidy, settings };
}
