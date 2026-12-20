// Un navegador de verdad (Playwright) con una cuenta de mentira: las llamadas
// a Supabase se contestan con la base de prueba en memoria, que ejecuta las
// migraciones tal cual (tests/base/base.ts). Así se prueba la web entera, con
// varios «dispositivos» de la misma persona, sin tocar la cuenta de nadie.
//
// Playwright no es una dependencia del proyecto (no hace falta para publicar la
// web): se usa el que haya instalado en el equipo. Por eso esta carpeta queda
// fuera de la comprobación de tipos (tsconfig.json → exclude).

import { createRequire } from "node:module";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import { supabaseConfig } from "@/config/cuentas";
import { SESSION_STORAGE_KEY } from "@/lib/cuentas/sesion-local";
import type { TestDatabase } from "../base/base";

const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");

export const NAV_URL = process.env.NAV_URL ?? "";

export interface TestUser {
  id: string;
  email: string;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS,HEAD",
  "access-control-expose-headers": "content-range",
};

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Una sesión con la forma de las de Supabase (el «token» lleva dentro quién es). */
function sessionFor(user: TestUser) {
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600;
  const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", exp: expiresAt })}.firma`;
  const now = new Date().toISOString();
  return {
    access_token: token,
    refresh_token: `refresco-${user.id}`,
    token_type: "bearer",
    expires_in: 24 * 3600,
    expires_at: expiresAt,
    user: { id: user.id, email: user.email, aud: "authenticated", role: "authenticated", email_confirmed_at: now, created_at: now, updated_at: now, app_metadata: {}, user_metadata: {} },
  };
}

function userIdFrom(route: Route): string | null {
  const header = route.request().headers().authorization ?? "";
  const payload = header.replace(/^Bearer\s+/i, "").split(".")[1];
  if (!payload) return null;
  try {
    const sub = (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown }).sub;
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

export interface FakeSupabase {
  /** Llamadas a funciones de la base hechas desde el navegador, por nombre. */
  calls: string[];
  /** Corta o devuelve la conexión con la cuenta. */
  setOnline(online: boolean): void;
  attach(context: BrowserContext): Promise<void>;
}

/** Contesta a lo que la web le pide a Supabase con la base de prueba. */
export function fakeSupabase(database: TestDatabase, users: () => ReadonlyArray<TestUser>): FakeSupabase {
  const calls: string[] = [];
  let online = true;
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

  const handle = async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (!online) return route.abort("internetdisconnected");
    const url = new URL(request.url());
    const userId = userIdFrom(route);

    if (url.pathname.startsWith("/auth/v1/")) {
      // Solo usuarios de la base efímera. El alta simula confirmación por correo.
      if (request.method() === "POST" && (url.pathname === "/auth/v1/signup" || url.pathname === "/auth/v1/token")) {
        const account = users().find(item => item.email === request.postDataJSON().email);
        if (!account) return json(route, 400, { message: "Invalid login credentials" });
        const session = sessionFor(account);
        return json(route, 200, url.pathname === "/auth/v1/signup" ? { ...session.user, identities: [{}] } : session);
      }
      const user = users().find((item) => item.id === userId) ?? null;
      if (url.pathname === "/auth/v1/user") return user ? json(route, 200, sessionFor(user).user) : json(route, 401, { message: "sin sesión" });
      if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: CORS });
      return json(route, 400, { message: "no imitado" });
    }

    const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
    if (rpc) {
      calls.push(rpc[1]);
      const args = (request.postDataJSON() as Record<string, unknown> | null) ?? {};
      try {
        return json(route, 200, await database.rpc(userId, rpc[1], args));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return json(route, /permission denied/.test(message) ? 401 : 400, { message });
      }
    }

    if (url.pathname === "/rest/v1/profiles" && request.method() === "GET") {
      const rows = userId ? await database.admin("select id, email, plan, document_credits, plan_status, plan_period_end, stripe_customer_id, created_at from public.profiles where id = $1", [userId]) : [];
      const single = (request.headers().accept ?? "").includes("vnd.pgrst.object");
      if (single) return rows[0] ? json(route, 200, rows[0]) : json(route, 406, { message: "sin filas" });
      return json(route, 200, rows);
    }
    return json(route, 404, { message: `no imitado: ${request.method()} ${url.pathname}` });
  };

  return {
    calls,
    setOnline(value) {
      online = value;
    },
    attach: (context) => context.route(`${supabaseConfig.url}/**`, handle),
  };
}

export interface Device {
  context: BrowserContext;
  page: Page;
  /** Errores de la consola y de la página desde que se abrió. */
  errors: string[];
  /** Abre una página de la web y espera a que termine de cargar. */
  open(path: string): Promise<void>;
  /** Hace lo que hace el navegador al recuperar la conexión: la web vuelve a hablar con la cuenta. */
  resync(): Promise<void>;
  storage(key: string): Promise<string | null>;
  /** Píxeles que la página se sale por la derecha (0 = no se sale). */
  overflow(): Promise<number>;
  close(): Promise<void>;
}

export interface DeviceOptions {
  /** Quién ha entrado; null = invitado. */
  user: TestUser | null;
  width?: number;
  height?: number;
  mobile?: boolean;
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch();
}

/** Un «dispositivo»: un navegador con su propio almacenamiento y, si se dice, una sesión iniciada. */
export async function openDevice(browser: Browser, supabase: FakeSupabase, options: DeviceOptions): Promise<Device> {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1280, height: options.height ?? 900 },
    deviceScaleFactor: 1,
    isMobile: options.mobile ?? false,
    hasTouch: options.mobile ?? false,
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    serviceWorkers: "block",
  });
  await supabase.attach(context);
  if (options.user) {
    // La sesión se deja guardada antes de que cargue ninguna página, como si ya hubiera entrado
    await context.addInitScript(
      ([key, value]) => {
        if (window.localStorage.getItem("prueba:sesion-puesta") === null) {
          window.localStorage.setItem(key, value);
          window.localStorage.setItem("prueba:sesion-puesta", "1");
        }
      },
      [SESSION_STORAGE_KEY, JSON.stringify(sessionFor(options.user))] as const,
    );
  }
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`página: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Con la conexión cortada a propósito, el navegador apunta el fallo de red: no es un error de la web
    if (/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(text)) return;
    errors.push(`consola: ${text}`);
  });
  return {
    context,
    page,
    errors,
    async open(path) {
      await page.goto(`${NAV_URL}${path}`, { waitUntil: "networkidle", timeout: 180_000 });
    },
    async resync() {
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
    },
    storage: (key) => page.evaluate((name) => window.localStorage.getItem(name), key),
    overflow: () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    close: () => context.close(),
  };
}
