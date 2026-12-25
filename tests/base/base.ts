// Base de datos de prueba: un Postgres de verdad en memoria (PGlite) con las
// migraciones de `supabase/migrations/` tal cual se ejecutan en Supabase.
// Lo que Supabase pone por su cuenta (los usuarios de `auth`, los papeles
// anon / authenticated / service_role y las extensiones de tareas programadas)
// se imita con lo mínimo.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = join(process.cwd(), "supabase", "migrations");

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text not null,
    email_confirmed_at timestamptz,
    instance_id uuid,
    aud text,
    role text,
    encrypted_password text,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    raw_app_meta_data jsonb,
    raw_user_meta_data jsonb,
    confirmation_token text,
    recovery_token text,
    email_change text,
    email_change_token_new text
  );
  create table auth.identities (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users (id) on delete cascade,
    provider text not null,
    provider_id text not null,
    identity_data jsonb not null,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    unique (provider_id, provider)
  );
  -- Quién ha iniciado sesión: Supabase lo saca del token; aquí, de un ajuste de la sesión.
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;

  -- pg_net y pg_cron: se apunta lo que se les pide, sin hacerlo.
  create schema extensions;
  create schema net;
  create table net.calls (id bigserial primary key, url text, body jsonb, timeout_milliseconds integer);
  create function net.http_post(
    url text,
    body jsonb default '{}'::jsonb,
    params jsonb default '{}'::jsonb,
    headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds integer default 2000
  ) returns bigint language sql as $$
    insert into net.calls (url, body, timeout_milliseconds) values (url, body, timeout_milliseconds) returning id
  $$;
  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
    on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
    returning 1::bigint
  $$;
`;

/** Nombres de los archivos de migración, en orden. */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

export function readMigration(name: string): string {
  return readFileSync(join(MIGRATIONS, name), "utf8");
}

export interface TestDatabase {
  db: PGlite;
  /** Crea una cuenta (con el correo confirmado, salvo que se diga otra cosa) y devuelve su id. */
  createUser(email: string, options?: { confirmed?: boolean }): Promise<string>;
  /** Ejecuta una función de la base como ese usuario (como lo hace la web con su sesión). */
  rpc<T = unknown>(userId: string | null, fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Ejecuta una función de la base como el servidor (clave secreta). */
  serverRpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Consulta directa como administrador de la base (para preparar y comprobar). */
  admin<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Consulta directa con el papel de un usuario (para comprobar que NO puede). */
  queryAs<T = Record<string, unknown>>(role: "anon" | "authenticated", userId: string | null, sql: string): Promise<T[]>;
}

/** Tipos de los argumentos que no son texto, por función. */
const ARGUMENT_CASTS: Record<string, Record<string, string>> = {
  doc_put: { p_data: "jsonb", p_at: "timestamptz", p_expected: "timestamptz" },
  doc_delete: { p_at: "timestamptz" },
  docs_get: { p_ids: "text[]" },
  reminders_sync: { p_items: "jsonb" },
  mark_reminders_sent: { p_items: "jsonb" },
  take_cron_ticket: { p_token: "uuid" },
  admin_grant_plan: { p_documents: "integer" },
  withdrawal_add: { p_id: "uuid", p_purchased_on: "date" },
  withdrawal_emailed: { p_id: "uuid" },
  report_check_add: { p_summary: "jsonb", p_user_id: "uuid" },
  metrics_add: { p_events: "jsonb", p_errors: "jsonb" },
  errors_notified: { p_fingerprints: "text[]" },
  backup_done: { p_bytes: "integer" },
  admin_stats: { p_days: "integer" },
};

export async function createTestDatabase(): Promise<TestDatabase> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const name of migrationFiles()) {
    // Las extensiones de Supabase no existen aquí: van imitadas arriba.
    const sql = readMigration(name).replace(/^create extension .*$/gm, "");
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(`La migración ${name} falla: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Hay una sola conexión: las llamadas van de una en una para que el papel de una no se cuele en otra.
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
    const next = turn.then(task, task);
    turn = next.catch(() => undefined);
    return next;
  };

  const call = <T>(role: string, userId: string | null, fn: string, args: Record<string, unknown>): Promise<T> => inTurn(() => callNow<T>(role, userId, fn, args));

  const callNow = async <T>(role: string, userId: string | null, fn: string, args: Record<string, unknown>): Promise<T> => {
    const names = Object.keys(args);
    const casts = ARGUMENT_CASTS[fn] ?? {};
    const list = names.map((name, index) => `${name} => $${index + 1}${casts[name] ? `::${casts[name]}` : ""}`).join(", ");
    const values = names.map((name) => {
      const value = args[name];
      return casts[name] === "jsonb" ? JSON.stringify(value) : value;
    });
    await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
    try {
      const result = await db.query<{ result: T }>(`select public.${fn}(${list}) as result`, values);
      return result.rows[0]?.result as T;
    } finally {
      await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
    }
  };

  return {
    db,
    createUser(email, options = {}) {
      const confirmed = options.confirmed ?? true;
      return inTurn(async () => {
        const result = await db.query<{ id: string }>("insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id", [
          email,
          confirmed ? new Date().toISOString() : null,
        ]);
        return result.rows[0].id;
      });
    },
    rpc: (userId, fn, args = {}) => call(userId ? "authenticated" : "anon", userId, fn, args),
    serverRpc: (fn, args = {}) => call("service_role", null, fn, args),
    admin<T>(sql: string, params: unknown[] = []) {
      return inTurn(async () => (await db.query<T>(sql, params)).rows);
    },
    queryAs<T>(role: "anon" | "authenticated", userId: string | null, sql: string) {
      return inTurn(async () => {
        await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
        try {
          return (await db.query<T>(sql)).rows;
        } finally {
          await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
        }
      });
    },
  };
}
