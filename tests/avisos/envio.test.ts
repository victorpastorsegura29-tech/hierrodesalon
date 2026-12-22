import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, addYears } from "@/lib/agenda/fechas";
import { buildReminders } from "@/lib/agenda/recordatorios";
import { emptyAgenda, type AgendaData } from "@/lib/agenda/tipos";
import { BATCH_SIZE, isTicket, MAX_CALLS, NOTICES_FROM, sendDueNotices } from "@/lib/avisos/envio";
import { onRequestPost } from "@/functions/api/avisos/enviar";
import { createTestDatabase, type TestDatabase } from "../base/base";

// El envío de verdad contra la base de prueba; Resend se imita apuntando lo que se le pide.

const ENV = { SUPABASE_SECRET_KEY: "sb_secret_prueba", RESEND_API_KEY: "re_prueba" };

interface SentEmail {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  reply_to?: string;
}

interface ResendCall {
  key: string | null;
  emails: SentEmail[];
}

let base: TestDatabase;
let today = "";
let counter = 0;
let resend: ResendCall[] = [];
/** Qué contesta el Resend de mentira a cada llamada (por defecto, bien). */
let resendAnswer: (call: ResendCall, index: number) => number = () => 200;
let supabaseCalls: string[] = [];
let failMark = 0;

const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const headers = new Headers(init?.headers);
  const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : null;
  if (url === "https://api.resend.com/emails/batch") {
    if (headers.get("Authorization") !== `Bearer ${ENV.RESEND_API_KEY}`) return new Response("{}", { status: 401 });
    const call = { key: headers.get("Idempotency-Key"), emails: body as SentEmail[] };
    resend.push(call);
    const status = resendAnswer(call, resend.length - 1);
    return new Response(JSON.stringify(status === 200 ? { data: call.emails.map((_, index) => ({ id: `id-${index}` })) } : { message: "error" }), { status });
  }
  const match = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url);
  if (!match) return new Response("no encontrado", { status: 404 });
  if (headers.get("apikey") !== ENV.SUPABASE_SECRET_KEY) return new Response("{}", { status: 401 });
  const fn = match[1];
  supabaseCalls.push(fn);
  if (fn === "mark_reminders_sent" && failMark > 0) {
    failMark -= 1;
    return new Response("fallo de paso", { status: 503 });
  }
  const result =
    fn === "due_reminders"
      ? await base.admin("select user_id, email, key, send_on::text, kind, title, detail from public.due_reminders()")
      : await base.serverRpc(fn, body as Record<string, unknown>);
  return new Response(JSON.stringify(result), { status: 200, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const send = (ticket: string) => sendDueNotices(ENV, ticket, { fetchImpl: fakeFetch, wait: async () => undefined });

async function proUser(name = "avisos"): Promise<{ id: string; email: string }> {
  counter += 1;
  const email = `${name}${counter}@ejemplo.es`;
  const id = await base.createUser(email);
  await base.admin("update public.profiles set plan = 'pro' where id = $1", [id]);
  return { id, email };
}

/** Una agenda con una inspección que vence dentro de `days` días y los avisos por correo activados. */
function agendaDueIn(days: number, name = "Bar La Esquina"): AgendaData {
  return {
    ...emptyAgenda(),
    settings: { noticeMonths: 3, emailNotices: true },
    clients: [{ id: "c1", name, phone: "600 000 001", email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: today }],
    installations: [
      {
        id: "i1",
        clientId: "c1",
        address: "Calle Mayor, 4",
        kind: "publica-concurrencia",
        powerKw: 20,
        parkingSpaces: null,
        initialOverride: "auto",
        certificateDate: addYears(addDays(today, days), -5),
        inspections: [],
        notes: "",
        createdAt: today,
      },
    ],
  };
}

const remind = (userId: string, data: AgendaData) => base.rpc(userId, "reminders_sync", { p_items: buildReminders(data, today) });

/** Lo que hace la tarea de la mañana: deja un vale y «llama» a la web. Devuelve el vale. */
async function morningTicket(): Promise<string | null> {
  await base.admin("delete from net.calls");
  await base.admin("select public.send_due_reminders()");
  const calls = await base.admin<{ body: { ticket: string } }>("select body from net.calls");
  return calls[0]?.body.ticket ?? null;
}

beforeAll(async () => {
  base = await createTestDatabase();
  today = (await base.admin<{ day: string }>("select public.madrid_today()::text as day"))[0].day;
}, 120_000);

beforeEach(async () => {
  resend = [];
  supabaseCalls = [];
  resendAnswer = () => 200;
  failMark = 0;
  await base.admin("delete from public.reminders");
  await base.admin("delete from public.cron_tickets");
});

describe("mandar los avisos de la agenda", () => {
  it("de la agenda al correo: el aviso que toca hoy sale una vez y no se repite", async () => {
    const ana = await proUser("ana");
    await remind(ana.id, agendaDueIn(20));
    const ticket = await morningTicket();
    expect(isTicket(ticket)).toBe(true);

    expect(await send(ticket!)).toEqual({ ok: true, sent: 1, pending: 0, reminders: 1 });
    expect(resend).toHaveLength(1);
    expect(resend[0].key).toBe(`avisos/${ticket}/0`);
    expect(resend[0].emails).toEqual([
      expect.objectContaining({ from: NOTICES_FROM, to: [ana.email], subject: "Inspección periódica: Bar La Esquina", reply_to: "dudas@instalacalc.es" }),
    ]);
    expect(resend[0].emails[0].text).toContain("Calle Mayor, 4. La inspección periódica vence el");
    expect(resend[0].emails[0].text).toContain("Teléfono: 600 000 001.");

    // El mismo vale no sirve dos veces
    expect(await send(ticket!)).toEqual({ ok: false, error: "vale" });
    // Al día siguiente (otro vale) ya no hay nada de esa inspección que mandar: ni se llama a la web
    await remind(ana.id, agendaDueIn(20));
    expect(await morningTicket()).toBeNull();
    expect(resend).toHaveLength(1);
  });

  it("sin un vale bueno no se lee ni se manda nada", async () => {
    const ana = await proUser();
    await remind(ana.id, agendaDueIn(20));
    expect(await send("00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "vale" });
    expect(supabaseCalls).toEqual(["take_cron_ticket"]);
    expect(resend).toEqual([]);
  });

  it("un correo por persona con todos sus avisos; quien no tiene nada hoy no recibe nada", async () => {
    const ana = await proUser("ana");
    const luis = await proUser("luis");
    const eva = await proUser("eva");
    const two = agendaDueIn(20);
    two.installations.push({ ...two.installations[0], id: "i2", address: "Avenida del Puerto, 10" });
    await remind(ana.id, two);
    await remind(luis.id, agendaDueIn(5, "Comunidad Calle del Sol"));
    await remind(eva.id, agendaDueIn(300));

    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: 2, pending: 0, reminders: 3 });
    const emails = resend.flatMap((call) => call.emails);
    expect(emails.map((email) => email.to[0]).sort()).toEqual([ana.email, luis.email].sort());
    const forAna = emails.find((email) => email.to[0] === ana.email);
    expect(forAna?.subject).toBe("Tienes 2 avisos de tu agenda");
    expect(forAna?.text).toContain("Avenida del Puerto, 10");
    expect(emails.find((email) => email.to[0] === luis.email)?.subject).toBe("Inspección periódica: Comunidad Calle del Sol");
  });

  it("si Resend falla, queda pendiente y sale al día siguiente", async () => {
    const ana = await proUser();
    await remind(ana.id, agendaDueIn(20));
    resendAnswer = () => 500;
    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: 0, pending: 1, reminders: 0 });
    resendAnswer = () => 200;
    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: 1, pending: 0, reminders: 1 });
  });

  it("si Resend pide ir más despacio, espera y lo vuelve a intentar con la misma clave", async () => {
    const ana = await proUser();
    await remind(ana.id, agendaDueIn(20));
    resendAnswer = (_call, index) => (index === 0 ? 429 : 200);
    const ticket = (await morningTicket())!;
    expect(await send(ticket)).toEqual({ ok: true, sent: 1, pending: 0, reminders: 1 });
    expect(resend.map((call) => call.key)).toEqual([`avisos/${ticket}/0`, `avisos/${ticket}/0`]);
  });

  it("una dirección que Resend rechaza no deja sin aviso a los demás", async () => {
    const users = [await proUser("uno"), await proUser("mala"), await proUser("tres"), await proUser("cuatro"), await proUser("cinco")];
    for (const user of users) await remind(user.id, agendaDueIn(20));
    const bad = users[1].email;
    resendAnswer = (call) => (call.emails.some((email) => email.to[0] === bad) ? 422 : 200);
    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: 4, pending: 1, reminders: 4 });
    const delivered = resend.filter((call) => !call.emails.some((email) => email.to[0] === bad)).flatMap((call) => call.emails.map((email) => email.to[0]));
    expect(delivered.sort()).toEqual(users.filter((user) => user.email !== bad).map((user) => user.email).sort());
    // Cada grupo va con su propia clave: ninguno se confunde con otro
    expect(new Set(resend.map((call) => call.key)).size).toBe(resend.length);
    // El rechazado sigue pendiente
    expect(await base.admin("select count(*)::int as n from public.reminders where sent_at is null and send_on <= public.madrid_today() and user_id = $1", [users[1].id])).toEqual([{ n: 1 }]);
  });

  it("si marcar como enviado falla una vez, se reintenta (para no repetir el correo mañana)", async () => {
    const ana = await proUser();
    await remind(ana.id, agendaDueIn(20));
    failMark = 1;
    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: 1, pending: 0, reminders: 1 });
    expect(supabaseCalls.filter((fn) => fn === "mark_reminders_sent")).toHaveLength(2);
    expect(await morningTicket()).toBeNull();
  });

  it("muchas personas: van de 100 en 100 y sin pasarse de llamadas", async () => {
    const total = BATCH_SIZE * 2 + 30;
    await base.admin(
      `with nuevos as (
         insert into auth.users (email, email_confirmed_at)
         select 'masivo' || n || '@ejemplo.es', now() from generate_series(1, $1::int) n returning id
       )
       select count(*) from nuevos`,
      [total],
    );
    await base.admin("update public.profiles set plan = 'pro' where email like 'masivo%'");
    await base.admin("insert into public.reminders (user_id, key, send_on, kind, title) select id, 'insp:x:1', public.madrid_today(), 'inspeccion', 'Inspección periódica: Cliente' from public.profiles where email like 'masivo%'");
    expect(await send((await morningTicket())!)).toEqual({ ok: true, sent: total, pending: 0, reminders: total });
    expect(resend.map((call) => call.emails.length)).toEqual([BATCH_SIZE, BATCH_SIZE, 30]);
    expect(supabaseCalls.length + resend.length).toBeLessThanOrEqual(MAX_CALLS);
  });
});

describe("la dirección /api/avisos/enviar", () => {
  const post = (body: string, env: Record<string, string> = ENV) =>
    onRequestPost({ request: new Request("https://instalacalc.es/api/avisos/enviar", { method: "POST", body }), env });

  it("sin las claves en Cloudflare dice que falta configurar, sin intentar nada", async () => {
    const response = await post(JSON.stringify({ ticket: "11111111-1111-4111-8111-111111111111" }), { SUPABASE_SECRET_KEY: "x" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "sin-configurar" });
  });

  it("rechaza lo que no lleva un vale con forma de vale", async () => {
    expect((await post("no es json")).status).toBe(400);
    expect((await post(JSON.stringify({ ticket: "1 or 1=1" }))).status).toBe(400);
    expect((await post(JSON.stringify({}))).status).toBe(400);
    expect((await post("null")).status).toBe(400);
    expect((await post(JSON.stringify({ ticket: "x".repeat(5000) }))).status).toBe(413);
  });
});
