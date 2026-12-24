// Prueba en un navegador de verdad (Playwright) del cuadro en 3D de /cuadro.
//
// El 3D solo se descarga cuando se pide, ofrece lo mismo que el esquema (las
// mismas bornas, palancas y circuitos, con los mismos nombres) y da el mismo
// resultado: cable tocando dos bornas, guía, palancas, prueba del diferencial,
// recorridos, pulsadores y deshacer. También las tres vistas, la cámara, el
// teclado, la imagen que se guarda, que se recuerde la elección, que funcione
// sin cobertura después de la primera vez y que sin 3D se siga en el esquema.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-cuadro-3d.cjs --url http://localhost:3000 [--movil] [--oscuro] [--capturas /carpeta]
//
// Sin tarjeta gráfica el 3D va con SwiftShader: es lento, pero las
// comprobaciones no dependen del tiempo de cada imagen.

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
const GPU_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const base = MOBILE ? { ...devices["iPhone 13"], deviceScaleFactor: 1 } : { viewport: { width: 1360, height: 900 } };

/** «12 cables · 9 de 11 circuitos con tensión · faltan 3 cables», o recién abierto «5 circuitos por cablear». */
async function status(page) {
  const text = await page.getByText(/cables? · \d+ de \d+ circuitos? con tensión|circuitos? por cablear · la llegada/).first().innerText();
  const [, wires, powered, total] = text.match(/(\d+) cables? · (\d+) de (\d+)/) ?? [];
  return { wires: Number(wires ?? 5), powered: Number(powered ?? 0), total: Number(total), text };
}
const stamp = async (page) => (await page.locator(".stamp").first().innerText()).trim().toLowerCase();
const failures = async (page) => Number((await page.getByRole("heading", { name: "Comprobación" }).locator("xpath=..").innerText()).match(/(\d+)\s*fallos?/)?.[1] ?? NaN);
const hint = (page) => page.locator("p[aria-live=polite]").first().innerText();

/** Repite hasta que se cumpla: el 3D por software va lento y los cambios llegan cuando llegan. */
async function until(test, maxMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (await test()) return true;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  return false;
}

/** El escenario del 3D: sus datos, y dónde cae cada cosa que se puede tocar. */
class Stage {
  constructor(page) {
    this.page = page;
    this.root = page.locator("#cuadro-3d");
  }

  async data(name) {
    return this.root.evaluate((element, key) => element.dataset[key] ?? "", name);
  }

  async number(name) {
    return Number(await this.data(name));
  }

  async ready() {
    await this.page.waitForSelector("#cuadro-3d[data-ready=true]", { timeout: 60000 });
    await this.still();
  }

  async center() {
    await this.root.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  }

  /** Espera a que no se mueva nada: ni la cámara, ni la puerta, ni los cables. */
  async still(quietMs = 350) {
    let last = "";
    let since = Date.now();
    const start = Date.now();
    while (Date.now() - start < 9000) {
      const now = await this.root.evaluate((element) => [element.dataset.scale, element.dataset.yaw, element.dataset.pitch, element.dataset.stage].join());
      if (now !== last) {
        last = now;
        since = Date.now();
      } else if (Date.now() - since >= quietMs) return;
      await this.page.waitForTimeout(60);
    }
  }

  /** Centro de una pieza, en la ventana, según el botón sin pintar que la sigue; `null` si no se ve. */
  async spot(key) {
    await this.center();
    await this.still(200);
    const button = this.page.locator(`[data-pieza="${key}"]`);
    if (!(await button.count()) || !(await button.isVisible())) return null;
    const box = await button.boundingBox();
    return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async tapAt(x, y) {
    if (MOBILE) await this.page.touchscreen.tap(x, y);
    else await this.page.mouse.click(x, y);
  }

  /** Toca una pieza con el ratón o con el dedo. En el móvil, de lejos, el primer toque solo acerca. */
  async tap(key) {
    let at = await this.spot(key);
    if (!at && MOBILE) {
      await this.page.getByRole("button", { name: "Ver entero" }).click();
      at = await this.spot(key);
    }
    if (!at) throw new Error(`No se ve ${key}`);
    if (MOBILE && (await this.number("scale")) < 2 && !/^(outlet|lamp|push)/.test(key)) {
      await this.tapAt(at.x, at.y);
      await until(async () => (await this.number("scale")) > 2.5);
      at = await this.spot(key);
      if (!at) throw new Error(`Al acercar ya no se ve ${key}`);
    }
    await this.tapAt(at.x, at.y);
  }
}

async function open(browser, { choice, extra = {} } = {}) {
  const context = await browser.newContext({ ...base, colorScheme: DARK ? "dark" : "light", acceptDownloads: true, ...extra });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (entry) => {
    if (entry.type() === "error" && !/DevTools|HMR|Fast Refresh/.test(entry.text())) errors.push(entry.text());
  });
  if (choice) await context.addInitScript((value) => localStorage.setItem("instalacalc.cuadro.vista", value), choice);
  await page.goto(`${BASE}/cuadro`, { waitUntil: "networkidle", timeout: 120000 });
  return { context, page, errors };
}

const board = (page) => page.locator('svg[aria-label^="Cuadro: toca una borna"]');
const namesOf = (locator) => locator.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")).sort());

async function main(browser) {
  const { context, page, errors } = await open(browser);
  const scripts = [];
  page.on("response", async (response) => {
    if (/\/_next\/static\/.+\.js/.test(response.url())) scripts.push(Number(response.headers()["content-length"] ?? 0) || (await response.body().catch(() => Buffer.alloc(0))).length);
  });
  const shot = async (name) => {
    if (SHOTS) await page.locator("#cuadro-3d").screenshot({ path: path.join(SHOTS, `${TAG}-3d-${name}.png`) });
  };
  const button = (name) => page.getByRole("button", { name, exact: true }).first();
  /** La línea de debajo del dibujo, con el botón que toca en cada momento. */
  const help = page.getByRole("group", { name: "Ayuda para cablear" });

  // 1 · Se abre en el esquema; el 3D se descarga al pedirlo
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  const before = { ...(await status(page)), names: await namesOf(board(page).locator('[role="button"]')) };
  // En un ordenador muy cargado puede llegar tarde algún archivo pequeño de la propia página; el motor del 3D pesa cientos de kB
  check("De entrada sale el esquema, sin descargar el 3D", (await page.locator("#cuadro-3d").count()) === 0 && scripts.every((size) => size < 100 * 1024), `${scripts.length} archivos`);
  scripts.length = 0;
  await page.getByRole("radio", { name: "En 3D", exact: true }).click();
  const stage = new Stage(page);
  await stage.ready();
  const kilobytes = Math.round(scripts.reduce((sum, size) => sum + size, 0) / 1024);
  check("Al pedir «En 3D» se descarga y se abre", scripts.length > 0, `${scripts.length} archivos, ${kilobytes} kB`);
  check("El esquema deja su sitio al 3D", (await board(page).count()) === 0);
  const names = await namesOf(page.locator("[data-pieza]"));
  const missing = before.names.filter((name) => !names.includes(name));
  const extra = names.filter((name) => !before.names.includes(name));
  check("Se puede tocar lo mismo que en el esquema, con los mismos nombres", missing.length === 0 && extra.length === 0, `${names.length} cosas${missing.length ? `; faltan ${missing.slice(0, 3)}` : ""}${extra.length ? `; sobran ${extra.slice(0, 3)}` : ""}`);
  check("Están los mismos cables", (await stage.number("wires")) === before.wires);
  check("El tamaño del esquema no sale en el 3D, que tiene su cámara", (await page.getByRole("group", { name: "Tamaño del dibujo" }).count()) === 0 && (await page.getByRole("group", { name: "Cámara" }).count()) === 1);
  check("No hay desplazamiento a lo ancho", (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  await stage.center();
  await stage.still();
  await shot("1-inicio");

  // 2 · Tender un cable tocando dos bornas, la guía y completar
  await button("Quitar todos").click();
  check("«Quitar todos» quita los cables", await until(async () => (await stage.data("wires")) === "0"));
  await stage.tap("terminal:S.L");
  check("Al tocar una borna queda cogida y la pista lo dice", (await until(async () => (await stage.data("selected")) === "S.L")) && /Has cogido «Llegada, fase»/.test(await hint(page)) && /Has cogido «Llegada, fase»/.test(await help.innerText()), (await help.innerText()).slice(0, 80));
  if (!MOBILE) {
    const at = await stage.spot("terminal:IGA.Lt");
    await page.mouse.move(at.x, at.y);
    check("Al señalar otra borna se ve su nombre y el cable que quedaría", (await until(async () => (await stage.data("hover")) === "terminal")) && (await page.locator("#cuadro-3d").innerText()).includes("IGA, borna L de arriba"));
    await shot("2-cable-que-quedaria");
  }
  await stage.tap("terminal:IGA.Lt");
  check("Al tocar la otra, el cable queda puesto", (await until(async () => (await stage.data("wires")) === "1")) && (await status(page)).wires === 1);
  // Con el botón de debajo del dibujo, que en el móvil es el que queda a mano
  await help.getByRole("button", { name: "Siguiente cable" }).click();
  check("«Siguiente cable» propone el que toca", (await until(async () => /Siguiente cable: de «.+» a «.+»/.test(await hint(page)))) && /^De «.+» a «.+», /.test(await help.innerText()), (await help.innerText()).replace(/\s+/g, " ").slice(0, 110));
  await stage.center();
  await stage.still();
  await shot("3-guia");
  await help.getByRole("button", { name: "Poner este cable" }).click();
  check("«Poner este cable» lo pone", await until(async () => (await stage.data("wires")) === "2"));
  await button("Completar lo que falta").click();
  await until(async () => (await status(page)).powered === (await status(page)).total);
  let now = await status(page);
  const full = now.wires;
  check("«Completar lo que falta» termina el cuadro", now.powered === now.total && (await stage.number("wires")) === full, now.text);
  check("Sale sin fallos", (await failures(page)) === 0 && (await stamp(page)) === "sin fallos", await stamp(page));

  // 3 · Palancas y botón de prueba
  await stage.tap("lever:IGA");
  check("Al bajar la palanca del IGA se corta todo", await until(async () => (await status(page)).powered === 0));
  check("Solo queda con tensión la entrada del IGA", (await stage.data("live")) === "1", `${await stage.data("live")} bornas`);
  await stage.tap("lever:IGA");
  check("Al subirla vuelve la tensión", await until(async () => (await status(page)).powered === now.total));
  await stage.tap("test:ID1");
  check("La T del ID1 lo dispara", await until(async () => (await status(page)).powered < now.total), (await status(page)).text);
  await page.waitForTimeout(500);
  await shot("4-disparo");
  await stage.tap("lever:ID1");
  check("Al rearmarlo vuelve la tensión", await until(async () => (await status(page)).powered === now.total));

  // 4 · Ver un recorrido, elegir un cable, quitarlo y deshacer
  await button("Ver entero").click({ trial: true }).then(() => button("Ver entero").click(), () => undefined);
  await stage.tap("outlet:C2");
  check("Al tocar la placa de un circuito se resalta su recorrido", await until(async () => /Recorrido resaltado/.test(await hint(page))));
  await stage.still();
  await shot("5-recorrido");
  const corner = await stage.root.boundingBox();
  await stage.tapAt(corner.x + corner.width - 12, corner.y + corner.height - 14);
  check("Al tocar el fondo se ven todos otra vez", await until(async () => !/Recorrido resaltado/.test(await hint(page))));
  const [from, to] = [await stage.spot("terminal:P-C2.Lb"), await stage.spot("terminal:O-C2.L")];
  await stage.tapAt(from.x + (to.x - from.x) * 0.45, from.y + (to.y - from.y) * 0.45);
  if (MOBILE) {
    // De lejos, el primer toque acerca: el segundo elige
    await until(async () => (await stage.number("scale")) > 2.5);
    const [a, b] = [await stage.spot("terminal:P-C2.Lb"), await stage.spot("terminal:TB.C2")];
    const end = b ?? { x: a.x, y: a.y + 130 };
    await stage.tapAt(a.x, a.y + (end.y - a.y) * 0.6);
  }
  check("Al tocar un cable se elige y se dice adónde va cada punta", (await until(async () => /Cable resaltado/.test(await hint(page)))) && (await page.locator('#cuadro-3d [data-tone="tag"]').count()) >= 1, await page.locator('#cuadro-3d [data-tone="tag"]').allInnerTexts().then((texts) => texts.join(" / ")));
  await shot("6-cable");
  await help.getByRole("button", { name: "Quitar cable" }).click();
  check("«Quitar cable» lo quita", await until(async () => (await stage.number("wires")) === full - 1));
  await button("Deshacer").click();
  check("«Deshacer» lo devuelve", await until(async () => (await stage.number("wires")) === full));

  // 5 · Con puerta, con tapa y sin tapa
  await page.getByRole("radio", { name: "Con puerta", exact: true }).click();
  await until(async () => (await stage.data("stage")) === "0.00");
  await stage.still();
  check("Con la puerta se ve el cuadro entero, aunque se estuviera mirando de cerca", await button("Ver entero").isDisabled());
  check("«Con puerta» cierra la caja: no hay bornas que tocar", (await stage.data("view")) === "puerta" && !(await page.locator('[data-pieza="terminal:IGA.Lt"]').isVisible()));
  await shot("7-puerta");
  await stage.center();
  const door = await stage.root.boundingBox();
  await stage.tapAt(door.x + door.width / 2, door.y + door.height * 0.42);
  check("Al tocar la puerta se abre", await until(async () => (await stage.data("view")) === "tapa"));
  await until(async () => (await stage.data("stage")) === "1.00");
  await shot("8-tapa");
  check("Con la tapa puesta se ven las palancas, pero no las bornas", (await page.locator('[data-pieza="lever:IGA"]').isVisible()) && !(await page.locator('[data-pieza="terminal:IGA.Lt"]').isVisible()));
  await button("Quitar todos").click();
  await button("Siguiente cable").click();
  check("Al ponerse a cablear, la tapa se quita sola", await until(async () => (await stage.data("view")) === "abierto"));
  await button("Cablear todo").click();
  await until(async () => (await stage.number("wires")) === full);

  // 6 · La cámara
  if (await button("Ver entero").isEnabled()) await button("Ver entero").click();
  await stage.still();
  await stage.center();
  if ((await stage.data("yaw")) === "0.000") {
    await button("De frente").click();
    await stage.still();
  }
  const [yaw, scale] = [await stage.number("yaw"), await stage.number("scale")];
  const box = await stage.root.boundingBox();
  if (MOBILE) {
    const session = await context.newCDPSession(page);
    const touch = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height - 40];
    await touch("touchStart", [[cx, cy]]);
    for (let step = 1; step <= 6; step++) await touch("touchMove", [[cx - step * 14, cy]]);
    await touch("touchEnd", []);
    check("Con un dedo se gira", await until(async () => Math.abs((await stage.number("yaw")) - yaw) > 0.08), `de ${yaw} a ${await stage.number("yaw")}`);
    await stage.still();
    await touch("touchStart", [[cx - 30, cy - 160], [cx + 30, cy - 160]]);
    for (let step = 1; step <= 6; step++) await touch("touchMove", [[cx - 30 - step * 10, cy - 160], [cx + 30 + step * 10, cy - 160]]);
    await touch("touchEnd", []);
    check("Con dos dedos se acerca", await until(async () => (await stage.number("scale")) > scale * 1.4), `de ${scale} a ${await stage.number("scale")}`);
  } else {
    await page.mouse.move(box.x + 40, box.y + box.height - 40);
    await page.mouse.down();
    for (let step = 1; step <= 6; step++) await page.mouse.move(box.x + 40 + step * 25, box.y + box.height - 40);
    await page.mouse.up();
    check("Arrastrando se gira", await until(async () => Math.abs((await stage.number("yaw")) - yaw) > 0.08), `de ${yaw} a ${await stage.number("yaw")}`);
    await stage.still();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let notch = 0; notch < 4; notch++) await page.mouse.wheel(0, -100);
    check("Con la rueda se acerca", await until(async () => (await stage.number("scale")) > scale * 1.4), `de ${scale} a ${await stage.number("scale")}`);
  }
  await stage.still();
  await button("Ver entero").click();
  check("«Ver entero» vuelve a encuadrar el cuadro", await until(async () => Math.abs((await stage.number("scale")) - scale) < 0.03));
  await button("De frente").click();
  check("«De frente» lo pone recto", await until(async () => (await stage.data("yaw")) === "0.000" && (await stage.data("pitch")) === "0.000"));

  // 7 · Con el teclado: los botones sin pintar
  await button("Quitar todos").click();
  await until(async () => (await stage.data("wires")) === "0");
  await page.locator('[data-pieza="terminal:S.N"]').focus();
  await page.keyboard.press("Enter");
  await until(async () => (await stage.data("selected")) === "S.N");
  await page.locator('[data-pieza="terminal:IGA.Nt"]').focus();
  await page.keyboard.press("Enter");
  check("Con el teclado también se tiende un cable", await until(async () => (await stage.data("wires")) === "1"));
  await button("Cablear todo").click();
  await until(async () => (await stage.number("wires")) === full);

  // 8 · Escalera con automático: el pulsador y su cuenta atrás
  await button("Añadir aparato").click();
  await page.getByRole("button", { name: "Escalera con automático" }).click();
  await until(async () => (await stage.number("devices")) > 7);
  check("Un aparato nuevo sale también en el 3D", (await stage.number("devices")) >= 9, `${await stage.data("devices")} aparatos`);
  if (await button("Ver entero").isEnabled()) await button("Ver entero").click();
  await stage.tap("push:S1").catch(async () => stage.tap(await page.locator('[data-pieza^="push:"]').first().getAttribute("data-pieza")));
  check("Al pulsar se encienden las luces y sale la cuenta atrás", (await until(async () => (await page.locator('[data-pieza^="lamp:"][aria-label*="encendido"]').count()) >= 1)) && (await until(async () => (await page.locator('#cuadro-3d [data-tone="alert"]').count()) >= 1)), await page.locator('#cuadro-3d [data-tone="alert"]').allInnerTexts().then((texts) => texts.join()));
  await shot("9-escalera");

  // En el móvil, al cambiar de aplicación el navegador puede quitar el 3D y devolverlo
  const lose = (what) =>
    stage.root.evaluate((element, action) => {
      const canvas = element.querySelector("canvas");
      window.perder ??= canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
      window.perder[action]();
    }, what);
  const draws = await stage.number("draws");
  await lose("loseContext");
  await page.waitForTimeout(400);
  await lose("restoreContext");
  await shot("9-recuperado");
  check("Si el navegador quita el 3D un momento, el cuadro vuelve", (await until(async () => (await stage.number("draws")) > draws)) && (await page.locator("#cuadro-3d canvas").count()) === 1 && (await stage.number("draws")) > 0);

  // 9 · Guardar la imagen
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), button("Guardar imagen").click()]);
  const file = path.join(SHOTS || fs.mkdtempSync(path.join(require("node:os").tmpdir(), "cuadro-3d-")), `${TAG}-${download.suggestedFilename()}`);
  await download.saveAs(file);
  const image = fs.readFileSync(file);
  const [width, height] = [image.readUInt32BE(16), image.readUInt32BE(20)];
  check("«Guardar imagen» baja un PNG grande con el nombre del cuadro", /^cuadro-.+\.png$/.test(download.suggestedFilename()) && Math.max(width, height) >= 2000 && image.length > 100000, `${download.suggestedFilename()}, ${width} × ${height}, ${Math.round(image.length / 1024)} kB`);

  // 10 · El mismo resultado en los dos
  const in3D = { ...(await status(page)), stamp: await stamp(page), failures: await failures(page) };
  await page.getByRole("radio", { name: "Esquema", exact: true }).click();
  await board(page).first().waitFor({ state: "attached", timeout: 20000 });
  const flat = { ...(await status(page)), stamp: await stamp(page), failures: await failures(page) };
  check("El esquema da el mismo resultado que el 3D", flat.wires === in3D.wires && flat.powered === in3D.powered && flat.stamp === in3D.stamp && flat.failures === in3D.failures, `${flat.text}; ${flat.stamp}`);

  // 11 · Se recuerda, y funciona sin cobertura
  await page.getByRole("radio", { name: "En 3D", exact: true }).click();
  await stage.ready();
  await page.waitForTimeout(900);
  await page.reload({ waitUntil: "networkidle" });
  await stage.ready();
  check("Al volver a entrar se abre en 3D", (await stage.number("wires")) === in3D.wires);
  if (await page.evaluate(() => Boolean(navigator.serviceWorker))) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined)).catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: "networkidle" });
    await stage.ready();
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    const opened = await stage.ready().then(
      () => true,
      () => false,
    );
    check("Sin cobertura, el 3D se abre igual", opened && (await stage.number("wires")) === in3D.wires);
    await context.setOffline(false);
  }
  const real = errors.filter((text) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(text));
  check("Sin errores en la página", real.length === 0, real.slice(0, 3).join(" | "));
  await context.close();
}

/** Un navegador que no dibuja en 3D: se avisa y se sigue en el esquema. */
async function without3D() {
  const browser = await chromium.launch({ args: ["--disable-gpu", "--disable-3d-apis"] });
  const { context, page } = await open(browser);
  await page.getByRole("radio", { name: "En 3D", exact: true }).click();
  await page.getByText("No se ha podido abrir el cuadro en 3D").waitFor({ timeout: 60000 }).catch(() => undefined);
  check("Si el navegador no dibuja en 3D, se avisa y sale el esquema", (await page.getByText("No se ha podido abrir el cuadro en 3D").count()) === 1 && (await board(page).count()) === 1);
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(400);
  const now = await status(page);
  check("Y el esquema funciona como siempre", now.powered === now.total, now.text);
  await context.close();
  await browser.close();
}

(async () => {
  const browser = await chromium.launch({ args: GPU_ARGS });
  const [first] = await Promise.allSettled([main(browser), without3D()]);
  await browser.close();
  if (first.status === "rejected") {
    console.error(first.reason);
    check("La prueba ha llegado al final", false, String(first.reason).slice(0, 200));
  }
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
