// La memoria de cada obra de la agenda, guardada en el dispositivo. Memorias
// trabaja con un solo borrador: al pasar a otra obra, el de la anterior se
// queda aquí y vuelve a abrirse tal cual desde su ficha. Si era un proyecto
// de la cuenta, se guarda también con qué proyecto iba.
//
// Aquí no hay interfaz: lectura, validación y cambios de la lista.

import { z } from "zod";
import { parseDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";
import type { ProjectLink } from "@/lib/proyectos/almacen";

export const OBRA_DOSSIERS_KEY = "instalacalc:obras:memorias:v1";
/** El borrador que había en Memorias antes de abrir la de una obra, para poder volver a él. */
export const PREVIOUS_DOSSIER_KEY = "instalacalc:documentos:anterior:v1";
/**
 * Tope de lectura, por si llega una lista desmesurada. No se borra ninguna
 * memoria para hacer sitio: si el dispositivo se llena, guardar avisa.
 */
export const MAX_OBRA_DOSSIERS = 500;

const ID = /^[A-Za-z0-9_.:-]{1,80}$/;

const projectSchema = z.object({
  owner: z.string().min(1).max(80),
  id: z.string().regex(ID),
  name: z.string().max(200),
  createdAt: z.string().max(40),
  at: z.string().max(40),
  dirty: z.boolean(),
});

const entrySchema = z.object({
  installationId: z.string().regex(ID),
  at: z.string().max(40),
  dossier: z.looseObject({ version: z.literal(1) }),
  project: projectSchema.nullable().default(null),
});

export interface ObraDossier {
  installationId: string;
  /** Fecha ISO del último cambio guardado. */
  at: string;
  dossier: Dossier;
  /** Proyecto de la cuenta con el que iba, si iba con uno. */
  project: ProjectLink | null;
}

function parseEntry(value: unknown): ObraDossier | null {
  const parsed = entrySchema.safeParse(value);
  if (!parsed.success) return null;
  const dossier = parseDossier(JSON.stringify(parsed.data.dossier));
  if (!dossier) return null;
  return { installationId: parsed.data.installationId, at: parsed.data.at, dossier, project: parsed.data.project };
}

/** Lee la lista guardada; vacía si no hay o no se puede leer. */
export function parseObraDossiers(raw: string | null): ObraDossier[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: ObraDossier[] = [];
    for (const item of value) {
      const entry = parseEntry(item);
      if (!entry || seen.has(entry.installationId)) continue;
      seen.add(entry.installationId);
      out.push(entry);
    }
    return out.slice(0, MAX_OBRA_DOSSIERS);
  } catch {
    return [];
  }
}

/** La memoria guardada de una obra, si la hay. */
export function obraDossier(list: ReadonlyArray<ObraDossier>, installationId: string): ObraDossier | undefined {
  return list.find((entry) => entry.installationId === installationId);
}

/** Guarda (o sustituye) la memoria de una obra, la más reciente primero. */
export function upsertObraDossier(list: ReadonlyArray<ObraDossier>, entry: ObraDossier): ObraDossier[] {
  return [entry, ...list.filter((item) => item.installationId !== entry.installationId)];
}

/** Quita la memoria guardada de una obra. */
export function removeObraDossier(list: ReadonlyArray<ObraDossier>, installationId: string): ObraDossier[] {
  return list.filter((item) => item.installationId !== installationId);
}

export function serializeObraDossiers(list: ReadonlyArray<ObraDossier>): string {
  return JSON.stringify(list);
}

/** Borrador anterior a abrir la memoria de una obra. */
export interface PreviousDossier {
  dossier: Dossier;
  project: ProjectLink | null;
  at: string;
}

export function parsePreviousDossier(raw: string | null): PreviousDossier | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { dossier?: unknown; project?: unknown; at?: unknown } | null;
    if (!value || typeof value !== "object" || typeof value.at !== "string") return null;
    const dossier = parseDossier(JSON.stringify(value.dossier ?? null));
    if (!dossier) return null;
    const project = projectSchema.safeParse(value.project);
    return { dossier, project: project.success ? project.data : null, at: value.at };
  } catch {
    return null;
  }
}
