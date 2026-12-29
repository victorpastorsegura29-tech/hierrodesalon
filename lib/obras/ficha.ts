// Ficha de una obra: todo lo que cuelga de una instalación de la agenda
// (presupuestos, memoria, actas, partes, citas e inspección) y lo que falta
// para cerrarla. Sirve sin cuenta: lo lee todo de este dispositivo.
//
// Aquí no hay interfaz ni almacén: se le pasan las listas ya leídas.

import { urgencyFor } from "@/lib/agenda/avisos";
import { periodicInspection, type PeriodicInspectionPlan } from "@/lib/agenda/inspecciones";
import type { AgendaData, Appointment, Client, Installation } from "@/lib/agenda/tipos";
import { evaluateReport, type TestReport } from "@/lib/acta/acta";
import { calculateDossier } from "@/lib/documentos/calculo";
import { missingData } from "@/lib/documentos/pendientes";
import { documentationFor } from "@/lib/documentos/requisitos";
import type { Dossier } from "@/lib/documentos/tipos";
import type { WorkOrder } from "@/lib/partes/partes";
import { lastValidDay } from "@/lib/presupuesto/aceptacion";
import type { SavedBudget } from "@/lib/presupuesto/guardados";

export interface ReportState {
  report: TestReport;
  /** Pruebas sin hacer y pruebas que no cumplen. */
  pending: number;
  failing: number;
}

export interface MemoriaState {
  dossier: Dossier;
  /** Abierta ahora en Memorias, o guardada con la obra. */
  open: boolean;
  /** Datos que le faltan para que la memoria y el boletín salgan completos. */
  missing: number;
}

export interface ObraFicha {
  client: Client;
  installation: Installation;
  budgets: SavedBudget[];
  reports: ReportState[];
  orders: WorkOrder[];
  memoria: MemoriaState | null;
  appointments: { next: Appointment | null; pending: Appointment[] };
  inspection: PeriodicInspectionPlan;
}

/** Algo que falta para cerrar la obra, con adónde ir para hacerlo. */
export interface TodoItem {
  key: string;
  text: string;
  /** Adónde lleva el botón. */
  href: string;
  action: string;
}

export interface FichaInput {
  agenda: AgendaData;
  installationId: string;
  budgets: ReadonlyArray<SavedBudget>;
  reports: ReadonlyArray<TestReport>;
  orders: ReadonlyArray<WorkOrder>;
  memoria: MemoriaState | null;
  today: string;
}

export function reportState(report: TestReport): ReportState {
  const checks = evaluateReport(report).checks;
  return {
    report,
    pending: checks.filter((check) => check.status === "pendiente").length,
    failing: checks.filter((check) => check.status === "no-cumple").length,
  };
}

/** Datos que le faltan a una memoria para que ella y el boletín salgan completos. */
export function memoriaMissing(dossier: Dossier): number {
  const inspectionRequired = documentationFor(dossier, calculateDossier(dossier).installedPowerW).inspection.required;
  return missingData(dossier, { inspectionRequired }).length;
}

/** Lo que cuelga de una instalación de la agenda; null si ya no está en la agenda. */
export function buildFicha(input: FichaInput): ObraFicha | null {
  const installation = input.agenda.installations.find((item) => item.id === input.installationId);
  const client = installation ? input.agenda.clients.find((item) => item.id === installation.clientId) : undefined;
  if (!installation || !client) return null;
  const mine = <T extends { installationId: string | null }>(items: ReadonlyArray<T>) => items.filter((item) => item.installationId === installation.id);
  const pending = input.agenda.appointments
    .filter((appointment) => appointment.installationId === installation.id && !appointment.done)
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  return {
    client,
    installation,
    budgets: input.budgets.filter((budget) => budget.installationId === installation.id && budget.template === null),
    reports: mine(input.reports).map(reportState),
    orders: mine(input.orders),
    memoria: input.memoria,
    appointments: { next: pending.find((appointment) => appointment.date >= input.today) ?? null, pending },
    inspection: periodicInspection(installation),
  };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const dayText = (iso: string) => iso.split("-").reverse().join("/");

/** Lo que falta para cerrar la obra, en el orden en que se suele hacer. */
export function obraTodo(ficha: ObraFicha, today: string, noticeMonths: number): TodoItem[] {
  const id = encodeURIComponent(ficha.installation.id);
  const items: TodoItem[] = [];

  if (ficha.budgets.length === 0) {
    items.push({ key: "presupuesto", text: "Sin presupuesto.", href: `/presupuesto?obra=${id}`, action: "Hacer el presupuesto" });
  }
  const accepted = ficha.budgets.find((budget) => budget.status === "aceptado");
  const sent = ficha.budgets.find((budget) => budget.status === "enviado");
  if (accepted && ficha.orders.length === 0) {
    items.push({ key: "presupuesto-parte", text: "Presupuesto aceptado, sin parte de trabajo.", href: `/partes?presupuesto=${encodeURIComponent(accepted.id)}`, action: "Pasar a parte" });
  } else if (!accepted && sent) {
    const last = lastValidDay(sent);
    items.push({
      key: "presupuesto-respuesta",
      text: `Presupuesto enviado, sin respuesta (${last < today ? "caducó" : "vale hasta"} el ${dayText(last)}).`,
      href: `/presupuesto?abrir=${encodeURIComponent(sent.id)}`,
      action: "Ver el presupuesto",
    });
  }

  const unsigned = ficha.orders.filter((order) => order.signature === null);
  if (unsigned.length > 0) {
    items.push({ key: "partes-firma", text: `${plural(unsigned.length, "parte sin firmar", "partes sin firmar")}.`, href: `/partes?abrir=${encodeURIComponent(unsigned[0].id)}`, action: "Abrir el parte" });
  }
  const unfinished = ficha.orders.find((order) => !order.finished);
  if (unfinished) {
    items.push({
      key: "volver",
      text: unfinished.pending.trim() ? `Hay que volver: ${unfinished.pending.trim()}` : "Un parte dice que hay que volver.",
      href: `/partes?abrir=${encodeURIComponent(unfinished.id)}`,
      action: "Ver el parte",
    });
  }

  if (ficha.reports.length === 0) {
    items.push({ key: "acta", text: "Sin acta de pruebas.", href: `/acta-pruebas?obra=${id}`, action: "Hacer el acta" });
  } else {
    const latest = ficha.reports[0];
    if (latest.failing > 0) {
      items.push({ key: "acta-mal", text: `El acta tiene ${plural(latest.failing, "prueba que no cumple", "pruebas que no cumplen")}.`, href: `/acta-pruebas?abrir=${encodeURIComponent(latest.report.id)}`, action: "Abrir el acta" });
    } else if (latest.pending > 0) {
      items.push({ key: "acta-pendiente", text: `Al acta le ${latest.pending === 1 ? "falta 1 prueba" : `faltan ${latest.pending} pruebas`}.`, href: `/acta-pruebas?abrir=${encodeURIComponent(latest.report.id)}`, action: "Abrir el acta" });
    }
  }

  if (!ficha.memoria) {
    items.push({ key: "memoria", text: "Sin memoria ni boletín.", href: `/documentos?obra=${id}`, action: "Hacer la memoria" });
  } else if (ficha.memoria.missing > 0) {
    items.push({
      key: "memoria-datos",
      text: `A la memoria le ${ficha.memoria.missing === 1 ? "falta 1 dato" : `faltan ${ficha.memoria.missing} datos`}.`,
      href: `/documentos?obra=${id}`,
      action: "Completar la memoria",
    });
  } else if (ficha.installation.certificateDate === null) {
    items.push({
      key: "boletin",
      text: "Falta la fecha del boletín en la agenda: sin ella no puede avisarte de las inspecciones.",
      href: `/documentos?obra=${id}`,
      action: "Descargar el boletín",
    });
  }

  if (ficha.inspection.failedOn) {
    items.push({
      key: "inspeccion-negativa",
      text: `Inspección negativa del ${dayText(ficha.inspection.failedOn)}, sin corregir.`,
      href: `/agenda?instalacion=${id}`,
      action: "Ver en la agenda",
    });
  }
  const due = ficha.inspection.fixDeadline ?? ficha.inspection.nextDue;
  if (due && urgencyFor(due, today, noticeMonths) !== "despues") {
    const late = due < today;
    items.push({
      key: "inspeccion",
      text: ficha.inspection.fixDeadline
        ? `Corregir los defectos de la última inspección ${late ? "(plazo vencido el" : "antes del"} ${dayText(due)}${late ? ")" : ""}.`
        : `Inspección periódica ${late ? "vencida el" : "antes del"} ${dayText(due)}.`,
      href: `/agenda?instalacion=${id}`,
      action: "Ver en la agenda",
    });
  }
  return items;
}
