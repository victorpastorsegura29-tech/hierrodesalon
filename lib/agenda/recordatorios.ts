// Avisos de la agenda por correo (Pro). La web calcula qué hay que avisar y
// qué día, con las mismas fechas que enseña la agenda, y deja la lista en la
// cuenta; cada mañana el servidor manda los que tocan
// (supabase/migrations/0006_avisos_por_correo.sql y functions/api/avisos/enviar.ts).
//
// Qué se avisa:
//  · La inspección periódica de cada instalación: con la antelación elegida en
//    los ajustes de la agenda y otra vez 15 días antes.
//  · El fin del plazo para corregir defectos (inspección condicionada): 30 y 7
//    días antes.
// Si la fecha de un aviso ya ha pasado cuando se activan, se manda en el
// siguiente envío. De lo ya vencido no se avisa: eso se ve en la agenda.

import { storedUser } from "@/lib/cuentas/sesion-local";
import { CloudError, cloud, type CloudApi, type ReminderItem } from "@/lib/nube/api";
import { addDays, addMonths, longDate } from "./fechas";
import { periodicInspection } from "./inspecciones";
import type { AgendaData } from "./tipos";

/** Segundo aviso de una inspección: días antes de que venza. */
export const INSPECTION_LAST_NOTICE_DAYS = 15;
/** Avisos del plazo para corregir defectos: días antes de que termine. */
export const FIX_NOTICE_DAYS = [30, 7] as const;
/** La cuenta admite hasta 1000 avisos pendientes; se mandan los más cercanos. */
export const MAX_REMINDERS = 1000;

const SAFE_ID = /^[A-Za-z0-9_.-]{1,60}$/;

/** Identificador que cabe en la clave de un aviso: el de la ficha si vale; si no, un resumen suyo. */
function keyPart(id: string): string {
  if (SAFE_ID.test(id)) return id;
  // FNV-1a de 32 bits: basta para distinguir las fichas de una misma agenda
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `h${(hash >>> 0).toString(16)}${id.length.toString(16)}`;
}

const later = (a: string, b: string): string => (a > b ? a : b);

/**
 * Qué avisos de una serie quedan y qué día se mandan, con su número. Los que
 * ya deberían haber salido se juntan en el último de ellos: nunca van dos el
 * mismo día, y el segundo no se pierde por abrir la agenda el día que le toca.
 */
function noticesFrom(days: ReadonlyArray<string>, today: string): Array<{ number: number; sendOn: string }> {
  const reached = days.filter((day) => day <= today).length;
  return days.map((day, index) => ({ number: index + 1, sendOn: later(day, today) })).slice(Math.max(0, reached - 1));
}

/** Quita saltos de línea y espacios repetidos, y recorta. */
function oneLine(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/**
 * Los avisos por correo que salen de la agenda, del más cercano al más lejano.
 * Lista vacía si los avisos por correo no están activados.
 */
export function buildReminders(data: AgendaData, today: string): ReminderItem[] {
  if (!data.settings.emailNotices) return [];
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  const items: ReminderItem[] = [];

  for (const installation of data.installations) {
    const client = clients.get(installation.clientId);
    const who = oneLine(client?.name ?? "", 120) || "Cliente sin nombre";
    const where = oneLine(installation.address, 200);
    const phone = client?.phone ? ` Teléfono: ${oneLine(client.phone, 40)}.` : "";
    const id = keyPart(installation.id);
    const plan = periodicInspection(installation);

    if (plan.nextDue && plan.nextDue >= today) {
      const due = plan.nextDue;
      const detail = `${where}. La inspección periódica vence el ${longDate(due)}.${phone}`;
      const days = [addMonths(due, -data.settings.noticeMonths), addDays(due, -INSPECTION_LAST_NOTICE_DAYS)];
      for (const { number, sendOn } of noticesFrom(days, today)) {
        items.push({ key: `insp:${id}:${due}:${number}`, send_on: sendOn, kind: "inspeccion", title: `Inspección periódica: ${who}`, detail });
      }
    }

    if (plan.fixDeadline && plan.fixDeadline >= today) {
      const deadline = plan.fixDeadline;
      const detail = `${where}. El plazo para corregir los defectos de la inspección termina el ${longDate(deadline)}.${phone}`;
      const days = FIX_NOTICE_DAYS.map((before) => addDays(deadline, -before));
      for (const { number, sendOn } of noticesFrom(days, today)) {
        items.push({ key: `fix:${id}:${deadline}:${number}`, send_on: sendOn, kind: "subsanar", title: `Corregir defectos: ${who}`, detail });
      }
    }
  }

  items.sort((a, b) => (a.send_on === b.send_on ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : a.send_on < b.send_on ? -1 : 1));
  return items.slice(0, MAX_REMINDERS);
}

// ---------------------------------------------------------------------------
// Dejar la lista en la cuenta
// ---------------------------------------------------------------------------

/** Dónde se apunta la última lista de avisos que este dispositivo dejó en la cuenta. */
export const REMINDERS_SYNC_KEY = "instalacalc:agenda:avisos:v1";

interface Memo {
  owner: string;
  /** Resumen de la última lista que se dejó en la cuenta. */
  list: string;
}

function readMemo(): Memo | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMINDERS_SYNC_KEY) ?? "null") as Partial<Memo> | null;
    return parsed && typeof parsed.owner === "string" && typeof parsed.list === "string" ? { owner: parsed.owner, list: parsed.list } : null;
  } catch {
    return null;
  }
}

function writeMemo(memo: Memo): void {
  try {
    localStorage.setItem(REMINDERS_SYNC_KEY, JSON.stringify(memo));
  } catch {
    // Sin sitio: la próxima vez se vuelve a mandar la lista (no pasa nada por repetirla)
  }
}

export type RemindersSyncStatus =
  /** La lista de la cuenta es la que sale de esta agenda. */
  | "synced"
  | "guest"
  /** El plan no incluye avisos por correo. */
  | "plan"
  | "offline"
  | "error";

export interface RemindersSyncOptions {
  api?: CloudApi;
  /** La agenda de este dispositivo, ya al día con la cuenta. */
  data: AgendaData;
  today: string;
  /** ¿El plan incluye los avisos por correo? (La base lo vuelve a comprobar.) */
  canSend: boolean;
}

/**
 * Deja en la cuenta los avisos que salen de la agenda. Solo habla con la
 * cuenta si la lista ha cambiado desde la última vez. No lanza errores.
 */
export async function syncReminders(options: RemindersSyncOptions): Promise<RemindersSyncStatus> {
  const user = storedUser();
  if (!user) return "guest";
  const wanted = options.data.settings.emailNotices;
  const items = wanted && options.canSend ? buildReminders(options.data, options.today) : [];
  const list = JSON.stringify(items);
  const memo = readMemo();
  // Los quiere pero su plan no los incluye: en la cuenta no queda ninguno
  const settled: RemindersSyncStatus = wanted && !options.canSend ? "plan" : "synced";
  // La primera vez en un dispositivo se manda siempre, aunque esté vacía: otro
  // dispositivo pudo dejar avisos que aquí se acaban de desactivar.
  if (memo && memo.owner === user.id && memo.list === list) return settled;

  try {
    const result = await (options.api ?? cloud()).reminders(items);
    if (storedUser()?.id !== user.id) return "guest";
    if (!result.ok) return "plan";
    writeMemo({ owner: user.id, list });
    return settled;
  } catch (error) {
    if (error instanceof CloudError && error.code === "guest") return "guest";
    return error instanceof CloudError && error.code === "offline" ? "offline" : "error";
  }
}
