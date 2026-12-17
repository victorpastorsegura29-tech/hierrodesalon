// Qué permite la cuenta de quien ha entrado: su plan de verdad (el que guarda
// la base), cuántos proyectos puede tener y qué expedientes ha pagado. De aquí
// salen el logo en los PDF, los proyectos y lo que se guarda en la cuenta.
//
// La respuesta se guarda en este aparato para que todo siga funcionando sin
// cobertura; la base vuelve a comprobarlo cada vez que se guarda algo.

import { CloudError, cloud, parseAccount, type AccountInfo, type CloudApi, type DocKind } from "@/lib/nube/api";
import { SESSION_CHANGE_EVENT, SESSION_STORAGE_KEY, storedUser } from "./sesion-local";

export const ACCOUNT_STORAGE_KEY = "instalacalc:cuenta:v1";

/** Cada cuánto se vuelve a preguntar por el plan mientras la web está abierta. */
const MAX_AGE_MS = 5 * 60 * 1000;

export interface AccountSnapshot {
  /** Quién ha entrado en este navegador; null = invitado. */
  user: { id: string; email: string } | null;
  /** Lo que permite su plan; null = aún no se sabe (cargando, o sin conexión la primera vez). */
  account: AccountInfo | null;
  /** true mientras se pregunta a la cuenta. */
  loading: boolean;
}

const GUEST: AccountSnapshot = { user: null, account: null, loading: false };

let snapshot: AccountSnapshot = GUEST;
let started = false;
let loadedAt = 0;
let pending: Promise<void> | null = null;
/** De qué cuenta es la pregunta en marcha. */
let pendingFor: string | null = null;
const listeners = new Set<() => void>();

function emit(next: AccountSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function readCache(userId: string): AccountInfo | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: unknown; account?: unknown } | null;
    if (!parsed || parsed.userId !== userId) return null;
    const account = parsed.account as Partial<AccountInfo> | null;
    if (!account) return null;
    // Se guarda con los nombres de la web; se valida igual que la respuesta de la base
    return parseAccount({
      plan: account.plan,
      plan_status: account.planStatus,
      credits: account.credits,
      pro: account.pro,
      pack: account.pack,
      project_limit: account.projectLimit,
      projects: account.projects,
      paid_keys: account.paidKeys,
    });
  } catch {
    return null;
  }
}

function writeCache(userId: string, account: AccountInfo): void {
  try {
    localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify({ userId, account }));
  } catch {
    // Sin sitio o en modo privado: se pregunta otra vez la próxima vez
  }
}

/** Mira quién ha entrado y, si hace falta, pregunta a la cuenta. */
function sync(force: boolean, api: CloudApi = cloud()): Promise<void> {
  const user = storedUser();
  if (!user) {
    loadedAt = 0;
    if (snapshot !== GUEST) emit(GUEST);
    return Promise.resolve();
  }
  const sameUser = snapshot.user?.id === user.id;
  if (!sameUser) {
    loadedAt = 0;
    emit({ user, account: readCache(user.id), loading: false });
  }
  if (!force && sameUser && snapshot.account && Date.now() - loadedAt < MAX_AGE_MS) return Promise.resolve();
  // Una pregunta en marcha sirve solo si es de esta misma cuenta (si se ha
  // cambiado de cuenta a mitad, su respuesta se tira y hay que preguntar otra vez)
  if (pending && pendingFor === user.id) return pending;

  emit({ ...snapshot, loading: true });
  pendingFor = user.id;
  const request: Promise<void> = api
    .account()
    .then((account) => {
      // Mientras se preguntaba puede haber salido o entrado otra persona
      if (storedUser()?.id !== user.id) return;
      loadedAt = Date.now();
      writeCache(user.id, account);
      emit({ user, account, loading: false });
    })
    .catch((error: unknown) => {
      if (error instanceof CloudError && error.code === "guest" && !storedUser()) {
        emit(GUEST);
        return;
      }
      // Sin conexión o con un fallo: vale lo último que se supo
      if (snapshot.user?.id === user.id) emit({ ...snapshot, loading: false });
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

function start(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const onChange = () => void sync(false);
  window.addEventListener(SESSION_CHANGE_EVENT, onChange);
  window.addEventListener("storage", (event) => {
    if (event.key === SESSION_STORAGE_KEY || event.key === null) onChange();
  });
  window.addEventListener("online", () => void sync(true));
  void sync(false);
}

/** Para `useSyncExternalStore`. */
export function subscribeAccount(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let primed = false;

/**
 * Primera lectura en el navegador: quién ha entrado y lo último que se supo de
 * su plan salen de este aparato al momento, sin esperar a la cuenta (así no se
 * ve un instante como «invitado» a quien ya ha entrado).
 */
function prime(): void {
  if (primed || typeof window === "undefined") return;
  primed = true;
  const user = storedUser();
  if (user && snapshot === GUEST) snapshot = { user, account: readCache(user.id), loading: false };
}

export function accountSnapshot(): AccountSnapshot {
  prime();
  return snapshot;
}

/** En el servidor (al generar la web) no hay nadie dentro. */
export function serverAccountSnapshot(): AccountSnapshot {
  return GUEST;
}

/** Vuelve a preguntar a la cuenta (después de comprar, de guardar un proyecto...). */
export function refreshAccount(api?: CloudApi): Promise<void> {
  start();
  return sync(true, api);
}

/** Solo para las pruebas: deja el almacén como al abrir la web. */
export function resetAccountStore(): void {
  snapshot = GUEST;
  loadedAt = 0;
  pending = null;
  primed = false;
}

// ---------------------------------------------------------------------------
// Qué deja hacer cada plan (config/planes.ts). La base aplica las mismas
// reglas al guardar; esto solo sirve para no ofrecer lo que va a rechazar.
// ---------------------------------------------------------------------------

/** ¿Ese expediente sale con el logo propio y sin la marca de InstalaCalc? */
export function hasOwnBranding(account: AccountInfo | null, docKey?: string | null): boolean {
  if (!account) return false;
  return account.pro || (docKey != null && account.paidKeys.includes(docKey));
}

/** ¿El plan deja guardar esto en la cuenta? `projectPaid`: pertenece a un proyecto con el expediente pagado. */
export function canStoreInAccount(kind: DocKind, account: AccountInfo | null, projectPaid = false): boolean {
  if (!account) return false;
  switch (kind) {
    case "marca":
    case "proyecto":
      return true;
    case "acta":
    case "parte":
    case "presupuesto":
      return account.pro || projectPaid;
    case "agenda":
    case "tarifa":
      return account.pro;
    case "plano":
      return account.plan === "proPlanos";
  }
}

/** Proyectos que aún puede crear; null = sin límite. */
export function projectsLeft(account: AccountInfo, current = account.projects): number | null {
  return account.projectLimit === null ? null : Math.max(0, account.projectLimit - current);
}
