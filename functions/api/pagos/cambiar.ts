// Función de Cloudflare Pages: pasa una suscripción de Pro a Pro con planos
// cobrando solo la diferencia de los días que quedan. Responde en /api/pagos/cambiar.
//
// Son dos pasos: `quote` dice cuánto se paga (no cambia nada) y `confirm` hace
// el cambio solo si el importe sigue siendo el que se enseñó. El plan de la
// cuenta lo cambia después el aviso de Stripe (stripe.ts), como en las compras.

import { features } from "../../../config/sitio";
import type { StripeSubscription } from "../../../lib/pagos/avisos";
import {
  findUpgradeable,
  parseUpgradeRequest,
  previewParams,
  quoteFromPreview,
  quoteIsFresh,
  updateParams,
  upgradePrice,
  type StripePreviewInvoice,
  type UpgradePrice,
} from "../../../lib/pagos/cambio";
import { getBillingProfile, json, sameOrigin, stripeRequest, userFromRequest, type PaymentsEnv } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: PaymentsEnv;
}

/** El precio en Stripe; si aún no existe, se crea una vez. */
async function priceId(secretKey: string, price: UpgradePrice): Promise<string> {
  const list = await stripeRequest<{ data?: { id: string }[] }>(secretKey, "GET", `prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(price.lookupKey)}`);
  const found = list.data?.[0];
  if (found) return found.id;
  return (await stripeRequest<{ id: string }>(secretKey, "POST", "prices", price.params, fetch, price.lookupKey)).id;
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!sameOrigin(request)) return json(403, { ok: false, error: "origen" });
  if (!features.payments) return json(503, { ok: false, error: "pagos-apagados" });
  const secretKey = env.STRIPE_SECRET_KEY;
  if (!secretKey || !env.SUPABASE_SECRET_KEY) return json(503, { ok: false, error: "sin-configurar" });

  const user = await userFromRequest(request);
  if (!user) return json(401, { ok: false, error: "sesion" });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { ok: false, error: "peticion" });
  }
  const order = parseUpgradeRequest(body);
  if (!order) return json(400, { ok: false, error: "peticion" });

  try {
    const profile = await getBillingProfile(env.SUPABASE_SECRET_KEY, user.id);
    if (!profile?.stripe_customer_id) return json(409, { ok: false, error: "sin-suscripcion" });
    const list = await stripeRequest<{ data?: StripeSubscription[] }>(
      secretKey,
      "GET",
      `subscriptions?customer=${encodeURIComponent(profile.stripe_customer_id)}&status=all&limit=20&expand[]=data.latest_invoice`,
    );
    const check = findUpgradeable(list.data ?? [], user.id);
    if (!check.ok) {
      if (check.reason === "pago-a-medias") return json(200, { ok: true, status: "pago-a-medias", url: check.url });
      return json(409, { ok: false, error: check.reason });
    }

    const { subscription } = check;
    const price = upgradePrice(subscription.interval, subscription.launch);
    const id = await priceId(secretKey, price);
    const quoteAt = async (at: number) => {
      const preview = await stripeRequest<StripePreviewInvoice>(secretKey, "POST", "invoices/create_preview", previewParams(subscription, id, at));
      const quote = quoteFromPreview(preview, subscription, price.amountCents, at);
      if (!quote) throw new Error("El recibo de muestra no trae el prorrateo esperado");
      return quote;
    };

    const now = Math.floor(Date.now() / 1000);
    if (order.action === "quote") return json(200, { ok: true, status: "importe", quote: await quoteAt(now) });

    // Se cobra justo lo que se enseñó; si ha cambiado algo, se enseña el importe nuevo y no se cobra
    if (!quoteIsFresh(order.at, subscription, now)) return json(200, { ok: true, status: "importe", changed: true, quote: await quoteAt(now) });
    const quote = await quoteAt(order.at);
    if (quote.dueCents !== order.dueCents) return json(200, { ok: true, status: "importe", changed: true, quote });

    const updated = await stripeRequest<StripeSubscription>(
      secretKey,
      "POST",
      `subscriptions/${encodeURIComponent(subscription.id)}`,
      updateParams(subscription, id, order.at),
      fetch,
      // Pulsar dos veces no cobra dos veces
      `cambio-${subscription.id}-${order.at}`,
    );
    if (updated.pending_update) {
      // El banco pide confirmar o la tarjeta ha fallado: se termina en la página del recibo de Stripe
      const invoice = typeof updated.latest_invoice === "object" ? updated.latest_invoice : null;
      if (!invoice?.hosted_invoice_url) throw new Error("Cambio pendiente sin página de pago");
      return json(200, { ok: true, status: "pago-a-medias", url: invoice.hosted_invoice_url });
    }
    return json(200, { ok: true, status: "hecho" });
  } catch (error) {
    console.error("cambiar de plan", error);
    // Como en crear.ts: el motivo solo se enseña en modo de prueba
    const detail = secretKey.startsWith("sk_test_") && error instanceof Error ? error.message : undefined;
    return json(502, { ok: false, error: "stripe", ...(detail ? { detail } : {}) });
  }
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
