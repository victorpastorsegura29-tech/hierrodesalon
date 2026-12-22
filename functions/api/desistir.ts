// Función de Cloudflare Pages: recibe un desistimiento de la página /desistir.
// Responde en /api/desistir. No pide sesión (la ley no deja pedir más que lo
// necesario) y no devuelve dinero ni cancela nada: lo apunta, manda el acuse de
// recibo y avisa al titular. Ver lib/desistir/servidor.ts.

import { MAX_BODY_BYTES, submitWithdrawal, type WithdrawalEnv } from "../../lib/desistir/servidor";
import { json, sameOrigin } from "../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: WithdrawalEnv;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: "origen" });
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return json(503, { ok: false, error: "sin-configurar" });

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false, error: "peticion" });

  const outcome = await submitWithdrawal({ SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY, RESEND_API_KEY: env.RESEND_API_KEY }, request, raw);
  if (!outcome.ok) return json(outcome.status, { ok: false, error: outcome.error, ...(outcome.message ? { message: outcome.message } : {}) });
  return json(200, { ...outcome });
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
