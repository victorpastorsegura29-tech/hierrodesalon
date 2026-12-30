// Ayudas para las funciones de pago (Cloudflare Pages Functions). Sin
// librerías: la API de Stripe y la de Supabase se llaman con fetch, que es lo
// que hay en los Workers de Cloudflare.
//
// Claves que se guardan como secretos cifrados en Cloudflare (nunca en el
// código ni en el chat): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET y
// SUPABASE_SECRET_KEY.

import { supabaseConfig } from "../../config/cuentas";

export interface PaymentsEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SUPABASE_SECRET_KEY?: string;
  /** Para avisar al titular de un cobro sin cuenta. */
  RESEND_API_KEY?: string;
}

export function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Solo se aceptan peticiones hechas desde la propia web. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin !== null && origin === new URL(request.url).origin;
}

// ---------- Stripe ----------

export async function stripeRequest<T>(
  secretKey: string,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
  /** Si la petición llega dos veces con la misma clave, Stripe la hace una sola vez. */
  idempotencyKey?: string,
): Promise<T> {
  const response = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: params ? new URLSearchParams(params).toString() : undefined,
  });
  const data = (await response.json()) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(`Stripe ${response.status}: ${data.error?.message ?? "error"}`);
  return data;
}

/** Marca con la que se reconoce en Stripe el tipo de IVA que usa la web. */
const VAT_RATE_TAG = "iva21";

let cachedVatRateId: string | null = null;

/**
 * Tipo de IVA del 21 % (incluido en el precio) en Stripe, para que las
 * facturas separen base imponible e IVA. Si no existe, se crea una vez.
 * Si Stripe falla, devuelve null y el pago sigue igual (sin desglose).
 */
export async function vatRateId(secretKey: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (cachedVatRateId) return cachedVatRateId;
  try {
    const list = await stripeRequest<{ data?: { id: string; metadata?: Record<string, string> }[] }>(
      secretKey,
      "GET",
      "tax_rates?active=true&inclusive=true&limit=100",
      undefined,
      fetchImpl,
    );
    const found = list.data?.find((rate) => rate.metadata?.instalacalc === VAT_RATE_TAG);
    if (found) {
      cachedVatRateId = found.id;
      return found.id;
    }
    const created = await stripeRequest<{ id: string }>(
      secretKey,
      "POST",
      "tax_rates",
      {
        display_name: "IVA",
        percentage: "21",
        inclusive: "true",
        country: "ES",
        jurisdiction: "España",
        tax_type: "vat",
        description: "IVA general (incluido en el precio)",
        [`metadata[instalacalc]`]: VAT_RATE_TAG,
      },
      fetchImpl,
    );
    cachedVatRateId = created.id;
    return created.id;
  } catch (error) {
    console.error("tipo de IVA en Stripe", error);
    return null;
  }
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/**
 * Comprueba la firma «Stripe-Signature» de un aviso (webhook): que lo manda
 * Stripe y no otro, y que es reciente (5 minutos), para que no se pueda
 * repetir uno viejo.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!header) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=", 2).map((piece) => piece.trim());
    if (key === "t") timestamp = Number(value);
    if (key === "v1" && value) signatures.push(value);
  }
  if (timestamp === null || !Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const signed = encoder.encode(`${timestamp}.${payload}`);
  for (const signature of signatures) {
    const bytes = hexToBytes(signature);
    // crypto.subtle.verify compara en tiempo constante.
    if (bytes && (await crypto.subtle.verify("HMAC", key, bytes, signed))) return true;
  }
  return false;
}

// ---------- Supabase ----------

export interface AuthUser {
  id: string;
  email: string;
}

/** Quién hace la petición, a partir de su sesión de Supabase. Null si no vale. */
export async function userFromRequest(request: Request, fetchImpl: typeof fetch = fetch): Promise<AuthUser | null> {
  const header = request.headers.get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const response = await fetchImpl(`${supabaseConfig.url}/auth/v1/user`, {
    headers: { Authorization: header, apikey: supabaseConfig.publishableKey },
  });
  if (!response.ok) return null;
  const user = (await response.json()) as { id?: string; email?: string };
  return user.id && user.email ? { id: user.id, email: user.email } : null;
}

/** Llamada a la base de datos con la clave secreta (solo desde el servidor). */
export async function supabaseAdmin(
  secretKey: string,
  path: string,
  init: { method?: string; body?: unknown; prefer?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const headers: Record<string, string> = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    "Content-Type": "application/json",
  };
  if (init.prefer) headers.Prefer = init.prefer;
  const response = await fetchImpl(`${supabaseConfig.url}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${await response.text()}`);
  return response;
}

export interface BillingProfile {
  id: string;
  email: string;
  plan: string;
  plan_status: string | null;
  stripe_customer_id: string | null;
  launch_price: boolean;
}

export async function getBillingProfile(
  secretKey: string,
  userId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<BillingProfile | null> {
  const response = await supabaseAdmin(
    secretKey,
    `profiles?id=eq.${encodeURIComponent(userId)}&select=id,email,plan,plan_status,stripe_customer_id,launch_price`,
    {},
    fetchImpl,
  );
  const rows = (await response.json()) as BillingProfile[];
  return rows[0] ?? null;
}

/** Cuántos suscriptores tienen ya el precio de lanzamiento. */
export async function launchSeatsTaken(secretKey: string, fetchImpl: typeof fetch = fetch): Promise<number> {
  const response = await supabaseAdmin(
    secretKey,
    "profiles?launch_price=is.true&select=id",
    { method: "HEAD", prefer: "count=exact" },
    fetchImpl,
  );
  const range = response.headers.get("Content-Range") ?? "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}
