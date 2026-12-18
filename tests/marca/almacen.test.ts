import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { BRAND_STORAGE_KEY, brandSnapshot, currentBrand, resetBrandStore, saveBrand, subscribeBrand, syncBrand } from "@/lib/marca/almacen";
import { emptyBrand, type Brand } from "@/lib/marca/marca";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { createDevice, testCloud, type Device, type TestCloud } from "../nube/entorno";
import { TEST_LOGO } from "./imagenes";

// La marca se guarda de verdad en la base de prueba (las mismas funciones que
// en Supabase) desde dos «aparatos» con su propio almacenamiento.

let database: TestDatabase;
let userId: string;
let otherId: string;
let phone: Device;
let laptop: Device;
let cloud: TestCloud;

const brand = (changes: Partial<Brand> = {}): Brand => ({ ...emptyBrand(), company: "Instalaciones Ejemplo, S.L.", phone: "600 000 000", ...changes });

/** Cambia de aparato: como abrir la web en él. */
function open(device: Device): void {
  device.use();
  resetBrandStore();
}

beforeAll(async () => {
  database = await createTestDatabase();
  userId = await database.createUser("marca@ejemplo.es");
  otherId = await database.createUser("otra@ejemplo.es");
}, 120_000);

beforeEach(async () => {
  await database.admin("delete from public.user_docs");
  phone = createDevice();
  laptop = createDevice();
  phone.signIn(userId);
  laptop.signIn(userId);
  cloud = testCloud(database, () => storedUser()?.id ?? null);
  open(phone);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("marca guardada en la cuenta", () => {
  it("se guarda en el aparato al momento y en la cuenta después", async () => {
    expect(saveBrand(brand({ logo: { ...TEST_LOGO } }), cloud.api)).toBe(true);
    // Al momento, sin esperar a la cuenta
    expect(brandSnapshot().brand?.company).toBe("Instalaciones Ejemplo, S.L.");
    expect(brandSnapshot().status).toBe("saving");
    expect(currentBrand()?.logo?.width).toBe(300);
    await syncBrand(cloud.api);
    expect(brandSnapshot().status).toBe("saved");
    const rows = await database.admin<{ data: Brand }>("select data from public.user_docs where kind = 'marca'");
    expect(rows).toHaveLength(1);
    expect(rows[0].data.company).toBe("Instalaciones Ejemplo, S.L.");
    expect(rows[0].data.logo?.src).toBe(TEST_LOGO.src);
  });

  it("aparece sola en otro aparato de la misma cuenta", async () => {
    saveBrand(brand(), cloud.api);
    await syncBrand(cloud.api);

    open(laptop);
    expect(currentBrand()).toBeNull();
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand?.company).toBe("Instalaciones Ejemplo, S.L.");
    expect(brandSnapshot().checked).toBe(true);
    expect(currentBrand()?.phone).toBe("600 000 000");
  });

  it("entre dos aparatos gana el último cambio", async () => {
    saveBrand(brand(), cloud.api);
    await syncBrand(cloud.api);
    open(laptop);
    await syncBrand(cloud.api);
    await new Promise((resolve) => setTimeout(resolve, 5));
    saveBrand({ ...brandSnapshot().brand!, phone: "961 111 111" }, cloud.api);
    await syncBrand(cloud.api);

    open(phone);
    expect(currentBrand()?.phone).toBe("600 000 000");
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand?.phone).toBe("961 111 111");
  });

  it("sin conexión queda guardada en el aparato y sube al volver", async () => {
    cloud.setOnline(false);
    saveBrand(brand(), cloud.api);
    await syncBrand(cloud.api);
    expect(brandSnapshot().status).toBe("offline");
    expect(brandSnapshot().brand?.company).toBe("Instalaciones Ejemplo, S.L.");
    expect(await database.admin("select 1 from public.user_docs")).toHaveLength(0);

    // Se cierra y se vuelve a abrir la web, ya con cobertura
    cloud.setOnline(true);
    open(phone);
    await syncBrand(cloud.api);
    expect(brandSnapshot().status).toBe("saved");
    expect(await database.admin("select 1 from public.user_docs where kind = 'marca'")).toHaveLength(1);
  });

  it("un cambio hecho sin conexión no pisa otro más nuevo de la cuenta", async () => {
    saveBrand(brand({ phone: "viejo" }), cloud.api);
    await syncBrand(cloud.api);
    open(laptop);
    await syncBrand(cloud.api);

    // El móvil cambia algo sin cobertura; después, el portátil guarda otra cosa
    open(phone);
    cloud.setOnline(false);
    saveBrand({ ...brandSnapshot().brand!, phone: "del móvil, sin cobertura" }, cloud.api);
    await syncBrand(cloud.api);
    cloud.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    open(laptop);
    saveBrand({ ...currentBrand()!, phone: "del portátil, más nuevo" }, cloud.api);
    await syncBrand(cloud.api);

    open(phone);
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand?.phone).toBe("del portátil, más nuevo");
    const rows = await database.admin<{ data: Brand }>("select data from public.user_docs where kind = 'marca'");
    expect(rows[0].data.phone).toBe("del portátil, más nuevo");
  });

  it("no enseña ni sube la marca de otra cuenta que usó este aparato", async () => {
    saveBrand(brand(), cloud.api);
    await syncBrand(cloud.api);

    phone.signIn(otherId, "otra@ejemplo.es");
    open(phone);
    expect(currentBrand()).toBeNull();
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand).toBeNull();
    const rows = await database.admin<{ user_id: string }>("select user_id from public.user_docs where kind = 'marca'");
    expect(rows.map((row) => row.user_id)).toEqual([userId]);

    // La otra cuenta guarda la suya: cada una tiene la suya
    saveBrand(brand({ company: "Otra empresa" }), cloud.api);
    await syncBrand(cloud.api);
    expect(await database.admin("select 1 from public.user_docs where kind = 'marca'")).toHaveLength(2);
    phone.signIn(userId);
    open(phone);
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand?.company).toBe("Instalaciones Ejemplo, S.L.");
  });

  it("un invitado no guarda nada", async () => {
    phone.signOut();
    open(phone);
    expect(saveBrand(brand(), cloud.api)).toBe(false);
    await syncBrand(cloud.api);
    expect(brandSnapshot().brand).toBeNull();
    expect(phone.storage.getItem(BRAND_STORAGE_KEY)).toBeNull();
    expect(await database.admin("select 1 from public.user_docs")).toHaveLength(0);
  });

  it("si el aparato está lleno lo dice, pero la cuenta lo guarda igual", async () => {
    phone.storage.full = true;
    expect(saveBrand(brand(), cloud.api)).toBe(false);
    expect(brandSnapshot().brand?.company).toBe("Instalaciones Ejemplo, S.L.");
    await syncBrand(cloud.api);
    expect(brandSnapshot().status).toBe("saved");
    expect(await database.admin("select 1 from public.user_docs where kind = 'marca'")).toHaveLength(1);
    expect(phone.storage.getItem(BRAND_STORAGE_KEY)).toBeNull();
  });

  it("avisa a quien está mirando cuando cambia", async () => {
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeBrand(() => seen.push(brandSnapshot().brand?.company ?? null));
    saveBrand(brand(), cloud.api);
    await syncBrand(cloud.api);
    unsubscribe();
    expect(seen).toContain("Instalaciones Ejemplo, S.L.");
  });
});
