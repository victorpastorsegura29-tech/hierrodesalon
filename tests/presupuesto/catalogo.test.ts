import { describe, expect, it } from "vitest";
import { exportableUnits, extractUnit } from "@/lib/planos/extracto";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import {
  BASE_ARTICLES,
  basePrice,
  canonicalPriceId,
  catalogPrices,
  catalogStart,
  emptyCatalog,
  guessFamily,
  isCostPriced,
  mergeCatalogs,
  ownPrice,
  parseCatalog,
  planLineName,
  planLineUnit,
  saleFromCost,
  searchArticles,
  searchText,
  unitFromText,
  unitLot,
  type CatalogData,
  type OwnArticle,
} from "@/lib/presupuesto/catalogo";
import { budgetQuantities, defaultPrice } from "@/lib/presupuesto/presupuesto";
import { parsePrices } from "@/lib/presupuesto/tarifa";

const NOW = new Date("2026-12-18T10:00:00Z");
const flat = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
const building = analyzeBuilding([{ name: "edificio.dxf", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);
const dwelling = extractUnit(flat, exportableUnits(flat)[0].key, NOW)!;
const premises = extractUnit(building, exportableUnits(building).find((unit) => unit.type === "premises")!.key, NOW)!;

const own = (changes: Partial<OwnArticle> = {}): OwnArticle => ({
  id: "own-a",
  family: "mechanism",
  description: "Base de enchufe Simon 27",
  unit: "ud",
  code: "S27BASE",
  cost: null,
  price: null,
  source: "",
  updatedAt: "2026-12-18T09:00:00.000Z",
  ...changes,
});
const catalog = (changes: Partial<CatalogData> = {}): CatalogData => ({ ...emptyCatalog(), ...changes });

describe("lista básica", () => {
  it("las claves no se repiten y todas las partidas del plano tienen su artículo (o comparten el de otro)", () => {
    const ids = BASE_ARTICLES.map((article) => article.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const extract of [dwelling, premises]) {
      for (const line of budgetQuantities(extract)) {
        expect(ids, line.id).toContain(canonicalPriceId(line.id));
      }
    }
  });

  it("los artículos que salen del plano traen su precio de partida; los demás, ninguno", () => {
    expect(basePrice("cable:2.5", {}, emptyCatalog())).toEqual({ price: defaultPrice("cable:2.5"), origin: "default", cost: null });
    expect(basePrice("base-downlight", {}, emptyCatalog())).toEqual({ price: 0, origin: "none", cost: null });
  });

  it("la protección, el hilo de mando y el tubo de la derivación comparten precio con el cable y el tubo", () => {
    expect(canonicalPriceId("di-protection:16")).toBe("di-cable:16");
    expect(canonicalPriceId("di-control:1.5")).toBe("di-cable:1.5");
    expect(canonicalPriceId("di-conduit:40")).toBe("conduit:40");
    expect(canonicalPriceId("cable:2.5")).toBe("cable:2.5");
    expect(canonicalPriceId("rcd")).toBe("rcd");
  });

  it("cada partida del plano tiene un nombre que se entiende fuera del presupuesto", () => {
    for (const extract of [dwelling, premises]) {
      for (const line of budgetQuantities(extract)) {
        const name = planLineName(line.id);
        expect(name, line.id).not.toBe(line.id);
        expect(name, line.id).not.toMatch(/undefined|NaN/);
      }
    }
    expect(planLineName("di-protection:16")).toBe("Conductor de protección de la derivación individual de 16 mm²");
    expect(planLineName("di-control:1.5")).toBe("Hilo de mando de la derivación individual de 1,5 mm²");
    expect(planLineName("cable:2.5")).toBe("Conductor H07V-K de 2,5 mm²");
  });
});

describe("precios del catálogo", () => {
  it("manda el precio puesto a mano; si no, compra más margen; si no, el de partida", () => {
    const data = catalog({ marginPercent: 30, costs: { "cable:2.5": 0.25, rcd: 40 } });
    expect(basePrice("cable:2.5", {}, data)).toEqual({ price: 0.33, origin: "cost", cost: 0.25 });
    expect(basePrice("rcd", { rcd: 99 }, data)).toEqual({ price: 99, origin: "own", cost: 40 });
    expect(basePrice("mech-light", {}, data).origin).toBe("default");
    expect(ownPrice(own({ cost: 4, price: null }), 25)).toEqual({ price: 5, origin: "cost", cost: 4 });
    expect(ownPrice(own({ cost: 4, price: 7 }), 25)).toEqual({ price: 7, origin: "own", cost: 4 });
    expect(ownPrice(own(), 25)).toEqual({ price: 0, origin: "none", cost: null });
    expect(saleFromCost(0.2748, 30)).toBe(0.36);
  });

  it("los precios con los que empieza un presupuesto incluyen los de compra y los de las partidas que comparten precio", () => {
    const prices = catalogPrices({ "di-cable:16": 5 }, catalog({ marginPercent: 20, costs: { "conduit:40": 1, "cable:2.5": 0.3 } }));
    expect(prices).toMatchObject({ "di-cable:16": 5, "di-protection:16": 5, "di-control:16": 5, "conduit:40": 1.2, "di-conduit:40": 1.2, "cable:2.5": 0.36 });
    expect(prices["di-protection:25"]).toBeUndefined();
    expect(isCostPriced("di-conduit:40", {}, catalog({ costs: { "conduit:40": 1 } }))).toBe(true);
    expect(isCostPriced("conduit:40", { "conduit:40": 2 }, catalog({ costs: { "conduit:40": 1 } }))).toBe(false);
  });

  it("un precio que se guardó suelto para la protección de la derivación pasa al cable de esa sección", () => {
    expect(parsePrices({ "di-protection:16": 4, rcd: 80 })).toEqual({ "di-cable:16": 4, rcd: 80 });
    expect(parsePrices({ "di-protection:16": 4, "di-cable:16": 5 })).toEqual({ "di-cable:16": 5 });
  });
});

describe("catálogo guardado", () => {
  it("se queda solo con lo que vale", () => {
    const read = parseCatalog({
      marginPercent: 35,
      costs: { rcd: 40, mal: -1, texto: "3" },
      items: [own(), own({ id: "mal id" }), own({ id: "own-b", description: "  " }), own(), { ...own({ id: "own-c" }), unit: "barril", family: "rara", cost: -3 }],
      removed: { "own-z": "2026-12-01T00:00:00.000Z", "own-viejo": "2025-01-01T00:00:00.000Z" },
    }, NOW.getTime());
    expect(read.marginPercent).toBe(35);
    expect(read.costs).toEqual({ rcd: 40 });
    expect(read.items.map((item) => item.id)).toEqual(["own-a", "own-c"]);
    expect(read.items[1]).toMatchObject({ unit: "ud", family: "other", cost: null });
    // Los borrados de hace más de 180 días ya no se recuerdan
    expect(read.removed).toEqual({ "own-z": "2026-12-01T00:00:00.000Z" });
    expect(parseCatalog("roto")).toEqual(emptyCatalog());
    expect(parseCatalog({ marginPercent: -5 }).marginPercent).toBe(0);
  });

  it("al juntar dos catálogos gana la versión más nueva de cada artículo y un borrado posterior", () => {
    const older = catalog({ marginPercent: 20, costs: { rcd: 40 }, items: [own({ price: 5, updatedAt: "2026-12-18T09:00:00.000Z" }), own({ id: "own-b", updatedAt: "2026-12-18T09:00:00.000Z" })] });
    const newer = catalog({
      marginPercent: 30,
      costs: { "cable:2.5": 0.2 },
      items: [own({ price: 6, updatedAt: "2026-12-18T08:00:00.000Z" }), own({ id: "own-c", updatedAt: "2026-12-18T09:30:00.000Z" })],
      removed: { "own-b": "2026-12-18T09:10:00.000Z" },
    });
    const merged = mergeCatalogs(older, newer);
    expect(merged.marginPercent).toBe(30);
    expect(merged.costs).toEqual({ rcd: 40, "cable:2.5": 0.2 });
    expect(merged.items.map((item) => [item.id, item.price])).toEqual([
      ["own-a", 5],
      ["own-c", null],
    ]);
    expect(merged.removed).toEqual({ "own-b": "2026-12-18T09:10:00.000Z" });
  });
});

describe("unidad del artículo y de la partida", () => {
  it("sabe en qué se mide cada partida del plano", () => {
    for (const extract of [dwelling, premises]) for (const line of budgetQuantities(extract)) expect(planLineUnit(line.id), line.id).toBe(line.unit);
    // Sección que no trae la lista básica
    expect(planLineUnit("di-cable:70")).toBe("m");
  });

  it("el precio de un artículo por unidades no se pone en una partida en metros", () => {
    const read = catalog({
      items: [own({ id: "own-roll", unit: "ud", price: 39.9 }), own({ id: "own-meter", unit: "m", price: 0.6 })],
      links: { "cable:2.5": "own-roll", "cable:1.5": "own-meter" },
    });
    const start = catalogStart({}, read);
    expect(start.prices["cable:2.5"]).toBeUndefined();
    expect(start.prices["cable:1.5"]).toBe(0.6);
    // El material elegido sí se mantiene
    expect(start.materials["cable:2.5"].catalogId).toBe("own-roll");
  });

  it("lee el lote que va escrito en la unidad, y no adivina el que no lo dice", () => {
    expect(["100M", "100 m", "100ml", "100 Mts."].map(unitLot)).toEqual(Array(4).fill({ unit: "m", per: 100 }));
    expect(["1000M", "1.000 m", "KM"].map(unitLot)).toEqual(Array(3).fill({ unit: "m", per: 1000 }));
    expect(["100UD", "1.000 uds", "millar"].map(unitLot)).toEqual([{ unit: "ud", per: 100 }, { unit: "ud", per: 1000 }, { unit: "ud", per: 1000 }]);
    expect(["M", "C", "ROLLO", "m", "ud", "", "m2", "1 m", "3G2,5"].map(unitLot)).toEqual(Array(9).fill(null));
  });
});

describe("condiciones propias y coste de la hora", () => {
  it("se guardan con el catálogo y salen al empezar un presupuesto", () => {
    const read = parseCatalog({ ...emptyCatalog(), conditions: "Pago a 30 días", hourCost: 18.5 });
    expect([read.conditions, read.hourCost]).toEqual(["Pago a 30 días", 18.5]);
    expect(catalogStart({}, read).conditions).toBe("Pago a 30 días");
    expect(catalogStart({}, emptyCatalog()).conditions).toBe("");
    // Un catálogo guardado antes de que existieran sigue valiendo
    expect(parseCatalog({ marginPercent: 30 })).toMatchObject({ conditions: null, hourCost: null });
  });

  it("al juntar gana lo más nuevo, y quitarlas en un dispositivo no las trae de vuelta", () => {
    const older = catalog({ conditions: "Las de antes", hourCost: 15 });
    expect(mergeCatalogs(older, catalog({ conditions: "Las nuevas" }))).toMatchObject({ conditions: "Las nuevas", hourCost: 15 });
    expect(mergeCatalogs(older, catalog({ conditions: "" })).conditions).toBe("");
    expect(mergeCatalogs(older, emptyCatalog()).conditions).toBe("Las de antes");
  });
});

describe("buscar y clasificar", () => {
  const items = [
    { description: "Cable H07V-K 2,5 mm² azul", code: "H07VK25AZ" },
    { description: "Cable H07V-K 1,5 mm² negro", code: "H07VK15NG" },
    { description: "Interruptor diferencial 2P 40 A 30 mA", code: "DIF2P40" },
    { description: "Base de enchufe con cargador USB", code: "USB1" },
  ].map((item) => ({ ...item, haystack: searchText(`${item.description} ${item.code}`) }));

  it("busca por palabras en cualquier orden, sin tildes y con coma o punto decimal", () => {
    expect(searchArticles(items, "2.5 cable").map((item) => item.code)).toEqual(["H07VK25AZ"]);
    expect(searchArticles(items, "mm2 cable").map((item) => item.code)).toEqual(["H07VK25AZ", "H07VK15NG"]);
    expect(searchArticles(items, "DIFERENCIAL 30ma").map((item) => item.code)).toEqual(["DIF2P40"]);
    expect(searchArticles(items, "dif2p40").map((item) => item.code)).toEqual(["DIF2P40"]);
    expect(searchArticles(items, "enchufe usb")).toHaveLength(1);
    expect(searchArticles(items, "fibra")).toEqual([]);
    expect(searchArticles(items, "  ", 2)).toHaveLength(2);
  });

  it("la referencia exacta sale la primera", () => {
    const list = [
      { description: "Caja de registro 100x100 con tapa", code: "C100", haystack: searchText("Caja de registro 100x100 con tapa C100") },
      { description: "Tapa C100", code: "T1", haystack: searchText("Tapa C100 T1") },
    ];
    expect(searchArticles(list, "c100")[0].code).toBe("C100");
  });

  it("la unidad y la familia de lo que llega de una tarifa", () => {
    expect(["m", "ML", "Mts.", "metros", "M.L."].map(unitFromText)).toEqual(["m", "m", "m", "m", "m"]);
    expect(["h", "Hora", "HR"].map(unitFromText)).toEqual(["h", "h", "h"]);
    expect(["m2", "m²", "kg", "UD", "Pza", "", "rollo"].map(unitFromText)).toEqual(["m2", "m2", "kg", "ud", "ud", "ud", "ud"]);
    expect(guessFamily("Interruptor automático 1P+N 16 A")).toBe("board");
    expect(guessFamily("Interruptor unipolar blanco")).toBe("mechanism");
    expect(guessFamily("Cable RZ1-K 3G6")).toBe("cable");
    expect(guessFamily("Tubo corrugado M20")).toBe("conduit");
    expect(guessFamily("Toma de TV y SAT")).toBe("telecom");
    expect(guessFamily("Downlight LED 18 W")).toBe("lighting");
    expect(guessFamily("Hora de oficial")).toBe("labour");
    expect(guessFamily("Taco de nailon 6 mm")).toBe("other");
    expect(guessFamily("Ref. 1234", "Protección")).toBe("board");
    expect(guessFamily("Ref. 1234", "Iluminación")).toBe("lighting");
    expect(guessFamily("Interruptores")).toBe("mechanism");
    expect(guessFamily("Interruptores diferenciales")).toBe("board");
    expect(guessFamily("Ref. 1234", "Mecanismos")).toBe("mechanism");
  });
});
