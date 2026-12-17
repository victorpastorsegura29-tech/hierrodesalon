// Lado del servidor del código de verificación de los informes (lo usan
// functions/api/informes/registrar.ts y ver.ts). Habla con la base con la
// clave secreta, que se guarda cifrada en Cloudflare (SUPABASE_SECRET_KEY).

import { supabaseAdmin, userFromRequest } from "../pagos/servidor";
import {
  ipFingerprint,
  isReportCode,
  newReportCode,
  parseRegisterRequest,
  parseVerifiedReport,
  type VerifiedReport,
} from "./verificacion";

export interface ReportsEnv {
  SUPABASE_SECRET_KEY?: string;
}

/** Tamaño máximo de la petición (el resumen cabe de sobra). */
export const MAX_BODY_BYTES = 16_384;

export type RegisterOutcome =
  | { ok: true; code: string }
  | { ok: false; status: number; error: "peticion" | "muchos" | "base" };

interface Options {
  fetchImpl?: typeof fetch;
  /** Para las pruebas: el código que sale «al azar». */
  newCode?: () => string;
  now?: Date;
}

/**
 * Guarda el resumen de un informe y devuelve su código. Si el código sale
 * repetido (casi imposible), se prueba con otro.
 */
export async function registerReport(secretKey: string, request: Request, raw: string, options: Options = {}): Promise<RegisterOutcome> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: "peticion" };
  }
  const parsed = parseRegisterRequest(body);
  if (!parsed) return { ok: false, status: 400, error: "peticion" };

  // Con sesión, el informe queda unido a la cuenta (se borra con ella)
  const user = request.headers.get("Authorization") ? await userFromRequest(request, fetchImpl).catch(() => null) : null;
  const ip = request.headers.get("CF-Connecting-IP");
  const day = (options.now ?? new Date()).toISOString().slice(0, 10);
  const ipHash = ip ? await ipFingerprint(ip, day) : null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = (options.newCode ?? newReportCode)();
    let answer: { ok?: boolean; reason?: string };
    try {
      const response = await supabaseAdmin(
        secretKey,
        "rpc/report_check_add",
        {
          method: "POST",
          body: { p_code: code, p_summary: parsed.summary, p_issuer: parsed.issuer, p_user_id: user?.id ?? null, p_ip_hash: ipHash },
        },
        fetchImpl,
      );
      answer = (await response.json()) as { ok?: boolean; reason?: string };
    } catch {
      return { ok: false, status: 502, error: "base" };
    }
    if (answer.ok === true) return { ok: true, code };
    if (answer.reason === "muchos") return { ok: false, status: 429, error: "muchos" };
    // «duplicado»: otra vuelta con otro código
  }
  return { ok: false, status: 502, error: "base" };
}

/** Lo guardado de un código; null si no existe. */
export async function findReport(secretKey: string, code: string, fetchImpl: typeof fetch = fetch): Promise<VerifiedReport | null> {
  if (!isReportCode(code)) return null;
  const response = await supabaseAdmin(secretKey, "rpc/report_check_get", { method: "POST", body: { p_code: code } }, fetchImpl);
  const data = (await response.json()) as unknown;
  return data ? parseVerifiedReport(data) : null;
}
