// Función de Cloudflare Pages: guarda (o borra) un correo de la lista
// «Avísame cuando salga Pro». Responde en /api/avisame.
//
// Los correos se guardan en un espacio KV de Cloudflare enlazado al proyecto
// con el nombre AVISOS_PRO (Configuración → Enlaces). Solo los ve el titular
// desde su panel de Cloudflare.

import { features } from "../../config/sitio";
import {
  CONSENT_TEXT,
  CONSENT_VERSION,
  parseWaitlistRequest,
  waitlistKey,
  type WaitlistEntry,
} from "../../lib/aviso-pro/datos";

/** Lo mínimo que usamos del almacén KV de Cloudflare. */
export interface KvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  AVISOS_PRO?: KvStore;
}

interface Context {
  request: Request;
  env: Env;
}

/** Tamaño máximo de la petición: un correo y cuatro datos caben de sobra. */
const MAX_BODY_BYTES = 2048;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Solo se aceptan peticiones hechas desde la propia web. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (origin === null) return false;
  return origin === new URL(request.url).origin;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!isSameOrigin(request)) return json(403, { ok: false, error: "Petición no permitida." });

  const store = env.AVISOS_PRO;
  if (!store) return json(503, { ok: false, error: "La lista de aviso aún no está activa. Prueba más tarde." });

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { ok: false, error: "Petición demasiado grande." });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: "Petición no válida." });
  }

  const parsed = parseWaitlistRequest(body);
  if (!parsed.ok) return json(400, { ok: false, error: parsed.error });

  const value = parsed.value;
  if (value.action === "robot") return json(200, { ok: true });

  const key = waitlistKey(value.email);
  if (value.action === "baja") {
    // Siempre se responde igual, esté o no en la lista: así nadie puede
    // averiguar si un correo está apuntado.
    await store.delete(key);
    return json(200, { ok: true });
  }

  // Con los pagos abiertos la lista está cerrada (lo dice /privacidad): solo admite bajas
  if (features.payments) return json(410, { ok: false, error: "La lista ya está cerrada: los planes se pueden contratar en Precios." });

  // Si ya estaba apuntado, se conserva la fecha de la primera alta.
  const previous = await store.get(key);
  let createdAt = new Date().toISOString();
  if (previous) {
    try {
      const old = JSON.parse(previous) as Partial<WaitlistEntry>;
      if (typeof old.createdAt === "string") createdAt = old.createdAt;
    } catch {
      // Valor antiguo ilegible: se sobrescribe con uno nuevo.
    }
  }

  const entry: WaitlistEntry = {
    email: value.email,
    interest: value.interest,
    consentVersion: CONSENT_VERSION,
    consentText: CONSENT_TEXT,
    createdAt,
  };
  await store.put(key, JSON.stringify(entry));
  return json(200, { ok: true });
}

/** Cualquier otro método (GET, PUT...) no está permitido. */
export function onRequest(): Response {
  return json(405, { ok: false, error: "Método no permitido." });
}
