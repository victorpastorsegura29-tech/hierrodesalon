// Prueba en un navegador de verdad (Playwright) de «Ver en la pared».
//
// La foto se hace aquí mismo: una habitación dibujada con una cámara de la que
// se sabe todo. Así se comprueba que la web adivina cómo está girada la pared,
// que con una medida conocida la distancia sale clavada, que la pieza no cambia
// de tamaño al arrastrarla y que en la imagen guardada está donde se dejó.
// Después entra por los otros dos sitios: el cuadro en 3D, que tiene que salir
// igual en otro dispositivo, y la ficha de un punto del plano.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-pared.cjs --url http://localhost:3000 [--movil] [--oscuro] [--capturas /carpeta]

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3000")).replace(/\/$/, "");
const MOBILE = option("movil", false) === true;
const DARK = option("oscuro", false) === true;
const SHOTS = option("capturas", null);
const TAG = `${MOBILE ? "movil" : "escritorio"}${DARK ? "-oscuro" : ""}`;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}
const near = (a, b, within) => Math.abs(a - b) <= within;

// ----- La habitación y su cámara -----

const RAD = Math.PI / 180;
const ROOM = { width: 1500, height: 2000, focal: 1500, pitch: -7, turn: 14, depth: 2.7, eye: 1.45 };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const AXES = (() => {
  const [p, t] = [ROOM.pitch * RAD, ROOM.turn * RAD];
  const up = [0, Math.cos(p), -Math.sin(p)];
  const away = cross(up, [1, 0, 0]);
  const right = [Math.cos(t), away[1] * Math.sin(t), away[2] * Math.sin(t)];
  return { right, up, out: cross(right, up) };
})();

/** Dónde se ve en la foto un punto de la pared: a lo ancho desde el centro de la foto y a lo alto desde el suelo, en metros. */
function seen(x, y) {
  const v = y - ROOM.eye - ROOM.depth * AXES.up[2] * -1;
  const point = [0, 1, 2].map((axis) => AXES.right[axis] * x + AXES.up[axis] * v + (axis === 2 ? -ROOM.depth : 0));
  return { x: ROOM.width / 2 - (point[0] / point[2]) * ROOM.focal, y: ROOM.height / 2 + (point[1] / point[2]) * ROOM.focal };
}
/** Puerta de la pared de enfrente, en metros. */
const DOOR = { x0: -0.95, x1: -0.225, y0: 0, y1: 2.03 };

/** Pinta la foto en la página y la devuelve en JPEG. */
async function roomPhoto(page) {
  const base64 = await page.evaluate(
    ({ ROOM, AXES, DOOR }) => {
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [ROOM.width, ROOM.height];
      const context = canvas.getContext("2d");
      const image = context.createImageData(canvas.width, canvas.height);
      const eye = { x: ROOM.depth * AXES.right[2], y: ROOM.eye, z: ROOM.depth * AXES.out[2] };
      const front = [
        [-3, 3, 0, 0.08, [120, 90, 70]],
        [DOOR.x0 - 0.07, DOOR.x1 + 0.07, 0, DOOR.y1 + 0.07, [118, 84, 60]],
        [DOOR.x0, DOOR.x1, DOOR.y0, DOOR.y1, [150, 112, 82]],
        [1.1, 1.9, 1, 2.1, [96, 98, 104]],
        [1.16, 1.84, 1.06, 2.04, [214, 224, 236]],
      ];
      const side = [
        [-9, 9, 0, 0.08, [112, 84, 66]],
        [0.4, 1.7, 0, 2.2, [90, 66, 50]],
      ];
      const paint = (patches, x, y, base) => patches.reduce((color, [x0, x1, y0, y1, own]) => (x >= x0 && x <= x1 && y >= y0 && y <= y1 ? own : color), base);
      for (let py = 0; py < canvas.height; py++)
        for (let px = 0; px < canvas.width; px++) {
          const ray = [(px + 0.5 - ROOM.width / 2) / ROOM.focal, (ROOM.height / 2 - py - 0.5) / ROOM.focal, -1];
          const [dx, dy, dz] = [dot(ray, AXES.right), dot(ray, AXES.up), dot(ray, AXES.out)];
          let [best, color] = [Infinity, [60, 60, 60]];
          const hit = (t, value) => {
            if (t > 0 && t < best) [best, color] = [t, value()];
          };
          if (dz < 0) hit(-eye.z / dz, () => paint(front, eye.x - (dx * eye.z) / dz, eye.y - (dy * eye.z) / dz, [206, 200, 188]));
          if (dx) {
            const wall = dx > 0 ? 2.7 : -2.4;
            const t = (wall - eye.x) / dx;
            hit(t, () => paint(side, eye.z + dz * t, eye.y + dy * t, [186, 181, 170]));
          }
          if (dy < 0) hit(-eye.y / dy, () => [104, 70, 52]);
          if (dy > 0) hit((2.55 - eye.y) / dy, () => [228, 226, 220]);
          const grain = ((px * 7919 + py * 104729) % 7) - 3;
          image.data.set([color[0] + grain, color[1] + grain, color[2] + grain, 255], (py * canvas.width + px) * 4);
        }
      context.putImageData(image, 0, 0);
      return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    },
    { ROOM, AXES, DOOR },
  );
  return Buffer.from(base64, "base64");
}

// ----- Dedo y ratón -----

async function drag(page, from, to, { steps = 8, hold } = {}) {
  const at = (share) => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
  if (!MOBILE) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let step = 1; step <= steps; step++) await page.mouse.move(at(step / steps).x, at(step / steps).y);
    await hold?.();
    await page.mouse.up();
  } else {
    const touch = (type, points) => page.touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await touch("touchStart", [at(0)]);
    for (let step = 1; step <= steps; step++) await touch("touchMove", [at(step / steps)]);
    await hold?.();
    await touch("touchEnd", []);
  }
  await page.waitForTimeout(120);
}

/** Pellizco con dos dedos alrededor de un punto, o la rueda del ratón. */
async function zoom(page, at, factor) {
  if (!MOBILE) {
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, factor > 1 ? -240 : 240);
  } else {
    const touch = (type, gap) => page.touch.send("Input.dispatchTouchEvent", { type, touchPoints: gap ? [{ x: at.x - gap, y: at.y, id: 0 }, { x: at.x + gap, y: at.y, id: 1 }] : [] });
    await touch("touchStart", 40);
    for (let step = 1; step <= 6; step++) await touch("touchMove", 40 * factor ** (step / 6));
    await touch("touchEnd");
  }
  await page.waitForTimeout(200);
}

/** Lo que cambia una captura respecto a otra del mismo tamaño, de 0 a 255 de media. */
const difference = (page, a, b) =>
  page.evaluate(
    async (images) => {
      const [first, second] = await Promise.all(
        images.map(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, canvas.width, canvas.height).data;
        }),
      );
      return first.reduce((sum, value, at) => sum + Math.abs(value - second[at]), 0) / first.length;
    },
    [a.toString("base64"), b.toString("base64")],
  );

const middle = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** De la foto a la pantalla, según dónde esté ahora la imagen. */
async function onScreen(page, spot) {
  const box = await page.locator("[data-foto] img, [role=dialog] img").first().boundingBox();
  return { x: box.x + (spot.x / ROOM.width) * box.width, y: box.y + (spot.y / ROOM.height) * box.height };
}
async function onPhoto(page, at) {
  const box = await page.locator("[data-foto] img").first().boundingBox();
  return { x: ((at.x - box.x) / box.width) * ROOM.width, y: ((at.y - box.y) / box.height) * ROOM.height };
}

/** En el móvil cada ajuste está en su pestaña; en el ordenador se ven todos. */
const tab = async (page, name) => {
  if (MOBILE) await page.getByRole("button", { name, exact: true }).click();
};
const slider = (page, label) => page.locator("label", { hasText: label }).locator("input[type=range]");
const reading = async (page, label) => Number((await slider(page, label).getAttribute("aria-valuetext")).replace(",", ".").replace(/[^\d.-]/g, ""));

// ----- Entrar desde el cuadro y desde el plano -----

async function openPage(browser, base, errors, start = () => {}) {
  const context = await browser.newContext({ ...base, locale: "es-ES", colorScheme: DARK ? "dark" : "light" });
  const page = await context.newPage();
  page.touch = MOBILE ? await context.newCDPSession(page) : null;
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.addInitScript(start);
  if (DARK) await page.addInitScript(() => localStorage.setItem("tema", "oscuro"));
  return page;
}

/** Lo que enseña la página de la pared: el cuadro de la lista, su grupo, la pieza y su medida. */
async function wallPiece(page) {
  await page.waitForSelector("figure [data-ready=true]", { timeout: 30000 });
  return page.evaluate(() => {
    const [name, size] = [...document.querySelectorAll("figcaption > *")].map((part) => part.textContent);
    const option = document.querySelector("main select option:checked");
    return { name, size, panel: option?.textContent, group: option?.parentElement.label };
  });
}

/** Del cuadro en 3D a la pared y, con la misma dirección, en otro dispositivo. */
async function fromPanel(browser, base, errors) {
  const page = await openPage(browser, base, errors, () => localStorage.setItem("instalacalc.cuadro.vista", "3d"));
  await page.goto(`${BASE}/cuadro`, { waitUntil: "load" });
  await page.waitForSelector("#cuadro-3d[data-ready=true]", { timeout: 60000 });
  const link = page.getByRole("link", { name: "Ver en la pared" });
  const example = await link.getAttribute("href");
  // Con calefacción lleva más circuitos y es más alto. En el móvil, cada paso va aparte.
  const step = async (name) => {
    if (MOBILE) await page.getByRole("button", { name }).first().click();
  };
  await step(/Instalación$/);
  await page.getByLabel("Calefacción eléctrica").check();
  await step(/Cuadro$/);
  await page.waitForFunction((before) => document.querySelector("a[href^='/ver-en-la-pared#']").getAttribute("href") !== before, example);
  await page.getByRole("radio", { name: "Con puerta" }).click();
  await link.click();
  await page.waitForURL(/\/ver-en-la-pared#/);
  const mine = await wallPiece(page);
  check("desde el cuadro en 3D sale el mío, con la puerta cerrada", mine.group === "Tus cuadros" && (await page.getByLabel("Con la puerta cerrada").isChecked()), `${mine.panel}, ${mine.size}`);
  check("y se abre por arriba", (await page.evaluate(() => window.scrollY)) === 0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pared-${TAG}-desde-cuadro.png`) });
  const other = await openPage(browser, base, errors);
  await other.goto(page.url(), { waitUntil: "load" });
  const theirs = await wallPiece(other);
  check("y en otro dispositivo, el mismo", theirs.group === "El del enlace" && theirs.panel === mine.panel && theirs.size === mine.size, `${theirs.panel}, ${theirs.size}`);
  await other.goto(`${BASE}${example}`, { waitUntil: "load" });
  await other.reload({ waitUntil: "load" });
  const before = await wallPiece(other);
  check("que no es el de antes de cambiarlo", before.size !== mine.size, before.size);
  await Promise.all([page.context().close(), other.context().close()]);
}

/** De un punto del plano a la pared, en otra pestaña: el plano no se pierde. */
async function fromPlan(browser, base, errors) {
  const page = await openPage(browser, base, errors);
  await page.goto(`${BASE}/planos`, { waitUntil: "load" });
  await page.locator("li", { hasText: "Piso de 3 dormitorios" }).getByRole("button", { name: "Ver este ejemplo" }).click();
  const card = page.locator("#modelo-de-la-instalacion");
  await card.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 90000 });
  await card.getByRole("button", { name: "Planta", exact: true }).first().click();
  await card.locator("[data-point]").first().waitFor();
  const sheet = card.getByRole("region", { name: "Ficha de lo elegido" });
  const plan = card.getByRole("img", { name: /^Plano en planta/ });
  const center = () => plan.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  /** Dónde está el punto. En el móvil puede taparlo un botón de los que van encima: se acerca y se lleva hacia el centro. */
  const spotOf = async (point) => {
    await center();
    await card.getByRole("button", { name: "Recolocar" }).click();
    await page.waitForTimeout(500);
    const from = middle(await plan.boundingBox());
    const stride = (gap) => Math.max(-90, Math.min(90, gap));
    for (let times = 0; times < 9; times++) {
      const at = middle(await point.boundingBox());
      if (await point.evaluate((element, { x, y }) => document.elementFromPoint(x, y) === element, at)) return at;
      if (times < 2) await card.getByRole("button", { name: "Acercar", exact: true }).click();
      else await drag(page, from, { x: from.x + stride(from.x - at.x), y: from.y + stride(from.y - at.y) }, { hold: () => page.waitForTimeout(200) });
      await page.waitForTimeout(400);
    }
    throw new Error("En el plano hay un punto que no se deja ver");
  };
  for (const [title, point, wanted] of [
    // El cuadro no cuelga de ningún circuito, y es el primero de los que no.
    ["Cuadro general", "[data-point]:not([data-owner])", /^Cuadro eléctrico/],
    ["Aire acondicionado", "[data-point][data-owner^=C9]", /^Aire/],
  ]) {
    if (await sheet.count()) await sheet.getByRole("button", { name: "Cerrar la ficha" }).click();
    // Dos toques seguidos serían un doble toque, que acerca.
    await page.waitForTimeout(450);
    const at = await spotOf(card.locator(point).first());
    await page.mouse.click(at.x, at.y);
    await sheet.waitFor({ timeout: 5000 });
    const link = sheet.getByRole("link", { name: "Ver en la pared" });
    await link.scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pared-${TAG}-plano-${title.split(" ")[0].toLowerCase()}.png`) });
    const [opened] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    const piece = await wallPiece(opened);
    check(`del plano a la pared: ${title.toLowerCase()}`, (await sheet.getByRole("heading").first().innerText()).trim() === title && wanted.test(piece.name), `${piece.panel ? `${piece.panel}, ` : ""}${piece.size}`);
    await opened.close();
  }
  check("y el plano sigue abierto", await sheet.isVisible());
  await page.context().close();
}

(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const base = MOBILE ? { ...devices["iPhone 13"], deviceScaleFactor: 1 } : { viewport: { width: 1360, height: 900 } };
  delete base.defaultBrowserType;
  const context = await browser.newContext({ ...base, locale: "es-ES", colorScheme: DARK ? "dark" : "light", acceptDownloads: true });
  const page = await context.newPage();
  page.touch = MOBILE ? await context.newCDPSession(page) : null;
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/favicon|404/.test(message.text())) errors.push(message.text());
  });
  const shot = (name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `pared-${TAG}-${name}.png`) }) : null);

  // ----- La página -----
  await page.goto(`${BASE}/ver-en-la-pared`, { waitUntil: "load" });
  if (DARK) await page.evaluate(() => localStorage.setItem("tema", "oscuro"));
  await page.waitForSelector("[data-ready=true]", { timeout: 30000 });
  check("sale un enchufe en 3D con su medida", (await page.getByText("8,4 × 8,4 cm").count()) === 1);
  await page.getByText("Aire acondicionado", { exact: true }).first().click();
  await page.getByText("90 cm", { exact: true }).click();
  await page.waitForFunction(() => /90 × /.test(document.querySelector("figcaption")?.textContent ?? ""));
  check("lo elegido va en la dirección", page.url().endsWith("#pieza=aire&ancho=90"), page.url().split("#")[1]);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => /90 × /.test(document.querySelector("figcaption")?.textContent ?? ""), null, { timeout: 30000 });
  check("y al volver a abrirla sigue", await page.getByRole("radio", { name: "Aire acondicionado" }).isChecked());
  await page.getByText("Cuadro eléctrico", { exact: true }).first().click();
  await page.waitForFunction(() => document.querySelector("figcaption")?.textContent?.startsWith("Cuadro eléctrico"));
  await page.waitForTimeout(400);
  await shot("cuadro");
  await page.getByText("Enchufes e interruptores", { exact: true }).first().click();
  await page.getByRole("button", { name: "Añadir Antena" }).click();
  await page.waitForFunction(() => /^Marco de 2: enchufe y antena/.test(document.querySelector("figcaption")?.textContent ?? ""));
  check("se le añade una antena al marco", await page.getByText("15,5 × 8,4 cm").waitFor({ timeout: 10000 }).then(() => true, () => false));
  await shot("pagina");

  // ----- La foto -----
  const gallery = page.locator("input[type=file]:not([capture])").first();
  check("la cámara se abre directa desde su botón", (await page.locator("input[type=file][capture=environment]").count()) === 1);
  await gallery.setInputFiles({ name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("hola") });
  await page.getByRole("alert").filter({ visible: true }).first().waitFor();
  check("con algo que no es una foto, avisa", true, await page.getByRole("alert").filter({ visible: true }).first().innerText());
  const jpeg = await roomPhoto(page);
  await gallery.setInputFiles({ name: "pared.jpg", mimeType: "image/jpeg", buffer: jpeg });
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const piece = dialog.getByRole("button", { name: /^Marco de 2.* Se mueve/ });
  await piece.waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
  await shot("foto");
  check("la distancia a la pared, a mano nada más abrirla", await slider(page, "Distancia a la pared").isVisible());
  await tab(page, "Pared");
  const turn = await reading(page, "Giro de la pared");
  check("adivina lo girada que está la pared", near(turn, ROOM.turn, 1.5), `${turn}°, y son ${ROOM.turn}°`);

  // ----- Medir -----
  await tab(page, "Tamaño");
  check("sin medir, a dos metros", near(await reading(page, "Distancia a la pared"), 2, 0.01));
  await dialog.getByRole("button", { name: "Medir algo" }).click();
  const [top, bottom] = [seen(DOOR.x1, DOOR.y1), seen(DOOR.x1, DOOR.y0)];
  // En el móvil la foto empieza de cerca: se aleja para ver la puerta entera.
  if (MOBILE) await zoom(page, middle(await page.locator("[role=dialog] img").first().boundingBox()), 0.3);
  for (const [name, spot] of [
    ["Un extremo", top],
    ["El otro extremo", bottom],
  ])
    await drag(page, middle(await dialog.getByRole("button", { name: new RegExp(`^${name}`) }).boundingBox()), await onScreen(page, spot));
  await shot("medir");
  const use = dialog.getByRole("button", { name: "Usarla" });
  check("sin decir cuánto mide no se puede usar", await use.isDisabled());
  await dialog.getByLabel("Cuánto mide, en centímetros").fill("2");
  await dialog.getByRole("alert").waitFor();
  check("con una medida imposible, avisa", await use.isDisabled(), await dialog.getByRole("alert").innerText());
  await dialog.getByRole("button", { name: /^Puerta/ }).click();
  await use.click();
  await piece.waitFor();
  const depth = await reading(page, "Distancia a la pared");
  check("la distancia sale clavada", near(depth, ROOM.depth, 0.1), `${depth} m, y son ${ROOM.depth} m`);
  check("y lo dice", (await dialog.getByText("A su tamaño, con tu medida de 203 cm.").count()) === 1);

  // ----- Arrastrar -----
  await tab(page, "Pieza");
  await page.waitForTimeout(300);
  /** Lo que tiene que ocupar la pieza en la foto si su centro está en ese punto de la pared. */
  const expected = (x, y) => {
    const corners = [seen(x - 0.0775, y + 0.042), seen(x + 0.0775, y + 0.042), seen(x + 0.0775, y - 0.042), seen(x - 0.0775, y - 0.042)];
    const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
    return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };
  const places = [
    [0.55, 1.5],
    [0.45, 0.45],
    [0.8, 1.1],
  ];
  for (const [x, y] of places) {
    await drag(page, middle(await piece.boundingBox()), await onScreen(page, seen(x, y)), { hold: () => shot(`arrastrar-${y}`) });
    const box = await piece.boundingBox();
    const [a, b] = [await onPhoto(page, { x: box.x, y: box.y }), await onPhoto(page, { x: box.x + box.width, y: box.y + box.height })];
    const [now, wanted, target] = [{ width: b.x - a.x, height: b.y - a.y }, expected(x, y), seen(x, y)];
    const off = Math.hypot((a.x + b.x) / 2 - target.x, (a.y + b.y) / 2 - target.y);
    check(`a ${y} m del suelo sigue midiendo 15,5 cm`, near(now.width / wanted.width, 1, 0.05) && near(now.height / wanted.height, 1, 0.05) && off < 12, `${now.width.toFixed(0)} × ${now.height.toFixed(0)} px, y tocan ${wanted.width.toFixed(0)} × ${wanted.height.toFixed(0)}`);
  }
  const before = await piece.boundingBox();
  await piece.focus();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.waitForTimeout(150);
  const after = await piece.boundingBox();
  check("con las flechas se mueve", after.x < before.x - 3 && near(after.y, before.y, before.height));
  await page.keyboard.press("Shift+ArrowRight");
  const image = () => page.locator("[data-foto] img").first().boundingBox();
  const wide = (await image()).width;
  await zoom(page, middle(await page.locator("[data-foto]").boundingBox()), 1.6);
  check("la foto se acerca", (await image()).width > wide * 1.15, `${((await image()).width / wide).toFixed(2)} veces`);

  // ----- Más piezas -----
  await dialog.getByRole("button", { name: "Añadir otra" }).click();
  await dialog.getByText("Termostato", { exact: true }).click();
  await dialog.getByRole("button", { name: "Ponerla en la foto" }).click();
  const other = dialog.getByRole("button", { name: /^Termostato\. Se mueve/ });
  await other.waitFor();
  await page.waitForTimeout(300);
  const [first, second] = [await piece.boundingBox(), await other.boundingBox()];
  check("la segunda no tapa a la primera", second.x > first.x + first.width || second.x + second.width < first.x || second.y > first.y + first.height || second.y + second.height < first.y);
  await shot("dos");
  await dialog.getByRole("button", { name: "Quitar Termostato" }).click();
  check("y se puede quitar", (await other.count()) === 0);

  // ----- El navegador suelta el lienzo, como hace el iPhone al abrir la cámara -----
  const clip = await piece.boundingBox();
  const drawn = await page.screenshot({ clip });
  await page.evaluate(() => {
    const canvas = document.querySelector("[data-foto] canvas");
    (canvas.getContext("webgl2") ?? canvas.getContext("webgl")).getExtension("WEBGL_lose_context").loseContext();
  });
  await page.waitForTimeout(300);
  const lost = await difference(page, drawn, await page.screenshot({ clip }));
  await page.waitForTimeout(2200);
  const back = await difference(page, drawn, await page.screenshot({ clip }));
  check("si el navegador suelta el lienzo, la pieza vuelve sola", lost > 3 && back < 0.5, `cambia ${lost.toFixed(1)} al perderlo y ${back.toFixed(1)} al volver`);

  // ----- Guardar -----
  await tab(page, "Luz");
  let saved;
  if (MOBILE) {
    await page.evaluate(() => {
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => {
        const bytes = new Uint8Array(await files[0].arrayBuffer());
        window.__saved = { name: files[0].name, type: files[0].type, base64: btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), "")) };
      };
    });
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await page.waitForFunction(() => window.__saved, null, { timeout: 30000 });
    const file = await page.evaluate(() => window.__saved);
    check("en el móvil se comparte como foto", file.type === "image/jpeg" && file.name === "en-la-pared.jpg", `${file.name}, ${file.type}`);
    saved = Buffer.from(file.base64, "base64");
  } else {
    const wait = page.waitForEvent("download", { timeout: 30000 });
    await dialog.getByRole("button", { name: "Guardar" }).click();
    const download = await wait;
    check("en el ordenador se descarga", download.suggestedFilename() === "en-la-pared.jpg", download.suggestedFilename());
    saved = fs.readFileSync(await download.path());
  }
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, `pared-${TAG}-guardada.jpg`), saved);
  const spot = seen(...places[2]);
  const report = await page.evaluate(
    async ({ a, b, spot }) => {
      const pixels = async (base64) => {
        const image = new Image();
        image.src = `data:image/jpeg;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, canvas.width, canvas.height);
      };
      const [photo, result] = [await pixels(a), await pixels(b)];
      if (photo.width !== result.width || photo.height !== result.height) return { size: [result.width, result.height] };
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let y = 0; y < photo.height; y++)
        for (let x = 0; x < photo.width; x++) {
          const at = (y * photo.width + x) * 4;
          // Por encima de lo que cambia al volver a guardar en JPEG.
          if (Math.abs(photo.data[at] - result.data[at]) + Math.abs(photo.data[at + 1] - result.data[at + 1]) + Math.abs(photo.data[at + 2] - result.data[at + 2]) < 60) continue;
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        }
      const at = (Math.round(spot.y - 16) * photo.width + Math.round(spot.x)) * 4;
      return { size: [result.width, result.height], changed: [x0, y0, x1, y1], piece: [...result.data.subarray(at, at + 3)] };
    },
    { a: jpeg.toString("base64"), b: saved.toString("base64"), spot },
  );
  check("la imagen sale al tamaño de la foto", report.size[0] === ROOM.width && report.size[1] === ROOM.height, report.size.join(" × "));
  const target = expected(...places[2]);
  const [x0, y0, x1, y1] = report.changed ?? [0, 0, 0, 0];
  check(
    "y solo cambia donde está la pieza",
    x0 > spot.x - target.width && x1 < spot.x + target.width && y0 > spot.y - target.height * 1.2 && y1 < spot.y + target.height * 1.6 && x1 - x0 > target.width * 0.5,
    `${x0} a ${x1} de ancho y ${y0} a ${y1} de alto; centro en ${spot.x.toFixed(0)}, ${spot.y.toFixed(0)}`,
  );
  await shot("guardada-estado");

  // ----- Cerrar -----
  await dialog.getByRole("button", { name: "Cerrar" }).click();
  check("al cerrar se vuelve a la página", (await page.getByRole("dialog").count()) === 0);

  // ----- En directo, con el visor del iPhone -----
  check("fuera del iPhone no se ofrece verla en directo", MOBILE || (await page.getByRole("button", { name: "Verla en directo" }).count()) === 0);
  if (MOBILE) {
    await page.addInitScript(() => {
      const supports = DOMTokenList.prototype.supports;
      DOMTokenList.prototype.supports = function (token) {
        return token === "ar" || supports.call(this, token);
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.rel !== "ar") return click.call(this);
        window.__viewer = { href: this.href, child: this.firstElementChild?.tagName };
      };
    });
    await page.goto(`${BASE}/ver-en-la-pared#pieza=cuadro`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.getByRole("button", { name: "Verla en directo" }).click();
    await page.waitForFunction(() => window.__viewer, null, { timeout: 30000 });
    const model = await page.evaluate(async () => {
      const [url, hash] = window.__viewer.href.split("#");
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      return { hash, child: window.__viewer.child, base64: btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), "")) };
    });
    const file = Buffer.from(model.base64, "base64");
    check("en el iPhone se abre el visor con el modelo, sin poder encogerlo", model.hash === "allowsContentScaling=0" && model.child === "IMG" && file.subarray(0, 2).toString() === "PK" && file.subarray(30, 41).toString() === "modelo.usda", `${(file.length / 1024).toFixed(0)} KB`);
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "cuadro.usdz"), file);
  }
  await fromPanel(browser, base, errors);
  await fromPlan(browser, base, errors);
  check("sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | ").slice(0, 400));

  await browser.close();
  const failed = results.filter(({ ok }) => !ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien (${TAG})`);
  process.exit(failed > 0 ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
