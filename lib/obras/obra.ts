// La obra de la agenda (cliente + instalación) junto a la memoria y el
// presupuesto: elegir un cliente de la agenda rellena el titular y el
// emplazamiento, y «Apuntar en la agenda» hace lo contrario, con el tipo, la
// potencia y la fecha del certificado para que la agenda avise de la
// inspección periódica (ITC-BT-05).
//
// Aquí no hay interfaz ni almacén: solo cuentas con los datos.

import { initialInspection } from "@/lib/agenda/inspecciones";
import type { AgendaData, Client, Installation } from "@/lib/agenda/tipos";
import type { Dossier, InstallationKind as DossierKind, Party } from "@/lib/documentos/tipos";
import type { InstallationKind as AgendaKind } from "@/lib/normativa/itc-bt-05";

/** Minúsculas, sin acentos ni signos y con un solo espacio: para comparar nombres y direcciones. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

/** NIF o NIE sin espacios, guiones ni puntos, en mayúsculas. */
export function normalizeIdNumber(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** «Calle de la Paz 7, 46003 València»: el domicilio de un cliente en una línea. */
export function clientAddressLine(client: Pick<Client, "address" | "postalCode" | "town">): string {
  return [client.address.trim(), [client.postalCode.trim(), client.town.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** Emplazamiento de la memoria en una línea, como se apunta en la agenda. */
export function siteAddressLine(site: Pick<Dossier["site"], "address" | "postalCode" | "town">): string {
  return clientAddressLine(site);
}

/**
 * Separa «Calle Mayor 4, 46001 València» en calle, código postal y localidad.
 * Si la línea no acaba en un código postal de cinco cifras, todo es la calle.
 */
export function splitAddressLine(line: string): { address: string; postalCode: string; town: string } {
  const text = line.trim();
  const match = /^(.*?)[,\s]+(\d{5})(?:\s+(.+))?$/.exec(text);
  if (!match || match[1].trim() === "") return { address: text, postalCode: "", town: "" };
  return { address: match[1].replace(/[,\s]+$/, "").trim(), postalCode: match[2], town: (match[3] ?? "").trim() };
}

/** ¿Es la misma dirección? Compara la calle y, si las dos lo tienen, el código postal. */
export function sameAddress(a: string, b: string): boolean {
  const left = splitAddressLine(a);
  const right = splitAddressLine(b);
  if (normalizeText(left.address) === "" || normalizeText(left.address) !== normalizeText(right.address)) return false;
  return left.postalCode === "" || right.postalCode === "" || left.postalCode === right.postalCode;
}

// ---------------------------------------------------------------------------
// De la agenda a la memoria
// ---------------------------------------------------------------------------

/** Cliente e instalación elegidos de la agenda (la instalación puede faltar). */
export interface AgendaChoice {
  client: Client;
  installation: Installation | null;
}

/** El cliente como titular: solo lo que la agenda tiene escrito. */
export function holderFromClient(client: Client): Partial<Party> {
  const fields: Partial<Party> = {
    name: client.name,
    idNumber: client.idNumber,
    address: client.address,
    postalCode: client.postalCode,
    town: client.town,
    province: client.province,
    email: client.email,
    phone: client.phone,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => typeof value === "string" && value.trim() !== "")) as Partial<Party>;
}

/**
 * La memoria con el titular (y el emplazamiento, si se eligió una instalación)
 * de la agenda. Lo que la agenda no tiene escrito se queda como estaba, y la
 * memoria queda unida a esa obra de la agenda.
 */
export function dossierWithAgenda(dossier: Dossier, choice: AgendaChoice): Dossier {
  const holder: Party = { ...dossier.holder };
  for (const [key, value] of Object.entries(holderFromClient(choice.client)) as Array<[keyof Party, string]>) holder[key] = value.trim();
  const site = { ...dossier.site };
  if (choice.installation) {
    const parts = splitAddressLine(choice.installation.address);
    site.address = parts.address;
    if (parts.postalCode) site.postalCode = parts.postalCode;
    if (parts.town) site.town = parts.town;
    if (choice.installation.parkingSpaces !== null && site.parkingSpaces === null) site.parkingSpaces = choice.installation.parkingSpaces;
  }
  return {
    ...dossier,
    holder,
    site,
    agenda: { clientId: choice.client.id, installationId: choice.installation?.id ?? null },
  };
}

/** Cliente e instalación de la agenda a los que está unida la memoria, si siguen en la agenda. */
export function linkedChoice(data: AgendaData, link: Dossier["agenda"]): AgendaChoice | null {
  if (!link) return null;
  const client = data.clients.find((item) => item.id === link.clientId);
  if (!client) return null;
  const installation = link.installationId ? (data.installations.find((item) => item.id === link.installationId && item.clientId === client.id) ?? null) : null;
  return { client, installation };
}

// ---------------------------------------------------------------------------
// De la memoria a la agenda
// ---------------------------------------------------------------------------

/**
 * Tipo de la agenda (ITC-BT-05, apartado 4.1) que corresponde al tipo de la
 * memoria. Un local con riesgo de incendio o explosión va siempre como tal.
 */
export function agendaKindFor(dossier: Pick<Dossier, "kind" | "fireRisk">): AgendaKind {
  const kind: DossierKind = dossier.kind;
  if (dossier.fireRisk && kind !== "garageNatural" && kind !== "garageForced") return "riesgo-incendio";
  switch (kind) {
    case "dwelling":
    case "detachedDwelling":
      return "vivienda";
    case "commonServices":
      return "zonas-comunes";
    case "premises":
      return "local-oficina";
    case "publicPremises":
      return "publica-concurrencia";
    case "industry":
      return "industrial";
    case "garageNatural":
    case "garageForced":
      return "aparcamiento";
    case "outdoorLighting":
      return "alumbrado-exterior";
    default:
      return "otra";
  }
}

export interface AgendaFromDossierOptions {
  /** Potencia instalada en kW (la que sale en el certificado), o null si aún no se sabe. */
  powerKw: number | null;
  /** Fecha del certificado: solo cuando se ha descargado el boletín. */
  certificateDate: string | null;
  /** La memoria dice que precisa inspección inicial (aunque el tipo de la agenda no baste para saberlo). */
  inspectionRequired: boolean;
  today: string;
  newId: (prefix: string) => string;
}

export type AgendaFromDossier =
  | { ok: false; reason: "sin-titular" }
  | {
      ok: true;
      data: AgendaData;
      clientId: string;
      installationId: string | null;
      /** Qué ha pasado, para contárselo al usuario. */
      client: "nuevo" | "actualizado" | "igual";
      installation: "nueva" | "actualizada" | "igual" | "sin-direccion";
      /** La instalación ya tenía otra fecha de certificado y se ha dejado. */
      keptCertificateDate: string | null;
    };

const differs = (current: string, next: string) => next.trim() !== "" && next.trim() !== current;

/**
 * Apunta en la agenda el titular y la instalación de la memoria. Busca primero
 * la obra a la que ya está unida, después el cliente por NIF o por nombre y la
 * instalación por dirección; si no los encuentra, los crea. No borra nada ni
 * cambia lo que la memoria no sabe (notas, inspecciones, citas).
 */
export function agendaWithDossier(data: AgendaData, dossier: Dossier, options: AgendaFromDossierOptions): AgendaFromDossier {
  const name = dossier.holder.name.trim();
  const linked = linkedChoice(data, dossier.agenda);
  if (name === "" && !linked) return { ok: false, reason: "sin-titular" };

  // ----- Cliente -----
  const nif = normalizeIdNumber(dossier.holder.idNumber);
  const found =
    linked?.client ??
    (nif !== "" ? data.clients.find((client) => normalizeIdNumber(client.idNumber) === nif) : undefined) ??
    data.clients.find((client) => normalizeText(client.name) === normalizeText(name) && (nif === "" || client.idNumber.trim() === ""));

  const holder = dossier.holder;
  let client: Client;
  let clientChange: "nuevo" | "actualizado" | "igual";
  if (found) {
    const next: Client = { ...found };
    if (differs(next.name, holder.name)) next.name = holder.name.trim();
    if (differs(next.idNumber, holder.idNumber)) next.idNumber = holder.idNumber.trim().toUpperCase();
    if (differs(next.address, holder.address)) next.address = holder.address.trim();
    if (differs(next.postalCode, holder.postalCode)) next.postalCode = holder.postalCode.trim();
    if (differs(next.town, holder.town)) next.town = holder.town.trim();
    if (differs(next.province, holder.province)) next.province = holder.province.trim();
    if (differs(next.phone, holder.phone)) next.phone = holder.phone.trim();
    if (differs(next.email, holder.email)) next.email = holder.email.trim();
    client = next;
    clientChange = JSON.stringify(next) === JSON.stringify(found) ? "igual" : "actualizado";
  } else {
    client = {
      id: options.newId("c"),
      name: name.slice(0, 200),
      phone: holder.phone.trim(),
      email: holder.email.trim(),
      idNumber: holder.idNumber.trim().toUpperCase(),
      address: holder.address.trim(),
      postalCode: holder.postalCode.trim(),
      town: holder.town.trim(),
      province: holder.province.trim(),
      notes: "",
      createdAt: options.today,
    };
    clientChange = "nuevo";
  }

  // ----- Instalación -----
  // Sin calle no hay instalación que apuntar (el código postal solo no la identifica)
  const line = dossier.site.address.trim() === "" ? "" : siteAddressLine(dossier.site).slice(0, 300);
  const kind = agendaKindFor(dossier);
  const powerKw = options.powerKw !== null && options.powerKw > 0 ? Math.round(options.powerKw * 100) / 100 : null;
  const parkingSpaces = kind === "aparcamiento" ? dossier.site.parkingSpaces : null;
  const mine = (installation: Installation) => installation.clientId === client.id;
  const existing =
    (linked?.installation && mine(linked.installation) ? linked.installation : undefined) ??
    (line !== "" ? data.installations.find((installation) => mine(installation) && sameAddress(installation.address, line)) : undefined);

  let installation: Installation | null = null;
  let installationChange: "nueva" | "actualizada" | "igual" | "sin-direccion";
  let keptCertificateDate: string | null = null;
  if (existing) {
    const next: Installation = { ...existing };
    if (line !== "" && !sameAddress(next.address, line)) next.address = line;
    // Un tipo más preciso apuntado a mano (piscina, local mojado…) no se cambia por el de la memoria
    if (next.kind === "otra" && kind !== "otra") next.kind = kind;
    if (powerKw !== null && (next.powerKw === null || options.certificateDate !== null)) next.powerKw = powerKw;
    if (parkingSpaces !== null && next.parkingSpaces === null) next.parkingSpaces = parkingSpaces;
    if (options.certificateDate) {
      if (next.certificateDate === null) next.certificateDate = options.certificateDate;
      else if (next.certificateDate !== options.certificateDate) keptCertificateDate = next.certificateDate;
    }
    if (options.inspectionRequired && next.initialOverride === "auto" && initialInspection(next).required !== true) next.initialOverride = "si";
    installation = next;
    installationChange = JSON.stringify(next) === JSON.stringify(existing) ? "igual" : "actualizada";
  } else if (line !== "") {
    const created: Installation = {
      id: options.newId("i"),
      clientId: client.id,
      address: line,
      kind,
      powerKw,
      parkingSpaces,
      initialOverride: "auto",
      certificateDate: options.certificateDate,
      inspections: [],
      notes: "",
      createdAt: options.today,
    };
    if (options.inspectionRequired && initialInspection(created).required !== true) created.initialOverride = "si";
    installation = created;
    installationChange = "nueva";
  } else {
    installationChange = "sin-direccion";
  }

  const clients = found ? data.clients.map((item) => (item.id === client.id ? client : item)) : [...data.clients, client];
  const installations = installation
    ? existing
      ? data.installations.map((item) => (item.id === installation.id ? installation : item))
      : [...data.installations, installation]
    : data.installations;
  return {
    ok: true,
    data: { ...data, clients, installations },
    clientId: client.id,
    installationId: installation?.id ?? null,
    client: clientChange,
    installation: installationChange,
    keptCertificateDate,
  };
}

// ---------------------------------------------------------------------------
// De la agenda al presupuesto, al acta y al parte
// ---------------------------------------------------------------------------

/** Cliente y obra del presupuesto sacados de la agenda (solo lo que la agenda tiene escrito). */
export function budgetClientFromAgenda(choice: AgendaChoice): {
  client: string;
  clientIdNumber: string;
  clientAddress: string;
  clientPhone: string;
  clientEmail: string;
  site: string | null;
} {
  const { client, installation } = choice;
  return {
    client: client.name.trim(),
    clientIdNumber: client.idNumber.trim(),
    clientAddress: clientAddressLine(client),
    clientPhone: client.phone.trim(),
    clientEmail: client.email.trim(),
    site: installation ? installation.address.trim() : null,
  };
}

/** La obra de la agenda con su cliente, si sigue en la agenda. */
export function agendaChoiceFor(data: AgendaData, installationId: string): AgendaChoice | null {
  const installation = data.installations.find((item) => item.id === installationId);
  return installation ? linkedChoice(data, { clientId: installation.clientId, installationId }) : null;
}
