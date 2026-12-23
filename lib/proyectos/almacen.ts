// Proyectos guardados en la cuenta: la lista (que se recuerda en este aparato
// para verla sin cobertura), crear, abrir, guardar, renombrar y borrar. Los
// proyectos viven en la cuenta; en el aparato solo queda la lista y el que
// está abierto en /documentos, enlazado con `ProjectLink`.

import { deleteVersionsOf } from "@/lib/dispositivo/versiones";
import { refreshAccount } from "@/lib/cuentas/cuenta";
import { sha256Hex } from "@/lib/cuentas/limites";
import { SESSION_CHANGE_EVENT, SESSION_STORAGE_KEY, storedUser } from "@/lib/cuentas/sesion-local";
import { DOSSIER_DRAFT_KEY } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";
import { CloudError, cloud, stamp, type CloudApi, type ManifestEntry } from "@/lib/nube/api";
import { buildProject, newProjectId, parseProject, projectIdentity, type Project, type ProjectSummary } from "./proyectos";

export const PROJECT_INDEX_KEY = "instalacalc:proyectos:indice:v1";
export const PROJECT_LINK_KEY = "instalacalc:documentos:proyecto:v1";

/** El proyecto abierto en /documentos: a cuál pertenece el borrador y qué versión de la cuenta tiene. */
export interface ProjectLink {
  /** Cuenta a la que pertenece. */
  owner: string;
  id: string;
  name: string;
  createdAt: string;
  /** Versión de la cuenta sobre la que se trabaja (fecha de su último cambio guardado). */
  at: string;
  /** Hay cambios en este aparato que aún no están en la cuenta. */
  dirty: boolean;
}

export type ProjectsStatus = "idle" | "loading" | "ready" | "offline" | "error";

export interface ProjectsSnapshot {
  /** Proyectos de quien ha entrado, el más reciente primero; null = aún no se sabe. */
  list: ProjectSummary[] | null;
  status: ProjectsStatus;
}

const EMPTY: ProjectsSnapshot = { list: null, status: "idle" };

let snapshot: ProjectsSnapshot = EMPTY;
let loadedFor: string | null | undefined;
let pending: Promise<void> | null = null;
/** De qué cuenta es la lista que se está pidiendo. */
let pendingFor: string | null = null;
let started = false;
const listeners = new Set<() => void>();

function emit(next: ProjectsSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function readIndex(userId: string): ProjectSummary[] | null {
  try {
    const raw = localStorage.getItem(PROJECT_INDEX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { owner?: unknown; list?: unknown } | null;
    if (!parsed || parsed.owner !== userId || !Array.isArray(parsed.list)) return null;
    return parsed.list.filter(
      (item): item is ProjectSummary =>
        item !== null && typeof item === "object" && typeof item.id === "string" && typeof item.name === "string" && typeof item.at === "string",
    );
  } catch {
    return null;
  }
}

function writeIndex(userId: string, list: ProjectSummary[]): void {
  try {
    localStorage.setItem(PROJECT_INDEX_KEY, JSON.stringify({ owner: userId, list }));
  } catch {
    // Sin sitio: la lista se vuelve a pedir la próxima vez
  }
}

function setList(userId: string, list: ProjectSummary[], status: ProjectsStatus = "ready"): void {
  const sorted = [...list].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  writeIndex(userId, sorted);
  if (storedUser()?.id === userId) emit({ list: sorted, status });
}

function load(silent = false): void {
  const userId = storedUser()?.id ?? null;
  if (loadedFor === userId) return;
  loadedFor = userId;
  const next: ProjectsSnapshot = { list: userId ? readIndex(userId) : null, status: "idle" };
  // En la primera lectura (mientras se pinta) no se avisa a nadie: solo se deja puesto
  if (silent) snapshot = next;
  else emit(next);
}

function summary(entry: ManifestEntry): ProjectSummary {
  return {
    id: entry.id,
    name: entry.meta?.name || "Proyecto sin nombre",
    client: entry.meta?.client ?? "",
    address: entry.meta?.address ?? "",
    at: entry.at,
    paid: entry.meta?.paid === true,
  };
}

/** Pide la lista de proyectos a la cuenta. */
export function refreshProjects(api: CloudApi = cloud()): Promise<void> {
  load();
  const user = storedUser();
  if (!user) return Promise.resolve();
  // Una petición en marcha sirve solo si es de esta misma cuenta
  if (pending && pendingFor === user.id) return pending;
  emit({ ...snapshot, status: "loading" });
  pendingFor = user.id;
  const request: Promise<void> = api
    .manifest("proyecto")
    .then((entries) => {
      setList(
        user.id,
        entries.filter((entry) => !entry.deleted).map(summary),
      );
    })
    .catch((error: unknown) => {
      if (storedUser()?.id !== user.id) return;
      emit({ ...snapshot, status: error instanceof CloudError && error.code === "offline" ? "offline" : "error" });
    })
    .finally(() => {
      if (pending === request) {
        pending = null;
        pendingFor = null;
      }
    });
  pending = request;
  return request;
}

/** Para `useSyncExternalStore`: al suscribirse por primera vez se pide la lista. */
export function subscribeProjects(listener: () => void): () => void {
  listeners.add(listener);
  if (!started && typeof window !== "undefined") {
    started = true;
    const refresh = () => {
      load();
      void refreshProjects();
    };
    window.addEventListener(SESSION_CHANGE_EVENT, refresh);
    window.addEventListener("storage", (event) => {
      if (event.key === SESSION_STORAGE_KEY || event.key === null) refresh();
    });
    window.addEventListener("online", () => void refreshProjects());
    refresh();
  }
  return () => listeners.delete(listener);
}

export function projectsSnapshot(): ProjectsSnapshot {
  // La última lista vista en este aparato sale desde el primer pintado
  if (loadedFor === undefined && typeof window !== "undefined") load(true);
  return snapshot;
}

export function serverProjectsSnapshot(): ProjectsSnapshot {
  return EMPTY;
}

/** Solo para las pruebas: deja el almacén como al abrir la web. */
export function resetProjectsStore(): void {
  snapshot = EMPTY;
  loadedFor = undefined;
  pending = null;
  started = false;
}

function upsertSummary(userId: string, item: ProjectSummary): void {
  const list = (snapshot.list ?? readIndex(userId) ?? []).filter((entry) => entry.id !== item.id);
  setList(userId, [item, ...list], snapshot.status === "idle" ? "ready" : snapshot.status);
}

function dropSummary(userId: string, id: string): void {
  const list = snapshot.list ?? readIndex(userId);
  if (list) setList(userId, list.filter((entry) => entry.id !== id), snapshot.status === "idle" ? "ready" : snapshot.status);
}

// ---------------------------------------------------------------------------
// El proyecto abierto en /documentos
// ---------------------------------------------------------------------------

/** El enlace guardado en este aparato, si es de quien ha entrado. */
export function readLink(): ProjectLink | null {
  const user = storedUser();
  if (!user) return null;
  try {
    const raw = localStorage.getItem(PROJECT_LINK_KEY);
    if (!raw) return null;
    const link = JSON.parse(raw) as Partial<ProjectLink> | null;
    if (!link || link.owner !== user.id || typeof link.id !== "string" || typeof link.at !== "string") return null;
    return {
      owner: user.id,
      id: link.id,
      name: typeof link.name === "string" ? link.name : "",
      createdAt: typeof link.createdAt === "string" ? link.createdAt : link.at,
      at: link.at,
      dirty: link.dirty === true,
    };
  } catch {
    return null;
  }
}

export function writeLink(link: ProjectLink | null): void {
  try {
    if (link) localStorage.setItem(PROJECT_LINK_KEY, JSON.stringify(link));
    else localStorage.removeItem(PROJECT_LINK_KEY);
  } catch {
    // Sin almacenamiento: el enlace vale mientras la página siga abierta
  }
}

/** Huella del expediente para la cuenta (null en los ejemplos). */
async function docKeyOf(dossier: Dossier): Promise<string | null> {
  const identity = projectIdentity(dossier);
  if (identity === null) return null;
  try {
    return await sha256Hex(identity);
  } catch {
    return null;
  }
}

export type ProjectFailure =
  /** No hay nadie dentro. */
  | { ok: false; reason: "guest" }
  /** Sin conexión: se reintenta al volver. */
  | { ok: false; reason: "offline" }
  /** Ya tiene todos los proyectos que permite su plan. */
  | { ok: false; reason: "limit"; limit: number | null }
  /** En la cuenta hay otra versión (cambiada o borrada desde otro aparato). */
  | { ok: false; reason: "conflict"; deleted: boolean; at: string | null }
  /** El expediente pesa demasiado, o la cuenta ha dado un error. */
  | { ok: false; reason: "size" | "error" };

export type ProjectSaved = { ok: true; link: ProjectLink };

function failure(error: unknown): ProjectFailure {
  if (error instanceof CloudError && (error.code === "guest" || error.code === "offline")) return { ok: false, reason: error.code };
  return { ok: false, reason: "error" };
}

async function put(link: ProjectLink, dossier: Dossier, api: CloudApi, expected: string | null): Promise<ProjectSaved | ProjectFailure> {
  const at = stamp(link.at);
  const project = buildProject(link, dossier, at);
  try {
    const result = await api.put("proyecto", link.id, project, at, { docKey: await docKeyOf(dossier), expected });
    if (result.ok) {
      const saved: ProjectLink = { ...link, name: project.name, at: result.at, dirty: false };
      upsertSummary(link.owner, {
        id: link.id,
        name: project.name,
        client: project.client,
        address: project.address,
        at: result.at,
        paid: snapshot.list?.find((entry) => entry.id === link.id)?.paid ?? false,
      });
      return { ok: true, link: saved };
    }
    switch (result.reason) {
      case "limit":
        return { ok: false, reason: "limit", limit: result.limit ?? null };
      case "conflict":
      case "stale":
        return { ok: false, reason: "conflict", deleted: result.deleted === true, at: result.at ?? null };
      case "size":
        return { ok: false, reason: "size" };
      default:
        return { ok: false, reason: "error" };
    }
  } catch (error) {
    return failure(error);
  }
}

/** Crea un proyecto en la cuenta con el expediente abierto. La base aplica el límite del plan. */
export async function createProject(dossier: Dossier, name: string, api: CloudApi = cloud()): Promise<ProjectSaved | ProjectFailure> {
  const user = storedUser();
  if (!user) return { ok: false, reason: "guest" };
  // La fecha «de antes» es la de inicio de los tiempos: así la del proyecto nuevo es la de ahora
  const link: ProjectLink = { owner: user.id, id: newProjectId(), name, createdAt: stamp(), at: new Date(0).toISOString(), dirty: true };
  const result = await put(link, dossier, api, null);
  if (result.ok) void refreshAccount(api);
  return result;
}

/**
 * Guarda en la cuenta los cambios del proyecto abierto. Si otro aparato lo ha
 * cambiado o borrado entretanto responde `conflict` y no guarda, salvo con
 * `force`, que deja esta versión como la buena.
 */
export async function pushProject(link: ProjectLink, dossier: Dossier, api: CloudApi = cloud(), force = false): Promise<ProjectSaved | ProjectFailure> {
  if (storedUser()?.id !== link.owner) return { ok: false, reason: "guest" };
  if (!force) return put(link, dossier, api, link.at);
  // A la fuerza: la fecha tiene que ser posterior a la que haya en la cuenta
  let base = link.at;
  try {
    const [remote] = await api.get("proyecto", [link.id]);
    if (remote && remote.at > base) base = remote.at;
  } catch (error) {
    return failure(error);
  }
  const result = await put({ ...link, at: base }, dossier, api, null);
  if (result.ok) void refreshAccount(api);
  return result;
}

/** Trae un proyecto de la cuenta. null si no existe o está borrado. Lanza `CloudError` sin conexión. */
export async function fetchProject(id: string, api: CloudApi = cloud()): Promise<{ project: Project; at: string } | null> {
  const [doc] = await api.get("proyecto", [id]);
  if (!doc || doc.deleted) return null;
  const project = parseProject(doc.data);
  return project ? { project, at: doc.at } : null;
}

/** Cambia el nombre de un proyecto sin tocar su expediente. */
export async function renameProject(id: string, name: string, api: CloudApi = cloud()): Promise<{ ok: true } | ProjectFailure> {
  const user = storedUser();
  if (!user) return { ok: false, reason: "guest" };
  try {
    const found = await fetchProject(id, api);
    if (!found) return { ok: false, reason: "conflict", deleted: true, at: null };
    const link: ProjectLink = { owner: user.id, id, name, createdAt: found.project.createdAt, at: found.at, dirty: true };
    const result = await put(link, found.project.dossier, api, found.at);
    if (!result.ok) return result;
    // Si es el que está abierto en /documentos, su enlace sigue al día
    const open = readLink();
    if (open && open.id === id && open.at === found.at) writeLink({ ...open, name: result.link.name, at: result.link.at });
    else if (open && open.id === id) writeLink({ ...open, name: result.link.name });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Borra un proyecto de la cuenta (sus presupuestos, actas y partes no se borran). */
export async function deleteProject(id: string, api: CloudApi = cloud()): Promise<{ ok: true } | ProjectFailure> {
  const user = storedUser();
  if (!user) return { ok: false, reason: "guest" };
  try {
    // La fecha del borrado tiene que ser posterior a la del último cambio
    const [remote] = await api.get("proyecto", [id]);
    const result = await api.remove("proyecto", id, stamp(remote?.at));
    if (!result.ok) return { ok: false, reason: "error" };
    dropSummary(user.id, id);
    void deleteVersionsOf(`memoria:proyecto-${id}`).catch(() => {});
    if (readLink()?.id === id) writeLink(null);
    void refreshAccount(api);
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Deja un proyecto como borrador de /documentos, enlazado, para abrirlo allí. */
export function placeInDocuments(project: Project, at: string): boolean {
  const user = storedUser();
  if (!user) return false;
  try {
    localStorage.setItem(DOSSIER_DRAFT_KEY, JSON.stringify(project.dossier));
  } catch {
    return false;
  }
  writeLink({ owner: user.id, id: project.id, name: project.name, createdAt: project.createdAt, at, dirty: false });
  return true;
}
