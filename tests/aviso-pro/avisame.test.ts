import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { onRequestPost, type KvStore } from "../../functions/api/avisame";
import { features } from "@/config/sitio";
import { CONSENT_VERSION, parseWaitlistRequest, waitlistKey } from "@/lib/aviso-pro/datos";

/** Almacén KV de mentira, en memoria. */
function fakeKv(): KvStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async put(key, value) {
      data.set(key, value);
    },
    async delete(key) {
      data.delete(key);
    },
  };
}

const ORIGIN = "https://instalacalc.es";

function post(body: unknown, origin: string | null = ORIGIN): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  return new Request(`${ORIGIN}/api/avisame`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("parseWaitlistRequest", () => {
  it("acepta un alta con consentimiento y normaliza el correo", () => {
    expect(parseWaitlistRequest({ action: "alta", email: "  Pepe@Ejemplo.ES ", consent: true, interest: "pro" })).toEqual({
      ok: true,
      value: { action: "alta", email: "pepe@ejemplo.es", interest: "pro" },
    });
  });

  it("rechaza el alta sin la casilla marcada", () => {
    expect(parseWaitlistRequest({ action: "alta", email: "a@b.es", interest: "pro" }).ok).toBe(false);
    expect(parseWaitlistRequest({ action: "alta", email: "a@b.es", consent: "true" }).ok).toBe(false);
  });

  it("rechaza correos mal escritos", () => {
    for (const email of ["", "pepe", "pepe@", "@b.es", "a@b", "a b@c.es", `${"a".repeat(250)}@b.es`]) {
      expect(parseWaitlistRequest({ action: "alta", email, consent: true }).ok).toBe(false);
    }
  });

  it("rechaza planes que no existen", () => {
    expect(parseWaitlistRequest({ action: "alta", email: "a@b.es", consent: true, interest: "gratis" }).ok).toBe(false);
  });

  it("acepta la baja sin casilla", () => {
    expect(parseWaitlistRequest({ action: "baja", email: "a@b.es" })).toEqual({
      ok: true,
      value: { action: "baja", email: "a@b.es" },
    });
  });

  it("reconoce a los robots por el campo trampa", () => {
    expect(parseWaitlistRequest({ action: "alta", email: "a@b.es", consent: true, website: "http://spam" })).toEqual({
      ok: true,
      value: { action: "robot" },
    });
  });
});

describe("/api/avisame", () => {
  // La lista solo admite altas mientras no se puede pagar
  const payments = features.payments;
  const setPayments = (value: boolean) => Object.assign(features, { payments: value });
  beforeEach(() => setPayments(false));
  afterEach(() => setPayments(payments));

  it("con los pagos abiertos no apunta a nadie, pero deja borrarse", async () => {
    setPayments(true);
    const kv = fakeKv();
    kv.data.set(waitlistKey("a@b.es"), "{}");
    expect((await onRequestPost({ request: post({ action: "alta", email: "otro@b.es", consent: true }), env: { AVISOS_PRO: kv } })).status).toBe(410);
    expect(kv.data.size).toBe(1);
    expect((await onRequestPost({ request: post({ action: "baja", email: "a@b.es" }), env: { AVISOS_PRO: kv } })).status).toBe(200);
    expect(kv.data.size).toBe(0);
  });

  it("guarda el correo con el consentimiento y la fecha", async () => {
    const kv = fakeKv();
    const response = await onRequestPost({ request: post({ action: "alta", email: "Pepe@Ejemplo.es", consent: true, interest: "proPlanos" }), env: { AVISOS_PRO: kv } });
    expect(response.status).toBe(200);
    const saved = JSON.parse(kv.data.get(waitlistKey("pepe@ejemplo.es")) ?? "{}");
    expect(saved).toMatchObject({ email: "pepe@ejemplo.es", interest: "proPlanos", consentVersion: CONSENT_VERSION });
    expect(Number.isNaN(Date.parse(saved.createdAt))).toBe(false);
  });

  it("no duplica y conserva la fecha de la primera alta", async () => {
    const kv = fakeKv();
    kv.data.set(waitlistKey("a@b.es"), JSON.stringify({ createdAt: "2026-01-01T00:00:00.000Z" }));
    await onRequestPost({ request: post({ action: "alta", email: "A@b.es", consent: true, interest: "pro" }), env: { AVISOS_PRO: kv } });
    expect(kv.data.size).toBe(1);
    expect(JSON.parse(kv.data.get(waitlistKey("a@b.es")) ?? "{}").createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("borra el correo al darse de baja y responde igual si no estaba", async () => {
    const kv = fakeKv();
    kv.data.set(waitlistKey("a@b.es"), "{}");
    const first = await onRequestPost({ request: post({ action: "baja", email: "a@b.es" }), env: { AVISOS_PRO: kv } });
    const second = await onRequestPost({ request: post({ action: "baja", email: "otro@b.es" }), env: { AVISOS_PRO: kv } });
    expect(kv.data.size).toBe(0);
    expect(await first.json()).toEqual(await second.json());
  });

  it("no guarda nada de los robots", async () => {
    const kv = fakeKv();
    const response = await onRequestPost({ request: post({ action: "alta", email: "a@b.es", consent: true, website: "x" }), env: { AVISOS_PRO: kv } });
    expect(response.status).toBe(200);
    expect(kv.data.size).toBe(0);
  });

  it("rechaza peticiones desde otras webs o sin origen", async () => {
    const kv = fakeKv();
    const body = { action: "alta", email: "a@b.es", consent: true };
    expect((await onRequestPost({ request: post(body, "https://otra.web"), env: { AVISOS_PRO: kv } })).status).toBe(403);
    expect((await onRequestPost({ request: post(body, null), env: { AVISOS_PRO: kv } })).status).toBe(403);
    expect(kv.data.size).toBe(0);
  });

  it("rechaza peticiones enormes o que no son JSON", async () => {
    const kv = fakeKv();
    expect((await onRequestPost({ request: post("x".repeat(5000)), env: { AVISOS_PRO: kv } })).status).toBe(413);
    expect((await onRequestPost({ request: post("no es json"), env: { AVISOS_PRO: kv } })).status).toBe(400);
  });

  it("avisa si el almacén aún no está enlazado", async () => {
    const response = await onRequestPost({ request: post({ action: "alta", email: "a@b.es", consent: true }), env: {} });
    expect(response.status).toBe(503);
  });
});
