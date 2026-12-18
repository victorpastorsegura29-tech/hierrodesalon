import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { BUDGET_STORAGE_KEY, DEFAULT_BUDGET_SETTINGS } from "@/lib/presupuesto/presupuesto";
import { emptyCatalog, type CatalogData, type OwnArticle } from "@/lib/presupuesto/catalogo";
import { mergePrices, parsePrices, readTariff, readTariffData, saveTariff, saveTariffData, syncTariff, TARIFF_EVENT, TARIFF_STORAGE_KEY } from "@/lib/presupuesto/tarifa";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";

describe("precios propios", () => {
  it("solo valen los precios que son números de cero para arriba", () => {
    expect(parsePrices({ rcd: 90, "cable:2.5": 0.5, gratis: 0, mal: -1, texto: "9", nada: null, infinito: Number.POSITIVE_INFINITY })).toEqual({ rcd: 90, "cable:2.5": 0.5, gratis: 0 });
    expect(parsePrices(null)).toEqual({});
    expect(parsePrices([1, 2])).toEqual({});
    expect(parsePrices("texto")).toEqual({});
    expect(Object.keys(parsePrices(Object.fromEntries(Array.from({ length: 800 }, (_, index) => [`p${index}`, 1]))))).toHaveLength(500);
  });

  it("al juntar dos tarifas manda la más nueva y no se pierde lo que solo tenía la otra", () => {
    expect(mergePrices({ rcd: 80, "mech-light": 4 }, { rcd: 95, "mech-switch": 9 })).toEqual({ rcd: 95, "mech-light": 4, "mech-switch": 9 });
  });
});

describe("precios propios en el dispositivo y en la cuenta", () => {
  let database: TestDatabase;
  let phone: Device;
  let laptop: Device;
  let cloud: TestCloud;
  let userId: string;
  let count = 0;

  const sync = (device: Device, options: { canStore?: boolean; adopt?: boolean } = {}) => {
    device.use();
    return syncTariff({ api: cloud.api, canStore: options.canStore ?? true, adopt: options.adopt });
  };
  const tariffOf = (device: Device) => {
    device.use();
    return readTariff();
  };
  const set = (device: Device, prices: Record<string, number>) => {
    device.use();
    saveTariff(prices);
  };
  const rows = (id = userId) => database.admin<{ data: { prices: Record<string, number> } }>("select data from public.user_docs where user_id = $1 and kind = 'tarifa'", [id]);

  beforeAll(async () => {
    database = await createTestDatabase();
  }, 120_000);

  beforeEach(async () => {
    count += 1;
    userId = await database.createUser(`tarifa${count}@ejemplo.es`);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [userId]);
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

  it("los precios que había con el presupuesto de antes pasan a ser la tarifa", () => {
    phone.storage.setItem(BUDGET_STORAGE_KEY, JSON.stringify({ ...DEFAULT_BUDGET_SETTINGS, prices: { rcd: 90 }, client: "Cliente" }));
    expect(tariffOf(phone)).toEqual({ rcd: 90 });
    // Y ya queda guardada como tarifa: aunque los ajustes viejos cambien, no se vuelve a mirar ahí
    phone.storage.setItem(BUDGET_STORAGE_KEY, JSON.stringify({ ...DEFAULT_BUDGET_SETTINGS, prices: { rcd: 5 } }));
    expect(tariffOf(phone)).toEqual({ rcd: 90 });
    expect(tariffOf(laptop)).toEqual({});
  });

  it("sin entrar en la cuenta se queda en el dispositivo", async () => {
    phone.signOut();
    set(phone, { rcd: 90 });
    expect(await sync(phone)).toEqual({ status: "guest", changed: false });
    expect(cloud.calls).toEqual([]);
    expect(tariffOf(phone)).toEqual({ rcd: 90 });
  });

  it("con Pro, los precios puestos en el móvil aparecen en el portátil", async () => {
    set(phone, { rcd: 90, "mech-light": 4 });
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect((await rows())[0].data.prices).toEqual({ rcd: 90, "mech-light": 4 });

    laptop.use();
    let heard = 0;
    window.addEventListener(TARIFF_EVENT, () => (heard += 1));
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    expect(heard).toBe(1);
    expect(tariffOf(laptop)).toEqual({ rcd: 90, "mech-light": 4 });

    // Otra vuelta sin cambios: solo se pregunta, no se baja ni se sube nada
    cloud.calls.length = 0;
    expect(await sync(laptop)).toEqual({ status: "synced", changed: false });
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect(cloud.calls).toEqual(["docs_manifest", "docs_manifest"]);
  });

  it("un cambio posterior llega al otro dispositivo, también quitar un precio", async () => {
    set(phone, { rcd: 90, "mech-light": 4 });
    await sync(phone);
    await sync(laptop);
    set(laptop, { rcd: 95 });
    await sync(laptop);
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect(tariffOf(phone)).toEqual({ rcd: 95 });
    // Volver a los precios de partida (tarifa vacía) también se guarda en la cuenta
    set(phone, {});
    await sync(phone);
    await sync(laptop);
    expect(tariffOf(laptop)).toEqual({});
    expect((await rows())[0].data.prices).toEqual({});
  });

  it("si se cambian precios en los dos a la vez, se juntan", async () => {
    set(phone, { rcd: 90 });
    await sync(phone);
    await sync(laptop);

    set(phone, { rcd: 90, "mech-light": 4 });
    set(laptop, { rcd: 99, "mech-switch": 9 });
    await sync(phone);
    // El portátil se entera de que hay otra versión, la junta con la suya y sube el resultado
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    const merged = tariffOf(laptop);
    expect(merged).toMatchObject({ "mech-light": 4, "mech-switch": 9 });
    expect([90, 99]).toContain(merged.rcd);
    expect((await rows())[0].data.prices).toEqual(merged);
    await sync(phone);
    expect(tariffOf(phone)).toEqual(merged);
  });

  it("una tarifa vacía que nunca estuvo en la cuenta no se sube", async () => {
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect(await rows()).toEqual([]);
    expect(cloud.calls).toEqual(["docs_manifest"]);
  });

  it("sin Pro no se sube, pero lo que ya había en la cuenta se sigue pudiendo traer", async () => {
    set(phone, { rcd: 90 });
    await sync(phone);
    await database.admin("update public.profiles set plan = 'free' where id = $1", [userId]);

    expect(await sync(laptop, { canStore: false })).toEqual({ status: "synced", changed: true });
    expect(tariffOf(laptop)).toEqual({ rcd: 90 });
    set(laptop, { rcd: 120 });
    cloud.calls.length = 0;
    expect(await sync(laptop, { canStore: false })).toEqual({ status: "local", changed: false });
    expect(cloud.calls).toEqual(["docs_manifest"]);
    // Y aunque la web lo intentara, la base no la deja
    expect(await sync(laptop, { canStore: true })).toEqual({ status: "local", changed: false });
    expect((await rows())[0].data.prices).toEqual({ rcd: 90 });
    expect(tariffOf(laptop)).toEqual({ rcd: 120 });
  });

  it("sin conexión no se pierde y se sube al volver", async () => {
    set(phone, { rcd: 90 });
    cloud.setOnline(false);
    expect(await sync(phone)).toEqual({ status: "offline", changed: false });
    cloud.setOnline(true);
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect((await rows())[0].data.prices).toEqual({ rcd: 90 });
  });

  it("la tarifa de otra cuenta no se mezcla sola", async () => {
    set(phone, { rcd: 90 });
    await sync(phone);
    const other = await database.createUser(`otra-tarifa${count}@ejemplo.es`);
    await database.admin("update public.profiles set plan = 'pro' where id = $1", [other]);
    phone.signOut();
    phone.signIn(other);
    expect(await sync(phone)).toEqual({ status: "other-account", changed: false });
    expect(await rows(other)).toEqual([]);
    expect(await sync(phone, { adopt: true })).toEqual({ status: "synced", changed: false });
    expect((await rows(other))[0].data.prices).toEqual({ rcd: 90 });
  });

  it("un precio cambiado mientras se habla con la cuenta no se pierde", async () => {
    set(phone, { rcd: 90 });
    const slow = {
      ...cloud.api,
      put: async (...args: Parameters<typeof cloud.api.put>) => {
        const result = await cloud.api.put(...args);
        saveTariff({ rcd: 90, "mech-light": 4 });
        return result;
      },
    };
    phone.use();
    await syncTariff({ api: slow, canStore: true });
    expect(tariffOf(phone)).toEqual({ rcd: 90, "mech-light": 4 });
    expect((await rows())[0].data.prices).toEqual({ rcd: 90 });
    await sync(phone);
    expect((await rows())[0].data.prices).toEqual({ rcd: 90, "mech-light": 4 });
  });

  const article = (id: string, changes: Partial<OwnArticle> = {}): OwnArticle => ({
    id,
    family: "mechanism",
    description: `Artículo ${id}`,
    unit: "ud",
    code: id.toUpperCase(),
    cost: 2,
    price: null,
    source: "Almacén",
    updatedAt: new Date().toISOString(),
    ...changes,
  });
  const setCatalog = (device: Device, catalog: Partial<CatalogData>, prices?: Record<string, number>) => {
    device.use();
    const current = readTariffData();
    saveTariffData({ prices: prices ?? current.prices, catalog: { ...current.catalog, ...catalog } });
  };
  const catalogOf = (device: Device) => {
    device.use();
    return readTariffData().catalog;
  };

  it("el catálogo (margen, compras y artículos propios) llega al otro dispositivo", async () => {
    setCatalog(phone, { marginPercent: 30, costs: { "cable:2.5": 0.25 }, items: [article("own-a")] });
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect(await sync(laptop)).toEqual({ status: "synced", changed: true });
    expect(catalogOf(laptop)).toMatchObject({ marginPercent: 30, costs: { "cable:2.5": 0.25 } });
    expect(catalogOf(laptop).items.map((item) => item.id)).toEqual(["own-a"]);
  });

  it("un artículo borrado en un dispositivo no vuelve aunque el otro cambie cosas a la vez", async () => {
    setCatalog(phone, { items: [article("own-a"), article("own-b")] });
    await sync(phone);
    await sync(laptop);
    // El móvil borra own-b; el portátil, sin enterarse, cambia el margen
    const removedAt = new Date(Date.now() + 1000).toISOString();
    setCatalog(phone, { items: catalogOf(phone).items.filter((item) => item.id !== "own-b"), removed: { "own-b": removedAt } });
    // (el cambio del portátil es un poco después: el margen es el de la versión más nueva)
    await new Promise((resolve) => setTimeout(resolve, 5));
    setCatalog(laptop, { marginPercent: 25 });
    await sync(phone);
    await sync(laptop);
    await sync(phone);
    for (const device of [phone, laptop]) {
      expect(catalogOf(device).items.map((item) => item.id)).toEqual(["own-a"]);
      expect(catalogOf(device).marginPercent).toBe(25);
    }
  });

  it("si una versión anterior de la web guarda solo los precios, el catálogo no se pierde y se vuelve a subir", async () => {
    setCatalog(phone, { marginPercent: 30, items: [article("own-a")] }, { rcd: 90 });
    await sync(phone);
    // Otro dispositivo con la web antigua guarda la tarifa sin catálogo
    const at = new Date(Date.now() + 5000).toISOString();
    phone.use();
    await cloud.api.put("tarifa", "tarifa", { prices: { rcd: 95 }, updatedAt: at }, at);
    expect(await sync(phone)).toEqual({ status: "synced", changed: true });
    expect(readTariffData()).toMatchObject({ prices: { rcd: 95 }, catalog: { marginPercent: 30 } });
    const [row] = await database.admin<{ data: { prices: Record<string, number>; catalog: CatalogData } }>("select data from public.user_docs where user_id = $1 and kind = 'tarifa'", [userId]);
    expect(row.data.prices).toEqual({ rcd: 95 });
    expect(row.data.catalog.items.map((item) => item.id)).toEqual(["own-a"]);
  });

  it("un catálogo que no cabe en la cuenta se queda en el dispositivo y lo dice", async () => {
    const long = "x".repeat(150);
    setCatalog(phone, { items: Array.from({ length: 300 }, (_, index) => article(`own-${index}`, { description: `${long} ${index}`, code: long.slice(0, 40), source: long.slice(0, 60) })) });
    expect(catalogOf(phone).items).toHaveLength(300);
    expect(await sync(phone)).toEqual({ status: "too-big", changed: false });
    expect(await rows()).toEqual([]);
    expect(catalogOf(phone).items).toHaveLength(300);
  });

  it("un catálogo vacío no cuenta como algo que guardar", async () => {
    setCatalog(phone, emptyCatalog());
    expect(await sync(phone)).toEqual({ status: "synced", changed: false });
    expect(await rows()).toEqual([]);
  });

  it("si lo guardado en el dispositivo está roto, empieza de cero sin fallar", () => {
    phone.storage.setItem(TARIFF_STORAGE_KEY, "{roto");
    expect(tariffOf(phone)).toEqual({});
  });
});
