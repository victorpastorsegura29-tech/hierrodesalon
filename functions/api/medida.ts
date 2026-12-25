// Función de Cloudflare Pages: recibe el uso y los fallos de la web y los suma
// en la base. Responde en /api/medida.
//
// No guarda la IP ni nada que identifique a quien lo manda, y del navegador
// solo la familia y el sistema, y solo en los fallos. En las vistas previas no
// apunta nada: comparten la base con la web publicada.

import { siteConfig } from "../../config/sitio";
import { browserName, parseMetrics } from "../../lib/medida/datos";
import { json, sameOrigin, supabaseAdmin } from "../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: { SUPABASE_SECRET_KEY?: string };
}

const MAX_BODY_BYTES = 16_384;

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false });
  }
  const metrics = parseMetrics(body);
  if (!metrics) return json(400, { ok: false });
  if (!env.SUPABASE_SECRET_KEY || new URL(request.url).hostname !== new URL(siteConfig.url).hostname) return done();

  const browser = browserName(request.headers.get("User-Agent"));
  try {
    await supabaseAdmin(env.SUPABASE_SECRET_KEY, "rpc/metrics_add", {
      method: "POST",
      body: { p_events: metrics.events, p_errors: metrics.errors.map((error) => ({ ...error, browser })) },
    });
  } catch (error) {
    // Contar no es importante para quien usa la web: no se le devuelve un error
    console.error("medida", error);
  }
  return done();
}
