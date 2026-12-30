import { beforeAll, describe, expect, it } from "vitest";
import { onRequestPost as register } from "@/functions/api/informes/registrar";
import { onRequestGet as view } from "@/functions/api/informes/ver";
import { findReport, registerReport } from "@/lib/informes/servidor";
import { isReportCode, type ReportSummary } from "@/lib/informes/verificacion";
import { createTestDatabase, type TestDatabase } from "./base";

// Código de verificación de los informes (supabase/migrations/0008_informes.sql)
// y la función del servidor que lo guarda, contra el SQL de verdad.

let base: TestDatabase;
let counter = 0;

beforeAll(async () => {
  base = await createTestDatabase();
}, 120_000);

const SUMMARY: ReportSummary = {
  v: 1,
  title: "Caída de tensión",
  norm: "REBT · ITC-BT-19",
  path: "/electricidad/caida-de-tension",
  date: "2026-12-17T10:30:00.000Z",
  inputs: [["Longitud", "25", "m"]],
  result: { label: "Caída de tensión", value: "2,36", unit: "%", status: "cumple", limit: { value: "3", unit: "%", label: "Límite en vivienda", reference: "ITC-BT-19" } },
  secondary: [["Caída en voltios", "5,43 V"]],
  warnings: [],
  normativeVersion: "0.6.3",
  reopen: null,
};

const code = () => {
  counter += 1;
  return `ABCDE${String(counter).padStart(5, "0")}`;
};

const add = (values: { code?: string; issuer?: string | null; user?: string | null; ip?: string | null; summary?: unknown } = {}) =>
  base.serverRpc<{ ok: boolean; reason?: string }>("report_check_add", {
    p_code: values.code ?? code(),
    p_summary: values.summary ?? SUMMARY,
    p_issuer: values.issuer ?? "Instalaciones Ejemplo",
    p_user_id: values.user ?? null,
    p_ip_hash: values.ip === undefined ? "ip-de-prueba" : values.ip,
  });

/**
 * Imita la API REST de Supabase (/rest/v1/rpc/...) llamando a las funciones
 * de la base de prueba como el servidor. Así se prueba la función de
 * Cloudflare entera, con su base de verdad.
 */
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const match = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (!match) return new Response("no", { status: 404 });
  const args = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  try {
    const result = await base.serverRpc(match[1], args);
    return new Response(JSON.stringify(result ?? null), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (error) {
    return new Response(String(error), { status: 400 });
  }
}) as typeof fetch;

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://instalacalc.es/api/informes/registrar", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://instalacalc.es", "CF-Connecting-IP": "203.0.113.7", ...headers },
    body: JSON.stringify(body),
  });

describe("tabla y funciones de los informes", () => {
  it("desde la web (sin sesión o con ella) no se puede leer, escribir ni llamar a nada", async () => {
    const uid = await base.createUser(`inf${counter}@ejemplo.es`);
    await expect(base.queryAs("anon", null, "select * from public.report_checks")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", uid, "select * from public.report_checks")).rejects.toThrow(/permission denied/);
    await expect(base.queryAs("authenticated", uid, "insert into public.report_checks (code, summary) values ('AAAAAAAAAA', '{}')")).rejects.toThrow(/permission denied/);
    await expect(base.rpc(null, "report_check_get", { p_code: "AAAAAAAAAA" })).rejects.toThrow(/permission denied/);
    await expect(base.rpc(uid, "report_check_add", { p_code: code(), p_summary: SUMMARY, p_issuer: null, p_user_id: uid, p_ip_hash: null })).rejects.toThrow(/permission denied/);
    await expect(base.rpc(uid, "report_checks_cleanup", {})).rejects.toThrow(/permission denied/);
  });

  it("guarda, se lee por su código y no deja repetir un código", async () => {
    const id = code();
    expect(await add({ code: id })).toEqual({ ok: true });
    expect(await add({ code: id, issuer: "Otro" })).toEqual({ ok: false, reason: "duplicado" });
    const found = await base.serverRpc<{ code: string; issuer: string; summary: ReportSummary; createdAt: string }>("report_check_get", { p_code: id });
    expect(found.code).toBe(id);
    expect(found.issuer).toBe("Instalaciones Ejemplo");
    expect(found.summary.result.value).toBe("2,36");
    expect(found.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(await base.serverRpc("report_check_get", { p_code: "ZZZZZZZZZZ" })).toBeNull();
  });

  it("rechaza códigos mal formados y resúmenes enormes", async () => {
    await expect(add({ code: "abcde12345" })).rejects.toThrow();
    await expect(add({ code: "ABCDEFGHIL" })).rejects.toThrow();
    await expect(add({ summary: { big: "x".repeat(13_000) } })).rejects.toThrow();
  });

  it("frena a quien guarda muchos seguidos desde el mismo sitio", async () => {
    for (let index = 0; index < 60; index += 1) expect((await add({ ip: "ip-abusona" })).ok).toBe(true);
    expect(await add({ ip: "ip-abusona" })).toEqual({ ok: false, reason: "muchos" });
    expect((await add({ ip: "otra-ip" })).ok).toBe(true);
  });

  it("tampoco deja pasar de 200 al día desde el mismo sitio, aunque los reparta", async () => {
    for (let hour = 1; hour <= 4; hour += 1) {
      for (let index = 0; index < 50; index += 1) expect((await add({ ip: "ip-paciente" })).ok).toBe(true);
      await base.admin("update public.report_checks set created_at = created_at - interval '2 hours' where ip_hash = $1", ["ip-paciente"]);
    }
    expect(await add({ ip: "ip-paciente" })).toEqual({ ok: false, reason: "muchos" });
    await base.admin("update public.report_checks set created_at = created_at - interval '1 day' where ip_hash = $1", ["ip-paciente"]);
    expect((await add({ ip: "ip-paciente" })).ok).toBe(true);
  });

  it("al borrar la cuenta se borran sus informes; la limpieza quita la IP al día y el informe a los 5 años", async () => {
    const uid = await base.createUser(`borrar${counter}@ejemplo.es`);
    const mine = code();
    await add({ code: mine, user: uid });
    const old = code();
    const older = code();
    await add({ code: old });
    await add({ code: older });
    await base.admin("update public.report_checks set created_at = now() - interval '2 days' where code = $1", [old]);
    await base.admin("update public.report_checks set created_at = now() - interval '5 years 1 day' where code = $1", [older]);
    await base.admin("select public.report_checks_cleanup()");
    const rows = await base.admin<{ code: string; ip_hash: string | null }>("select code, ip_hash from public.report_checks where code = any($1)", [[old, older]]);
    expect(rows).toEqual([{ code: old, ip_hash: null }]);
    await base.admin("delete from auth.users where id = $1", [uid]);
    expect(await base.admin("select code from public.report_checks where code = $1", [mine])).toEqual([]);
  });

  it("la limpieza está programada cada día", async () => {
    const jobs = await base.admin<{ schedule: string; command: string }>("select schedule, command from cron.job where jobname = 'instalacalc-informes-limpieza'");
    expect(jobs).toEqual([{ schedule: "30 4 * * *", command: "select public.report_checks_cleanup()" }]);
  });
});

describe("correo del perfil", () => {
  it("se pone al día cuando cambia el de la cuenta", async () => {
    const uid = await base.createUser("antiguo@ejemplo.es");
    await base.admin("update auth.users set email = 'nuevo@ejemplo.es' where id = $1", [uid]);
    expect(await base.admin("select email from public.profiles where id = $1", [uid])).toEqual([{ email: "nuevo@ejemplo.es" }]);
  });
});

describe("función de Cloudflare /api/informes", () => {
  it("guarda el informe y devuelve un código que luego se puede consultar", async () => {
    const answer = await registerReport("sb_secret_prueba", request({ summary: SUMMARY, issuer: "Mi empresa" }), JSON.stringify({ summary: SUMMARY, issuer: "Mi empresa" }), { fetchImpl: fakeFetch });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(isReportCode(answer.code)).toBe(true);
    const found = await findReport("sb_secret_prueba", answer.code, fakeFetch);
    expect(found?.issuer).toBe("Mi empresa");
    expect(found?.summary).toEqual(SUMMARY);
    // La IP no se guarda tal cual
    const rows = await base.admin<{ ip_hash: string }>("select ip_hash from public.report_checks where code = $1", [answer.code]);
    expect(rows[0].ip_hash).toMatch(/^[0-9a-f]{24}$/);
    expect(rows[0].ip_hash).not.toContain("203");
  });

  it("si el código sale repetido prueba con otro", async () => {
    const taken = code();
    await add({ code: taken });
    const fresh = code();
    const codes = [taken, fresh];
    const answer = await registerReport("k", request({ summary: SUMMARY, issuer: null }), JSON.stringify({ summary: SUMMARY, issuer: null }), {
      fetchImpl: fakeFetch,
      newCode: () => codes.shift() ?? "ZZZZZZZZZZ",
    });
    expect(answer).toEqual({ ok: true, code: fresh });
  });

  it("rechaza peticiones de otra web, sin clave o con datos que no valen", async () => {
    const env = { SUPABASE_SECRET_KEY: "k" };
    expect((await register({ request: request({ summary: SUMMARY, issuer: null }, { Origin: "https://otra.web" }), env })).status).toBe(403);
    expect((await register({ request: request({ summary: SUMMARY, issuer: null }), env: {} })).status).toBe(503);
    const bad = await registerReport("k", request({}), "{nope", { fetchImpl: fakeFetch });
    expect(bad).toEqual({ ok: false, status: 400, error: "peticion" });
    const invalid = await registerReport("k", request({}), JSON.stringify({ summary: { ...SUMMARY, v: 9 }, issuer: null }), { fetchImpl: fakeFetch });
    expect(invalid).toEqual({ ok: false, status: 400, error: "peticion" });
    const big = await register({ request: new Request("https://instalacalc.es/api/informes/registrar", { method: "POST", headers: { Origin: "https://instalacalc.es" }, body: "x".repeat(20_000) }), env });
    expect(big.status).toBe(413);
  });

  it("consultar: código mal escrito 400 y sin clave 503", async () => {
    expect((await view({ request: new Request("https://instalacalc.es/api/informes/ver?c=malo"), env: { SUPABASE_SECRET_KEY: "k" } })).status).toBe(400);
    expect((await view({ request: new Request("https://instalacalc.es/api/informes/ver?c=ABCDE00001"), env: {} })).status).toBe(503);
  });
});
