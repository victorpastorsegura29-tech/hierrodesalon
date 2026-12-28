// Función de Cloudflare Pages: la tarea de cada noche (copia de seguridad y
// aviso de fallos nuevos). Responde en /api/diaria.
//
// La llama la base de datos (supabase/migrations/0014_copias.sql) con un vale
// de un solo uso. Sin un vale bueno no hace nada, y nunca devuelve la copia.

import { owner } from "../../config/sitio";
import { isTicket } from "../../lib/avisos/envio";
import { notifyNoAccess, runDaily, type DailyEnv } from "../../lib/diaria/tareas";
import { json } from "../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: DailyEnv;
}

/** La petición solo lleva el vale. */
const MAX_BODY_BYTES = 1024;

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  const payload = await request.text();
  if (payload.length > MAX_BODY_BYTES) return json(413, { ok: false });
  let ticket: unknown;
  try {
    ticket = (JSON.parse(payload) as { ticket?: unknown } | null)?.ticket;
  } catch {
    return json(400, { ok: false });
  }
  if (!isTicket(ticket)) return json(400, { ok: false });
  if (!env.SUPABASE_SECRET_KEY) {
    await notifyNoAccess(env, { to: owner.contactEmail });
    return json(503, { ok: false, error: "sin-configurar" });
  }

  try {
    const result = await runDaily({ ...env, SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY }, ticket, { to: owner.contactEmail });
    if (!result.ok) return json(403, { ok: false, error: result.error });
    return json(200, { ok: result.backupError === null, bytes: result.backup?.bytes ?? null, notified: result.notified });
  } catch (error) {
    // Solo llega aquí si no se ha podido ni comprobar el vale
    console.error("diaria", error);
    await notifyNoAccess(env, { to: owner.contactEmail });
    return json(500, { ok: false, error: "servidor" });
  }
}
