// Prueba en un navegador de verdad (Playwright) del apartado /cuadro.
//
// Recorre lo que hace un instalador: sale la vivienda de ejemplo, «Cablear
// todo» da tensión sin fallos y el sello lo dice, el IGA y la T del diferencial
// cortan, se pone un cable tocando dos bornas, la guía propone el siguiente,
// «Completar lo que falta» termina, se deshace y se rehace, el ejemplo de
// escalera enciende y se apaga solo, y se entrega (PDF, etiquetas y
// presupuesto). También lo que no se puede perder: pasar de vivienda a local y
// volver conserva los cables, un local con el máximo de circuitos sigue ahí al
// recargar, varios cuadros con su nombre, y el plano de /planos entra en un
// cuadro nuevo. En el móvil, además, que nada tape «Cablear todo».
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-cuadro.cjs --url http://localhost:3000 [--capturas /carpeta] [--movil] [--oscuro] [--ancho 1100]
//
// `--ancho` es el ancho de la ventana en el ordenador (1360 si no se dice).
// Por debajo de 1280 px la página va por pasos, como en el móvil.
//
// Escribe «bien» o «FALLO» en cada comprobación y termina con error si alguna falla.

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
const WIDTH = Number(option("ancho", 1360)) || 1360;
/** La página va por pasos (Instalación, Cuadro, Esquema, Entrega) en vez de en dos columnas. */
const STEPPED = MOBILE || WIDTH < 1280;
const TAG = `${MOBILE ? "movil" : WIDTH === 1360 ? "escritorio" : `ancho-${WIDTH}`}${DARK ? "-oscuro" : ""}`;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const STORAGE_KEY = "instalacalc.cuadros.v2";
const OLD_STORAGE_KEY = "instalacalc.cuadro.v1";
const BUDGETS_KEY = "instalacalc:presupuestos:v1";
/** Lo que tarda en guardarse un cambio, con margen. */
const SAVE_WAIT = 900;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name, options = {}) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${TAG}-${name}.png`), ...options });
}

/** En el móvil y en pantallas estrechas cada paso ocupa la pantalla: se cambia con la barra de pasos. En una pantalla ancha está todo a la vista. */
async function toStep(page, label) {
  if (!STEPPED) return;
  await page.getByRole("navigation", { name: "Pasos del cuadro" }).getByRole("button", { name: new RegExp(label) }).click();
  await page.waitForTimeout(200);
}

/** «12 cables · 9 de 11 circuitos con tensión · faltan 3 cables» → { wires, powered, total, missing }. */
async function status(page) {
  await toStep(page, "Cuadro");
  // Recién abierto dice «5 circuitos por cablear», sin contar cables
  const fresh = page.getByText(/\d+ circuitos? por cablear · la llegada/);
  if (await fresh.count()) {
    const text = await fresh.innerText();
    return { wires: 5, powered: 0, total: Number(text.match(/(\d+) circuito/)?.[1]), missing: 0, fresh: true, text };
  }
  const text = await page.getByText(/cables? · \d+ de \d+ circuitos? con tensión/).innerText();
  const [, wires, powered, total] = text.match(/(\d+) cables? · (\d+) de (\d+)/) ?? [];
  const missing = Number(text.match(/faltan? (\d+) cables?/)?.[1] ?? 0);
  return { wires: Number(wires), powered: Number(powered), total: Number(total), missing, text };
}

/** Lo que dice el sello de la pantalla del cuadro, en minúsculas. */
async function stamp(page) {
  await toStep(page, "Cuadro");
  return (await page.locator(".stamp").first().innerText()).trim().toLowerCase();
}

async function failures(page) {
  await toStep(page, "Cuadro");
  const text = await page.getByRole("heading", { name: "Comprobación" }).locator("xpath=..").innerText();
  return Number(text.match(/(\d+)\s*fallos?/)?.[1] ?? NaN);
}

const hint = (page) => page.locator("p[aria-live=polite]").first().innerText();
const message = (page) =>
  page
    .getByRole("status")
    .first()
    .innerText()
    .catch(() => "");

/** «Cuadro abierto · tienes 2 guardados» → 2; con uno solo no se cuenta. */
async function savedCount(page) {
  const text = await page.locator('section[aria-label="Tus cuadros"] label').first().innerText();
  return /cuadro abierto/i.test(text) ? Number(text.match(/tienes (\d+)/i)?.[1] ?? 1) : NaN;
}

/** Elige vivienda, local o plano (en el móvil está en el paso «Instalación»). */
async function chooseSource(page, name) {
  await toStep(page, "Instalación");
  await page.getByRole("radio", { name, exact: true }).click();
  await page.waitForTimeout(300);
}

/** El botón se puede tocar: está en pantalla y no tiene nada encima. */
async function reachable(locator) {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top === element || element.contains(top);
  });
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const board = (page) => page.locator('svg[aria-label^="Cuadro: toca una borna"]');
/** Lo que sobra a lo ancho dentro del recuadro del dibujo y el cuerpo de su letra más pequeña, en px de pantalla. */
const drawing = (page) =>
  page.evaluate(() => {
    const box = document.getElementById("cuadro-tablero");
    const svg = box.querySelector("svg");
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    return { extra: box.scrollWidth - box.clientWidth, font: Math.min(...[...svg.querySelectorAll("text")].map((text) => parseFloat(getComputedStyle(text).fontSize) * scale)) };
  });
/**
 * Textos del dibujo que se pisan o se salen de él, con la letra que pinta de verdad la página: el esquema
 * reparte los rótulos con una tabla de anchos (lib/cuadro/renglones.ts) que solo vale para esa letra.
 */
const clashes = (page) =>
  page.evaluate(() => {
    const svg = document.querySelector("#cuadro-tablero svg");
    const frame = svg.getBoundingClientRect();
    const boxes = [...svg.querySelectorAll("text")]
      .filter((text) => text.textContent.trim())
      .map((text) => {
        const { left, right, top, bottom } = text.getBoundingClientRect();
        // La caja lleva el aire de encima y de debajo del renglón
        const air = (bottom - top) * 0.24;
        return { text: text.textContent.trim(), left: left + 0.5, right: right - 0.5, top: top + air, bottom: bottom - air };
      });
    const bad = boxes.filter((box) => box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom).map((box) => `«${box.text}» se sale`);
    boxes.forEach((a, index) => {
      for (const b of boxes.slice(index + 1)) if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(`«${a.text}» y «${b.text}»`);
    });
    return bad;
  });
const stored = (page, key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key);
const openDesign = (store) => store?.items?.find((item) => item.id === store.current)?.design ?? null;

(async () => {
  const browser = await chromium.launch();
  const base = MOBILE ? { ...devices["iPhone 13"] } : { viewport: { width: WIDTH, height: 900 } };
  const context = await browser.newContext({ ...base, colorScheme: DARK ? "dark" : "light", acceptDownloads: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (entry) => {
    if (entry.type() === "error" && !/DevTools|HMR|Fast Refresh/.test(entry.text())) errors.push(entry.text());
  });

  // 1 · La vivienda de ejemplo
  await page.goto(`${BASE}/cuadro`, { waitUntil: "networkidle", timeout: 120000 });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  await page.waitForTimeout(600);
  check("Sale el título de la página", (await page.getByRole("heading", { level: 1 }).innerText()).includes("cuadro eléctrico"));
  let now = await status(page);
  check("Empieza con la llegada y el IGA cableados", now.wires === 5 && now.powered === 0, now.text);
  check("La vivienda de ejemplo trae sus circuitos", now.total >= 5, now.text);
  check("Recién abierto dice cuánto hay por cablear, no lo que falta", now.fresh === true, now.text);
  check("El sello dice «por empezar»", (await stamp(page)) === "por empezar", await stamp(page));
  check("Recién abierto no hay fallos, avisos ni lista de lo que falta", !/fallo|\d+ aviso|No le llega/.test(await page.getByRole("heading", { name: "Comprobación" }).locator("xpath=..").innerText()));
  check("La pista dice por dónde empezar", /Empieza por «Siguiente cable»/.test(await hint(page)));
  check("Con un solo cuadro no se cuenta cuántos hay", (await savedCount(page)) === 1);
  check("No hay desplazamiento a lo ancho", (await overflow(page)) <= 1, `${await overflow(page)} px`);
  let size = await drawing(page);
  check("El dibujo se ve entero a lo ancho y se lee", size.extra <= 1 && size.font >= 11, `${size.extra} px de más · letra de ${size.font.toFixed(1)} px`);
  const wireAll = page.getByRole("button", { name: "Cablear todo" });
  if (STEPPED) {
    // En el móvil el cuadro va arriba: antes había que bajar 3.800 px y el panel de configuración tapaba el botón
    const top = await board(page).first().evaluate((element) => Math.round(element.getBoundingClientRect().top + window.scrollY));
    check("El cuadro empieza cerca del principio de la página", top < 1500, `${top} px`);
    check("Nada tapa «Cablear todo»", await reachable(wireAll));
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await shot(page, "1-inicio");

  // 2 · Cablear todo
  await wireAll.click();
  await page.waitForTimeout(500);
  now = await status(page);
  const full = now.wires;
  check("«Cablear todo» da tensión a todos los circuitos", now.powered === now.total && now.wires > 20 && now.missing === 0, now.text);
  check("La comprobación sale sin fallos", (await failures(page)) === 0);
  check("El sello pasa a «sin fallos»", (await stamp(page)) === "sin fallos", await stamp(page));
  check("El unifilar se dibuja", (await page.locator('svg[aria-label="Esquema unifilar"]').count()) === 1);
  let crossed = await clashes(page);
  check("Ningún texto del dibujo pisa a otro ni se sale", crossed.length === 0, crossed.slice(0, 3).join(" · "));
  await board(page).first().scrollIntoViewIfNeeded();
  await shot(page, "2-cableado");

  // 3 · IGA y botón de prueba del diferencial
  await page.getByRole("button", { name: "IGA: subido, bajarlo" }).first().click();
  await page.waitForTimeout(250);
  check("Al bajar el IGA no queda ningún circuito con tensión", (await status(page)).powered === 0);
  await page.getByRole("button", { name: "IGA: bajado, subirlo" }).first().click();
  await page.getByRole("button", { name: "Botón de prueba de ID1" }).click();
  await page.waitForTimeout(250);
  now = await status(page);
  check("La T del ID1 lo dispara y corta sus circuitos", now.powered < now.total, now.text);
  await page.getByRole("button", { name: "ID1: bajado, subirlo" }).first().click();
  await page.waitForTimeout(250);
  now = await status(page);
  check("Al subir el ID1 vuelve la tensión", now.powered === now.total, now.text);

  // 4 · Un cable a mano, la guía, completar, deshacer y rehacer
  await page.getByRole("button", { name: "Quitar todos" }).click();
  await page.waitForTimeout(250);
  check("«Quitar todos» deja el cuadro sin cables", (await status(page)).wires === 0);
  check("El sello dice «sin cablear»", (await stamp(page)) === "sin cablear", await stamp(page));
  await page.getByRole("button", { name: "Llegada, fase", exact: true }).click();
  check("Al tocar una borna la pista dice cuál se ha cogido", /Has cogido «Llegada, fase»/.test(await hint(page)));
  await page.getByRole("button", { name: "IGA, borna L de arriba", exact: true }).click();
  await page.waitForTimeout(250);
  check("Tocando dos bornas se pone un cable", (await status(page)).wires === 1);
  const tools = page.getByRole("toolbar", { name: "Cablear" });
  const help = page.getByRole("group", { name: "Ayuda para cablear" });
  await tools.getByRole("button", { name: "Siguiente cable" }).click();
  await page.waitForTimeout(600);
  check("«Siguiente cable» dice de qué borna a qué borna va", /Siguiente cable: de «.+» a «.+»/.test(await hint(page)), (await hint(page)).slice(0, 110));
  check("El cable propuesto se dibuja en el cuadro", (await page.locator("[data-guide-end]").count()) === 1);
  const place = help.getByRole("button", { name: "Poner este cable" });
  const sight = await page.evaluate(() => {
    const wire = document.querySelector("[data-guide-wire]").getBoundingClientRect();
    const bar = document.querySelector('[aria-label="Ayuda para cablear"]').getBoundingClientRect();
    return { top: wire.top, bottom: wire.bottom, bar: bar.top, end: bar.bottom, screen: window.innerHeight };
  });
  check("El cable propuesto y su botón se ven a la vez", sight.top > 0 && sight.bottom <= sight.bar && sight.end <= sight.screen, Object.values(sight).map(Math.round).join(" · "));
  await shot(page, "3-guia");
  await place.click();
  await page.waitForTimeout(300);
  now = await status(page);
  check("«Poner este cable» lo pone y propone el siguiente", now.wires === 2 && /Siguiente cable: de/.test(await hint(page)), now.text);
  await page.getByRole("button", { name: "Completar lo que falta" }).click();
  await page.waitForTimeout(500);
  now = await status(page);
  check("«Completar lo que falta» termina el cuadro respetando lo puesto", now.powered === now.total && now.wires === full && now.missing === 0, now.text);
  check("Completado, sale sin fallos", (await failures(page)) === 0);
  if (MOBILE) await page.getByRole("button", { name: "Deshacer" }).click();
  else await page.keyboard.press("Control+z");
  await page.waitForTimeout(250);
  check(MOBILE ? "«Deshacer» vuelve a como estaba antes de completar" : "Ctrl+Z vuelve a como estaba antes de completar", (await status(page)).wires === 2);
  await page.getByRole("button", { name: "Rehacer" }).click();
  await page.waitForTimeout(250);
  now = await status(page);
  check("«Rehacer» lo vuelve a completar", now.powered === now.total && now.wires === full, now.text);
  // Al tocar un cable se elige, con lo que hace falta para quitarlo al lado
  const middle = await page.evaluate(() => {
    const title = [...document.querySelectorAll("#cuadro-tablero svg title")].find((item) => /^IGA L → ID1 L /.test(item.textContent));
    const path = title.parentElement.querySelector("path");
    path.scrollIntoView({ block: "center", behavior: "instant" });
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
    return [point.x, point.y];
  });
  if (MOBILE) await page.touchscreen.tap(...middle);
  else await page.mouse.click(...middle);
  await page.waitForTimeout(250);
  check("Al tocar un cable se dice cuál es y se ofrece quitarlo", /^Cable marrón: de «IGA, borna L de abajo» a «ID1, borna L de arriba»/.test((await help.innerText()).trim()) && (await help.getByRole("button", { name: "Quitar cable" }).isVisible()), (await help.innerText()).replace(/\s+/g, " "));
  await page.keyboard.press("Escape");
  if (!MOBILE) {
    const zoom = page.getByRole("group", { name: "Tamaño del dibujo" });
    const before = await zoom.innerText();
    await zoom.getByRole("button", { name: "Más grande" }).click();
    await page.waitForTimeout(200);
    const after = await zoom.innerText();
    await zoom.getByRole("button", { name: "Ajustar" }).click();
    check("El dibujo se agranda y se vuelve a ajustar al ancho", before !== after && (await zoom.innerText()) === before, `${before.replace(/\s+/g, " ")} → ${after.replace(/\s+/g, " ")}`);
  }

  // 5 · Pasar de vivienda a local y volver no pierde los cables, ni al recargar
  await chooseSource(page, "Local");
  now = await status(page);
  check("El local sale con sus circuitos y sin los cables de la vivienda", now.total >= 1 && now.wires < full, now.text);
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(400);
  now = await status(page);
  const localWires = now.wires;
  check("El local se cablea entero", now.powered === now.total, now.text);
  check("El local sale sin fallos", (await failures(page)) === 0);
  await toStep(page, "Cuadro");
  size = await drawing(page);
  check("El local también se ve entero a lo ancho y se lee", size.extra <= 1 && size.font >= 11, `${size.extra} px de más · letra de ${size.font.toFixed(1)} px`);
  await shot(page, "4-local");
  await chooseSource(page, "Vivienda");
  now = await status(page);
  check("Al volver a la vivienda siguen sus cables", now.wires === full && now.powered === now.total, now.text);
  await page.waitForTimeout(SAVE_WAIT);
  await page.reload({ waitUntil: "networkidle" });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  now = await status(page);
  check("Al recargar, la vivienda conserva sus cables", now.wires === full && now.powered === now.total, now.text);
  await chooseSource(page, "Local");
  check("Y el local conserva los suyos", (await status(page)).wires === localWires);
  await chooseSource(page, "Vivienda");

  // 6 · Escalera con automático
  await toStep(page, "Cuadro");
  await page.getByRole("button", { name: "Añadir aparato" }).click();
  await page.getByRole("button", { name: "Escalera con automático" }).click();
  await page.waitForTimeout(300);
  check("El ejemplo de escalera se añade cableado", /Escalera|minutero|automático/i.test(await message(page)), (await message(page)).slice(0, 140));
  check("La comprobación sigue sin fallos", (await failures(page)) === 0);
  const push = page.getByRole("button", { name: /^Pulsar / }).first();
  await push.scrollIntoViewIfNeeded();
  await push.click();
  await page.waitForTimeout(700);
  const lit = page.getByRole("button", { name: /punto de luz encendido/ });
  check("El pulsador enciende las luces de la escalera", (await lit.count()) >= 1, `${await lit.count()} encendidas`);
  check("El aviso dice qué se ha encendido", /Has pulsado S\d+\. Encendido: E\d+/.test(await message(page)));
  await shot(page, "5-escalera");
  const timeSelect = page.getByLabel(/^Tiempo de /).first();
  const seconds = Number((await timeSelect.inputValue().catch(() => "20")) || 20);
  await page.waitForTimeout((seconds - 3) * 1000);
  check(`A los ${seconds - 3} s siguen encendidas`, (await lit.count()) >= 1);
  await page.waitForTimeout(4500);
  check(`Se apagan al acabar los ${seconds} s`, (await lit.count()) === 0);
  await page.waitForTimeout(SAVE_WAIT);
  let saved = openDesign(await stored(page, STORAGE_KEY));
  check("Se guarda en el dispositivo con el minutero parado", saved && Object.values(saved.states).every((state) => state.run !== true) && saved.extras.length >= 4);
  check("No se escribe en la clave de la versión anterior", (await page.evaluate((key) => localStorage.getItem(key), OLD_STORAGE_KEY)) === null);
  const withKit = (await status(page)).wires;

  // 7 · Varios cuadros: copiar, poner nombre, empezar otro y borrar
  const bar = page.locator('section[aria-label="Tus cuadros"]');
  const picker = page.getByLabel(/^Cuadro abierto/);
  await bar.scrollIntoViewIfNeeded();
  // En el móvil, duplicar, renombrar y borrar van plegados
  const openMore = async () => {
    const toggle = bar.getByRole("button", { name: "Más", exact: true, expanded: false });
    if (await toggle.isVisible()) await toggle.click();
  };
  await openMore();
  await bar.getByRole("button", { name: "Renombrar" }).click();
  await page.getByLabel("Nombre del cuadro (la obra o el cliente)").fill("Reforma de prueba");
  await bar.getByRole("button", { name: "Guardar nombre" }).click();
  await page.waitForTimeout(200);
  await toStep(page, "Cuadro");
  check("El nombre puesto sale en la pantalla del cuadro", (await page.locator('section[aria-label="Cuadro"] h2').first().innerText()) === "Reforma de prueba");
  await bar.getByRole("button", { name: "Duplicar" }).click();
  await page.waitForTimeout(300);
  check("«Duplicar» hace una copia y la abre", (await savedCount(page)) === 2 && /Copia hecha/.test(await message(page)), await message(page));
  check("La copia trae todos los cables", (await status(page)).wires === withKit);
  await bar.getByRole("button", { name: "Nuevo" }).click();
  await bar.getByRole("button", { name: /^Local comercial/ }).click();
  await page.waitForTimeout(300);
  check("«Nuevo» abre un cuadro desde una plantilla", (await savedCount(page)) === 3 && /Cuadro nuevo: local comercial/.test(await message(page)), await message(page));
  await shot(page, "6-cuadro-nuevo");

  // 8 · Un local con el máximo de circuitos no se pierde al recargar
  await toStep(page, "Instalación");
  const addCircuit = page.getByRole("button", { name: "Añadir circuito" });
  for (let index = 0; index < 60 && (await addCircuit.isEnabled()); index++) await addCircuit.click();
  check("Al llegar a 40 circuitos se avisa de repartir en subcuadros", (await page.getByText(/Un cuadro admite 40 circuitos/).count()) === 1);
  now = await status(page);
  check("El local llega a 40 circuitos", now.total === 40, now.text);
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(600);
  now = await status(page);
  const bigWires = now.wires;
  check("Los 40 circuitos se cablean enteros", now.powered === 40, now.text);
  check("Con 40 circuitos sigue sin desplazamiento a lo ancho", (await overflow(page)) <= 1, `${await overflow(page)} px`);
  await toStep(page, "Cuadro");
  size = await drawing(page);
  check("Y el dibujo se ve entero a lo ancho y se lee", size.extra <= 1 && size.font >= 11, `${size.extra} px de más · letra de ${size.font.toFixed(1)} px`);
  crossed = await clashes(page);
  check("Tampoco con 40 circuitos se pisan los textos", crossed.length === 0, crossed.slice(0, 3).join(" · "));
  await shot(page, "7-local-40");
  await page.waitForTimeout(SAVE_WAIT);
  await page.reload({ waitUntil: "networkidle" });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  now = await status(page);
  check("Al recargar siguen los 40 circuitos y sus cables", now.total === 40 && now.wires === bigWires && now.powered === 40, now.text);
  check("Y siguen los tres cuadros", (await savedCount(page)) === 3);
  await picker.selectOption({ label: "Reforma de prueba" });
  await page.waitForTimeout(300);
  now = await status(page);
  check("Al abrir otro cuadro salen sus cables", now.wires === withKit && now.powered === now.total, now.text);
  await picker.selectOption({ label: "Reforma de prueba (copia)" });
  await page.waitForTimeout(200);
  await openMore();
  await bar.getByRole("button", { name: "Borrar" }).click();
  await bar.getByRole("button", { name: "Sí, borrarlo" }).click();
  await page.waitForTimeout(300);
  check("«Borrar» pide confirmación y quita solo ese cuadro", (await savedCount(page)) === 2 && /Cuadro borrado/.test(await message(page)));
  await picker.selectOption({ label: "Reforma de prueba" });
  await page.waitForTimeout(300);

  // 9 · Entrega: PDF, etiquetas y presupuesto
  await toStep(page, "Entrega");
  const delivery = page.locator("#cuadro-entrega");
  await delivery.scrollIntoViewIfNeeded();
  check("La entrega recomienda una caja", /Caja .+ de \d+ módulos|Caja o armario/.test(await delivery.innerText()));
  await shot(page, "8-entrega");
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), delivery.getByRole("button", { name: "Hoja del cuadro (PDF)" }).click()]);
  const pdfPath = path.join(SHOTS || fs.mkdtempSync(path.join(require("node:os").tmpdir(), "cuadro-")), `${TAG}-${download.suggestedFilename()}`);
  await download.saveAs(pdfPath);
  const pdf = fs.readFileSync(pdfPath);
  check("«Hoja del cuadro (PDF)» baja el PDF con el nombre del cuadro", download.suggestedFilename() === "cuadro-reforma-de-prueba.pdf" && pdf.subarray(0, 5).toString() === "%PDF-" && pdf.length > 4000, `${download.suggestedFilename()}, ${pdf.length} bytes`);
  await delivery.getByRole("link", { name: "Hacer las etiquetas" }).click();
  await page.waitForURL(/\/electricidad\/etiquetas-cuadro\?/, { timeout: 120000 });
  await page.getByText("Circuitos del simulador de cuadros").waitFor({ timeout: 60000 });
  const labelsText = await page.locator("main").innerText();
  check("«Hacer las etiquetas» lleva los circuitos a las etiquetas", /C1/.test(labelsText) && /C5/.test(labelsText));
  await shot(page, "9-etiquetas");
  await page.goBack({ waitUntil: "networkidle" });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  check("Al volver, el cuadro sigue como estaba", (await status(page)).wires === withKit);
  await toStep(page, "Entrega");
  await delivery.getByRole("button", { name: "Llevar al presupuesto" }).click();
  await page.waitForURL(/\/presupuesto\?abrir=/, { timeout: 120000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  const budgets = (await stored(page, BUDGETS_KEY)) ?? [];
  const budget = budgets.find((item) => item.settings?.site === "Reforma de prueba");
  check("«Llevar al presupuesto» guarda un presupuesto con las partidas del cuadro", budget && budget.settings.extras.length >= 6 && budget.settings.extras.some((line) => /IGA/.test(line.description)), `${budget?.settings?.extras?.length ?? 0} partidas`);
  const onScreen = await page.evaluate(() => [...document.querySelectorAll("input, textarea")].some((field) => field.value.includes("Montaje del cuadro")) || document.body.innerText.includes("Montaje del cuadro"));
  check("Y lo abre en Presupuestos", onScreen);
  await shot(page, "10-presupuesto");

  // 10 · Del plano al cuadro: entra en un cuadro nuevo
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: "Ver este ejemplo" }).first().click();
  const mount = page.getByRole("button", { name: "Montar el cuadro" });
  await mount.waitFor({ timeout: 180000 });
  await mount.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await mount.click();
  await page.waitForURL(/\/cuadro\?desde=plano/, { timeout: 60000 });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  await page.waitForTimeout(600);
  const fromPlan = await message(page);
  await page.waitForTimeout(500);
  check("La dirección queda sin «?desde=plano»", !page.url().includes("desde="), page.url());
  check("El plano entra en un cuadro nuevo, sin pisar los que había", /traídos del plano a un cuadro nuevo/.test(fromPlan) && (await savedCount(page)) === 3, fromPlan.slice(0, 120));
  await toStep(page, "Instalación");
  check("Está elegido «Plano»", (await page.getByRole("radio", { name: "Plano" }).getAttribute("aria-checked")) === "true");
  now = await status(page);
  check("El plano trae sus circuitos", now.total >= 5, now.text);
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(400);
  now = await status(page);
  check("Los circuitos del plano se cablean enteros", now.powered === now.total, now.text);
  check("El cuadro del plano sale sin fallos", (await failures(page)) === 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot(page, "11-cuadro-del-plano", { fullPage: true });
  // Recargar no vuelve a traer el plano ni pisa lo cableado
  await page.waitForTimeout(SAVE_WAIT);
  await page.reload({ waitUntil: "networkidle" });
  await board(page).first().waitFor({ state: "attached", timeout: 60000 });
  check("Al recargar se conserva lo cableado y no se repite el cuadro", (await status(page)).wires === now.wires && (await savedCount(page)) === 3);
  saved = await stored(page, STORAGE_KEY);
  check("Lo guardado se puede volver a leer entero", saved && saved.version === 2 && saved.items.length === 3 && saved.unreadable.length === 0);

  check("Sin errores en la página", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
