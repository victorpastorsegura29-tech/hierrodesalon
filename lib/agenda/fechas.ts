// Fechas de la agenda. Se guardan como texto "AAAA-MM-DD" (sin hora ni zona
// horaria) para que una cita del día 3 sea del día 3 en cualquier móvil.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Comprueba que el texto es una fecha real con el formato "AAAA-MM-DD". */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function parts(value: string): [number, number, number] {
  const match = ISO_DATE.exec(value);
  if (!match) throw new Error(`Fecha no válida: ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function format(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Suma meses. Si el día no existe en el mes de llegada, se queda en el último
 * día de ese mes (31 de agosto + 6 meses = 28 o 29 de febrero), que es como se
 * cuentan los plazos por meses (art. 5 del Código Civil: de fecha a fecha).
 */
export function addMonths(value: string, months: number): string {
  const [y, m, d] = parts(value);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return format(year, month, Math.min(d, daysInMonth(year, month)));
}

export function addYears(value: string, years: number): string {
  return addMonths(value, years * 12);
}

export function addDays(value: string, days: number): string {
  const [y, m, d] = parts(value);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Días de `from` a `to` (negativo si `to` es anterior). */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Fecha de hoy en la hora local del dispositivo. */
export function todayIso(now: Date = new Date()): string {
  return format(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Día de la semana, de 0 (lunes) a 6 (domingo). */
export function weekdayMondayFirst(value: string): number {
  const [y, m, d] = parts(value);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export function monthName(month: number): string {
  return MONTHS[month - 1];
}

/** "3 de marzo de 2027". */
export function longDate(value: string): string {
  const [y, m, d] = parts(value);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

/** "lunes 3 de marzo" (sin año, para listas cercanas). */
export function dayLabel(value: string): string {
  const [, m, d] = parts(value);
  return `${WEEKDAYS[weekdayMondayFirst(value)]} ${d} de ${MONTHS[m - 1]}`;
}

/** "03/03/2027". */
export function shortDate(value: string): string {
  const [y, m, d] = parts(value);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

/** Texto relativo corto: "hoy", "mañana", "en 12 días", "hace 3 días", "en 4 meses". */
export function relativeLabel(value: string, today: string): string {
  const days = daysBetween(today, value);
  if (days === 0) return "hoy";
  if (days === 1) return "mañana";
  if (days === -1) return "ayer";
  const abs = Math.abs(days);
  let text: string;
  // Los cortes evitan «1 meses» y «1 años»: hasta mes y medio, en días; hasta dos años, en meses
  if (abs <= 45) text = `${abs} días`;
  else if (abs < 365 * 2) text = `${Math.round(abs / 30.44)} meses`;
  else text = `${Math.floor(abs / 365)} años`;
  return days > 0 ? `en ${text}` : `hace ${text}`;
}

/** Primer día del mes ("AAAA-MM-01"). */
export function monthStart(year: number, month: number): string {
  return format(year, month, 1);
}

export function monthDays(year: number, month: number): number {
  return daysInMonth(year, month);
}

export function yearMonth(value: string): { year: number; month: number } {
  const [y, m] = parts(value);
  return { year: y, month: m };
}
