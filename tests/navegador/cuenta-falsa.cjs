// Una cuenta de mentira para los recorridos sueltos (probar-*.cjs): deja una
// sesión puesta y contesta a la base de datos con lo mínimo, sin salir a internet.
// Las pruebas a fondo de la cuenta están en cuenta.nav.ts, con la base de verdad.
//
//   const { conCuenta } = require("./cuenta-falsa.cjs");
//   await conCuenta(context, "proPlanos");

const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const url = /url:\s*"(https:\/\/[a-z0-9]+\.supabase\.co)"/.exec(readFileSync(join(__dirname, "../../config/cuentas.ts"), "utf8"))[1];
const sessionKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
const user = { id: "00000000-0000-4000-8000-000000000001", email: "prueba@ejemplo.es", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** `plan`: "free", "pro" o "proPlanos". `answers`: respuestas propias por función de la base. */
async function conCuenta(context, plan, answers = {}) {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + 24 * 3600;
  const session = {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", exp: expires })}.firma`,
    refresh_token: "refresco",
    token_type: "bearer",
    expires_in: 24 * 3600,
    expires_at: expires,
    user,
  };
  const pro = plan !== "free";
  const known = {
    my_account: { plan, pro, credits: 0, pack: false, project_limit: pro ? null : 3, projects: 0, paid_keys: [] },
    my_usage: { free_used: 0, plans_used: 0 },
    use_plan: { ok: true, source: "plan", again: false },
    use_document: { ok: true, source: "plan", again: false },
    doc_put: { ok: true },
    doc_delete: { ok: true },
    reminders_sync: { ok: true, count: 0 },
    is_admin: false,
    ...answers,
  };
  const calls = [];
  await context.route(`${url}/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    const reply = (body) => route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (path === "/auth/v1/user") return reply(user);
    if (path === "/rest/v1/profiles") return reply({ id: user.id, email: user.email, plan, document_credits: 0 });
    const rpc = path.split("/rest/v1/rpc/")[1];
    if (rpc) {
      calls.push({ name: rpc, args: request.postDataJSON() });
      return reply(rpc in known ? known[rpc] : []);
    }
    return reply([]);
  });
  await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [sessionKey, JSON.stringify(session)]);
  return calls;
}

module.exports = { conCuenta };
