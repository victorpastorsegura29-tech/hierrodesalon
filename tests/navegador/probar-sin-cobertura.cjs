// La web guardada para usarla sin cobertura, cuando la descarga va mal: se corta
// a medias, se publica una versión nueva con mala red o falta un archivo.
// Monta su propio servidor con out/, que puede «publicar» otra versión (la B:
// los mismos programas con otro nombre), cortar la red o ir lento.
//
//   npx next build && node tests/navegador/probar-sin-cobertura.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "../../out");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf", ".wasm": "application/wasm" };
const CHUNKS = "/_next/static/chunks/";
const CALCULATOR = "/electricidad/caida-de-tension";

const isFile = (file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Servidor de out/ con mandos: qué versión hay publicada y qué falla. */
async function startSite() {
  const site = { version: "A", down: false, cutAfter: null, served: 0, workerDown: false, htmlDelay: 0, broken: null };
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://x").pathname);
    if (pathname !== "/sw.js" && site.cutAfter !== null && ++site.served > site.cutAfter) site.down = true;
    if (site.down || (pathname === "/sw.js" && site.workerDown)) return request.socket.destroy();
    const isB = site.version === "B";
    let wanted = pathname;
    if (pathname.startsWith(CHUNKS)) {
      const name = pathname.slice(CHUNKS.length);
      if (name.startsWith("B_") !== isB) return response.writeHead(404).end();
      wanted = CHUNKS + name.replace(/^B_/, "");
    }
    if (wanted.startsWith("/api/") || (site.broken && wanted.endsWith(site.broken))) return response.writeHead(404).end();
    const base = path.join(ROOT, wanted);
    const clean = base.replace(/\/$/, "");
    const found = [base, `${clean}.html`, path.join(clean, "index.html")].find(isFile);
    const file = found ?? path.join(ROOT, "404.html");
    const extension = path.extname(file);
    let body = fs.readFileSync(file);
    if (isB && [".html", ".js", ".mjs", ".css", ".txt"].includes(extension)) {
      let text = body.toString("utf8").replace(/static\/chunks\/(?!B_)([\w.-]+)/g, "static/chunks/B_$1");
      if (pathname === "/sw.js") text = text.replace(/"version":"([^"]+)"/, '"version":"$1-B"');
      body = Buffer.from(extension === ".html" ? text.replace("</title>", " [B]</title>") : text);
    }
    const headers = { "content-type": TYPES[extension] ?? "application/octet-stream", "cache-control": pathname.startsWith("/_next/static/") ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate" };
    setTimeout(() => response.writeHead(found ? 200 : 404, headers).end(body), extension === ".html" ? site.htmlDelay : 0);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  site.url = `http://127.0.0.1:${server.address().port}`;
  site.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return site;
}

/** Repite una pregunta a la página hasta que diga que sí (waitForFunction no espera a las que son async). */
async function until(page, ask, argument, label, timeout = 60_000) {
  for (const end = Date.now() + timeout; Date.now() < end; await pause(300)) {
    if (await page.evaluate(ask, argument)) return;
  }
  assert.fail(`se acaba el tiempo: ${label}`);
}

/** Espera a que la versión guardada y en marcha sea la pedida. */
const waitInstalled = (page, version) =>
  until(page, async (wanted) => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.active || registration.installing || registration.waiting) return false;
    const names = (await caches.keys()).filter((name) => name.startsWith("instalacalc-paginas-"));
    return names.length === 1 && names[0].endsWith("-B") === (wanted === "B");
  }, version, `que se instale la versión ${version}`);

/** Espera a que acabe mal la instalación que está en marcha. */
const waitInstallFailed = (page) =>
  until(page, async () => !(await navigator.serviceWorker.getRegistration())?.installing, null, "que falle la instalación");

/** Con 80 m tiene que pasar de cumplir a no cumplir: si no, la página está muerta. */
async function checkCalculator(page, site, version, label) {
  await page.goto(site.url + CALCULATOR);
  assert.equal((await page.title()).endsWith("[B]"), version === "B", `${label}: no se abre la versión ${version}`);
  const main = page.locator("main");
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-arrancada"), null, { timeout: 10_000 }).catch(() => assert.fail(`${label}: la calculadora se abre sin funcionar`));
  await page.getByLabel("Longitud").first().fill("80");
  await main.getByText("No cumple").first().waitFor({ timeout: 5_000 }).catch(() => assert.fail(`${label}: la calculadora no calcula`));
}

/** Que el visor de planos, que se descarga aparte, también está guardado. */
async function checkPlans(page, site, label) {
  await page.goto(`${site.url}/planos`);
  await page.getByRole("button", { name: "Ver este ejemplo" }).first().click();
  await page.locator("[role=application]").first().waitFor({ timeout: 30_000 }).catch(() => assert.fail(`${label}: el visor de planos no está guardado`));
}

async function offlineText(page, site, pattern, label) {
  if (site) await page.goto(`${site.url}/instalar`);
  await page.getByText(pattern).first().waitFor({ timeout: 60_000 }).catch(async () => assert.fail(`${label}: en /instalar pone «${await page.locator("main [aria-live]").first().innerText()}»`));
}

const READY = /^Listo para usar sin cobertura/;

const CASES = {
  "la primera descarga se corta": async (page, site) => {
    site.cutAfter = 110;
    await page.goto(`${site.url}/instalar`);
    await offlineText(page, null, /la descarga se ha cortado a medias/, "al cortarse");
    site.cutAfter = null;
    site.down = false;
    await offlineText(page, site, READY, "al volver la red");
    site.down = true;
    await checkCalculator(page, site, "A", "sin red");
    await checkPlans(page, site, "sin red");
  },
  "la versión nueva se corta a medias": async (page, site) => {
    await page.goto(site.url);
    await waitInstalled(page, "A");
    Object.assign(site, { version: "B", cutAfter: 100, served: 0 });
    await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration()).update());
    await until(page, async () => (await caches.keys()).some((name) => name.endsWith("-B")), null, "que empiece a bajar la nueva");
    await waitInstallFailed(page);
    site.down = true;
    await checkCalculator(page, site, "A", "sin red tras el corte");
    await checkPlans(page, site, "sin red tras el corte");
    Object.assign(site, { cutAfter: null, down: false });
    await page.goto(site.url);
    await waitInstalled(page, "B");
    await offlineText(page, site, READY, "con la nueva entera");
    site.down = true;
    await checkCalculator(page, site, "B", "sin red con la nueva");
    await checkPlans(page, site, "sin red con la nueva");
  },
  "la página nueva no pisa la guardada mientras falten sus programas": async (page, site) => {
    await page.goto(site.url);
    await waitInstalled(page, "A");
    Object.assign(site, { version: "B", workerDown: true });
    await checkCalculator(page, site, "B", "con red");
    await page.goto(`${site.url}/planos`);
    await pause(1_000);
    site.down = true;
    await checkCalculator(page, site, "A", "sin red");
    await checkPlans(page, site, "sin red");
    // Red lenta: sale la copia guardada, y la página que llega tarde tampoco la pisa
    Object.assign(site, { down: false, htmlDelay: 4_500 });
    await checkCalculator(page, site, "A", "con red lenta");
    await pause(2_500);
    site.down = true;
    await checkCalculator(page, site, "A", "sin red después");
  },
  "un archivo que falla siempre no deja la web sin actualizar": async (page, site) => {
    await page.goto(site.url);
    await waitInstalled(page, "A");
    Object.assign(site, { version: "B", broken: "/icon.svg" });
    for (let visit = 1; visit <= 3; visit++) {
      await page.goto(site.url);
      await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration()).update().catch(() => undefined));
      await pause(500);
      await waitInstallFailed(page);
      if (visit < 3) assert.ok(await page.evaluate(async () => (await caches.keys()).some((name) => name.startsWith("instalacalc-paginas-") && !name.endsWith("-B"))), "se ha borrado la versión buena antes de tiempo");
    }
    await waitInstalled(page, "B");
    await offlineText(page, site, /algún archivo no se ha podido descargar/, "sin un archivo");
    site.broken = null;
    await offlineText(page, site, READY, "cuando el archivo vuelve");
    site.down = true;
    await checkCalculator(page, site, "B", "sin red");
  },
  "si el programa no arranca, la página lo dice": async (page, site) => {
    const notice = page.locator("#aviso-arranque");
    await page.goto(site.url + CALCULATOR);
    await pause(10_000);
    assert.equal(await notice.isVisible(), false, "sale el aviso con la web funcionando");
    await page.context().route(`**${CHUNKS}*.js`, (route) => route.fulfill({ contentType: "application/javascript", body: "class A{static{{}}" }));
    await page.goto(site.url + CALCULATOR);
    await notice.waitFor({ state: "visible", timeout: 15_000 });
  },
};

(async () => {
  const only = process.argv.slice(2).find((argument) => argument.startsWith("--caso="))?.slice("--caso=".length);
  const browser = await chromium.launch();
  let failed = 0;
  await Promise.all(
    Object.entries(CASES).map(async ([name, run], index) => {
      if (only && Number(only) !== index + 1) return;
      const site = await startSite();
      // En el último se mira la página sola, sin nada guardado de por medio
      const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, serviceWorkers: index === 4 ? "block" : "allow" });
      try {
        await run(await context.newPage(), site);
        console.log(`✓ ${name}`);
      } catch (error) {
        failed++;
        console.log(`✗ ${name}\n  ${error.message}`);
      } finally {
        await context.close();
        site.close();
      }
    }),
  );
  await browser.close();
  process.exitCode = failed > 0 ? 1 : 0;
})();
