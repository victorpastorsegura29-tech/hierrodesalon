import { beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "./base";

// Avisos de la agenda por correo, contra el SQL de verdad
// (supabase/migrations/0006_avisos_por_correo.sql) en un Postgres en memoria.

let base: TestDatabase;
let counter = 0;
let today = "";

beforeAll(async () => {
  base = await createTestDatabase();
  today = (await base.admin<{ day: string }>("select public.madrid_today()::text as day"))[0].day;
}, 120_000);

type Answer = { ok: boolean; reason?: string; count?: number };
type Due = { user_id: string; email: string; key: string; send_on: string; kind: string; title: string; detail: string };

/** Fecha a `days` días de hoy (hora de Madrid), como AAAA-MM-DD. */
function day(days: number): string {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function user(plan: "free" | "pro" = "pro", confirmed = true): Promise<string> {
  counter += 1;
  const id = await base.createUser(`avisos${counter}@ejemplo.es`, { confirmed });
  if (plan !== "free") await base.admin("update public.profiles set plan = $1 where id = $2", [plan, id]);
  return id;
}

const reminder = (key: string, sendOn: string, title = "Inspección periódica", kind = "inspeccion") => ({ key, send_on: sendOn, kind, title, detail: "Local de Ana, C/ Sol, 1" });
const sync = (uid: string, items: unknown[]) => base.rpc<Answer>(uid, "reminders_sync", { p_items: items });
const pending = (uid: string) => base.admin<{ key: string; send_on: string; sent: boolean }>("select key, send_on::text, sent_at is not null as sent from public.reminders where user_id = $1 order by key", [uid]);
/** El resultado de una función que devuelve filas llega como una fila por llamada: se pide entero. */
const due = async () => base.admin<Due>("select user_id, email, key, send_on::text, kind, title, detail from public.due_reminders()");

describe("apuntar los avisos de la agenda", () => {
  it("solo con Pro; sin sesión, nada", async () => {
    const free = await user("free");
    expect(await sync(free, [reminder("insp-1", day(0))])).toEqual({ ok: false, reason: "plan" });
    expect(await pending(free)).toEqual([]);
    await expect(base.rpc(null, "reminders_sync", { p_items: [] })).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", free, "select * from public.reminders")).rejects.toThrow(/permission denied/);
  });

  it("la lista nueva sustituye a la anterior", async () => {
    const uid = await user();
    expect(await sync(uid, [reminder("insp-1", day(10)), reminder("cita-1", day(1), "Tus citas de mañana", "cita")])).toEqual({ ok: true, count: 2 });
    // Cambia la fecha de uno, se quita el otro y entra uno nuevo
    await sync(uid, [reminder("insp-1", day(20)), reminder("fix-1", day(5), "Plazo para corregir defectos", "subsanar")]);
    expect(await pending(uid)).toEqual([
      { key: "fix-1", send_on: day(5), sent: false },
      { key: "insp-1", send_on: day(20), sent: false },
    ]);
  });

  it("lo ya enviado no se repite ni se borra al volver a apuntar", async () => {
    const uid = await user();
    await sync(uid, [reminder("insp-1", day(0))]);
    await base.serverRpc("mark_reminders_sent", { p_items: [{ user_id: uid, key: "insp-1" }] });
    await sync(uid, [reminder("insp-1", day(0), "Otro texto"), reminder("insp-2", day(3))]);
    await sync(uid, [reminder("insp-2", day(3))]);
    expect(await pending(uid)).toEqual([
      { key: "insp-1", send_on: day(0), sent: true },
      { key: "insp-2", send_on: day(3), sent: false },
    ]);
    expect((await due()).filter((row) => row.user_id === uid)).toEqual([]);
  });

  it("una lista vacía desactiva los avisos, con cualquier plan", async () => {
    const uid = await user();
    await sync(uid, [reminder("insp-1", day(2))]);
    await base.admin("update public.profiles set plan = 'free' where id = $1", [uid]);
    expect(await sync(uid, [])).toEqual({ ok: true, count: 0 });
    expect(await pending(uid)).toEqual([]);
  });

  it("rechaza listas raras y recorta los textos largos", async () => {
    const uid = await user();
    await expect(base.rpc(uid, "reminders_sync", { p_items: { key: "x" } })).rejects.toThrow(/no válida/);
    await expect(sync(uid, [reminder("con espacios", day(1))])).rejects.toThrow();
    await expect(sync(uid, [{ ...reminder("a", day(1)), kind: "publicidad" }])).rejects.toThrow();
    await expect(sync(uid, [{ ...reminder("a", day(1)), send_on: "mañana" }])).rejects.toThrow();
    await expect(sync(uid, Array.from({ length: 1001 }, (_, index) => reminder(`k${index}`, day(1))))).rejects.toThrow(/Demasiados/);
    // Nada de lo anterior ha dejado avisos a medias
    expect(await pending(uid)).toEqual([]);
    await sync(uid, [{ ...reminder("largo", day(1)), title: "t".repeat(500), detail: "d".repeat(900) }, reminder("largo", day(2))]);
    const [row] = await base.admin<{ title: number; detail: number; total: number }>(
      "select char_length(title) as title, char_length(detail) as detail, (select count(*)::int from public.reminders where user_id = $1) as total from public.reminders where user_id = $1",
      [uid],
    );
    expect(row).toEqual({ title: 200, detail: 500, total: 1 });
  });
});

describe("qué se manda cada mañana", () => {
  it("los de hoy y los de los 3 últimos días, de cuentas Pro con el correo confirmado", async () => {
    const ana = await user();
    const sinConfirmar = await user("pro", false);
    const exPro = await user();
    await sync(ana, [reminder("hoy", day(0)), reminder("ayer", day(-1)), reminder("hace-3", day(-3)), reminder("hace-4", day(-4)), reminder("manana", day(1))]);
    await sync(sinConfirmar, [reminder("hoy", day(0))]);
    await sync(exPro, [reminder("hoy", day(0))]);
    await base.admin("update public.profiles set plan = 'free' where id = $1", [exPro]);

    const rows = (await due()).filter((row) => [ana, sinConfirmar, exPro].includes(row.user_id));
    expect(rows.map((row) => [row.user_id, row.key])).toEqual([
      [ana, "hace-3"],
      [ana, "ayer"],
      [ana, "hoy"],
    ]);
    expect(rows[0]).toMatchObject({ kind: "inspeccion", title: "Inspección periódica", detail: "Local de Ana, C/ Sol, 1", send_on: day(-3) });
    expect(rows[0].email).toMatch(/^avisos\d+@ejemplo\.es$/);

    expect(await base.serverRpc("mark_reminders_sent", { p_items: rows.map((row) => ({ user_id: row.user_id, key: row.key })) })).toBe(3);
    expect((await due()).filter((row) => row.user_id === ana)).toEqual([]);
    // Marcar otra vez no cuenta nada
    expect(await base.serverRpc("mark_reminders_sent", { p_items: [{ user_id: ana, key: "hoy" }] })).toBe(0);
  });

  it("solo el servidor puede leer los avisos, marcarlos y gastar vales", async () => {
    const uid = await user();
    for (const [fn, args] of [
      ["due_reminders", {}],
      ["mark_reminders_sent", { p_items: [] }],
      ["take_cron_ticket", { p_token: "00000000-0000-4000-8000-000000000000" }],
      ["send_due_reminders", {}],
    ] as const) {
      await expect(base.rpc(uid, fn, args)).rejects.toThrow(/permission denied/);
      await expect(base.rpc(null, fn, args)).rejects.toThrow(/permission denied/);
    }
    await expect(base.queryAs("authenticated", uid, "select * from public.cron_tickets")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", uid, "select * from public.app_config")).rejects.toThrow(/permission denied/);
  });

  it("el vale sirve una vez y caduca a los 10 minutos", async () => {
    const fresh = "11111111-1111-4111-8111-111111111111";
    const old = "22222222-2222-4222-8222-222222222222";
    await base.admin("insert into public.cron_tickets (token) values ($1)", [fresh]);
    await base.admin("insert into public.cron_tickets (token, created_at) values ($1, now() - interval '11 minutes')", [old]);
    expect(await base.serverRpc("take_cron_ticket", { p_token: fresh })).toBe(true);
    expect(await base.serverRpc("take_cron_ticket", { p_token: fresh })).toBe(false);
    expect(await base.serverRpc("take_cron_ticket", { p_token: old })).toBe(false);
    expect(await base.serverRpc("take_cron_ticket", { p_token: "33333333-3333-4333-8333-333333333333" })).toBe(false);
  });

  it("la tarea de la mañana llama a la web con un vale solo si hay algo que mandar", async () => {
    await base.admin("update public.reminders set sent_at = now() where sent_at is null");
    await base.admin("delete from net.calls");
    await base.admin("select public.send_due_reminders()");
    expect(await base.admin("select 1 from net.calls")).toEqual([]);

    const uid = await user();
    await sync(uid, [reminder("hoy", day(0)), reminder("viejo", day(-10))]);
    await base.admin("select public.send_due_reminders()");
    const calls = await base.admin<{ url: string; body: { ticket: string }; timeout_milliseconds: number }>("select url, body, timeout_milliseconds from net.calls");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://instalacalc.es/api/avisos/enviar");
    expect(calls[0].timeout_milliseconds).toBe(60000);
    expect(await base.serverRpc("take_cron_ticket", { p_token: calls[0].body.ticket })).toBe(true);
    // El que llevaba 10 días sin poder mandarse se da por perdido, no se manda tarde
    expect(await base.admin("select key, skipped from public.reminders where user_id = $1 and sent_at is not null", [uid])).toEqual([{ key: "viejo", skipped: true }]);
  });

  it("la tarea limpia vales viejos, avisos de hace más de 400 días y borrados de hace más de 180", async () => {
    const uid = await user();
    await base.rpc(uid, "doc_put", { p_kind: "acta", p_id: "a-vieja", p_data: {}, p_at: "2026-01-01T10:00:00.000Z" });
    await base.rpc(uid, "doc_put", { p_kind: "acta", p_id: "a-reciente", p_data: {}, p_at: "2026-01-01T10:00:00.000Z" });
    await base.rpc(uid, "doc_put", { p_kind: "acta", p_id: "a-viva", p_data: {}, p_at: "2026-01-01T10:00:00.000Z" });
    await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a-vieja", p_at: "2026-01-02T10:00:00.000Z" });
    await base.rpc(uid, "doc_delete", { p_kind: "acta", p_id: "a-reciente", p_at: "2026-01-02T10:00:00.000Z" });
    await base.admin("update public.user_docs set updated_at = now() - interval '181 days' where user_id = $1 and id in ('a-vieja', 'a-viva')", [uid]);
    await sync(uid, [reminder("antiguo", day(0))]);
    await base.admin("update public.reminders set sent_at = now() - interval '401 days' where user_id = $1", [uid]);
    await base.admin("insert into public.cron_tickets (token, created_at) values (gen_random_uuid(), now() - interval '2 days')");

    await base.admin("select public.send_due_reminders()");

    expect((await base.admin<{ id: string }>("select id from public.user_docs where user_id = $1 order by id", [uid])).map((row) => row.id)).toEqual(["a-reciente", "a-viva"]);
    expect(await pending(uid)).toEqual([]);
    expect(await base.admin("select 1 from public.cron_tickets where created_at < now() - interval '1 day'")).toEqual([]);
  });

  it("queda programada todos los días a las 05:15 UTC", async () => {
    expect(await base.admin("select jobname, schedule, command from cron.job where jobname = 'instalacalc-avisos-por-correo'")).toEqual([
      { jobname: "instalacalc-avisos-por-correo", schedule: "15 5 * * *", command: "select public.send_due_reminders()" },
    ]);
  });
});
