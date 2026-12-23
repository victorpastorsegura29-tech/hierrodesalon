import { describe, expect, it, vi } from "vitest";
import { CADASTRE_URL, cadastreUrl, exactStreet, findByNumber, findByReference, findStreets, type AddressSearch, type Fetcher } from "@/lib/catastro/consultar";
import { HOUSE, MALFORMED, NO_NUMBER, NO_STREET, NO_TOWN, PUBLIC_BUILDING, STREETS_ALCALA, TOWNS_SEU } from "./datos/respuestas";

function service(...answers: (unknown | Response | Error)[]) {
  const pending = [...answers];
  return vi.fn<Fetcher>(async () => {
    const next = pending.shift();
    if (next instanceof Error) throw next;
    return next instanceof Response ? next : new Response(JSON.stringify(next), { status: 200 });
  });
}

const MADRID: AddressSearch = { provinceCode: "28", town: "Madrid", street: "de Alcalá", streetType: "CL" };

describe("consultas al Catastro", () => {
  it("por la referencia, sin cookies ni página de origen", async () => {
    const fetcher = service(HOUSE);
    const found = await findByReference("9872023VH5797S0001WX", { fetcher });
    expect(found.ok && found.value).toHaveLength(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(`${CADASTRE_URL}Consulta_DNPRC?RefCat=9872023VH5797S0001WX`);
    expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });

  it("codifica la Ñ, la Ç, los espacios y el apóstrofo", () => {
    expect(cadastreUrl("ObtenerCallejero", { Municipio: "LA SEU D'URGELL", NomVia: "ESPAÑA", TipoVia: "" })).toBe(`${CADASTRE_URL}ObtenerCallejero?Municipio=LA%20SEU%20D%27URGELL&NomVia=ESPA%C3%91A&TipoVia=`);
  });

  it("por la dirección: la vía exacta y luego el número", async () => {
    const fetcher = service(STREETS_ALCALA, PUBLIC_BUILDING);
    const streets = await findStreets(MADRID, { fetcher });
    if (!streets.ok || streets.kind !== "streets" || !streets.exact) throw new Error("sin vía");
    expect(streets.exact).toEqual({ type: "CL", name: "ALCALA" });
    expect(new URL(fetcher.mock.calls[0][0]).searchParams.get("NomVia")).toBe("ALCALA");
    const found = await findByNumber(MADRID, streets.exact, "42", { fetcher });
    expect(found.ok && found.value[0].reference).toBe("0945401VK4704F0001RE");
    const asked = new URL(fetcher.mock.calls[1][0]).searchParams;
    expect(Object.fromEntries(asked)).toEqual({ Provincia: "MADRID", Municipio: "MADRID", Sigla: "CL", Calle: "ALCALA", Numero: "42", Bloque: "", Escalera: "", Planta: "", Puerta: "" });
  });

  it("si hay calle y avenida con el mismo nombre, no elige por su cuenta", () => {
    const streets = [
      { type: "AV", name: "NICETO ALCALA ZAMORA" },
      { type: "CL", name: "NICETO ALCALA ZAMORA" },
    ];
    expect(exactStreet(streets, "Niceto Alcalá Zamora", null)).toBeNull();
    expect(exactStreet(streets, "Niceto Alcalá Zamora", "AV")).toEqual(streets[0]);
    expect(exactStreet(streets, "Niceto Alcalá Zamora", "PZ")).toBeNull();
    expect(exactStreet(streets, "Alcalá", null)).toBeNull();
  });

  it("si el municipio no se llama así, busca los que se le parecen por su palabra más larga", async () => {
    const fetcher = service(NO_TOWN, TOWNS_SEU);
    await expect(findStreets({ provinceCode: "25", town: "Seo de Urgell", street: "Major", streetType: null }, { fetcher })).resolves.toEqual({ ok: true, kind: "towns", towns: ["LA SEU D'URGELL"] });
    expect(new URL(fetcher.mock.calls[1][0]).searchParams.get("Municipio")).toBe("URGELL");
    await expect(findStreets(MADRID, { fetcher: service(NO_TOWN, NO_TOWN) })).resolves.toEqual({ ok: true, kind: "no-town" });
  });

  it("dice qué ha pasado, sin repetir la consulta", async () => {
    await expect(findStreets(MADRID, { fetcher: service(NO_STREET) })).resolves.toEqual({ ok: true, kind: "no-street" });
    await expect(findByNumber(MADRID, { type: "CL", name: "ALCALA" }, "9999", { fetcher: service(NO_NUMBER) })).resolves.toEqual({ ok: false, problem: "not-found" });
    await expect(findByReference("X", { fetcher: service(MALFORMED) })).resolves.toEqual({ ok: false, problem: "malformed" });
    const cases: [Response | Error, string][] = [
      [new Response("Peticion denegada. Ha superado el limite de peticiones por hora", { status: 403 }), "limit"],
      [new Response("", { status: 503 }), "unreachable"],
      [new Response("<html>Mantenimiento</html>", { status: 200 }), "service"],
      [new TypeError("Failed to fetch"), "unreachable"],
    ];
    for (const [answer, problem] of cases) {
      const fetcher = service(answer);
      await expect(findByReference("X", { fetcher })).resolves.toEqual({ ok: false, problem });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });

  it("deja de esperar a los 15 segundos", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
      const found = findByReference("X", { fetcher });
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(found).resolves.toEqual({ ok: false, problem: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });
});
