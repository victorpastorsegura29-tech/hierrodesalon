// Abrir en Memorias la memoria de una obra de la agenda (desde su ficha): el
// borrador que había se guarda con su obra o, si no tenía, se aparta para
// poder volver a él. Aquí solo se decide qué queda abierto; guardar en el
// navegador lo hace la página.

import type { AgendaData } from "@/lib/agenda/tipos";
import { isExampleDossier } from "@/lib/documentos/huella";
import { KIND_NAMES } from "@/lib/documentos/modelos/hojas";
import type { Dossier, InstallationKind as DossierKind } from "@/lib/documentos/tipos";
import type { InstallationKind as AgendaKind } from "@/lib/normativa/itc-bt-05";
import type { ProjectLink } from "@/lib/proyectos/almacen";
import { isBlankDossier } from "@/lib/proyectos/proyectos";
import { obraDossier, upsertObraDossier, type ObraDossier, type PreviousDossier } from "./memorias";
import { dossierWithAgenda, linkedChoice } from "./obra";

/** Clase de la memoria que corresponde a cada tipo de la agenda, cuando no hay duda. */
const DOSSIER_KIND: Partial<Record<AgendaKind, { kind: DossierKind; fireRisk?: boolean }>> = {
  vivienda: { kind: "dwelling" },
  "zonas-comunes": { kind: "commonServices" },
  "local-oficina": { kind: "premises" },
  "publica-concurrencia": { kind: "publicPremises" },
  industrial: { kind: "industry" },
  "riesgo-incendio": { kind: "premises", fireRisk: true },
  "alumbrado-exterior": { kind: "outdoorLighting" },
};

/** Memoria nueva para una obra: la clase de instalación sale de su tipo en la agenda, si se sabe. */
export function dossierForAgendaKind(blank: Dossier, kind: AgendaKind): Dossier {
  const target = DOSSIER_KIND[kind];
  if (!target || (target.kind === blank.kind && !target.fireRisk)) return blank;
  const next = structuredClone(blank);
  next.kind = target.kind;
  next.fireRisk = target.fireRisk === true;
  if (target.kind !== "dwelling" && target.kind !== "detachedDwelling") next.site.use = KIND_NAMES[target.kind];
  return next;
}

/** ¿Hay algo en este borrador que se perdería al cambiarlo por otro? */
export function worthKeeping(dossier: Dossier): boolean {
  return !isBlankDossier(dossier) && !isExampleDossier(dossier);
}

export interface OpenObraInput {
  /** Borrador abierto en Memorias y el proyecto de la cuenta con el que va (si va con uno). */
  draft: Dossier;
  draftProject: ProjectLink | null;
  /** Memorias guardadas de las obras. */
  list: ReadonlyArray<ObraDossier>;
  agenda: AgendaData;
  installationId: string;
  /** Memoria en blanco con la comunidad y la empresa de siempre, por si la obra no tiene ninguna. */
  blank: Dossier;
  now: string;
}

export type OpenObraResult =
  | { kind: "sin-obra" }
  | { kind: "ya-abierta" }
  | {
      kind: "abrir";
      dossier: Dossier;
      project: ProjectLink | null;
      list: ObraDossier[];
      /** Borrador sin obra que había abierto, para poder volver a él. */
      previous: PreviousDossier | null;
      /** Obra de la memoria que había abierta (queda guardada con ella). */
      previousObraId: string | null;
      /** La obra no tenía memoria: se empieza con los datos de la agenda. */
      created: boolean;
    };

export function openObra(input: OpenObraInput): OpenObraResult {
  const installation = input.agenda.installations.find((item) => item.id === input.installationId);
  const choice = installation ? linkedChoice(input.agenda, { clientId: installation.clientId, installationId: installation.id }) : null;
  if (!installation || !choice) return { kind: "sin-obra" };
  if (input.draft.agenda?.installationId === input.installationId) return { kind: "ya-abierta" };

  let list = [...input.list];
  let previous: PreviousDossier | null = null;
  const previousObraId = input.draft.agenda?.installationId ?? null;
  if (previousObraId) {
    // La memoria abierta es de otra obra: se queda guardada con ella, tal cual
    list = upsertObraDossier(list, { installationId: previousObraId, at: input.now, dossier: input.draft, project: input.draftProject });
  } else if (worthKeeping(input.draft) || input.draftProject) {
    previous = { dossier: input.draft, project: input.draftProject, at: input.now };
  }

  const saved = obraDossier(list, input.installationId);
  if (saved) {
    // Por si la ficha de la agenda ha cambiado de cliente, la unión se rehace
    const dossier = { ...saved.dossier, agenda: { clientId: choice.client.id, installationId: installation.id } };
    return { kind: "abrir", dossier, project: saved.project, list, previous, previousObraId, created: false };
  }
  const dossier = dossierWithAgenda(dossierForAgendaKind(input.blank, installation.kind), choice);
  return { kind: "abrir", dossier, project: null, list, previous, previousObraId, created: true };
}
