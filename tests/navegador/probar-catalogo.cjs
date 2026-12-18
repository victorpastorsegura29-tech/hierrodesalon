// Prueba en un navegador de verdad (Playwright) del catálogo de material:
// en /presupuesto/catalogo se pone el margen, se importan tres tarifas de
// prueba (CSV de Excel en español, .xlsx con dos hojas y BC3), se pasa un
// artículo de una tarifa al catálogo, se pone lo que cuesta un artículo de la
// lista básica y se crea uno propio. Luego, en /presupuesto, se añade material
// del catálogo a un presupuesto a mano (PDF y hoja de cálculo), el parte no
// trae partidas sin nombre, y en el presupuesto de un plano se elige el
// material de una partida y se recuerda en el catálogo.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-catalogo.cjs --url http://localhost:3000 [--capturas /carpeta] [--movil]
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
const SHOTS = option("capturas", null);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DATA = path.join(__dirname, "..", "presupuesto", "datos");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name, options = {}) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${MOBILE ? "movil" : "escritorio"}-${name}.png`), ...options });
}

/** Elige un archivo de tarifa y espera a la revisión (o al aviso de error). */
async function chooseFile(page, name) {
  await page.locator('input[type="file"]').setInputFiles(path.join(DATA, name));
  await page.waitForFunction(() => document.querySelector("[data-import-review]") || document.querySelector('[role="note"]'), null, { timeout: 30000 });
  await page.waitForTimeout(200);
}

/** Texto de la última descarga. */
async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), button.click()]);
  const target = path.join(require("node:os").tmpdir(), `catalogo-${Date.now()}-${file.suggestedFilename()}`);
  await file.saveAs(target);
  return { name: file.suggestedFilename(), bytes: fs.readFileSync(target) };
}

const inputValue = (row, label) => row.getByLabel(label, { exact: true }).inputValue();

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext(MOBILE ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/DevTools|HMR|Fast Refresh|Failed to load resource/.test(message.text())) errors.push(message.text());
  });

  // 1 · Catálogo vacío y margen
  await page.goto(`${BASE}/presupuesto/catalogo`, { waitUntil: "networkidle" });
  check("Se abre «Tu catálogo de material»", await page.getByRole("heading", { name: "Tu catálogo de material" }).isVisible());
  check("Dice que se guarda en este dispositivo", await page.getByText("Tu catálogo se guarda en este dispositivo").isVisible());
  await shot(page, "1-catalogo-vacio", { fullPage: true });
  const margin = page.getByLabel("Margen sobre lo que te cuesta");
  await margin.fill("30");
  await margin.blur();
  check("Con un 30 % de margen, 10 € salen a 13 €", await page.getByText("Lo que te cuesta 10 € sale a 13,00 €.").isVisible());

  // 2 · Tarifa en CSV de Excel en español
  await chooseFile(page, "tarifa-almacen.csv");
  const review = page.locator("[data-import-review]");
  check("CSV: sale la revisión", await review.isVisible());
  check("CSV: 10 artículos y 1 fila saltada", /Se importan 10 artículos\. 1 filas/.test(await review.getByRole("status").innerText()));
  check("CSV: la descripción es la columna B", (await review.getByLabel("Descripción", { exact: true }).locator("option:checked").innerText()).startsWith("Columna B: Descripción"));
  check("CSV: toma «Precio por» de su columna", (await review.getByLabel("Precio por (1, 100, 1.000) (si la hay)").locator("option:checked").innerText()).includes("Precio por"));
  await review.getByLabel("Nombre de la tarifa").fill("Almacén Prueba");
  await review.getByLabel("Tu descuento sobre la tarifa").fill("40");
  await review.getByLabel("Tu descuento sobre la tarifa").blur();
  const first = review.locator("[data-preview-item]").first();
  const firstText = await first.innerText();
  check("CSV: el cable por 100 m sale por metro, con descuento y margen", /Tarifa 0,458 € · te cuesta 0,2748 € · venta 0,36 €/.test(firstText), firstText.replace(/\n/g, " | "));
  await shot(page, "2-revision-csv", { fullPage: true });
  await review.getByRole("button", { name: /^Importar 10 artículos/ }).click();
  await page.getByText("«Almacén Prueba» importada: 10 artículos").waitFor({ timeout: 30000 });
  check("CSV: importada y en la lista", await page.locator('[data-tariff="Almacén Prueba"]').waitFor({ timeout: 10000 }).then(() => true, () => false));

  // 3 · Excel con portada y la tarifa en la segunda hoja
  await chooseFile(page, "tarifa-openpyxl.xlsx");
  check("XLSX: elige la hoja «Tarifa»", (await review.getByLabel("Hoja").locator("option:checked").innerText()) === "Tarifa");
  check("XLSX: 3 artículos", /Se importan 3 artículos/.test(await review.getByRole("status").innerText()));
  await review.getByLabel("Nombre de la tarifa").fill("Fabricante X");
  await review.getByRole("button", { name: /^Importar 3 artículos/ }).click();
  await page.getByText("«Fabricante X» importada: 3 artículos").waitFor({ timeout: 30000 });
  check("XLSX: importada", await page.locator('[data-tariff="Fabricante X"]').waitFor({ timeout: 10000 }).then(() => true, () => false));

  // 4 · BC3
  await chooseFile(page, "base-precios.bc3");
  check("BC3: explica que es un BC3", await review.getByText(/BC3 «Base de precios de prueba»/).isVisible());
  check("BC3: 6 artículos, 1 partida de obra", /Se importan 6 artículos/.test(await review.getByRole("status").innerText()) && (await review.getByText(/1 son partidas de obra/).isVisible()));
  await review.getByRole("button", { name: /^Importar 6 artículos/ }).click();
  await page.getByText("«Base de precios de prueba» importada: 6 artículos").waitFor({ timeout: 30000 });
  check("BC3: importada", await page.locator('[data-tariff="Base de precios de prueba"]').waitFor({ timeout: 10000 }).then(() => true, () => false));

  // 5 · Un Excel antiguo se rechaza diciendo qué hacer
  await chooseFile(page, "tarifa-almacen.xls");
  check("XLS: aviso de guardar como .xlsx o CSV", await page.getByText(/Es un Excel antiguo \(\.xls\)/).isVisible());

  // 6 · Pasar un artículo de una tarifa al catálogo
  const articles = page.locator("#articulos").locator("xpath=ancestor::*[@role='region'][1]");
  await articles.getByRole("button", { name: "Almacén Prueba", exact: true }).click();
  const search = articles.getByRole("searchbox");
  await search.fill("diferencial");
  const rcdRow = articles.locator("[data-article]").filter({ hasText: "Interruptor diferencial 2P 40 A 30 mA clase A" }).first();
  check("Tarifa: el diferencial a 1.034,5 € cada 10 sale a 80,69 € (103,45 − 40 % + 30 %)", (await rcdRow.innerText()).includes("80,69 €/ud"), (await rcdRow.innerText()).replace(/\n/g, " | "));
  await rcdRow.getByRole("button", { name: /^Pasar a tu catálogo/ }).click();
  check("Tarifa: queda «En tu catálogo»", await rcdRow.getByText("En tu catálogo").count() > 0 || (await rcdRow.locator("svg").count()) > 0);
  await articles.getByRole("button", { name: "Tu catálogo", exact: true }).click();
  await search.fill("diferencial clase a");
  const ownRcd = articles.locator("[data-article^='own:']").first();
  const ownRcdText = await ownRcd.innerText();
  check("Catálogo: el diferencial está con su tarifa y su precio", /Ref\. DIF2P40/.test(ownRcdText) && /de Almacén Prueba/.test(ownRcdText) && /80,69 €\/ud/.test(ownRcdText), ownRcdText.replace(/\n/g, " | "));

  // 7 · Lo que cuesta un artículo de la lista básica
  await search.fill("h07v-k 2,5");
  const cableRow = articles.locator('[data-article="base:cable:2.5"]');
  await cableRow.getByRole("button", { name: /Conductor H07V-K de 2,5 mm²/ }).click();
  await cableRow.getByLabel("Te cuesta (sin IVA)").fill("0,40");
  await cableRow.getByRole("button", { name: "Guardar" }).click();
  const cableText = await cableRow.innerText();
  check("Lista básica: 0,40 € + 30 % = 0,52 €/m", /0,52 €\/m/.test(cableText) && /lo que te cuesta \+ 30 %/.test(cableText), cableText.replace(/\n/g, " | "));

  // 8 · Artículo propio nuevo
  await articles.getByRole("button", { name: "Nuevo artículo" }).click();
  const form = articles.locator("[data-article-form]");
  await form.getByLabel("Descripción").fill("Caja estanca IP65 100x100");
  await form.getByLabel("Referencia (si la hay)").fill("CE-100");
  await form.getByLabel("Precio de venta (sin IVA)").fill("4,20");
  check("Nuevo: la familia se adivina por la descripción", (await form.getByLabel("Familia").locator("option:checked").innerText()) === "Mecanismos y cajas");
  await form.getByRole("button", { name: "Añadir a tu catálogo" }).click();
  await search.fill("estanca");
  const boxText = await articles.locator("[data-article^='own:']").first().innerText();
  check("Nuevo: está en el catálogo con su precio", /Caja estanca IP65 100x100/.test(boxText) && /4,20 €\/ud/.test(boxText) && /tu precio/.test(boxText), boxText.replace(/\n/g, " | "));
  await search.fill("");
  await shot(page, "3-catalogo-lleno", { fullPage: true });

  // 9 · Presupuesto a mano con material del catálogo
  await page.goto(`${BASE}/presupuesto`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Añadir del catálogo" }).click();
  const picker = page.locator("[data-catalog-picker]");
  await picker.getByRole("searchbox").fill("diferencial clase a");
  await picker.getByRole("button", { name: /^Añadir Interruptor diferencial 2P 40 A 30 mA clase A, 80,69 €/ }).first().click();
  await picker.getByRole("searchbox").fill("caja estanca");
  await picker.getByRole("button", { name: /^Añadir Caja estanca IP65 100x100/ }).first().click();
  await picker.getByRole("searchbox").fill("oficial");
  const officer = picker.locator("[data-entry]").filter({ hasText: "Oficial 1ª electricista" }).first();
  check("Buscador: encuentra la mano de obra del BC3 con su precio", (await officer.innerText()).includes("37,05 €/h"), (await officer.innerText()).replace(/\n/g, " | "));
  if (SHOTS) await picker.screenshot({ path: path.join(SHOTS, `${MOBILE ? "movil" : "escritorio"}-4-buscador.png`) });
  await picker.getByRole("button", { name: "Cerrar el catálogo" }).click();
  await page.getByRole("button", { name: "Añadir partida" }).click();
  const extras = page.locator('[data-line^="extra-"]');
  check("Presupuesto: tres partidas (dos del catálogo y una vacía)", (await extras.count()) === 3);
  const rcdLine = extras.filter({ has: page.locator('input[value="Interruptor diferencial 2P 40 A 30 mA clase A"]') });
  check("Presupuesto: el diferencial con su precio y su referencia", (await inputValue(rcdLine, "Precio")) === "80,69" && (await rcdLine.innerText()).includes("Ref. DIF2P40"));
  check("Presupuesto: base imponible 84,89 €", await page.getByText("84,89 €").first().isVisible());
  await shot(page, "5-presupuesto-a-mano", { fullPage: true });

  const csv = await download(page, page.getByRole("button", { name: "Hoja de cálculo" }));
  const csvText = csv.bytes.toString("utf8");
  // Títulos, las dos partidas y una fila vacía antes de los totales (la partida vacía no sale)
  const csvRows = csvText.replace(/^\uFEFF/, "").split(/\r?\n/);
  const blankAt = csvRows.findIndex((row) => /^[;,\s"]*$/.test(row));
  check("Hoja de cálculo: lleva la referencia y no la partida vacía, por capítulos", /^Mecanismos/.test(csvRows[1]) && /DIF2P40/.test(csvRows[2]) && /CE-100/.test(csvRows[1]) && blankAt === 3, `${csv.name}: ${csvRows.slice(0, 4).join(" / ")}`);
  const pdf = await download(page, page.getByRole("button", { name: "Descargar PDF" }));
  check("PDF: se descarga", pdf.bytes.subarray(0, 5).toString() === "%PDF-" && pdf.bytes.length > 1000, `${pdf.name}, ${pdf.bytes.length} bytes`);

  // 10 · El parte no trae partidas sin nombre
  await page.goto(`${BASE}/partes`, { waitUntil: "networkidle" });
  const bring = page.getByRole("button", { name: "Traer del presupuesto" });
  try {
    await bring.waitFor({ timeout: 15000 });
  } catch (error) {
    await shot(page, "error-parte", { fullPage: true });
    console.log(await page.evaluate(() => Object.keys(localStorage).map((key) => `${key}: ${String(localStorage.getItem(key)).slice(0, 120)}`).join("\n")));
    throw error;
  }
  await bring.click();
  const labels = await page.locator('label:has(input[type="checkbox"])').allInnerTexts();
  const names = await page.locator('label:has(input[type="checkbox"]) span.flex-1').allInnerTexts();
  check("Parte: solo las dos partidas con nombre", names.length === 2 && names.every((name) => name.trim() !== ""), labels.join(" | ").replace(/\n/g, " "));
  await shot(page, "6-parte");

  // 11 · Presupuesto de un plano: elegir el material de una partida
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: "Ver este ejemplo" }).first().click();
  const only = page.getByRole("button", { name: "Solo el presupuesto" });
  await only.waitFor({ timeout: 180000 });
  await only.click();
  await page.waitForURL(/\/presupuesto/, { timeout: 60000 });
  await page.locator('[data-line="rcd"]').waitFor({ timeout: 60000 });
  check("Plano: el cable de 2,5 sale con lo que cuesta más el margen (0,52)", (await inputValue(page.locator('[data-line="cable:2.5"]'), "Precio")) === "0,52");
  await page.getByRole("button", { name: /^Elegir el material de Interruptor diferencial/ }).click();
  const materialPicker = page.locator("[data-catalog-picker]");
  check("Plano: el buscador empieza con «diferencial»", (await materialPicker.getByRole("searchbox").inputValue()).includes("diferencial"));
  await materialPicker.getByRole("button", { name: /^Elegir Interruptor diferencial 2P 40 A 30 mA clase A/ }).first().click();
  const rcdPlan = page.locator('[data-line="rcd"]');
  const rcdPlanText = await rcdPlan.innerText();
  check("Plano: la partida toma el material, la referencia y el precio", /clase A/.test(rcdPlanText) && /Ref\. DIF2P40/.test(rcdPlanText) && (await inputValue(rcdPlan, "Precio")) === "80,69", rcdPlanText.replace(/\n/g, " | "));
  await shot(page, "7-presupuesto-plano", { fullPage: true });
  if (SHOTS) await rcdPlan.locator("xpath=ancestor::*[contains(@class,'rounded-card')][1]").screenshot({ path: path.join(SHOTS, `${MOBILE ? "movil" : "escritorio"}-7-cuadro-del-plano.png`) });

  // 12 · El material elegido queda en el catálogo
  await page.goto(`${BASE}/presupuesto/catalogo`, { waitUntil: "networkidle" });
  const link = page.locator('[data-link="rcd"]');
  check("Catálogo: recuerda el material del diferencial del plano", (await link.count()) === 1 && /clase A/.test(await link.innerText()));

  // 13 · Modo oscuro
  await page.evaluate(() => localStorage.setItem("tema", "dark"));
  await page.reload({ waitUntil: "networkidle" });
  await shot(page, "8-catalogo-oscuro", { fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("Nada se sale por los lados", overflow <= 1, `${overflow} px`);

  check("Sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
