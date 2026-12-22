"use client";

// La memoria de cada obra en el almacenamiento del navegador (ver
// lib/obras/memorias.ts): se guarda junto al borrador de Memorias cuando el
// borrador es de una obra de la agenda.

import type { Dossier } from "@/lib/documentos/tipos";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { OBRA_DOSSIERS_KEY, parseObraDossiers, removeObraDossier, serializeObraDossiers, upsertObraDossier, type ObraDossier } from "@/lib/obras/memorias";
import type { ProjectLink } from "@/lib/proyectos/almacen";

export function loadObraDossiers(): ObraDossier[] {
  try {
    return parseObraDossiers(window.localStorage.getItem(OBRA_DOSSIERS_KEY));
  } catch {
    return [];
  }
}

export function writeObraDossiers(list: ReadonlyArray<ObraDossier>): LocalSaveProblem | null {
  return saveLocal(OBRA_DOSSIERS_KEY, serializeObraDossiers(list));
}

/** Guarda la memoria con su obra, si es de una. */
export function saveObraDossier(dossier: Dossier, project: ProjectLink | null): LocalSaveProblem | null {
  const installationId = dossier.agenda?.installationId;
  if (!installationId) return null;
  return writeObraDossiers(upsertObraDossier(loadObraDossiers(), { installationId, at: new Date().toISOString(), dossier, project }));
}

/** La obra deja de tener esta memoria (se ha separado de ella). */
export function forgetObraDossier(installationId: string): void {
  const list = loadObraDossiers();
  if (list.some((entry) => entry.installationId === installationId)) writeObraDossiers(removeObraDossier(list, installationId));
}
