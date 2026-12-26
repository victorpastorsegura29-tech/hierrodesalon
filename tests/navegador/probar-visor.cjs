// Pruebas del visor 3D y de la planta 2D en un navegador de verdad
// (Playwright): cada gesto, cada vista, el corte, los modos, el recorrido,
// «Ver de cerca», la pantalla completa, el enlace entre el 3D y la planta, lo
// elegido en una y otra, la inercia y los rótulos, y los errores de la consola.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha
// (`npx next build && npx next start`, o `npm run dev`):
//
//   node tests/navegador/probar-visor.cjs --url http://localhost:3000
//   node tests/navegador/probar-visor.cjs --url http://localhost:3000 --movil
//
// Opciones: --movil (390 × 844, CPU cuatro veces más lenta y toques de
// verdad con uno y dos dedos), --solo vivienda|edificio|fachada|herramientas (una sola
// parte: herramientas es medir, el plano de situación y guardar la imagen) y
// --cabeza (abre la ventana del navegador). Escribe «bien» o «FALLO» en cada
// comprobación y termina con error si alguna falla. En un equipo sin tarjeta
// gráfica el 3D va con SwiftShader: es lento, pero las comprobaciones no
// dependen del tiempo de cada imagen.

const { readFileSync } = require("node:fs");
const { chromium } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3000")).replace(/\/$/, "");
const MOBILE = option("movil", false) === true;
const ONLY = option("solo", null);
const HEADED = option("cabeza", false) === true;

const DWELLING_EXAMPLE = "Piso de 3 dormitorios";
const BUILDING_EXAMPLE = "Edificio de cuatro plantas";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Cuenta los contextos WebGL que se crean (tiene que haber uno solo). */
function instrument() {
  const stats = { contexts: 0, draws: 0 };
  window.__prueba = stats;
  const seen = new WeakSet();
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const context = original.call(this, type, ...rest);
    if (context && /webgl/i.test(String(type)) && !seen.has(context)) {
      seen.add(context);
      stats.contexts++;
    }
    return context;
  };
  const proto = window.WebGL2RenderingContext?.prototype;
  if (proto) {
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
      const draw = proto[name];
      proto[name] = function (...args) {
        stats.draws++;
        return draw.apply(this, args);
      };
    }
  }
}

/** Llamadas de dibujo de una imagen mientras el modelo gira (la que más tiene de unas cuantas seguidas). */
async function drawsPerFrame(page, cardId) {
  return page.evaluate(async (id) => {
    const stats = window.__prueba;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    await frame();
    document.querySelector(`${id} [role=application]`)?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    let most = 0;
    let last = stats.draws;
    for (let i = 0; i < 6; i++) {
      await frame();
      most = Math.max(most, stats.draws - last);
      last = stats.draws;
    }
    return most;
  }, cardId);
}

function parseCamera(text) {
  const [x, y, z, yaw, pitch, half] = String(text).split(",");
  return { x: Number(x), y: Number(y), z: Number(z), yaw: Number(yaw), pitch: Number(pitch), half: half === "p" ? null : Number(half) };
}

const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
const moved = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const sameCamera = (a, b, tolerance = 0.02) => moved(a, b) <= tolerance * 10 && near(a.yaw, b.yaw, tolerance) && near(a.pitch, b.pitch, tolerance) && (a.half === null) === (b.half === null) && (a.half === null || near(a.half, b.half, tolerance * 10));

class Viewer {
  constructor(page, card) {
    this.page = page;
    this.card = card;
    this.root = card.locator("[role=application]").first();
  }

  async data(name) {
    return this.root.getAttribute(`data-${name}`);
  }

  async camera() {
    return parseCamera(await this.data("camera"));
  }

  async box() {
    return this.root.boundingBox();
  }

  /** Espera a que la cámara se quede quieta (un vuelo o una inercia han terminado). */
  async settle(quietMs = 700, maxMs = 12000) {
    const start = Date.now();
    let last = await this.data("camera");
    let since = Date.now();
    while (Date.now() - start < maxMs) {
      await this.page.waitForTimeout(100);
      const now = await this.data("camera");
      if (now !== last) {
        last = now;
        since = Date.now();
      } else if (Date.now() - since >= quietMs) return true;
    }
    return false;
  }

  /** Espera a que un dato del visor valga lo que se dice (los muebles, por ejemplo, llegan un poco después). */
  async until(name, value, maxMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      if (((await this.data(name)) ?? "") === value) return true;
      await this.page.waitForTimeout(60);
    }
    return false;
  }

  /** Espera a que el visor haya pintado al menos dos imágenes más. */
  async frames(count = 2) {
    await this.page.evaluate(
      (n) =>
        new Promise((resolve) => {
          let left = n;
          const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
          requestAnimationFrame(step);
        }),
      count,
    );
  }

  /** Lo que hay bajo el ratón en (x, y) (tubo o mecanismo), o "". */
  async hoverAt(x, y) {
    await this.page.mouse.move(x + 1, y);
    await this.page.mouse.move(x, y);
    await this.frames(3);
    return (await this.data("hover")) ?? "";
  }

  /** Busca un tubo en pantalla recorriendo una rejilla. */
  async findTube(wantCircuit = true) {
    const box = await this.box();
    for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7, 0.45, 0.55, 0.35, 0.65]) {
      for (let fx = 0.2; fx <= 0.8; fx += 0.025) {
        const x = Math.round(box.x + box.width * fx);
        const y = Math.round(box.y + box.height * fy);
        const hover = await this.hoverAt(x, y);
        if (hover && (!wantCircuit || !hover.startsWith("punto-"))) return { x, y, hover };
      }
    }
    return null;
  }

  /** Busca en pantalla un punto cuya ficha se titule `title` y lo deja elegido. */
  async findPoint(title) {
    const box = await this.box();
    const seen = new Set();
    for (let fy = 0.2; fy <= 0.85; fy += 0.03) {
      for (let fx = 0.15; fx <= 0.85; fx += 0.02) {
        const x = Math.round(box.x + box.width * fx);
        const y = Math.round(box.y + box.height * fy);
        const hover = await this.hoverAt(x, y);
        if (!hover.startsWith("punto-") || seen.has(hover)) continue;
        seen.add(hover);
        const tip = await this.card.locator("[role=application]").first().innerText();
        if (tip.includes(title)) return { x, y, hover };
      }
    }
    return null;
  }

  async key(name) {
    await this.root.focus();
    await this.page.keyboard.press(name);
  }
}

/** Espera a que la página deje de desplazarse: los saltos a un ancla son suaves. */
async function scrollSettled(page) {
  let last = -1;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const y = await page.evaluate(() => window.scrollY);
    if (y === last) break;
    last = y;
  }
}

async function openExample(page, name, cardId) {
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.locator("li", { hasText: name }).getByRole("button", { name: "Ver este ejemplo" }).click();
  const card = page.locator(cardId);
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 180000 });
  await card.scrollIntoViewIfNeeded();
  const viewer = new Viewer(page, card);
  await viewer.settle();
  return viewer;
}

/** En el móvil la barra puede ir plegada tras «Herramientas» («Más» si no cabe): la despliega. */
async function unfoldTools(page) {
  const folded = page.getByRole("button", { name: /^(Herramientas|Más)$/, expanded: false }).locator("visible=true").first();
  if ((await folded.count()) > 0) await folded.tap();
}

/** Toques con varios dedos por el protocolo de Chrome (Playwright solo trae toques de un dedo). */
async function touch(cdp, type, points) {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
}

/**
 * Arrastre rápido con el ratón con la hora de cada evento puesta a mano: con
 * SwiftShader cada imagen tarda mucho y, sin esto, los eventos saldrían
 * separados por lo que tarda la imagen y no por lo que tarda la mano.
 */
async function flick(cdp, from, to, ms = 40, steps = 4) {
  const t0 = Date.now() / 1000;
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from[0], y: from[1], button: "left", buttons: 1, clickCount: 1, timestamp: t0 });
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k, button: "left", buttons: 1, timestamp: t0 + (ms / 1000) * k });
  }
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], button: "left", buttons: 0, clickCount: 1, timestamp: t0 + ms / 1000 + 0.004 });
}

/** Mueve los dedos de `from` a `to`. Con `holdMs`, se quedan quietos ese rato antes de soltar (sin inercia). */
async function fingers(cdp, from, to, steps = 8, holdMs = 0) {
  await touch(cdp, "touchStart", from);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await touch(
      cdp,
      "touchMove",
      from.map(([x, y], k) => [x + (to[k][0] - x) * t, y + (to[k][1] - y) * t]),
    );
  }
  if (holdMs > 0) await new Promise((resolve) => setTimeout(resolve, holdMs));
  await touch(cdp, "touchEnd", []);
}

/** Lo mismo, deprisa y con la hora de cada toque puesta a mano (como `flick` con el ratón). */
async function quickFingers(cdp, from, to, ms = 60, steps = 4) {
  const t0 = Date.now() / 1000;
  const send = (type, points, at) =>
    cdp.send("Input.dispatchTouchEvent", { type, timestamp: at, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
  await send("touchStart", from, t0);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await send("touchMove", from.map(([x, y], j) => [x + (to[j][0] - x) * k, y + (to[j][1] - y) * k]), t0 + (ms / 1000) * k);
  }
  await send("touchEnd", [], t0 + ms / 1000 + 0.004);
}

/** Distancia más corta entre las dos líneas de mira (por el centro de la imagen) de dos cámaras. */
function sightGap(a, b) {
  const forward = (c) => [-Math.sin(c.yaw) * Math.cos(c.pitch), -Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const u = forward(a);
  const v = forward(b);
  const w = [a.x - b.x, a.y - b.y, a.z - b.z];
  const n = cross(u, v);
  const length = Math.hypot(...n);
  if (length < 1e-6) return Math.hypot(...cross(w, u));
  return Math.abs(dot(w, n)) / length;
}

// ---------------------------------------------------------------------------
// Vivienda: gestos, vistas, corte, modos, recorrido, «Ver de cerca»
// ---------------------------------------------------------------------------

async function dwellingDesktop(page) {
  const viewer = await openExample(page, DWELLING_EXAMPLE, "#modelo-de-la-instalacion");
  const card = viewer.card;
  const page_ = page;
  await viewer.key("Home");
  await viewer.settle();
  const home = await viewer.camera();
  check("La vivienda se abre en perspectiva", (await viewer.data("view")) === "perspective" && home.half === null);

  // Girar alrededor de lo señalado: lo que hay bajo el ratón sigue ahí después de girar.
  const tube = await viewer.findTube();
  check("Se encuentra un tubo bajo el ratón", tube !== null, tube?.hover);
  if (tube) {
    const before = await viewer.camera();
    await page_.mouse.move(tube.x, tube.y);
    await page_.mouse.down();
    await page_.mouse.move(tube.x + 110, tube.y + 45, { steps: 14 });
    await page_.waitForTimeout(250);
    await page_.mouse.up();
    await viewer.settle();
    const after = await viewer.camera();
    const still = await viewer.hoverAt(tube.x, tube.y);
    check("Arrastrar gira el modelo", Math.abs(after.yaw - before.yaw) > 0.3, `giro ${(after.yaw - before.yaw).toFixed(2)} rad`);
    check("El giro es alrededor de lo señalado (el tubo sigue bajo el ratón)", still === tube.hover, `${tube.hover} → ${still || "nada"}`);

    // Acercar hacia el cursor: lo que hay bajo el ratón sigue ahí y la cámara está más cerca.
    const far = await viewer.camera();
    await page_.mouse.move(tube.x, tube.y);
    for (let i = 0; i < 3; i++) {
      await page_.mouse.wheel(0, -100);
      await page_.waitForTimeout(250);
    }
    await viewer.settle();
    const closer = await viewer.camera();
    const stillAfterZoom = await viewer.hoverAt(tube.x, tube.y);
    check("La rueda acerca", moved(closer, far) > 0.3, `${moved(closer, far).toFixed(2)} m`);
    check("Se acerca hacia el cursor (el tubo sigue bajo el ratón)", stillAfterZoom === tube.hover, `${tube.hover} → ${stillAfterZoom || "nada"}`);
  }

  // Desplazar con el botón derecho y con Mayús: la cámara se mueve sin girar.
  const box = await viewer.box();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  for (const how of ["botón derecho", "Mayús y arrastrar"]) {
    await viewer.key("Home");
    await viewer.settle();
    const before = await viewer.camera();
    await page_.mouse.move(cx, cy);
    if (how === "Mayús y arrastrar") await page_.keyboard.down("Shift");
    await page_.mouse.down({ button: how === "botón derecho" ? "right" : "left" });
    await page_.mouse.move(cx + 120, cy + 30, { steps: 10 });
    await page_.waitForTimeout(250);
    await page_.mouse.up({ button: how === "botón derecho" ? "right" : "left" });
    if (how === "Mayús y arrastrar") await page_.keyboard.up("Shift");
    await viewer.settle();
    const after = await viewer.camera();
    check(`Desplazar con ${how}`, moved(after, before) > 0.3 && near(after.yaw, before.yaw, 0.002) && near(after.pitch, before.pitch, 0.002), `${moved(after, before).toFixed(2)} m, giro ${(after.yaw - before.yaw).toFixed(3)}`);
  }

  // Inercia: al soltar un arrastre rápido, el giro sigue un poco más.
  const cdp = await page_.context().newCDPSession(page_);
  await viewer.key("Home");
  await viewer.settle();
  {
    const before = await viewer.camera();
    await flick(cdp, [cx - 60, cy], [cx, cy]);
    await viewer.settle();
    const after = await viewer.camera();
    // Sin inercia, 60 píxeles giran 2π · 60 · 0,9 / alto.
    const drag = (2 * Math.PI * 60 * 0.9) / box.height;
    check("Inercia corta al soltar", Math.abs(after.yaw - before.yaw) > drag * 1.05, `arrastre ${drag.toFixed(2)} rad, giro total ${Math.abs(after.yaw - before.yaw).toFixed(2)} rad`);
  }
  // Tocar para la inercia.
  await viewer.key("Home");
  await viewer.settle();
  {
    await flick(cdp, [cx - 60, cy], [cx, cy]);
    await page_.mouse.move(cx, cy);
    await page_.mouse.down({ button: "right" });
    const stopped = await viewer.camera();
    await page_.waitForTimeout(600);
    const later = await viewer.camera();
    await page_.mouse.up({ button: "right" });
    check("Un toque para la inercia", near(stopped.yaw, later.yaw, 0.03), `${(later.yaw - stopped.yaw).toFixed(3)} rad después de tocar`);
  }

  // Teclado.
  await viewer.key("Home");
  await viewer.settle();
  {
    const start = await viewer.camera();
    await viewer.key("ArrowLeft");
    await viewer.frames(3);
    const turned = await viewer.camera();
    check("Las flechas giran", near(Math.abs(turned.yaw - start.yaw), 0.12, 0.01), `${(turned.yaw - start.yaw).toFixed(3)} rad`);
    await viewer.key("Shift+ArrowLeft");
    await viewer.frames(3);
    const panned = await viewer.camera();
    check("Mayús y flechas desplazan", moved(panned, turned) > 0.05 && near(panned.yaw, turned.yaw, 0.001));
    const beforeZoom = await viewer.camera();
    await viewer.key("+");
    await viewer.settle();
    const zoomed = await viewer.camera();
    await viewer.key("-");
    await viewer.settle();
    const unzoomed = await viewer.camera();
    check("+ acerca y − aleja", Number(await viewer.data("distance")) > 0 && moved(zoomed, beforeZoom) > 0.2 && moved(unzoomed, zoomed) > 0.2);
    await viewer.key("Home");
    await viewer.settle();
    check("Inicio recoloca", sameCamera(await viewer.camera(), home), JSON.stringify(await viewer.camera()));
    const views = ["perspective", "top", "front", "back", "left", "right", "iso"];
    for (let i = 0; i < views.length; i++) {
      await viewer.key(String(i + 1));
      await viewer.settle();
      const view = await viewer.data("view");
      const projection = await viewer.data("projection");
      check(`Tecla ${i + 1}: ${views[i]}`, view === views[i] && projection === (i === 0 ? "perspective" : "ortho"), `${view}, ${projection}`);
    }
  }

  // El mismo paso de zoom con la rueda, con el trackpad y con el teclado (en planta se mide justo).
  await viewer.key("2");
  await viewer.settle();
  {
    const base = await viewer.camera();
    await page_.mouse.move(cx, cy);
    await page_.mouse.wheel(0, -100);
    await viewer.settle();
    const wheel = await viewer.camera();
    for (let i = 0; i < 10; i++) await page_.mouse.wheel(0, -10);
    await viewer.settle();
    const pad = await viewer.camera();
    check("Un golpe de rueda acerca un 20 %", near(base.half / wheel.half, 1.2, 0.03), (base.half / wheel.half).toFixed(3));
    check("El trackpad acerca lo mismo con saltos pequeños", near(wheel.half / pad.half, 1.2, 0.03), (wheel.half / pad.half).toFixed(3));
  }

  // Doble clic: sobre algo se acerca y lo elige; en el vacío vuelve al encuadre.
  await viewer.key("1");
  await viewer.key("Home");
  await viewer.settle();
  {
    const found = await viewer.findTube();
    if (found) {
      const before = await viewer.camera();
      await page_.mouse.dblclick(found.x, found.y);
      await viewer.settle();
      const after = await viewer.camera();
      check("Doble clic sobre un tubo: lo elige y se acerca", (await viewer.data("selected")) !== "" && moved(after, before) > 0.3, await viewer.data("selected"));
      check("Con algo elegido, los muebles se aclaran", await viewer.until("furniture", "faint"), (await viewer.data("furniture")) || "sin muebles");
      await viewer.key("Escape");
      await viewer.frames(2);
      check("Esc suelta lo elegido", ((await viewer.data("selected")) ?? "") === "");
    } else check("Doble clic sobre un tubo", false, "no se encontró ningún tubo");
    // Desde otro punto de vista (girado un poco), doble clic en una esquina vacía.
    await viewer.key("Home");
    await viewer.settle();
    await viewer.key("ArrowLeft");
    await viewer.key("ArrowLeft");
    await viewer.settle();
    const turned = await viewer.camera();
    await page_.mouse.dblclick(box.x + 16, box.y + 16);
    await viewer.settle();
    check("Doble clic en el vacío vuelve al encuadre", !sameCamera(turned, home, 0.03) && sameCamera(await viewer.camera(), home, 0.03));
  }

  // Selector de vistas y cubo.
  await card.getByRole("button", { name: /^Vista:/ }).click();
  await card.getByRole("menuitemradio", { name: /Alzado frontal/ }).click();
  await viewer.settle();
  check("El desplegable elige el alzado frontal", (await viewer.data("view")) === "front");
  await viewer.key("1");
  await viewer.settle();
  await card.locator('[title="Planta"]').click({ force: true });
  await viewer.settle();
  check("La cara «Planta» del cubo lleva a la planta", (await viewer.data("view")) === "top");

  // Corte por altura.
  await card.getByRole("button", { name: "Corte", exact: true }).click();
  await viewer.frames(3);
  check("El corte empieza a 1,20 m", (await viewer.data("cut")) === "1.20", await viewer.data("cut"));
  await card.getByLabel(/Altura del corte/).focus();
  for (let i = 0; i < 4; i++) await page_.keyboard.press("ArrowRight");
  await viewer.frames(3);
  check("El deslizador sube el corte", (await viewer.data("cut")) === "1.40", await viewer.data("cut"));

  // Modos.
  for (const [name, value] of [["Rayos X", "xray"], ["Solo instalación", "install"], ["Normal", "normal"]]) {
    await card.getByRole("button", { name, exact: true }).click();
    await viewer.frames(2);
    check(`Modo ${name}`, (await viewer.data("display")) === value);
  }

  // Vista, corte y modo se recuerdan al pasar a la planta y volver.
  await card.getByRole("button", { name: "Rayos X", exact: true }).click();
  await viewer.key("3");
  await viewer.settle();
  await card.getByRole("button", { name: "Planta", exact: true }).first().click();
  await page_.waitForTimeout(800);
  await card.getByRole("button", { name: "3D", exact: true }).click();
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 60000 });
  await viewer.settle();
  check(
    "Vista, corte y modo se recuerdan al volver de la planta",
    (await viewer.data("view")) === "front" && (await viewer.data("cut")) === "1.40" && (await viewer.data("display")) === "xray",
    `${await viewer.data("view")}, ${await viewer.data("cut")}, ${await viewer.data("display")}`,
  );
  await card.getByRole("button", { name: "Corte", exact: true }).click();
  await card.getByRole("button", { name: "Normal", exact: true }).click();
  await viewer.key("1");
  await viewer.key("Home");
  await viewer.settle();

  // Muebles de ejemplo: salen con su nota, se quitan y se ponen con su botón, y no molestan al enseñar solo la instalación.
  {
    const toggle = card.getByRole("button", { name: "Muebles", exact: true });
    const note = viewer.root.getByText("Muebles de ejemplo: no salen del plano");
    check("La vivienda sale amueblada, con su nota", (await viewer.until("furniture", "on")) && (await note.isVisible()) && (await toggle.getAttribute("aria-pressed")) === "true");
    await toggle.click();
    check("«Muebles» los quita, y la nota también", (await viewer.until("furniture", "")) && !(await note.isVisible()) && (await toggle.getAttribute("aria-pressed")) === "false");
    check("Y se acuerda para la próxima vez", (await page_.evaluate(() => localStorage.getItem("instalacalc-visor-muebles"))) === "no");
    await toggle.click();
    check("Otra vez, y vuelven", await viewer.until("furniture", "on"));
    await card.getByRole("button", { name: "Solo instalación" }).click();
    check("En «Solo instalación» no hay muebles", await viewer.until("furniture", ""));
    await card.getByRole("button", { name: "Normal", exact: true }).click();
    await viewer.until("furniture", "on");
  }

  // De noche, con las lámparas encendidas, y un interruptor que apaga las de su estancia.
  {
    const night = card.getByRole("button", { name: "De noche" });
    const before = await night.getAttribute("aria-pressed");
    await night.click();
    await page_.waitForTimeout(900);
    check("«De noche» enciende las lámparas", before === "false" && (await night.getAttribute("aria-pressed")) === "true" && (await viewer.data("night")) === "true");
    await viewer.key("Home");
    await viewer.settle();
    const found = await viewer.findPoint("Interruptor");
    if (found) {
      await page_.mouse.click(found.x, found.y);
      await page_.waitForTimeout(500);
      const off = await viewer.data("apagadas");
      // Con la ficha abierta el modelo se aparta: al cerrarla, el interruptor vuelve a su sitio.
      await viewer.key("Escape");
      await viewer.settle();
      await page_.mouse.click(found.x, found.y);
      await page_.waitForTimeout(500);
      check("Tocar un interruptor apaga las lámparas de su estancia, y otra vez las enciende", off === "1" && (await viewer.data("apagadas")) === "0", `${off} → ${await viewer.data("apagadas")}`);
      await viewer.key("Escape");
    } else check("Tocar un interruptor apaga las lámparas de su estancia, y otra vez las enciende", false, "no se encontró ningún interruptor");
    await night.click();
    await page_.waitForTimeout(700);
    check("Vuelve el día", (await viewer.data("night")) === "false");
  }

  // Recorrido por dentro.
  await card.getByRole("button", { name: "Recorrer por dentro" }).click();
  await viewer.settle(900);
  check("Recorrer por dentro", (await viewer.data("mode")) === "walk" && ((await viewer.data("room")) ?? "") !== "", await viewer.data("room"));
  {
    const before = await viewer.camera();
    await viewer.root.focus();
    await page_.keyboard.down("ArrowUp");
    await page_.waitForTimeout(700);
    await page_.keyboard.up("ArrowUp");
    await viewer.settle();
    check("Andar con las flechas", moved(await viewer.camera(), before) > 0.2);
  }
  await card.getByRole("button", { name: "Salir", exact: true }).click();
  await viewer.settle();
  check("Salir del recorrido", (await viewer.data("mode")) === "orbit");

  // «Ver de cerca»: se ven los conductores dentro del tubo.
  await viewer.key("Home");
  await viewer.settle();
  {
    const found = await viewer.findTube();
    if (found) {
      await page_.mouse.click(found.x, found.y);
      await card.getByRole("button", { name: "Ver de cerca" }).click();
      await viewer.settle(900);
      check("«Ver de cerca» enseña los conductores", ((await viewer.data("detalle")) ?? "").includes("conductores"), await viewer.data("detalle"));
      await card.getByRole("button", { name: "Cerrar la ficha" }).click();
    } else check("«Ver de cerca»", false, "no se encontró ningún tubo");
  }

  // Pantalla completa.
  await card.getByRole("button", { name: "Pantalla completa" }).click();
  await page_.waitForTimeout(500);
  const full = await card.getByRole("button", { name: "Salir de pantalla completa" }).isVisible();
  await page_.keyboard.press("Escape");
  await page_.waitForTimeout(500);
  check("Pantalla completa y salir con Esc", full && (await card.getByRole("button", { name: "Pantalla completa" }).isVisible()));

  // Tema: no se vuelve a montar nada.
  const theme = page_.getByRole("button", { name: "Cambiar entre modo claro y modo oscuro" }).locator("visible=true").first();
  await theme.click();
  await viewer.frames(3);
  await theme.click();
  await viewer.frames(3);
  check("Un solo contexto WebGL tras cambiar de tema", (await page_.evaluate(() => window.__prueba.contexts)) === 1);

  // Llamadas de dibujo por imagen.
  await viewer.key("Home");
  await viewer.settle();
  const draws = await drawsPerFrame(page_, "#modelo-de-la-instalacion");
  check("Menos de 40 llamadas de dibujo por imagen en la vivienda", draws > 0 && draws < 40, `${draws}`);
}

// ---------------------------------------------------------------------------
// Edificio: rótulos de planta, separar, corte por planta, filtros, recorrido
// ---------------------------------------------------------------------------

async function buildingDesktop(page) {
  const viewer = await openExample(page, BUILDING_EXAMPLE, "#modelo-del-edificio");
  const card = viewer.card;
  check("El edificio se abre con sus 4 plantas", (await viewer.data("floors")) === "4");

  // Rótulos: ningún título repetido como subtítulo y ninguno encima de otro.
  const labels = await shownLabels(viewer.root);
  const repeated = labels.filter((label) => label.subtitle && label.subtitle.trim() === label.title.trim());
  const overlaps = overlapsOf(labels);
  check("Rótulos sin título repetido", labels.length > 0 && repeated.length === 0, `${labels.length} rótulos`);
  check("Rótulos sin solaparse", overlaps === 0, `${overlaps} solapes`);

  // Tocar el rótulo de una planta la deja sola; un botón vuelve al edificio.
  await viewer.root.locator("button", { hasText: "Planta 1ª" }).first().click();
  await viewer.settle();
  check("Tocar el rótulo de una planta la deja sola", (await viewer.data("floors")) === "1");
  check("Una planta sola sale amueblada", await viewer.until("furniture", "on"), (await viewer.data("furniture")) || "sin muebles");
  await card.getByRole("button", { name: "Volver al edificio" }).click();
  await viewer.settle();
  check("«Volver al edificio»", (await viewer.data("floors")) === "4");
  check("Con todas las plantas a la vista no hay muebles", await viewer.until("furniture", ""));

  // Corte en la planta de arriba y, separadas, en cada planta.
  await card.getByRole("button", { name: "Corte", exact: true }).click();
  await viewer.frames(3);
  const floorName = await card.getByLabel(/Altura del corte/).evaluate((input) => document.querySelector(`label[for="${input.id}"]`)?.textContent ?? "");
  check("El corte dice en qué planta corta", /Ático/.test(floorName), floorName);
  await card.getByRole("button", { name: "Separar plantas" }).click();
  await viewer.settle();
  const everyFloor = await card.getByLabel(/Altura del corte/).evaluate((input) => document.querySelector(`label[for="${input.id}"]`)?.textContent ?? "");
  check("Con las plantas separadas se corta cada una", /cada planta/.test(everyFloor), everyFloor);
  await card.getByRole("button", { name: "Separar plantas" }).click();
  await card.getByRole("button", { name: "Corte", exact: true }).click();
  await viewer.settle();

  // Filtros por circuito.
  const chip = card.getByRole("list", { name: "Circuitos que se dibujan" }).getByRole("button").first();
  const pressedBefore = await chip.getAttribute("aria-pressed");
  await chip.click();
  const pressedAfter = await chip.getAttribute("aria-pressed");
  await chip.click();
  check("Los filtros por circuito se encienden y se apagan", pressedBefore !== pressedAfter);

  // Recorrido por dentro del edificio.
  await card.getByRole("button", { name: "Recorrer por dentro" }).click();
  await viewer.settle(900);
  check("Recorrer por dentro en el edificio", (await viewer.data("mode")) === "walk" && ((await viewer.data("room")) ?? "") !== "", await viewer.data("room"));
  await card.getByRole("button", { name: "Salir", exact: true }).click();
  await viewer.settle();

  // Telecomunicaciones: el mismo visor, sin montar otro.
  await page.locator("label", { hasText: "Telecomunicaciones" }).first().click();
  await viewer.frames(3);
  await viewer.settle();
  check("Cambiar a teleco sin montar otro visor", (await viewer.data("model")) === "telecom" && (await page.evaluate(() => window.__prueba.contexts)) === 1);

  // El índice de telecomunicaciones lleva a cada tarjeta, y el salto la deja justo bajo la cabecera de la web.
  const scrolled = await page.evaluate(() => window.scrollY);
  const index = page.getByRole("navigation", { name: "Apartados de telecomunicaciones" });
  const jumps = await index.locator("a").evaluateAll((links) => links.map((link) => `${link.getAttribute("href")}${document.querySelector(link.getAttribute("href")) ? "" : " (falta)"}`));
  check("Teleco: el índice lleva a sus seis tarjetas", jumps.length === 6 && jumps.every((jump) => !jump.includes("falta")), jumps.join(" "));
  await index.locator('a[href="#teleco-montaje"]').click();
  await scrollSettled(page);
  const landed = await page.evaluate(() => ({
    card: document.getElementById("teleco-montaje")?.getBoundingClientRect().top ?? -1,
    header: document.querySelector("header")?.getBoundingClientRect().bottom ?? 0,
  }));
  check("Teleco: el salto deja la tarjeta bajo la cabecera", landed.card >= landed.header && landed.card < landed.header + 40, `tarjeta a ${Math.round(landed.card)} px, cabecera hasta ${Math.round(landed.header)} px`);
  await page.evaluate((y) => window.scrollTo(0, y), scrolled);
  await scrollSettled(page);
  await page.locator("label", { hasText: "Electricidad" }).first().click();
  await viewer.settle();

  // Enlace del 3D y la planta: la misma zona con el mismo zoom.
  await viewer.key("2");
  await viewer.settle();
  const box = await viewer.box();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.4);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(200);
  }
  await viewer.settle();
  const top = await viewer.camera();
  await card.getByRole("button", { name: "Planta", exact: true }).first().click();
  await page.waitForTimeout(800);
  const plan = await card.locator("[data-plan-link]").first().getAttribute("data-plan-link").catch(() => null);
  check("La pestaña Planta abre la zona que se veía en el 3D", plan !== null, plan ?? "sin enlace");
  await card.getByRole("button", { name: "3D", exact: true }).click();
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 60000 });
  await viewer.settle();
  const back = await viewer.camera();
  check("Al volver al 3D se ve la misma zona", (await viewer.data("view")) === "top" && Math.hypot(back.x - top.x, back.z - top.z) < 0.5 && near(back.half, top.half, top.half * 0.08), `${JSON.stringify(top)} → ${JSON.stringify(back)}`);
  await viewer.key("1");
  await viewer.key("Home");
  await viewer.settle();

  const draws = await drawsPerFrame(page, "#modelo-del-edificio");
  check("Menos de 40 llamadas de dibujo por imagen en el edificio", draws > 0 && draws < 40, `${draws}`);

  await buildingPlan(page, viewer);
}

// ---------------------------------------------------------------------------
// Edificio cerrado: el botón «Fachada», lo que lo abre y lo que se ve
// ---------------------------------------------------------------------------

async function buildingFacade(page) {
  const viewer = await openExample(page, BUILDING_EXAMPLE, "#modelo-del-edificio");
  const { card, root } = viewer;
  const press = (locator) => (MOBILE ? locator.tap() : locator.click());
  /** Pulsa un botón del ambiente (en el móvil van en un menú) y dice si queda puesto. */
  const tool = async (name) => {
    if (!MOBILE) {
      await card.getByRole("button", { name, exact: true }).click();
      return;
    }
    await unfoldTools(page);
    await page.getByRole("button", { name: "Más opciones del modelo" }).locator("visible=true").first().tap();
    await page.getByRole("menuitemcheckbox", { name }).tap();
  };
  const draws = () => drawsPerFrame(page, "#modelo-del-edificio");
  const names = async () => (await shownLabels(root)).map((label) => label.title);

  // Los de las plantas llevan la cota: el del ático se llama como su vivienda.
  const inside = (await shownLabels(root)).filter((label) => !/^Cota/.test(label.subtitle ?? "")).map((label) => label.title);
  const repeated = inside.filter((name, i) => inside.indexOf(name) !== i);
  check("Edificio abierto: ninguna unidad rotulada dos veces", inside.some((name) => /Zonas comunes/.test(name)) && repeated.length === 0, repeated.join(", ") || inside.join(", "));
  const open = await draws();

  await tool("Fachada");
  check("«Fachada» cierra el edificio", await viewer.until("facade", "closed", 15000), await viewer.data("facade"));
  await viewer.settle();
  const closed = { labels: await names(), draws: await draws() };
  // En el móvil, los nombres de las plantas solo salen si queda sitio al lado del edificio
  check("Cerrado se quedan los rótulos de las plantas y nada de dentro", (MOBILE || closed.labels.length > 0) && closed.labels.every((name) => /^(Planta|Ático)/.test(name)), closed.labels.join(", "));
  check("Cerrado cuesta menos de dibujar que abierto", closed.draws > 0 && closed.draws < open && open < 40, `${closed.draws} y ${open} llamadas`);
  // Lo de dentro no se elige a través de la fachada: al tocarla se abre el edificio por esa vivienda.
  const at = async (u, v) => {
    // La ficha y los menús mueven la página: el sitio se mira cada vez.
    await root.scrollIntoViewIfNeeded();
    const box = await viewer.box();
    return [box.x + box.width * u, box.y + box.height * v];
  };
  if (!MOBILE) {
    let under = 0;
    for (const [u, v] of [[0.55, 0.45], [0.62, 0.5], [0.58, 0.56], [0.68, 0.45], [0.55, 0.62]]) {
      await page.mouse.move(...(await at(u, v)));
      await page.waitForTimeout(120);
      if (await viewer.data("hover")) under++;
    }
    check("Con el edificio cerrado no se señala nada de dentro", under === 0, `${under} de 5`);
  }
  const touched = [];
  for (const [u, v] of [[0.5, 0.52], [0.56, 0.62], [0.44, 0.6]]) {
    const place = await at(u, v);
    await (MOBILE ? page.touchscreen.tap(...place) : page.mouse.click(...place));
    if (!(await viewer.until("facade", "", 8000))) continue;
    const name = await card.getByRole("region", { name: "Ficha de la unidad elegida" }).locator("h3").innerText();
    touched.push(`${await viewer.data("selected")} (${name.split("\n")[0]})`);
    await tool("Fachada");
    if (!(await viewer.until("facade", "closed", 15000)) || (await viewer.data("selected"))) touched.push("sigue elegida");
    await viewer.settle();
  }
  check("Al tocar la fachada se abre por la vivienda tocada, y al cerrar se suelta", touched.length === 3 && !touched.some((item) => /punto|sigue|^ /.test(item)), touched.join(", "));
  if (!MOBILE) {
    const image = await savedImage(page, () => press(card.getByRole("button", { name: "Guardar imagen" })));
    check("La imagen del edificio cerrado lo dice en su nombre", image.png && /fachada\.png$/.test(image.name), image.name);
  }

  // Lo que se pide ver está dentro: se abre solo.
  await press(card.getByRole("button", { name: "Rayos X", exact: true }));
  check("«Rayos X» abre el edificio", (await viewer.until("facade", "", 15000)) && (await viewer.data("display")) === "xray");
  await tool("Fachada");
  check("Y «Fachada» quita los rayos X", (await viewer.until("facade", "closed", 15000)) && (await viewer.data("display")) === "normal");
  if (!MOBILE) {
    await viewer.key("2");
    check("Desde arriba se abre", await viewer.until("facade", "", 15000));
    await viewer.key("1");
    await viewer.settle();
    await tool("Fachada");
    await viewer.until("facade", "closed", 15000);
    await press(card.getByRole("button", { name: "Recorrer por dentro" }));
    await viewer.settle(900);
    check("Al recorrer por dentro se abre", (await viewer.data("facade")) === "" && (await viewer.data("mode")) === "walk");
    await press(card.getByRole("button", { name: "Salir", exact: true }));
    await viewer.settle();
    await tool("Fachada");
    await viewer.until("facade", "closed", 15000);
  }

  // Separadas, cada planta lleva su fachada y se ve por dentro desde arriba.
  await press(card.getByRole("button", { name: "Separar plantas" }));
  check("Con las plantas separadas, la fachada queda abierta por arriba", await viewer.until("facade", "open", 15000), await viewer.data("facade"));
  await viewer.settle();
  check("Y vuelven los rótulos de dentro", (await names()).some((name) => /Vivienda|Local|Oficina|Zonas/.test(name)));
  await press(card.getByRole("button", { name: "Separar plantas" }));
  check("Al juntarlas se cierra otra vez", await viewer.until("facade", "closed", 15000));

  // Con una sola planta, en el sitio de «Fachada» están los muebles.
  if (!MOBILE) {
    const here = async (name) => (await card.getByRole("button", { name, exact: true }).locator("visible=true").count()) > 0;
    const whole = [await here("Fachada"), await here("Muebles")];
    await root.locator("button", { hasText: "Planta 1ª" }).first().click();
    await viewer.settle();
    const single = [await here("Fachada"), await here("Muebles")];
    check("«Fachada» con el edificio entero y «Muebles» con una sola planta", whole.join() === "true,false" && single.join() === "false,true" && (await viewer.until("facade", "")), `${whole} · ${single}`);
    await card.getByRole("button", { name: "Volver al edificio" }).click();
    await viewer.settle();
  }
  await tool("Fachada");
  check("El mismo botón lo abre", await viewer.until("facade", "", 15000));
  check("Todo en un solo visor", (await page.evaluate(() => window.__prueba.contexts)) === 1);
}

// ---------------------------------------------------------------------------
// Planta 2D del edificio: movimiento con transform, inercia, rótulos y lo
// elegido compartido con el 3D
// ---------------------------------------------------------------------------

/** Rótulos que se ven dentro de un elemento: título, subtítulo y caja. */
function shownLabels(root) {
  return root.evaluate((element) =>
    [...element.querySelectorAll(".pointer-events-none.absolute.inset-0 > *:not(svg):not([aria-hidden=true])")]
      .filter((label) => label.style.opacity !== "0" && label.style.display !== "none" && label.offsetParent !== null)
      .map((label) => {
        const spans = label.querySelectorAll("span");
        const r = label.getBoundingClientRect();
        return { title: spans[0]?.textContent ?? "", subtitle: spans[1]?.textContent ?? "", box: [r.left, r.top, r.right, r.bottom] };
      }),
  );
}

function overlapsOf(labels) {
  let overlaps = 0;
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const [a, b] = [labels[i].box, labels[j].box];
      if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) overlaps++;
    }
  return overlaps;
}

async function buildingPlan(page, viewer) {
  const card = viewer.card;
  const cdp = await page.context().newCDPSession(page);
  await card.getByRole("button", { name: "Planta", exact: true }).first().click();
  const plan = card.locator('[role=group][aria-label^="Plantas del edificio en planta"]');
  await plan.waitFor({ timeout: 60000 });
  await page.waitForTimeout(700);
  const read = () =>
    plan.evaluate((root) => {
      const svg = root.querySelector("svg");
      return { viewBox: svg.getAttribute("viewBox"), transform: svg.style.transform, zoom: Number(root.dataset.zoom), selected: root.dataset.selected ?? "", floors: root.dataset.floors, hover: root.dataset.hover ?? "" };
    });
  const start = await read();
  check("Planta: se ven las 4 plantas", start.floors === "4");
  const labels = await shownLabels(plan);
  const box = await plan.boundingBox();
  const inside = labels.every(({ box: [left, top, right, bottom] }) => left >= box.x - 1 && top >= box.y - 1 && right <= box.x + box.width + 1 && bottom <= box.y + box.height + 1);
  check("Planta: rótulos sin título repetido y sin solaparse", labels.length > 0 && overlapsOf(labels) === 0 && labels.every((label) => !label.subtitle || label.subtitle.trim() !== label.title.trim()), `${labels.length} rótulos`);
  check("Planta: ningún rótulo cortado por el borde", inside);

  // La rueda acerca hacia el cursor.
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -100);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(600);
  const zoomed = await read();
  check("Planta: la rueda acerca con el paso de 1,2", near(zoomed.zoom, 1.2 ** 4, 0.08), `${start.zoom} → ${zoomed.zoom}`);

  // Arrastrar: durante el gesto se mueve con transform (el SVG no se repinta) y al soltar se fija el viewBox.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy - 20, { steps: 6 });
  await page.waitForTimeout(150);
  const during = await read();
  await page.mouse.move(cx - 120, cy - 40, { steps: 6 });
  // Quieto un momento antes de soltar: sin inercia.
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const dragged = await read();
  check("Planta: al arrastrar se mueve con transform, sin repintar el SVG", during.transform !== "" && during.viewBox === zoomed.viewBox, during.transform || "sin transform");
  check("Planta: al soltar se fija el viewBox y se quita el transform", dragged.viewBox !== zoomed.viewBox && dragged.transform === "");

  // Inercia: un arrastre rápido sigue un poco después de soltar.
  const centerOf = (viewBox) => {
    const [x, y, width] = viewBox.split(" ").map(Number);
    return { x: x + width / 2, y, width };
  };
  const beforeFlick = centerOf(dragged.viewBox);
  await flick(cdp, [cx + 40, cy], [cx - 40, cy], 40, 4);
  await page.waitForTimeout(1000);
  const afterFlick = centerOf((await read()).viewBox);
  const travelled = ((afterFlick.x - beforeFlick.x) * box.width) / beforeFlick.width;
  check("Planta: inercia al soltar un arrastre rápido", travelled > 100, `${travelled.toFixed(0)} px por 80 px de arrastre`);

  /** Busca con el ratón algo en la planta (lo dice `data-hover`). */
  const findOnPlan = async (want) => {
    const area = await plan.boundingBox();
    for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7, 0.45, 0.55, 0.35, 0.65]) {
      for (let fx = 0.15; fx <= 0.85; fx += 0.02) {
        const x = Math.round(area.x + area.width * fx);
        const y = Math.round(area.y + area.height * fy);
        await page.mouse.move(x, y);
        await viewer.frames(2);
        const found = await plan.evaluate((root) => ({ hover: root.dataset.hover ?? "", hit: root.dataset.hit === "true" }));
        if (want(found.hover, found.hit)) return { x, y, hover: found.hover };
      }
    }
    return null;
  };

  // Un tubo: se elige, sale su ficha, «Ver de cerca» acerca y en el 3D queda elegido el mismo.
  const tube = await findOnPlan((hover, hit) => hit && hover !== "" && !hover.startsWith("punto-"));
  check("Planta: se encuentra un tubo bajo el ratón", tube !== null, tube?.hover);
  if (tube) {
    await page.mouse.click(tube.x, tube.y);
    await page.waitForTimeout(700);
    const chosen = await read();
    check("Planta: tocar un tubo lo elige", chosen.selected === tube.hover, `${tube.hover} → ${chosen.selected}`);
    check("Planta: sale la ficha del circuito", await card.getByRole("region", { name: "Ficha de lo elegido" }).isVisible());
    await card.getByRole("button", { name: "Ver de cerca" }).click();
    await page.waitForTimeout(1000);
    const close = await read();
    check("Planta: «Ver de cerca» acerca al tubo", close.zoom > chosen.zoom * 1.2, `${chosen.zoom} → ${close.zoom}`);
    await card.getByRole("button", { name: "3D", exact: true }).click();
    await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 60000 });
    await viewer.settle();
    check("Lo elegido en la planta queda elegido en el 3D", (await viewer.data("selected")) === tube.hover, await viewer.data("selected"));
    await card.getByRole("button", { name: "Planta", exact: true }).first().click();
    await plan.waitFor({ timeout: 60000 });
    await page.waitForTimeout(700);
    check("Y al volver a la planta sigue elegido", (await read()).selected === tube.hover);
    await plan.focus();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    check("Planta: Esc suelta lo elegido", (await read()).selected === "");
  }

  // Una vivienda o un local: tocarlo lo elige y sale su ficha.
  await plan.focus();
  await page.keyboard.press("0");
  await page.waitForTimeout(700);
  const unit = await findOnPlan((hover, hit) => !hit && hover !== "");
  check("Planta: se encuentra una unidad bajo el ratón", unit !== null, unit?.hover);
  if (unit) {
    await page.mouse.click(unit.x, unit.y);
    await page.waitForTimeout(700);
    check("Planta: tocar una unidad la elige", (await read()).selected === unit.hover, `${unit.hover} → ${(await read()).selected}`);
    check("Planta: sale la ficha de la unidad", await card.getByRole("region", { name: "Ficha de la unidad elegida" }).isVisible());
    await plan.focus();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    check("Planta: Esc suelta la unidad", (await read()).selected === "");
  }

  // Doble clic acerca ahí.
  await plan.focus();
  await page.keyboard.press("0");
  await page.waitForTimeout(700);
  const home = await read();
  await page.mouse.dblclick(cx, cy);
  await page.waitForTimeout(900);
  check("Planta: doble clic acerca", (await read()).zoom > home.zoom * 1.8, `${home.zoom} → ${(await read()).zoom}`);

  // El nombre de una planta la deja sola, como en el 3D.
  await plan.focus();
  await page.keyboard.press("0");
  await page.waitForTimeout(700);
  await plan.locator("button", { hasText: "Planta 1ª" }).first().click();
  await page.waitForTimeout(700);
  check("Planta: tocar el nombre de una planta la deja sola", (await read()).floors === "1");
  await card.getByRole("button", { name: "Volver al edificio" }).click();
  await page.waitForTimeout(700);
  check("Planta: «Volver al edificio»", (await read()).floors === "4");
  await card.getByRole("button", { name: "3D", exact: true }).click();
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 60000 });
}

// ---------------------------------------------------------------------------
// Herramientas: medir, plano de situación del recorrido e imagen para guardar
// ---------------------------------------------------------------------------

/** Punto del plano de ejemplo que queda en el centro del modelo (centro de su cuadrícula). */
const EXAMPLE_ORIGIN = { x: 5.21, y: 4.31 };

/** Dónde se ve en la página un sitio del piso de ejemplo: X e Y del plano y altura desde el suelo, en metros. */
async function pixelOf(viewer, x, y, h) {
  const camera = await viewer.camera();
  const fov = Number(await viewer.data("fov"));
  const box = await viewer.box();
  const cos = Math.cos(camera.pitch);
  const forward = [-Math.sin(camera.yaw) * cos, -Math.sin(camera.pitch), -Math.cos(camera.yaw) * cos];
  const right = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)];
  const up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
  const to = [x - EXAMPLE_ORIGIN.x - camera.x, h - camera.y, EXAMPLE_ORIGIN.y - y - camera.z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const scale = box.height / 2 / (camera.half === null ? Math.tan((fov * Math.PI) / 360) * dot(to, forward) : camera.half);
  return { x: box.x + box.width / 2 + dot(to, right) * scale, y: box.y + box.height / 2 - dot(to, up) * scale };
}

/** Última cota puesta: recta, en horizontal y en vertical, en metros. */
async function lastMeasure(viewer) {
  const all = ((await viewer.data("measures")) ?? "").split(" ").filter(Boolean);
  return { count: all.length, values: (all[all.length - 1] ?? "").split("/").map(Number) };
}

/** Guarda la imagen y dice cómo es el PNG que se descarga. */
async function savedImage(page, press) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 40000 }), press()]);
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), png: bytes.subarray(1, 4).toString() === "PNG", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), kilobytes: Math.round(bytes.length / 1024) };
}

async function dwellingTools(page) {
  const viewer = await openExample(page, DWELLING_EXAMPLE, "#modelo-de-la-instalacion");
  const { card, root } = viewer;
  const press = (locator) => (MOBILE ? locator.tap() : locator.click());
  const tapAt = async (point, off = [0, 0]) => {
    if (MOBILE) await page.touchscreen.tap(point.x + off[0], point.y + off[1]);
    else await page.mouse.click(point.x + off[0], point.y + off[1]);
    // Dos toques seguidos en el mismo sitio serían un doble toque.
    await page.waitForTimeout(420);
  };
  const ruler = card.getByRole("button", { name: "Medir", exact: true });
  const panel = root.getByRole("region", { name: "Medir" });
  const off = MOBILE ? [6, -5] : [4, -3];

  // Medir el ancho del salón en planta: 4,65 m. En el móvil, el de la cocina (3,25 m): a la derecha están los botones.
  const [name, from, to, width] = MOBILE ? ["La cocina", 0.075, 3.325, 3.25] : ["El salón", 5.675, 10.325, 4.65];
  const written = `${width.toFixed(2).replace(".", ",")} m`;
  await viewer.key("2");
  await viewer.settle();
  await press(ruler);
  check("«Medir» pide el primer punto", (await viewer.data("measuring")) === "first" && /primer punto/.test(await panel.innerText()) && (await ruler.getAttribute("aria-pressed")) === "true");
  await tapAt(await pixelOf(viewer, from, 8.525, 0), off);
  check("Puesto el primero, pide el segundo", (await viewer.data("measuring")) === "second" && /segundo punto/.test(await panel.innerText()), (await panel.innerText()).replace(/\n/g, " · "));
  await tapAt(await pixelOf(viewer, to, 8.525, 0), [-off[0], off[1]]);
  const wide = await lastMeasure(viewer);
  check(`${name} mide ${written} de ancho (menos de 2 cm de error)`, near(wide.values[0], width, 0.02) && near(wide.values[2], 0, 0.001), wide.values.join(" / "));
  check("La medida se lee en la ficha y sobre el modelo", (await panel.innerText()).includes(written) && (await root.locator(".font-mono", { hasText: written }).count()) >= 2);
  check("Al medir no se elige nada", ((await viewer.data("selected")) ?? "") === "");

  // La altura de una esquina del salón, en perspectiva: 2,50 m.
  if (!MOBILE) {
    await viewer.key("1");
    await viewer.key("Home");
    await viewer.settle();
    await tapAt(await pixelOf(viewer, 10.325, 8.525, 0), off);
    await tapAt(await pixelOf(viewer, 10.325, 8.525, 2.5), off);
    const tall = await lastMeasure(viewer);
    check("La altura del techo es de 2,50 m (menos de 2 cm de error)", tall.count === 2 && near(tall.values[0], 2.5, 0.02) && near(tall.values[1], 0, 0.02) && near(tall.values[2], 2.5, 0.02), tall.values.join(" / "));
    await press(panel.getByRole("button", { name: "Quitar la última medida" }));
    check("«Quitar la última medida» deja la anterior", (await lastMeasure(viewer)).count === 1);
    // Escape suelta primero el punto a medias y luego deja de medir.
    await tapAt(await pixelOf(viewer, 10.325, 8.525, 0), off);
    await viewer.key("Escape");
    const dropped = await viewer.data("measuring");
    await viewer.key("Escape");
    check("Esc suelta el punto a medias y, otra vez, deja de medir", dropped === "first" && (await viewer.data("measuring")) === "" && (await panel.count()) === 0 && (await lastMeasure(viewer)).count === 0);
  } else {
    await press(panel.getByRole("button", { name: "Dejar de medir" }));
    check("«Dejar de medir» quita las cotas y la ficha", (await viewer.data("measuring")) === "" && (await panel.count()) === 0 && (await lastMeasure(viewer)).count === 0);
    await viewer.key("1");
    await viewer.key("Home");
    await viewer.settle();
  }

  // La imagen: grande, con nombre y sin tocar lo que se ve.
  {
    const canvas = () => root.locator("canvas").first().evaluate((element) => `${element.width}×${element.height}`);
    const before = await canvas();
    const image = await savedImage(page, () => press(card.getByRole("button", { name: "Guardar imagen" })));
    check("«Guardar imagen» descarga un PNG grande con su nombre", image.png && Math.max(image.width, image.height) >= 2000 && image.kilobytes > 150 && /^modelo-ejemplo-piso-3-dormitorios-perspectiva\.png$/.test(image.name), `${image.name}, ${image.width}×${image.height}, ${image.kilobytes} kB`);
    await viewer.frames(3);
    check("Guardar la imagen no cambia lo que se ve", (await canvas()) === before && (await page.evaluate(() => window.__prueba.contexts)) === 1, `${before} → ${await canvas()}`);
  }

  // Recorrido: el plano dice dónde se está y desde él se llega a cualquier estancia.
  if (MOBILE) {
    await unfoldTools(page);
    await press(page.getByRole("button", { name: "Más opciones del modelo" }).locator("visible=true").first());
    const walk = page.getByRole("menuitem", { name: "Recorrer por dentro" });
    if (await walk.count()) await press(walk);
    else {
      await page.keyboard.press("Escape");
      await press(card.getByRole("button", { name: "Recorrer por dentro" }));
    }
  } else await card.getByRole("button", { name: "Recorrer por dentro" }).click();
  await viewer.settle(900);
  const map = root.getByRole("group", { name: "Plano de situación" });
  const places = await map.getByRole("button").evaluateAll((rooms) => rooms.map((room) => /^Ir a (.+), [\d,]+ metros/.exec(room.getAttribute("aria-label") ?? "")?.[1] ?? ""));
  check("Al recorrer sale el plano con las siete estancias", places.length === 7 && places.every(Boolean), places.join(", "));
  check("Se empieza en la estancia más grande", (await viewer.data("room")) === "Salón" && /Salón/.test((await map.locator("[aria-current=location]").getAttribute("aria-label")) ?? ""), await viewer.data("room"));
  check("Al recorrer no sale el cubo de orientación", !(await card.locator('[title="Planta"]').first().isVisible().catch(() => false)));
  const missed = [];
  for (const name of places) {
    const room = root.getByRole("button", { name: new RegExp(`^Ir a ${name},`) });
    // Con el dedo, el primer toque agranda el plano.
    if (MOBILE) {
      await room.tap();
      await root.getByRole("region", { name: "Elegir estancia" }).waitFor({ timeout: 5000 });
    }
    await press(room);
    await viewer.settle(500);
    const [where, marked] = [await viewer.data("room"), (await map.locator("[aria-current=location]").getAttribute("aria-label")) ?? ""];
    if (where !== name || !marked.includes(name)) missed.push(`${name} → ${where}`);
  }
  check(MOBILE ? "Con dos toques en el plano se va a cualquier estancia" : "Con un clic en el plano se va a cualquier estancia", places.length > 0 && missed.length === 0, missed.join(", ") || `${places.length} de ${places.length}`);
  await press(card.getByRole("button", { name: "Salir", exact: true }));
  await viewer.settle();
  check("Al salir del recorrido se va el plano", (await map.count()) === 0);
}

async function buildingTools(page) {
  const viewer = await openExample(page, BUILDING_EXAMPLE, "#modelo-del-edificio");
  const { card, root } = viewer;
  await card.getByRole("button", { name: "Recorrer por dentro" }).click();
  await viewer.settle(900);
  // En un edificio, el plano grande deja elegir también la planta.
  await root.getByRole("button", { name: "Agrandar el plano para elegir estancia" }).click();
  const picker = root.getByRole("region", { name: "Elegir estancia" });
  await picker.getByRole("button", { name: "Planta 1ª", exact: true }).click();
  const room = picker.getByRole("button", { name: /^Ir a Salón/ }).first();
  await room.click();
  await viewer.settle(900);
  const height = (await viewer.camera()).y;
  check("Desde el plano se va a una estancia de otra planta", (await viewer.data("room")) === "Salón" && (await picker.count()) === 0 && height > 4 && height < 6.5, `${await viewer.data("room")}, ojos a ${height.toFixed(2)} m`);
  await card.getByRole("button", { name: "Salir", exact: true }).click();
  await viewer.settle();
  const image = await savedImage(page, () => card.getByRole("button", { name: "Guardar imagen" }).click());
  check("La imagen del edificio dice qué se ve", image.png && /edificio-perspectiva\.png$/.test(image.name), image.name);
}

// ---------------------------------------------------------------------------
// Móvil: toques de uno y dos dedos y la página que se desplaza fuera del visor
// ---------------------------------------------------------------------------

async function dwellingMobile(page, cdp) {
  const viewer = await openExample(page, DWELLING_EXAMPLE, "#modelo-de-la-instalacion");
  const box = await viewer.box();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await viewer.key("Home");
  await viewer.settle();
  const home = await viewer.camera();

  // Un dedo dentro del visor gira y no mueve la página.
  {
    const scroll = await page.evaluate(() => window.scrollY);
    const before = await viewer.camera();
    await fingers(cdp, [[cx - 80, cy]], [[cx + 40, cy]], 10);
    await viewer.settle();
    const after = await viewer.camera();
    check("Un dedo gira el modelo", Math.abs(after.yaw - before.yaw) > 0.3, `${(after.yaw - before.yaw).toFixed(2)} rad`);
    check("Arrastrar en el visor no mueve la página", near(await page.evaluate(() => window.scrollY), scroll, 2));
  }
  // Un dedo fuera del visor desplaza la página.
  {
    const scroll = await page.evaluate(() => window.scrollY);
    const startY = Math.max(40, box.y - 60);
    await fingers(cdp, [[cx, startY]], [[cx, startY - 120]], 6);
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => window.scrollY);
    check("Fuera del visor la página se desplaza", Math.abs(after - scroll) > 20, `${scroll} → ${after}`);
    await page.evaluate((y) => window.scrollTo(0, y), scroll);
    await page.waitForTimeout(300);
  }
  const fresh = await viewer.box();
  const mx = fresh.x + fresh.width / 2;
  const my = fresh.y + fresh.height / 2;

  // Con el dedo el giro es más suave que con el ratón y va alrededor del
  // centro de la imagen (aunque se empiece en un borde): el modelo no se va.
  await viewer.key("Home");
  await viewer.settle();
  {
    const before = await viewer.camera();
    await fingers(cdp, [[fresh.x + 30, my + 50]], [[fresh.x + 130, my + 50]], 10, 150);
    await viewer.settle();
    const after = await viewer.camera();
    const turned = Math.abs(after.yaw - before.yaw);
    check("Con el dedo, 100 px giran un ángulo moderado", turned > 0.6 && turned < 1.1, `${((turned * 180) / Math.PI).toFixed(0)}°`);
    const gap = sightGap(before, after);
    // El punto se busca en la imagen: puede quedar a un píxel o dos de la línea de mira. Girando
    // alrededor de lo tocado (en el borde), las dos líneas se cruzarían a varios metros.
    check("Con el dedo se gira alrededor del centro de la imagen", gap < 0.25, `${gap.toFixed(3)} m`);
  }
  // Al pellizcar los dedos siempre se tuercen un poco: eso no gira la vista.
  {
    const before = await viewer.camera();
    const twist = (6 * Math.PI) / 180;
    await fingers(cdp, [[mx - 45, my], [mx + 45, my]], [[mx - 80 * Math.cos(twist), my - 80 * Math.sin(twist)], [mx + 80 * Math.cos(twist), my + 80 * Math.sin(twist)]], 10, 150);
    await viewer.settle();
    const after = await viewer.camera();
    check("Al pellizcar, torcer un poco los dedos no gira la vista", near(after.yaw, before.yaw, 0.002) && moved(after, before) > 0.3, `${(((after.yaw - before.yaw) * 180) / Math.PI).toFixed(1)}°, ${moved(after, before).toFixed(2)} m`);
  }
  // Moverse con dos dedos deprisa sigue un poco al levantarlos.
  {
    const start = await viewer.camera();
    await fingers(cdp, [[mx - 40, my], [mx + 40, my]], [[mx + 50, my], [mx + 130, my]], 6, 150);
    await viewer.settle();
    const slow = moved(await viewer.camera(), start);
    const again = await viewer.camera();
    await quickFingers(cdp, [[mx - 40, my], [mx + 40, my]], [[mx + 50, my], [mx + 130, my]], 60, 4);
    await viewer.settle();
    const quick = moved(await viewer.camera(), again);
    check("Al levantar dos dedos que van deprisa, la vista sigue un poco", quick > slow * 1.15, `${slow.toFixed(2)} m despacio, ${quick.toFixed(2)} m deprisa`);
  }
  await viewer.key("Home");
  await viewer.settle();

  // En planta: pellizco con el mismo paso que la rueda, dos dedos desplazan y girar los dedos gira.
  await viewer.key("2");
  await viewer.settle();
  {
    const before = await viewer.camera();
    await fingers(cdp, [[mx - 50, my], [mx + 50, my]], [[mx - 60, my], [mx + 60, my]], 8);
    await viewer.settle();
    const pinched = await viewer.camera();
    check("Pellizcar acerca lo mismo que separan los dedos", near(before.half / pinched.half, 1.2, 0.04), (before.half / pinched.half).toFixed(3));
    await fingers(cdp, [[mx - 50, my], [mx + 50, my]], [[mx - 50 + 70, my + 30], [mx + 50 + 70, my + 30]], 8);
    await viewer.settle();
    const panned = await viewer.camera();
    check("Dos dedos desplazan", moved(panned, pinched) > 0.3 && near(panned.yaw, pinched.yaw, 0.02), `${moved(panned, pinched).toFixed(2)} m`);
    const angle = Math.PI / 6;
    const r = 60;
    await fingers(cdp, [[mx - r, my], [mx + r, my]], [[mx - r * Math.cos(angle), my - r * Math.sin(angle)], [mx + r * Math.cos(angle), my + r * Math.sin(angle)]], 10);
    await viewer.settle();
    const rotated = await viewer.camera();
    check("Girar los dedos gira la planta", near(Math.abs(rotated.yaw - panned.yaw), angle, 0.08), `${(rotated.yaw - panned.yaw).toFixed(2)} rad`);
  }

  // Doble toque en el vacío: vuelve al encuadre de la vista.
  await viewer.key("1");
  await viewer.settle();
  // En el móvil, el resto de opciones va en un menú (con la barra plegada, primero se despliega).
  {
    const scrolled = await page.evaluate(() => window.scrollY);
    const folded = (expanded) => page.getByRole("button", { name: /^(Herramientas|Más)$/, expanded }).locator("visible=true").first();
    const foldable = (await folded(false).count()) > 0;
    if (foldable) await folded(false).tap();
    const option = async (name) => {
      await page.getByRole("button", { name: "Más opciones del modelo" }).locator("visible=true").first().tap();
      await page.getByRole("menuitemcheckbox", { name }).tap();
    };
    await option("De noche");
    await page.waitForTimeout(900);
    const night = await viewer.data("night");
    await option("De noche");
    await page.waitForTimeout(900);
    check("El menú del móvil pone la noche y la quita", night === "true" && (await viewer.data("night")) === "false" && (await page.getByRole("menu").count()) === 0);
    await viewer.until("furniture", "on");
    await option("Muebles");
    const bare = await viewer.until("furniture", "");
    await option("Muebles");
    check("El menú del móvil quita los muebles y los pone", bare && (await viewer.until("furniture", "on")));
    // En la pantalla más estrecha, el menú también cabe entero.
    const size = page.viewportSize();
    const outside = [];
    for (const width of [320, 340]) {
      await page.setViewportSize({ width, height: size.height });
      await page.waitForTimeout(400);
      const trigger = page.getByRole("button", { name: "Más opciones del modelo" }).locator("visible=true").first();
      await trigger.scrollIntoViewIfNeeded();
      await trigger.tap();
      const box = await page.getByRole("menu").boundingBox();
      if (!box || box.x < 0 || box.x + box.width > width) outside.push(`${width}: ${box ? `${Math.round(box.x)} a ${Math.round(box.x + box.width)}` : "sin menú"}`);
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize(size);
    check("A 320 y 340 px, el menú del móvil cabe entero en la pantalla", outside.length === 0, outside.join("; "));
    if (foldable) await folded(true).tap();
    await page.evaluate((y) => window.scrollTo(0, y), scrolled);
    await viewer.settle();
    await viewer.key("Home");
    await viewer.settle();
  }
  await fingers(cdp, [[mx - 60, my]], [[mx + 20, my - 30]], 6);
  await viewer.settle();
  await page.touchscreen.tap(fresh.x + 24, fresh.y + 60);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(fresh.x + 24, fresh.y + 60);
  await viewer.settle();
  check("Doble toque en el vacío vuelve al encuadre", sameCamera(await viewer.camera(), home, 0.03));

  // Tocar un tubo lo elige (la ficha sale debajo en el móvil).
  const found = await viewer.findTube();
  if (found) {
    await page.touchscreen.tap(found.x, found.y);
    // Un toque espera un momento por si es doble.
    await page.waitForTimeout(700);
    check("Tocar un tubo lo elige", ((await viewer.data("selected")) ?? "") !== "", await viewer.data("selected"));
  } else check("Tocar un tubo lo elige", false, "no se encontró ningún tubo");
}

(async () => {
  const browser = await chromium.launch({ headless: !HEADED, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const context = await browser.newContext(
    MOBILE
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: "no-preference" }
      : { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference" },
  );
  await context.addInitScript(instrument);
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
  };
  try {
    if (MOBILE) {
      const page = await context.newPage();
      watch(page);
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      if (ONLY === null || ONLY === "vivienda") await dwellingMobile(page, cdp);
      if (ONLY === null || ONLY === "fachada") await buildingFacade(page);
      if (ONLY === null || ONLY === "herramientas") await dwellingTools(page);
      await page.close();
    } else {
      const parts = { vivienda: [dwellingDesktop], edificio: [buildingDesktop], fachada: [buildingFacade], herramientas: [dwellingTools, buildingTools] };
      for (const run of ONLY === null ? Object.values(parts).flat() : (parts[ONLY] ?? [])) {
        const page = await context.newPage();
        watch(page);
        await run(page);
        await page.close();
      }
    }
  } catch (error) {
    check("La prueba llega al final", false, String(error?.message ?? error).split("\n")[0]);
  }
  check("Ningún error en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length} de ${results.length} comprobaciones bien.`);
  process.exit(failed.length ? 1 : 0);
})();
