// Correcciones de los planos guardadas en la cuenta (Pro con planos).
//
// De cada plano se guardan sus correcciones a mano y sus ajustes (puntos,
// estancias, circuitos, capas, símbolos, plantas, unidades, alturas...) con el
// nombre y el tamaño de sus archivos. El archivo del plano no sale del
// dispositivo: se reconoce por la huella de su contenido (lib/planos/huella.ts)
// y, al abrir el mismo plano en cualquier dispositivo, vuelven sus correcciones.
//
// En la base es el tipo 'plano' de user_docs
// (supabase/migrations/0009_planos.sql): guardar, solo Pro con planos; leer y
// borrar, cualquier plan.

import { cloud, stamp, type CloudApi, type DeleteResult, type PutResult } from "@/lib/nube/api";

export const SAVED_PLAN_VERSION = 1;

/** Tamaño máximo de lo guardado de un plano (lo comprueba también la base). */
export const MAX_SAVED_PLAN_BYTES = 300_000;

/** Planos que puede tener guardados una cuenta (lo comprueba también la base). */
export const MAX_SAVED_PLANS = 500;

export interface SavedPlanFile {
  name: string;
  size: number;
}

export interface SavedPlan {
  v: typeof SAVED_PLAN_VERSION;
  /** Nombre para la lista: el del archivo, o «planta-baja.dxf y 2 más». */
  name: string;
  files: SavedPlanFile[];
  /** Ajustes y correcciones tal como los tiene la página /planos (los comprueba al ponerlos). */
  settings: Record<string, unknown>;
  /** Escala elegida para los PDF. */
  pdfScale: { choice: string; other: string };
  /** Cuántas correcciones lleva (para la lista). */
  corrections: number;
}

export interface SavedPlanEntry {
  id: string;
  /** Fecha del último cambio (ISO). */
  at: string;
  plan: SavedPlan;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Nombre de un conjunto de archivos para la lista. */
export function savedPlanName(files: ReadonlyArray<SavedPlanFile>): string {
  if (files.length === 0) return "Plano";
  if (files.length === 1) return files[0].name;
  return `${files[0].name} y ${files.length - 1} más`;
}

/** Lo guardado de un plano; null si no tiene la forma esperada. */
export function parseSavedPlan(value: unknown): SavedPlan | null {
  if (!isRecord(value) || value.v !== SAVED_PLAN_VERSION || !isRecord(value.settings)) return null;
  const files = Array.isArray(value.files)
    ? value.files
        .filter(isRecord)
        .map((file) => ({ name: typeof file.name === "string" ? file.name.slice(0, 200) : "", size: typeof file.size === "number" && file.size >= 0 ? file.size : 0 }))
    : [];
  const scale = isRecord(value.pdfScale) ? value.pdfScale : {};
  return {
    v: SAVED_PLAN_VERSION,
    name: typeof value.name === "string" && value.name.trim() !== "" ? value.name.slice(0, 300) : savedPlanName(files),
    files,
    settings: value.settings,
    pdfScale: { choice: typeof scale.choice === "string" ? scale.choice : "auto", other: typeof scale.other === "string" ? scale.other : "" },
    corrections: typeof value.corrections === "number" && value.corrections >= 0 ? Math.floor(value.corrections) : 0,
  };
}

/** Bytes que ocupa en la base (para avisar antes de intentar guardarlo). */
export function savedPlanBytes(plan: SavedPlan): number {
  return new TextEncoder().encode(JSON.stringify(plan)).length;
}

/** Lo guardado de ese plano, o null si no hay nada (o está borrado). */
export async function fetchSavedPlan(id: string, api: CloudApi = cloud()): Promise<SavedPlanEntry | null> {
  const [doc] = await api.get("plano", [id]);
  if (!doc || doc.deleted) return null;
  const plan = parseSavedPlan(doc.data);
  return plan ? { id: doc.id, at: doc.at, plan } : null;
}

/** Todos los planos guardados, del más nuevo al más viejo. */
export async function listSavedPlans(api: CloudApi = cloud()): Promise<SavedPlanEntry[]> {
  const alive = (await api.manifest("plano")).filter((entry) => !entry.deleted);
  const docs = await api.get(
    "plano",
    alive.map((entry) => entry.id),
  );
  const entries: SavedPlanEntry[] = [];
  for (const doc of docs) {
    if (doc.deleted) continue;
    const plan = parseSavedPlan(doc.data);
    if (plan) entries.push({ id: doc.id, at: doc.at, plan });
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

/** Guarda (o pone al día) las correcciones de un plano. */
export function putSavedPlan(id: string, plan: SavedPlan, previousAt: string | null, api: CloudApi = cloud()): Promise<PutResult> {
  return api.put("plano", id, plan, stamp(previousAt));
}

/** Quita de la cuenta las correcciones de un plano. */
export function removeSavedPlan(id: string, previousAt: string | null, api: CloudApi = cloud()): Promise<DeleteResult> {
  return api.remove("plano", id, stamp(previousAt));
}
