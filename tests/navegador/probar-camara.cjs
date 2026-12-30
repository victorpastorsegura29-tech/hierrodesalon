// Pruebas de «Ver con la cámara» en un navegador de verdad (Playwright): qué se
// ofrece en un iPhone, en un Android, en un ordenador y dentro de otra app, qué
// archivo se le da al visor de Apple y qué se le pide a la cámara de Android.
//
// La cámara en sí no se puede probar aquí: el visor de Apple solo existe en un
// iPhone o un iPad, y se hace como que lo hay.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-camara.cjs --url http://localhost:3000
//
// Escribe «bien» o «FALLO» en cada comprobación y termina con error si alguna falla.

const { readFileSync } = require("node:fs");
const { chromium, devices } = require("playwright");

const at = process.argv.indexOf("--url");
const BASE = (at < 0 ? "http://localhost:3000" : process.argv[at + 1]).replace(/\/$/, "");

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Un iPhone que abre el visor de Apple: en vez de abrirlo, se guarda lo que se le da. */
function withAppleViewer() {
  const supports = DOMTokenList.prototype.supports;
  DOMTokenList.prototype.supports = function (token) {
    return token === "ar" ? true : supports.call(this, token);
  };
  const click = HTMLAnchorElement.prototype.click;
  window.__abiertos = [];
  HTMLAnchorElement.prototype.click = function () {
    if (this.rel !== "ar") return click.call(this);
    const [href, hash] = this.href.split("#");
    window.__abiertos.push({ href, hash, download: this.download, connected: this.isConnected, inside: [...this.children].map((child) => child.tagName) });
  };
}

/** Un Android con cámara para la web: se apunta lo que se le pide y se niega. */
function withWebCamera() {
  window.__pedidos = [];
  Object.defineProperty(navigator, "xr", {
    configurable: true,
    value: {
      addEventListener() {},
      isSessionSupported: async (mode) => mode === "immersive-ar",
      requestSession: async (mode, options) => {
        window.__pedidos.push({ mode, required: options.requiredFeatures, overlay: options.domOverlay?.root instanceof HTMLElement, active: navigator.userActivation.isActive });
        throw new DOMException("no", "NotAllowedError");
      },
    },
  });
}

async function open(browser, name, { context = {}, init, example = "ejemplo-piso" }) {
  const page = await (await browser.newContext({ serviceWorkers: "block", ...context, deviceScaleFactor: 1 })).newPage();
  const problems = [];
  page.on("console", (message) => message.type() === "error" && !/cloudflareinsights/.test(message.text()) && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(error.message));
  if (init) await page.addInitScript(init);
  await page.goto(`${BASE}/planos#${example}`);
  await page.locator("[role=application][data-ready=true]").first().waitFor({ timeout: 40_000 });
  await page.getByRole("button", { name: "Ver con la cámara" }).click();
  const dialog = page.getByRole("dialog", { name: "Ver con la cámara" });
  await dialog.getByLabel("Dónde te pones").waitFor({ timeout: 20_000 });
  const finish = async () => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const wideDialog = await dialog.locator(".overflow-y-auto").evaluate((body) => body.scrollWidth - body.clientWidth);
    check(`${name}: nada se sale por el lado`, wide <= 0 && wideDialog <= 0, `${wide} y ${wideDialog} px`);
    check(`${name}: siempre se avisa de que es una guía`, await dialog.getByText("No la uses para decidir dónde taladrar").count());
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    check(`${name}: se cierra con Escape`, true);
    check(`${name}: sin errores en la consola`, problems.length === 0, problems.join(" | ").slice(0, 300));
    await page.context().close();
  };
  return { page, dialog, finish };
}

/** Lo último que se le ha dado al visor de Apple, con la escena en texto. */
async function lastOpened(page, count) {
  await page.waitForFunction((wanted) => window.__abiertos.length === wanted, count, { timeout: 15_000 });
  return page.evaluate(async () => {
    const opened = window.__abiertos.at(-1);
    const blob = await (await fetch(opened.href)).blob();
    const text = new TextDecoder("latin1").decode(await blob.arrayBuffer());
    return { ...opened, type: blob.type, size: blob.size, zip: text.startsWith("PK"), names: ["modelo.usda", "hoja/hoja.png"].filter((name) => text.includes(name)), plane: text.includes('type = "plane"'), width: /physicalWidth = ([\d.]+)/.exec(text)?.[1] ?? null, meshes: text.split("def Mesh ").length - 1 };
  });
}

const heightIn = async (dialog) => Number(/a (\d,\d\d) m del suelo/.exec(await dialog.locator("ol").innerText())?.[1].replace(",", "."));

async function iphone(browser) {
  const { page, dialog, finish } = await open(browser, "iPhone", { context: { ...devices["iPhone 13"], defaultBrowserType: undefined }, init: withAppleViewer });
  const openButton = dialog.getByRole("button", { name: "Abrir la cámara" });
  check("iPhone: se empieza por el cuadro", /^Cuadro/.test(await dialog.getByLabel("Dónde te pones").locator("option:checked").innerText()));
  await openButton.click();
  const floor = await lastOpened(page, 1);
  check("iPhone: el enlace es como lo pide Apple", floor.connected && floor.inside.join() === "IMG" && floor.hash === "allowsContentScaling=0" && floor.download.endsWith(".usdz"), JSON.stringify(floor.inside));
  check("iPhone: en el suelo, un USDZ sin hoja", floor.type === "model/vnd.usdz+zip" && floor.zip && floor.plane && floor.names.length === 1 && floor.meshes > 5, `${(floor.size / 1e6).toFixed(2)} MB, ${floor.meshes} piezas`);
  await dialog.getByText("Enseñar toda la planta").click();
  await openButton.click();
  const whole = await lastOpened(page, 2);
  check("iPhone: toda la planta pesa más", whole.size > floor.size * 2, `${(whole.size / 1e6).toFixed(2)} MB`);

  await dialog.getByRole("radio", { name: /Con una hoja/ }).check({ force: true });
  const own = await heightIn(dialog);
  check("iPhone: la hoja, a la altura del cuadro", own === 1.6, `${own} m`);
  await openButton.click();
  const sheet = await lastOpened(page, 3);
  // El iPhone de mentira es anterior a iOS 18: el ancho va en centímetros.
  check("iPhone: con la hoja, el archivo lleva la imagen y su ancho", !sheet.plane && sheet.names.length === 2 && ["18", "0.18"].includes(sheet.width), `ancho ${sheet.width}`);
  await dialog.getByText("Ese mecanismo ya está puesto").click();
  const beside = await heightIn(dialog);
  check("iPhone: con el cuadro ya puesto, la hoja va pegada a él", Math.abs(beside - own) > 0.2 && Math.abs(beside - own) < 0.5, `${beside} m`);
  const pdf = await page.evaluate(async (href) => {
    const response = await fetch(href);
    return [response.status, new TextDecoder("latin1").decode((await response.arrayBuffer()).slice(0, 5))];
  }, await dialog.getByRole("link", { name: /hoja para imprimir/ }).getAttribute("href"));
  check("iPhone: la hoja para imprimir se abre", pdf[0] === 200 && pdf[1] === "%PDF-", pdf.join(" "));

  // En el plano pequeño también se elige.
  await dialog.getByRole("group", { name: /Plano de la estancia/ }).getByRole("button", { pressed: false }).first().click();
  check("iPhone: tocando el plano se cambia de mecanismo", !/^Cuadro/.test(await dialog.getByLabel("Dónde te pones").locator("option:checked").innerText()));
  await finish();
}

async function insideApp(browser) {
  // El iPhone está, pero la app en la que se ha abierto la web no enseña modelos.
  const { dialog, finish } = await open(browser, "Dentro de otra app", { context: { ...devices["iPhone 13"], defaultBrowserType: undefined } });
  check("Dentro de otra app: dice que se abra en Safari", await dialog.getByText("Ábrelo en Safari").count());
  check("Dentro de otra app: no ofrece un botón que no va a funcionar", (await dialog.getByRole("button", { name: "Abrir la cámara" }).count()) === 0);
  await finish();
}

async function android(browser) {
  const { page, dialog, finish } = await open(browser, "Android", { context: devices["Pixel 7"], init: withWebCamera });
  check("Android: se coloca tocando el suelo, sin hoja", (await dialog.getByRole("radio").count()) === 0 && /toca otro punto/.test(await dialog.locator("ol").innerText()));
  await dialog.getByRole("button", { name: "Abrir la cámara" }).click();
  await dialog.getByRole("alert").waitFor();
  const [asked] = await page.evaluate(() => window.__pedidos);
  check("Android: pide la cámara con el suelo y los botones encima", asked.mode === "immersive-ar" && asked.required.join() === "hit-test,dom-overlay" && asked.overlay && asked.active);
  check("Android: si no se puede, dice qué mirar", /permiso/.test(await dialog.getByRole("alert").innerText()));
  await finish();
}

async function computer(browser) {
  const { page, dialog, finish } = await open(browser, "Ordenador", { context: { viewport: { width: 1280, height: 800 } }, example: "ejemplo-apartamento" });
  check("Ordenador: un código para pasarlo al móvil", await dialog.getByRole("img", { name: "Código QR para abrirlo en el móvil" }).count());
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Descargar el modelo para iPhone" }).click()]);
  const bytes = readFileSync(await download.path());
  check("Ordenador: se puede bajar el modelo", download.suggestedFilename().endsWith(".usdz") && bytes.subarray(0, 2).toString() === "PK" && bytes.length > 50_000, `${download.suggestedFilename()}, ${(bytes.length / 1e6).toFixed(2)} MB`);
  await finish();
}

async function building(browser) {
  const { page, dialog, finish } = await open(browser, "Edificio", { context: { viewport: { width: 1280, height: 800 } }, init: withAppleViewer, example: "ejemplo-edificio" });
  const floors = dialog.getByLabel("Planta", { exact: true });
  const names = await floors.locator("option").allInnerTexts();
  const before = await dialog.getByLabel("Dónde te pones").locator("option").allInnerTexts();
  await floors.selectOption({ index: names.length - 1 });
  // Mientras prepara la planta, los mecanismos no están.
  await page.waitForFunction((first) => {
    const [, spots] = document.querySelectorAll("[role=dialog] select");
    return spots && spots.options[0].text !== first;
  }, before[0], { timeout: 15_000 });
  const after = await dialog.getByLabel("Dónde te pones").locator("option").allInnerTexts();
  check("Edificio: se elige la planta y cambian sus mecanismos", names.length > 1 && after.length > 0 && after.join() !== before.join(), `${names.join(", ")}: ${before.length} y ${after.length}`);
  await finish();
}

(async () => {
  const browser = await chromium.launch();
  const parts = { iphone, insideApp, android, computer, building };
  await Promise.all(Object.entries(parts).map(([name, part]) => part(browser).catch((error) => check(`${name}: termina`, false, error.message.split("\n")[0]))));
  await browser.close();
  const bad = results.filter((ok) => !ok).length;
  console.log(bad ? `\n${bad} de ${results.length} comprobaciones han fallado` : `\nLas ${results.length} comprobaciones, bien`);
  process.exitCode = bad ? 1 : 0;
})();
