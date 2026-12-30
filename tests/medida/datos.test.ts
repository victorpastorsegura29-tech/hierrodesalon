import { describe, expect, it, vi } from "vitest";
import { countsHere, isOptedOut, setOptOut } from "@/lib/medida/cliente";
import { browserName, cleanMessage, cleanPath, firstPlace, MAX_EVENTS, parseMetrics } from "@/lib/medida/datos";
import { summarizeUsage } from "@/lib/medida/resumen";

describe("cleanMessage: de un fallo no sale nada de los datos de la persona", () => {
  it.each([
    [`Unexpected token 'J', "Juan Pérez 23944731Y" is not valid JSON`, "Unexpected token «…», «…» is not valid JSON"],
    [`Unexpected token 'J', ..."cliente":"Ana`, "Unexpected token «…», ...«…»:«…»"],
    ["No existe ana.perez+obra@correo.example.es en la lista", "No existe (correo) en la lista"],
    ["Fallo en https://instalacalc.es/verificar?c=ABCDE12345 al leer", "Fallo en (dirección) al leer"],
    ["Teléfono 600123123 no válido", "Teléfono # no válido"],
    ["Cannot read properties of undefined (reading 'circuits')", "Cannot read properties of undefined (reading circuits)"],
    ["Clave `Calle Mayor 3` repetida", "Clave «…» repetida"],
    ["", ""],
  ])("%s", (message, expected) => expect(cleanMessage(message)).toBe(expected));

  it("recorta los largos y aguanta lo que no es texto", () => {
    expect(cleanMessage("a ".repeat(500)).length).toBeLessThanOrEqual(200);
    expect(cleanMessage({ mensaje: 1 })).toBe("");
  });
});

describe("cleanPath", () => {
  it.each([
    ["/planos", "/planos"],
    ["/planos/", "/planos"],
    ["/", "/"],
    ["/verificar?c=ABCDE12345", "/verificar"],
    ["/obras#Juan", "/obras"],
    ["/Juan Pérez", "(otras)"],
    ["javascript:alert(1)", "(otras)"],
    [`/${"a".repeat(200)}`, "(otras)"],
    [undefined, "(otras)"],
  ])("%s", (path, expected) => expect(cleanPath(path)).toBe(expected));
});

describe("parseMetrics", () => {
  it("deja pasar solo lo conocido, y limpio", () => {
    const parsed = parseMetrics({
      events: [{ event: "ver", path: "/planos", ip: "1.2.3.4" }, { event: "espiar", path: "/planos" }, null, "x"],
      errors: [{ kind: "fallo", name: "TypeError", message: `falla con "Juan"`, path: "/cuadro?x=1", place: "a1~b.js:1:22", build: "20261225014500", correo: "a@b.es" }, { kind: "otro" }, 7],
    });
    expect(parsed).toEqual({
      events: [{ event: "ver", path: "/planos" }],
      errors: [{ kind: "fallo", name: "TypeError", message: "falla con «…»", path: "/cuadro", place: "a1~b.js:1:22", build: "20261225014500" }],
    });
  });

  it("rechaza lo que no tiene la forma esperada", () => {
    for (const body of [null, 3, [], {}, { events: [] }, { events: [], errors: [] }, { events: {}, errors: [] }]) expect(parseMetrics(body)).toBeNull();
  });

  it("pone tope a la cantidad y no se fía de nombres ni sitios raros", () => {
    const many = parseMetrics({ events: Array.from({ length: 500 }, () => ({ event: "ver", path: "/" })), errors: [{ kind: "fallo", name: "<b>x</b>", message: "m", path: "/", place: "Juan.js y más", build: "v1" }] });
    expect(many?.events).toHaveLength(MAX_EVENTS);
    expect(many?.errors[0]).toMatchObject({ name: "Error", place: "", build: "" });
  });
});

it("firstPlace saca el archivo y la línea de la traza", () => {
  expect(firstPlace("TypeError: x\n    at a (https://instalacalc.es/_next/static/chunks/2dccu5e79~09af.js:1:2345)\n    at b (https://x/otro.js:3:4)")).toBe("2dccu5e79~09af.js:1:2345");
  expect(firstPlace("a@https://instalacalc.es/_next/static/chunks/3i.js:12:7")).toBe("3i.js:12:7");
  expect(firstPlace(undefined)).toBe("");
});

it.each([
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", "Safari 18 en iPhone"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.1 Mobile/15E148 Safari/604.1", "Chrome 143 en iPhone"],
  ["Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36", "Samsung 28 en Android"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", "Edge 143 en Windows"],
  ["curl/8", "Otro navegador"],
  [null, ""],
])("browserName: %s", (agent, expected) => expect(browserName(agent)).toBe(expected));

describe("a quién se cuenta", () => {
  const person = { userAgent: "Mozilla/5.0 (iPhone) Safari/604.1" };

  it("solo en la web publicada y solo a personas", () => {
    expect(countsHere("instalacalc.es", person)).toBe(true);
    expect(countsHere("claude-prueba.hierrodesalon.pages.dev", person)).toBe(false);
    expect(countsHere("localhost", person)).toBe(false);
    expect(countsHere("instalacalc.es", { ...person, webdriver: true })).toBe(false);
    expect(countsHere("instalacalc.es", { userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)" })).toBe(false);
  });

  it("respeta a quien pide que no se le siga", () => {
    expect(countsHere("instalacalc.es", { ...person, doNotTrack: "1" })).toBe(false);
    expect(countsHere("instalacalc.es", { ...person, globalPrivacyControl: true })).toBe(false);
  });

  it("se puede apagar y encender en el dispositivo", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key) };
    expect(isOptedOut(storage)).toBe(false);
    expect(setOptOut(true, storage)).toBe(true);
    expect(isOptedOut(storage)).toBe(true);
    setOptOut(false, storage);
    expect(isOptedOut(storage)).toBe(false);
  });

  it("con los datos de la web bloqueados no falla: cuenta como no apagado y dice que no ha podido guardarlo", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new DOMException("bloqueado", "SecurityError");
      },
    });
    expect(isOptedOut()).toBe(false);
    expect(setOptOut(true)).toBe(false);
    vi.unstubAllGlobals();
  });
});

it("summarizeUsage suma por suceso y ordena las páginas por visitas", () => {
  const { totals, pages } = summarizeUsage([
    { event: "ver", path: "/planos", hits: 5 },
    { event: "ver", path: "/cuadro", hits: 9 },
    { event: "usar", path: "/planos", hits: 2 },
    { event: "descargar", path: "/planos", hits: 1 },
  ]);
  expect(totals).toEqual({ ver: 14, usar: 2, descargar: 1, limite: 0, pagar: 0 });
  expect(pages.map((page) => page.path)).toEqual(["/cuadro", "/planos"]);
  expect(pages[1]).toMatchObject({ ver: 5, usar: 2, descargar: 1 });
});
