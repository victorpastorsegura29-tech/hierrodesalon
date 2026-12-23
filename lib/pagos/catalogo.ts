// Qué se cobra en cada compra. Los importes salen SOLO de config/planes.ts:
// el navegador dice qué quiere («Pro al año», «pack de 3») y el servidor pone
// el precio. Así nadie puede pagar menos cambiando la petición.

import { launchOffer, plans, type PlanId } from "../../config/planes";

export type PaidPlanId = Extract<PlanId, "pro" | "proPlanos">;
export type Interval = "month" | "year";

/** Dónde se pasa de Pro a Pro con planos (cambio.ts): se abre calculando ya el importe. */
export const UPGRADE_PATH = "/cuenta?cambiar=plan";

/** Lo que pide el navegador. */
export type PurchaseRequest =
  | { kind: "subscription"; plan: PaidPlanId; interval: Interval }
  | { kind: "pack"; documents: number };

/** Lo que se manda a Stripe para crear el pago. */
export interface CheckoutItem {
  mode: "subscription" | "payment";
  /** Céntimos de euro, IVA incluido. */
  amountCents: number;
  /** Nombre que ve el cliente en la página de pago y en el recibo. */
  name: string;
  interval?: Interval;
  /** Se guarda en Stripe y vuelve en el aviso (webhook). Solo texto. */
  metadata: Record<string, string>;
}

const PAID_PLANS: readonly PaidPlanId[] = ["pro", "proPlanos"];

/** Lee y valida la petición del navegador. Devuelve null si no vale. */
export function parsePurchaseRequest(body: unknown): PurchaseRequest | null {
  if (!body || typeof body !== "object") return null;
  const data = body as Record<string, unknown>;
  if (data.kind === "subscription") {
    const plan = data.plan;
    const interval = data.interval;
    if (!PAID_PLANS.includes(plan as PaidPlanId)) return null;
    if (interval !== "month" && interval !== "year") return null;
    return { kind: "subscription", plan: plan as PaidPlanId, interval };
  }
  if (data.kind === "pack") {
    const documents = data.documents;
    if (typeof documents !== "number" || !packOption(documents)) return null;
    return { kind: "pack", documents };
  }
  return null;
}

function packOption(documents: number) {
  return plans.find((plan) => plan.id === "packs")?.packOptions?.find((option) => option.documents === documents);
}

function toCents(euros: number): number {
  return Math.round(euros * 100);
}

/**
 * Precio y datos de la compra. `launchSeatsTaken` es cuántos suscriptores ya
 * tienen el precio de lanzamiento: si quedan plazas, se aplica.
 */
export function checkoutItem(request: PurchaseRequest, userId: string, launchSeatsTaken: number): CheckoutItem {
  if (request.kind === "pack") {
    const option = packOption(request.documents);
    if (!option) throw new Error("Pack desconocido");
    return {
      mode: "payment",
      amountCents: toCents(option.price),
      name: `InstalaCalc: ${option.documents} ${option.documents === 1 ? "documento" : "documentos"} (boletín o memoria)`,
      metadata: { user_id: userId, kind: "pack", documents: String(option.documents) },
    };
  }

  const plan = plans.find((candidate) => candidate.id === request.plan);
  if (!plan) throw new Error("Plan desconocido");
  const launch = Boolean(launchOffer.active && plan.launchPrice && launchSeatsTaken < launchOffer.seats);
  const price = launch && plan.launchPrice ? plan.launchPrice : plan.price;
  const euros = request.interval === "year" ? price.yearly : price.monthly;
  if (euros === undefined) throw new Error("Este plan no tiene pago anual");
  return {
    mode: "subscription",
    amountCents: toCents(euros),
    name: `InstalaCalc ${plan.name} (${request.interval === "year" ? "anual" : "mensual"}${launch ? ", precio de lanzamiento" : ""})`,
    interval: request.interval,
    metadata: { user_id: userId, kind: "subscription", plan: plan.id, launch: launch ? "1" : "0" },
  };
}

/** Parámetros de Stripe Checkout en el formato de formulario que pide su API. */
export function checkoutParams(
  item: CheckoutItem,
  options: {
    origin: string;
    customerId: string | null;
    email: string;
    userId: string;
    /** Tipo de IVA del 21 % en Stripe (txr_...), para que la factura lo desglose. */
    taxRateId?: string | null;
    /** Pie de la factura con los datos del vendedor (nombre, NIF, domicilio). */
    invoiceFooter?: string | null;
  },
): Record<string, string> {
  const params: Record<string, string> = {
    mode: item.mode,
    locale: "es",
    client_reference_id: options.userId,
    success_url: `${options.origin}/cuenta?pago=ok`,
    cancel_url: `${options.origin}/precios?pago=cancelado`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(item.amountCents),
    "line_items[0][price_data][tax_behavior]": "inclusive",
    "line_items[0][price_data][product_data][name]": item.name,
  };
  if (item.interval) params["line_items[0][price_data][recurring][interval]"] = item.interval;
  // IVA incluido en el precio: con el tipo del 21 % la factura separa base e IVA
  // sin cambiar lo que paga el cliente.
  if (options.taxRateId) params["line_items[0][tax_rates][0]"] = options.taxRateId;

  // Factura: dirección de facturación siempre y NIF opcional (lo pone quien
  // la quiera para su contabilidad; un particular puede dejarlo vacío).
  params.billing_address_collection = "required";
  params["tax_id_collection[enabled]"] = "true";
  // Las suscripciones ya generan su factura en Stripe; los pagos únicos, solo si se pide.
  if (item.mode === "payment") {
    params["invoice_creation[enabled]"] = "true";
    params["invoice_creation[invoice_data][description]"] = item.name;
    if (options.invoiceFooter) params["invoice_creation[invoice_data][footer]"] = options.invoiceFooter;
    params["invoice_creation[invoice_data][metadata][user_id]"] = options.userId;
  }
  // Junto al botón de pagar: condiciones y renuncia informada al desistimiento
  // de lo que se use (artículos 103.m y 108.4 del TRLGDCU), y dónde se desiste (artículo 97.1.j).
  params["custom_text[submit][message]"] =
    item.mode === "subscription"
      ? `Al pagar aceptas las condiciones de compra (${options.origin}/condiciones) y pides que el plan empiece ya. Puedes cancelar cuando quieras. Desistimiento: 14 días si eres particular (se descuentan los días usados); 7 días y sin haberlo usado si compras como profesional. Se hace en ${options.origin}/desistir.`
      : `Al pagar aceptas las condiciones de compra (${options.origin}/condiciones) y pides recibir los documentos al momento, sabiendo que pierdes el derecho a desistir de cada uno al descargarlo. De los que no hayas usado puedes desistir en 14 días (7 si compras como profesional) en ${options.origin}/desistir.`;
  if (options.customerId) {
    params.customer = options.customerId;
    // Con un cliente ya creado, Stripe exige permiso para guardarle el nombre
    // y la dirección que escriba (salen en la factura).
    params["customer_update[name]"] = "auto";
    params["customer_update[address]"] = "auto";
  } else {
    params.customer_email = options.email;
    if (item.mode === "payment") params.customer_creation = "always";
  }
  for (const [key, value] of Object.entries(item.metadata)) {
    params[`metadata[${key}]`] = value;
    // La suscripción guarda también los datos: sus avisos no traen los del pago.
    if (item.mode === "subscription") params[`subscription_data[metadata][${key}]`] = value;
  }
  return params;
}

/** Pie de las facturas: quién vende (lo exige el Reglamento de facturación). */
export function invoiceFooter(owner: { name: string | null; nif: string | null; address: string | null }): string | null {
  const parts = [owner.name, owner.nif ? `NIF ${owner.nif}` : null, owner.address].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Cuántos documentos de un pack se quitan según lo devuelto (proporcional al importe). */
export function documentsToRemove(documents: number, amountCents: number, refundedCents: number): number {
  if (documents <= 0 || amountCents <= 0 || refundedCents <= 0) return 0;
  if (refundedCents >= amountCents) return documents;
  return Math.min(documents, Math.round((documents * refundedCents) / amountCents));
}
