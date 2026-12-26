import { describe, expect, it } from "vitest";
import { normSources } from "@/lib/normativa/fuentes";

const REBT = "https://www.boe.es/buscar/act.php?id=BOE-A-2002-18099";

describe("enlaces al BOE de cada etiqueta de norma", () => {
  it("el REBT abre en la primera ITC que se nombra", () => {
    expect(normSources("REBT · ITC-BT-19")).toEqual([{ label: "REBT, ITC-BT-19", href: `${REBT}#ib-19` }]);
    expect(normSources("REBT · ITC-BT-04, 05, 15, 19 y 25")).toEqual([{ label: "REBT, ITC-BT-04", href: `${REBT}#ib-4` }]);
    expect(normSources("REBT · RD 842/2002")).toEqual([{ label: "REBT", href: REBT }]);
  });

  it("la ICT, la orden que la cambia y las de autoconsumo, cada una con su texto", () => {
    expect(normSources("ICT · RD 346/2011 · Orden ECE/983/2019").map((source) => source.href)).toEqual([
      "https://www.boe.es/buscar/act.php?id=BOE-A-2011-5834",
      "https://www.boe.es/buscar/act.php?id=BOE-A-2019-14070",
    ]);
    expect(normSources("RD 244/2019 · RD 1699/2011 · ITC-BT-40").map((source) => source.label)).toEqual(["REBT, ITC-BT-40", "RD 244/2019", "RD 1699/2011"]);
    expect(normSources("Símbolos de planta · REBT · ICT").map((source) => source.label)).toEqual(["REBT", "ICT, RD 346/2011"]);
    expect(normSources("ICT · RD 346/2011 · Orden ITC/1644/2011")).toEqual([
      { label: "ICT, RD 346/2011", href: "https://www.boe.es/buscar/act.php?id=BOE-A-2011-5834" },
      { label: "Orden ITC/1644/2011", href: "https://www.boe.es/buscar/act.php?id=BOE-A-2011-10457" },
    ]);
  });

  it("las etiquetas sin norma no enlazan a nada", () => {
    expect(normSources("Fórmulas generales")).toEqual([]);
    expect(normSources("Geometría de la órbita geoestacionaria")).toEqual([]);
    expect(normSources("Sin norma específica")).toEqual([]);
  });
});
