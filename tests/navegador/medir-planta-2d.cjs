// Medida de la planta 2D del edificio en un móvil (Playwright): un edificio de
// ocho plantas generado al azar, 390 × 844, pantalla doble y CPU cuatro veces
// más lenta. Mide cuánto dura cada imagen al arrastrar y al pellizcar, cuánto
// trabaja el hilo principal en todo el gesto (contando lo que se pinta al
// soltar), y mira si durante el gesto el dibujo se mueve con `transform` (sin
// volver a pintar el SVG) y si el `viewBox` se fija al soltar. El tiempo de
// cada imagen varía bastante de una pasada a otra en un equipo sin tarjeta
// gráfica; el trabajo del hilo principal es más estable.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha
// (`npx next build && npx next start`, o `npm run dev`):
//
//   EDIFICIO8_DIR=/tmp/edificio8 npx vitest run tests/planos/edificio-ocho-plantas.test.ts
//   node tests/navegador/medir-planta-2d.cjs --url http://localhost:3000 --dxf /tmp/edificio8
//
// Opciones: --salida archivo.json (guarda los datos), --captura archivo.png,
// --cpu n (por defecto 4) y --cabeza (abre la ventana del navegador). Una
// imagen «lenta» es la que pasa de 17 ms (a 60 imágenes por segundo, una
// imagen dura 16,7 ms).

const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3000")).replace(/\/$/, "");
const DXF_DIR = String(option("dxf", "/tmp/edificio8"));
const OUT = option("salida", null);
const SHOT = option("captura", null);
const CPU = Number(option("cpu", 4));
const HEADED = option("cabeza", false) === true;

/** Mediana, percentil 90, máximo e imágenes lentas de una lista de duraciones. */
function summary(frames) {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
  return {
    imagenes: frames.length,
    medianaMs: Number(at(0.5).toFixed(1)),
    p90Ms: Number(at(0.9).toFixed(1)),
    maximoMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(1)),
    lentas: frames.filter((frame) => frame > 17).length,
  };
}

(async () => {
  const files = fs
    .readdirSync(DXF_DIR)
    .filter((name) => name.toLowerCase().endsWith(".dxf"))
    .map((name) => path.join(DXF_DIR, name));
  if (files.length === 0) throw new Error(`No hay DXF en ${DXF_DIR}`);
  const browser = await chromium.launch({ headless: !HEADED, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.locator('input[aria-label="Archivos DXF o PDF del plano"]').setInputFiles(files);
  const card = page.locator("#modelo-del-edificio");
  await card.waitFor({ timeout: 180000 });
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 180000 });
  await card.getByRole("button", { name: "Planta", exact: true }).first().click();
  const plan = card.locator('[role=group][aria-label^="Plantas del edificio en planta"]');
  await plan.waitFor({ timeout: 60000 });
  await plan.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const facts = await plan.evaluate((root) => ({
    plantas: Number(root.dataset.floors),
    trazos: root.querySelectorAll("path").length,
  }));

  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  await cdp.send("Performance.enable");
  /** Tiempos acumulados del hilo principal (en segundos). */
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((metric) => [metric.name, metric.value]));
  const box = await plan.boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  // Acercar primero (pellizco) para que haya algo que arrastrar.
  await touch("touchStart", [
    [cx - 40, cy],
    [cx + 40, cy],
  ]);
  for (let i = 1; i <= 10; i++)
    await touch("touchMove", [
      [cx - 40 - i * 8, cy],
      [cx + 40 + i * 8, cy],
    ]);
  await touch("touchEnd", []);
  await page.waitForTimeout(1500);

  /** Mide un gesto: cuánto dura cada imagen y qué hace el dibujo mientras tanto. */
  const measure = async (gesture) => {
    await plan.evaluate((root) => {
      const svg = root.querySelector("svg");
      const probe = { frames: [], moved: 0, viewBoxChanges: 0, startViewBox: svg?.getAttribute("viewBox") ?? "", stop: false };
      window.__planta = probe;
      let last = performance.now();
      let viewBox = probe.startViewBox;
      const loop = (time) => {
        probe.frames.push(time - last);
        last = time;
        if (svg?.style.transform) probe.moved++;
        const now = svg?.getAttribute("viewBox") ?? "";
        if (now !== viewBox) {
          probe.viewBoxChanges++;
          viewBox = now;
        }
        if (!probe.stop) requestAnimationFrame(loop);
      };
      requestAnimationFrame((time) => {
        last = time;
        requestAnimationFrame(loop);
      });
    });
    const before = await metrics();
    const start = Date.now();
    await gesture();
    const during = await page.evaluate(() => ({ viewBoxChanges: window.__planta.viewBoxChanges, moved: window.__planta.moved }));
    const gestureMs = Date.now() - start;
    await page.waitForTimeout(900);
    const after = await metrics();
    const spent = (name) => Math.round((after[name] - before[name]) * 1000);
    const result = await plan.evaluate((root) => {
      const probe = window.__planta;
      probe.stop = true;
      const svg = root.querySelector("svg");
      return { frames: probe.frames, changed: (svg?.getAttribute("viewBox") ?? "") !== probe.startViewBox, transformAfter: svg?.style.transform ?? "" };
    });
    return {
      gestoMs: gestureMs,
      ...summary(result.frames),
      hiloPrincipalMs: spent("TaskDuration"),
      javascriptMs: spent("ScriptDuration"),
      estiloYMaquetaMs: spent("RecalcStyleDuration") + spent("LayoutDuration"),
      imagenesConTransform: during.moved,
      viewBoxCambiaDuranteElGesto: during.viewBoxChanges,
      viewBoxFijadoAlSoltar: result.changed,
      transformQuitadoAlSoltar: result.transformAfter === "",
    };
  };

  const drag = await measure(async () => {
    await touch("touchStart", [[cx, cy]]);
    for (let i = 1; i <= 30; i++) await touch("touchMove", [[cx - i * 6, cy - i * 3]]);
    await touch("touchEnd", []);
  });
  const pinch = await measure(async () => {
    await touch("touchStart", [
      [cx - 40, cy],
      [cx + 40, cy],
    ]);
    for (let i = 1; i <= 20; i++)
      await touch("touchMove", [
        [cx - 40 - i * 3, cy],
        [cx + 40 + i * 3, cy],
      ]);
    await touch("touchEnd", []);
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  if (SHOT) await page.screenshot({ path: String(SHOT) });

  const report = { url: BASE, cpu: CPU, ...facts, arrastre: drag, pellizco: pinch, errores: errors.slice(0, 10) };
  console.log(JSON.stringify(report, null, 2));
  if (OUT) fs.writeFileSync(String(OUT), JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
