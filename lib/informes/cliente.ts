// Desde el navegador: guarda el resumen del informe en el servidor y recibe
// su código de verificación. Sin conexión (o si el servidor no responde a
// tiempo) devuelve null y el informe sale sin código.

import { hasStoredSession } from "@/lib/cuentas/sesion-local";
import { isReportCode, type ReportSummary, type VerifiedReport, parseVerifiedReport } from "./verificacion";

const TIMEOUT_MS = 8000;

export type RegisterResult = { ok: true; code: string } | { ok: false; reason: "offline" | "muchos" | "error" };

async function sessionToken(): Promise<string | null> {
  if (!hasStoredSession()) return null;
  try {
    const { getSupabase } = await import("@/lib/cuentas/supabase");
    const supabase = await getSupabase();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function registerReportCode(summary: ReportSummary, issuer: string | null): Promise<RegisterResult> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, reason: "offline" };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const token = await sessionToken();
    const response = await fetch("/api/informes/registrar", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ summary, issuer }),
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; code?: unknown; error?: string } | null;
    if (response.ok && body?.ok && isReportCode(body.code)) return { ok: true, code: body.code };
    return { ok: false, reason: body?.error === "muchos" ? "muchos" : "error" };
  } catch {
    return { ok: false, reason: "offline" };
  } finally {
    window.clearTimeout(timer);
  }
}

export type LookupResult = { ok: true; report: VerifiedReport } | { ok: false; reason: "no-existe" | "offline" | "error" };

/** Lo guardado de un código (para /verificar). */
export async function lookupReport(code: string): Promise<LookupResult> {
  try {
    const response = await fetch(`/api/informes/ver?c=${encodeURIComponent(code)}`, { cache: "no-store" });
    if (response.status === 404) return { ok: false, reason: "no-existe" };
    const body = (await response.json().catch(() => null)) as { ok?: boolean; report?: unknown } | null;
    const report = body?.ok ? parseVerifiedReport(body.report) : null;
    return report ? { ok: true, report } : { ok: false, reason: "error" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
