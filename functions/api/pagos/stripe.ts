// Función de Cloudflare Pages: recibe los avisos (webhooks) de Stripe y
// actualiza el plan o los documentos del usuario. Responde en /api/pagos/stripe.
// Es lo ÚNICO que cambia el plan: el navegador nunca puede hacerlo.

import { actionForEvent, currentSubscription, isActiveStatus, profileFromSubscription, type StripeCheckoutSession, type StripeEvent, type StripeSubscription } from "../../../lib/pagos/avisos";
import { documentsToRemove } from "../../../lib/pagos/catalogo";
import { sendToOwner } from "../../../lib/diaria/tareas";
import { paidWithoutAccountEmail } from "../../../lib/pagos/sin-cuenta";
import { owner } from "../../../config/sitio";
import { json, stripeRequest, supabaseAdmin, verifyStripeSignature, type PaymentsEnv } from "../../../lib/pagos/servidor";

interface Context {
  request: Request;
  env: PaymentsEnv;
}

/** Los avisos de Stripe pesan pocos KB; más de esto no es de Stripe. */
const MAX_BODY_BYTES = 512 * 1024;

/**
 * Quita documentos devueltos. La base guarda cuántos se han quitado ya: con
 * avisos repetidos o varias devoluciones parciales no se quita de más.
 */
async function revokePack(secretKey: string, sessionId: string, removedTotal: number): Promise<void> {
  await supabaseAdmin(secretKey, "rpc/revoke_pack_credits", { method: "POST", body: { p_session_id: sessionId, p_removed_total: removedTotal } });
}

/** ¿Sigue existiendo la cuenta? Se puede borrar con un pago a medias en otra pestaña. */
async function accountExists(secretKey: string, userId: string): Promise<boolean> {
  const response = await supabaseAdmin(secretKey, `profiles?id=eq.${encodeURIComponent(userId)}&select=id`, { method: "GET" });
  return ((await response.json()) as unknown[]).length > 0;
}

/** Avisa al titular de un cobro sin cuenta. Si el correo no sale, falla: Stripe repetirá el aviso. */
async function reportPaidWithoutAccount(env: PaymentsEnv, reference: string): Promise<void> {
  if (!(await sendToOwner(env, owner.contactEmail, paidWithoutAccountEmail(reference), `pago-sin-cuenta/${reference}`, fetch))) {
    throw new Error("cobro sin cuenta y sin poder avisar al titular");
  }
}

export async function onRequestPost({ request, env }: Context): Promise<Response> {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET || !env.SUPABASE_SECRET_KEY) {
    return json(503, { ok: false, error: "sin-configurar" });
  }
  const payload = await request.text();
  if (payload.length > MAX_BODY_BYTES) return json(413, { ok: false });
  const valid = await verifyStripeSignature(payload, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!valid) return json(400, { ok: false, error: "firma" });

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return json(400, { ok: false });
  }

  // Las cuentas son las de verdad en todas las copias de la web: un pago de
  // prueba no puede dar ni quitar nada. Se contesta bien para que Stripe no insista.
  if (event.livemode !== true) return json(200, { ok: true });

  const action = actionForEvent(event);
  try {
    if (action.type === "syncSubscription") {
      const subscription = await stripeRequest<StripeSubscription>(
        env.STRIPE_SECRET_KEY,
        "GET",
        `subscriptions/${encodeURIComponent(action.subscriptionId)}`,
      );
      // Si esta ya no está activa, se mira si el cliente tiene otra que sí
      // (un aviso tardío de una suscripción vieja no puede quitarle el plan)
      let others: StripeSubscription[] = [];
      if (!isActiveStatus(subscription.status) && subscription.customer) {
        const list = await stripeRequest<{ data?: StripeSubscription[] }>(
          env.STRIPE_SECRET_KEY,
          "GET",
          `subscriptions?customer=${encodeURIComponent(subscription.customer)}&status=all&limit=20`,
        );
        others = list.data ?? [];
      }
      const result = profileFromSubscription(currentSubscription(subscription, others));
      if (result && isActiveStatus(subscription.status) && !(await accountExists(env.SUPABASE_SECRET_KEY, result.userId))) {
        await reportPaidWithoutAccount(env, subscription.id);
      } else if (result) {
        // Una suscripción que se acaba no quita un plan que luego ha regalado un administrador
        const keepGift = result.patch.plan === "free" ? "&or=(plan_status.is.null,plan_status.neq.regalo)" : "";
        await supabaseAdmin(env.SUPABASE_SECRET_KEY, `profiles?id=eq.${encodeURIComponent(result.userId)}${keepGift}`, {
          method: "PATCH",
          body: result.patch,
          prefer: "return=minimal",
        });
      }
    } else if (action.type === "grantPack" && !(await accountExists(env.SUPABASE_SECRET_KEY, action.userId))) {
      await reportPaidWithoutAccount(env, action.sessionId);
    } else if (action.type === "grantPack") {
      // La función de la base suma los documentos una sola vez por pago,
      // aunque Stripe mande el aviso varias veces.
      await supabaseAdmin(env.SUPABASE_SECRET_KEY, "rpc/grant_pack_credits", {
        method: "POST",
        body: {
          p_session_id: action.sessionId,
          p_user_id: action.userId,
          p_documents: action.documents,
          p_customer_id: action.customerId,
        },
      });
      // Si la devolución llegó antes que este aviso, no encontró documentos que quitar: se quitan ahora
      if (action.paymentIntentId) {
        const intent = await stripeRequest<{ latest_charge?: { amount?: number; amount_refunded?: number } | null }>(
          env.STRIPE_SECRET_KEY,
          "GET",
          `payment_intents/${encodeURIComponent(action.paymentIntentId)}?expand[]=latest_charge`,
        );
        const { amount = 0, amount_refunded: refunded = 0 } = intent.latest_charge ?? {};
        if (refunded > 0) await revokePack(env.SUPABASE_SECRET_KEY, action.sessionId, documentsToRemove(action.documents, amount, refunded));
      }
    } else if (action.type === "refundPack") {
      const sessions = await stripeRequest<{ data?: StripeCheckoutSession[] }>(
        env.STRIPE_SECRET_KEY,
        "GET",
        `checkout/sessions?payment_intent=${encodeURIComponent(action.paymentIntentId)}&limit=1`,
      );
      const session = sessions.data?.[0];
      const documents = Number(session?.metadata?.documents);
      if (session && session.metadata?.kind === "pack" && Number.isInteger(documents) && documents > 0) {
        await revokePack(env.SUPABASE_SECRET_KEY, session.id, documentsToRemove(documents, action.amountCents, action.refundedCents));
      }
    }
  } catch (error) {
    // Con un 500, Stripe vuelve a mandar el aviso más tarde.
    console.error("aviso de Stripe", event.type, error);
    return json(500, { ok: false });
  }
  return json(200, { ok: true });
}

export function onRequest(): Response {
  return json(405, { ok: false, error: "metodo" });
}
