import { PDFDocument } from "pdf-lib";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { NEVER } from "@/lib/nube/fusion";
import { syncList } from "@/lib/nube/listas";
import { budgetMaterialOptions } from "@/lib/partes/partes";
import {
  budgetForPlan,
  budgetFromLegacy,
  budgetTitle,
  initialBudget,
  isTouched,
  newBudget,
  parseBudgetDetails,
  parseSavedBudget,
  parseSavedBudgets,
  SAVED_BUDGETS_KEY,
  SAVED_BUDGETS_MAX,
  upsertBudget,
  withDossierDetails,
  withTotal,
  type SavedBudget,
} from "@/lib/presupuesto/guardados";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { budgetPdf } from "@/lib/presupuesto/pdf";
import { budgetChapterName, buildBudget, DEFAULT_BUDGET_SETTINGS, deliverableBudget, parseBudgetSettings, type BudgetSettings } from "@/lib/presupuesto/presupuesto";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { hex, pdfDrawing } from "../marca/leer-pdf";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";
import { TEST_EXTRACT } from "./extracto-de-prueba";

const TODAY = "2026-12-10";
const NOW = "2026-12-10T09:00:00.000Z";
const LATER = "2026-12-10T10:00:00.000Z";

const settings = (changes: Partial<BudgetSettings> = {}): BudgetSettings => ({ ...structuredClone(DEFAULT_BUDGET_SETTINGS), ...changes });
const manual = (changes: Partial<SavedBudget> = {}): SavedBudget => ({ ...newBudget(null, {}, TODAY, NOW), ...changes });

describe("presupuesto a mano, sin plano", () => {
  it("solo lleva las partidas escritas y suma con su IVA", () => {
    const budget = buildBudget(
      null,
      settings({
        extras: [
          { id: "a", description: "Punto de luz", unit: "ud", quantity: 4, price: 35 },
          { id: "b", description: "Mano de obra", unit: "h", quantity: 6.5, price: 28 },
        ],
        // Los precios propios y las cantidades cambiadas de un plano no pintan nada aquí
        prices: { rcd: 90 },
        quantities: { rcd: 3 },
        vatPercent: 10,
      }),
    );
    expect(budget.lines.map((line) => [line.description, line.unit, line.amount])).toEqual([
      ["Punto de luz", "ud", 140],
      ["Mano de obra", "h", 182],
    ]);
    expect(budget.chapters).toEqual([{ chapter: "other", amount: 322 }]);
    expect(budget.subtotal).toBe(322);
    expect(budget.vat).toBe(32.2);
    expect(budget.total).toBe(354.2);
    expect(buildBudget(null, settings())).toMatchObject({ lines: [], chapters: [], total: 0 });
  });

  it("las partidas se llaman «Partidas», no «Otros»", () => {
    expect(budgetChapterName("other", true)).toBe("Partidas");
    expect(budgetChapterName("other", false)).toBe("Otros");
    expect(budgetChapterName("board", true)).toBe("Cuadro general de mando y protección");
  });

  it("las horas, los m² y los kilos se guardan y lo que no es una unidad conocida se descarta", () => {
    const read = parseBudgetSettings(
      JSON.stringify({
        extras: [
          { id: "h", description: "Horas", unit: "h", quantity: 2, price: 30 },
          { id: "k", description: "Kilos", unit: "kg", quantity: 2, price: 3 },
          { id: "s", description: "Superficie", unit: "m2", quantity: 2, price: 3 },
          { id: "x", description: "Rara", unit: "lb", quantity: 2, price: 30 },
          { id: "n", description: "Negativa", unit: "ud", quantity: -1, price: 30 },
        ],
      }),
    );
    expect(read.extras.map((extra) => extra.id)).toEqual(["h", "k", "s"]);
  });

  it("una partida del catálogo conserva su capítulo, su artículo y su referencia", () => {
    const read = parseBudgetSettings(
      JSON.stringify({
        extras: [
          { id: "a", description: "Cable H07V-K 2,5", unit: "m", quantity: 100, price: 0.5, chapter: "wiring", catalogId: "own-abc", code: "REF-1" },
          { id: "b", description: "Escrita", unit: "ud", quantity: 1, price: 5, chapter: "inventado", catalogId: 7 },
        ],
      }),
    );
    expect(read.extras).toEqual([
      { id: "a", description: "Cable H07V-K 2,5", unit: "m", quantity: 100, price: 0.5, chapter: "wiring", catalogId: "own-abc", code: "REF-1" },
      { id: "b", description: "Escrita", unit: "ud", quantity: 1, price: 5 },
    ]);
    const budget = buildBudget(null, settings({ extras: read.extras }));
    expect(budget.chapters.map((item) => item.chapter)).toEqual(["wiring", "other"]);
    expect(budget.lines[0].origin).toBe("De tu catálogo");
  });

  it("una partida añadida y dejada en blanco no sale en el parte ni en el PDF", () => {
    const config = settings({ extras: [{ id: "a", description: "Cable", unit: "m", quantity: 20, price: 1 }, { id: "b", description: "  ", unit: "ud", quantity: 1, price: 0 }] });
    const budget = buildBudget(null, config);
    expect(budget.lines).toHaveLength(2);
    expect(budgetMaterialOptions(budget.lines).map((option) => option.description)).toEqual(["Cable"]);
    expect(deliverableBudget(budget).lines.map((line) => line.id)).toEqual(["a"]);
    // Con importe sí se entrega (aunque no tenga texto): no se esconde dinero
    const priced = buildBudget(null, settings({ extras: [{ id: "b", description: "", unit: "ud", quantity: 1, price: 9 }] }));
    expect(deliverableBudget(priced).lines).toHaveLength(1);
  });

  it("las horas no se ofrecen como material en el parte de trabajo", () => {
    const { lines } = buildBudget(null, settings({ extras: [{ id: "a", description: "Cable", unit: "m", quantity: 20, price: 1 }, { id: "b", description: "Mano de obra", unit: "h", quantity: 6, price: 28 }] }));
    expect(budgetMaterialOptions(lines).map((option) => option.description)).toEqual(["Cable"]);
  });

  it("el PDF sale sin plano: sin las líneas del plano ni la frase de la medición", async () => {
    const config = settings({ client: "Cliente Ejemplo", site: "Calle Mayor, 1", reference: "P-2026-007", extras: [{ id: "a", description: "Punto de luz", unit: "ud", quantity: 4, price: 35 }] });
    const bytes = await budgetPdf({ budget: buildBudget(null, config), settings: config, extract: null, date: new Date("2026-12-10T12:00:00"), issuer: "Instalaciones Ejemplo" });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Presupuesto P-2026-007");
    const drawing = pdfDrawing(bytes);
    expect(drawing).toContain(hex("Partidas"));
    expect(drawing).toContain(hex("Punto de luz"));
    expect(drawing).toContain(hex("Calle Mayor, 1"));
    expect(drawing).not.toContain(hex("Plano"));
    expect(drawing).not.toContain(hex("Instalación"));
    expect(drawing).not.toContain(hex("Cantidades medidas"));
    expect(drawing).toContain(hex("Oferta válida durante 30 días."));
    // Sin datos de nada tampoco falla
    await budgetPdf({ budget: buildBudget(null, settings()), settings: settings(), extract: null, date: new Date("2026-12-10T12:00:00") });
  });
});

describe("presupuestos guardados", () => {
  it("uno nuevo de un plano ya tiene contenido; uno a mano no se guarda hasta que se toca", () => {
    const fromPlan = newBudget(TEST_EXTRACT, { rcd: 90 }, TODAY, NOW, "proyecto-1");
    expect(fromPlan.extract).toBe(TEST_EXTRACT);
    expect(fromPlan.settings.prices).toEqual({ rcd: 90 });
    expect(fromPlan.settings.quantitiesFor).toBe(TEST_EXTRACT.createdAt);
    expect(fromPlan.projectId).toBe("proyecto-1");
    expect(fromPlan.total).toBe(buildBudget(TEST_EXTRACT, fromPlan.settings).total);
    expect(fromPlan.total).toBeGreaterThan(0);
    expect(isTouched(fromPlan)).toBe(true);

    const byHand = newBudget(null, { rcd: 90 }, TODAY, NOW);
    expect(byHand.updatedAt).toBe(NEVER);
    expect(isTouched(byHand)).toBe(false);
    expect(byHand.total).toBe(0);
    expect(byHand.id).not.toBe(fromPlan.id);
  });

  it("los precios de un presupuesto guardado no cambian aunque cambie la tarifa", () => {
    const tariff = { rcd: 90 };
    const budget = newBudget(TEST_EXTRACT, tariff, TODAY, NOW);
    tariff.rcd = 500;
    expect(budget.settings.prices.rcd).toBe(90);
  });

  it("se guarda y se lee sin perder nada", () => {
    const budget = withTotal({ ...newBudget(TEST_EXTRACT, { rcd: 90 }, TODAY, NOW), settings: settings({ client: "Cliente", extras: [{ id: "a", description: "Extra", unit: "h", quantity: 2, price: 30 }], quantitiesFor: TEST_EXTRACT.createdAt, quantities: { rcd: 2 } }) });
    expect(parseSavedBudget(JSON.parse(JSON.stringify(budget)))).toEqual(budget);
    expect(parseSavedBudgets(JSON.stringify([budget, manual()]))).toHaveLength(2);
  });

  it("lo que no es un presupuesto no se abre", () => {
    const good = manual();
    expect(parseSavedBudget(null)).toBeNull();
    expect(parseSavedBudget({ ...good, id: "con espacios" })).toBeNull();
    expect(parseSavedBudget({ ...good, date: "ayer" })).toBeNull();
    expect(parseSavedBudget({ ...good, settings: "texto" })).toBeNull();
    // Salía de un plano que ya no se puede leer: no se abre como si fuera a mano
    expect(parseSavedBudget({ ...good, extract: { version: 99 } })).toBeNull();
    // Unos ajustes incompletos se completan con los de partida
    expect(parseSavedBudget({ ...good, settings: { client: "Solo el cliente" } })?.settings).toEqual(settings({ client: "Solo el cliente" }));
    // Y los textos enormes se recortan
    expect(parseSavedBudget({ ...good, settings: { client: "x".repeat(5000) } })?.settings.client).toHaveLength(200);
    expect(parseSavedBudgets("basura")).toEqual([]);
    expect(parseSavedBudgets(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseSavedBudgets(JSON.stringify([good, { roto: true }]))).toEqual([good]);
  });

  it("la lista lleva el más reciente primero y tiene un máximo", () => {
    const a = manual({ id: "a" });
    const b = manual({ id: "b" });
    expect(upsertBudget([a, b], { ...b, date: "2026-12-11" }).map((item) => item.id)).toEqual(["b", "a"]);
    const many = Array.from({ length: SAVED_BUDGETS_MAX + 5 }, (_, index) => manual({ id: `p${index}` }));
    expect(upsertBudget(many, a)).toHaveLength(SAVED_BUDGETS_MAX);
  });

  it("se nombra por el cliente, la obra, la referencia o el plano", () => {
    expect(budgetTitle(manual())).toBe("Sin nombre");
    expect(budgetTitle(newBudget(TEST_EXTRACT, {}, TODAY, NOW))).toBe(TEST_EXTRACT.unitName);
    expect(budgetTitle(manual({ settings: settings({ reference: "P-1" }) }))).toBe("P-1");
    expect(budgetTitle(manual({ settings: settings({ reference: "P-1", site: "Calle Mayor" }) }))).toBe("Calle Mayor");
    expect(budgetTitle(manual({ settings: settings({ client: " Cliente ", site: "Calle Mayor" }) }))).toBe("Cliente");
  });
});

describe("el presupuesto que había antes de tener lista", () => {
  it("se conserva con su plano, sus partidas y sus cantidades", () => {
    const raw = JSON.stringify(settings({ client: "Cliente", prices: { rcd: 90 }, quantities: { rcd: 3 }, quantitiesFor: TEST_EXTRACT.createdAt, extras: [{ id: "a", description: "Extra", unit: "ud", quantity: 1, price: 50 }] }));
    const budget = budgetFromLegacy(raw, TEST_EXTRACT, TODAY, NOW)!;
    expect(budget.extract).toBe(TEST_EXTRACT);
    expect(budget.settings.client).toBe("Cliente");
    expect(budget.settings.quantities).toEqual({ rcd: 3 });
    expect(budget.settings.prices).toEqual({ rcd: 90 });
    expect(budget.total).toBe(buildBudget(TEST_EXTRACT, budget.settings).total);
    expect(isTouched(budget)).toBe(true);
  });

  it("las cantidades cambiadas para otro plano no se arrastran", () => {
    const raw = JSON.stringify(settings({ quantities: { rcd: 3 }, quantitiesFor: "otro plano" }));
    const budget = budgetFromLegacy(raw, TEST_EXTRACT, TODAY, NOW)!;
    expect(budget.settings.quantities).toEqual({});
    expect(budget.settings.quantitiesFor).toBe(TEST_EXTRACT.createdAt);
  });

  it("sin plano solo se conserva si había algo escrito", () => {
    expect(budgetFromLegacy(null, TEST_EXTRACT, TODAY, NOW)).toBeNull();
    expect(budgetFromLegacy(JSON.stringify(settings({ prices: { rcd: 90 } })), null, TODAY, NOW)).toBeNull();
    const written = budgetFromLegacy(JSON.stringify(settings({ client: "Cliente", quantities: { rcd: 3 }, quantitiesFor: "un plano" })), null, TODAY, NOW)!;
    expect(written.extract).toBeNull();
    expect(written.settings.quantities).toEqual({});
    expect(written.settings.quantitiesFor).toBe("");
  });
});

describe("con qué presupuesto se abre la página", () => {
  const saved = withTotal({ ...manual({ id: "guardado", updatedAt: NOW }), settings: settings({ client: "Guardado" }) });
  const other = withTotal({ ...manual({ id: "otro", updatedAt: NOW }), settings: settings({ client: "Otro" }) });
  const base = { list: [saved, other], extract: null, seenExtract: null, openId: null, lastOpenId: null, projectId: null, prices: { rcd: 90 }, today: TODAY, now: NOW };

  it("el que pide la dirección manda sobre todo lo demás", () => {
    expect(initialBudget({ ...base, openId: "otro", extract: TEST_EXTRACT, projectId: "proyecto-1" })).toEqual({ budget: other, fromNewPlan: false });
  });

  it("un plano recién medido abre un presupuesto nuevo con sus precios propios", () => {
    const { budget, fromNewPlan } = initialBudget({ ...base, extract: TEST_EXTRACT, lastOpenId: "guardado", projectId: "proyecto-1" });
    expect(fromNewPlan).toBe(true);
    expect(budget.extract).toBe(TEST_EXTRACT);
    expect(budget.settings.prices).toEqual({ rcd: 90 });
    expect(budget.projectId).toBe("proyecto-1");
    // Si la dirección pide uno que ya no existe, también
    expect(initialBudget({ ...base, extract: TEST_EXTRACT, openId: "borrado" }).fromNewPlan).toBe(true);
  });

  it("un plano ya usado no crea otro presupuesto", () => {
    expect(initialBudget({ ...base, extract: TEST_EXTRACT, seenExtract: TEST_EXTRACT.createdAt, lastOpenId: "otro" })).toEqual({ budget: other, fromNewPlan: false });
    // Aunque no esté apuntado como usado, si ya hay un presupuesto de ese plano se abre ese
    const ofPlan = newBudget(TEST_EXTRACT, {}, TODAY, NOW);
    expect(initialBudget({ ...base, list: [saved, ofPlan], extract: TEST_EXTRACT })).toEqual({ budget: ofPlan, fromNewPlan: false });
  });

  it("desde un proyecto empieza uno nuevo a mano para ese proyecto", () => {
    const { budget, fromNewPlan } = initialBudget({ ...base, projectId: "proyecto-1", lastOpenId: "guardado" });
    expect(fromNewPlan).toBe(false);
    expect(budget.projectId).toBe("proyecto-1");
    expect(budget.extract).toBeNull();
    expect(isTouched(budget)).toBe(false);
  });

  it("si no, el último abierto, el más reciente o uno nuevo a mano", () => {
    expect(initialBudget({ ...base, lastOpenId: "otro" }).budget).toBe(other);
    expect(initialBudget({ ...base, lastOpenId: "borrado" }).budget).toBe(saved);
    const fresh = initialBudget({ ...base, list: [] }).budget;
    expect(fresh.extract).toBeNull();
    expect(fresh.settings.prices).toEqual({ rcd: 90 });
    expect(isTouched(fresh)).toBe(false);
  });
});

describe("del expediente al presupuesto del mismo plano", () => {
  const details = { extractAt: TEST_EXTRACT.createdAt, client: "Ana Pérez Martí", site: "C/ de la Prueba 3, 46001 València", projectId: "proyecto-1" };

  it("pone el cliente, la obra y el proyecto donde están vacíos", () => {
    const budget = newBudget(TEST_EXTRACT, {}, TODAY, NOW);
    const next = withDossierDetails(budget, details);
    expect(next.settings.client).toBe("Ana Pérez Martí");
    expect(next.settings.site).toBe("C/ de la Prueba 3, 46001 València");
    expect(next.projectId).toBe("proyecto-1");
    // Las partidas y el total no cambian
    expect(buildBudget(next.extract, next.settings).total).toBe(budget.total);
  });

  it("lo escrito en el presupuesto se respeta", () => {
    const budget = { ...newBudget(TEST_EXTRACT, {}, TODAY, NOW, "proyecto-2"), settings: { ...newBudget(TEST_EXTRACT, {}, TODAY, NOW).settings, client: "Comunidad de propietarios" } };
    const next = withDossierDetails(budget, details);
    expect(next.settings.client).toBe("Comunidad de propietarios");
    expect(next.settings.site).toBe(details.site);
    expect(next.projectId).toBe("proyecto-2");
  });

  it("no toca el presupuesto de otro plano ni uno a mano", () => {
    const manualBudget = manual({ id: "a-mano" });
    expect(withDossierDetails(manualBudget, details)).toBe(manualBudget);
    const other = newBudget({ ...TEST_EXTRACT, createdAt: "2026-12-01T08:00:00.000Z" }, {}, TODAY, NOW);
    expect(withDossierDetails(other, details)).toBe(other);
    expect(withDossierDetails(other, null)).toBe(other);
    // Si no hay nada que poner, es el mismo objeto
    const done = withDossierDetails(newBudget(TEST_EXTRACT, {}, TODAY, NOW), details);
    expect(withDossierDetails(done, details)).toBe(done);
  });

  it("encuentra el presupuesto de un plano", () => {
    const ofPlan = newBudget(TEST_EXTRACT, {}, TODAY, NOW);
    expect(budgetForPlan([manual({ id: "a-mano" }), ofPlan], TEST_EXTRACT.createdAt)).toBe(ofPlan);
    expect(budgetForPlan([manual({ id: "a-mano" })], TEST_EXTRACT.createdAt)).toBeUndefined();
  });

  it("solo lee datos con la forma esperada", () => {
    expect(parseBudgetDetails(JSON.stringify(details))).toEqual(details);
    expect(parseBudgetDetails(JSON.stringify({ ...details, projectId: null }))?.projectId).toBeNull();
    expect(parseBudgetDetails(JSON.stringify({ ...details, projectId: "no vale / esto" }))).toBeNull();
    expect(parseBudgetDetails(JSON.stringify({ ...details, client: "x".repeat(201) }))).toBeNull();
    expect(parseBudgetDetails("no es json")).toBeNull();
    expect(parseBudgetDetails(null)).toBeNull();
  });
});

describe("presupuestos en la cuenta", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;

  const list = (device: Device) => parseSavedBudgets(device.storage.getItem(SAVED_BUDGETS_KEY));
  const sync = (device: Device, canStore: (item: SavedBudget) => boolean = () => true) => {
    device.use();
    return syncList(savedBudgetsAdapter, { api: cloud.api, canStore });
  };

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    count += 1;
    userId = await database.createUser(`presupuestos${count}@ejemplo.es`);
    phone = createDevice();
    laptop = createDevice();
    phone.signIn(userId);
    laptop.signIn(userId);
    cloud = testCloud(database, () => storedUser()?.id ?? null);
    phone.use();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("con Pro, el presupuesto de un plano llega entero al otro dispositivo", async () => {
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
    const budget = withTotal({ ...newBudget(TEST_EXTRACT, { rcd: 90 }, TODAY, NOW), settings: settings({ client: "Cliente", prices: { rcd: 90 }, quantitiesFor: TEST_EXTRACT.createdAt, quantities: { rcd: 2 } }) });
    phone.storage.setItem(SAVED_BUDGETS_KEY, JSON.stringify([budget, newBudget(null, {}, TODAY, NOW)]));
    // El que se empezó a mano y no se tocó no sube
    expect(await sync(phone)).toMatchObject({ status: "synced", uploaded: 1, refused: [] });
    expect(await sync(laptop)).toMatchObject({ downloaded: 1 });
    expect(list(laptop)).toEqual([budget]);
    expect(buildBudget(list(laptop)[0].extract, list(laptop)[0].settings).total).toBe(budget.total);
  });

  it("sin Pro se queda en el dispositivo, salvo el de un proyecto con el expediente pagado", async () => {
    const key = "c".repeat(64);
    await cloud.api.put("proyecto", "proyecto-pagado", { name: "Pagado" }, NOW, { docKey: key });
    await database.admin("insert into public.document_uses (user_id, doc_key, source) values ($1, $2, 'pack')", [userId, key]);
    const loose = manual({ id: "suelto", updatedAt: NOW });
    const ofProject = manual({ id: "del-proyecto", projectId: "proyecto-pagado", updatedAt: LATER });
    phone.storage.setItem(SAVED_BUDGETS_KEY, JSON.stringify([loose, ofProject]));
    const outcome = await sync(phone);
    expect(outcome).toMatchObject({ status: "synced", uploaded: 1, localOnly: ["suelto"] });
    await sync(laptop, () => false);
    expect(list(laptop).map((item) => item.id)).toEqual(["del-proyecto"]);
    expect(list(phone)).toHaveLength(2);
  });
});
