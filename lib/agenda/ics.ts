// Archivo .ics (iCalendar, RFC 5545) para pasar citas y vencimientos al
// calendario del móvil (Google Calendar, Calendario de iPhone, Outlook).

import { INSTALLATION_KINDS } from "@/lib/normativa/itc-bt-05";
import type { AlertItem } from "./avisos";
import { addDays } from "./fechas";
import { APPOINTMENT_KIND_LABELS } from "./tipos";

/** Escapa el texto según el apartado 3.3.11 del RFC 5545. */
export function escapeIcsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Corta las líneas a 75 octetos como pide el RFC (apartado 3.1). */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const charSize = encoder.encode(char).length;
    const limit = out.length === 0 ? 75 : 74; // las de continuación empiezan con un espacio
    if (size + charSize > limit) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += charSize;
  }
  out.push(current);
  return out.join("\r\n ");
}

const compact = (date: string) => date.replaceAll("-", "");

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function event(lines: string[]): string[] {
  return ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
}

/** Hora local "flotante" (sin zona): el móvil la pone en su hora. */
function localDateTime(date: string, time: string, plusMinutes = 0): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + plusMinutes;
  const dayShift = Math.floor(total / (24 * 60));
  const minutes = total - dayShift * 24 * 60;
  const day = dayShift ? addDays(date, dayShift) : date;
  return `${compact(day)}T${String(Math.floor(minutes / 60)).padStart(2, "0")}${String(minutes % 60).padStart(2, "0")}00`;
}

/** Calendario con las citas pendientes, las inspecciones y los plazos de corrección. */
export function buildIcs(alerts: ReadonlyArray<AlertItem>, now: Date = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//InstalaCalc//Agenda//ES", "CALSCALE:GREGORIAN"];
  const dtstamp = `DTSTAMP:${stamp(now)}`;

  for (const alert of alerts) {
    // Una inspección negativa está pendiente, pero no tiene una fecha límite que apuntar
    if (!alert.date || alert.type === "negativa") continue;
    const uid = `UID:${alert.id}@instalacalc`;
    const allDay = [`DTSTART;VALUE=DATE:${compact(alert.date)}`, `DTEND;VALUE=DATE:${compact(addDays(alert.date, 1))}`];

    if (alert.type === "cita") {
      const { appointment } = alert;
      const when = appointment.time
        ? [`DTSTART:${localDateTime(appointment.date, appointment.time)}`, `DTEND:${localDateTime(appointment.date, appointment.time, appointment.durationMin)}`]
        : allDay;
      const description = [
        APPOINTMENT_KIND_LABELS[appointment.kind],
        alert.client ? `Cliente: ${alert.client.name}${alert.client.phone ? ` (${alert.client.phone})` : ""}` : "",
        appointment.notes,
      ]
        .filter(Boolean)
        .join("\n");
      lines.push(
        ...event([
          uid,
          dtstamp,
          ...when,
          `SUMMARY:${escapeIcsText(appointment.title)}`,
          ...(alert.installation ? [`LOCATION:${escapeIcsText(alert.installation.address)}`] : []),
          ...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
        ]),
      );
      continue;
    }

    const who = alert.client ? ` · ${alert.client.name}` : "";
    const summary =
      alert.type === "inspeccion"
        ? `Vence inspección OCA${who}`
        : `Fin del plazo para corregir defectos${who}`;
    const description =
      alert.type === "inspeccion"
        ? `${INSTALLATION_KINDS[alert.installation.kind].label}. Inspección periódica cada ${alert.everyYears} años (REBT, ITC-BT-05, 4.2).`
        : "Inspección condicionada: plazo máximo de 6 meses para corregir los defectos (REBT, ITC-BT-05, 5.2.2.b).";
    lines.push(
      ...event([
        uid,
        dtstamp,
        ...allDay,
        `SUMMARY:${escapeIcsText(summary)}`,
        `LOCATION:${escapeIcsText(alert.installation.address)}`,
        `DESCRIPTION:${escapeIcsText(description)}`,
      ]),
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
