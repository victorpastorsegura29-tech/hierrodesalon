// Medida del visor 3D del edificio en un navegador de verdad (Playwright).
//
// Cuenta lo que cuesta cada cambio en el edificio de ejemplo: contextos WebGL
// creados, llamadas de dibujo por imagen, programas de sombreado nuevos,
// tareas largas del hilo principal (más de 50 ms) y tiempo de JavaScript, y
// mira si la cámara se ha movido. Pasos: abrir el edificio, girar 2 s, elegir
// una planta, volver a todo el edificio, cambiar a telecomunicaciones,
// cambiar de tema y separar las plantas.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha
// (`npx next build && npx next start`, o `npm run dev`):
//
//   node tests/navegador/medir-visor.cjs --url http://localhost:3000
//   node tests/navegador/medir-visor.cjs --url http://localhost:3000 --movil
//
// Opciones: --cpu n (con --movil; 6 = móvil lento), --vivienda (mide el piso de ejemplo: abrir, girar, ocultar un
// circuito, elegir otro y cambiar de tema), --sin-muebles, --movil (390 × 844, CPU cuatro
// veces más lenta y toques de verdad), --salida archivo.json (guarda los datos), --pausa ms (espera tras
// cada paso; por defecto 3000) y --cabeza (abre la ventana del navegador).
// Necesita Playwright (`require("playwright")`). En un equipo sin tarjeta
// gráfica el 3D va con SwiftShader y los tiempos salen mucho peores que en
// uno normal: lo que importa es comparar antes y después.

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
const OUT = option("salida", null);
const PAUSE_MS = Number(option("pausa", 3000));
const HEADED = option("cabeza", false) === true;
/** Con --vivienda se mide el piso de ejemplo en lugar del edificio. */
const DWELLING = option("vivienda", false) === true;
/** Mide sin los muebles, para compararlo con lo que cuestan puestos. */
const BARE = option("sin-muebles", false) === true;

/** Se inyecta en la página antes que nada: envuelve WebGL para contar. */
function instrument() {
  const stats = { contexts: 0, draws: 0, programs: 0, frames: [], longTasks: [] };
  window.__medida = stats;
  const seen = new WeakSet();
  const wrapGetContext = (proto) => {
    const original = proto.getContext;
    proto.getContext = function (type, ...rest) {
      const context = original.call(this, type, ...rest);
      if (context && /webgl/i.test(String(type)) && !seen.has(context)) {
        seen.add(context);
        stats.contexts++;
      }
      return context;
    };
  };
  wrapGetContext(HTMLCanvasElement.prototype);
  if (typeof OffscreenCanvas !== "undefined") wrapGetContext(OffscreenCanvas.prototype);
  for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype]) {
    if (!proto) continue;
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements"]) {
      const original = proto[name];
      if (typeof original !== "function") continue;
      proto[name] = function (...args) {
        stats.draws++;
        return original.apply(this, args);
      };
    }
    const link = proto.linkProgram;
    proto.linkProgram = function (program) {
      stats.programs++;
      return link.call(this, program);
    };
  }
  // Llamadas de dibujo de cada imagen: lo que se ha dibujado entre dos fotogramas.
  let last = 0;
  const loop = () => {
    const drawn = stats.draws - last;
    if (drawn > 0) stats.frames.push({ t: performance.now(), draws: drawn });
    last = stats.draws;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) stats.longTasks.push({ t: entry.startTime, d: entry.duration });
    }).observe({ type: "longtask", buffered: true });
  } catch {
    // Sin tareas largas en este navegador.
  }
}

const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

async function main() {
  const browser = await chromium.launch({
    headless: !HEADED,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  const context = await browser.newContext(
    MOBILE
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: "no-preference" }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference" },
  );
  await context.addInitScript(instrument);
  if (BARE) await context.addInitScript(() => localStorage.setItem("instalacalc-visor-muebles", "no"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");

  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle" });
  // El tema de partida, claro, para que el cambio de tema sea siempre a oscuro.
  await page.evaluate(() => {
    localStorage.setItem("tema", "light");
    document.documentElement.setAttribute("data-theme", "light");
  });
  if (MOBILE) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });

  const metric = async (name) => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    return metrics.find((item) => item.name === name)?.value ?? 0;
  };
  const card = page.locator(DWELLING ? "#modelo-de-la-instalacion" : "#modelo-del-edificio");
  const viewer = card.locator("[role=application]").first();
  const camera = async () =>
    viewer.evaluate((element) => element.dataset.camera ?? `distancia ${element.dataset.distance ?? "?"}`).catch(() => "?");
  const press = async (locator) => {
    if (MOBILE) await locator.tap();
    else await locator.click();
  };

  const results = [];
  const step = async (name, action, { keepCamera = true } = {}) => {
    const before = await page.evaluate(() => {
      const stats = window.__medida;
      return { contexts: stats.contexts, programs: stats.programs, frames: stats.frames.length, longTasks: stats.longTasks.length, t: performance.now() };
    });
    const cameraBefore = keepCamera ? await camera() : null;
    const scriptBefore = await metric("ScriptDuration");
    const taskBefore = await metric("TaskDuration");
    await action();
    await page.waitForTimeout(PAUSE_MS);
    // Que no quede nada a medias: espera a que deje de pintar (como mucho 8 s más).
    for (let i = 0; i < 16; i++) {
      const busy = await page.evaluate(() => {
        const frames = window.__medida.frames;
        return frames.length > 0 && performance.now() - frames[frames.length - 1].t < 400;
      });
      if (!busy) break;
      await page.waitForTimeout(500);
    }
    const after = await page.evaluate((from) => {
      const stats = window.__medida;
      return {
        contexts: stats.contexts - from.contexts,
        programs: stats.programs - from.programs,
        frames: stats.frames.slice(from.frames).map((frame) => frame.draws),
        longTasks: stats.longTasks.slice(from.longTasks).map((task) => task.d),
      };
    }, before);
    const cameraAfter = keepCamera ? await camera() : null;
    const row = {
      paso: name,
      contextosNuevos: after.contexts,
      programasNuevos: after.programs,
      imagenes: after.frames.length,
      llamadasPorImagen: { mediana: median(after.frames), maximo: Math.max(0, ...after.frames) },
      tareasLargas: { cuantas: after.longTasks.length, maximoMs: Math.round(Math.max(0, ...after.longTasks)), totalMs: Math.round(after.longTasks.reduce((sum, value) => sum + value, 0)) },
      javascriptMs: Math.round(((await metric("ScriptDuration")) - scriptBefore) * 1000),
      tareasMs: Math.round(((await metric("TaskDuration")) - taskBefore) * 1000),
      camara: keepCamera ? (cameraBefore === cameraAfter ? "quieta" : "movida") : "—",
    };
    results.push(row);
    console.log(JSON.stringify(row));
  };

  const box = async () => {
    const bounds = await viewer.boundingBox();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  };

  await step(
    DWELLING ? "Abrir la vivienda" : "Abrir el edificio",
    async () => {
      const example = page.locator("li", { hasText: DWELLING ? "Piso de 3 dormitorios" : "Edificio de cuatro plantas" }).getByRole("button", { name: "Ver este ejemplo" });
      await press(example);
      await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 120000 });
    },
    { keepCamera: false },
  );
  await viewer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);

  await step(
    "Girar 2 s",
    async () => {
      const center = await box();
      const start = Date.now();
      if (MOBILE) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: center.x, y: center.y }] });
        let x = center.x;
        while (Date.now() - start < 2000) {
          x += 3;
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: center.y + Math.sin((x - center.x) / 30) * 10 }] });
          await page.waitForTimeout(16);
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.mouse.move(center.x, center.y);
        await page.mouse.down();
        let x = center.x;
        while (Date.now() - start < 2000) {
          x += 3;
          await page.mouse.move(x, center.y + Math.sin((x - center.x) / 30) * 10);
          await page.waitForTimeout(16);
        }
        await page.mouse.up();
      }
    },
    { keepCamera: false },
  );

  if (DWELLING) {
    const legend = card.getByRole("list", { name: "Circuitos que se dibujan" });
    await step("Ocultar un circuito", () => press(legend.getByRole("button", { name: /^C2/ })));
    await step("Elegir un circuito en la tabla", () => press(page.getByRole("button", { name: "Ver en el modelo" }).first()), { keepCamera: false });
    await step("Cambiar de tema", () => press(page.getByRole("button", { name: "Cambiar entre modo claro y modo oscuro" }).locator("visible=true").first()));
    return finish();
  }

  const floors = page.getByRole("group", { name: "Plantas que se ven" });
  await step("Elegir la planta 1ª", () => press(floors.getByRole("button", { name: /Planta 1ª/ })));
  await step("Volver a todo el edificio", () => press(floors.getByRole("button", { name: "Todo el edificio" })));
  await step("Cambiar a telecomunicaciones", () => press(page.locator("label", { hasText: "Telecomunicaciones" }).first()));
  await step("Cambiar de tema", () => press(page.getByRole("button", { name: "Cambiar entre modo claro y modo oscuro" }).locator("visible=true").first()));
  await step("Separar plantas", () => press(card.getByRole("button", { name: "Separar plantas" })));
  return finish();

  async function finish() {
  const total = await page.evaluate(() => ({ contexts: window.__medida.contexts, programs: window.__medida.programs }));
  const summary = { url: BASE, movil: MOBILE, contextosEnTotal: total.contexts, programasEnTotal: total.programs, errores: errors, pasos: results };
  console.log(JSON.stringify({ contextosEnTotal: total.contexts, programasEnTotal: total.programs, errores: errors.length }));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
