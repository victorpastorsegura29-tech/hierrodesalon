// Función de Cloudflare Pages: vuelve a mandar los correos de desistimientos
// que no salieron a la primera. Responde en /api/desistir/pendientes. La llama
// la base cada 15 minutos si queda alguno (supabase/migrations/0011_desistimientos.sql),
// con un vale de un solo uso: sin él no hace nada.

import { isTicket } from "../../../lib/avisos/envio";
import { retryWithdrawals, type WithdrawalEnv } from "../../../lib/desistir/servidor";
import { json } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: WithdrawalEnv;
}

/** La petición solo lleva el vale. */
const MAX_BODY_BYTES = 1024;

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY) return json(503, { ok: false, error: "sin-configurar" });
  const payload = await request.text();
  if (payload.length > MAX_BODY_BYTES) return json(413, { ok: false });
  let ticket: unknown;
  try {
    ticket = (JSON.parse(payload) as { ticket?: unknown } | null)?.ticket;
  } catch {
    return json(400, { ok: false });
  }
  if (!isTicket(ticket)) return json(400, { ok: false });

  try {
    const summary = await retryWithdrawals({ SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY, RESEND_API_KEY: env.RESEND_API_KEY }, ticket);
    return summary ? json(200, { ok: true, ...summary }) : json(403, { ok: false, error: "vale" });
  } catch (error) {
    console.error("desistir/pendientes", error);
    return json(500, { ok: false, error: "servidor" });
  }
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
