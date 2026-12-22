const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3113";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));

async function check(browser, width) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 850 }, hasTouch: width < 600 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const field = label => page.getByLabel(label, { exact: true }).first();
  const recent = page.locator("#continuar");
  const save = async (label, text) => {
    await field(label).fill(text);
    await page.waitForTimeout(800);
  };
  try {
    await page.goto("/en-la-obra");
    await recent.getByText(/Aquí aparecerán/).waitFor();
    await page.goto("/presupuesto");
    await save("Cliente", "Obra Uno");
    await page.getByRole("button", { name: "Nuevo presupuesto", exact: true }).click();
    await save("Cliente", "Obra Dos");
    await page.goto("/acta-pruebas");
    await save("Obra o titular", "Obra Tres");
    await page.goto("/partes");
    await save("Cliente", "Obra Cuatro");
    await page.goto("/");
    await page.getByText("Continuar · Parte de trabajo").waitFor();
    assert.equal(await page.getByText("Obra Cuatro").count(), 0);
    await page.getByText("Ver trabajos recientes").click();
    await recent.getByText("Obra Uno").waitFor();
    assert.equal(await recent.locator("li").count(), 4);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await recent.getByText("Obra Uno").click();
    await page.waitForURL(/presupuesto\?abrir=/);
    await field("Cliente").waitFor();
    assert.equal(await field("Cliente").inputValue(), "Obra Uno");
    await page.goto("/documentos");
    const name = "Apellidos y nombre o razón social";
    if (!await field(name).isVisible()) {
      // Con el expediente vacío, la lista de lo que falta sale plegada
      const list = page.getByRole("button", { name: /^Ver los \d+ datos que faltan$/ });
      await list.or(page.getByRole("button", { name: "Nombre del titular", exact: true })).first().waitFor();
      if (await list.isVisible()) await list.click();
      await page.getByRole("button", { name: "Nombre del titular", exact: true }).first().click();
    }
    await save(name, "Obra Cinco");
    await page.goto("/");
    const draft = page.getByRole("link", { name: "Expediente abierto", exact: true });
    await draft.waitFor();
    assert.equal(await draft.getAttribute("href"), "/documentos");
    await page.getByText("Último con fecha · Parte de trabajo").waitFor();
    assert.equal(await page.getByText("Obra Cinco").count(), 0);
    await page.goto("/presupuesto");
    await save("Obra", "Reforma posterior");
    await page.goto("/");
    await draft.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText("Último con fecha · Presupuesto").click();
    await field("Obra").waitFor();
    assert.equal(await field("Obra").inputValue(), "Reforma posterior");
    await page.goto("/en-la-obra");
    await recent.getByText("Obra Cinco").waitFor();
    if (width === 390) {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await context.setOffline(true);
      await page.reload();
      await recent.getByText("Obra Uno").click();
      await field("Cliente").waitFor();
      assert.equal(await field("Cliente").inputValue(), "Obra Uno");
      await context.setOffline(false);
      await page.goto("/en-la-obra");
      await recent.getByText("Obra Cinco").waitFor();
    }
    await page.evaluate(() => {
      localStorage.setItem("instalacalc:documentos:proyecto:v1", JSON.stringify({ owner: "otra" }));
      localStorage.setItem("instalacalc:actas:v1", "{");
    });
    await page.reload();
    await recent.getByText("Obra Uno").waitFor();
    assert.equal(await recent.locator("li").count(), 3);
    assert.equal(await recent.getByText("Obra Cinco").count(), 0);
    console.log(width, "OK");
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 320, 1366]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
