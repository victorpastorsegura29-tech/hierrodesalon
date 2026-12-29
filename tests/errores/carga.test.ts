import { afterEach, describe, expect, it, vi } from "vitest";
import { isLoadError, RELOAD_WAIT_MS, serverAnswers, tabStorage, takeReload } from "@/lib/errores/carga";

function memory(): Pick<Storage, "getItem" | "setItem"> {
  const data = new Map<string, string>();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

describe("isLoadError", () => {
  it("reconoce una pieza que no se descarga, en cada navegador", () => {
    const chunk = new Error("Failed to load chunk /_next/static/chunks/3i.js from module 123");
    chunk.name = "ChunkLoadError";
    expect(isLoadError(chunk)).toBe(true);
    expect(isLoadError(new Error("Failed to load chunk /_next/static/chunks/a.js"))).toBe(true);
    expect(isLoadError(new TypeError("Failed to fetch dynamically imported module: https://x/a.js"))).toBe(true);
    expect(isLoadError(new TypeError("error loading dynamically imported module: https://x/a.js"))).toBe(true);
    expect(isLoadError(new TypeError("Importing a module script failed."))).toBe(true);
  });

  it("no confunde otros fallos ni valores raros", () => {
    expect(isLoadError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    for (const value of [null, undefined, "ChunkLoadError", 3, {}, { message: 5 }]) expect(isLoadError(value)).toBe(false);
  });
});

describe("takeReload", () => {
  it("recarga una vez y no entra en bucle", () => {
    const storage = memory();
    expect(takeReload(storage, "/planos", 1000)).toBe(true);
    expect(takeReload(storage, "/planos", 1000 + RELOAD_WAIT_MS - 1)).toBe(false);
    expect(takeReload(storage, "/planos", 1000 + RELOAD_WAIT_MS)).toBe(true);
  });

  it("cada página lleva su cuenta", () => {
    const storage = memory();
    expect(takeReload(storage, "/planos", 1000)).toBe(true);
    expect(takeReload(storage, "/cuadro", 1001)).toBe(true);
  });

  it("sin poder apuntarlo no recarga; con algo ilegible tampoco", () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("lleno"); } };
    expect(takeReload(full, "/planos", 1)).toBe(false);
    expect(takeReload({ getItem: () => "{roto", setItem: () => undefined }, "/planos", 1)).toBe(false);
  });
});

describe("serverAnswers", () => {
  const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;

  it("contesta aunque la página no exista; un fallo del servidor o de la red, no", async () => {
    expect(await serverAnswers("/planos", answer(200))).toBe(true);
    expect(await serverAnswers("/planos", answer(404))).toBe(true);
    expect(await serverAnswers("/planos", answer(503))).toBe(false);
    expect(await serverAnswers("/planos", (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch)).toBe(false);
  });

  it("no espera para siempre", async () => {
    const never = ((_: unknown, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("tarde"))))) as unknown as typeof fetch;
    expect(await serverAnswers("/planos", never, 20)).toBe(false);
  });
});

describe("con los datos de la web bloqueados", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("no hay almacén de la pestaña y no se recarga sola: decide la persona", () => {
    vi.stubGlobal("window", {
      get sessionStorage(): Storage {
        throw new DOMException("bloqueado", "SecurityError");
      },
    });
    expect(tabStorage()).toBeNull();
    expect(takeReload(tabStorage(), "/planos", 1)).toBe(false);
  });
});
