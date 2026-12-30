import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { owner } from "@/config/sitio";
import { onRequestPost } from "@/functions/api/desistir";
import { onRequestPost as onRetry } from "@/functions/api/desistir/pendientes";
import { ownerEmail, receiptEmail } from "@/lib/desistir/correo";
import { declarationMailto, parseDeclaration, refundDeadline, submittedText, type Withdrawal } from "@/lib/desistir/datos";
import { createTestDatabase, type TestDatabase } from "../base/base";

const NOW = new Date("2026-12-22T09:32:05Z");
const GOOD = { name: "Ana Pérez", contract: "pro", purchasedOn: "2026-12-20", accountEmail: "Ana@Example.com ", receiptEmail: "" };
const ENV = { SUPABASE_SECRET_KEY: "sb_secret_prueba", RESEND_API_KEY: "re_prueba" };
const uuid = () => crypto.randomUUID();

describe("declaración", () => {
  it("el justificante va al correo de la cuenta si no se pide otro", () => {
    expect(parseDeclaration(GOOD, NOW)).toEqual({
      ok: true,
      value: { name: "Ana Pérez", contract: "pro", purchasedOn: "2026-12-20", accountEmail: "ana@example.com", receiptEmail: "ana@example.com" },
    });
  });
  it("la fecha es opcional y no se rechaza por antigua", () => {
    expect(parseDeclaration({ ...GOOD, purchasedOn: "" }, NOW)).toMatchObject({ ok: true, value: { purchasedOn: null } });
    expect(parseDeclaration({ ...GOOD, purchasedOn: "2025-01-01" }, NOW).ok).toBe(true);
  });
  it.each([
    ["name", { name: "  " }],
    ["name", { name: "Compra en https://malo.example" }],
    ["name", { name: "Gana dinero en malo.com" }],
    ["name", { name: "Oferta bit.ly/abc" }],
    ["name", { name: "a".repeat(121) }],
    ["contract", { contract: "free" }],
    ["purchasedOn", { purchasedOn: "2026-02-30" }],
    ["purchasedOn", { purchasedOn: "2026-12-23" }],
    ["accountEmail", { accountEmail: "ana" }],
    ["receiptEmail", { receiptEmail: "ana@" }],
  ])("dice qué campo está mal: %s", (field, change) => {
    expect(parseDeclaration({ ...GOOD, ...change }, NOW)).toMatchObject({ ok: false, field });
  });
  it.each(["M.Carmen Ruiz", "Fco. José Pérez-Coméndez", "Reformas Ruiz S.L.", "J.M. Esteve", "Ma.Inés Vidal"])("admite un nombre con puntos: %s", (name) => {
    expect(parseDeclaration({ ...GOOD, name }, NOW)).toMatchObject({ ok: true, value: { name } });
  });
  it("fecha y hora de Madrid, en invierno, en verano y al cambiar de día", () => {
    expect(submittedText("2026-12-22T09:32:05Z")).toBe("22 de diciembre de 2026, a las 10:32:05 (hora peninsular española)");
    expect(submittedText("2027-07-01T22:00:00Z")).toBe("2 de julio de 2027, a las 00:00:00 (hora peninsular española)");
    expect(refundDeadline("2026-12-22T09:32:05Z")).toBe("5 de enero de 2027");
    expect(refundDeadline("2026-12-22T23:30:00Z")).toBe("6 de enero de 2027");
  });
  it("si la web falla, el correo ya va escrito", () => {
    const parsed = parseDeclaration(GOOD, NOW);
    if (!parsed.ok) throw new Error("no vale");
    const link = decodeURIComponent(declarationMailto(parsed.value));
    expect(link.startsWith(`mailto:${owner.contactEmail}?`)).toBe(true);
    expect(link).toContain("desisto de mi contrato de InstalaCalc: Plan Pro, comprado el 20 de diciembre de 2026.");
  });
});

describe("correos", () => {
  const withdrawal: Withdrawal = {
    id: "abcdef12-0000-4000-8000-000000000001",
    submittedAt: "2026-12-22T09:32:05.000Z",
    name: "Ana <b>Pérez</b> & Hijos",
    contract: "packs",
    purchasedOn: null,
    accountEmail: "ana@example.com",
    receiptEmail: "otra@example.com",
  };
  it("el justificante lleva el contenido, la fecha y la hora", () => {
    const email = receiptEmail(withdrawal);
    expect(email.to).toBe("otra@example.com");
    for (const body of [email.html, email.text]) {
      expect(body).toContain("22 de diciembre de 2026, a las 10:32:05");
      expect(body).toContain("desisto de mi contrato");
      expect(body).toContain("Documentos sueltos");
      expect(body).toContain("ana@example.com");
      expect(body).toContain("5 de enero de 2027");
    }
    expect(email.html).toContain("Ana &lt;b&gt;Pérez&lt;/b&gt; &amp; Hijos");
    expect(email.html).not.toContain("<b>Pérez");
  });
  it("el titular sabe hasta cuándo tiene y que el justificante va a otro correo", () => {
    const email = ownerEmail(withdrawal)!;
    expect(email.to).toBe(owner.contactEmail);
    expect(email.replyTo).toBe("otra@example.com");
    expect(email.subject).toContain("5 de enero de 2027");
    expect(email.text).toContain("Ojo:");
    expect(ownerEmail({ ...withdrawal, receiptEmail: withdrawal.accountEmail })!.text).not.toContain("Ojo:");
  });
});

describe("presentar un desistimiento (base de prueba, Resend imitado)", () => {
  let base: TestDatabase;
  let sent: Array<{ key: string | null; to: string }> = [];
  let resendStatus: (to: string) => number = () => 200;
  let databaseDown = false;

  beforeAll(async () => {
    base = await createTestDatabase();
  }, 60_000);
  beforeEach(async () => {
    sent = [];
    resendStatus = () => 200;
    databaseDown = false;
    await base.admin("delete from public.withdrawals");
    await base.admin("delete from net.calls");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (url === "https://api.resend.com/emails") {
        const to = (body.to as string[])[0];
        const status = resendStatus(to);
        if (status === 200) sent.push({ key: headers.get("Idempotency-Key"), to });
        return new Response("{}", { status });
      }
      if (databaseDown) return new Response("caída", { status: 503 });
      const fn = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url)![1];
      expect(headers.get("apikey")).toBe(ENV.SUPABASE_SECRET_KEY);
      return new Response(JSON.stringify(await base.serverRpc(fn, body)), { status: 200 });
    });
    return () => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    };
  });

  const post = (body: unknown, headers: Record<string, string> = {}, env: Partial<typeof ENV> = ENV) =>
    onRequestPost({
      request: new Request("https://instalacalc.es/api/desistir", {
        method: "POST",
        headers: { Origin: "https://instalacalc.es", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      env,
    });
  const retry = (ticket: unknown) => onRetry({ request: new Request("https://instalacalc.es/api/desistir/pendientes", { method: "POST", body: JSON.stringify({ ticket }) }), env: ENV });

  it("lo apunta y manda los dos correos, sin sesión", async () => {
    const id = uuid();
    const response = await post({ id, ...GOOD });
    expect(response.status).toBe(200);
    const result = (await response.json()) as { ok: boolean; id: string; submittedAt: string; receiptSent: boolean };
    expect(result).toMatchObject({ ok: true, id, receiptSent: true });
    expect(Math.abs(Date.now() - Date.parse(result.submittedAt))).toBeLessThan(60_000);
    expect(sent.map((email) => email.to).sort()).toEqual(["ana@example.com", owner.contactEmail]);
    const rows = await base.admin<{ purchased_on: string; emailed_at: unknown }>("select purchased_on::text, emailed_at from public.withdrawals");
    expect(rows).toHaveLength(1);
    expect(rows[0].purchased_on).toBe("2026-12-20");
    expect(rows[0].emailed_at).not.toBeNull();
  });
  it("repetir la misma petición no lo apunta dos veces y conserva la hora", async () => {
    const id = uuid();
    const first = (await (await post({ id, ...GOOD })).json()) as { submittedAt: string };
    const second = (await (await post({ id, ...GOOD })).json()) as { submittedAt: string };
    expect(second.submittedAt).toBe(first.submittedAt);
    expect(new Set(sent.map((email) => email.key)).size).toBe(2);
    expect(await base.admin("select 1 from public.withdrawals")).toHaveLength(1);
  });
  it("rechaza otras webs, lo mal escrito y lo que falta por configurar", async () => {
    expect((await post({ id: uuid(), ...GOOD }, { Origin: "https://otra.example" })).status).toBe(403);
    expect((await post("{")).status).toBe(400);
    expect((await post("null")).status).toBe(400);
    expect((await post({ ...GOOD })).status).toBe(400);
    expect((await post({ id: uuid(), ...GOOD, name: "" })).status).toBe(400);
    expect((await post("x".repeat(5000))).status).toBe(413);
    expect((await post({ id: uuid(), ...GOOD }, {}, { SUPABASE_SECRET_KEY: "x" })).status).toBe(503);
    expect(sent).toEqual([]);
  });
  it("con la base caída no dice que está presentado", async () => {
    databaseDown = true;
    expect((await post({ id: uuid(), ...GOOD })).status).toBe(502);
    expect(sent).toEqual([]);
  });
  it("frena los envíos seguidos al mismo correo y desde el mismo sitio", async () => {
    for (let index = 0; index < 5; index += 1) expect((await post({ id: uuid(), ...GOOD })).status).toBe(200);
    expect((await post({ id: uuid(), ...GOOD })).status).toBe(429);
    await base.admin("delete from public.withdrawals");
    const from = { "CF-Connecting-IP": "203.0.113.7" };
    for (let index = 0; index < 10; index += 1) expect((await post({ id: uuid(), ...GOOD, accountEmail: `p${index}@example.com` }, from)).status).toBe(200);
    expect((await post({ id: uuid(), ...GOOD, accountEmail: "p11@example.com" }, from)).status).toBe(429);
    expect((await post({ id: uuid(), ...GOOD, accountEmail: "p11@example.com" }, { "CF-Connecting-IP": "203.0.113.8" })).status).toBe(200);
  });
  it("si un correo falla queda apuntado y la base lo reintenta", async () => {
    resendStatus = (to) => (to === "ana@example.com" ? 500 : 200);
    expect(await (await post({ id: uuid(), ...GOOD })).json()).toMatchObject({ ok: true, receiptSent: false });
    const tick = async () => {
      await base.admin("select public.withdrawals_tick()");
      return base.admin<{ url: string; body: { ticket: string } }>("select url, body from net.calls order by id");
    };
    expect(await tick()).toEqual([]); // Aún no han pasado 3 minutos
    await base.admin("update public.withdrawals set created_at = now() - interval '5 minutes'");
    const calls = await tick();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://instalacalc.es/api/desistir/pendientes");

    resendStatus = () => 200;
    expect((await retry(uuid())).status).toBe(403);
    expect((await retry("x")).status).toBe(400);
    expect(await (await retry(calls[0].body.ticket)).json()).toEqual({ ok: true, sent: 1, pending: 0 });
    expect((await retry(calls[0].body.ticket)).status).toBe(403);
    expect(await tick()).toHaveLength(1);
  });
  it("deja de reintentar a las 23 horas; borra la huella al día y lo demás a los 6 años", async () => {
    resendStatus = () => 500;
    await post({ id: uuid(), ...GOOD }, { "CF-Connecting-IP": "203.0.113.7" });
    await base.admin("update public.withdrawals set created_at = now() - interval '25 hours'");
    await base.admin("select public.withdrawals_tick()");
    expect(await base.admin("select 1 from net.calls")).toEqual([]);
    expect(await base.admin("select ip_hash from public.withdrawals")).toEqual([{ ip_hash: null }]);
    await base.admin("update public.withdrawals set created_at = now() - interval '6 years 1 day'");
    await base.admin("select public.withdrawals_tick()");
    expect(await base.admin("select 1 from public.withdrawals")).toEqual([]);
  });
  it("desde la web no se puede leer ni llamar a nada", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(base.queryAs(role, null, "select * from public.withdrawals")).rejects.toThrow(/permission denied/);
      await expect(base.queryAs(role, null, "select public.withdrawals_pending()")).rejects.toThrow(/permission denied/);
      await expect(base.queryAs(role, null, `select public.withdrawal_emailed('${uuid()}')`)).rejects.toThrow(/permission denied/);
      await expect(base.queryAs(role, null, `select public.withdrawal_add('${uuid()}', 'a', 'pro', null, 'a@b.es', 'a@b.es', null)`)).rejects.toThrow(/permission denied/);
      await expect(base.queryAs(role, null, "select public.withdrawals_tick()")).rejects.toThrow(/permission denied/);
    }
  });
});
