import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "@/functions/api/diaria";
import { BACKUP_DAYS, backupKey, isWholeBackup, runDaily, type BackupStore } from "@/lib/diaria/tareas";
import { createTestDatabase, type TestDatabase } from "@/tests/base/base";
import { restoreSql, TABLES } from "../../scripts/copias/restaurar.cjs";

// La copia de cada noche de punta a punta: la base da el vale, la función de
// Cloudflare guarda la copia, se pierde todo y se recupera en otra base.

const NOW = new Date("2026-12-26T02:40:00Z");
const OWNER = "titular@example.test";

interface SentEmail {
  to: string[];
  subject: string;
  text: string;
}

function setup(base: TestDatabase, options: { snapshot?: string; resendStatus?: number } = {}) {
  const emails: SentEmail[] = [];
  const saved = new Map<string, { value: string; ttl?: number }>();
  const COPIAS: BackupStore = {
    async put(key, value, putOptions) {
      saved.set(key, { value, ttl: putOptions?.expirationTtl });
    },
  };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === "api.resend.com") {
      if (options.resendStatus) return new Response("no", { status: options.resendStatus });
      emails.push(JSON.parse(String(init?.body)) as SentEmail);
      return new Response("{}", { status: 200 });
    }
    const fn = url.pathname.replace("/rest/v1/rpc/", "");
    // El texto tal cual sale de Postgres, como lo devuelve la API de Supabase
    if (fn === "backup_snapshot") {
      const [{ copia }] = await base.admin<{ copia: string }>("select public.backup_snapshot()::text as copia");
      return new Response(options.snapshot ?? copia);
    }
    if (fn === "errors_to_notify") return Response.json(await base.admin("select * from public.errors_to_notify()"));
    return Response.json((await base.serverRpc(fn, JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>)) ?? null);
  }) as typeof fetch;
  const env = { SUPABASE_SECRET_KEY: "clave-de-prueba", RESEND_API_KEY: "clave-de-prueba", COPIAS };
  return { emails, saved, fetchImpl, env };
}

async function newTicket(base: TestDatabase): Promise<string> {
  const [{ token }] = await base.admin<{ token: string }>("insert into public.cron_tickets (token) values (gen_random_uuid()) returning token::text");
  return token;
}

let base: TestDatabase;

beforeAll(async () => {
  base = await createTestDatabase();
  const user = await base.createUser("ana@example.test");
  const other = await base.createUser("luis@example.test");
  await base.admin("update auth.users set encrypted_password = 'secreto-cifrado', raw_app_meta_data = '{\"provider\":\"email\"}', raw_user_meta_data = '{\"name\":\"Ana $copia$ O''Neil\"}' where id = $1", [user]);
  await base.admin("insert into auth.identities (user_id, provider, provider_id, identity_data) values ($1::uuid, 'email', ($1::uuid)::text, '{\"email\":\"ana@example.test\"}')", [user]);
  await base.admin("update public.profiles set plan = 'pro', plan_status = 'active', stripe_customer_id = 'cus_1' where id = $1", [user]);
  await base.admin("insert into public.admins (email) values ('titular@example.test')");
  await base.admin("insert into public.pack_purchases (stripe_session_id, user_id, documents) values ('cs_1', $1, 5)", [other]);
  await base.rpc(user, "doc_put", {
    p_kind: "proyecto",
    p_id: "o1",
    p_data: { obra: "Reforma «ático» $copia$ con 'comillas', \"dobles\", \\ barra y\nsalto", metros: 12.345 },
    p_at: "2026-12-20T10:00:00.123Z",
  });
  await base.rpc(user, "use_document", { p_key: "a".repeat(64) });
  await base.rpc(user, "use_plan", { p_key: "b".repeat(64) });
  await base.rpc(user, "reminders_sync", { p_items: [{ key: "insp-1", send_on: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), kind: "inspeccion", title: "Inspección", detail: "Local de Ana" }] });
  await base.serverRpc("report_check_add", { p_code: "ABCDE00001", p_summary: { v: 1, title: "Caída" }, p_issuer: "Ana", p_user_id: user, p_ip_hash: "huella-de-ip" });
  await base.serverRpc("withdrawal_add", { p_id: "11111111-1111-4111-8111-111111111111", p_name: "Luis", p_contract: "packs", p_purchased_on: "2026-12-01", p_account_email: "luis@example.test", p_receipt_email: "luis@example.test", p_ip_hash: "huella-de-ip" });
}, 120_000);

describe("la copia", () => {
  it("se guarda entera, con caducidad y apuntada en la base", async () => {
    const { saved, fetchImpl, env, emails } = setup(base);
    const result = await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
    expect(result).toMatchObject({ ok: true, backupError: null, backup: { key: "copia/2026-12-26.json" } });
    const copy = saved.get("copia/2026-12-26.json");
    expect(copy?.ttl).toBe(BACKUP_DAYS * 86_400);
    expect(isWholeBackup(copy?.value ?? "")).toBe(true);
    expect(await base.admin("select key from public.backups")).toEqual([{ key: "copia/2026-12-26.json" }]);
    expect(emails).toHaveLength(0);
  });

  it("no lleva contraseñas, ni cifradas, ni huellas de IP", async () => {
    const { saved, fetchImpl, env } = setup(base);
    await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
    const text = saved.get(backupKey(NOW))?.value ?? "";
    expect(text).toContain("ana@example.test");
    expect(text).not.toMatch(/secreto-cifrado|encrypted_password|huella-de-ip|ip_hash/);
  });

  it("se recupera en otra base y queda todo igual", async () => {
    const { saved, fetchImpl, env } = setup(base);
    await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
    const sql = restoreSql(JSON.parse(saved.get(backupKey(NOW))?.value ?? ""));

    const fresh = await createTestDatabase();
    await fresh.db.exec(sql);
    await fresh.db.exec("reset role");
    for (const table of TABLES) {
      const names = await base.admin<{ c: string }>("select column_name as c from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name <> 'ip_hash' order by 1", [table]);
      // El primer administrador lo ponen las migraciones, cada una con su hora
      const columns = names.map((row) => `t.${row.c}`).filter((column) => table !== "admins" || column !== "t.added_at");
      const query = `select to_jsonb(row(${columns.join(", ")}))::text as fila from public.${table} t order by 1`;
      const original = await base.admin(query);
      expect(original.length, `${table} tiene filas en la prueba`).toBeGreaterThan(0);
      expect(await fresh.admin(query), table).toEqual(original);
    }
    const users = "select id::text, email, email_confirmed_at, raw_user_meta_data from auth.users order by email";
    expect(await fresh.admin(users)).toEqual(await base.admin(users));
    expect(await fresh.admin("select provider, provider_id from auth.identities")).toHaveLength(1);

    // La base recuperada sigue funcionando: un alta nueva crea su perfil
    const id = await fresh.createUser("nueva@example.test");
    expect(await fresh.admin("select 1 from public.profiles where id = $1", [id])).toHaveLength(1);
    // Y cargar la copia otra vez no duplica ni pisa nada
    await fresh.db.exec(sql);
    expect(await fresh.admin("select 1 from auth.users")).toHaveLength(3);
  }, 120_000);

  it("lleva todas las tablas: una tabla nueva hay que añadirla o descartarla a propósito", async () => {
    // Vales de un solo uso, sumas de uso, fallos y la propia lista de copias
    const LEFT_OUT = ["cron_tickets", "usage_counts", "client_errors", "backups"];
    const tables = await base.admin<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    expect(tables.map((row) => row.name).sort()).toEqual([...TABLES, ...LEFT_OUT].sort());
    const [{ copia }] = await base.admin<{ copia: string }>("select public.backup_snapshot()::text as copia");
    const parsed = JSON.parse(copia) as { tablas: Record<string, Record<string, unknown>[]> };
    expect(Object.keys(parsed.tablas).sort()).toEqual([...TABLES].sort());
    // Y con todas sus columnas, menos la huella de IP
    for (const table of ["report_checks", "withdrawals"]) {
      const columns = await base.admin<{ c: string }>("select column_name as c from information_schema.columns where table_schema = 'public' and table_name = $1", [table]);
      expect(Object.keys(parsed.tablas[table][0]).sort(), table).toEqual(columns.map((row) => row.c).filter((column) => column !== "ip_hash").sort());
    }
  });

  it("no acepta como copia algo que no lo es", () => {
    expect(() => restoreSql({ formato: 1, tablas: {} })).toThrow(/No es una copia completa/);
    expect(() => restoreSql(null)).toThrow(/No es una copia completa/);
    expect(isWholeBackup('{"formato" : 1, "hecha" : "2026"')).toBe(false);
    expect(isWholeBackup("null")).toBe(false);
  });
});

describe("cuando algo falla", () => {
  it("sin almacén, avisa por correo y no apunta nada", async () => {
    const { fetchImpl, env, emails } = setup(base);
    await base.admin("delete from public.backups");
    const result = await runDaily({ ...env, COPIAS: undefined }, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
    expect(result).toMatchObject({ ok: true, backup: null, backupError: expect.stringContaining("COPIAS") });
    expect(emails.map((email) => [email.to, email.subject])).toEqual([[[OWNER], "La copia de seguridad de hoy no se ha hecho"]]);
    expect(await base.admin("select 1 from public.backups")).toHaveLength(0);
  });

  it("una copia cortada no se guarda y se avisa", async () => {
    const { fetchImpl, env, emails, saved } = setup(base, { snapshot: '{"formato" : 1, "usuarios" : [' });
    const result = await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
    expect(result).toMatchObject({ backup: null });
    expect(saved.size).toBe(0);
    expect(emails).toHaveLength(1);
  });

  it("de un fallo nuevo de la web avisa una vez", async () => {
    await base.serverRpc("metrics_add", { p_events: [], p_errors: [{ kind: "fallo", name: "TypeError", message: "x <b>y</b>", path: "/planos", place: "a.js:1:2", build: "2026", browser: "Safari 18 en iPhone" }] });
    // Si el correo no sale, se vuelve a intentar al día siguiente
    const broken = setup(base, { resendStatus: 500 });
    expect(await runDaily(broken.env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl: broken.fetchImpl })).toMatchObject({ notified: 0 });
    const { fetchImpl, env, emails } = setup(base);
    expect(await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl })).toMatchObject({ notified: 1 });
    expect(emails[0].subject).toBe("Un fallo nuevo en la web");
    expect(emails[0].text).toContain("/planos: TypeError. x <b>y</b>\n1 vez · Safari 18 en iPhone · a.js:1:2 · versión 2026");
    expect(await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl })).toMatchObject({ notified: 0 });
  });
});

describe("lo que nadie vería", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("un desistimiento sin confirmar al cliente llega al titular cada noche hasta que se contesta", async () => {
    const night = async () => {
      const { fetchImpl, env, emails } = setup(base);
      await runDaily(env, await newTicket(base), { to: OWNER, now: NOW, fetchImpl });
      return emails.map((email) => email.subject);
    };
    await base.admin("update public.withdrawals set emailed_at = null, created_at = now()");
    expect(await night()).toEqual([]);
    await base.admin("update public.withdrawals set created_at = now() - interval '2 days'");
    expect(await night()).toEqual(["Desistimientos sin confirmar al cliente"]);
    await base.admin("update public.withdrawals set emailed_at = now()");
    expect(await night()).toEqual([]);
  });

  it("si la web no puede entrar en la base, avisa de que no hay copia", async () => {
    const emails: SentEmail[] = [];
    vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).startsWith("https://api.resend.com/")) return new Response("clave caducada", { status: 401 });
      emails.push(JSON.parse(String(init?.body)) as SentEmail);
      return new Response("{}");
    }) as typeof fetch);
    const request = () => new Request("https://instalacalc.es/api/diaria", { method: "POST", body: '{"ticket":"22222222-2222-4222-8222-222222222222"}' });
    expect((await onRequestPost({ request: request(), env: { SUPABASE_SECRET_KEY: "vieja", RESEND_API_KEY: "re" } })).status).toBe(500);
    expect((await onRequestPost({ request: request(), env: { RESEND_API_KEY: "re" } })).status).toBe(503);
    expect(emails.map((email) => email.subject)).toEqual(Array(2).fill("La copia de seguridad de hoy no se ha hecho"));
  });
});

describe("quién puede pedirla", () => {
  const post = (body: string) => onRequestPost({ request: new Request("https://instalacalc.es/api/diaria", { method: "POST", body }), env: { SUPABASE_SECRET_KEY: "x" } });

  it("sin un vale con su forma no llega ni a la base", async () => {
    for (const body of ["", "{}", "null", '{"ticket":"1"}', "x".repeat(2000)]) expect((await post(body)).status).toBeGreaterThanOrEqual(400);
  });

  it("un vale inventado o ya gastado no hace nada", async () => {
    const { fetchImpl, env, saved } = setup(base);
    expect(await runDaily(env, "22222222-2222-4222-8222-222222222222", { to: OWNER, now: NOW, fetchImpl })).toEqual({ ok: false, error: "vale" });
    const ticket = await newTicket(base);
    await runDaily(env, ticket, { to: OWNER, now: NOW, fetchImpl });
    saved.clear();
    expect(await runDaily(env, ticket, { to: OWNER, now: NOW, fetchImpl })).toEqual({ ok: false, error: "vale" });
    expect(saved.size).toBe(0);
  });
});
