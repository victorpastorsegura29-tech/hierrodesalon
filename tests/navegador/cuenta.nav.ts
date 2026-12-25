// La cuenta en un navegador de verdad: lo que se guarda en ella y cómo llega
// de un dispositivo a otro. Uso (con la web en marcha):
//   NAV_URL=http://localhost:3111 npx vitest run --config vitest.navegador.config.mts
// Con NAV_CAPTURAS=/carpeta guarda capturas de las pantallas.

import { mkdirSync } from "node:fs";
import type { Browser, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { addDays, addYears, todayIso } from "@/lib/agenda/fechas";
import type { AgendaData } from "@/lib/agenda/tipos";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { createTestDatabase, type TestDatabase } from "../base/base";
import { fakeSupabase, launchBrowser, NAV_URL, openDevice, type Device, type FakeSupabase, type TestUser } from "./entorno";

const SHOTS = process.env.NAV_CAPTURAS ?? "";
/** Margen para que la web hable con la cuenta (espera 2,5 s tras el último cambio). */
const SOON = { timeout: 20_000 };

/** Con el expediente vacío, la lista de datos que faltan sale plegada. */
async function goToHolder(page: Page) {
  const list = page.getByRole("button", { name: /^Ver los \d+ datos que faltan$/ });
  const target = page.getByRole("button", { name: "Nombre del titular", exact: true }).first();
  await list.or(target).first().waitFor();
  if (await list.isVisible()) await list.click();
  await target.click();
}

describe.skipIf(!NAV_URL)("la cuenta en el navegador", () => {
  let database: TestDatabase;
  let browser: Browser;
  let supabase: FakeSupabase;
  const users: TestUser[] = [];
  const open: Device[] = [];
  let count = 0;

  const newUser = async (plan: "free" | "pro" | "proPlanos"): Promise<TestUser> => {
    count += 1;
    const email = `navegador${count}@ejemplo.es`;
    const id = await database.createUser(email);
    if (plan !== "free") await database.admin("update public.profiles set plan = $1 where id = $2", [plan, id]);
    const user = { id, email };
    users.push(user);
    return user;
  };
  const device = async (user: TestUser | null, size: { width?: number; height?: number; mobile?: boolean } = {}): Promise<Device> => {
    const opened = await openDevice(browser, supabase, { user, ...size });
    open.push(opened);
    return opened;
  };
  const docs = <T = unknown>(user: TestUser, kind: string) =>
    database.admin<{ id: string; data: T; project_id: string | null }>("select id, data, project_id from public.user_docs where user_id = $1 and kind = $2 and not deleted order by id", [user.id, kind]);
  const shot = async (target: Device, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await target.page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    browser = await launchBrowser();
    supabase = fakeSupabase(database, () => users);
  });

  afterEach(async () => {
    supabase.setOnline(true);
    for (const opened of open.splice(0)) await opened.close();
  });

  afterAll(async () => {
    await browser?.close();
  });

  it("UX18: el indicador local espera a la escritura y se oculta si falla", async () => {
    const guest = await device(null, { width: 320, height: 844, mobile: true });
    const { page } = guest;
    const saved = page.getByText("Guardado en este dispositivo", { exact: true });
    for (const [path, label] of [
      ["/partes", "Cliente"],
      ["/acta-pruebas", "Obra o titular"],
      ["/presupuesto", "Cliente"],
      ["/documentos", "Apellidos y nombre o razón social"],
    ]) {
      await guest.open(path);
      if (path === "/documentos") await goToHolder(page);
      const field = page.getByLabel(label, { exact: true }).first();
      await field.fill("Obra de prueba");
      await saved.waitFor({ timeout: 8000 });
      // Se ve, pero no se lee en voz alta con cada cambio
      expect(await page.getByRole("status").filter({ hasText: "en este dispositivo" }).count()).toBe(0);
      expect(await guest.overflow()).toBeLessThanOrEqual(0);
    }
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "instalacalc:documentos:borrador:v1") throw new DOMException("Prueba", "QuotaExceededError");
        return original.call(this, key, value);
      };
    });
    await page.getByLabel("Apellidos y nombre o razón social", { exact: true }).first().fill("Cambio pendiente");
    await page.getByText(/No se ha guardado el último cambio/).waitFor({ timeout: 8000 });
    expect(await saved.count()).toBe(0);
    await guest.open("/cuadro");
    await saved.waitFor({ timeout: 8000 });
    // En los partes, un fallo al guardar sí se anuncia
    await guest.open("/partes");
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Prueba", "QuotaExceededError");
      };
    });
    await page.getByLabel("Cliente", { exact: true }).first().fill("Sin sitio");
    await page.getByRole("alert").filter({ hasText: "No queda sitio en este dispositivo" }).waitFor({ timeout: 8000 });
    expect(await saved.count()).toBe(0);
    expect(guest.errors).toEqual([]);
  });

  it("UX18: un parte sin cobertura queda local hasta que la cuenta confirma la sincronización", async () => {
    const user = await newUser("pro");
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    await phone.open("/partes");
    supabase.setOnline(false);
    await phone.page.getByLabel("Cliente", { exact: true }).fill("Cambio sin cobertura");
    await phone.page.getByText(/Sincronizando con tu cuenta/).waitFor({ timeout: 8000 });
    await phone.page.getByText(/Sincronización pendiente/).waitFor({ timeout: 20000 });
    expect(await docs(user, "parte")).toEqual([]);
    const confirmed = phone.page.getByText("Este parte está guardado en tu cuenta");
    expect(await confirmed.count()).toBe(0);
    supabase.setOnline(true);
    await phone.resync();
    await confirmed.waitFor({ timeout: 20000 });
    expect((await docs<{ client: string }>(user, "parte"))[0]?.data.client).toBe("Cambio sin cobertura");
  });

  it("invitado: la agenda se queda en el dispositivo y no se habla con ninguna cuenta", async () => {
    const guest = await device(null);
    supabase.calls.length = 0;
    await guest.open("/agenda");
    await expect.poll(() => guest.page.getByText("La agenda se guarda solo en este dispositivo.").isVisible(), SOON).toBe(true);
    await expect.poll(() => guest.page.getByLabel("Recibir también los avisos por correo").isDisabled()).toBe(true);
    expect(await guest.page.getByText("Entra en tu cuenta con Pro para activarlos.").isVisible()).toBe(true);
    await guest.page.getByRole("button", { name: "Ver un ejemplo" }).click();
    await guest.page.waitForTimeout(3500);
    expect(supabase.calls).toEqual([]);
    expect(guest.errors).toEqual([]);
  });

  it("Pro: la agenda es la misma en dos dispositivos y los avisos por correo se apuntan en la cuenta", async () => {
    const user = await newUser("pro");
    const laptop = await device(user);
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    const today = todayIso();

    // En el ordenador: cliente con una instalación cuya inspección vence en 20 días
    await laptop.open("/agenda");
    await laptop.page.getByRole("button", { name: "Añadir el primer cliente" }).click();
    await laptop.page.getByLabel("Nombre o empresa").fill("Bar La Esquina");
    await laptop.page.getByLabel("Teléfono").fill("600000001");
    await laptop.page.getByRole("button", { name: "Guardar" }).click();
    const detail = laptop.page.getByRole("dialog", { name: "Bar La Esquina" });
    await detail.getByRole("button", { name: "Añadir" }).click();
    const form = laptop.page.getByRole("dialog", { name: "Nueva instalación" });
    await form.getByLabel("Dirección o nombre").fill("Calle Mayor, 4");
    await form.getByLabel("Tipo de instalación").selectOption("publica-concurrencia");
    await form.getByLabel("Potencia instalada (kW)").fill("20");
    await form.getByLabel("Fecha del certificado").fill(addYears(addDays(today, 20), -5));
    await form.getByRole("button", { name: "Guardar" }).click();
    await laptop.page.keyboard.press("Escape");
    await expect.poll(() => laptop.page.getByText("La agenda está guardada en tu cuenta").isVisible(), SOON).toBe(true);
    const [saved] = await docs<AgendaData>(user, "agenda");
    expect(saved.data.clients.map((client) => client.name)).toEqual(["Bar La Esquina"]);
    expect(saved.data.installations.map((installation) => installation.address)).toEqual(["Calle Mayor, 4"]);
    await shot(laptop, "agenda-ordenador-guardada");

    // En el móvil aparece sola, y allí se apunta una cita
    await phone.open("/agenda");
    await expect.poll(() => phone.page.getByText("Vence la inspección periódica").first().isVisible(), SOON).toBe(true);
    await phone.page.getByRole("button", { name: "Nueva cita" }).click();
    const appointment = phone.page.getByRole("dialog", { name: "Nueva cita" });
    await appointment.getByLabel("Qué hay que hacer").fill("Revisar el cuadro del bar");
    await appointment.getByRole("button", { name: "Guardar" }).click();
    await expect.poll(async () => (await docs<AgendaData>(user, "agenda"))[0].data.appointments.length, SOON).toBe(1);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "agenda-movil");

    // De vuelta en el ordenador, la cita del móvil está sin recargar
    await laptop.resync();
    await expect.poll(() => laptop.page.getByText("Revisar el cuadro del bar").first().isVisible(), SOON).toBe(true);

    // Avisos por correo: se activan en el ordenador y quedan apuntados con su fecha
    const toggle = laptop.page.getByLabel("Recibir también los avisos por correo");
    expect(await toggle.isDisabled()).toBe(false);
    await toggle.check({ force: true });
    await expect.poll(() => laptop.page.getByText(`Te escribimos a ${user.email}`).isVisible()).toBe(true);
    const reminders = () => database.admin<{ key: string; send_on: string; title: string }>("select key, send_on::text, title from public.reminders where user_id = $1 and sent_at is null order by send_on", [user.id]);
    await expect.poll(async () => (await reminders()).length, SOON).toBe(2);
    const due = addDays(today, 20);
    expect(await reminders()).toEqual([
      { key: expect.stringMatching(new RegExp(`^insp:.+:${due}:1$`)), send_on: today, title: "Inspección periódica: Bar La Esquina" },
      { key: expect.stringMatching(new RegExp(`^insp:.+:${due}:2$`)), send_on: addDays(due, -15), title: "Inspección periódica: Bar La Esquina" },
    ]);
    await shot(laptop, "agenda-avisos-activados");

    // En el móvil la casilla aparece marcada; al quitarla allí, se borran de la cuenta
    await phone.resync();
    const phoneToggle = phone.page.getByLabel("Recibir también los avisos por correo");
    await expect.poll(() => phoneToggle.isChecked(), SOON).toBe(true);
    await phoneToggle.uncheck({ force: true });
    await expect.poll(async () => (await reminders()).length, SOON).toBe(0);

    expect(laptop.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
  });

  it("Pro sin cobertura: se apunta igual y sube al volver la conexión", async () => {
    const user = await newUser("pro");
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    await phone.open("/agenda");
    await expect.poll(() => phone.page.getByText("Tu agenda está vacía").isVisible(), SOON).toBe(true);
    supabase.setOnline(false);
    await phone.page.getByRole("button", { name: "Añadir el primer cliente" }).click();
    await phone.page.getByLabel("Nombre o empresa").fill("Apuntado sin cobertura");
    await phone.page.getByRole("button", { name: "Guardar" }).click();
    await phone.page.keyboard.press("Escape");
    await expect.poll(() => phone.page.getByText(/Sin conexión: los cambios quedan guardados en este dispositivo/).isVisible(), SOON).toBe(true);
    expect(await docs(user, "agenda")).toEqual([]);
    supabase.setOnline(true);
    await phone.resync();
    await expect.poll(async () => (await docs<AgendaData>(user, "agenda"))[0]?.data.clients[0]?.name, SOON).toBe("Apuntado sin cobertura");
    await expect.poll(() => phone.page.getByText("La agenda está guardada en tu cuenta").isVisible(), SOON).toBe(true);
    expect(phone.errors).toEqual([]);
  });

  it("Gratis: la agenda, las actas, los partes y los presupuestos se quedan en el dispositivo", async () => {
    const user = await newUser("free");
    const phone = await device(user, { width: 390, height: 844, mobile: true });

    await phone.open("/agenda");
    await expect.poll(() => phone.page.getByText("Con tu plan, la agenda se guarda solo en este dispositivo.").isVisible(), SOON).toBe(true);
    expect(await phone.page.getByLabel("Recibir también los avisos por correo").isDisabled()).toBe(true);
    await phone.page.getByRole("button", { name: "Añadir el primer cliente" }).click();
    await phone.page.getByLabel("Nombre o empresa").fill("Cliente del plan Gratis");
    await phone.page.getByRole("button", { name: "Guardar" }).click();
    await phone.page.keyboard.press("Escape");
    await shot(phone, "agenda-gratis");

    await phone.open("/acta-pruebas");
    await phone.page.getByLabel("Obra o titular").fill("Acta del plan Gratis");
    await expect.poll(() => phone.page.getByText(/Esta acta está guardada en este dispositivo\. Con Pro/).isVisible(), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);

    await phone.open("/partes");
    await phone.page.getByLabel("Cliente", { exact: true }).fill("Parte del plan Gratis");
    await expect.poll(() => phone.page.getByText(/Este parte está guardado en este dispositivo\. Con Pro/).isVisible(), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);

    await phone.open("/presupuesto");
    await phone.page.getByRole("button", { name: "Añadir partida" }).click();
    await phone.page.getByLabel("Descripción").fill("Punto de luz");
    await expect.poll(() => phone.page.getByText(/Este presupuesto está guardado en este dispositivo\. Con Pro/).isVisible(), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "presupuesto-gratis");

    await phone.page.waitForTimeout(4000);
    for (const kind of ["agenda", "acta", "parte", "presupuesto", "tarifa"]) expect(await docs(user, kind), kind).toEqual([]);
    // Y siguen ahí al recargar
    await phone.open("/agenda");
    await phone.page.getByRole("tab", { name: /Clientes/ }).click();
    expect(await phone.page.getByRole("button", { name: /Cliente del plan Gratis/ }).isVisible()).toBe(true);
    expect(phone.errors).toEqual([]);
  });

  it("Pro: actas, partes y presupuestos hechos en un dispositivo aparecen en el otro", async () => {
    const user = await newUser("pro");
    const laptop = await device(user);
    const phone = await device(user, { width: 390, height: 844, mobile: true });

    await laptop.open("/acta-pruebas");
    await laptop.page.getByLabel("Obra o titular").fill("Local de Ana");
    await expect.poll(() => laptop.page.getByText("Esta acta está guardada en tu cuenta").isVisible(), SOON).toBe(true);
    expect((await docs<{ title: string }>(user, "acta")).map((row) => row.data.title)).toEqual(["Local de Ana"]);

    await laptop.open("/partes");
    await laptop.page.getByLabel("Cliente", { exact: true }).fill("Marta Ruiz");
    await expect.poll(() => laptop.page.getByText("Este parte está guardado en tu cuenta").isVisible(), SOON).toBe(true);
    expect((await docs<{ client: string }>(user, "parte")).map((row) => row.data.client)).toEqual(["Marta Ruiz"]);

    await laptop.open("/presupuesto");
    await laptop.page.getByRole("button", { name: "Añadir partida" }).click();
    await laptop.page.getByLabel("Descripción").fill("Punto de luz");
    await laptop.page.getByLabel("Cantidad (ud)").fill("4");
    await laptop.page.getByLabel("Cantidad (ud)").blur();
    await laptop.page.getByLabel("Precio").fill("35");
    await laptop.page.getByLabel("Precio").blur();
    await laptop.page.getByLabel("Cliente", { exact: true }).fill("Comunidad Calle del Sol");
    await expect.poll(() => laptop.page.getByText("Este presupuesto está guardado en tu cuenta").isVisible(), SOON).toBe(true);
    await expect.poll(async () => (await docs<{ total: number }>(user, "presupuesto")).map((row) => row.data.total), SOON).toEqual([169.4]);
    await shot(laptop, "presupuesto-pro");

    // En el móvil están los tres
    const listed = (label: string, text: string) => async () => (await phone.page.getByLabel(label).locator("option").allInnerTexts()).some((option) => option.includes(text));
    await phone.open("/acta-pruebas");
    await expect.poll(listed("Actas guardadas", "Local de Ana"), SOON).toBe(true);
    // Al elegirla se abre con sus datos
    await phone.page.getByLabel("Actas guardadas").selectOption({ label: (await phone.page.getByLabel("Actas guardadas").locator("option").allInnerTexts()).find((option) => option.includes("Local de Ana")) ?? "" });
    expect(await phone.page.getByLabel("Obra o titular").inputValue()).toBe("Local de Ana");
    await expect.poll(() => phone.page.getByText("Esta acta está guardada en tu cuenta").isVisible(), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "acta-movil");
    await phone.open("/partes");
    await expect.poll(listed("Partes guardados", "Marta Ruiz"), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await phone.open("/presupuesto");
    await expect.poll(listed("Presupuestos guardados", "Comunidad Calle del Sol"), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "presupuesto-movil");

    expect(laptop.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
  });

  it("los datos de la empresa se guardan una vez y salen en el otro dispositivo", async () => {
    const user = await newUser("free");
    const laptop = await device(user);
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    await laptop.open("/cuenta");
    await laptop.page.getByLabel("Empresa instaladora", { exact: true }).fill("Instalaciones Pastor");
    await expect.poll(() => laptop.page.getByText("Guardado en tu cuenta.").isVisible(), SOON).toBe(true);
    expect((await docs<{ company: string }>(user, "marca")).map((row) => row.data.company)).toEqual(["Instalaciones Pastor"]);
    await shot(laptop, "cuenta-empresa");

    await phone.open("/cuenta");
    await expect.poll(() => phone.page.getByLabel("Empresa instaladora", { exact: true }).inputValue(), SOON).toBe("Instalaciones Pastor");
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "cuenta-movil");
    expect(laptop.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
  });

  async function enter(target: Device, user: TestUser, register = false) {
    const form = target.page.locator("form").filter({ has: target.page.locator('input[type="email"]') }).first();
    await form.getByLabel("Correo", { exact: true }).fill(user.email);
    await form.locator('input[type="password"]').fill("Ejemplo-local-123");
    if (register) await form.getByRole("checkbox").check();
    await form.locator('button[type="submit"]').click();
  }

  it("C07: la vuelta no confirma el pago ni confunde créditos previos con la compra", async () => {
    const user = await newUser("free");
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    const { page } = phone;
    await database.admin("update public.profiles set document_credits = 2 where id = $1", [user.id]);
    await phone.open("/cuenta?pago=ok");
    const balance = page.locator("dl > div").filter({ hasText: "Documentos sueltos disponibles" }).locator("dd");
    await expect.poll(() => balance.innerText()).toBe("2");
    expect(await page.getByText(/Pago hecho/).count()).toBe(0);
    await database.admin("update public.profiles set document_credits = 5 where id = $1", [user.id]);
    await page.getByRole("button", { name: "Actualizar cuenta" }).click();
    await expect.poll(() => balance.innerText()).toBe("5");
    expect(await page.getByText(/Pago hecho/).count()).toBe(0);
    expect(phone.errors).toEqual([]);
  });

  it("C08: diferencia la salida de la compra de una renovación impagada", async () => {
    const user = await newUser("pro");
    await database.admin("update public.profiles set plan_status = 'past_due', stripe_customer_id = 'cus_test', plan_period_end = now() where id = $1", [user.id]);
    const laptop = await device(user);
    const { page } = laptop;
    await laptop.open("/precios?pago=cancelado");
    await page.getByText("Has salido del proceso de compra.").waitFor();
    expect(await page.getByRole("link", { name: "Volver a elegir plan o documentos" }).getAttribute("href")).toBe("#planes");
    await page.getByRole("link", { name: "Revisar mi cuenta" }).click();
    await page.getByText(/Renovación pendiente de pago/).waitFor();
    expect(await page.getByText("Próxima renovación").count()).toBe(0);
    await page.getByRole("link", { name: "Ir a mis recibos" }).click();
    await page.waitForURL("**/cuenta#gestion-pago");
    expect(await page.locator("button#gestion-pago").innerText()).toContain("Gestionar mi plan y recibos");
    await laptop.open("/precios");
    expect(await page.getByText("Has salido del proceso de compra.").count()).toBe(0);
    expect(laptop.errors).toEqual([]);
  });

  it("B06: registro desde un plano, confirmación simulada y vuelta sin enviar el archivo", async () => {
    const user = await newUser("free");
    const phone = await device(null, { width: 390, height: 844, mobile: true });
    const { page } = phone;
    await phone.open("/planos");
    await page.getByLabel("Archivos DXF o PDF del plano").setInputFiles({
      name: "obra-local.dxf", mimeType: "application/dxf", buffer: Buffer.from(exampleDxf(EXAMPLE_PLANS[0])),
    });
    const notice = page.getByRole("alert").filter({ hasText: "Crea tu cuenta para abrir tu plano" });
    await notice.getByRole("link", { name: "Crear cuenta" }).click();
    await page.getByRole("tab", { name: "Crear cuenta", selected: true }).waitFor();
    await page.getByText(/volver a Planos y elegir de nuevo/).waitFor();
    const signup = page.waitForRequest(req => req.method() === "POST" && req.url().includes("/auth/v1/signup"));
    await enter(phone, user, true);
    const url = new URL((await signup).url()).searchParams.get("redirect_to");
    expect(url).toBe(NAV_URL + "/cuenta?siguiente=planos");
    await page.getByText(/Te hemos enviado un correo/).waitFor();
    expect(await page.getByRole("button", { name: "Crear cuenta" }).count()).toBe(0);
    await page.getByRole("button", { name: "Corregir el correo" }).click();
    expect(await page.getByLabel("Correo", { exact: true }).inputValue()).toBe(user.email);
    expect(await page.getByLabel("Contraseña nueva", { exact: true }).inputValue()).toBe("");
    await enter(phone, user, true);
    await page.getByRole("button", { name: /Ya he confirmado/ }).click();
    await page.getByRole("tab", { name: "Entrar", selected: true }).waitFor();
    expect(await page.getByLabel("Correo", { exact: true }).inputValue()).toBe(user.email);
    expect(await page.getByRole("link", { name: "Volver a Planos" }).count()).toBe(0);
    const confirmed = await device(user, { width: 390, height: 844, mobile: true });
    await confirmed.open(url!.slice(NAV_URL.length));
    await confirmed.page.getByRole("link", { name: "Volver a Planos" }).click();
    await confirmed.page.waitForURL("**/planos");
    expect(await confirmed.page.getByLabel("Archivos DXF o PDF del plano").inputValue()).toBe("");
    await confirmed.open("/cuenta?siguiente=otro");
    expect(await confirmed.page.getByRole("link", { name: /^Volver a/ }).count()).toBe(0);
    expect(phone.errors.concat(confirmed.errors)).toEqual([]);
  });

  it("B06: volver al expediente, abrir el primero de dos presupuestos y cambiar de cuenta", async () => {
    const ana = await newUser("pro");
    const luis = await newUser("free");
    const shared = await device(null);
    const { page } = shared;
    await shared.open("/documentos");
    await goToHolder(page);
    await page.getByLabel("Apellidos y nombre o razón social").fill("Titular local");
    await page.getByRole("button", { name: "Guardar como proyecto" }).click();
    await page.getByRole("alert").getByRole("link", { name: "Entrar" }).click();
    await enter(shared, ana);
    await page.getByRole("link", { name: "Volver al expediente" }).click();
    await page.waitForURL("**/documentos");
    await page.getByRole("button", { name: "Guardar como proyecto" }).click();
    await page.getByLabel("Nombre del proyecto").fill("Obra de Ana");
    await page.getByRole("button", { name: "Guardar en mi cuenta" }).click();
    await expect.poll(async () => (await docs<{ dossier: { holder: { name: string } } }>(ana, "proyecto"))[0]?.data.dossier.holder.name, SOON).toBe("Titular local");
    // La cuenta ya lo tiene, pero hay que esperar a que la página se entere y enlace el borrador
    await expect.poll(() => shared.storage("instalacalc:documentos:proyecto:v1"), SOON).not.toBeNull();
    for (const client of ["Primero", "Segundo"]) {
      await shared.open("/proyectos");
      await page.locator('a[href^="/presupuesto?proyecto="]').first().click();
      await page.getByLabel("Cliente", { exact: true }).fill(client);
      await expect.poll(async () => (await docs<{ settings: { client: string } }>(ana, "presupuesto")).map(row => row.data.settings.client), SOON).toContain(client);
    }
    await shared.open("/proyectos");
    await page.getByRole("link", { name: /Primero/ }).click();
    await page.waitForURL("**/presupuesto?abrir=*");
    expect(await page.getByLabel("Cliente", { exact: true }).inputValue()).toBe("Primero");
    await shared.open("/cuenta");
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await page.getByRole("tab", { name: "Entrar" }).waitFor();
    await shared.open("/proyectos");
    await page.getByRole("alert").getByRole("link", { name: "Entrar" }).click();
    await enter(shared, luis);
    await page.getByRole("link", { name: "Volver a Mis proyectos" }).click();
    await page.getByText("Aún no has guardado ningún proyecto").waitFor();
    expect(await page.getByText(/Obra de Ana|Primero|Segundo/).count()).toBe(0);
    await shared.open("/en-la-obra");
    await page.waitForTimeout(600);
    expect(await page.locator("#continuar").getByText(/Obra de Ana|Primero|Segundo|Titular local/).count()).toBe(0);
    expect(await docs(luis, "presupuesto")).toHaveLength(0);
    expect(shared.errors).toEqual([]);
  });

  it("proyectos: se guarda desde Memorias, aparece en «Mis proyectos» del otro dispositivo y el plan Gratis para en 3", async () => {
    const user = await newUser("free");
    const laptop = await device(user);
    const phone = await device(user, { width: 390, height: 844, mobile: true });

    await laptop.open("/documentos");
    await laptop.page.getByRole("button", { name: "Guardar como proyecto" }).click();
    await laptop.page.getByLabel("Nombre del proyecto").fill("Reforma del bar");
    await laptop.page.getByRole("button", { name: "Guardar en mi cuenta" }).click();
    await expect.poll(async () => (await docs<{ name: string }>(user, "proyecto")).map((row) => row.data.name), SOON).toEqual(["Reforma del bar"]);
    await shot(laptop, "documentos-proyecto");

    await phone.open("/proyectos");
    await expect.poll(() => phone.page.getByRole("heading", { name: "Reforma del bar" }).isVisible(), SOON).toBe(true);
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "proyectos-movil");

    // Con tres proyectos, el cuarto no entra y la web lo explica
    const [first] = await docs<Record<string, unknown>>(user, "proyecto");
    for (const id of ["p-dos", "p-tres"]) {
      await database.rpc(user.id, "doc_put", { p_kind: "proyecto", p_id: id, p_data: { ...first.data, id, name: `Proyecto ${id}` }, p_at: new Date().toISOString() });
    }
    const other = await device(user);
    await other.open("/documentos");
    await other.page.getByRole("button", { name: "Guardar como proyecto" }).click();
    await other.page.getByLabel("Nombre del proyecto").fill("El cuarto");
    await other.page.getByRole("button", { name: "Guardar en mi cuenta" }).click();
    await expect.poll(() => other.page.getByText(/3 proyectos/).first().isVisible(), SOON).toBe(true);
    expect(await docs(user, "proyecto")).toHaveLength(3);
    await shot(other, "documentos-limite");

    expect(laptop.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
    expect(other.errors).toEqual([]);
  });

  it("al entrar con otra cuenta en el mismo dispositivo, la agenda no se mezcla hasta pedirlo", async () => {
    const ana = await newUser("pro");
    const luis = await newUser("pro");
    const shared = await device(ana);
    await shared.open("/agenda");
    await shared.page.getByRole("button", { name: "Añadir el primer cliente" }).click();
    await shared.page.getByLabel("Nombre o empresa").fill("Cliente de Ana");
    await shared.page.getByRole("button", { name: "Guardar" }).click();
    await shared.page.keyboard.press("Escape");
    await expect.poll(async () => (await docs(ana, "agenda")).length, SOON).toBe(1);

    // Sale Ana y entra Luis en el mismo navegador
    await shared.page.evaluate(
      ([key, value]) => window.localStorage.setItem(key, value),
      [await shared.page.evaluate(() => Object.keys(window.localStorage).find((key) => key.startsWith("sb-") && key.endsWith("-auth-token")) ?? ""), JSON.stringify(await sessionOf(luis))] as const,
    );
    await shared.open("/agenda");
    await expect.poll(() => shared.page.getByText("La agenda de este dispositivo es de otra cuenta").isVisible(), SOON).toBe(true);
    await shared.page.waitForTimeout(3500);
    expect(await docs(luis, "agenda")).toEqual([]);
    await shot(shared, "agenda-otra-cuenta");
    await shared.page.getByRole("button", { name: "Pasarla a mi cuenta" }).click();
    await expect.poll(async () => (await docs<AgendaData>(luis, "agenda"))[0]?.data.clients[0]?.name, SOON).toBe("Cliente de Ana");
    expect(shared.errors).toEqual([]);
  });

  it("UX17 recupera ajustes del mismo plano y conserva los que sustituye", async () => {
    const { page, open } = await device(await newUser("proPlanos"));
    await open("/planos");
    const buffer = Buffer.from(exampleDxf(EXAMPLE_PLANS[0]), "utf8");
    await page.getByLabel("Archivos DXF o PDF del plano").setInputFiles({ name: "obra.dxf", mimeType: "application/dxf", buffer });
    const unit = page.getByLabel("Unidad del dibujo");
    const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click(SOON);
    await unit.selectOption("mm");
    await click("Versiones");
    await page.getByLabel("Nombre de la versión").fill("Milímetros");
    await click("Guardar versión");
    await page.getByRole("dialog").getByText("Milímetros", { exact: true }).waitFor(SOON);
    await click("Cerrar historial");
    await unit.selectOption("m");
    for (const expected of ["mm", "m"]) {
      await click("Versiones");
      await click("Recuperar");
      await click("Sí, recuperar");
      await expect.poll(() => unit.inputValue(), SOON).toBe(expected);
    }
  });

  it("UX17 al borrar la cuenta, el historial del presupuesto sigue en este dispositivo", async () => {
    const { page, open } = await device(await newUser("free"));
    await open("/presupuesto");
    await page.getByRole("button", { name: /ejemplo/i }).first().click(SOON);
    const versions = page.getByRole("button", { name: "Versiones", exact: true });
    await versions.click(SOON);
    await page.getByLabel("Nombre de la versión").fill("Primera visita");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByText("Primera visita", { exact: true }).waitFor(SOON);
    await open("/cuenta");
    await page.getByRole("button", { name: "Quiero borrar mi cuenta" }).click(SOON);
    await page.getByRole("button", { name: "Sí, borrar para siempre" }).click(SOON);
    await page.getByLabel("Contraseña").first().waitFor(SOON);
    await open("/presupuesto");
    await versions.click(SOON);
    await page.getByRole("dialog").getByText("Primera visita", { exact: true }).waitFor(SOON);
  });

  it("Pro con planos: las correcciones del plano se guardan y vuelven al abrirlo en otro dispositivo", async () => {
    const user = await newUser("proPlanos");
    const laptop = await device(user);
    const phone = await device(user, { width: 390, height: 844, mobile: true });
    const file = { name: "vivienda.dxf", mimeType: "application/dxf", buffer: Buffer.from(exampleDxf(EXAMPLE_PLANS[0]), "utf8") };

    await laptop.open("/planos");
    await laptop.page.getByLabel("Archivos DXF o PDF del plano").setInputFiles(file);
    await laptop.page.getByRole("button", { name: "Guardar en tu cuenta" }).waitFor(SOON);
    await laptop.page.getByLabel("Unidad del dibujo").selectOption("mm");
    await laptop.page.getByRole("textbox", { name: "Altura de suelo a techo" }).fill("2,7");
    await laptop.page.getByRole("button", { name: "Guardar en tu cuenta" }).click();
    await expect.poll(() => laptop.page.getByText(/Guardado en tu cuenta ·/).isVisible(), SOON).toBe(true);
    const saved = await docs<{ name: string; corrections: number; settings: { ceiling: string; unit: string } }>(user, "plano");
    expect(saved.map((row) => [row.data.name, row.data.corrections, row.data.settings.ceiling, row.data.settings.unit])).toEqual([["vivienda.dxf", 1, "2,7", "mm"]]);
    // Lo que se cambie después se guarda solo
    await laptop.page.getByRole("textbox", { name: "Altura de suelo a techo" }).fill("2,8");
    await expect.poll(async () => (await docs<{ settings: { ceiling: string } }>(user, "plano"))[0]?.data.settings.ceiling, SOON).toBe("2,8");
    await shot(laptop, "planos-guardado");

    // En el móvil, el mismo plano (con otro nombre de archivo) trae sus correcciones
    await phone.open("/planos");
    await expect.poll(() => phone.page.getByText("Tus planos guardados en la cuenta").isVisible(), SOON).toBe(true);
    await phone.page.getByLabel("Archivos DXF o PDF del plano").setInputFiles({ ...file, name: "copia-de-vivienda.dxf" });
    await expect.poll(() => phone.page.getByText("Correcciones recuperadas de tu cuenta").isVisible(), SOON).toBe(true);
    expect(await phone.page.getByRole("textbox", { name: "Altura de suelo a techo" }).inputValue()).toBe("2,8");
    expect(await phone.page.getByLabel("Unidad del dibujo").inputValue()).toBe("mm");
    expect(await phone.overflow()).toBeLessThanOrEqual(0);
    await shot(phone, "planos-recuperado-movil");

    // «Empezar sin ellas» quita las correcciones de la página, pero no de la cuenta
    await phone.page.getByRole("button", { name: "Empezar sin ellas" }).click();
    expect(await phone.page.getByLabel("Unidad del dibujo").inputValue()).toBe("auto");
    await phone.page.waitForTimeout(2500);
    expect((await docs<{ settings: { ceiling: string } }>(user, "plano"))[0]?.data.settings.ceiling).toBe("2,8");

    // Gratis no puede guardar, y se le explica solo si ha corregido algo
    const free = await newUser("free");
    const other = await device(free);
    await other.open("/planos");
    await other.page.getByLabel("Archivos DXF o PDF del plano").setInputFiles(file);
    await other.page.getByLabel("Unidad del dibujo").waitFor(SOON);
    expect(await other.page.getByRole("button", { name: "Guardar en tu cuenta" }).count()).toBe(0);
    await other.page.getByLabel("Unidad del dibujo").selectOption("mm");
    await expect.poll(() => other.page.getByText(/Con Pro con planos se guardan en tu cuenta/).isVisible(), SOON).toBe(true);
    expect(await docs(free, "plano")).toEqual([]);

    expect(laptop.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
    expect(other.errors).toEqual([]);
  });

  it("las páginas de textos caben en un móvil estrecho", async () => {
    const phone = await device(null, { width: 360, height: 740, mobile: true });
    for (const path of ["/precios", "/privacidad", "/condiciones", "/agenda", "/proyectos", "/presupuesto"]) {
      await phone.open(path);
      expect(await phone.overflow(), path).toBeLessThanOrEqual(0);
      await shot(phone, `estrecho${path.replace(/\//g, "-")}`);
    }
    expect(await phone.page.getByText("En este dispositivo").count()).toBe(0);
    await phone.open("/precios");
    expect(await phone.page.getByText("Probar sin guardar").count()).toBe(0);
    expect(phone.errors).toEqual([]);
  });

  /** La sesión de otra persona, con la misma forma que deja el entorno. */
  async function sessionOf(user: TestUser): Promise<unknown> {
    const probe = await device(user);
    await probe.open("/sin-conexion");
    const key = await probe.page.evaluate(() => Object.keys(window.localStorage).find((name) => name.startsWith("sb-") && name.endsWith("-auth-token")) ?? "");
    return JSON.parse((await probe.storage(key)) ?? "null");
  }

  it("de Pro a Pro con planos: desde Precios, con el importe antes de pagar", async () => {
    const user = await newUser("pro");
    await database.admin("update public.profiles set plan_status = 'active', stripe_customer_id = 'cus_prueba', plan_period_end = '2027-01-06T10:00:00Z' where id = $1", [user.id]);
    const phone = await device(user, { width: 360, height: 780, mobile: true });
    const quote = { dueCents: 350, chargeCents: 845, creditCents: 495, renewalCents: 1690, interval: "month", periodEnd: Date.UTC(2027, 0, 6, 10) / 1000, ends: false, at: 1_798_000_000 };
    const asked: unknown[] = [];
    let bank = true;
    // Aquí no hay funciones de Cloudflare ni Stripe: se contesta por ellos
    await phone.page.route("**/api/pagos/cambiar", async (route) => {
      const body = route.request().postDataJSON() as { action: string };
      asked.push(body);
      const reply = (value: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(value) });
      if (body.action === "quote") return reply({ ok: true, status: "importe", quote });
      if (bank) return reply({ ok: true, status: "pago-a-medias", url: "https://invoice.stripe.com/i/prueba" });
      await database.admin("update public.profiles set plan = 'proPlanos' where id = $1", [user.id]);
      return reply({ ok: true, status: "hecho" });
    });

    await phone.page.goto(`${NAV_URL}/precios`);
    const link = phone.page.getByRole("link", { name: "Pasar a este plan" });
    await link.waitFor(SOON);
    // Lo que ya incluye su plan no se le vuelve a vender
    expect(await phone.page.getByRole("button", { name: /^(Pagar|Comprar)/ }).count()).toBe(0);
    await phone.page.getByRole("link", { name: "Es tu plan: ver mi cuenta" }).waitFor();
    await link.scrollIntoViewIfNeeded();
    if (SHOTS) await phone.page.waitForTimeout(900).then(() => phone.page.screenshot({ path: `${SHOTS}/cambio-precios.png` }));
    await link.click();

    const pay = phone.page.getByRole("button", { name: /^Pagar 3,50\s€ y cambiar$/ });
    await pay.waitFor(SOON);
    const card = phone.page.locator("#cambiar-plan");
    const text = (await card.innerText()).replace(/\s+/g, " ");
    for (const expected of ["Pro con planos hasta el 6 de enero de 2027 8,45 €", "−4,95 €", "Pagas hoy, IVA incluido 3,50 €", "desde el 6 de enero de 2027 pagarás 16,90 € al mes"]) expect(text).toContain(expected);
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await shot(phone, "cambio-importe");
    expect(asked).toEqual([{ action: "quote" }]);

    // El banco pide confirmar: sigue en Pro y se enlaza a Stripe
    await pay.click();
    const finish = phone.page.getByRole("link", { name: "Terminar el pago" });
    await finish.waitFor(SOON);
    expect(await finish.getAttribute("href")).toBe("https://invoice.stripe.com/i/prueba");
    await phone.page.getByRole("button", { name: "Ya lo he pagado" }).click();
    await phone.page.getByText("Lo estamos comprobando").waitFor();
    await shot(phone, "cambio-banco");

    // A la segunda, pasa: se manda el importe enseñado y el plan nuevo sale solo
    bank = false;
    await phone.page.reload();
    await pay.click(SOON);
    await phone.page.getByText("Ya tienes Pro con planos.").waitFor(SOON);
    expect(asked.at(-1)).toEqual({ action: "confirm", at: quote.at, dueCents: 350 });
    expect(await card.count()).toBe(0);
    await shot(phone, "cambio-hecho");
  });

  it("el cambio de plan no sale con un Pro regalado ni con una renovación sin pagar", async () => {
    for (const status of ["regalo", "past_due"]) {
      const user = await newUser("pro");
      await database.admin("update public.profiles set plan_status = $1, stripe_customer_id = $3 where id = $2", [status, user.id, `cus_${status}`]);
      const phone = await device(user);
      await phone.page.goto(`${NAV_URL}/cuenta?cambiar=plan`);
      await phone.page.getByText("Cuenta creada").waitFor(SOON);
      expect(await phone.page.locator("#cambiar-plan").count()).toBe(0);
      // Con la renovación sin pagar, Precios lleva a Tu cuenta, que dice que primero hay que pagarla
      await phone.open("/precios");
      expect(await phone.page.getByRole("link", { name: "Pasar a este plan" }).count()).toBe(status === "regalo" ? 0 : 1);
    }
  });

  // ----- Qué ve y qué gasta cada plan -----
  const plansUsed = async (user: TestUser) => (await database.admin("select 1 from public.plan_uses where user_id = $1", [user.id])).length;
  const dxf = (name: string, content: string) => ({ name, mimeType: "application/dxf", buffer: Buffer.from(content, "utf8") });
  const PLAN_INPUT = "Archivos DXF o PDF del plano";

  it("planes: con Gratis y con Pro se ve el plano en 3D sin metros; con Pro con planos, con la medición entera", async () => {
    for (const plan of ["free", "pro", "proPlanos"] as const) {
      const user = await newUser(plan);
      const { page, open, errors } = await device(user);
      await open("/planos");
      await page.getByLabel(PLAN_INPUT).setInputFiles(dxf("casa.dxf", exampleDxf(EXAMPLE_PLANS[0])));
      const legend = page.getByRole("list", { name: "Circuitos que se dibujan" });
      await legend.waitFor(SOON);
      await expect.poll(() => plansUsed(user), SOON).toBe(1);
      await page.getByRole("button", { name: "Planta", exact: true }).click();
      const full = plan === "proPlanos";
      expect(/\d m\b/.test(await legend.innerText()), plan).toBe(full);
      expect(await page.getByText("Lista de material", { exact: true }).count(), plan).toBe(full ? 1 : 0);
      expect(await page.getByText("Circuitos, metros de cable y lista de material: Pro con planos").count(), plan).toBe(full ? 0 : 1);
      expect(await page.getByRole("button", { name: "Añadir punto" }).count(), plan).toBe(full ? 1 : 0);
      if (!full) {
        // Otro plano distinto ya no entra, y el que está abierto se queda
        await page.getByLabel(PLAN_INPUT).setInputFiles(dxf("otra.dxf", exampleDxf(EXAMPLE_PLANS[1])));
        await page.getByText("Tu plan incluye un plano").waitFor(SOON);
        expect(await legend.count()).toBe(1);
        expect(await plansUsed(user)).toBe(1);
      }
      expect(errors).toEqual([]);
    }
  });

  it("planes: un edificio no gasta el único plano de Gratis, y después puede abrir su vivienda", async () => {
    const user = await newUser("free");
    const target = await device(user, { width: 390, height: 844, mobile: true });
    const { page } = target;
    await target.open("/planos");
    await page.getByLabel(PLAN_INPUT).setInputFiles(dxf("bloque.dxf", exampleBuildingDxf(EXAMPLE_BUILDINGS[0])));
    await page.getByText("Este no ha gastado tu plano gratis").waitFor(SOON);
    expect(await plansUsed(user)).toBe(0);
    await shot(target, "planes-edificio");
    await page.getByLabel(PLAN_INPUT).setInputFiles(dxf("casa.dxf", exampleDxf(EXAMPLE_PLANS[0])));
    await page.getByRole("list", { name: "Circuitos que se dibujan" }).waitFor(SOON);
    await expect.poll(() => plansUsed(user), SOON).toBe(1);
    await shot(target, "planes-gratis-plano");
    expect(await target.overflow()).toBeLessThanOrEqual(0);
    expect(target.errors).toEqual([]);
  });

  it("planes: sin cobertura, Pro con planos abre sus planos y Pro descarga; Gratis espera a la conexión", async () => {
    for (const [plan, opens] of [["proPlanos", true], ["free", false]] as const) {
      const { page, open } = await device(await newUser(plan));
      await open("/planos");
      await page.waitForFunction(() => localStorage.getItem("instalacalc:cuenta:v1") !== null);
      supabase.setOnline(false);
      await page.getByLabel(PLAN_INPUT).setInputFiles(dxf("casa.dxf", exampleDxf(EXAMPLE_PLANS[0])));
      await (opens ? page.getByRole("list", { name: "Circuitos que se dibujan" }) : page.getByText("No se ha podido comprobar tu plan")).waitFor(SOON);
      supabase.setOnline(true);
    }
    const { page, open } = await device(await newUser("pro"));
    await open("/documentos");
    await fillWork(page);
    await page.waitForFunction(() => localStorage.getItem("instalacalc:cuenta:v1") !== null);
    supabase.setOnline(false);
    await Promise.all([page.waitForEvent("download", { timeout: 45_000 }), page.getByRole("button", { name: "Memoria completa (PDF)" }).click()]);
  });

  /** Un expediente que ya identifica una obra. */
  async function fillWork(page: Page) {
    await goToHolder(page);
    await page.getByLabel("Apellidos y nombre o razón social").first().fill("Obra de prueba");
    await page.getByLabel("NIF o NIE").first().fill("12345678Z");
  }

  it("planes: con documentos sueltos se elige entre el logo y uno gratis, y una obra gratis se puede pasar al logo", async () => {
    const user = await newUser("free");
    await database.admin("update public.profiles set document_credits = 2 where id = $1", [user.id]);
    const target = await device(user, { width: 390, height: 844, mobile: true });
    const { page } = target;
    const used = async () => (await database.admin<{ source: string }>("select source from public.document_uses where user_id = $1", [user.id])).map((row) => row.source);
    const credits = async () => (await database.admin<{ document_credits: number }>("select document_credits from public.profiles where id = $1", [user.id]))[0].document_credits;
    await target.open("/documentos");
    await fillWork(page);
    const complete = page.getByRole("button", { name: "Memoria completa (PDF)" });
    await complete.click();
    await page.getByRole("button", { name: "Con mi logo: gasta 1 suelto" }).waitFor(SOON);
    await shot(target, "planes-elegir");
    await Promise.all([page.waitForEvent("download", { timeout: 45_000 }), page.getByRole("button", { name: "Gratis, con la marca de InstalaCalc" }).click()]);
    expect([await used(), await credits()]).toEqual([["free"], 2]);

    const upgrade = page.getByRole("button", { name: "Gastar 1 y descargar con mi logo" });
    await upgrade.waitFor(SOON);
    await shot(target, "planes-pasar-al-logo");
    await Promise.all([page.waitForEvent("download", { timeout: 45_000 }), upgrade.click()]);
    expect([await used(), await credits()]).toEqual([["pack"], 1]);
    await expect.poll(() => upgrade.count(), SOON).toBe(0);

    // Volver a descargarla no gasta nada
    await Promise.all([page.waitForEvent("download", { timeout: 45_000 }), complete.click()]);
    await page.getByText("Esta obra ya está pagada").waitFor(SOON);
    expect(await credits()).toBe(1);
    expect(await target.overflow()).toBeLessThanOrEqual(0);
    expect(target.errors).toEqual([]);
  });

  it("administración: uso, fallos y copia de seguridad, y ese dispositivo deja de contarse", async () => {
    const owner = await newUser("free");
    await database.admin("insert into public.admins (email) values ($1)", [owner.email]);
    const target = await device(owner, { width: 390, height: 844, mobile: true });
    const { page } = target;
    await target.open("/cuenta");
    await page.getByRole("heading", { name: "Uso de la web" }).waitFor(SOON);
    await page.getByText("Todavía no hay ninguna copia guardada.").waitFor(SOON);
    await page.getByText("Aún no hay visitas apuntadas en este periodo.").waitFor();
    expect(await target.storage("instalacalc:no-contar")).toBe("1");

    await database.serverRpc("metrics_add", {
      p_events: [
        ...Array.from({ length: 12 }, () => ({ event: "ver", path: "/electricidad/caida-de-tension" })),
        ...Array.from({ length: 7 }, () => ({ event: "usar", path: "/electricidad/caida-de-tension" })),
        { event: "ver", path: "/documentos" },
        { event: "descargar", path: "/documentos" },
        { event: "limite", path: "/documentos" },
      ],
      p_errors: [
        { kind: "fallo", name: "TypeError", message: "Cannot read properties of undefined (reading circuits)", path: "/planos", place: "2dccu5e79.js:1:23456", build: "20261225014500", browser: "Safari 18 en iPhone" },
        { kind: "carga", name: "ChunkLoadError", message: "Failed to load chunk", path: "/cuadro", place: "", build: "20261225014500", browser: "Chrome 143 en Android" },
      ],
    });
    await database.serverRpc("backup_done", { p_key: "copia/2026-12-25.json", p_bytes: 45_000 });
    await page.getByRole("button", { name: "7 días" }).click();
    await page.getByRole("rowheader", { name: "Caída de tensión" }).waitFor(SOON);
    expect(await page.getByRole("row", { name: /Caída de tensión/ }).innerText()).toMatch(/12\s+7\s+0/);
    await page.getByText("Planos: fallo del programa").waitFor();
    await page.getByText(/^La última es del .* y ocupa 44 KB\.$/).waitFor();
    await shot(target, "administracion");
    expect(await target.overflow()).toBeLessThanOrEqual(0);

    // Una copia de hace tres días es una alarma
    await database.admin("update public.backups set created_at = now() - interval '3 days'");
    await page.getByRole("button", { name: "30 días" }).click();
    await page.getByText(/Debería haber una cada noche/).waitFor(SOON);
    expect(target.errors).toEqual([]);

    // Quien no es administrador no lo ve
    const customer = await device(await newUser("free"));
    await customer.open("/cuenta");
    await customer.page.getByRole("heading", { level: 1 }).waitFor(SOON);
    expect(await customer.page.getByRole("heading", { name: "Uso de la web" }).count()).toBe(0);
  });
});
