// Medida de lo que tarda la web al usarla (Playwright), no solo al cargar.
//
// Pasos: abrir el piso de ejemplo de /planos hasta ver el 3D, abrir el
// edificio de ejemplo, leer un plano en PDF, y escribir en una calculadora
// (respuesta a cada tecla, como mide Google la "interacción hasta el
// siguiente pintado", INP). De cada paso da el tiempo hasta que acaba, el
// tiempo total de tareas largas del hilo principal y la tarea más larga.
//
//   node tests/navegador/medir-uso.cjs --url http://localhost:3100 [--movil]
//     [--pdf ruta/a/plano.pdf] [--salida archivo.json]
//
// --movil: 390 × 844 y CPU cuatro veces más lenta (--cpu 6 para un móvil
// lento). En un equipo sin tarjeta gráfica el 3D va con SwiftShader: los
// tiempos sirven para comparar antes y después, no como lo que verá un móvil
// de verdad.

const { chromium } = require("playwright");
const fs = require("node:fs");
const { conCuenta } = require("./cuenta-falsa.cjs");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3000")).replace(/\/$/, "");
const MOBILE = option("movil", false) === true;
/** Cuántas veces más lenta va la CPU en --movil (4 = gama media, 6 = móvil lento). */
const CPU_RATE = Number(option("cpu", 4));
const PDF = option("pdf", null);
const OUT = option("salida", null);

function instrument() {
  const data = { longTasks: [], events: [] };
  window.__uso = data;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) data.longTasks.push({ start: entry.startTime, duration: entry.duration });
  }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.interactionId) data.events.push({ name: entry.name, duration: entry.duration });
    }
  }).observe({ type: "event", durationThreshold: 16, buffered: true });
}

async function newPage(browser) {
  const context = await browser.newContext({
    viewport: MOBILE ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    isMobile: MOBILE,
    hasTouch: MOBILE,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  await page.addInitScript(instrument);
  if (MOBILE) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
  }
  return { context, page };
}

/** Tareas largas desde `since` (ms de la página). */
async function tasksSince(page, since) {
  const tasks = await page.evaluate((from) => window.__uso.longTasks.filter((task) => task.start >= from), since);
  return {
    blocked: Math.round(tasks.reduce((sum, task) => sum + task.duration, 0)),
    longest: Math.round(tasks.reduce((max, task) => Math.max(max, task.duration), 0)),
  };
}

async function step(browser, name, run) {
  const { context, page } = await newPage(browser);
  try {
    const result = await run(page, context);
    console.log(`${name.padEnd(36)} ${JSON.stringify(result)}`);
    return { paso: name, ...result };
  } finally {
    await context.close();
  }
}

async function openExample(page, example, cardId) {
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.waitForTimeout(1000);
  const since = await page.evaluate(() => performance.now());
  const start = Date.now();
  await page.locator("li", { hasText: example }).getByRole("button", { name: "Ver este ejemplo" }).click();
  await page.locator(cardId).locator("[role=application][data-ready=true]").first().waitFor({ timeout: 180000 });
  const ms = Date.now() - start;
  await page.waitForTimeout(1500);
  return { hastaVer3dMs: ms, ...(await tasksSince(page, since)) };
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  results.push(await step(browser, "Planos: piso de ejemplo", (page) => openExample(page, "Piso de 3 dormitorios", "#modelo-de-la-instalacion")));
  results.push(await step(browser, "Planos: edificio de ejemplo", (page) => openExample(page, "Edificio de cuatro plantas", "#modelo-del-edificio")));
  if (PDF) {
    results.push(
      await step(browser, "Planos: leer PDF", async (page, context) => {
        // Abrir un plano propio pide cuenta
        await conCuenta(context, "proPlanos");
        await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
        await page.waitForTimeout(1000);
        const since = await page.evaluate(() => performance.now());
        const start = Date.now();
        await page.getByLabel("Archivos DXF o PDF del plano").setInputFiles(String(PDF));
        await page.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 180000 });
        const ms = Date.now() - start;
        await page.waitForTimeout(1500);
        return { hastaVer3dMs: ms, ...(await tasksSince(page, since)) };
      }),
    );
  }
  results.push(
    await step(browser, "Calculadora: escribir (E1)", async (page) => {
      await page.goto(`${BASE}/electricidad/caida-de-tension`, { waitUntil: "networkidle" });
      await page.waitForTimeout(1000);
      const input = page.locator("input[inputmode=decimal], input[type=number]").first();
      await input.click();
      await input.fill("");
      await page.keyboard.type("2345", { delay: 120 });
      await page.waitForTimeout(800);
      const events = await page.evaluate(() => window.__uso.events);
      const worst = events.reduce((max, event) => Math.max(max, event.duration), 0);
      return { peorRespuestaMs: Math.round(worst), eventos: events.length };
    }),
  );
  await browser.close();
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
})();
