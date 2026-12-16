// Función de Cloudflare Pages: abre el portal de cliente de Stripe (cambiar
// tarjeta, cambiar de plan, cancelar, descargar recibos). Responde en /api/pagos/portal.

import {
  getBillingProfile,
  json,
  sameOrigin,
  stripeRequest,
  userFromRequest,
  type PaymentsEnv,
} from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: PaymentsEnv;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: "origen" });
  if (!env.STRIPE_SECRET_KEY || !env.SUPABASE_SECRET_KEY) return json(503, { ok: false, error: "sin-configurar" });

  const user = await userFromRequest(request);
  if (!user) return json(401, { ok: false, error: "sesion" });

  try {
    const profile = await getBillingProfile(env.SUPABASE_SECRET_KEY, user.id);
    if (!profile?.stripe_customer_id) return json(409, { ok: false, error: "sin-pagos" });
    const session = await stripeRequest<{ url: string }>(env.STRIPE_SECRET_KEY, "POST", "billing_portal/sessions", {
      customer: profile.stripe_customer_id,
      return_url: `${new URL(request.url).origin}/cuenta`,
      locale: "es",
    });
    return json(200, { ok: true, url: session.url });
  } catch (error) {
    console.error("portal", error);
    return json(502, { ok: false, error: "stripe" });
  }
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
