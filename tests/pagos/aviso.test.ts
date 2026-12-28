import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "@/functions/api/pagos/stripe";

// La función que recibe los avisos de Stripe, con Stripe y Supabase imitados.

const USER = "11111111-1111-4111-8111-111111111111";
const env = { RESEND_API_KEY: "re_prueba", STRIPE_SECRET_KEY: "sk_prueba", STRIPE_WEBHOOK_SECRET: "whsec_prueba", SUPABASE_SECRET_KEY: "sb_secret_prueba" };

function world(status: string, { account = true, refundedCents = 0, emailStatus = 200 } = {}) {
  const subscription = { id: "sub_1", status, customer: "cus_1", metadata: { user_id: USER, plan: "pro" }, items: { data: [{ current_period_end: 1_800_000_000 }] } };
  const written: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.stripe.com/v1/subscriptions?")) return Response.json({ data: [subscription] });
      if (url.startsWith("https://api.stripe.com/v1/subscriptions/")) return Response.json(subscription);
      if (url.startsWith("https://api.stripe.com/v1/payment_intents/")) return Response.json({ latest_charge: { amount: 990, amount_refunded: refundedCents } });
      if (url.includes("/profiles?") && init?.method === "GET") return Response.json(account ? [{ id: USER }] : []);
      if (url.startsWith("https://api.resend.com/") && emailStatus !== 200) return new Response("no", { status: emailStatus });
      written.push({ url: decodeURIComponent(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response(null, { status: 204 });
    }),
  );
  return written;
}

async function send(event: Record<string, unknown>): Promise<number> {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(`${t}.${payload}`).digest("hex");
  const request = new Request("https://instalacalc.es/api/pagos/stripe", { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${signature}` }, body: payload });
  return (await onRequestPost({ request, env })).status;
}
const changed = { id: "evt_1", livemode: true, type: "customer.subscription.updated", data: { object: { id: "sub_1" } } };

afterEach(() => vi.unstubAllGlobals());

describe("el plan según el aviso de Stripe", () => {
  it("una suscripción activa da el plan, tenga lo que tenga la cuenta", async () => {
    const written = world("active");
    expect(await send(changed)).toBe(200);
    expect(written).toHaveLength(1);
    expect(written[0].url).toMatch(new RegExp(`/profiles\\?id=eq\\.${USER}$`));
    expect(written[0].body).toMatchObject({ plan: "pro", plan_status: "active" });
  });

  it("una que se acaba vuelve a Gratis, pero no quita un plan regalado", async () => {
    const written = world("canceled");
    expect(await send(changed)).toBe(200);
    expect(written).toHaveLength(1);
    expect(written[0].url).toMatch(/&or=\(plan_status\.is\.null,plan_status\.neq\.regalo\)$/);
    expect(written[0].body).toMatchObject({ plan: "free", plan_status: "canceled" });
  });

  it("un aviso del modo de prueba no cambia nada", async () => {
    const written = world("active");
    expect(await send({ ...changed, livemode: false })).toBe(200);
    expect(await send({ ...changed, livemode: undefined })).toBe(200);
    expect(written).toEqual([]);
  });
});

describe("pagos que llegan a destiempo", () => {
  const paid = {
    id: "evt_2",
    livemode: true,
    type: "checkout.session.completed",
    data: { object: { id: "cs_1", mode: "payment", payment_status: "paid", customer: "cus_1", subscription: null, payment_intent: "pi_1", metadata: { kind: "pack", user_id: USER, documents: "5" } } },
  };

  it("un pack sin devolver suma sus documentos y nada más", async () => {
    const written = world("active");
    expect(await send(paid)).toBe(200);
    expect(written.map((call) => call.url.split("/").pop())).toEqual(["grant_pack_credits"]);
  });

  it("si la devolución llegó antes que el pago, los documentos se quitan", async () => {
    const written = world("active", { refundedCents: 990 });
    expect(await send(paid)).toBe(200);
    expect(written.map((call) => call.url.split("/").pop())).toEqual(["grant_pack_credits", "revoke_pack_credits"]);
    expect(written[1].body).toEqual({ p_session_id: "cs_1", p_removed_total: 5 });
  });

  it("con la cuenta ya borrada no suma nada y avisa al titular", async () => {
    for (const event of [paid, changed]) {
      const written = world("active", { account: false });
      expect(await send(event)).toBe(200);
      expect(written).toHaveLength(1);
      expect(written[0].url).toBe("https://api.resend.com/emails");
      expect(written[0].body).toMatchObject({ subject: "Un cobro sin cuenta" });
      expect(String(written[0].body.text)).toContain(event === paid ? "cs_1" : "sub_1");
      vi.unstubAllGlobals();
    }
  });

  it("si no se puede avisar al titular, Stripe lo repite", async () => {
    world("active", { account: false, emailStatus: 500 });
    expect(await send(paid)).toBe(500);
  });
});
