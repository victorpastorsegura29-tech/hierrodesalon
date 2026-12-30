// Qué ve la persona cuando una página se cae: sin cobertura, con una versión
// nueva recién publicada y con un fallo del programa.
//   NAV_URL=http://127.0.0.1:3147 node tests/navegador/probar-errores.cjs [carpeta para capturas]
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3147";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
const shots = process.argv[2];

const isChunk = (url) => /\/_next\/static\/chunks\//.test(url.pathname);
const everything = () => true;
const TITLE = "No se ha podido descargar esta parte";

(async () => {
  const browser = await chromium.launch();
  const open = async (options = {}) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return { context, page };
  };
  const openExample = (page) => page.getByRole("button", { name: /Ver este ejemplo/ }).first().click();
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `error-${name}.png`) }); };

  const withoutCoverage = async () => {
    const { context, page } = await open();
    await page.goto("/planos");
    await page.getByRole("button", { name: /Ver este ejemplo/ }).first().waitFor();
    const cut = (route) => route.abort("internetdisconnected");
    await context.route(everything, cut);
    await openExample(page);
    const heading = page.getByRole("heading", { level: 1, name: TITLE });
    await heading.waitFor();
    assert.ok(await page.getByRole("banner").getByRole("link", { name: /InstalaCalc/ }).first().isVisible(), "la cabecera sigue");
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "H1", "el foco va al título");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no se sale de la pantalla");
    const again = page.getByRole("button", { name: "Probar otra vez" });
    await again.click();
    await page.getByText("La web sigue sin contestar.").waitFor();
    assert.ok(await heading.isVisible(), "sin cobertura no se recarga ni se pierde la página");
    await shot(page, "sin-cobertura");
    await context.unroute(everything, cut);
    await Promise.all([page.waitForEvent("load"), again.click()]);
    await openExample(page);
    await page.locator("canvas").first().waitFor();
    assert.equal(await heading.count(), 0);
    await context.close();
    console.log("✓ sin cobertura: avisa, conserva la cabecera y se recupera al volver");
  };

  const coverageBack = async () => {
    const { context, page } = await open();
    await page.goto("/planos");
    await page.getByRole("button", { name: /Ver este ejemplo/ }).first().waitFor();
    await context.setOffline(true);
    await openExample(page);
    await page.getByRole("heading", { level: 1, name: TITLE }).waitFor();
    await page.getByRole("button", { name: "Probar otra vez" }).and(page.locator(":enabled")).waitFor();
    await Promise.all([page.waitForEvent("load"), context.setOffline(false)]);
    await openExample(page);
    await page.locator("canvas").first().waitFor();
    await context.close();
    console.log("✓ al volver la cobertura se recupera sola");
  };

  const newVersion = async () => {
    const { context, page } = await open();
    const known = new Set();
    page.on("request", (request) => known.add(request.url()));
    await page.goto("/planos");
    await page.getByRole("button", { name: /Ver este ejemplo/ }).first().waitFor();
    await page.waitForTimeout(800);
    let loads = 0;
    page.on("load", () => { loads += 1; });
    // Como tras publicar: la web contesta, pero las piezas que aún no se habían pedido ya no existen
    const entry = new Set(known);
    await context.route((url) => isChunk(url) && !entry.has(url.href), (route) => route.fulfill({ status: 404, body: "no" }));
    await Promise.all([page.waitForEvent("load"), openExample(page)]);
    // Si aun recargando siguen sin estar, avisa y no entra en bucle
    await openExample(page);
    await page.getByRole("heading", { level: 1, name: TITLE }).waitFor();
    await page.getByRole("button", { name: "Probar otra vez" }).and(page.locator(":enabled")).waitFor();
    await page.waitForTimeout(1500);
    assert.equal(loads, 1, "no se recarga sin fin");
    await context.close();
    console.log("✓ versión nueva publicada: se recarga sola una vez, sin bucles");
  };

  const programError = async () => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
      const { context, page } = await open({ viewport, isMobile: viewport.width < 700 });
      // Con todo ya descargado: si no, un dibujo tardío enseña el fallo antes de escribir
      await page.goto("/electricidad/caida-de-tension", { waitUntil: "networkidle" });
      const input = page.getByLabel("Longitud", { exact: true }).first();
      await input.waitFor();
      await page.evaluate(() => {
        const fail = () => { throw new Error("fallo simulado"); };
        Object.defineProperty(Intl.NumberFormat.prototype, "format", { get: () => fail });
      });
      await input.fill("4500");
      await page.getByRole("heading", { level: 1, name: "Esta página ha fallado" }).waitFor();
      assert.ok(await page.getByRole("button", { name: /Avísanos/ }).isVisible());
      await shot(page, `programa-${viewport.width}`);
      await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Probar otra vez" }).click()]);
      await page.getByLabel("Longitud", { exact: true }).first().waitFor();
      await context.close();
    }
    console.log("✓ fallo del programa: avisa y se recupera al recargar");
  };

  try {
    for (const check of [withoutCoverage, coverageBack, newVersion, programError]) await check();
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
