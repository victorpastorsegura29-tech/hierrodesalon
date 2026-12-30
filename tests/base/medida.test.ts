import { beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "./base";

// Registro de uso y de fallos y panel del titular
// (supabase/migrations/0013_medida.sql y 0014_copias.sql), contra el SQL de verdad.

let base: TestDatabase;

beforeAll(async () => {
  base = await createTestDatabase();
}, 120_000);

const fallo = (values: Record<string, string> = {}) => ({
  kind: "fallo",
  name: "TypeError",
  message: "Cannot read properties of undefined (reading circuits)",
  path: "/planos",
  place: "a1.js:1:22",
  build: "20261225014500",
  browser: "Safari 18 en iPhone",
  ...values,
});

const add = (events: unknown[], errors: unknown[] = []) => base.serverRpc("metrics_add", { p_events: events, p_errors: errors });

describe("metrics_add", () => {
  it("suma por día, suceso y página, sin nada más", async () => {
    await add([
      { event: "ver", path: "/planos" },
      { event: "ver", path: "/planos" },
      { event: "usar", path: "/planos" },
    ]);
    await add([{ event: "ver", path: "/planos" }]);
    expect(await base.admin("select event, path, hits, day = public.madrid_today() as hoy from public.usage_counts order by event")).toEqual([
      { event: "usar", path: "/planos", hits: 1, hoy: true },
      { event: "ver", path: "/planos", hits: 3, hoy: true },
    ]);
    const columns = await base.admin<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'usage_counts' order by 1");
    expect(columns.map((column) => column.column_name)).toEqual(["day", "event", "hits", "path"]);
  });

  it("agrupa el mismo fallo y se queda con lo de la última vez", async () => {
    await add([], [fallo()]);
    await add([], [fallo({ place: "b2.js:3:4", browser: "Chrome 143 en Android" }), fallo({ kind: "carga", name: "ChunkLoadError", message: "Failed to load" })]);
    expect(await base.admin("select kind, name, place, browser, hits from public.client_errors order by hits desc")).toEqual([
      { kind: "fallo", name: "TypeError", place: "b2.js:3:4", browser: "Chrome 143 en Android", hits: 2 },
      { kind: "carga", name: "ChunkLoadError", place: "a1.js:1:22", browser: "Safari 18 en iPhone", hits: 1 },
    ]);
  });

  it("avisa de cada fallo del programa una vez, y no de los de cobertura", async () => {
    const pending = await base.admin<{ fingerprint: string; name: string }>("select fingerprint, name from public.errors_to_notify()");
    expect(pending.map((row) => row.name)).toEqual(["TypeError"]);
    await base.serverRpc("errors_notified", { p_fingerprints: pending.map((row) => row.fingerprint) });
    await add([], [fallo()]);
    expect(await base.admin("select 1 from public.errors_to_notify()")).toHaveLength(0);
  });

  it("no crece sin límite aunque manden basura a propósito", async () => {
    await base.admin("insert into public.usage_counts (day, event, path, hits) select public.madrid_today(), 'ver', '/basura-' || n, 1 from generate_series(1, 1600) n");
    await add([
      { event: "ver", path: "/nueva-1" },
      { event: "ver", path: "/nueva-2" },
      { event: "ver", path: "/planos" },
    ]);
    expect(await base.admin("select path, hits from public.usage_counts where path in ('(otras)', '/nueva-1', '/nueva-2', '/planos') and event = 'ver' order by path")).toEqual([
      { path: "(otras)", hits: 2 },
      { path: "/planos", hits: 4 },
    ]);
    for (let i = 0; i < 14; i += 1) await add([], Array.from({ length: 5 }, (_, n) => fallo({ message: `falla ${i} ${n}` })));
    const [{ total }] = await base.admin<{ total: number }>("select count(*)::int as total from public.client_errors");
    expect(total).toBe(50);
    await base.admin("delete from public.usage_counts where path like '/basura-%'");
  });

  it("solo escribe el servidor y nadie lee las tablas desde fuera", async () => {
    const user = await base.createUser("curioso@example.test");
    await expect(base.rpc(null, "metrics_add", { p_events: [], p_errors: [] })).rejects.toThrow(/permission denied/);
    await expect(base.rpc(user, "metrics_add", { p_events: [], p_errors: [] })).rejects.toThrow(/permission denied/);
    for (const table of ["usage_counts", "client_errors", "backups"]) {
      await expect(base.queryAs("anon", null, `select * from public.${table}`)).rejects.toThrow(/permission denied/);
      await expect(base.queryAs("authenticated", user, `select * from public.${table}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("admin_stats", () => {
  interface Stats {
    days: number;
    usage: { event: string; path: string; hits: number }[];
    accounts: number;
    packs: number;
    subscribers: number;
    errors: { name: string; hits: number }[];
    backup: { day: string; bytes: number } | null;
    unsent_withdrawals: number;
  }

  it("solo contesta a un administrador", async () => {
    const user = await base.createUser("cliente@example.test");
    await expect(base.rpc(user, "admin_stats", { p_days: 30 })).rejects.toThrow(/Solo para administradores/);
    await expect(base.rpc(null, "admin_stats", { p_days: 30 })).rejects.toThrow(/permission denied/);
  });

  it("cuenta clientes, no las pruebas de los administradores ni los planes regalados", async () => {
    await base.admin("insert into public.admins (email) values ('titular@example.test')");
    const owner = await base.createUser("titular@example.test");
    const paying = await base.createUser("paga@example.test");
    const gifted = await base.createUser("regalo@example.test");
    await base.admin("update public.profiles set plan = 'pro', plan_status = 'active' where id in ($1, $2)", [owner, paying]);
    await base.admin("update public.profiles set plan = 'pro', plan_status = 'regalo' where id = $1", [gifted]);
    await base.admin("insert into public.pack_purchases (stripe_session_id, user_id, documents) values ('cs_1', $1, 5), ('cs_2', $2, 5)", [owner, paying]);
    await base.admin("insert into public.usage_counts (day, event, path, hits) values (public.madrid_today() - 40, 'ver', '/antigua', 9)");

    const stats = await base.rpc<Stats>(owner, "admin_stats", { p_days: 30 });
    // curioso, cliente, paga y regalo
    expect(stats).toMatchObject({ days: 30, accounts: 4, packs: 1, subscribers: 1, backup: null });
    expect(stats.usage.find((row) => row.path === "/antigua")).toBeUndefined();
    expect(stats.usage).toContainEqual({ event: "usar", path: "/planos", hits: 1 });
    expect(stats.errors).toHaveLength(30);

    await base.serverRpc("backup_done", { p_key: "copia/2026-12-25.json", p_bytes: 1234 });
    await base.serverRpc("backup_done", { p_key: "copia/2026-12-25.json", p_bytes: 2345 });
    expect((await base.rpc<Stats>(owner, "admin_stats", { p_days: 30 })).backup).toMatchObject({ bytes: 2345 });

    // Un desistimiento cuenta cuando ya no se reintenta su correo, y deja de contar al contestarlo
    const unsent = async () => (await base.rpc<Stats>(owner, "admin_stats", { p_days: 30 })).unsent_withdrawals;
    await base.serverRpc("withdrawal_add", { p_id: "33333333-3333-4333-8333-333333333333", p_name: "Luis", p_contract: "packs", p_purchased_on: "2026-12-01", p_account_email: "luis@example.test", p_receipt_email: "luis@example.test", p_ip_hash: null });
    expect(await unsent()).toBe(0);
    await base.admin("update public.withdrawals set created_at = now() - interval '24 hours'");
    expect(await unsent()).toBe(1);
    await base.admin("update public.withdrawals set emailed_at = now()");
    expect(await unsent()).toBe(0);
  });
});

describe("daily_tick", () => {
  it("borra lo viejo y llama a la web con un vale", async () => {
    await base.admin("insert into public.usage_counts (day, event, path, hits) values (public.madrid_today() - 500, 'ver', '/vieja', 9)");
    await base.admin("insert into public.client_errors (fingerprint, kind, name, message, path, hits, last_seen) values (md5('viejo'), 'fallo', 'Error', '', '/', 1, now() - interval '100 days')");
    const before = await base.admin("select 1 from public.cron_tickets");
    await base.admin("select public.daily_tick()");
    expect(await base.admin("select 1 from public.usage_counts where path = '/vieja'")).toHaveLength(0);
    expect(await base.admin("select 1 from public.client_errors where fingerprint = md5('viejo')")).toHaveLength(0);
    expect(await base.admin("select 1 from public.cron_tickets")).toHaveLength(before.length + 1);
  });

  it("un usuario no puede lanzarla ni pedir la copia", async () => {
    const user = await base.createUser("listo@example.test");
    await expect(base.rpc(user, "daily_tick")).rejects.toThrow(/permission denied/);
    await expect(base.rpc(user, "backup_snapshot")).rejects.toThrow(/permission denied/);
    await expect(base.rpc(null, "backup_snapshot")).rejects.toThrow(/permission denied/);
  });
});
