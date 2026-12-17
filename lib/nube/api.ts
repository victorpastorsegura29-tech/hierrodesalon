// Lo que cada usuario guarda en su cuenta, visto desde el navegador: su logo y
// su empresa, sus proyectos, presupuestos, actas y partes, su agenda, sus
// precios y las correcciones de sus planos. Todo pasa por las funciones de la base
// (supabase/migrations/0005_datos_de_la_cuenta.sql), que usan siempre la
// cuenta de quien ha entrado y aplican los límites de su plan.
//
// Aquí no hay interfaz. La conexión se pasa como una función (`Rpc`) para que
// las pruebas puedan usar la base de verdad sin navegador.

import { hasStoredSession } from "@/lib/cuentas/sesion-local";

/** Tipos de dato que se guardan en la cuenta. */
export type DocKind = "marca" | "proyecto" | "acta" | "parte" | "presupuesto" | "agenda" | "tarifa" | "plano";

/** Llama a una función de la base con la sesión de quien ha entrado y devuelve su respuesta. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

/**
 * Por qué no se ha podido hablar con la cuenta:
 *  · `guest`: no hay nadie dentro (o la sesión ha caducado).
 *  · `offline`: sin conexión; se reintenta más tarde.
 *  · `server`: la base ha respondido con un error.
 */
export class CloudError extends Error {
  constructor(
    readonly code: "guest" | "offline" | "server",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "CloudError";
  }
}

/** Lo que la cuenta permite, según su plan (función `my_account`). */
export interface AccountInfo {
  plan: "free" | "pro" | "proPlanos";
  planStatus: string | null;
  /** Documentos sueltos que le quedan. */
  credits: number;
  /** Pro o Pro con planos. */
  pro: boolean;
  /** Ha comprado documentos sueltos alguna vez. */
  pack: boolean;
  /** Proyectos que puede tener guardados; null = sin límite. */
  projectLimit: number | null;
  /** Proyectos que tiene guardados ahora. */
  projects: number;
  /** Huellas de los expedientes pagados (documento suelto o plan): salen con su logo y sin marca. */
  paidKeys: string[];
}

/** Una línea del índice de lo guardado (sin los datos). */
export interface ManifestEntry {
  id: string;
  /** Fecha del último cambio (ISO con milisegundos). */
  at: string;
  deleted: boolean;
  projectId: string | null;
  docKey: string | null;
  /** Solo en proyectos: lo justo para pintar la lista. */
  meta: { name: string; client: string; address: string; paid: boolean } | null;
}

/** Un elemento guardado, con sus datos. */
export interface CloudDoc {
  id: string;
  at: string;
  deleted: boolean;
  projectId: string | null;
  docKey: string | null;
  data: unknown;
}

/** Por qué la cuenta no ha guardado algo. */
export type PutRefusal = "plan" | "limit" | "stale" | "conflict" | "size" | "full" | "clock";

export type PutResult =
  | { ok: true; at: string }
  | {
      ok: false;
      reason: PutRefusal;
      /** Fecha de la versión que hay en la cuenta (`stale` y `conflict`). */
      at?: string;
      /** En la cuenta está borrado (`stale` y `conflict`). */
      deleted?: boolean;
      /** Proyectos que permite el plan (`limit`). */
      limit?: number;
    };

export type DeleteResult = { ok: true } | { ok: false; reason: "stale" | "clock"; at?: string };

export interface PutOptions {
  /** Proyecto al que pertenece (actas, partes y presupuestos). */
  projectId?: string | null;
  /** Huella del expediente (proyectos). */
  docKey?: string | null;
  /**
   * Versión que se espera encontrar en la cuenta: si es otra, responde
   * `conflict` y no guarda. Con `EXPECT_NONE` se espera que no haya nada.
   */
  expected?: string | null;
}

/** Para `expected`: en la cuenta no debería haber nada todavía (primer guardado). */
export const EXPECT_NONE = "1970-01-01T00:00:00.000Z";

const REFUSALS: ReadonlySet<string> = new Set(["plan", "limit", "stale", "conflict", "size", "full", "clock"]);

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** Lee la respuesta de `my_account`; null si no tiene la forma esperada. */
export function parseAccount(value: unknown): AccountInfo | null {
  const raw = record(value);
  const plan = raw.plan;
  if (plan !== "free" && plan !== "pro" && plan !== "proPlanos") return null;
  const limit = raw.project_limit;
  return {
    plan,
    planStatus: strOrNull(raw.plan_status),
    credits: typeof raw.credits === "number" && raw.credits > 0 ? Math.floor(raw.credits) : 0,
    pro: raw.pro === true,
    pack: raw.pack === true,
    projectLimit: typeof limit === "number" && Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : null,
    projects: typeof raw.projects === "number" && raw.projects > 0 ? Math.floor(raw.projects) : 0,
    paidKeys: Array.isArray(raw.paid_keys) ? raw.paid_keys.filter((key): key is string => typeof key === "string") : [],
  };
}

function parseEntry(value: unknown): ManifestEntry | null {
  const raw = record(value);
  if (typeof raw.id !== "string" || typeof raw.at !== "string") return null;
  const meta = raw.meta === null || raw.meta === undefined ? null : record(raw.meta);
  return {
    id: raw.id,
    at: raw.at,
    deleted: raw.deleted === true,
    projectId: strOrNull(raw.project_id),
    docKey: strOrNull(raw.doc_key),
    meta: meta ? { name: str(meta.name), client: str(meta.client), address: str(meta.address), paid: meta.paid === true } : null,
  };
}

function parseDoc(value: unknown): CloudDoc | null {
  const raw = record(value);
  if (typeof raw.id !== "string" || typeof raw.at !== "string") return null;
  return { id: raw.id, at: raw.at, deleted: raw.deleted === true, projectId: strOrNull(raw.project_id), docKey: strOrNull(raw.doc_key), data: raw.data ?? null };
}

/** Un aviso por correo: qué día mandarlo y qué decir (función `reminders_sync`). */
export interface ReminderItem {
  /** Clave estable (`[A-Za-z0-9_.:-]`, hasta 120): el mismo aviso no se manda dos veces. */
  key: string;
  /** Día en que hay que mandarlo (AAAA-MM-DD). */
  send_on: string;
  kind: "inspeccion" | "subsanar" | "cita";
  title: string;
  detail: string;
}

export type RemindersResult = { ok: true; count: number } | { ok: false; reason: "plan" };

/** Las funciones de la cuenta sobre una conexión concreta. */
export interface CloudApi {
  account(): Promise<AccountInfo>;
  manifest(kind: DocKind): Promise<ManifestEntry[]>;
  /** Datos completos de esos elementos (los pide de 100 en 100). */
  get(kind: DocKind, ids: ReadonlyArray<string>): Promise<CloudDoc[]>;
  put(kind: DocKind, id: string, data: unknown, at: string, options?: PutOptions): Promise<PutResult>;
  remove(kind: DocKind, id: string, at: string): Promise<DeleteResult>;
  /**
   * Deja en la cuenta la lista completa de avisos por correo pendientes: los que
   * ya no están se quitan y los ya enviados no se repiten. Una lista vacía los
   * desactiva.
   */
  reminders(items: ReadonlyArray<ReminderItem>): Promise<RemindersResult>;
}

export function createCloudApi(rpc: Rpc): CloudApi {
  return {
    async account() {
      const account = parseAccount(await rpc("my_account", {}));
      if (!account) throw new CloudError("server", "Respuesta de la cuenta no válida");
      return account;
    },

    async manifest(kind) {
      const answer = await rpc("docs_manifest", { p_kind: kind });
      if (!Array.isArray(answer)) throw new CloudError("server", "Índice no válido");
      return answer.map(parseEntry).filter((entry): entry is ManifestEntry => entry !== null);
    },

    async get(kind, ids) {
      const docs: CloudDoc[] = [];
      for (let start = 0; start < ids.length; start += 100) {
        const answer = await rpc("docs_get", { p_kind: kind, p_ids: ids.slice(start, start + 100) });
        if (!Array.isArray(answer)) throw new CloudError("server", "Datos no válidos");
        for (const item of answer) {
          const doc = parseDoc(item);
          if (doc) docs.push(doc);
        }
      }
      return docs;
    },

    async put(kind, id, data, at, options = {}) {
      const raw = record(
        await rpc("doc_put", {
          p_kind: kind,
          p_id: id,
          p_data: data,
          p_at: at,
          p_project_id: options.projectId ?? null,
          p_doc_key: options.docKey ?? null,
          p_expected: options.expected ?? null,
        }),
      );
      if (raw.ok === true) return { ok: true, at: str(raw.at) || at };
      const reason = str(raw.reason);
      if (!REFUSALS.has(reason)) throw new CloudError("server", "Respuesta no válida al guardar");
      return {
        ok: false,
        reason: reason as PutRefusal,
        at: strOrNull(raw.at) ?? undefined,
        deleted: raw.deleted === true ? true : raw.deleted === false ? false : undefined,
        limit: typeof raw.limit === "number" ? raw.limit : undefined,
      };
    },

    async remove(kind, id, at) {
      const raw = record(await rpc("doc_delete", { p_kind: kind, p_id: id, p_at: at }));
      if (raw.ok === true) return { ok: true };
      const reason = str(raw.reason);
      if (reason !== "stale" && reason !== "clock") throw new CloudError("server", "Respuesta no válida al borrar");
      return { ok: false, reason, at: strOrNull(raw.at) ?? undefined };
    },

    async reminders(items) {
      const raw = record(await rpc("reminders_sync", { p_items: items }));
      if (raw.ok === true) return { ok: true, count: typeof raw.count === "number" ? raw.count : items.length };
      if (raw.reason !== "plan") throw new CloudError("server", "Respuesta no válida al guardar los avisos");
      return { ok: false, reason: "plan" };
    },
  };
}

/** Conexión de verdad: Supabase con la sesión guardada en este navegador. */
export const supabaseRpc: Rpc = async (fn, args) => {
  if (!hasStoredSession()) throw new CloudError("guest");
  let supabase: Awaited<ReturnType<typeof import("@/lib/cuentas/supabase").getSupabase>>;
  try {
    const { getSupabase } = await import("@/lib/cuentas/supabase");
    supabase = await getSupabase();
  } catch {
    // Sin cobertura ni siquiera se puede cargar la librería
    throw new CloudError("offline");
  }
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (!sessionData.session) {
    // Con la sesión caducada y sin conexión no se puede renovar: sigue guardada y se reintenta luego
    throw new CloudError(sessionError && hasStoredSession() ? "offline" : "guest");
  }
  const { data, error, status } = await supabase.rpc(fn, args);
  if (error) {
    const offline = status === 0 || (typeof navigator !== "undefined" && navigator.onLine === false);
    if (!offline && (status === 401 || status === 403)) throw new CloudError("guest", error.message);
    throw new CloudError(offline ? "offline" : "server", error.message);
  }
  return data;
};

let shared: CloudApi | null = null;

/** Las funciones de la cuenta con la conexión de verdad. */
export function cloud(): CloudApi {
  shared ??= createCloudApi(supabaseRpc);
  return shared;
}

/** Fecha de ahora en el formato de la cuenta, siempre posterior a `after` (dos cambios seguidos no empatan). */
export function stamp(after?: string | null): string {
  const now = Date.now();
  const previous = after ? Date.parse(after) : Number.NaN;
  return new Date(Number.isFinite(previous) && previous >= now ? previous + 1 : now).toISOString();
}
