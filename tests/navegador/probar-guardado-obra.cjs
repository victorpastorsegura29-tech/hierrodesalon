// Solo en la exportación local y con perfiles de prueba desechables.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3113";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const draft = "instalacalc:documentos:borrador:v1";
const holder = "Apellidos y nombre o razón social";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const read = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);

/** Con el expediente vacío, la lista de datos que faltan sale plegada. */
async function goToHolder(page) {
  const list = page.getByRole("button", { name: /^Ver los \d+ datos que faltan$/ });
  const target = button(page, "Nombre del titular").first();
  await list.or(target).first().waitFor();
  if (await list.isVisible()) await list.click();
  await target.click();
}

/** En el móvil, los ejemplos, las copias y el proyecto van plegados. */
async function openFiles(page) {
  const toggle = page.getByRole("button", { name: "Ejemplos y copias", expanded: false });
  if (await toggle.isVisible()) await toggle.click();
}

async function interruptions(page) {
  for (const [url, label, key, create, remove] of [
    ["/documentos", holder, draft],
    ["/partes", "Cliente", "instalacalc:partes:v1", "Nuevo parte", "Borrar este parte"],
    ["/acta-pruebas", "Obra o titular", "instalacalc:actas:v1", "Nueva acta", "Borrar esta acta"],
    ["/presupuesto", "Cliente", "instalacalc:presupuestos:v1"],
  ]) {
    await page.goto(url);
    const field = page.getByLabel(label, { exact: true }).first();
    if (key === draft) await goToHolder(page);
    await field.fill("Primero");
    await page.waitForFunction(k => localStorage.getItem(k)?.includes("Primero"), key);
    await field.fill("Segundo");
    await page.reload();
    assert.match(JSON.stringify(await read(page, key)), /Segundo/);
    if (key === draft) {
      await page.goto("/documentos");
      await page.waitForSelector("#resultado");
      if (!await field.isVisible()) await page.getByRole("button", { name: /Titular/i }).first().click();
    }
    await field.fill("Sin cobertura");
    await page.context().setOffline(true);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.visibilityState;
    });
    assert.match(JSON.stringify(await read(page, key)), /Sin cobertura/);
    await page.context().setOffline(false);
    await field.fill("Tercero");
    await page.getByRole("link", { name: "InstalaCalc, ir al inicio" }).click();
    await page.waitForURL(baseURL + "/");
    await page.locator("figure").first().waitFor();
    assert.match(JSON.stringify(await read(page, key)), /Tercero/);
    if (create) {
      await page.goto(url);
      await field.fill("Otra edición");
      await button(page, create).click();
      assert.match(JSON.stringify(await read(page, key)), /Otra edición/);
      await field.fill("Nueva ficha");
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      assert.equal((await read(page, key)).length, 2);
      await field.fill("Para borrar");
      // Borrar pide pulsar dos veces: con una, sigue ahí
      await button(page, remove).click();
      assert.equal((await read(page, key)).length, 2);
      await button(page, "Pulsa otra vez para borrar").click();
      await page.reload();
      const remaining = await read(page, key);
      assert.equal(remaining.length, 1);
      assert.match(JSON.stringify(remaining), /Otra edición/);
    }
    console.log(url, "OK");
  }
}

async function documents(page, width) {
  await page.goto("/documentos");
  const result = page.locator("#resultado");
  await result.getByText(/Expediente incompleto/).waitFor();
  assert.equal(await result.getByText("Cumple", { exact: true }).count(), 0);
  if (width < 1024) await button(page, "Faltan 22 datos").click();
  await goToHolder(page);
  const name = page.getByLabel(holder, { exact: true }).first();
  await name.fill("Guardado");
  await page.waitForFunction(k => localStorage.getItem(k)?.includes("Guardado"), draft);
  await page.evaluate(k => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) throw new DOMException("Prueba", "QuotaExceededError");
      return original.call(this, key, value);
    };
    window.restoreStorage = () => { Storage.prototype.setItem = original; };
  }, draft);
  await name.fill("Pendiente");
  const alert = page.getByRole("alert").filter({ hasText: "No queda espacio" });
  await alert.waitFor();
  assert.equal((await read(page, draft)).holder.name, "Guardado");
  assert.equal(await page.getByText(/El expediente se guarda solo/).count(), 0);
  const downloading = page.waitForEvent("download");
  await alert.getByText("Guardar copia").click();
  const path = await (await downloading).path();
  assert.equal(JSON.parse(await fs.readFile(path, "utf8")).holder.name, "Pendiente");
  await button(page, "Reintentar").click();
  assert.ok(await alert.isVisible());
  await page.evaluate(() => window.restoreStorage());
  await button(page, "Reintentar").click();
  await alert.waitFor({ state: "hidden" });
  assert.equal((await read(page, draft)).holder.name, "Pendiente");
  await openFiles(page);
  await button(page, "Ejemplo: vivienda").click();
  await page.getByRole("note").getByText("Datos de ejemplo").waitFor();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).holder.name !== "Pendiente", draft);
  await page.locator('input[type="file"][accept*="json"]').setInputFiles(path);
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.holder.name === "Pendiente", draft);
  await result.getByText(/Expediente incompleto/).waitFor();
  await openFiles(page);
  await button(page, "Ejemplo: vivienda").click();
  await page.getByRole("note").getByText("Datos de ejemplo").waitFor();
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).holder.name !== "Pendiente", draft);
  const example = await read(page, draft);
  example.holder.name = "Prueba completa";
  const load = async () => {
    await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [draft, example]);
    await page.reload();
    await result.waitFor();
  };
  await load();
  await result.getByText("Cumple", { exact: true }).waitFor();
  example.holder.name = "";
  example.link.di.lengthM = 999;
  await load();
  await result.getByText(/Falta 1 dato/).waitFor();
  await result.getByText("No cumple", { exact: true }).first().waitFor();
  if (width < 1024) await page.getByRole("button", { name: /Falta 1 dato.*No cumple/i }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log(width, "aviso, copia, reintento y estados OK");
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 320, 1366]) {
      const page = await browser.newPage({ baseURL, viewport: { width, height: 844 }, hasTouch: width < 600 });
      page.setDefaultTimeout(7500);
      if (width === 390) {
        await interruptions(page);
        await page.evaluate(() => localStorage.removeItem("instalacalc:documentos:borrador:v1"));
      }
      await documents(page, width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
