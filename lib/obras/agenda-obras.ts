// Obras de la agenda (instalación + cliente) para elegirlas en el acta de
// pruebas y en los partes de trabajo sin volver a escribir los datos.

import { loadAgenda } from "@/lib/agenda/almacen";

export interface AgendaSite {
  installationId: string;
  clientName: string;
  address: string;
  phone: string;
}

/** Lista de obras de la agenda guardada en el dispositivo. */
export function agendaSites(storage: Pick<Storage, "getItem"> | null): AgendaSite[] {
  const { data } = loadAgenda(storage);
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  return data.installations.map((installation) => {
    const client = clients.get(installation.clientId);
    return {
      installationId: installation.id,
      clientName: client?.name ?? "",
      address: installation.address,
      phone: client?.phone ?? "",
    };
  });
}

/** Almacén del navegador, o `null` si no deja usarlo. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
