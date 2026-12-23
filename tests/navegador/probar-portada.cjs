// Ejecutar con Playwright contra el export estático local, servido con URLs sin extensión.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3111";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));

async function check(browser, width) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, hasTouch: width < 600 });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const button = name => page.getByRole("button", { name, exact: true });
  const ready = () => page.locator('figure [data-ready="true"] canvas').waitFor();
  const capture = async name => {
    if (process.env.NAV_CAPTURAS) await page.screenshot({ path: process.env.NAV_CAPTURAS + "/" + name + "-" + width + ".png" });
  };
  async function visible(text) {
    const item = page.getByText(text, { exact: true }).first();
    await item.waitFor();
    await page.waitForFunction(el => {
      const rect = el.getBoundingClientRect();
      return rect.top >= document.querySelector("header").getBoundingClientRect().bottom && rect.bottom <= innerHeight;
    }, await item.elementHandle(), { timeout: 10000 });
    console.log(width, text);
  }
  try {
    await page.goto("/");
    await ready();
    await capture("portada");
    const heading = page.getByText("Electricidad y telecomunicaciones", { exact: true }).first();
    assert.ok(await heading.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16 && el.scrollWidth <= el.clientWidth));
    const box = await page.locator("figure").first().boundingBox();
    for (const name of ["Acercar", "Alejar", "Restablecer vista"]) {
      const b = await button(name).boundingBox();
      assert.ok(b.x >= box.x && b.x + b.width <= box.x + box.width);
      await button(name).click();
    }
    if (width < 600) {
      await button("Abrir menú").click();
      await button("Cerrar menú").click();
    }
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    for (const id of ["piso", "edificio"]) {
      assert.ok(await page.evaluate(async path => !!(await caches.match(path)), "/modelos/" + id + "-v1.bin"));
    }
    await context.setOffline(true);
    await page.reload();
    await ready();
    const start = Date.now();
    await button("Edificio").click();
    await page.getByRole("application", { name: /Edificio/ }).waitFor();
    await ready();
    console.log(width, "Edificio sin red, ms", Date.now() - start);
    await capture("edificio");
    assert.equal(await page.locator("figure [data-ready=true]").getAttribute("data-labels"), "0");
    await button("Separar plantas").click();
    const stage = await page.locator("figure canvas").boundingBox();
    const join = await button("Juntar plantas").boundingBox();
    assert.ok(join.y >= stage.y + stage.height - 1);
    await capture("separadas");
    await button("Juntar plantas").click();
    for (const name of ["Piso", "Edificio"]) {
      await button(name).click();
      await page.getByRole("application", { name: new RegExp(name) }).waitFor();
      await ready();
      assert.equal(await page.locator("figure canvas").count(), 1);
    }
    await context.setOffline(false);
    await page.getByRole("link", { name: "Probar ejemplo" }).click();
    await visible("Plano de ejemplo");
    await page.goto("/planos");
    const input = page.getByLabel("Archivos DXF o PDF del plano", { exact: true });
    await input.setInputFiles({ name: "roto.pdf", mimeType: "application/pdf", buffer: Buffer.from("pdf invalido") });
    await visible("No se ha podido leer el plano");
    await input.setInputFiles({ name: "prueba.dxf", mimeType: "application/dxf", buffer: Buffer.from("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n") });
    await visible("Crea tu cuenta para abrir tu plano");
    await capture("aviso");
    for (const i of [1, 0]) {
      await button("Ver este ejemplo").nth(i).click();
      await page.getByText(i ? "ejemplo-apartamento.dxf" : "ejemplo-piso-3-dormitorios.dxf", { exact: true }).waitFor();
      await page.getByText("Analizando el plano…").waitFor({ state: "hidden" });
      await visible("Plano de ejemplo");
      assert.equal(await page.getByText("Crea tu cuenta para abrir tu plano").count(), 0);
    }
    const margin = page.getByLabel(/Margen de cable y tubo/).first();
    await margin.fill("12");
    await margin.blur();
    await page.getByText("Analizando el plano…").waitFor({ state: "hidden" });
    assert.ok((await page.getByText("Plano de ejemplo", { exact: true }).boundingBox()).y < 0);
    assert.deepEqual(errors, []);
    console.log(width, "OK");
  } catch (error) {
    await page.screenshot({ path: "test-results/portada-" + width + ".png" });
    console.error(errors);
    throw error;
  } finally {
    await context.close();
  }
}

async function checkFallback(browser) {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  try {
    const requests = [];
    await context.route("**/modelos/*.bin", route => {
      requests.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, body: "archivo incompleto" });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.goto("/");
    const ready = name => page.getByRole("application", { name }).and(page.locator('[data-ready="true"]')).waitFor();
    await ready(/Piso/);
    for (const name of ["Edificio", "Piso", "Edificio"]) {
      await page.getByRole("button", { name, exact: true }).click();
    }
    await ready(/Edificio/);
    assert.deepEqual(requests, ["/modelos/piso-v1.bin", "/modelos/edificio-v1.bin"]);
    console.log("Respaldo local y cambio rápido OK");
  } finally {
    await context.close();
  }
}

async function checkMobileMotion(browser) {
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, reducedMotion: "reduce",
  });
  try {
    await context.addInitScript(() => localStorage.setItem("instalacalc-visor-calidad", "movil"));
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.goto("/");
    await page.getByRole("button", { name: "Edificio", exact: true }).click();
    const viewer = page.getByRole("application", { name: /Edificio/ });
    await viewer.and(page.locator('[data-ready="true"]')).waitFor();
    await viewer.scrollIntoViewIfNeeded();
    const box = await viewer.boundingBox();
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", {
      type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
    const canvasWidth = () => viewer.locator("canvas").evaluate(canvas => canvas.width);
    const fullWidth = await canvasWidth();
    const waitResolution = resolution => viewer.and(page.locator('[data-resolution="' + resolution + '"]')).waitFor();
    const camera = () => viewer.getAttribute("data-camera");
    const gestures = [
      // Más de lado que hacia arriba: en vertical, un dedo baja la página.
      { start: [[x - 100, y]], move: [[x - 10, y - 40]] },
      { start: [[x - 30, y], [x + 30, y]], move: [[x - 110, y], [x + 110, y]] },
    ];
    for (const gesture of gestures) {
      await page.getByRole("button", { name: "Restablecer vista" }).click();
      await waitResolution("normal");
      const before = await camera();
      const scroll = await page.evaluate(() => scrollY);
      await touch("touchStart", gesture.start);
      await touch("touchMove", gesture.move);
      await waitResolution("baja");
      assert.ok(await canvasWidth() < fullWidth);
      assert.ok(await canvasWidth() >= Math.floor(fullWidth * 0.6));
      assert.equal(await viewer.getAttribute("data-detalle"), "lejos+sin-piezas");
      await page.waitForTimeout(600);
      await touch("touchEnd", []);
      await waitResolution("normal");
      assert.equal(await canvasWidth(), fullWidth);
      assert.notEqual(await camera(), before);
      assert.equal(await page.evaluate(() => scrollY), scroll);
    }
    // El margen exterior del lienzo sigue dejando pasar la página.
    const scroll = await page.evaluate(() => scrollY);
    await touch("touchStart", [[x, box.y - 100]]);
    for (let step = 1; step <= 8; step++) {
      await touch("touchMove", [[x, box.y - 100 - 12 * step]]);
    }
    await touch("touchEnd", []);
    await page.waitForFunction(previous => scrollY > previous, scroll);
    console.log("Giro y pellizco móviles: resolución adaptada y recuperada al soltar OK");
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 320, 1280]) await check(browser, width);
    await checkFallback(browser);
    await checkMobileMotion(browser);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
