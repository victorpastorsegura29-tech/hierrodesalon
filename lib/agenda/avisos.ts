// Lista de lo que viene: inspecciones que vencen, plazos para corregir
// defectos, citas y fichas a las que les falta un dato.

import { addMonths, daysBetween } from "./fechas";
import { periodicInspection } from "./inspecciones";
import type { AgendaData, Appointment, Client, Installation } from "./tipos";

export type AlertUrgency = "vencido" | "pronto" | "despues";

export type AlertItem =
  | {
      type: "inspeccion";
      id: string;
      date: string;
      urgency: AlertUrgency;
      installation: Installation;
      client: Client | null;
      everyYears: number;
      /** true si es la primera periódica (se cuenta desde el certificado). */
      fromCertificate: boolean;
    }
  | {
      type: "subsanar";
      id: string;
      date: string;
      urgency: AlertUrgency;
      installation: Installation;
      client: Client | null;
    }
  | {
      /** Inspección negativa sin corregir: pendiente desde su fecha (la norma no fija un plazo). */
      type: "negativa";
      id: string;
      date: string;
      urgency: "vencido";
      installation: Installation;
      client: Client | null;
    }
  | {
      type: "cita";
      id: string;
      date: string;
      urgency: AlertUrgency;
      appointment: Appointment;
      client: Client | null;
      installation: Installation | null;
    }
  | {
      type: "falta-dato";
      id: string;
      date: null;
      urgency: "despues";
      installation: Installation;
      client: Client | null;
      missing: "potencia" | "plazas" | "fecha";
    };

/** Urgencia de una fecha límite: vencida, dentro del margen de aviso o más adelante. */
export function urgencyFor(date: string, today: string, noticeMonths: number): AlertUrgency {
  if (date < today) return "vencido";
  if (date <= addMonths(today, noticeMonths)) return "pronto";
  return "despues";
}

/** Todas las fechas que salen de la agenda, ordenadas por fecha. */
export function buildAlerts(data: AgendaData, today: string): AlertItem[] {
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  const installations = new Map(data.installations.map((installation) => [installation.id, installation]));
  const notice = data.settings.noticeMonths;
  const items: AlertItem[] = [];

  for (const installation of data.installations) {
    const client = clients.get(installation.clientId) ?? null;
    const plan = periodicInspection(installation);
    if (plan.nextDue && plan.everyYears) {
      items.push({
        type: "inspeccion",
        id: `insp-${installation.id}`,
        date: plan.nextDue,
        urgency: urgencyFor(plan.nextDue, today, notice),
        installation,
        client,
        everyYears: plan.everyYears,
        fromCertificate: plan.last === null,
      });
    }
    if (plan.fixDeadline) {
      // Para corregir defectos se avisa con un mes de margen, no con el de inspección.
      items.push({
        type: "subsanar",
        id: `fix-${installation.id}`,
        date: plan.fixDeadline,
        urgency: urgencyFor(plan.fixDeadline, today, 1),
        installation,
        client,
      });
    }
    if (plan.failedOn) {
      items.push({ type: "negativa", id: `neg-${installation.id}`, date: plan.failedOn, urgency: "vencido", installation, client });
    }
    if (plan.missing) {
      items.push({ type: "falta-dato", id: `missing-${installation.id}`, date: null, urgency: "despues", installation, client, missing: plan.missing });
    }
  }

  for (const appointment of data.appointments) {
    if (appointment.done) continue;
    items.push({
      type: "cita",
      id: `cita-${appointment.id}`,
      date: appointment.date,
      // Una cita pasada sin marcar como hecha sale como vencida; las de los
      // próximos 7 días, como pronto.
      urgency: appointment.date < today ? "vencido" : daysBetween(today, appointment.date) <= 7 ? "pronto" : "despues",
      appointment,
      client: appointment.clientId ? (clients.get(appointment.clientId) ?? null) : null,
      installation: appointment.installationId ? (installations.get(appointment.installationId) ?? null) : null,
    });
  }

  return items.sort((a, b) => {
    if (a.date === null) return b.date === null ? 0 : 1;
    if (b.date === null) return -1;
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const timeA = a.type === "cita" ? a.appointment.time : "";
    const timeB = b.type === "cita" ? b.appointment.time : "";
    return timeA.localeCompare(timeB);
  });
}

/** Fechas con algo anotado (para marcar el calendario). */
export function datesWithItems(alerts: ReadonlyArray<AlertItem>): Map<string, AlertItem[]> {
  const map = new Map<string, AlertItem[]>();
  for (const alert of alerts) {
    if (!alert.date) continue;
    const list = map.get(alert.date) ?? [];
    list.push(alert);
    map.set(alert.date, list);
  }
  return map;
}
