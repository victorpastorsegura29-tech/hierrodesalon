// Pasar de Pro a Pro con planos sin cancelar: se paga solo la diferencia de
// los días que quedan del periodo ya pagado y la fecha de renovación no cambia.
//
// Las cuentas las hace Stripe (prorrateo): descuenta lo no usado de Pro y cobra
// Pro con planos por esos mismos días. Aquí se decide quién puede cambiar, a
// qué precio, y se traduce lo que contesta Stripe. Sin red, para poder probarlo.
//
// - Se mantiene la forma de pago (al mes o al año) y, quien tiene el precio de
//   lanzamiento, lo conserva también en el plan nuevo (config/planes.ts).
// - El precio nuevo lleva el plan en sus propios datos (`metadata` del precio),
//   porque los de la suscripción siguen diciendo con qué plan se creó.
// - `pending_if_incomplete`: si la tarjeta falla o el banco pide confirmar, el
//   plan no cambia hasta que se paga; si no se paga en unas 23 horas, Stripe
//   anula ese recibo y todo sigue como estaba.

import { plans } from "../../config/planes";
import { isActiveStatus, subscriptionPlan, type StripeSubscription } from "./avisos";
import type { Interval, PaidPlanId } from "./catalogo";

const FROM: PaidPlanId = "pro";
const TO: PaidPlanId = "proPlanos";

/** Cuánto vale el importe enseñado: pasado ese rato se vuelve a calcular. */
export const QUOTE_SECONDS = 30 * 60;

/** Lo que se enseña antes de pagar. Importes en céntimos, IVA incluido. */
export interface UpgradeQuote {
  /** Lo que se cobra ahora mismo. */
  dueCents: number;
  /** Pro con planos por los días que quedan. */
  chargeCents: number;
  /** Lo que se descuenta: los días de Pro ya pagados y sin usar. */
  creditCents: number;
  /** Lo que se pagará en cada renovación. */
  renewalCents: number;
  interval: Interval;
  /** Fin del periodo ya pagado (y fecha de la próxima renovación), en segundos. */
  periodEnd: number;
  /** El plan está cancelado: al llegar esa fecha se acaba y no se renueva. */
  ends: boolean;
  /** Momento con el que se ha calculado, en segundos: al pagar se usa el mismo. */
  at: number;
}

export type UpgradeRequest = { action: "quote" } | { action: "confirm"; at: number; dueCents: number };

/** Lee y valida la petición del navegador. Devuelve null si no vale. */
export function parseUpgradeRequest(body: unknown): UpgradeRequest | null {
  if (!body || typeof body !== "object") return null;
  const data = body as Record<string, unknown>;
  if (data.action === "quote") return { action: "quote" };
  if (data.action !== "confirm") return null;
  const { at, dueCents } = data;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0) return null;
  if (typeof dueCents !== "number" || !Number.isSafeInteger(dueCents) || dueCents < 0) return null;
  return { action: "confirm", at, dueCents };
}

/** Una suscripción que puede cambiar de plan, con lo que hace falta para hacerlo. */
export interface UpgradeableSubscription {
  id: string;
  customer: string;
  itemId: string;
  interval: Interval;
  launch: boolean;
  periodStart: number;
  periodEnd: number;
  ends: boolean;
}

export type UpgradeCheck =
  | { ok: true; subscription: UpgradeableSubscription }
  /** Hay un cambio empezado que espera el pago: se termina en esa dirección de Stripe. */
  | { ok: false; reason: "pago-a-medias"; url: string }
  /** ya-cambiado: ya tiene Pro con planos. cobro-pendiente: debe una renovación. sin-suscripcion: no hay Pro que cambiar. */
  | { ok: false; reason: "ya-cambiado" | "cobro-pendiente" | "sin-suscripcion" };

/** De las suscripciones del cliente en Stripe, la de Pro que se puede cambiar. */
export function findUpgradeable(subscriptions: ReadonlyArray<StripeSubscription>, userId: string): UpgradeCheck {
  const mine = subscriptions.filter((item) => item.metadata?.user_id === userId && isActiveStatus(item.status));
  if (mine.some((item) => subscriptionPlan(item)?.plan === TO)) return { ok: false, reason: "ya-cambiado" };
  const found = mine.find((item) => subscriptionPlan(item)?.plan === FROM);
  if (!found) return { ok: false, reason: "sin-suscripcion" };
  if (found.pending_update) {
    const invoice = typeof found.latest_invoice === "object" ? found.latest_invoice : null;
    if (invoice?.status === "open" && invoice.hosted_invoice_url) return { ok: false, reason: "pago-a-medias", url: invoice.hosted_invoice_url };
  }
  if (found.status !== "active") return { ok: false, reason: "cobro-pendiente" };
  const item = found.items?.data?.[0];
  const interval = item?.price?.recurring?.interval;
  const periodStart = item?.current_period_start ?? found.current_period_start;
  const periodEnd = item?.current_period_end ?? found.current_period_end;
  if (!item?.id || (interval !== "month" && interval !== "year") || !periodStart || !periodEnd) return { ok: false, reason: "sin-suscripcion" };
  return {
    ok: true,
    subscription: {
      id: found.id,
      customer: found.customer,
      itemId: item.id,
      interval,
      launch: subscriptionPlan(found)?.launch === true,
      periodStart,
      periodEnd,
      // El portal de Stripe puede cancelar de las dos formas
      ends: Boolean(found.cancel_at_period_end || found.cancel_at),
    },
  };
}

export interface UpgradePrice {
  amountCents: number;
  /** Con él se busca en Stripe para no crear el mismo precio dos veces; lleva el importe, así un precio nuevo es otro. */
  lookupKey: string;
  params: Record<string, string>;
}

/** Precio de Pro con planos en Stripe, el mismo que se cobraría en Precios con esa forma de pago. */
export function upgradePrice(interval: Interval, launch: boolean): UpgradePrice {
  const plan = plans.find((candidate) => candidate.id === TO);
  // Quien entró con el precio de lanzamiento lo mantiene mientras siga suscrito, aunque la promoción ya haya acabado
  const price = launch && plan?.launchPrice ? plan.launchPrice : plan?.price;
  const euros = interval === "year" ? price?.yearly : price?.monthly;
  if (!plan || euros === undefined) throw new Error("Pro con planos no tiene ese precio");
  const amountCents = Math.round(euros * 100);
  const lookupKey = `instalacalc-${TO}-${interval}-${launch ? "lanzamiento" : "normal"}-${amountCents}`;
  return {
    amountCents,
    lookupKey,
    params: {
      currency: "eur",
      unit_amount: String(amountCents),
      "recurring[interval]": interval,
      tax_behavior: "inclusive",
      "product_data[name]": `InstalaCalc ${plan.name} (${interval === "year" ? "anual" : "mensual"}${launch ? ", precio de lanzamiento" : ""})`,
      lookup_key: lookupKey,
      "metadata[plan]": TO,
      "metadata[launch]": launch ? "1" : "0",
    },
  };
}

/** Pide a Stripe cuánto saldría el cambio en el momento `at`, sin cambiar nada. */
export function previewParams(subscription: UpgradeableSubscription, priceId: string, at: number): Record<string, string> {
  return {
    subscription: subscription.id,
    "subscription_details[items][0][id]": subscription.itemId,
    "subscription_details[items][0][price]": priceId,
    "subscription_details[proration_behavior]": "always_invoice",
    "subscription_details[proration_date]": String(at),
  };
}

/** Hace el cambio y cobra la diferencia ya, con el mismo momento que se enseñó. */
export function updateParams(subscription: UpgradeableSubscription, priceId: string, at: number): Record<string, string> {
  return {
    "items[0][id]": subscription.itemId,
    "items[0][price]": priceId,
    proration_behavior: "always_invoice",
    proration_date: String(at),
    payment_behavior: "pending_if_incomplete",
    "expand[]": "latest_invoice",
  };
}

export interface StripePreviewInvoice {
  amount_due: number;
  lines?: {
    data?: {
      amount: number;
      /** Hasta 2025 venía aquí; ahora, dentro de `parent`. */
      proration?: boolean;
      parent?: { subscription_item_details?: { proration?: boolean } | null } | null;
    }[];
  };
}

/** Traduce el recibo de muestra de Stripe. Null si no trae el prorrateo que se esperaba: entonces no se cobra nada. */
export function quoteFromPreview(invoice: StripePreviewInvoice, subscription: UpgradeableSubscription, renewalCents: number, at: number): UpgradeQuote | null {
  const lines = invoice.lines?.data ?? [];
  const prorated = lines.filter((line) => line.proration === true || line.parent?.subscription_item_details?.proration === true);
  const creditCents = -prorated.reduce((sum, line) => sum + Math.min(0, line.amount), 0);
  const chargeCents = prorated.reduce((sum, line) => sum + Math.max(0, line.amount), 0);
  // Tiene que haber un descuento por Pro y un cargo mayor por Pro con planos
  if (creditCents <= 0 || chargeCents < creditCents) return null;
  // Si la muestra trae algo más (la próxima cuota), eso no se cobra ahora
  const dueCents = prorated.length === lines.length ? Math.max(0, invoice.amount_due) : chargeCents - creditCents;
  // Nunca más que la diferencia: si Stripe pide otra cosa (una deuda anterior), se mira a mano
  if (dueCents > chargeCents - creditCents) return null;
  return { dueCents, chargeCents, creditCents, renewalCents, interval: subscription.interval, periodEnd: subscription.periodEnd, ends: subscription.ends, at };
}

/** ¿Sigue valiendo un importe calculado en `at`? */
export function quoteIsFresh(at: number, subscription: UpgradeableSubscription, nowSeconds: number): boolean {
  return at <= nowSeconds && nowSeconds - at <= QUOTE_SECONDS && at >= subscription.periodStart && nowSeconds < subscription.periodEnd;
}
