// Función de Cloudflare Pages: devuelve lo guardado de un informe a partir de
// su código de verificación (lo usa la página /verificar). Responde en
// /api/informes/ver?c=CODIGO.

import { findReport, type ReportsEnv } from "../../../lib/informes/servidor";
import { isReportCode } from "../../../lib/informes/verificacion";
import { json } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: ReportsEnv;
}

export async function onRequestGet({ request, env }: Context): Promise<Response> {
  if (!env.SUPABASE_SECRET_KEY) return json(503, { ok: false, error: "sin-configurar" });
  const code = new URL(request.url).searchParams.get("c") ?? "";
  if (!isReportCode(code)) return json(400, { ok: false, error: "codigo" });
  try {
    const report = await findReport(env.SUPABASE_SECRET_KEY, code);
    if (!report) return json(404, { ok: false, error: "no-existe" });
    return json(200, { ok: true, report });
  } catch (error) {
    console.error("ver informe", error);
    return json(502, { ok: false, error: "base" });
  }
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
