import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestPost } from "@/functions/api/medida";

// La función que apunta el uso y los fallos: qué manda a la base y qué no.

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const BODY = { events: [{ event: "ver", path: "/planos" }], errors: [{ kind: "fallo", name: "TypeError", message: 'falla "Juan"', path: "/planos", place: "a.js:1:2", build: "20261225014500" }] };

function call(body: unknown, { host = "https://instalacalc.es", origin, key = "clave" }: { host?: string; origin?: string; key?: string | null } = {}) {
  const request = new Request(`${host}/api/medida`, {
    method: "POST",
    headers: { Origin: origin ?? host, "User-Agent": IPHONE, "CF-Connecting-IP": "203.0.113.7" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return onRequestPost({ request, env: { SUPABASE_SECRET_KEY: key ?? undefined } });
}

function spyFetch(status = 200) {
  const spy = vi.fn<typeof fetch>(async () => new Response("null", { status }));
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/api/medida", () => {
  it("suma en la base, sin la IP y con el texto limpio", async () => {
    const spy = spyFetch();
    expect((await call(BODY)).status).toBe(204);
    expect(spy).toHaveBeenCalledOnce();
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toMatch(/\/rest\/v1\/rpc\/metrics_add$/);
    expect(JSON.parse(String(init?.body))).toEqual({
      p_events: [{ event: "ver", path: "/planos" }],
      p_errors: [{ kind: "fallo", name: "TypeError", message: "falla «…»", path: "/planos", place: "a.js:1:2", build: "20261225014500", browser: "Safari 18 en iPhone" }],
    });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("203.0.113.7");
  });

  it("en una vista previa no apunta nada", async () => {
    const spy = spyFetch();
    expect((await call(BODY, { host: "https://rama.hierrodesalon.pages.dev" })).status).toBe(204);
    expect((await call(BODY, { key: null })).status).toBe(204);
    expect(spy).not.toHaveBeenCalled();
  });

  it("rechaza lo que viene de otra web, lo enorme y lo que no se entiende", async () => {
    const spy = spyFetch();
    expect((await call(BODY, { origin: "https://otra.example" })).status).toBe(403);
    expect((await call("x".repeat(20_000))).status).toBe(413);
    expect((await call("{")).status).toBe(400);
    expect((await call({ events: [], errors: [] })).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("si la base falla, a quien usa la web no le llega ningún error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    spyFetch(500);
    expect((await call(BODY)).status).toBe(204);
  });
});
