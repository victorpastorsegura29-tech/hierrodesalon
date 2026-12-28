// Datos que guarda la agenda. Se validan con zod al leerlos del navegador o de
// una copia de seguridad, para que un archivo roto no tumbe la página. Un texto
// más largo que su tope se recorta: no se da por mala la ficha entera.

import { z } from "zod";
import { INSTALLATION_KINDS, type InstallationKind } from "@/lib/normativa/itc-bt-05";
import { shortText } from "@/lib/dispositivo/lista";
import { isIsoDate } from "./fechas";

/** Topes de los textos, también para los formularios: así se ve al escribir y no se corta al guardar. */
export const AGENDA_TEXT_MAX = { name: 200, idNumber: 40, address: 300, postalCode: 20, town: 120, province: 120, title: 200, other: 2000 } as const;

const isoDate = z.string().refine(isIsoDate, "Fecha no válida");
const optionalText = shortText(AGENDA_TEXT_MAX.other);
/** Texto que no puede ir vacío, recortado a su tope. */
const requiredText = (max: number) => z.string().min(1).transform((value) => (value.length > max ? value.slice(0, max) : value));

const kinds = Object.keys(INSTALLATION_KINDS) as [InstallationKind, ...InstallationKind[]];

export const clientSchema = z.object({
  id: z.string().min(1),
  name: requiredText(AGENDA_TEXT_MAX.name),
  phone: optionalText,
  email: optionalText,
  /** NIF o NIE, para el titular de la memoria y el presupuesto. */
  idNumber: shortText(AGENDA_TEXT_MAX.idNumber),
  /** Domicilio del cliente (el fiscal, no el de la instalación). */
  address: shortText(AGENDA_TEXT_MAX.address),
  postalCode: shortText(AGENDA_TEXT_MAX.postalCode),
  town: shortText(AGENDA_TEXT_MAX.town),
  province: shortText(AGENDA_TEXT_MAX.province),
  notes: optionalText,
  createdAt: isoDate,
});
export type Client = z.infer<typeof clientSchema>;

export const inspectionResultSchema = z.enum(["favorable", "condicionada", "negativa"]);
export type InspectionResult = z.infer<typeof inspectionResultSchema>;

export const inspectionSchema = z.object({
  id: z.string().min(1),
  date: isoDate,
  result: inspectionResultSchema,
  /** Organismo de control que la hizo (texto libre). */
  body: optionalText,
  notes: optionalText,
});
export type Inspection = z.infer<typeof inspectionSchema>;

/**
 * Si la instalación precisó inspección inicial: "auto" la deduce del tipo y la
 * potencia (ITC-BT-05 4.1); "si" y "no" lo fijan a mano cuando el instalador lo
 * sabe por el expediente.
 */
export const initialOverrideSchema = z.enum(["auto", "si", "no"]);
export type InitialOverride = z.infer<typeof initialOverrideSchema>;

export const installationSchema = z.object({
  id: z.string().min(1),
  clientId: z.string().min(1),
  address: requiredText(AGENDA_TEXT_MAX.address),
  kind: z.enum(kinds),
  /** Potencia instalada en kW (la del certificado). */
  powerKw: z.number().nonnegative().nullable(),
  /** Solo para garajes: número de plazas. */
  parkingSpaces: z.number().int().nonnegative().nullable().default(null),
  initialOverride: initialOverrideSchema.default("auto"),
  /** Fecha del certificado de instalación (CIE) o de la puesta en servicio. */
  certificateDate: isoDate.nullable(),
  inspections: z.array(inspectionSchema).default([]),
  notes: optionalText,
  createdAt: isoDate,
});
export type Installation = z.infer<typeof installationSchema>;

export const appointmentKindSchema = z.enum(["visita", "obra", "presupuesto", "revision", "inspeccion", "averia", "otro"]);
export type AppointmentKind = z.infer<typeof appointmentKindSchema>;

export const APPOINTMENT_KIND_LABELS: Record<AppointmentKind, string> = {
  visita: "Visita",
  obra: "Obra",
  presupuesto: "Presupuesto",
  revision: "Revisión",
  inspeccion: "Inspección (OCA)",
  averia: "Avería",
  otro: "Otro",
};

export const appointmentSchema = z.object({
  id: z.string().min(1),
  date: isoDate,
  /** "HH:MM" o vacío si es todo el día. */
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .or(z.literal(""))
    .default(""),
  /** Duración en minutos (para el calendario del móvil). */
  durationMin: z.number().int().positive().max(24 * 60).default(60),
  kind: appointmentKindSchema,
  title: requiredText(AGENDA_TEXT_MAX.title),
  clientId: z.string().nullable().default(null),
  installationId: z.string().nullable().default(null),
  done: z.boolean().default(false),
  notes: optionalText,
});
export type Appointment = z.infer<typeof appointmentSchema>;

export const settingsSchema = z.object({
  /** Con cuántos meses de antelación se avisa de una inspección. */
  noticeMonths: z.number().int().min(0).max(24).default(3),
  /** Recibir los avisos también por correo (solo con Pro; hay que activarlo). */
  emailNotices: z.boolean().default(false),
});
export type AgendaSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_AGENDA_SETTINGS: AgendaSettings = { noticeMonths: 3, emailNotices: false };

export const AGENDA_VERSION = 1;

export const agendaSchema = z.object({
  version: z.literal(AGENDA_VERSION),
  clients: z.array(clientSchema).default([]),
  installations: z.array(installationSchema).default([]),
  appointments: z.array(appointmentSchema).default([]),
  settings: settingsSchema.default(DEFAULT_AGENDA_SETTINGS),
});
export type AgendaData = z.infer<typeof agendaSchema>;

export function emptyAgenda(): AgendaData {
  return { version: AGENDA_VERSION, clients: [], installations: [], appointments: [], settings: { ...DEFAULT_AGENDA_SETTINGS } };
}
