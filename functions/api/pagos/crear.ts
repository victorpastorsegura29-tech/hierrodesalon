// Función de Cloudflare Pages: crea un pago con Stripe Checkout y devuelve la
// dirección de la página de pago de Stripe. Responde en /api/pagos/crear.
// El navegador manda qué quiere; el precio lo pone el servidor (lib/pagos/catalogo.ts).

import { features, owner } from "../../../config/sitio";
import { checkoutItem, checkoutParams, invoiceFooter, parsePurchaseRequest } from "../../../lib/pagos/catalogo";
import {
  getBillingProfile,
  json,
  launchSeatsTaken,
  sameOrigin,
  stripeRequest,
  userFromRequest,
  vatRateId,
  type PaymentsEnv,
} from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: PaymentsEnv;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: "origen" });
  // Con los pagos apagados en la web no se crea ningún cobro, aunque las claves
  // de Stripe ya estén puestas en Cloudflare.
  if (!features.payments) return json(503, { ok: false, error: "pagos-apagados" });
  if (!env.STRIPE_SECRET_KEY || !env.SUPABASE_SECRET_KEY) return json(503, { ok: false, error: "sin-configurar" });

  const user = await userFromRequest(request);
  if (!user) return json(401, { ok: false, error: "sesion" });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { ok: false, error: "peticion" });
  }
  const purchase = parsePurchaseRequest(body);
  if (!purchase) return json(400, { ok: false, error: "peticion" });

  try {
    const profile = await getBillingProfile(env.SUPABASE_SECRET_KEY, user.id);
    if (!profile) return json(409, { ok: false, error: "perfil" });
    // Con una suscripción en marcha no se crea otra: de Pro a Pro con planos se
    // pasa pagando la diferencia (cambiar.ts). Un plan regalado no tiene días pagados que descontar.
    if (purchase.kind === "subscription" && profile.plan !== "free") {
      if (purchase.plan === "proPlanos" && profile.plan === "pro" && profile.plan_status !== "regalo") {
        return json(409, { ok: false, error: "cambiar-plan" });
      }
      return json(409, { ok: false, error: "ya-suscrito" });
    }
    const seats = purchase.kind === "subscription" ? await launchSeatsTaken(env.SUPABASE_SECRET_KEY) : 0;
    const item = checkoutItem(purchase, user.id, seats);
    const params = checkoutParams(item, {
      origin: new URL(request.url).origin,
      customerId: profile.stripe_customer_id,
      email: user.email,
      userId: user.id,
      taxRateId: await vatRateId(env.STRIPE_SECRET_KEY),
      invoiceFooter: invoiceFooter(owner),
    });
    const session = await stripeRequest<{ url: string }>(env.STRIPE_SECRET_KEY, "POST", "checkout/sessions", params);
    return json(200, { ok: true, url: session.url });
  } catch (error) {
    console.error("crear pago", error);
    // En modo de prueba (vista previa) se enseña el motivo para poder arreglarlo;
    // con la clave real, nunca.
    const detail = env.STRIPE_SECRET_KEY.startsWith("sk_test_") && error instanceof Error ? error.message : undefined;
    return json(502, { ok: false, error: "stripe", ...(detail ? { detail } : {}) });
  }
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
