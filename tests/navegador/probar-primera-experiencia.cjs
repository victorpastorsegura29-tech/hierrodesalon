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
    // Todas las herramientas están en el unifilar de la portada, también en el móvil.
    const tools = page.getByRole("navigation", { name: "Índice de herramientas", exact: true });
    await page.getByText("Tu primer plano propio en 3D con cuenta gratuita.").filter({ visible: true }).waitFor();
    for (const href of ["/planos", "/presupuesto", "/documentos", "/en-la-obra"]) {
      await tools.locator(`a[href="${href}"]:visible`).waitFor();
    }
    await tools.locator('a[href="/calculadoras"]').click();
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
    await page.getByText("11,59", { exact: true }).first().waitFor();
    // Navegación interna antes de que transcurran los 2,5 s de autoguardado.
    if (width < 1024) {
      await page.getByRole("button", { name: "Abrir menú" }).click();
      await page.locator("#menu-movil").getByRole("link", { name: "Cálculos guardados" }).click();
    } else {
      await page.locator("footer").getByRole("link", { name: "Cálculos guardados" }).click();
    }
    await page.waitForURL(/\/guardados/);
    await page.getByText("11,59 %", { exact: true }).first().waitFor();
    let saved = await history();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].valueText, "11,59");
    await page.getByRole("link", { name: "Abrir Caída de tensión", exact: true }).click();
    await length.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("label")].some(label => label.textContent.trim() === "Longitud" && document.getElementById(label.htmlFor)?.value === "100"));
    await bar.getByText("Guardado", { exact: true }).waitFor();
    await length.fill("25,5");
    assert.equal(await bar.getByText("Guardado", { exact: true }).count(), 0);
    await page.getByText("2,96", { exact: true }).first().waitFor();
    // Salida mediante navegación de documento (pagehide).
    await page.goto("/guardados");
    await page.getByText("2,96 %", { exact: true }).first().waitFor();
    saved = await history();
    assert.equal(saved.length, 2);
    if (width === 390) {
      await page.goto("/electricidad/caida-de-tension");
      await length.fill("30");
      await page.getByText("3,48", { exact: true }).first().waitFor();
      await length.fill("");
      await page.goto("/guardados");
      assert.equal((await history()).length, 3);
      assert.ok((await history()).some(entry => entry.valueText === "3,48"));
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
