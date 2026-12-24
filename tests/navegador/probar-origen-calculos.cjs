const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3113";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));

async function check(browser, width) {
  const page = await browser.newPage({ baseURL, viewport: { width, height: 844 }, hasTouch: width < 600 });
  page.setDefaultTimeout(9000);
  const field = label => page.getByLabel(label, { exact: true }).first();
  const source = label => page.locator("[data-result-bar]").getByText(label, { exact: true });
  const start = () => page.getByRole("button", { name: "Usar mis datos" }).click();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const route of ["caida-de-tension", "seccion-de-cable", "circuitos-vivienda"]) {
    const path = "/electricidad/" + route;
    await page.goto(path, { waitUntil: "networkidle" });
    await source("Ejemplo").waitFor();
    await start();
    const first = field(route === "circuitos-vivienda" ? "Superficie útil" : "Potencia");
    assert.equal(await first.inputValue(), "");
    assert.ok(await first.evaluate(el => document.activeElement === el));
    assert.equal(await source("Ejemplo").count(), 0);
    await page.reload({ waitUntil: "networkidle" });
    if (route === "circuitos-vivienda") {
      await first.fill("113");
    } else {
      await page.getByText("Por intensidad", { exact: true }).first().click();
      await field("Intensidad").fill("13,5");
      await field("Factor de potencia (cos φ)").fill("0,8");
      await field("Longitud").fill("27,5");
      // En el móvil, Caída de tensión pliega el tipo de línea y el cable tras su resumen
      const summary = page.getByRole("button", { name: /^Monofásica, cobre/ });
      if (await summary.isVisible()) await summary.click();
      await page.getByText("XLPE / EPR", { exact: false }).first().click();
      if (route === "seccion-de-cable") await field("Método de instalación").selectOption("A2");
    }
    const inputs = () => page.locator("[data-report-form] input, [data-report-form] select")
      .evaluateAll(nodes => nodes.map(el => [el.value, el.checked ?? null]));
    const before = await inputs();
    await page.goto("/guardados");
    await page.locator('a[href^="' + path + '?"]').first().click();
    await source("Guardado").waitFor();
    assert.deepEqual(await inputs(), before);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log(width, route, "OK");
  }
  await page.goto("/electricidad/caida-de-tension?lin=mono&p=1500&s=1.5&tramo=dwelling&de=C1");
  await source("Datos recibidos").waitFor();
  assert.equal(await field("Longitud").inputValue(), "");
  await page.goto("/electricidad/diametro-de-tubo", { waitUntil: "networkidle" });
  await source("Ejemplo").waitFor();
  await start();
  await field("Sección de cada conductor").fill("16");
  await source("Ejemplo").waitFor({ state: "hidden" });
  await page.goto("/guardados");
  await page.getByText(/Solo se guardó el resultado/).first().waitFor();
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 1366]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
