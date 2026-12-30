// El recuento de uso y de fallos: qué se manda, cuándo y a quién no se cuenta.
//   NAV_URL=http://127.0.0.1:3147 node tests/navegador/probar-medida.cjs [carpeta para capturas]
// La web solo cuenta en instalacalc.es: aquí esa dirección la contesta la copia
// local y lo que se manda a /api/medida se queda en la prueba, sin salir a la red.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const local = process.env.NAV_URL || "http://127.0.0.1:3147";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(local).hostname));
const shots = process.argv[2];

const SITE = "https://instalacalc.es";
const PERSON = "Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const THEME_LABEL = /"Cambiar entre modo claro y modo oscuro"/g;

(async () => {
  const browser = await chromium.launch();
  /** Un visitante de la web publicada. `sent` junta lo que manda. */
  const visit = async ({ person = true, init, chunks } = {}) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", ...(person ? { userAgent: PERSON } : {}) });
    const sent = [];
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== SITE) return route.abort();
      if (url.pathname === "/api/medida") return route.fulfill({ status: 204 });
      const response = await fetch(`${local}${url.pathname}${url.search}`);
      let body = Buffer.from(await response.arrayBuffer());
      if (chunks && url.pathname.endsWith(".js")) body = Buffer.from(chunks(body.toString("utf8")));
      return route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? undefined, body });
    });
    if (person) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
    // El cuerpo de sendBeacon no se puede leer desde fuera: se copia al salir
    await context.exposeFunction("__apuntado", (text) => sent.push(JSON.parse(text)));
    await context.addInitScript(() => {
      const beacon = navigator.sendBeacon.bind(navigator);
      Navigator.prototype.sendBeacon = (url, data) => {
        if (String(url) === "/api/medida") void data.text().then((text) => window.__apuntado(text));
        return beacon(url, data);
      };
    });
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const events = () => sent.flatMap((item) => item.events.map((event) => `${event.event} ${event.path}`));
    const errors = () => sent.flatMap((item) => item.errors);
    /** Abre una página y espera a que esté en marcha: hasta entonces no hay quien cuente. */
    const open = async (path) => {
      await page.goto(`${SITE}${path}`);
      await page.waitForLoadState("networkidle");
    };
    /** Como cuando la persona cambia de app: la web manda lo pendiente. */
    const leave = async () => {
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(150);
    };
    /** Sale de la página las veces que haga falta hasta que se han mandado `count` sucesos. */
    const leaveWith = async (count) => {
      for (let times = 0; times < 20 && events().length < count; times += 1) await leave();
    };
    return { context, page, events, errors, open, leave, leaveWith };
  };
  const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `medida-${name}.png`), fullPage: true }); };

  const normalUse = async () => {
    const { context, page, events, errors, open, leave, leaveWith } = await visit();
    await open("/electricidad/caida-de-tension");
    await page.getByLabel("Longitud").first().fill("25");
    await page.getByLabel("Longitud").first().fill("37");
    await leave();
    assert.deepEqual(events(), ["ver /electricidad/caida-de-tension", "usar /electricidad/caida-de-tension"], "abrir y usar, una vez cada una");
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacidad", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Privacidad" }).waitFor();
    await leaveWith(3);
    assert.deepEqual(events().slice(2), ["ver /privacidad"], "al navegar por la web se cuenta la página nueva");
    assert.deepEqual(errors(), []);
    const stored = await page.evaluate(() => ({ keys: Object.keys(localStorage).filter((key) => key.includes("contar")), cookies: document.cookie }));
    assert.deepEqual(stored, { keys: [], cookies: "" }, "no se guarda nada para contar");

    const box = page.getByLabel("No contar mis visitas ni mis fallos en este dispositivo");
    await box.scrollIntoViewIfNeeded();
    await shot(page, "privacidad");
    await box.check();
    await open("/planos");
    await leave();
    assert.equal(events().length, 3, "con la casilla marcada no se manda nada más");
    await open("/privacidad");
    assert.ok(await box.isChecked(), "la casilla se recuerda");
    await context.close();
    console.log("✓ abrir y usar cuentan una vez, sin guardar nada, y se puede decir que no");
  };

  const downloads = async () => {
    const { context, page, events, open, leave } = await visit();
    await open("/partes");
    await page.getByLabel("Cliente").first().fill("Cliente de prueba");
    for (let times = 0; times < 2; times += 1) {
      const button = page.getByRole("button", { name: "Descargar el parte en PDF" }).and(page.locator(":enabled"));
      await Promise.all([page.waitForEvent("download"), button.click()]);
    }
    await leave();
    assert.deepEqual(events(), ["ver /partes", "usar /partes", "descargar /partes", "descargar /partes"]);
    await context.close();
    console.log("✓ las descargas cuentan");
  };

  const notCounted = async () => {
    for (const [who, options] of [
      ["un robot", { person: false }],
      ["quien pide que no se le siga", { init: () => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }) }],
    ]) {
      const { context, events, open, leave } = await visit(options);
      await open("/planos");
      await leave();
      assert.deepEqual(events(), [], who);
      await context.close();
    }
    console.log("✓ no cuenta robots ni a quien ha pedido que no");
  };

  const failures = async () => {
    const { context, page, errors, open, leave } = await visit();
    await open("/electricidad/caida-de-tension");
    await page.evaluate(() => {
      // Con el nombre de una pieza de la web, como los fallos de verdad
      const run = (code) => document.head.append(Object.assign(document.createElement("script"), { textContent: `${code}\n//# sourceURL=${location.origin}/_next/static/chunks/prueba.js` }));
      run(`throw new TypeError('No vale "Juan Pérez", 600123123, juan@example.com')`);
      run(`throw new TypeError('No vale "Ana Gil", 600123124, ana@example.com')`);
      run(`Promise.reject(new TypeError("Failed to fetch"))`);
      // Lo que falla en una extensión del navegador no es nuestro
      setTimeout(() => { throw new Error("de fuera"); }, 0);
    });
    await page.waitForTimeout(100);
    await leave();
    assert.equal(errors().length, 1, "el mismo fallo se manda una vez, y una petición sin red no es un fallo");
    assert.equal(errors()[0].message, "No vale «…», #, (correo)");
    assert.equal(errors()[0].path, "/electricidad/caida-de-tension");
    assert.equal(errors()[0].place, "prueba.js:1:7");
    assert.match(errors()[0].build, /^\d{8,}$/);
    await context.close();
    console.log("✓ los fallos llegan limpios de datos");
  };

  // Si se cae lo que envuelve a la web (aquí, el botón del tema de la cabecera), queda el último recurso
  const wholeSite = async () => {
    let broken = true;
    const { context, page, errors, open, leave } = await visit({
      chunks: (code) => (broken ? code.replace(THEME_LABEL, '(()=>{throw new TypeError("fallo de prueba")})()') : code),
    });
    await open("/planos");
    await page.getByRole("heading", { level: 1, name: "No se ha podido abrir la web" }).waitFor();
    assert.equal(await page.title(), "La web ha fallado | InstalaCalc");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no se sale de la pantalla");
    await leave();
    assert.equal(errors()[0]?.message, "fallo de prueba");
    await shot(page, "web-entera");
    broken = false;
    await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Probar otra vez" }).click()]);
    await page.getByRole("banner").waitFor();
    await context.close();
    console.log("✓ si se cae la web entera, avisa en español y se recupera");
  };

  const results = await Promise.allSettled([normalUse(), downloads(), notCounted(), failures(), wholeSite()]);
  await browser.close();
  const failed = results.filter((result) => result.status === "rejected");
  for (const { reason } of failed) console.error("✗", reason);
  console.log(`${results.length - failed.length} de ${results.length} correctos`);
  process.exit(failed.length ? 1 : 0);
})();
