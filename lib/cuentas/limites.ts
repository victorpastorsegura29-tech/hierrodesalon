// Límites de los planes desde el navegador: antes de descargar los documentos
// de un expediente o de abrir un plano propio se pide permiso a Supabase
// (supabase/migrations/0004_limites.sql). Con los pagos apagados no se pide
// nada: todo está abierto y Supabase ni se carga.

import { features } from "@/config/sitio";
import { countUse } from "@/lib/medida/cliente";
import { accountSnapshot } from "./cuenta";
import { hasStoredSession } from "./sesion-local";

/** Lo que puede tener el plan de una cuenta. */
export interface Entitlement {
  /** Pro o Pro con planos (también regalado por un administrador). */
  pro: boolean;
  /** Planos completos: metros de cable, edificios, correcciones... */
  fullPlans: boolean;
  /** No se ha podido preguntar por el plan (sin conexión...) ni hay nada guardado de antes. */
  unknown?: true;
}

export const OPEN_ENTITLEMENT: Entitlement = { pro: true, fullPlans: true };
const GUEST_ENTITLEMENT: Entitlement = { pro: false, fullPlans: false };

/** Sin respuesta de la cuenta vale lo último que se supo del plan: un fallo de conexión no lo quita. */
function lastKnownEntitlement(): Entitlement {
  const { account } = accountSnapshot();
  return account ? { pro: account.pro, fullPlans: account.plan === "proPlanos" } : { ...GUEST_ENTITLEMENT, unknown: true };
}

export type LimitResult =
  | {
      ok: true;
      source: "plan" | "free" | "pack" | null;
      /** Ese expediente ya se había descargado: `source` es con qué se pagó la primera vez. */
      again?: boolean;
      freeLeft?: number;
      credits?: number;
      /** Permiso dado sin conexión por el plan: la cuenta no lo ha apuntado. */
      unrecorded?: true;
    }
  | { ok: false; reason: "guest" | "limit" | "fair-use" | "error" };

/** true si los límites se aplican en esta versión de la web. */
export function limitsActive(): boolean {
  return features.payments;
}

/** Huella SHA-256 en hexadecimal (64 caracteres). */
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function client() {
  const { getSupabase } = await import("./supabase");
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getSession();
  return data.session ? supabase : null;
}

interface RpcAnswer {
  ok: boolean;
  again?: boolean;
  reason?: string;
  source?: "plan" | "free" | "pack" | null;
  free_left?: number;
  credits?: number;
}

type Permission = "use_document" | "use_document_credit" | "use_plan";

/**
 * Sin cobertura no se puede preguntar, pero lo pagado tiene que funcionar en la
 * obra: vale lo último que se supo del plan. Lo que gasta algo (gratis, un
 * documento suelto, el plano propio) espera a tener conexión.
 */
function withoutAnswer(fn: Permission, key: string): LimitResult {
  const { account } = accountSnapshot();
  if (fn === "use_plan") return account?.plan === "proPlanos" ? { ok: true, source: "plan" } : { ok: false, reason: "error" };
  if (account?.pro) return { ok: true, source: "plan", unrecorded: true };
  if (account?.paidKeys.includes(key)) return { ok: true, source: "pack", again: true };
  return { ok: false, reason: "error" };
}

async function ask(fn: Permission, key: string): Promise<LimitResult> {
  if (!limitsActive()) return { ok: true, source: null };
  if (!hasStoredSession()) {
    countUse("limite");
    return { ok: false, reason: "guest" };
  }
  try {
    const supabase = await client();
    // Con la sesión guardada pero sin poder renovarla (sin conexión), no es un invitado
    if (!supabase) return hasStoredSession() ? withoutAnswer(fn, key) : { ok: false, reason: "guest" };
    const { data, error } = await supabase.rpc(fn, { p_key: key });
    if (error || !data) return withoutAnswer(fn, key);
    const answer = data as RpcAnswer;
    if (!answer.ok) {
      countUse("limite");
      return { ok: false, reason: answer.reason === "fair-use" ? "fair-use" : "limit" };
    }
    return { ok: true, source: answer.source ?? null, again: answer.again === true, freeLeft: answer.free_left, credits: answer.credits };
  } catch {
    return withoutAnswer(fn, key);
  }
}

/**
 * Permiso para descargar los documentos del expediente con esa huella. Con
 * `credit` gasta un documento suelto (sale con el logo del instalador) aunque
 * queden gratis o la obra ya se hubiera hecho gratis.
 */
export function requestDocument(key: string, { credit = false }: { credit?: boolean } = {}): Promise<LimitResult> {
  return ask(credit ? "use_document_credit" : "use_document", key);
}

/** Permiso para abrir el plano propio con esa huella. */
export function requestPlan(key: string): Promise<LimitResult> {
  return ask("use_plan", key);
}

async function loadUsage(field: "free_used" | "plans_used"): Promise<number | null> {
  if (!limitsActive() || !hasStoredSession()) return null;
  try {
    const supabase = await client();
    if (!supabase) return null;
    const { data, error } = await supabase.rpc("my_usage");
    const used = (data as Record<string, unknown> | null)?.[field];
    return !error && typeof used === "number" && Number.isFinite(used) ? Math.max(0, Math.floor(used)) : null;
  } catch {
    return null;
  }
}

/** Documentos gratis usados este mes (para avisar antes de gastar otro); null si no se sabe. */
export function loadFreeDocumentsUsed(): Promise<number | null> {
  return loadUsage("free_used");
}

/**
 * ¿Está sin gastar el único plano propio de su plan? Entonces no se gasta hasta
 * saber que se le puede enseñar: un edificio o un archivo dañado no se lo comen.
 */
export async function firstPlanUnused(): Promise<boolean> {
  const { fullPlans, unknown } = await loadEntitlement();
  return !fullPlans && !unknown && (await loadUsage("plans_used")) === 0;
}

/** Qué incluye el plan de quien está dentro (todo abierto si no hay límites). */
export async function loadEntitlement(): Promise<Entitlement> {
  if (!limitsActive()) return OPEN_ENTITLEMENT;
  if (!hasStoredSession()) return GUEST_ENTITLEMENT;
  try {
    const supabase = await client();
    if (!supabase) return hasStoredSession() ? lastKnownEntitlement() : GUEST_ENTITLEMENT;
    const { data, error } = await supabase.from("profiles").select("plan").maybeSingle();
    if (error || !data) return lastKnownEntitlement();
    const { plan } = data as { plan?: string };
    return { pro: plan === "pro" || plan === "proPlanos", fullPlans: plan === "proPlanos" };
  } catch {
    return lastKnownEntitlement();
  }
}
