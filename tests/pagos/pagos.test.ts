import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkoutItem, checkoutParams, documentsToRemove, invoiceFooter, parsePurchaseRequest } from "@/lib/pagos/catalogo";
import { actionForEvent, currentSubscription, profileFromSubscription } from "@/lib/pagos/avisos";
import { verifyStripeSignature } from "@/lib/pagos/servidor";

const USER = "00000000-0000-4000-8000-000000000001";

describe("petición de compra", () => {
  it("acepta suscripciones y packs válidos", () => {
    expect(parsePurchaseRequest({ kind: "subscription", plan: "pro", interval: "year" })).toEqual({
      kind: "subscription",
      plan: "pro",
      interval: "year",
    });
    expect(parsePurchaseRequest({ kind: "pack", documents: 3 })).toEqual({ kind: "pack", documents: 3 });
  });
  it("rechaza lo que no existe", () => {
    expect(parsePurchaseRequest({ kind: "subscription", plan: "free", interval: "month" })).toBeNull();
    expect(parsePurchaseRequest({ kind: "subscription", plan: "pro", interval: "week" })).toBeNull();
    expect(parsePurchaseRequest({ kind: "pack", documents: 2 })).toBeNull();
    expect(parsePurchaseRequest({ kind: "pack", documents: "3" })).toBeNull();
    expect(parsePurchaseRequest(null)).toBeNull();
    expect(parsePurchaseRequest({ kind: "subscription", plan: "pro", interval: "month", amount: 1 })).not.toBeNull();
  });
});

describe("precio que pone el servidor", () => {
  it("packs: 3,90 / 6,90 / 9,90 € en pago único", () => {
    expect(checkoutItem({ kind: "pack", documents: 1 }, USER, 0)).toMatchObject({ mode: "payment", amountCents: 390 });
    expect(checkoutItem({ kind: "pack", documents: 3 }, USER, 0).amountCents).toBe(690);
    expect(checkoutItem({ kind: "pack", documents: 5 }, USER, 0).metadata).toEqual({
      user_id: USER,
      kind: "pack",
      documents: "5",
    });
  });
  it("precio de lanzamiento mientras queden plazas", () => {
    const launch = checkoutItem({ kind: "subscription", plan: "pro", interval: "month" }, USER, 99);
    expect(launch).toMatchObject({ mode: "subscription", amountCents: 990, interval: "month" });
    expect(launch.metadata.launch).toBe("1");
    expect(checkoutItem({ kind: "subscription", plan: "proPlanos", interval: "year" }, USER, 0).amountCents).toBe(16900);
  });
  it("precio normal cuando se acaban las 100 plazas", () => {
    const normal = checkoutItem({ kind: "subscription", plan: "pro", interval: "month" }, USER, 100);
    expect(normal.amountCents).toBe(1490);
    expect(normal.metadata.launch).toBe("0");
    expect(checkoutItem({ kind: "subscription", plan: "proPlanos", interval: "year" }, USER, 100).amountCents).toBe(24900);
  });
  it("parámetros de Checkout: IVA incluido, euros, datos en la suscripción", () => {
    const item = checkoutItem({ kind: "subscription", plan: "pro", interval: "year" }, USER, 0);
    const params = checkoutParams(item, { origin: "https://instalacalc.es", customerId: null, email: "a@b.es", userId: USER });
    expect(params["line_items[0][price_data][currency]"]).toBe("eur");
    expect(params["line_items[0][price_data][tax_behavior]"]).toBe("inclusive");
    expect(params["line_items[0][price_data][recurring][interval]"]).toBe("year");
    expect(params["subscription_data[metadata][user_id]"]).toBe(USER);
    expect(params.customer_email).toBe("a@b.es");
    expect(params.customer_creation).toBeUndefined();
    expect(params.success_url).toBe("https://instalacalc.es/cuenta?pago=ok");
    // Junto al botón de pagar: enlace a las condiciones (Stripe admite hasta 1.200 caracteres)
    expect(params["custom_text[submit][message]"]).toContain("https://instalacalc.es/condiciones");
    expect(params["custom_text[submit][message]"].length).toBeLessThan(1200);
  });
  it("pack con cliente ya creado en Stripe", () => {
    const item = checkoutItem({ kind: "pack", documents: 1 }, USER, 0);
    const params = checkoutParams(item, { origin: "https://x.es", customerId: "cus_1", email: "a@b.es", userId: USER });
    expect(params.customer).toBe("cus_1");
    expect(params.customer_email).toBeUndefined();
    expect(params["line_items[0][price_data][recurring][interval]"]).toBeUndefined();
    expect(params["subscription_data[metadata][user_id]"]).toBeUndefined();
    expect(params["customer_update[name]"]).toBe("auto");
    expect(params["customer_update[address]"]).toBe("auto");
  });
  it("factura: dirección, NIF opcional, IVA desglosado y pie del vendedor", () => {
    const pack = checkoutParams(checkoutItem({ kind: "pack", documents: 3 }, USER, 0), {
      origin: "https://instalacalc.es",
      customerId: null,
      email: "a@b.es",
      userId: USER,
      taxRateId: "txr_1",
      invoiceFooter: "Ana · NIF 1 · Calle 1",
    });
    expect(pack.billing_address_collection).toBe("required");
    expect(pack["tax_id_collection[enabled]"]).toBe("true");
    expect(pack["line_items[0][tax_rates][0]"]).toBe("txr_1");
    expect(pack["invoice_creation[enabled]"]).toBe("true");
    expect(pack["invoice_creation[invoice_data][footer]"]).toBe("Ana · NIF 1 · Calle 1");
    expect(pack["customer_update[name]"]).toBeUndefined();
    // Las suscripciones ya tienen factura: Stripe no admite invoice_creation en ellas
    const sub = checkoutParams(checkoutItem({ kind: "subscription", plan: "pro", interval: "month" }, USER, 0), {
      origin: "https://instalacalc.es",
      customerId: null,
      email: "a@b.es",
      userId: USER,
      taxRateId: "txr_1",
    });
    expect(sub["invoice_creation[enabled]"]).toBeUndefined();
    expect(sub["tax_id_collection[enabled]"]).toBe("true");
    expect(sub["line_items[0][tax_rates][0]"]).toBe("txr_1");
    // Sin tipo de IVA (Stripe falló) el pago sigue, sin desglose
    const plain = checkoutParams(checkoutItem({ kind: "pack", documents: 1 }, USER, 0), {
      origin: "https://x.es",
      customerId: null,
      email: "a@b.es",
      userId: USER,
    });
    expect(plain["line_items[0][tax_rates][0]"]).toBeUndefined();
    expect(plain["invoice_creation[invoice_data][footer]"]).toBeUndefined();
  });
  it("pie de factura con nombre, NIF y domicilio", () => {
    expect(invoiceFooter({ name: "Ana", nif: "123", address: "Calle 1" })).toBe("Ana · NIF 123 · Calle 1");
    expect(invoiceFooter({ name: null, nif: null, address: null })).toBeNull();
  });
  it("documentos que se quitan al devolver un pack", () => {
    expect(documentsToRemove(1, 390, 390)).toBe(1);
    expect(documentsToRemove(3, 690, 460)).toBe(2); // devuelve 2 sin usar de 3
    expect(documentsToRemove(5, 990, 198)).toBe(1); // 1 de 5
    expect(documentsToRemove(5, 990, 0)).toBe(0);
    expect(documentsToRemove(5, 990, 5000)).toBe(5);
  });
});

describe("firma de los avisos de Stripe", () => {
  const secret = "whsec_prueba";
  const payload = '{"id":"evt_1"}';
  const now = 1_800_000_000;
  const sign = (t: number, body = payload, key = secret) =>
    `t=${t},v1=${createHmac("sha256", key).update(`${t}.${body}`).digest("hex")}`;

  it("acepta una firma buena y reciente", async () => {
    expect(await verifyStripeSignature(payload, sign(now), secret, now)).toBe(true);
    expect(await verifyStripeSignature(payload, `${sign(now)},v1=00ff`, secret, now + 200)).toBe(true);
  });
  it("rechaza firma de otra clave, cuerpo cambiado, aviso viejo o cabecera rara", async () => {
    expect(await verifyStripeSignature(payload, sign(now, payload, "otra"), secret, now)).toBe(false);
    expect(await verifyStripeSignature('{"id":"evt_2"}', sign(now), secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, sign(now - 301), secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, "t=abc,v1=zz", secret, now)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${now}`, secret, now)).toBe(false);
  });
});

describe("avisos de Stripe", () => {
  const sub = {
    id: "sub_1",
    status: "active",
    customer: "cus_1",
    metadata: { user_id: USER, plan: "pro", launch: "1" },
    items: { data: [{ current_period_end: 1_800_000_000 }] },
  };
  it("suscripción activa: plan, fecha, cliente y plaza de lanzamiento", () => {
    expect(profileFromSubscription(sub)).toEqual({
      userId: USER,
      patch: {
        plan: "pro",
        plan_status: "active",
        plan_period_end: new Date(1_800_000_000 * 1000).toISOString(),
        stripe_customer_id: "cus_1",
        launch_price: true,
      },
    });
  });
  it("cobro pendiente mantiene el plan; cancelada vuelve a gratis y libera la plaza", () => {
    expect(profileFromSubscription({ ...sub, status: "past_due" })?.patch.plan).toBe("pro");
    const canceled = profileFromSubscription({ ...sub, status: "canceled" })?.patch;
    expect(canceled).toMatchObject({ plan: "free", plan_status: "canceled", launch_price: false });
    expect(profileFromSubscription({ ...sub, cancel_at_period_end: true })?.patch).toMatchObject({
      plan: "pro",
      plan_status: "cancela_al_final",
    });
  });
  it("un aviso tardío de una suscripción vieja ya cancelada no quita el plan de la nueva", () => {
    const old = { ...sub, id: "sub_viejo", status: "canceled", metadata: { user_id: USER, plan: "pro", launch: "0" } };
    const current = { ...sub, id: "sub_nuevo", metadata: { user_id: USER, plan: "proPlanos", launch: "0" } };
    expect(currentSubscription(old, [old, current])).toBe(current);
    expect(profileFromSubscription(currentSubscription(old, [old, current]))?.patch.plan).toBe("proPlanos");
    // Sin otra activa (o de otra cuenta), manda la del aviso: vuelve a Gratis
    expect(currentSubscription(old, [old])).toBe(old);
    expect(currentSubscription(old, [{ ...current, metadata: { user_id: "otra", plan: "pro" } }])).toBe(old);
    // Una activa manda siempre ella misma
    expect(currentSubscription(current, [old])).toBe(current);
  });
  it("ignora suscripciones sin datos de InstalaCalc", () => {
    expect(profileFromSubscription({ ...sub, metadata: {} })).toBeNull();
    expect(profileFromSubscription({ ...sub, metadata: { user_id: USER, plan: "free" } })).toBeNull();
  });
  it("decide la acción de cada aviso", () => {
    const ev = (type: string, object: Record<string, unknown>) => ({ id: "evt", type, livemode: true, data: { object } });
    expect(actionForEvent(ev("customer.subscription.deleted", { id: "sub_9" }))).toEqual({
      type: "syncSubscription",
      subscriptionId: "sub_9",
    });
    expect(
      actionForEvent(ev("checkout.session.completed", { id: "cs_1", mode: "subscription", subscription: "sub_2" })),
    ).toEqual({ type: "syncSubscription", subscriptionId: "sub_2" });
    const pack = {
      id: "cs_2",
      mode: "payment",
      payment_status: "paid",
      customer: "cus_3",
      metadata: { kind: "pack", user_id: USER, documents: "3" },
    };
    expect(actionForEvent(ev("checkout.session.completed", pack))).toEqual({
      type: "grantPack",
      sessionId: "cs_2",
      userId: USER,
      documents: 3,
      customerId: "cus_3",
      paymentIntentId: null,
    });
    expect(actionForEvent(ev("checkout.session.completed", { ...pack, payment_status: "unpaid" }))).toEqual({ type: "ignore" });
    expect(actionForEvent(ev("checkout.session.async_payment_succeeded", pack)).type).toBe("grantPack");
    expect(actionForEvent(ev("invoice.paid", { id: "in_1" }))).toEqual({ type: "ignore" });
    expect(
      actionForEvent(ev("charge.refunded", { id: "ch_1", payment_intent: "pi_1", amount: 690, amount_refunded: 460 })),
    ).toEqual({ type: "refundPack", paymentIntentId: "pi_1", amountCents: 690, refundedCents: 460 });
    expect(actionForEvent(ev("charge.refunded", { id: "ch_2", payment_intent: null, amount: 690 }))).toEqual({
      type: "ignore",
    });
  });
});
