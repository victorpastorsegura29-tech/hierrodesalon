// Pruebas en un navegador de verdad (Playwright) del ZIP de una obra desde su
// ficha y del ejemplo del impreso de cada comunidad en Precios y Memorias.
//
//   node tests/navegador/probar-entrega-obra.cjs --url http://localhost:3200 [--movil] [--oscuro] [--capturas carpeta]
//
// La cuenta y Supabase se imitan: no toca ninguna cuenta de verdad.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium, devices } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3200")).replace(/\/$/, "");
const SHOTS = option("capturas", null);
const MOBILE = Boolean(option("movil", false));
const DARK = Boolean(option("oscuro", false));
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "datos", "experiencia-semilla.json"), "utf8"));
const SUPABASE = "https://hoshufrykvgoiocdymty.supabase.co";
const USER = { id: "00000000-0000-4000-8000-000000000001", email: "prueba@example.com" };
const DRAFT_KEY = "instalacalc:documentos:borrador:v1";
const ADDRESS = "C/ Peñón 3, 46001 València";

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Lo guardado: una obra con presupuesto (con coste apuntado), otro rechazado, acta, parte y memoria. */
function seed() {
  const data = { ...SEED };
  const agenda = JSON.parse(data["instalacalc:agenda:v1"]);
  agenda.installations = [
    { id: "i-1", clientId: agenda.clients[0].id, address: ADDRESS, kind: "vivienda", powerKw: null, parkingSpaces: null, initialOverride: "auto", certificateDate: null, inspections: [], notes: "", createdAt: "2026-12-01" },
  ];
  data["instalacalc:agenda:v1"] = JSON.stringify(agenda);
  const [budget] = JSON.parse(data["instalacalc:presupuestos:v1"]);
  budget.installationId = "i-1";
  budget.settings.reference = "2026/041";
  budget.settings.costs = { lines: { x1: 123.45 }, hours: 7, hourCost: 19.87, other: 54.32 };
  data["instalacalc:presupuestos:v1"] = JSON.stringify([budget, { ...budget, id: "p-no", status: "rechazado", settings: { ...budget.settings, reference: "no" } }]);
  for (const key of ["instalacalc:partes:v1", "instalacalc:actas:v1"]) data[key] = JSON.stringify(JSON.parse(data[key]).map((item) => ({ ...item, installationId: "i-1" })));
  // Una foto que se hizo en otro aparato: aquí solo está su ficha
  const [order] = JSON.parse(data["instalacalc:partes:v1"]);
  data["instalacalc:partes:v1"] = JSON.stringify([{ ...order, photos: [{ id: "foto-lejos", caption: "Cuadro", width: 100, height: 80, takenAt: "2026-12-20T10:00:00.000Z" }] }]);
  const dossier = JSON.parse(data[DRAFT_KEY]);
  dossier.agenda = { clientId: agenda.clients[0].id, installationId: "i-1" };
  data[DRAFT_KEY] = JSON.stringify(dossier);
  data["instalacalc:obras:memorias:v1"] = JSON.stringify([{ installationId: "i-1", at: "2026-12-20T10:00:00.000Z", dossier, project: null }]);
  return data;
}

async function open(browser, { signedIn = false, account = {}, allow = true } = {}) {
  const context = await browser.newContext({ ...(MOBILE ? devices["iPhone 13"] : { viewport: { width: 1366, height: 900 } }), colorScheme: DARK ? "dark" : "light", acceptDownloads: true });
  const calls = [];
  await context.route(`${SUPABASE}/**`, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    calls.push(name);
    if (name === "my_account") return json({ plan: "free", credits: 0, pro: false, pack: false, project_limit: 0, projects: 0, paid_keys: [], ...account });
    if (name === "my_usage") return json({ free_used: 1, month_documents: 1, plans_used: 0 });
    if (name === "use_document") return json(allow ? { ok: true, again: false, source: "free", free_left: 0, credits: 0 } : { ok: false, reason: "limit" });
    if (name === "docs_manifest" || name === "docs_get") return json([]);
    if (name === "doc_put") return json({ ok: true, at: new Date().toISOString() });
    return json({});
  });
  const now = Math.floor(Date.now() / 1000);
  const session = JSON.stringify({ access_token: "prueba.prueba.prueba", token_type: "bearer", expires_in: 86400, expires_at: now + 86400, refresh_token: "prueba", user: { ...USER, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" } });
  await context.addInitScript(
    ([items, token]) => {
      if (sessionStorage.getItem("sembrado")) return;
      sessionStorage.setItem("sembrado", "1");
      for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
      if (token) localStorage.setItem("sb-hoshufrykvgoiocdymty-auth-token", token);
    },
    [seed(), signedIn ? session : null],
  );
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/cloudflareinsights|Failed to load resource/.test(message.text())) errors.push(message.text());
  });
  return { context, page, calls };
}

const errors = [];
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.screen.width || document.documentElement.scrollWidth <= window.innerWidth + 1);
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${MOBILE ? "movil" : "ordenador"}${DARK ? "-oscuro" : ""}.png`) });
}

/** Lo que hay en el ZIP: nombres, si está sano y si todo son PDF. */
function inspect(file) {
  const script = "import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({'bad':z.testzip(),'names':z.namelist(),'pdf':all(z.read(n)[:5]==b'%PDF-' for n in z.namelist())}))";
  return JSON.parse(execFileSync("python3", ["-I", "-c", script, file], { encoding: "utf8" }));
}

async function openZip(page) {
  await page.goto(`${BASE}/obras?id=i-1`);
  await page.getByRole("button", { name: "Descargar todo (ZIP)" }).click();
  await page.getByRole("heading", { name: "Todo lo de la obra en un archivo" }).waitFor();
}
async function downloadZip(page) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 45000 }), page.getByRole("button", { name: /^Descargar \d+ documentos?$/ }).click()]);
  return { name: download.suggestedFilename(), ...inspect(await download.path()) };
}

async function zipTests(browser) {
  {
    const { context, page, calls } = await open(browser);
    await openZip(page);
    const memoria = page.getByRole("checkbox", { name: /Memoria, certificado e instrucciones/ });
    await page.getByText("hace falta una cuenta gratis").waitFor();
    check("zip, invitado: la memoria no se puede marcar y dice por qué", await memoria.isDisabled());
    check("zip: el presupuesto rechazado sale sin marcar", !(await page.getByRole("checkbox", { name: /rechazado/ }).isChecked()));
    check("zip: cabe en la pantalla", await fits(page));
    await shot(page, "zip-invitado");
    const zip = await downloadZip(page);
    check("zip, invitado: presupuesto, acta y parte", zip.names.join() === "presupuesto-2026-041.pdf,acta-pruebas-2026-12-20.pdf,parte-p-2026-001.pdf", zip.names.join());
    check("zip: sano y todo PDF", zip.bad === null && zip.pdf);
    check("zip: se llama como la obra", zip.name === "obra-c-penon-3-46001-valencia.zip", zip.name);
    check("zip: avisa de la foto que no está en este dispositivo", await page.getByText("1 foto no está en este dispositivo").isVisible());
    check("zip, invitado: no pide gastar nada", !calls.includes("use_document"));
    await context.close();
  }
  {
    const { context, page, calls } = await open(browser, { signedIn: true });
    await openZip(page);
    const memoria = page.getByRole("checkbox", { name: /Memoria, certificado e instrucciones/ });
    await page.getByText("gasta uno de los documentos gratis").waitFor();
    check("zip, Gratis: la memoria que gasta sale sin marcar", (await memoria.isEnabled()) && !(await memoria.isChecked()));
    await downloadZip(page);
    check("zip, Gratis: sin marcarla no gasta", !calls.includes("use_document"));
    await memoria.check();
    check("zip, Gratis: al marcarla enseña los tres datos de la obra", (await page.getByText("NIF del titular").isVisible()) && (await page.getByText("Código postal", { exact: true }).isVisible()));
    await shot(page, "zip-gasta");
    const zip = await downloadZip(page);
    check(
      "zip, Gratis: con memoria, certificado e instrucciones",
      zip.names[0] === "memoria-tecnica.pdf" && /^certificado(-borrador)?\.pdf$/.test(zip.names[1]) && zip.names[2] === "instrucciones-de-uso.pdf" && zip.names.length === 6,
      zip.names.join(),
    );
    check("zip, Gratis: gasta un documento, una vez", calls.filter((name) => name === "use_document").length === 1);
    await page.reload();
    await page.getByRole("button", { name: "Descargar todo (ZIP)" }).click();
    await page.waitForFunction(() => !document.body.innerText.includes("Comprobando tu plan"));
    check("zip, Gratis: la obra ya contada sale marcada y sin aviso de gasto", (await memoria.isChecked()) && (await page.getByText("gasta uno de los documentos").count()) === 0);
    await context.close();
  }
  {
    const { context, page } = await open(browser, { signedIn: true, allow: false });
    await openZip(page);
    await page.getByText("gasta uno de los documentos gratis").waitFor();
    await page.getByRole("checkbox", { name: /Memoria, certificado e instrucciones/ }).check();
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await page.getByRole("button", { name: /^Descargar \d+ documentos?$/ }).click();
    await page.getByText("Ya has usado tus documentos de este mes").waitFor({ timeout: 20000 });
    check("zip: si el plan dice que no, lo explica y no descarga a medias", !downloaded);
    await context.close();
  }
  {
    const { context, page } = await open(browser, { signedIn: true, account: { plan: "pro", pro: true } });
    await openZip(page);
    await page.waitForFunction(() => !document.body.innerText.includes("Comprobando tu plan"));
    check("zip, Pro: la memoria va marcada", await page.getByRole("checkbox", { name: /Memoria, certificado e instrucciones/ }).isChecked());
    await context.close();
  }
}

async function exampleTests(browser) {
  {
    const { context, page } = await open(browser);
    await page.goto(`${BASE}/precios`);
    await page.locator("#ejemplo").scrollIntoViewIfNeeded();
    const example = page.locator("#ejemplo");
    await example.getByText(/Página 1 de \d+/).waitFor({ timeout: 20000 });
    check("precios: el ejemplo lleva su sello y dice que es inventado", (await example.getByText("EJEMPLO", { exact: true }).count()) === 1 && (await example.getByText("datos inventados").isVisible()));
    await example.getByLabel("Tu comunidad").selectOption({ label: "Galicia" });
    check("precios: cambia al impreso de la comunidad", /galicia/.test((await example.locator("svg image").first().getAttribute("href")) ?? ""));
    check("precios: con su localidad", (await example.locator("svg").first().textContent())?.includes("Coru"));
    await example.getByRole("button", { name: "Página siguiente" }).click();
    check("precios: pasa de página", await example.getByText(/Página 2 de \d+/).isVisible());
    await page.waitForTimeout(500);
    await example.getByRole("button", { name: "Página anterior" }).click();
    await example.getByLabel("Tu comunidad").scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot(page, "precios-ejemplo");
    check("precios: el impreso oficial no lleva «Modelo general»", (await example.getByText("Modelo general.", { exact: true }).count()) === 0);
    await example.getByLabel("Tu comunidad").selectOption({ label: "Cantabria" });
    await example.getByRole("radio", { name: "Certificado" }).click();
    check("precios: el certificado oficial de Cantabria", /certificado/.test((await example.locator("svg image").first().getAttribute("href")) ?? ""));
    await example.getByLabel("Tu comunidad").selectOption({ label: "Otra comunidad (modelo general)" });
    await example.getByRole("radio", { name: "Memoria" }).click();
    check("precios: el modelo general no se presenta como oficial", (await example.getByText("Modelo general.", { exact: true }).isVisible()));
    check("precios: cabe en la pantalla", await fits(page));
    await context.close();
  }
  {
    const { context, page } = await open(browser);
    await page.goto(`${BASE}/documentos`);
    const button = page.getByRole("button", { name: "Ver cómo sale en tu comunidad" });
    await button.waitFor();
    const before = await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY);
    await button.click();
    const dialog = page.getByRole("dialog", { name: "Así sale en tu comunidad" });
    await dialog.getByText(/Página 1 de \d+/).waitFor({ timeout: 20000 });
    check("memorias: abre con la comunidad del expediente", (await dialog.getByLabel("Tu comunidad").inputValue()) === JSON.parse(before).region);
    await dialog.getByLabel("Tu comunidad").selectOption("madrid");
    await page.waitForTimeout(600);
    await shot(page, "memorias-ejemplo");
    await page.keyboard.press("Escape");
    check("memorias: Escape lo cierra", (await dialog.count()) === 0);
    await page.waitForTimeout(800);
    check("memorias: el expediente abierto no cambia", (await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY)) === before);
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  await Promise.all([zipTests(browser), exampleTests(browser)]);
  check("sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} de ${results.length} bien`);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
