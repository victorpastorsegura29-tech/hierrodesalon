// Pasar de Pro a Pro con planos, con un Stripe de mentira que prorratea por
// segundos como el de verdad. Aquí no hay red ni cobros.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "@/functions/api/pagos/cambiar";
import { onRequestPost as createCheckout } from "@/functions/api/pagos/crear";
import { profileFromSubscription, subscriptionPlan, type StripeSubscription } from "@/lib/pagos/avisos";
import { findUpgradeable, parseUpgradeRequest, quoteFromPreview, quoteIsFresh, upgradePrice, type UpgradeableSubscription, type UpgradeQuote } from "@/lib/pagos/cambio";

const USER = "00000000-0000-4000-8000-000000000001";
const DAY = 86_400;
const START = Math.floor(Date.UTC(2026, 11, 1) / 1000);
const END = START + 30 * DAY;
const HALF = START + 15 * DAY;
const env = { STRIPE_SECRET_KEY: "sk_live_x", SUPABASE_SECRET_KEY: "sb_secret_x" };

const pro = (rest: Partial<StripeSubscription> = {}, interval = "month"): StripeSubscription => ({
  id: "sub_1",
  status: "active",
  customer: "cus_1",
  metadata: { user_id: USER, plan: "pro", launch: "1", kind: "subscription" },
  items: { data: [{ id: "si_1", current_period_start: START, current_period_end: END, price: { recurring: { interval }, metadata: {} } }] },
  pending_update: null,
  latest_invoice: { status: "paid", hosted_invoice_url: "https://invoice.stripe.com/i/viejo" },
  ...rest,
});

/** Stripe y Supabase de mentira. */
function world(options: { subscriptions?: StripeSubscription[]; paidCents?: number; plan?: string; planStatus?: string; customer?: string | null; card?: "ok" | "banco"; extraLine?: boolean } = {}) {
  const calls: { method: string; path: string; params: Record<string, string>; key: string | null }[] = [];
  const prices = new Map<string, { id: string; amount: number; params: Record<string, string> }>();
  const subscriptions = options.subscriptions ?? [pro()];
  const paid = options.paidCents ?? 990;
  const prorate = (at: number, amount: number) => {
    const share = (END - at) / (END - START);
    const credit = -Math.round(paid * share);
    const charge = Math.round(amount * share);
    const lines = [
      { amount: credit, parent: { subscription_item_details: { proration: true } } },
      { amount: charge, parent: { subscription_item_details: { proration: true } } },
      ...(options.extraLine ? [{ amount, parent: { subscription_item_details: { proration: false } } }] : []),
    ];
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    return { amount_due: total < 50 ? 0 : total, lines: { data: lines } };
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers);
    if (url.hostname !== "api.stripe.com") {
      if (url.pathname === "/auth/v1/user") return headers.get("Authorization") === "Bearer bueno" ? reply({ id: USER, email: "ana@ejemplo.es" }) : reply({}, 401);
      if (url.pathname === "/rest/v1/profiles")
        return reply([{ id: USER, email: "ana@ejemplo.es", plan: options.plan ?? "pro", plan_status: options.planStatus ?? "active", stripe_customer_id: options.customer === undefined ? "cus_1" : options.customer, launch_price: true }]);
      return reply({}, 404);
    }
    const path = url.pathname.replace("/v1/", "");
    const params = Object.fromEntries(new URLSearchParams(String(init.body ?? "")));
    calls.push({ method: init.method ?? "GET", path, params, key: headers.get("Idempotency-Key") });
    if (path === "subscriptions" && init.method === "GET") return reply({ data: subscriptions });
    if (path === "prices" && init.method === "GET") {
      const found = prices.get(url.searchParams.get("lookup_keys[]") ?? "");
      return reply({ data: found ? [{ id: found.id }] : [] });
    }
    if (path === "prices") {
      const price = { id: `price_${prices.size + 1}`, amount: Number(params.unit_amount), params };
      prices.set(params.lookup_key, price);
      return reply({ id: price.id });
    }
    const priceOf = (id: string) => [...prices.values()].find((price) => price.id === id);
    if (path === "invoices/create_preview") {
      const price = priceOf(params["subscription_details[items][0][price]"]);
      return price ? reply(prorate(Number(params["subscription_details[proration_date]"]), price.amount)) : reply({ error: { message: "No such price" } }, 400);
    }
    if (path === "subscriptions/sub_1") {
      const price = priceOf(params["items[0][price]"]);
      if (!price) return reply({ error: { message: "No such price" } }, 400);
      if (options.card === "banco") {
        subscriptions[0] = { ...subscriptions[0], pending_update: { expires_at: 1 }, latest_invoice: { status: "open", hosted_invoice_url: "https://invoice.stripe.com/i/nuevo" } };
      } else {
        const item = subscriptions[0].items?.data?.[0];
        const interval = price.params["recurring[interval]"];
        subscriptions[0] = {
          ...subscriptions[0],
          items: { data: [{ ...item, price: { recurring: { interval }, metadata: { plan: price.params["metadata[plan]"], launch: price.params["metadata[launch]"] } } }] },
        };
      }
      return reply(subscriptions[0]);
    }
    return reply({ error: { message: `no imitado: ${path}` } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  const updates = () => calls.filter((call) => call.method === "POST" && call.path.startsWith("subscriptions/"));
  return { calls, prices, subscriptions, updates };
}

const ask = async (body: unknown, { token = "bueno", origin = "https://instalacalc.es" } = {}) => {
  const response = await onRequestPost({
    request: new Request("https://instalacalc.es/api/pagos/cambiar", { method: "POST", headers: { Origin: origin, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    env,
  });
  return { http: response.status, ...((await response.json()) as { ok: boolean; error?: string; status?: string; url?: string; changed?: boolean; quote: UpgradeQuote }) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: HALF * 1000, toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cuánto se paga", () => {
  it("a mitad de mes, la mitad de la diferencia, con el precio de lanzamiento que ya tenía", async () => {
    const stripe = world();
    const { quote, ...rest } = await ask({ action: "quote" });
    expect(rest).toMatchObject({ http: 200, ok: true, status: "importe" });
    expect(quote).toEqual({ dueCents: 350, chargeCents: 845, creditCents: 495, renewalCents: 1690, interval: "month", periodEnd: END, ends: false, at: HALF });
    // Solo se ha preguntado: la suscripción no se toca
    expect(stripe.updates()).toEqual([]);
  });

  it("cuantos menos días quedan, menos se paga", async () => {
    world();
    const due: number[] = [];
    for (const day of [1, 10, 20, 25]) {
      vi.setSystemTime((START + day * DAY) * 1000);
      due.push((await ask({ action: "quote" })).quote.dueCents);
    }
    expect(due).toEqual([677, 467, 233, 117]);
  });

  it("sin precio de lanzamiento, y al año", async () => {
    const normal = pro({ metadata: { user_id: USER, plan: "pro", launch: "0" } });
    world({ subscriptions: [normal], paidCents: 1490 });
    expect((await ask({ action: "quote" })).quote).toMatchObject({ dueCents: 500, renewalCents: 2490 });
    world({ subscriptions: [pro({}, "year")], paidCents: 9900 });
    expect((await ask({ action: "quote" })).quote).toMatchObject({ dueCents: 3500, renewalCents: 16900, interval: "year" });
  });

  it("si la diferencia es menor que el mínimo de la tarjeta, hoy no se cobra", async () => {
    world();
    vi.setSystemTime((END - DAY) * 1000);
    expect((await ask({ action: "quote" })).quote).toMatchObject({ dueCents: 0, chargeCents: 56, creditCents: 33 });
  });

  it("si la muestra trae además la próxima cuota, no se cuenta en lo de hoy", async () => {
    world({ extraLine: true });
    expect((await ask({ action: "quote" })).quote.dueCents).toBe(350);
  });

  it("con el plan cancelado se avisa de que no se renueva", async () => {
    world({ subscriptions: [pro({ cancel_at_period_end: true })] });
    expect((await ask({ action: "quote" })).quote.ends).toBe(true);
    world({ subscriptions: [pro({ cancel_at: END })] });
    expect((await ask({ action: "quote" })).quote.ends).toBe(true);
  });
});

describe("hacer el cambio", () => {
  it("cobra lo que se enseñó, con el mismo momento, y el aviso de Stripe pone el plan nuevo", async () => {
    const stripe = world();
    const { quote } = await ask({ action: "quote" });
    vi.setSystemTime((HALF + 600) * 1000);
    expect(await ask({ action: "confirm", at: quote.at, dueCents: quote.dueCents })).toMatchObject({ http: 200, ok: true, status: "hecho" });
    const [update] = stripe.updates();
    expect(update.params).toEqual({
      "items[0][id]": "si_1",
      "items[0][price]": "price_1",
      proration_behavior: "always_invoice",
      proration_date: String(HALF),
      payment_behavior: "pending_if_incomplete",
      "expand[]": "latest_invoice",
    });
    expect(update.key).toBe(`cambio-sub_1-${HALF}`);
    // El precio se crea una sola vez, con el IVA incluido y el plan en sus datos
    expect(stripe.calls.filter((call) => call.method === "POST" && call.path === "prices")).toHaveLength(1);
    expect([...stripe.prices.values()][0].params).toMatchObject({ unit_amount: "1690", tax_behavior: "inclusive", "metadata[plan]": "proPlanos", "metadata[launch]": "1" });
    // Lo que verá el aviso: plan nuevo aunque los datos de la suscripción digan «pro», y conserva la plaza de lanzamiento
    expect(stripe.subscriptions[0].metadata?.plan).toBe("pro");
    expect(profileFromSubscription(stripe.subscriptions[0])?.patch).toMatchObject({ plan: "proPlanos", plan_status: "active", launch_price: true });
    // Y repetirlo no cobra otra vez
    expect(await ask({ action: "confirm", at: quote.at, dueCents: quote.dueCents })).toMatchObject({ http: 409, error: "ya-cambiado" });
    expect(stripe.updates()).toHaveLength(1);
  });

  it("si el importe no es el que se enseñó o es viejo, no cobra y enseña el de ahora", async () => {
    const stripe = world();
    const { quote } = await ask({ action: "quote" });
    expect(await ask({ action: "confirm", at: quote.at, dueCents: 1 })).toMatchObject({ status: "importe", changed: true, quote: { dueCents: 350 } });
    vi.setSystemTime((HALF + DAY) * 1000);
    expect(await ask({ action: "confirm", at: quote.at, dueCents: 350 })).toMatchObject({ status: "importe", changed: true, quote: { dueCents: 327, at: HALF + DAY } });
    // Un momento futuro (menos días, más barato) tampoco vale
    expect(await ask({ action: "confirm", at: END - DAY, dueCents: 0 })).toMatchObject({ status: "importe", changed: true });
    expect(stripe.updates()).toEqual([]);
  });

  it("si el banco pide confirmar, sigue en Pro hasta que se paga, y se vuelve a la misma página", async () => {
    const stripe = world({ card: "banco" });
    const { quote } = await ask({ action: "quote" });
    const waiting = { status: "pago-a-medias", url: "https://invoice.stripe.com/i/nuevo" };
    expect(await ask({ action: "confirm", at: quote.at, dueCents: quote.dueCents })).toMatchObject(waiting);
    expect(profileFromSubscription(stripe.subscriptions[0])?.patch.plan).toBe("pro");
    expect(await ask({ action: "quote" })).toMatchObject(waiting);
    expect(await ask({ action: "confirm", at: quote.at, dueCents: quote.dueCents })).toMatchObject(waiting);
    expect(stripe.updates()).toHaveLength(1);
  });
});

describe("quién puede cambiar", () => {
  it("sin sesión, desde otra web o con una petición rara, no", async () => {
    const stripe = world();
    expect(await ask({ action: "quote" }, { token: "malo" })).toMatchObject({ http: 401, error: "sesion" });
    expect(await ask({ action: "quote" }, { origin: "https://otra.es" })).toMatchObject({ http: 403 });
    expect(await ask({ action: "confirm", at: HALF, dueCents: -1 })).toMatchObject({ http: 400 });
    expect(stripe.calls).toEqual([]);
  });

  it("sin suscripción, con una de otra cuenta, con una renovación sin pagar o ya con Pro con planos, no", async () => {
    world({ customer: null });
    expect(await ask({ action: "quote" })).toMatchObject({ http: 409, error: "sin-suscripcion" });
    world({ subscriptions: [pro({ metadata: { user_id: "otra", plan: "pro" } })] });
    expect(await ask({ action: "quote" })).toMatchObject({ http: 409, error: "sin-suscripcion" });
    world({ subscriptions: [pro({ status: "canceled" })] });
    expect(await ask({ action: "quote" })).toMatchObject({ http: 409, error: "sin-suscripcion" });
    world({ subscriptions: [pro({ status: "past_due" })] });
    expect(await ask({ action: "quote" })).toMatchObject({ http: 409, error: "cobro-pendiente" });
    world({ subscriptions: [pro({ metadata: { user_id: USER, plan: "proPlanos" } })] });
    expect(await ask({ action: "quote" })).toMatchObject({ http: 409, error: "ya-cambiado" });
  });

  it("comprar Pro con planos teniendo Pro lleva al cambio en vez de crear otra suscripción", async () => {
    const buy = async (plan: string) => {
      const response = await createCheckout({
        request: new Request("https://instalacalc.es/api/pagos/crear", {
          method: "POST",
          headers: { Origin: "https://instalacalc.es", Authorization: "Bearer bueno" },
          body: JSON.stringify({ kind: "subscription", plan, interval: "month" }),
        }),
        env,
      });
      return ((await response.json()) as { error?: string }).error;
    };
    world();
    expect(await buy("proPlanos")).toBe("cambiar-plan");
    expect(await buy("pro")).toBe("ya-suscrito");
    world({ planStatus: "regalo" });
    expect(await buy("proPlanos")).toBe("ya-suscrito");
    world({ plan: "proPlanos" });
    expect(await buy("proPlanos")).toBe("ya-suscrito");
  });
});

describe("piezas", () => {
  const subscription: UpgradeableSubscription = { id: "sub_1", customer: "cus_1", itemId: "si_1", interval: "month", launch: true, periodStart: START, periodEnd: END, ends: false };
  const line = (amount: number) => ({ amount, proration: true });

  it("lee la petición", () => {
    expect(parseUpgradeRequest({ action: "quote", dueCents: 1 })).toEqual({ action: "quote" });
    expect(parseUpgradeRequest({ action: "confirm", at: 5, dueCents: 0 })).toEqual({ action: "confirm", at: 5, dueCents: 0 });
    for (const bad of [null, "quote", {}, { action: "confirm" }, { action: "confirm", at: "5", dueCents: 1 }, { action: "confirm", at: 1.5, dueCents: 1 }]) expect(parseUpgradeRequest(bad)).toBeNull();
  });

  it("si Stripe contesta algo que no es la diferencia, no se enseña ningún importe", () => {
    expect(quoteFromPreview({ amount_due: 1690, lines: { data: [{ amount: 1690 }] } }, subscription, 1690, HALF)).toBeNull();
    expect(quoteFromPreview({ amount_due: 845, lines: { data: [line(845)] } }, subscription, 1690, HALF)).toBeNull();
    // Una deuda anterior que se sumaría al cobro
    expect(quoteFromPreview({ amount_due: 2000, lines: { data: [line(-495), line(845)] } }, subscription, 1690, HALF)).toBeNull();
    // Un saldo a favor sí se descuenta
    expect(quoteFromPreview({ amount_due: 100, lines: { data: [line(-495), line(845)] } }, subscription, 1690, HALF)?.dueCents).toBe(100);
  });

  it("entiende el recibo de muestra de verdad (entorno de prueba de Stripe, 22-dic-2026)", () => {
    // Pro a 9,90 € pagado por 31 días, cambio al décimo; el IVA del 21 % va dentro de cada línea
    const at = 1798798900;
    const real: UpgradeableSubscription = { ...subscription, periodStart: 1797934900, periodEnd: 1800613300 };
    const realLine = (amount: number) => ({ amount, parent: { subscription_item_details: { proration: true } } });
    const preview = { amount_due: 474, lines: { data: [realLine(-671), realLine(1145)] } };
    expect(quoteFromPreview(preview, real, 1690, at)).toEqual({ dueCents: 474, chargeCents: 1145, creditCents: 671, renewalCents: 1690, interval: "month", periodEnd: 1800613300, ends: false, at });
    const left = (real.periodEnd - at) / (real.periodEnd - real.periodStart);
    expect([Math.round(990 * left), Math.round(1690 * left)]).toEqual([671, 1145]);
  });

  it("el importe vale media hora y dentro del periodo pagado", () => {
    expect(quoteIsFresh(HALF, subscription, HALF + 1800)).toBe(true);
    expect(quoteIsFresh(HALF, subscription, HALF + 1801)).toBe(false);
    expect(quoteIsFresh(HALF + 1, subscription, HALF)).toBe(false);
    expect(quoteIsFresh(START - 1, subscription, START)).toBe(false);
    expect(quoteIsFresh(END - 60, subscription, END)).toBe(false);
  });

  it("los cuatro precios son los de Precios", () => {
    expect([upgradePrice("month", true), upgradePrice("year", true), upgradePrice("month", false), upgradePrice("year", false)].map((price) => price.amountCents)).toEqual([1690, 16900, 2490, 24900]);
  });

  it("el plan del precio manda sobre el de la suscripción; sin él, vale el de siempre", () => {
    expect(subscriptionPlan(pro())).toEqual({ plan: "pro", launch: true });
    const changed = pro({ items: { data: [{ id: "si_1", price: { metadata: { plan: "proPlanos", launch: "0" } } }] } });
    expect(subscriptionPlan(changed)).toEqual({ plan: "proPlanos", launch: false });
    expect(findUpgradeable([changed], USER)).toEqual({ ok: false, reason: "ya-cambiado" });
  });
});
