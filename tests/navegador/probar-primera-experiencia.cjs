// Ejecutar contra la exportación estática local: NAV_URL=http://127.0.0.1:3113
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3113";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));

async function check(browser, width) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, hasTouch: width < 600 });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const history = () => page.evaluate(() => JSON.parse(localStorage.getItem("instalacalc:historial:v1") || "[]"));
    await page.goto("/");
    const quick = page.getByRole("navigation", { name: "Accesos rápidos" });
    await page.getByText("Tu primer plano propio en 3D con cuenta gratuita.").waitFor();
    if (width < 1024) {
      // En el móvil los accesos no salen (el visor 3D asoma en la primera pantalla): las cuatro entradas están en las tarjetas
      assert.equal(await quick.isVisible(), false);
      for (const href of ["/calculadoras", "/presupuesto", "/documentos", "/en-la-obra"]) {
        await page.locator(`main a[href="${href}"]:visible`).first().waitFor();
      }
      await page.locator('main a[href="/calculadoras"]:visible').first().click();
    } else {
      await quick.getByRole("link", { name: "Memoria y boletín" }).waitFor();
      assert.equal(await quick.getByRole("link").count(), 4);
      await quick.getByRole("link", { name: "Calcular", exact: true }).click();
    }
    const search = page.getByRole("searchbox", { name: "Buscar calculadora o herramienta" });
    await search.waitFor();
    assert.ok((await search.boundingBox()).y < 600);
    await search.fill("boletin");
    await page.getByRole("link", { name: "Memoria y boletín Documentos" }).waitFor();
    await search.fill("parte");
    await page.getByRole("link", { name: "Parte de trabajo En la obra" }).waitFor();
    await search.fill("seccion de cable");
    await page.getByRole("link", { name: /Sección de cable REBT/ }).first().waitFor();
    await search.fill("caida");
    await page.getByRole("link", { name: /Caída de tensión REBT/ }).first().click();
    const length = page.getByLabel("Longitud", { exact: true });
    await length.waitFor();
    const bar = page.locator("[data-result-bar]");
    await bar.getByText("Ejemplo", { exact: true }).waitFor();
    assert.equal((await history()).length, 0);
    await length.fill("100");
    assert.equal(await bar.getByText("Ejemplo", { exact: true }).count(), 0);
    await page.getByText("9,45", { exact: true }).first().waitFor();
    // Navegación interna antes de que transcurran los 2,5 s de autoguardado.
    if (width < 1024) {
      await page.getByRole("button", { name: "Abrir menú" }).click();
      await page.locator("#menu-movil").getByRole("link", { name: "Cálculos guardados" }).click();
    } else {
      await page.locator("footer").getByRole("link", { name: "Cálculos guardados" }).click();
    }
    await page.waitForURL(/\/guardados/);
    await page.getByText("9,45 %", { exact: true }).first().waitFor();
    let saved = await history();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].valueText, "9,45");
    await page.getByRole("link", { name: "Abrir Caída de tensión", exact: true }).click();
    await length.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("label")].some(label => label.textContent.trim() === "Longitud" && document.getElementById(label.htmlFor)?.value === "100"));
    await bar.getByText("Guardado", { exact: true }).waitFor();
    await length.fill("25,5");
    assert.equal(await bar.getByText("Guardado", { exact: true }).count(), 0);
    await page.getByText("2,41", { exact: true }).first().waitFor();
    // Salida mediante navegación de documento (pagehide).
    await page.goto("/guardados");
    await page.getByText("2,41 %", { exact: true }).first().waitFor();
    saved = await history();
    assert.equal(saved.length, 2);
    if (width === 390) {
      await page.goto("/electricidad/caida-de-tension");
      await length.fill("30");
      await page.getByText("2,84", { exact: true }).first().waitFor();
      await length.fill("");
      await page.goto("/guardados");
      assert.equal((await history()).length, 3);
      assert.ok((await history()).some(entry => entry.valueText === "2,84"));
    }
    await page.goto("/planos");
    await page.getByText(/Con una cuenta gratuita puedes visualizar tu primer plano propio/).waitFor();
    assert.ok(await page.getByRole("button", { name: "Elegir DXF o PDF" }).isVisible());
    assert.ok(await page.getByRole("button", { name: "Ver este ejemplo" }).count() >= 3);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log(width, "Accesos rápidos, búsqueda, avisos e historial OK");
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
