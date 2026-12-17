// Función de Cloudflare Pages: manda por correo los avisos de la agenda que
// tocan hoy. Responde en /api/avisos/enviar.
//
// La llama cada mañana la base de datos (tarea programada de
// supabase/migrations/0006_avisos_por_correo.sql) con un vale de un solo uso.
// Sin un vale bueno no hace nada: nadie de fuera puede provocar envíos.

import { isTicket, sendDueNotices, type NoticesEnv } from "../../../lib/avisos/envio";
import { json } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: NoticesEnv;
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
    const result = await sendDueNotices({ SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY, RESEND_API_KEY: env.RESEND_API_KEY }, ticket);
    if (!result.ok) return json(403, { ok: false, error: result.error });
    return json(200, { ...result });
  } catch (error) {
    console.error("avisos/enviar", error);
    return json(500, { ok: false, error: "servidor" });
  }
}
