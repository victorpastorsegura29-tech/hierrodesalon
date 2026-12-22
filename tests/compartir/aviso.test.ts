import { describe, expect, it } from "vitest";
import { problemMailto } from "@/lib/contacto/aviso";

describe("correo de «¿Ves algo raro?»", () => {
  it("sale ya escrito con la página y los datos", () => {
    const href = problemMailto("dudas@instalacalc.es", {
      title: "Caída de tensión | InstalaCalc",
      url: "https://instalacalc.es/electricidad/caida-de-tension?p=3000",
      extra: ["Resultado: Caída 1,2 %"],
      userAgent: "Prueba",
    });
    expect(href.startsWith("mailto:dudas@instalacalc.es?subject=")).toBe(true);
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(params.get("subject")).toBe("Algo raro en InstalaCalc: Caída de tensión");
    const body = params.get("body") ?? "";
    expect(body).toContain("Página: https://instalacalc.es/electricidad/caida-de-tension?p=3000");
    expect(body).toContain("Resultado: Caída 1,2 %");
    expect(body).toContain("Navegador: Prueba");
    expect(body).toContain("\r\n");
  });

  it("solo quita el nombre de la web cuando va tras un separador", () => {
    const href = problemMailto("a@b.es", { title: "InstalaCalc", url: "https://instalacalc.es/" });
    expect(new URLSearchParams(href.slice(href.indexOf("?") + 1)).get("subject")).toBe("Algo raro en InstalaCalc: InstalaCalc");
  });
});
