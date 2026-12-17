// Proyectos: una obra guardada en la cuenta con su expediente (memoria y
// boletín) y, colgando de ella, sus presupuestos, actas y partes. Se abren
// desde cualquier dispositivo. Aquí no hay interfaz: tipos, validación y lo que
// se deduce del expediente.

import { z } from "zod";
import { emptyDossier, parseDossier } from "@/lib/documentos/expediente";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import type { Dossier } from "@/lib/documentos/tipos";

const text = (max: number) => z.string().max(max).default("");

/** Forma de un identificador de proyecto (la misma que exige la base). */
const PROJECT_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

/** ¿Tiene forma de identificador de proyecto? (Para lo que llega en una dirección web.) */
export function isProjectId(value: string): boolean {
  return PROJECT_ID.test(value);
}

/** Lo que se guarda de un proyecto, aparte del expediente (que se valida con su propio esquema). */
const projectEnvelopeSchema = z.object({
  id: z.string().regex(PROJECT_ID),
  name: text(200),
  /** Titular de la instalación, para la lista. */
  client: text(200),
  /** Emplazamiento, para la lista. */
  address: text(300),
  // Tiene que ser un expediente (si le falta algún dato nuevo, se completa al leerlo)
  dossier: z.looseObject({ version: z.literal(1) }),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
});

export interface Project {
  id: string;
  name: string;
  client: string;
  address: string;
  dossier: Dossier;
  createdAt: string;
  updatedAt: string;
}

/** Línea de la lista de proyectos (sin el expediente). */
export interface ProjectSummary {
  id: string;
  name: string;
  client: string;
  address: string;
  /** Fecha del último cambio guardado en la cuenta. */
  at: string;
  /** Su expediente se pagó (documento suelto o plan): sale con el logo y deja guardar sus presupuestos, actas y partes. */
  paid: boolean;
}

/** Lee un proyecto guardado en la cuenta; null si no vale. */
export function parseProject(value: unknown): Project | null {
  const envelope = projectEnvelopeSchema.safeParse(value);
  if (!envelope.success) return null;
  let dossier: Dossier | null;
  try {
    dossier = parseDossier(JSON.stringify(envelope.data.dossier));
  } catch {
    dossier = null;
  }
  if (!dossier) return null;
  const { id, name, client, address, createdAt, updatedAt } = envelope.data;
  return { id, name, client, address, dossier, createdAt, updatedAt };
}

export function newProjectId(): string {
  return `proyecto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Emplazamiento en una línea: «C/ Mayor 1, 46001 València». */
export function siteLine(dossier: Dossier): string {
  const { site } = dossier;
  return [site.address, [site.postalCode, site.town].filter(Boolean).join(" ")]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

/** Nombre que se propone para el proyecto: el titular y la calle, o lo que haya. */
export function suggestProjectName(dossier: Dossier): string {
  const holder = dossier.holder.name.trim();
  const address = dossier.site.address.trim();
  return [holder, address].filter(Boolean).join(" · ").slice(0, 200);
}

/** Monta lo que se guarda de un proyecto a partir del expediente abierto. */
export function buildProject(base: { id: string; name: string; createdAt: string }, dossier: Dossier, updatedAt: string): Project {
  return {
    id: base.id,
    name: base.name.trim().slice(0, 200) || suggestProjectName(dossier) || "Proyecto sin nombre",
    client: dossier.holder.name.trim().slice(0, 200),
    address: siteLine(dossier).slice(0, 300),
    dossier,
    createdAt: base.createdAt,
    updatedAt,
  };
}

/**
 * Texto del que sale la huella del expediente de un proyecto (la misma con la
 * que se cobra el documento); null en los ejemplos, que no se cobran.
 */
export function projectIdentity(dossier: Dossier): string | null {
  return isExampleDossier(dossier) ? null : dossierIdentity(dossier);
}

/**
 * true si en el expediente no hay nada que perder: está como recién abierto.
 * No cuentan la comunidad, la fecha ni la empresa instaladora (que se rellena
 * sola con los datos de la cuenta).
 */
export function isBlankDossier(dossier: Dossier): boolean {
  const blank = emptyDossier(dossier.signature.date);
  const neutral = (value: Dossier) => JSON.stringify({ ...value, region: "valencia", installer: null, signature: { ...value.signature, place: "" } });
  return neutral(dossier) === neutral(blank);
}
