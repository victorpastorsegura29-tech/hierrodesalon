import type { Dossier } from "@/lib/documentos/tipos";

/** Cambia el expediente: recibe una copia y la modifica en el sitio. */
export type UpdateDossier = (recipe: (draft: Dossier) => void) => void;
