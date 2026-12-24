// Prueba en un navegador de verdad (Playwright) de «Dibuja tu plano» (/planos/dibujar).
//
// Empieza por el principio, con el papel en blanco: dibujar la primera estancia
// con el dedo, llevar las demás desde la fila de botones y arrastrarlas sin que
// el plano se mueva solo, con el teclado del móvil fuera y con el móvil tumbado.
// Luego recorre lo que hace un instalador que no tiene plano: pone las estancias
// con su medida, las arrastra, les quita una esquina, pone las puertas y los
// mecanismos que pide la ITC-BT-25, retoca uno, descarga el plano en PDF y en DXF
// y lo abre en 3D con sus metros de cable. También lo que no se puede perder:
// deshacer, recargar, salir con el botón de atrás, duplicar y borrar. Y calcar:
// una hoja escaneada con una escala, trazando encima. Con la versión de
// producción, también sin cobertura.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-dibujar.cjs --url http://localhost:3000 [--capturas /carpeta] [--movil] [--oscuro] [--solo principio|dibujar|resultado|calcar|cuenta|sin-red]
//
// Escribe «bien» o «FALLO» en cada comprobación y termina con error si alguna falla.

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { conCuenta } = require("./cuenta-falsa.cjs");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", process.env.NAV_URL ?? "http://localhost:3000")).replace(/\/$/, "");
const MOBILE = option("movil", false) === true;
const DARK = option("oscuro", false) === true;
const ONLY = option("solo", null);
const SHOTS = option("capturas", null);
const TAG = `${MOBILE ? "movil" : "escritorio"}${DARK ? "-oscuro" : ""}`;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const STORAGE_KEY = "instalacalc:planos:dibujos:v1";
/** Lo que tarda en guardarse un cambio, con margen. */
const SAVE_WAIT = 700;
/** Lo que tarda la vista en llegar a su sitio. */
const FLIGHT = 420;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const near = (a, b, margin = 0.006) => Math.abs(a - b) <= margin;

// ---------------------------------------------------------------------------
// La página
// ---------------------------------------------------------------------------

async function newPage(browser, { plan, height = 780 } = {}) {
  const context = await browser.newContext({
    ...(MOBILE ? { viewport: { width: 390, height }, hasTouch: true, isMobile: true } : { viewport: { width: 1360, height: 820 } }),
    deviceScaleFactor: SHOTS ? 2 : 1,
    locale: "es-ES",
    acceptDownloads: true,
  });
  if (plan) await conCuenta(context, plan);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 300));
  });
  page.on("pageerror", (error) => errors.push(`sin capturar: ${error.message.slice(0, 300)}`));
  return { context, page, errors, cdp: await context.newCDPSession(page) };
}

const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${TAG}-${name}.png`) });
};
const dark = async (page) => {
  if (DARK) await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
};

async function toStart(page) {
  await page.goto(`${BASE}/planos/dibujar`, { waitUntil: "networkidle" });
  await dark(page);
}

const stored = (page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "[]"), STORAGE_KEY);
/** El dibujo abierto, ya guardado. */
async function saved(page) {
  await page.waitForTimeout(SAVE_WAIT);
  return (await stored(page))[0];
}
const boxOf = (room) => {
  const [xs, ys] = [room.vertices.map((v) => v.x), room.vertices.map((v) => v.y)];
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};
const roomOf = (drawing, name) => drawing.rooms.find((room) => room.name === name);

const toStep = async (page, name) => {
  await page.getByRole("navigation", { name: "Pasos" }).getByRole("button", { name }).locator("visible=true").first().click();
  await page.waitForTimeout(FLIGHT);
};
const inPalette = (page, palette, name) => page.getByRole("group", { name: palette }).getByRole("button", { name, exact: true });

async function tap(page, at) {
  if (MOBILE) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(120);
}

/** Arrastra con el dedo o con el ratón. */
async function drag(page, cdp, from, to) {
  if (MOBILE) {
    const at = (p) => [{ x: p.x, y: p.y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
    for (let step = 1; step <= 8; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at({ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 }) });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
  }
  await page.waitForTimeout(150);
}

/** Del plano (metros) a la pantalla: se saca del propio lienzo. */
async function screenOf(page) {
  const { box, k, ox, oy } = await page.evaluate(() => {
    const canvas = document.querySelector("[data-canvas]");
    const [, ox, oy, k] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(canvas.querySelector("svg > g").getAttribute("transform"));
    const { x, y } = canvas.getBoundingClientRect();
    return { box: { x, y }, k: Number(k), ox: Number(ox), oy: Number(oy) };
  });
  return { k, at: (x, y) => ({ x: box.x + ox + x * k, y: box.y + oy + y * k }) };
}

/** El editor: la lista de planos sigue detrás, con botones que se llaman igual. */
const inEditor = (page) => page.getByRole("dialog", { name: /^Editor del plano/ });
const undo = (page) => page.getByRole("button", { name: "Deshacer" });
const redo = (page) => page.getByRole("button", { name: "Rehacer" });

/** Lo que se ve y se toca: con nombre, a mano y sin salirse de la pantalla. */
async function review(page, where) {
  const found = await page.evaluate((touch) => {
    const visible = (el) => {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden") return false;
      return box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
    };
    const editor = document.querySelector("[role=dialog][aria-label^='Editor']") ?? document.querySelector("section[aria-labelledby=empezar]");
    const controls = [...editor.querySelectorAll("button, a, input, select")].filter(visible);
    const nameOf = (el) => el.getAttribute("aria-label") || el.innerText?.trim() || (el.labels?.[0]?.innerText ?? "").trim() || el.title;
    return {
      unnamed: controls.filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 120)),
      // Las medidas del plano llevan alrededor una zona de toque mayor de lo que se ve.
      small: touch ? controls.filter((el) => !el.dataset.chip && el.getAttribute("aria-label") !== "Nombre del plano" && el.getBoundingClientRect().height < 40).map((el) => `${nameOf(el)} ${Math.round(el.getBoundingClientRect().height)}`) : [],
      wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, MOBILE);
  check(`${where}: todo tiene nombre`, found.unnamed.length === 0, found.unnamed.join(" "));
  if (MOBILE) check(`${where}: se acierta con el dedo`, found.small.length === 0, found.small.join(", "));
  check(`${where}: nada se sale de la pantalla`, found.wide <= 0, `${found.wide} px`);
}

// ---------------------------------------------------------------------------
// El principio: el papel en blanco
// ---------------------------------------------------------------------------

/** Lo que queda a la vista en un iPhone corriente con las barras de Safari puestas. */
const SAFARI_HEIGHT = 664;
/** Lo que ocupa el teclado de números. */
const KEYBOARD_HEIGHT = 291;
/** Lo que va por encima del dedo lo que se lleva desde la fila. */
const LIFT = MOBILE ? 40 : 0;

/** El teclado del móvil, de mentira: encoge la parte visible de la página, como hace Safari. */
const fakeKeyboard = (page) =>
  page.addInitScript(() => {
    const view = new EventTarget();
    let hidden = 0;
    Object.defineProperties(view, { height: { get: () => window.innerHeight - hidden }, width: { get: () => window.innerWidth }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 } });
    Object.defineProperty(window, "visualViewport", { value: view, configurable: true });
    window.keyboard = (height) => {
      hidden = height;
      view.dispatchEvent(new Event("resize"));
    };
  });

/** El lienzo en la pantalla y, en metros y en píxeles, dónde está cada estancia. */
async function canvasOf(page) {
  const box = await page.locator("[data-canvas]").boundingBox();
  return { ...box, map: await screenOf(page) };
}
const middleOf = (map, room) => {
  const box = boxOf(room);
  return map.at(box.x + box.w / 2, box.y + box.h / 2);
};
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function starting(browser) {
  const { context, page, errors, cdp } = await newPage(browser, { height: SAFARI_HEIGHT });
  if (MOBILE) await fakeKeyboard(page);
  await toStart(page);
  await page.getByRole("button", { name: /^En blanco/ }).first().click();
  await page.waitForSelector("[data-canvas]");
  await page.waitForTimeout(400);
  await shot(page, "00-papel-en-blanco");
  await review(page, "Papel en blanco");
  const first = page.getByRole("button", { name: "Poner el salón" });
  const settled = () => page.waitForTimeout(FLIGHT);
  const step = (dx, dy) => (MOBILE ? { x: dx, y: dy } : { x: dx * 2, y: dy * 2 });

  // De una esquina a la contraria, sin elegir nada antes. Se empieza encima del botón, que no estorba.
  let canvas = await canvasOf(page);
  const from = { x: canvas.x + canvas.width * 0.2, y: canvas.y + canvas.height * 0.25 };
  const size = step(170, 140);
  await drag(page, cdp, from, { x: from.x + size.x, y: from.y + size.y });
  let plan = await saved(page);
  const drawn = plan && plan.rooms.length === 1 ? boxOf(plan.rooms[0]) : null;
  check("La primera estancia se dibuja arrastrando en el papel", drawn && near(drawn.w, size.x / canvas.map.k, 0.06) && near(drawn.h, size.y / canvas.map.k, 0.06), drawn ? `${drawn.w.toFixed(2)} × ${drawn.h.toFixed(2)} m` : "no hay ninguna");
  check("... y es el salón", plan?.rooms[0]?.name === "Salón");
  await undo(page).click();
  await settled();
  check("Al deshacerla vuelve el papel en blanco", await first.isVisible());

  await drag(page, cdp, from, { x: from.x + size.x, y: from.y + 6 });
  check("Un barrido de lado no deja una estancia", await first.isVisible());
  check("... y se explica cómo se hace", await page.getByText(/Arrastra en diagonal/).isVisible());

  // Con el botón, en el centro de lo que se ve.
  await first.click();
  await settled();
  plan = await saved(page);
  canvas = await canvasOf(page);
  const centred = middleOf(canvas.map, plan.rooms[0]);
  check("Con el botón, el salón sale en el centro", apart(centred, { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }) < 45, `a ${apart(centred, { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }).toFixed(0)} px`);
  await shot(page, "00-primera-estancia");

  // Arrastrada, se queda debajo del dedo; ni al soltarla, ni al elegirla, ni al dejarla se mueve el plano.
  const by = step(-46, -24);
  await drag(page, cdp, centred, { x: centred.x + by.x, y: centred.y + by.y });
  await settled();
  plan = await saved(page);
  let now = middleOf(await screenOf(page), plan.rooms[0]);
  check("La estancia se queda donde se suelta", apart(now, { x: centred.x + by.x, y: centred.y + by.y }) < 3, `a ${apart(now, { x: centred.x + by.x, y: centred.y + by.y }).toFixed(1)} px`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await settled();
  const left = middleOf(await screenOf(page), plan.rooms[0]);
  await tap(page, left);
  await settled();
  const chosen = middleOf(await screenOf(page), plan.rooms[0]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await settled();
  check("Al elegirla y dejarla, el plano no se mueve", apart(now, left) < 1 && apart(left, chosen) < 1 && apart(chosen, middleOf(await screenOf(page), plan.rooms[0])) < 1);
  now = middleOf(await screenOf(page), plan.rooms[0]);
  await drag(page, cdp, now, { x: now.x + 40, y: now.y + 30 });
  await settled();
  plan = await saved(page);
  check("Se arrastra directamente, sin elegirla antes", apart(middleOf(await screenOf(page), plan.rooms[0]), { x: now.x + 40, y: now.y + 30 }) < 3);

  // La segunda, desde la fila de botones hasta su sitio.
  const carry = async (button, to) => {
    const box = await button.boundingBox();
    await drag(page, cdp, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: to.x, y: to.y + LIFT });
    await settled();
  };
  const kitchen = inPalette(page, "Añadir una estancia", "Cocina");
  const wallOf = () => plan.walls.inner;
  let living = boxOf(plan.rooms[0]);
  let map = await screenOf(page);
  await carry(kitchen, map.at(living.x + living.w + 1.2, living.y + 1.9));
  plan = await saved(page);
  check("La segunda se lleva arrastrando su botón", plan.rooms.length === 2 && near(boxOf(plan.rooms[1]).x, living.x + living.w + wallOf()), plan.rooms.length === 2 ? `tabique de ${((boxOf(plan.rooms[1]).x - living.x - living.w) * 100).toFixed(0)} cm` : `${plan.rooms.length} estancias`);
  await shot(page, "00-segunda-estancia");
  await undo(page).click();
  await settled();
  map = await screenOf(page);
  await carry(kitchen, map.at(living.x + living.w + 0.7, living.y + 1.9));
  plan = await saved(page);
  check("Soltada un poco encima del salón, se pone a su lado", plan.rooms.length === 2 && near(boxOf(plan.rooms[1]).x, living.x + living.w + wallOf()));
  const palette = await inPalette(page, "Añadir una estancia", "Dormitorio").boundingBox();
  await carry(inPalette(page, "Añadir una estancia", "Dormitorio"), { x: palette.x + (MOBILE ? -40 : 60), y: palette.y + palette.height + 20 - LIFT });
  plan = await saved(page);
  check("Soltada fuera del plano, no se pone", plan.rooms.length === 2);

  // Puertas y mecanismos, igual.
  await toStep(page, /Puertas/);
  living = boxOf(plan.rooms[0]);
  map = await screenOf(page);
  await carry(inPalette(page, "Poner puertas y ventanas", "Puerta"), map.at(living.x + living.w - 0.2, living.y + living.h / 2));
  plan = await saved(page);
  check("Una puerta se lleva hasta su pared", plan.openings.length === 1 && plan.openings[0].kind === "door");
  // Con la primera puesta el panel encoge y el plano se encuadra otra vez.
  map = await screenOf(page);
  await carry(inPalette(page, "Poner puertas y ventanas", "Ventana"), map.at(living.x + living.w / 2, living.y + living.h / 2));
  plan = await saved(page);
  check("... y donde no va, se dice y no se pone", plan.openings.length === 1 && (await page.getByText(/^Ahí no cabe/).isVisible()));
  await toStep(page, /Instalación/);
  map = await screenOf(page);
  await carry(inPalette(page, "Enchufes", "Enchufe"), map.at(living.x + 0.25, living.y + living.h / 2));
  await page.getByRole("tab", { name: "Luz" }).click();
  await carry(inPalette(page, "Luz", "Luz de techo"), map.at(living.x + living.w / 2 + 0.05, living.y + living.h / 2 - 0.05));
  plan = await saved(page);
  const [socket, light] = plan.points;
  check("Un enchufe se lleva a la pared", Boolean(socket?.edge));
  check("... y una luz, al centro del techo", light && near(light.x, living.x + living.w / 2) && near(light.y, living.y + living.h / 2));

  if (MOBILE) {
    // Si el navegador se queda con el gesto, en el iPhone se sale del editor.
    const kept = await page.locator("[data-canvas]").evaluate((canvas) => {
      const event = new TouchEvent("touchstart", { bubbles: true, cancelable: true, changedTouches: [new Touch({ identifier: 9, target: canvas, clientX: 200, clientY: 200 })] });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    });
    check("Deslizar el dedo por el lienzo no cambia de página", kept);

    // Con el teclado fuera se sigue viendo la estancia que se mide.
    await toStep(page, /Estancias/);
    map = await screenOf(page);
    await tap(page, middleOf(map, plan.rooms[0]));
    await settled();
    const chip = await page.locator("[data-chip]").first().boundingBox();
    await tap(page, { x: chip.x + chip.width / 2, y: chip.y + chip.height / 2 });
    await page.getByRole("group", { name: "Medida de la pared" }).getByRole("textbox").waitFor();
    await page.evaluate((height) => window.keyboard(height), KEYBOARD_HEIGHT);
    await page.waitForTimeout(FLIGHT + 200);
    await shot(page, "00-con-teclado");
    canvas = await canvasOf(page);
    const [a, b] = [canvas.map.at(living.x, living.y), canvas.map.at(living.x + living.w, living.y + living.h)];
    const bar = await page.getByRole("group", { name: "Medida de la pared" }).boundingBox();
    check("Con el teclado fuera se ve la estancia entera, debajo de la medida", a.x > canvas.x && a.y >= bar.y + bar.height && b.x < canvas.x + canvas.width && b.y < canvas.y + canvas.height && b.y < SAFARI_HEIGHT - KEYBOARD_HEIGHT, `lienzo de ${canvas.width.toFixed(0)} × ${canvas.height.toFixed(0)}, a ${canvas.map.k.toFixed(0)} px/m`);
    const covered = await page.evaluate(() => Boolean(document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 40)?.closest("[role='dialog']")));
    check("Mientras sube y baja el teclado no asoma la página de detrás", covered);
    await page.evaluate(() => window.keyboard(0));
    await page.keyboard.press("Escape");
    await settled();

    // Con el móvil tumbado, el panel va al lado y no debajo.
    await page.setViewportSize({ width: 667, height: 331 });
    await page.waitForTimeout(FLIGHT + 200);
    canvas = await canvasOf(page);
    await shot(page, "00-tumbado");
    check("Con el móvil tumbado queda sitio para dibujar", canvas.width > 340 && canvas.height > 260, `${canvas.width.toFixed(0)} × ${canvas.height.toFixed(0)}`);
    await review(page, "Móvil tumbado");

    // La fila se desliza de lado y la rejilla de la tableta, hacia abajo: hacia el otro lado se coge.
    const slides = () => inPalette(page, "Añadir una estancia", "Cocina").evaluate((button) => getComputedStyle(button).touchAction);
    const row = await slides();
    await page.setViewportSize({ width: 1180, height: 760 });
    const grid = await slides();
    check("Los botones de las estancias dejan deslizar su fila y su rejilla", row === "pan-x" && grid === "pan-y", `${row} y ${grid}`);
  }
  check("El principio: sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

// ---------------------------------------------------------------------------
// Dibujar
// ---------------------------------------------------------------------------

async function drawing(browser) {
  const { context, page, errors, cdp } = await newPage(browser);
  await toStart(page);
  await review(page, "Entrada");
  await shot(page, "01-entrada");

  // Se abre y se deja: no queda un plano vacío en la lista.
  await page.getByRole("button", { name: /^En blanco/ }).first().click();
  await page.waitForSelector("[data-canvas]");
  check("El plano abierto va en la dirección", /\?plano=/.test(page.url()), page.url().replace(BASE, ""));
  check("La página de detrás no se puede tocar ni leer", await page.evaluate(() => document.querySelector("main").inert));
  await page.getByRole("button", { name: "Salir a mis planos" }).click();
  await page.waitForSelector("[data-canvas]", { state: "detached" });
  await page.waitForTimeout(200);
  check("Un plano que se deja en blanco no se guarda", (await stored(page)).length === 0);
  check("Al salir, la página vuelve a funcionar", !(await page.evaluate(() => document.querySelector("main").inert)));

  await page.getByRole("button", { name: /^En blanco/ }).first().click();
  await page.waitForSelector("[data-canvas]");
  await page.waitForTimeout(300);
  await shot(page, "02-en-blanco");
  await page.getByRole("button", { name: "Poner el salón" }).click();
  await page.waitForTimeout(FLIGHT);

  // La medida, tocando la cota.
  const chip = page.locator("[data-chip]").first();
  const spot = await chip.boundingBox();
  await tap(page, { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 });
  const measure = page.getByRole("group", { name: "Medida de la pared" });
  const field = measure.getByRole("textbox");
  await field.waitFor();
  check("Al tocar una medida se puede escribir ya", await field.evaluate((el) => document.activeElement === el));
  await field.fill("5,2");
  await field.press("Enter");
  await page.waitForTimeout(FLIGHT);
  let plan = await saved(page);
  check("La medida escrita es la de la pared", near(boxOf(plan.rooms[0]).w, 5.2) || near(boxOf(plan.rooms[0]).h, 5.2), JSON.stringify(boxOf(plan.rooms[0])));

  // Una medida imposible se explica y no rompe nada.
  await page.getByLabel("Largo", { exact: true }).fill("80");
  await page.getByLabel("Largo", { exact: true }).press("Enter");
  check("Una medida imposible se explica", await page.getByText(/Como mucho/).isVisible());
  plan = await saved(page);
  check("... y el dibujo no cambia", boxOf(plan.rooms[0]).h < 10);

  // Las demás estancias, sin pisarse y pegadas.
  for (const name of ["Cocina", "Dormitorio", "Baño", "Pasillo"]) {
    await inPalette(page, "Añadir una estancia", name).click();
    await page.waitForTimeout(FLIGHT);
  }
  plan = await saved(page);
  check("Cinco estancias puestas de cinco toques", plan.rooms.length === 5, plan.rooms.map((room) => room.name).join(", "));
  const apart = plan.rooms.every((a, i) => plan.rooms.every((b, j) => {
    if (i === j) return true;
    const [p, q] = [boxOf(a), boxOf(b)];
    return p.x + p.w <= q.x - 0.05 || q.x + q.w <= p.x - 0.05 || p.y + p.h <= q.y - 0.05 || q.y + q.h <= p.y - 0.05;
  }));
  check("Ninguna pisa a otra y queda sitio para el tabique", apart);
  await shot(page, "03-cinco-estancias");
  await review(page, "Estancias");

  // Arrastrar una estancia y dejarla donde estaba con «Deshacer».
  await page.keyboard.press("Escape");
  await page.waitForTimeout(FLIGHT);
  const before = boxOf(roomOf(plan, "Pasillo"));
  let map = await screenOf(page);
  await tap(page, map.at(before.x + before.w / 2, before.y + before.h / 2));
  await page.waitForTimeout(FLIGHT);
  map = await screenOf(page);
  const grab = map.at(before.x + before.w * 0.3, before.y + before.h / 2);
  await drag(page, cdp, grab, { x: grab.x + (MOBILE ? 24 : 90), y: grab.y + (MOBILE ? 60 : 130) });
  plan = await saved(page);
  const moved = boxOf(roomOf(plan, "Pasillo"));
  check("Una estancia se arrastra a otro sitio", Math.hypot(moved.x - before.x, moved.y - before.y) > 0.3, `${(moved.x - before.x).toFixed(2)}, ${(moved.y - before.y).toFixed(2)} m`);
  await undo(page).click();
  plan = await saved(page);
  check("«Deshacer» la devuelve a su sitio", near(boxOf(roomOf(plan, "Pasillo")).x, before.x) && near(boxOf(roomOf(plan, "Pasillo")).y, before.y));
  await redo(page).click();
  plan = await saved(page);
  check("«Rehacer» la vuelve a mover", near(boxOf(roomOf(plan, "Pasillo")).x, moved.x));
  await undo(page).click();
  await page.waitForTimeout(FLIGHT);

  // Quitarle una esquina al salón.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(FLIGHT);
  plan = await saved(page);
  const living = boxOf(roomOf(plan, "Salón"));
  map = await screenOf(page);
  await tap(page, map.at(living.x + living.w / 2, living.y + living.h * 0.35));
  await page.waitForTimeout(FLIGHT);
  await page.getByRole("button", { name: "Quitar esquina", exact: true }).click();
  await page.waitForTimeout(FLIGHT);
  map = await screenOf(page);
  await tap(page, map.at(living.x + 0.3, living.y + 0.3));
  await page.waitForTimeout(300);
  plan = await saved(page);
  check("Se le quita una esquina a una estancia", roomOf(plan, "Salón").vertices.length === 6, `${roomOf(plan, "Salón").vertices.length} esquinas`);
  await shot(page, "04-esquina-quitada");
  await page.getByRole("button", { name: "Rectángulo", exact: true }).click();
  plan = await saved(page);
  check("... y vuelve a ser un rectángulo", roomOf(plan, "Salón").vertices.length === 4);

  // Cambiar el nombre y borrarla y deshacer.
  await page.getByLabel("Nombre", { exact: true }).fill("Salón comedor");
  await page.getByLabel("Nombre", { exact: true }).press("Enter");
  plan = await saved(page);
  check("Se le cambia el nombre", Boolean(roomOf(plan, "Salón comedor")));
  await inEditor(page).getByRole("button", { name: "Borrar", exact: true }).click();
  plan = await saved(page);
  check("Se borra una estancia", plan.rooms.length === 4);
  await undo(page).click();
  plan = await saved(page);
  check("... y se recupera", plan.rooms.length === 5);

  if (!MOBILE) {
    await page.locator("[data-canvas]").focus();
    const zoom = async () => (await screenOf(page)).k;
    const start = await zoom();
    await page.keyboard.press("+");
    await page.waitForTimeout(FLIGHT);
    const closer = await zoom();
    await page.keyboard.press("0");
    await page.waitForTimeout(FLIGHT);
    check("Con el teclado: + acerca y 0 lo enseña entero", closer > start * 1.2 && near(await zoom(), start, start * 0.02), `${start.toFixed(0)}, ${closer.toFixed(0)}, ${(await zoom()).toFixed(0)} px/m`);
  }

  // Puertas y ventanas.
  await toStep(page, /Puertas/);
  await page.getByRole("button", { name: "Poner puertas y ventanas", exact: true }).click();
  await page.waitForTimeout(300);
  plan = await saved(page);
  const count = (kind) => plan.openings.filter((opening) => opening.kind === kind).length;
  check("Puertas y ventanas puestas solas", count("entrance") === 1 && count("door") + count("passage") + count("open") >= 4 && count("window") >= 2, `${count("entrance")} entrada, ${count("door")} puertas, ${count("window")} ventanas`);
  await shot(page, "05-puertas");
  await review(page, "Puertas");
  const opened = plan.openings.find((opening) => opening.kind === "window");
  const room = plan.rooms.find((item) => item.id === opened.roomId);
  const index = room.vertices.findIndex((vertex) => vertex.id === opened.edge);
  const [a, b] = [room.vertices[index], room.vertices[(index + 1) % room.vertices.length]];
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  map = await screenOf(page);
  await tap(page, map.at(a.x + ((b.x - a.x) / long) * opened.at, a.y + ((b.y - a.y) / long) * opened.at));
  await page.waitForTimeout(FLIGHT);
  const width = page.getByLabel("Ancho", { exact: true });
  await width.fill("0,8");
  await width.press("Enter");
  plan = await saved(page);
  check("Se cambia el ancho de una ventana tocándola", near(plan.openings.find((item) => item.id === opened.id).width, 0.8), `${plan.openings.find((item) => item.id === opened.id).width} m`);

  // Los mecanismos.
  await toStep(page, /Instalación/);
  const asked = Number(/(\d+)/.exec(await page.getByText(/Faltan \d+ puntos/).first().innerText())?.[1]);
  await page.getByRole("button", { name: "Poner lo que pide la norma" }).click();
  await page.waitForTimeout(500);
  plan = await saved(page);
  check("Pone de una vez lo que pide la ITC-BT-25", await page.getByText("Están los mínimos de la ITC-BT-25").isVisible(), `pedía ${asked}, puestos ${plan.points.length}`);
  check("... con el cuadro y el timbre", plan.points.some((point) => point.block === "IC_ELEC_CUADRO_GENERAL") && plan.points.some((point) => point.block === "IC_ELEC_PULSADOR"));
  await page.waitForTimeout(3900);
  await shot(page, "06-instalacion");
  await review(page, "Instalación");
  const total = plan.points.length;
  await page.getByRole("button", { name: "Teleco", exact: true }).click();
  plan = await saved(page);
  check("Se añaden las tomas de teleco", plan.points.length > total && plan.points.some((point) => point.block.startsWith("IC_TEL_")), `${plan.points.length - total} más`);

  // Un mecanismo a mano, y quitarlo.
  await page.getByRole("tab", { name: "Luz" }).click();
  await inPalette(page, "Luz", "Luz de techo").click();
  const bedroom = boxOf(roomOf(plan, "Dormitorio 1") ?? roomOf(plan, "Dormitorio"));
  map = await screenOf(page);
  await tap(page, map.at(bedroom.x + bedroom.w * 0.3, bedroom.y + bedroom.h * 0.3));
  await page.keyboard.press("Escape");
  const placed = await saved(page);
  check("Se pone un punto de luz tocando su sitio", placed.points.length === plan.points.length + 1);
  await undo(page).click();

  // Salir y volver.
  await page.waitForTimeout(SAVE_WAIT);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("[data-canvas]");
  const again = await stored(page);
  check("Al recargar sigue abierto y entero", again[0].rooms.length === 5 && again[0].points.length === plan.points.length);
  await dark(page);
  await page.goBack();
  await page.waitForSelector("[data-canvas]", { state: "detached" });
  const card = page.locator("section[aria-labelledby=tus-planos] li").first();
  check("El botón de atrás cierra el plano y queda en la lista", await card.isVisible(), (await card.innerText()).replace(/\n+/g, " · "));
  await card.scrollIntoViewIfNeeded();
  await shot(page, "07-lista");
  await card.getByRole("button", { name: "Duplicar" }).click();
  check("Se duplica", (await stored(page)).length === 2);
  await card.getByRole("button", { name: "Borrar" }).click();
  await card.getByRole("button", { name: "No", exact: true }).click();
  check("Borrar pregunta antes", (await stored(page)).length === 2);
  await card.getByRole("button", { name: "Borrar" }).click();
  await card.getByRole("button", { name: "Sí, borrar" }).click();
  check("... y luego borra", (await stored(page)).length === 1);

  check("Dibujar: sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

// ---------------------------------------------------------------------------
// Lo que sale
// ---------------------------------------------------------------------------

async function fromTemplate(page, name = /^Piso de 2/) {
  await toStart(page);
  await page.getByRole("button", { name }).first().click();
  await page.waitForSelector("[data-canvas]");
  await toStep(page, /Instalación/);
  await page.getByRole("button", { name: "Poner lo que pide la norma" }).click();
  await toStep(page, /Resultado/);
}

async function result(browser) {
  const { context, page, errors } = await newPage(browser);
  await fromTemplate(page);
  check("El repaso lo da por bueno", await page.getByText("El plano cuadra y están los mínimos de la ITC-BT-25.").isVisible());
  await page.waitForTimeout(300);
  await shot(page, "10-resultado");
  await review(page, "Resultado");

  // DXF
  const [dxf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /DXF para CAD/ }).click()]);
  const text = fs.readFileSync(await dxf.path(), "latin1");
  check("El DXF baja con su nombre", /^plano-.*\.dxf$/.test(dxf.suggestedFilename()), dxf.suggestedFilename());
  check("... en R12, con sus muros, sus bloques y su final", /\$ACADVER\r\n1\r\nAC1009\r\n/.test(text) && /\r\nMUROS\r\n/.test(text) && /\r\nINSERT\r\n/.test(text) && /\r\nEOF\r\n$/.test(text), `${Math.round(text.length / 1024)} kB`);

  // PDF
  await page.getByRole("button", { name: /Plano en PDF/ }).click();
  const dialog = page.getByRole("dialog", { name: "Plano en PDF" });
  await dialog.waitFor();
  await dialog.getByText("Hoja 1 de 2").waitFor();
  await dialog.getByLabel("Obra o dirección").fill("C/ Mayor, 12, 3.º B");
  await dialog.getByLabel("Promotor o cliente").fill("Lucía Ferrer Soler");
  await dialog.getByLabel("Empresa instaladora").fill("Instalaciones Ferrer");
  await page.waitForTimeout(600);
  const sheet = await dialog.getByRole("list", { name: "Hojas del plano" }).innerText();
  check("La vista previa lleva el cajetín", sheet.includes("C/ Mayor, 12, 3.º B") && sheet.includes("Instalaciones Ferrer"));
  await shot(page, "11-plano-en-pdf");
  const [pdf] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Descargar PDF" }).click()]);
  const bytes = fs.readFileSync(await pdf.path());
  check("El PDF se descarga", bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 8000, `${pdf.suggestedFilename()}, ${Math.round(bytes.length / 1024)} kB`);
  await dialog.getByLabel("Papel").selectOption("A3");
  await page.waitForTimeout(400);
  check("En A3 sigue habiendo dos hojas", await dialog.getByText("Hoja 2 de 2").isVisible());
  await dialog.getByRole("button", { name: "Distribución" }).click();
  await page.waitForTimeout(400);
  check("Se puede sacar solo la instalación", await dialog.getByText("Hoja 1 de 1").isVisible());
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Plano en PDF/ }).click();
  await dialog.waitFor();
  check("La obra y el promotor se recuerdan", (await dialog.getByLabel("Obra o dirección").inputValue()) === "C/ Mayor, 12, 3.º B" && (await dialog.getByLabel("Empresa instaladora").inputValue()) === "Instalaciones Ferrer");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });

  // Invitado: el 3D pide una cuenta gratuita, y lo dice.
  await page.getByRole("button", { name: /Verlo en 3D/ }).click();
  await page.waitForURL(/\/planos#dibujo-/);
  await page.getByRole("link", { name: /cuenta/i }).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
  check("Sin cuenta, el 3D explica qué hace falta", await page.getByText(/cuenta gratuita|cuenta gratis/i).first().isVisible());
  await shot(page, "12-sin-cuenta");

  check("Resultado: sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

/** Con Pro con planos: del dibujo salen los circuitos, los metros y la memoria con su croquis. */
async function account(browser) {
  const { context, page, errors } = await newPage(browser, { plan: "proPlanos" });
  await fromTemplate(page);
  await page.getByRole("button", { name: /Verlo en 3D/ }).click();
  await page.waitForURL(/\/planos#dibujo-/);
  await page.getByText("Mediciones del plano").waitFor({ timeout: 40000 });
  await page.waitForTimeout(1200);
  const body = await page.locator("main").innerText();
  const metres = Number(/([\d.]+)(?:,\d+)?\s*m\s*(?:de\s*)?(?:tubo)/i.exec(body.replace(/\s+/g, " "))?.[1]?.replace(".", "") ?? NaN);
  check("El dibujo se mide en 3D", /7|8|9/.test(body) && body.includes("circuitos"), Number.isNaN(metres) ? "" : `${metres} m de tubo`);
  await shot(page, "20-en-3d");
  const go = page.getByRole("button", { name: "Hacer el papeleo" });
  await go.scrollIntoViewIfNeeded();
  await go.click();
  await page.waitForURL(/\/documentos/);
  await page.waitForTimeout(1200);
  await dark(page);
  const section = page.getByRole("button", { name: /Croquis, fecha y firma/ }).first();
  await section.scrollIntoViewIfNeeded();
  check("La memoria llega con el croquis dibujado", /Croquis dibujado/.test(await section.innerText()), (await section.innerText()).replace(/\n+/g, " · "));
  await section.click();
  await page.waitForTimeout(500);
  await page.getByText("Croquis del trazado", { exact: true }).first().scrollIntoViewIfNeeded();
  await shot(page, "21-croquis");
  check("Cuenta: sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

// ---------------------------------------------------------------------------
// Calcar
// ---------------------------------------------------------------------------

/** Una hoja «escaneada»: un piso de 9,00 × 6,00 m por dentro, a 100 px/m, con dos tabiques. */
const SCAN = { scale: 100, origin: { x: 350, y: 300 }, width: 9, height: 6, split: 5.4, wall: 0.12 };

const scannedSheet = (page) =>
  page.evaluate(async ({ scale, origin, width, height, split, wall }) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1600, 1200];
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#222";
    const rect = (x, y, w, h) => pen.fillRect(origin.x + x * scale, origin.y + y * scale, w * scale, h * scale);
    const outer = 0.25;
    rect(-outer, -outer, width + 2 * outer, outer);
    rect(-outer, height, width + 2 * outer, outer);
    rect(-outer, -outer, outer, height + 2 * outer);
    rect(width, -outer, outer, height + 2 * outer);
    rect(split, 0, wall, height);
    pen.font = "30px sans-serif";
    pen.fillText("SALÓN", origin.x + 220, origin.y + 300);
    pen.fillText("COCINA", origin.x + 650, origin.y + 300);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, SCAN);

async function tracing(browser) {
  const { context, page, errors, cdp } = await newPage(browser);
  await toStart(page);
  const image = Buffer.from(await scannedSheet(page));
  await page.getByRole("button", { name: /^Calcar un plano/ }).first().click();
  await page.getByRole("dialog", { name: "Calcar un plano" }).waitFor();
  await shot(page, "30-calcar");
  await page.locator("input[type=file]:not([capture])").last().setInputFiles({ name: "plano.png", mimeType: "image/png", buffer: image });
  // Si la hoja ya viene recta, pasa sola a la medida; si pide las esquinas, se dan por buenas.
  const straight = page.getByRole("button", { name: /^(Enderezar|Ya está recta|Está recta)/ }).first();
  const scale = page.getByRole("dialog", { name: "Dale la medida" });
  await Promise.race([scale.waitFor({ timeout: 25000 }), straight.waitFor({ timeout: 25000 })]);
  if (!(await scale.isVisible())) {
    const skip = page.getByRole("button", { name: /recta/ }).first();
    await ((await skip.count()) ? skip : straight).click();
    await scale.waitFor({ timeout: 25000 });
  }
  await page.waitForTimeout(500);
  const stage = await page.evaluate(() => {
    const box = document.querySelector("[role=dialog][aria-modal] img").getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  });
  const onStage = (x, y) => ({ x: stage.x + ((SCAN.origin.x + x * SCAN.scale) / 1600) * stage.w, y: stage.y + ((SCAN.origin.y + y * SCAN.scale) / 1200) * stage.h });
  const centre = async (name) => {
    const box = await page.getByRole("button", { name }).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await drag(page, cdp, await centre(/^Un extremo de la medida/), onStage(0, 5));
  await drag(page, cdp, await centre(/^El otro extremo de la medida/), onStage(SCAN.width, 5));
  await page.getByLabel("¿Cuánto mide de verdad?").fill("9");
  await shot(page, "31-medida");
  await page.getByRole("button", { name: "Empezar a calcar" }).click();
  await scale.waitFor({ state: "detached", timeout: 20000 });
  await page.waitForSelector("[data-underlay]");
  await page.waitForTimeout(900);

  for (const [name, from, to] of [
    ["Salón", [0, 0], [SCAN.split, SCAN.height]],
    ["Cocina", [SCAN.split + SCAN.wall, 0], [SCAN.width, SCAN.height]],
  ]) {
    const button = inPalette(page, "Añadir una estancia", name);
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
    await page.waitForTimeout(200);
    const map = await page.evaluate(() => {
      const box = document.querySelector("[data-underlay]").getBoundingClientRect();
      return { x: box.x, y: box.y, w: box.width, h: box.height };
    });
    // El dedo nunca cae justo en la pared: se desvía unos píxeles.
    const at = ([x, y], off) => ({ x: map.x + ((SCAN.origin.x + x * SCAN.scale) / 1600) * map.w + off, y: map.y + ((SCAN.origin.y + y * SCAN.scale) / 1200) * map.h - off });
    await drag(page, cdp, at(from, 4), at(to, -4));
    await page.waitForTimeout(300);
  }
  await shot(page, "32-calcado");
  const plan = await saved(page);
  check("Se calcan dos estancias arrastrando", plan.rooms.length === 2, plan.rooms.map((room) => room.name).join(", "));
  const sizes = plan.rooms.map(boxOf);
  const right = [SCAN.split, SCAN.width - SCAN.split - SCAN.wall];
  check("Lo trazado se pega a las paredes de la imagen", sizes.length === 2 && sizes.every((box, index) => near(box.w, right[index], 0.06) && near(box.h, SCAN.height, 0.06)), sizes.map((box) => `${box.w.toFixed(2)} × ${box.h.toFixed(2)}`).join(" y "));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("[data-underlay]");
  check("La imagen sigue debajo al recargar", true);
  check("Calcar: sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await context.close();
}

// ---------------------------------------------------------------------------
// Sin cobertura
// ---------------------------------------------------------------------------

/** Con la web ya abierta una vez en el dispositivo, en la obra se dibuja, se calca y se sacan el PDF y el DXF sin conexión. */
async function offline(browser) {
  const { context, page, errors } = await newPage(browser);
  await page.goto(`${BASE}/`, { waitUntil: "load" });
  const kept = await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 30000 }).then(
    () => true,
    () => false,
  );
  if (!kept) {
    console.log("(sin cobertura no se prueba: esta web no guarda sus páginas; hace falta la versión de producción)");
    return context.close();
  }
  await context.setOffline(true);
  await fromTemplate(page);
  const [dxf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /DXF para CAD/ }).click()]);
  check("Sin cobertura se dibuja y sale el DXF", fs.statSync(await dxf.path()).size > 10000);
  await page.getByRole("button", { name: /Plano en PDF/ }).click();
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("dialog", { name: "Plano en PDF" }).getByRole("button", { name: "Descargar PDF" }).click()]);
  check("... y el PDF", fs.readFileSync(await pdf.path()).subarray(0, 5).toString() === "%PDF-");
  await toStart(page);
  const image = Buffer.from(await scannedSheet(page));
  await page.getByRole("button", { name: /^Calcar un plano/ }).first().click();
  await page.getByRole("dialog", { name: "Calcar un plano" }).waitFor();
  await page.locator("input[type=file]:not([capture])").last().setInputFiles({ name: "plano.png", mimeType: "image/png", buffer: image });
  await page.getByText(/^(Dale la medida|Endereza la foto)/).first().waitFor({ timeout: 25000 });
  check("... y se calca una imagen", true);
  const real = errors.filter((text) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch RSC/.test(text));
  check("Sin cobertura: sin errores en la consola", real.length === 0, real.slice(0, 3).join(" | "));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  const parts = { principio: starting, dibujar: drawing, resultado: result, calcar: tracing, cuenta: account, "sin-red": offline };
  for (const [name, run] of Object.entries(parts)) {
    if (ONLY && ONLY !== name) continue;
    try {
      await run(browser);
    } catch (error) {
      check(`${name}: llega hasta el final`, false, error.message.split("\n").slice(0, 3).join(" "));
    }
  }
  await browser.close();
  const failed = results.filter((item) => !item.ok);
  console.log(`\n${TAG}: ${results.length - failed.length} de ${results.length} bien`);
  process.exit(failed.length > 0 ? 1 : 0);
})();
