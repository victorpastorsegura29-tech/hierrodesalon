// Medida de la carga de cada página en un navegador de verdad (Playwright).
//
// Abre cada página como una primera visita (sin caché ni service worker) y
// apunta: JavaScript descargado (comprimido, como viaja por la red), primer
// contenido pintado (FCP), mayor contenido pintado (LCP), tiempo bloqueado
// por tareas largas (TBT, desde FCP hasta que la página se queda quieta) y la
// tarea más larga. En --movil emula un móvil de gama media: 390 × 844, CPU
// cuatro veces más lenta y red 4G lenta (150 ms, 1,6 Mbit/s), lo mismo que usa
// Lighthouse en su prueba de móvil.
//
// No entra en `npx vitest run`. Se lanza a mano con la web compilada
// (`npx next build && npx next start -p 3100`):
//
//   node tests/navegador/medir-carga.cjs --url http://localhost:3100
//   node tests/navegador/medir-carga.cjs --url http://localhost:3100 --movil
//
// Opciones: --cpu n (con --movil; 6 = móvil lento), --veces n (repite cada página y da la mediana; por defecto 3),
// --paginas /,/planos (solo esas) y --salida archivo.json.

const { chromium } = require("playwright");
const fs = require("node:fs");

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
const RUNS = Number(option("veces", 3));
const OUT = option("salida", null);
const PAGES = option("paginas", null)
  ? String(option("paginas")).split(",")
  : [
      "/",
      "/electricidad",
      "/electricidad/caida-de-tension",
      "/electricidad/seccion-de-cable",
      "/electricidad/circuitos-vivienda",
      "/electricidad/autoconsumo-baterias",
      "/electricidad/etiquetas-cuadro",
      "/ict/niveles-de-senal",
      "/ict/orientacion-parabolica",
      "/planos",
      "/planos/bloques",
      "/documentos",
      "/presupuesto",
      "/agenda",
    ];

/** Se inyecta antes que nada: recoge FCP, LCP y tareas largas. */
function instrument() {
  const data = { fcp: null, lcp: null, longTasks: [] };
  window.__carga = data;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (entry.name === "first-contentful-paint") data.fcp = entry.startTime;
  }).observe({ type: "paint", buffered: true });
  new PerformanceObserver((list) => {
    const entries = list.getEntries();
    data.lcp = entries[entries.length - 1].startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) data.longTasks.push({ start: entry.startTime, duration: entry.duration });
  }).observe({ type: "longtask", buffered: true });
}

async function measure(browser, path) {
  const context = await browser.newContext({
    viewport: MOBILE ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    isMobile: MOBILE,
    hasTouch: MOBILE,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  await page.addInitScript(instrument);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  if (MOBILE) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
  }
  let jsBytes = 0;
  const types = new Map();
  cdp.on("Network.responseReceived", (event) => types.set(event.requestId, event.type));
  cdp.on("Network.loadingFinished", (event) => {
    if (types.get(event.requestId) === "Script") jsBytes += event.encodedDataLength;
  });
  const start = Date.now();
  await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 });
  const loadMs = Date.now() - start;
  // Espera a que el hilo principal se quede quieto (2 s sin tareas largas).
  let quietSince = Date.now();
  let seen = 0;
  while (Date.now() - quietSince < 2000 && Date.now() - start < 60000) {
    await page.waitForTimeout(250);
    const count = await page.evaluate(() => window.__carga.longTasks.length);
    if (count !== seen) {
      seen = count;
      quietSince = Date.now();
    }
  }
  const data = await page.evaluate(() => window.__carga);
  const fcp = data.fcp ?? 0;
  let tbt = 0;
  let longest = 0;
  for (const task of data.longTasks) {
    longest = Math.max(longest, task.duration);
    const end = task.start + task.duration;
    if (end <= fcp) continue;
    const from = Math.max(task.start, fcp);
    tbt += Math.max(0, end - from - 50);
  }
  await context.close();
  return { jsKB: jsBytes / 1024, fcp, lcp: data.lcp ?? 0, tbt, longest, loadMs };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const path of PAGES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await measure(browser, path));
    const row = { pagina: path };
    for (const key of Object.keys(runs[0])) row[key] = Math.round(median(runs.map((run) => run[key])));
    results.push(row);
    console.log(
      `${path.padEnd(38)} JS ${String(row.jsKB).padStart(5)} KB  FCP ${String(row.fcp).padStart(5)}  LCP ${String(row.lcp).padStart(5)}  TBT ${String(row.tbt).padStart(5)}  tarea máx ${String(row.longest).padStart(5)} ms`,
    );
  }
  await browser.close();
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
})();
