// El borrador y el proyecto enlazado son dos claves sueltas del navegador que
// comparten todas las pestañas. Aquí cada pestaña recuerda cómo las dejó, para
// no escribir encima si otra ha abierto o cambiado un expediente entretanto.

import { DOSSIER_DRAFT_KEY } from "@/lib/documentos/expediente";
import { PROJECT_LINK_KEY } from "@/lib/proyectos/almacen";

export interface DraftClaim {
  /** Otra pestaña ha cambiado el borrador o el proyecto desde la última vez que los tocó esta. */
  lost: () => boolean;
  /** Lo que hay guardado ahora es de esta pestaña. */
  claim: () => void;
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** El proyecto enlazado, sin mirar de qué cuenta es: salir de la cuenta no es cambiar de expediente. */
function storedProjectId(): string | null {
  try {
    const link = JSON.parse(read(PROJECT_LINK_KEY) ?? "null") as { id?: unknown } | null;
    return typeof link?.id === "string" ? link.id : null;
  } catch {
    return null;
  }
}

export function claimDraft(): DraftClaim {
  let draft: string | null = null;
  let projectId: string | null = null;
  const claim = () => {
    draft = read(DOSSIER_DRAFT_KEY);
    projectId = storedProjectId();
  };
  claim();
  return {
    claim,
    // Lo borrado no cuenta: no hay nada de otro que se pueda pisar
    lost: () => {
      const storedDraft = read(DOSSIER_DRAFT_KEY);
      const storedProject = storedProjectId();
      return (storedDraft !== null && storedDraft !== draft) || (storedProject !== null && storedProject !== projectId);
    },
  };
}
