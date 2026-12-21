// Prueba en un navegador de verdad (Playwright) del apartado /cuadro: sale la
// vivienda de ejemplo, «Cablear todo» da tensión a todos los circuitos sin
// fallos, el IGA y la T del diferencial cortan, un cable se pone tocando dos
// bornas y se deshace, el ejemplo de escalera enciende sus luces con el
// pulsador y se apaga al acabar el tiempo, un local sale con sus circuitos y,
// desde un plano de ejemplo de /planos, «Montar el cuadro» trae sus circuitos.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-cuadro.cjs --url http://localhost:3000 [--capturas /carpeta] [--movil] [--oscuro]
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
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const STORAGE_KEY = "instalacalc.cuadro.v1";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name, options = {}) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${MOBILE ? "movil" : "escritorio"}${DARK ? "-oscuro" : ""}-${name}.png`), ...options });
}

/** «12 cables · 9 de 11 circuitos con tensión» → { wires, powered, total }. */
async function status(page) {
  const text = await page.getByText(/cables · \d+ de \d+ circuitos con tensión/).innerText();
  const [, wires, powered, total] = text.match(/(\d+) cables · (\d+) de (\d+)/) ?? [];
  return { wires: Number(wires), powered: Number(powered), total: Number(total), text };
}

async function failures(page) {
  const text = await page.getByRole("heading", { name: "Comprobación" }).locator("xpath=..").innerText();
  return Number(text.match(/(\d+)\s*fallos?/)?.[1] ?? NaN);
}

const board = (page) => page.getByRole("group", { name: /^Cuadro: toca una borna/ }).or(page.locator('svg[aria-label^="Cuadro: toca una borna"]'));

(async () => {
  const browser = await chromium.launch();
  const base = MOBILE ? { ...devices["iPhone 13"] } : { viewport: { width: 1360, height: 900 } };
  const context = await browser.newContext({ ...base, colorScheme: DARK ? "dark" : "light" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/DevTools|HMR|Fast Refresh/.test(message.text())) errors.push(message.text());
  });

  // 1 · La vivienda de ejemplo
  await page.goto(`${BASE}/cuadro`, { waitUntil: "networkidle", timeout: 120000 });
  await board(page).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(600);
  check("Sale el título de la página", (await page.getByRole("heading", { level: 1 }).innerText()).includes("cuadro eléctrico"));
  let now = await status(page);
  check("Empieza con la llegada y el IGA cableados", now.wires === 5 && now.powered === 0, now.text);
  check("La vivienda de ejemplo trae sus circuitos", now.total >= 5, now.text);
  check("La pista dice qué falta", /Sin tensión todavía|Palanca bajada/.test(await page.locator("p[aria-live=polite]").innerText()));
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("No hay desplazamiento a lo ancho", scroll <= 1, `${scroll} px`);
  await shot(page, "1-inicio");

  // 2 · Cablear todo
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(400);
  now = await status(page);
  check("«Cablear todo» da tensión a todos los circuitos", now.powered === now.total && now.wires > 20, now.text);
  check("La comprobación sale sin fallos", (await failures(page)) === 0);
  check("El unifilar se dibuja", (await page.locator('svg[aria-label="Esquema unifilar"]').count()) === 1);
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

  // 4 · Un cable a mano y deshacer
  await page.getByRole("button", { name: "Quitar todos" }).click();
  await page.waitForTimeout(200);
  check("«Quitar todos» deja el cuadro sin cables", (await status(page)).wires === 0);
  await page.getByRole("button", { name: "Llegada, fase", exact: true }).click();
  check("Al tocar una borna la pista dice cuál se ha cogido", /Has cogido «Llegada, fase»/.test(await page.locator("p[aria-live=polite]").innerText()));
  await page.getByRole("button", { name: "IGA, borna L de arriba", exact: true }).click();
  await page.waitForTimeout(200);
  check("Tocando dos bornas se pone un cable", (await status(page)).wires === 1);
  await page.getByRole("button", { name: "Deshacer" }).click();
  await page.getByRole("button", { name: "Deshacer" }).click();
  await page.waitForTimeout(200);
  now = await status(page);
  check("«Deshacer» vuelve al cuadro cableado", now.powered === now.total && now.wires > 20, now.text);

  // 5 · Escalera con automático
  await page.getByRole("button", { name: "Escalera con automático" }).click();
  await page.waitForTimeout(300);
  const message = await page.getByRole("status").first().innerText().catch(() => "");
  check("El ejemplo de escalera se añade cableado", /Escalera|minutero|automático/i.test(message), message.slice(0, 140));
  check("La comprobación sigue sin fallos", (await failures(page)) === 0);
  const push = page.getByRole("button", { name: /^Pulsar / }).first();
  await push.scrollIntoViewIfNeeded();
  await push.click();
  await page.waitForTimeout(700);
  const lit = page.getByRole("button", { name: /punto de luz encendido/ });
  check("El pulsador enciende las luces de la escalera", (await lit.count()) >= 1, `${await lit.count()} encendidas`);
  check("El aviso dice qué se ha encendido", /Has pulsado S\d+\. Encendido: E\d+/.test(await page.getByRole("status").first().innerText()));
  await shot(page, "3-escalera");
  const timeSelect = page.getByLabel(/^Tiempo de /).first();
  const seconds = Number((await timeSelect.inputValue().catch(() => "20")) || 20);
  await page.waitForTimeout((seconds - 3) * 1000);
  check(`A los ${seconds - 3} s siguen encendidas`, (await lit.count()) >= 1);
  await page.waitForTimeout(4500);
  check(`Se apagan al acabar los ${seconds} s`, (await lit.count()) === 0);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), STORAGE_KEY);
  check("Se guarda en el dispositivo con el minutero parado", saved && Object.values(saved.states).every((state) => state.run !== true) && saved.extras.length >= 4);

  // 6 · Local
  await page.getByRole("radio", { name: "Local" }).click();
  await page.waitForTimeout(300);
  now = await status(page);
  check("El local sale con sus circuitos", now.total >= 1, now.text);
  await page.getByRole("button", { name: "Cablear todo" }).click();
  await page.waitForTimeout(300);
  now = await status(page);
  check("El local se cablea entero", now.powered === now.total, now.text);
  check("El local sale sin fallos", (await failures(page)) === 0);
  await shot(page, "4-local");

  // 7 · Del plano al cuadro
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: "Ver este ejemplo" }).first().click();
  const mount = page.getByRole("button", { name: "Montar el cuadro" });
  await mount.waitFor({ timeout: 180000 });
  await mount.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, "5-plano");
  await mount.click();
  await page.waitForURL(/\/cuadro\?desde=plano/, { timeout: 60000 });
  await board(page).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(600);
  const fromPlan = await page.getByRole("status").first().innerText().catch(() => "");
  await page.waitForTimeout(500);
  check("La dirección queda sin «?desde=plano»", !page.url().includes("desde="), page.url());
  check("El cuadro dice que los circuitos vienen del plano", /traídos del plano/.test(fromPlan), fromPlan.slice(0, 120));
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
  await shot(page, "6-cuadro-del-plano", { fullPage: true });
  // Recargar no vuelve a pisar lo cableado
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: "networkidle" });
  await board(page).first().waitFor({ timeout: 60000 });
  check("Al recargar se conserva lo cableado", (await status(page)).wires === now.wires);

  check("Sin errores en la página", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
