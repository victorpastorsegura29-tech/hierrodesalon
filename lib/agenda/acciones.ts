// Cambios sobre la agenda. Funciones puras: reciben los datos y devuelven
// unos nuevos, sin tocar los anteriores.

import type { AgendaData, Appointment, Client, Inspection, Installation } from "./tipos";

function upsert<T extends { id: string }>(list: ReadonlyArray<T>, item: T): T[] {
  const index = list.findIndex((existing) => existing.id === item.id);
  if (index === -1) return [...list, item];
  const copy = [...list];
  copy[index] = item;
  return copy;
}

export function saveClient(data: AgendaData, client: Client): AgendaData {
  return { ...data, clients: upsert(data.clients, client) };
}

/** Borra el cliente con sus instalaciones; sus citas se quedan, sin cliente. */
export function deleteClient(data: AgendaData, clientId: string): AgendaData {
  const removed = new Set(data.installations.filter((installation) => installation.clientId === clientId).map((installation) => installation.id));
  return {
    ...data,
    clients: data.clients.filter((client) => client.id !== clientId),
    installations: data.installations.filter((installation) => installation.clientId !== clientId),
    appointments: data.appointments.map((appointment) =>
      appointment.clientId === clientId || (appointment.installationId && removed.has(appointment.installationId))
        ? { ...appointment, clientId: appointment.clientId === clientId ? null : appointment.clientId, installationId: appointment.installationId && removed.has(appointment.installationId) ? null : appointment.installationId }
        : appointment,
    ),
  };
}

export function saveInstallation(data: AgendaData, installation: Installation): AgendaData {
  return { ...data, installations: upsert(data.installations, installation) };
}

export function deleteInstallation(data: AgendaData, installationId: string): AgendaData {
  return {
    ...data,
    installations: data.installations.filter((installation) => installation.id !== installationId),
    appointments: data.appointments.map((appointment) =>
      appointment.installationId === installationId ? { ...appointment, installationId: null } : appointment,
    ),
  };
}

export function addInspection(data: AgendaData, installationId: string, inspection: Inspection): AgendaData {
  return {
    ...data,
    installations: data.installations.map((installation) =>
      installation.id === installationId ? { ...installation, inspections: upsert(installation.inspections, inspection) } : installation,
    ),
  };
}

export function deleteInspection(data: AgendaData, installationId: string, inspectionId: string): AgendaData {
  return {
    ...data,
    installations: data.installations.map((installation) =>
      installation.id === installationId
        ? { ...installation, inspections: installation.inspections.filter((inspection) => inspection.id !== inspectionId) }
        : installation,
    ),
  };
}

export function saveAppointment(data: AgendaData, appointment: Appointment): AgendaData {
  return { ...data, appointments: upsert(data.appointments, appointment) };
}

export function deleteAppointment(data: AgendaData, appointmentId: string): AgendaData {
  return { ...data, appointments: data.appointments.filter((appointment) => appointment.id !== appointmentId) };
}

export function setAppointmentDone(data: AgendaData, appointmentId: string, done: boolean): AgendaData {
  return {
    ...data,
    appointments: data.appointments.map((appointment) => (appointment.id === appointmentId ? { ...appointment, done } : appointment)),
  };
}
