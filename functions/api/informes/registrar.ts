// Función de Cloudflare Pages: guarda el resumen de un informe PDF de una
// calculadora y devuelve su código de verificación. Responde en
// /api/informes/registrar. Ver lib/informes/verificacion.ts.

import { MAX_BODY_BYTES, registerReport, type ReportsEnv } from "../../../lib/informes/servidor";
import { json, sameOrigin } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: ReportsEnv;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: "origen" });
  if (!env.SUPABASE_SECRET_KEY) return json(503, { ok: false, error: "sin-configurar" });

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false, error: "peticion" });

  const outcome = await registerReport(env.SUPABASE_SECRET_KEY, request, raw);
  if (!outcome.ok) {
    if (outcome.error === "base") console.error("registrar informe: la base no responde");
    return json(outcome.status, { ok: false, error: outcome.error });
  }
  return json(200, { ok: true, code: outcome.code });
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
