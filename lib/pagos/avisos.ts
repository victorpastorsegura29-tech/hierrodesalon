// Qué hacer con cada aviso (webhook) de Stripe. Separado de la función para
// poder probarlo sin red.

export interface StripeSubscription {
  id: string;
  status: string;
  customer: string;
  metadata?: Record<string, string>;
  current_period_start?: number;
  current_period_end?: number;
  cancel_at_period_end?: boolean;
  /** Fecha en que se cancela, si se ha puesto una. */
  cancel_at?: number | null;
  items?: { data?: StripeSubscriptionItem[] };
  /** Cambio que espera a que se pague (ver cambio.ts). */
  pending_update?: { expires_at?: number } | null;
  /** Solo el número, o el recibo entero si se ha pedido con `expand`. */
  latest_invoice?: string | { status?: string; hosted_invoice_url?: string | null } | null;
}

export interface StripeSubscriptionItem {
  id?: string;
  current_period_start?: number;
  current_period_end?: number;
  price?: { recurring?: { interval?: string } | null; metadata?: Record<string, string> };
}

export interface StripeCheckoutSession {
  id: string;
  mode: "payment" | "subscription" | "setup";
  payment_status: string;
  customer: string | null;
  subscription: string | null;
  payment_intent?: string | null;
  metadata?: Record<string, string>;
}

export interface StripeEvent {
  id: string;
  type: string;
  /** Falso en los avisos del modo de prueba de Stripe, donde nadie paga de verdad. */
  livemode: boolean;
  data: { object: Record<string, unknown> };
}

/** Estados en los que el plan sigue activo (past_due: Stripe está reintentando el cobro). */
const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

/** ¿Con este estado la suscripción sigue dando el plan? */
export function isActiveStatus(status: string): boolean {
  return ACTIVE_STATUSES.has(status);
}
const PAID_PLANS = new Set(["pro", "proPlanos"]);

export interface ProfilePatch {
  plan: string;
  plan_status: string;
  plan_period_end: string | null;
  stripe_customer_id: string;
  launch_price: boolean;
}

/**
 * Qué plan da una suscripción. Manda el del precio: al pasar de Pro a Pro con
 * planos cambia el precio, y los datos de la suscripción siguen siendo los del
 * día en que se creó (las que no han cambiado no llevan nada en el precio).
 */
export function subscriptionPlan(subscription: StripeSubscription): { plan: string; launch: boolean } | null {
  const fromPrice = subscription.items?.data?.[0]?.price?.metadata;
  const data = fromPrice?.plan ? fromPrice : subscription.metadata;
  return data?.plan && PAID_PLANS.has(data.plan) ? { plan: data.plan, launch: data.launch === "1" } : null;
}

/**
 * Cómo queda el perfil según el estado ACTUAL de la suscripción (se pide a
 * Stripe en cada aviso, así da igual el orden en que lleguen).
 * Devuelve null si la suscripción no es de InstalaCalc o le faltan datos.
 */
export function profileFromSubscription(subscription: StripeSubscription): { userId: string; patch: ProfilePatch } | null {
  const userId = subscription.metadata?.user_id;
  const current = subscriptionPlan(subscription);
  if (!userId || !current) return null;
  const { plan, launch } = current;
  const active = ACTIVE_STATUSES.has(subscription.status);
  const periodEnd = subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end;
  return {
    userId,
    patch: {
      plan: active ? plan : "free",
      plan_status: (subscription.cancel_at_period_end || subscription.cancel_at) && active ? "cancela_al_final" : subscription.status,
      plan_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
      stripe_customer_id: subscription.customer,
      // La plaza de lanzamiento dura mientras siga suscrito; al darse de baja se libera.
      launch_price: active && launch,
    },
  };
}

/**
 * Qué suscripción manda en el perfil. Un aviso tardío (o repetido por Stripe)
 * de una suscripción vieja ya cancelada no puede dejar en Gratis a quien tiene
 * otra activa: si la del aviso no está activa y el mismo cliente tiene otra
 * activa de la misma cuenta, manda esa.
 */
export function currentSubscription(updated: StripeSubscription, others: ReadonlyArray<StripeSubscription>): StripeSubscription {
  if (ACTIVE_STATUSES.has(updated.status)) return updated;
  const userId = updated.metadata?.user_id;
  const active = others.find(
    (other) =>
      other.id !== updated.id &&
      ACTIVE_STATUSES.has(other.status) &&
      other.metadata?.user_id === userId &&
      subscriptionPlan(other) !== null,
  );
  return active ?? updated;
}

export type WebhookAction =
  | { type: "syncSubscription"; subscriptionId: string }
  | { type: "grantPack"; sessionId: string; userId: string; documents: number; customerId: string | null; paymentIntentId: string | null }
  | { type: "refundPack"; paymentIntentId: string; amountCents: number; refundedCents: number }
  | { type: "ignore" };

/** Decide qué hacer con un aviso. */
export function actionForEvent(event: StripeEvent): WebhookAction {
  const object = event.data.object;
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return typeof object.id === "string" ? { type: "syncSubscription", subscriptionId: object.id } : { type: "ignore" };
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = object as unknown as StripeCheckoutSession;
      if (session.mode === "subscription" && session.subscription) {
        return { type: "syncSubscription", subscriptionId: session.subscription };
      }
      if (session.mode !== "payment" || session.payment_status !== "paid") return { type: "ignore" };
      const userId = session.metadata?.user_id;
      const documents = Number(session.metadata?.documents);
      if (session.metadata?.kind !== "pack" || !userId || !Number.isInteger(documents) || documents <= 0) {
        return { type: "ignore" };
      }
      return { type: "grantPack", sessionId: session.id, userId, documents, customerId: session.customer, paymentIntentId: session.payment_intent ?? null };
    }
    case "charge.refunded": {
      // Devolución (total o parcial). Si el cobro era de un pack, se quitan los
      // documentos que correspondan al importe devuelto. Las suscripciones no:
      // el plan se quita al cancelarla (customer.subscription.deleted).
      const paymentIntent = object.payment_intent;
      const amount = object.amount;
      const refunded = object.amount_refunded;
      if (typeof paymentIntent !== "string" || typeof amount !== "number" || typeof refunded !== "number") {
        return { type: "ignore" };
      }
      return { type: "refundPack", paymentIntentId: paymentIntent, amountCents: amount, refundedCents: refunded };
    }
    default:
      return { type: "ignore" };
  }
}
