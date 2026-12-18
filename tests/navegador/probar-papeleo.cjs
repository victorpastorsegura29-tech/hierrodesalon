// Prueba en un navegador de verdad (Playwright) del recorrido «del plano al
// papeleo»: se abre un plano de ejemplo en /planos, «Hacer el papeleo» lleva a
// /documentos con la memoria y el boletín rellenos y el presupuesto a la
// vista; desde la lista de lo que falta se salta a cada campo; el acta de
// pruebas sale con los circuitos del plano y sus medidas vuelven al boletín;
// el presupuesto se abre con el titular y la dirección; y un segundo plano
// pregunta si es de la misma obra.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-papeleo.cjs --url http://localhost:3000 [--capturas /carpeta] [--movil]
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

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name, options = {}) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${MOBILE ? "movil" : "escritorio"}-${name}.png`), ...options });
}

/** Expediente guardado en el dispositivo. */
async function draft(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("instalacalc:documentos:borrador:v1") ?? "null"));
}

/** Pulsa el dato que falta y devuelve la etiqueta del campo que queda con el foco. */
async function jump(page, label) {
  await page.locator("#papeleo-titulo").locator("xpath=ancestor::section").getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!active || !active.id) return active?.closest("label")?.textContent?.trim() ?? null;
    return document.querySelector(`label[for="${CSS.escape(active.id)}"]`)?.textContent?.trim() ?? null;
  });
}

async function openExample(page, index) {
  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: "Ver este ejemplo" }).nth(index).click();
  const go = page.getByRole("button", { name: "Hacer el papeleo" });
  await go.waitFor({ timeout: 180000 });
  return go;
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext(MOBILE ? { ...devices["iPhone 13"], acceptDownloads: true } : { viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !/DevTools|HMR|Fast Refresh/.test(message.text())) errors.push(message.text());
  });

  // 1 · Del plano a /documentos
  const go = await openExample(page, 0);
  await go.scrollIntoViewIfNeeded();
  check("La tarjeta del plano ofrece «Solo el presupuesto»", await page.getByRole("button", { name: "Solo el presupuesto" }).isVisible());
  await shot(page, "1-plano");
  await go.click();
  await page.waitForURL(/\/documentos/, { timeout: 60000 });
  await page.getByText("Datos traídos del plano").waitFor({ timeout: 60000 });
  const panel = page.locator("#papeleo-titulo").locator("xpath=ancestor::section");
  await panel.waitFor();
  check("Sale el panel «Tu papeleo» con el plano", /Vivienda del plano «ejemplo-piso-3-dormitorios\.dxf»/.test(await page.locator("#papeleo-titulo").innerText()));
  await page.waitForTimeout(900);
  const panelText = await panel.innerText();
  check("El presupuesto del plano sale con su total", /€ con IVA/.test(panelText), panelText.match(/[\d.,]+ € con IVA[^.]*/)?.[0] ?? "");
  check("Pide el nombre del titular", /Nombre del titular/.test(panelText));
  check("Pide la longitud de la derivación individual", /Longitud de la derivación individual/.test(panelText));
  check("Pide las mediciones de las pruebas solo para el boletín", /Pruebas \(solo el boletín\)/.test(panelText));
  let saved = await draft(page);
  check("El expediente recuerda de qué plano sale", saved?.plan?.unitName === "Vivienda", JSON.stringify(saved?.plan));
  check("La situación del cuadro sale del plano", saved?.board?.location?.length > 0, saved?.board?.location);
  check("Los circuitos vienen del plano", (saved?.circuits?.length ?? 0) >= 5, `${saved?.circuits?.length}`);
  await shot(page, "2-papeleo");

  // 2 · De la lista al campo
  check("«Nombre del titular» lleva a su campo", (await jump(page, "Nombre del titular")) === "Apellidos y nombre o razón social");
  await page.keyboard.type("Ana Pérez Martí");
  check("«NIF del titular» lleva a su campo", (await jump(page, "NIF del titular")) === "NIF o NIE");
  await page.keyboard.type("12345678Z");
  check("«Dirección de la instalación» lleva a su campo", (await jump(page, "Dirección de la instalación")) === "Emplazamiento (calle, plaza y número)");
  await page.keyboard.type("C/ de la Prueba 3, 2.º A");
  const site = page.locator("#emplazamiento");
  await site.getByLabel("Código postal", { exact: true }).fill("28004");
  await page.waitForTimeout(300);
  check("El código postal pone la provincia", (await site.getByLabel("Provincia", { exact: true }).inputValue()) === "Madrid");
  const useMadrid = site.getByRole("button", { name: "Usar el impreso de Comunidad de Madrid" });
  check("Avisa de que el impreso es de otra comunidad", await useMadrid.isVisible());
  await site.getByLabel("Código postal", { exact: true }).fill("46001");
  await page.waitForTimeout(300);
  check("Al cambiar el código postal cambia la provincia que puso la web", (await site.getByLabel("Provincia", { exact: true }).inputValue()) === "Valencia");
  check("Con un código de Valencia ya no avisa", (await site.getByRole("button", { name: /^Usar el impreso de/ }).count()) === 0);
  await site.getByLabel("Localidad", { exact: true }).fill("València");
  const holder = page.locator("#titular");
  await holder.getByRole("button", { name: "Es la misma dirección que la de la instalación" }).click();
  await page.waitForTimeout(600);
  saved = await draft(page);
  check("El domicilio del titular se copia de la instalación", saved?.holder?.address === "C/ de la Prueba 3, 2.º A" && saved?.holder?.province === "Valencia");
  check("La lista ya no pide el domicilio", !/Domicilio del titular/.test(await panel.innerText()));

  // 3 · Acta de pruebas con los circuitos del plano y vuelta al boletín
  await panel.getByRole("button", { name: "Medirlo con el acta de pruebas" }).click();
  await page.waitForURL(/\/acta-pruebas\?abrir=/, { timeout: 60000 });
  await page.getByLabel("Circuito 1", { exact: true }).waitFor({ timeout: 60000 });
  const names = await page.locator('input[id]').evaluateAll((inputs) =>
    inputs.filter((input) => /^(Circuito|Diferencial) \d+$/.test(document.querySelector(`label[for="${CSS.escape(input.id)}"]`)?.textContent?.trim() ?? "")).map((input) => input.value),
  );
  check("El acta trae la derivación y los circuitos del plano", names[0] === "Derivación individual" && names.some((name) => /^C1 /.test(name)) && names.some((name) => /^C9 /.test(name)), names.join(" | "));
  check("El acta trae los diferenciales con sus circuitos", names.some((name) => /^Diferencial 1 \(C/.test(name)), names.filter((name) => name.startsWith("Diferencial")).join(" | "));
  check("La obra del acta es la del expediente", (await page.getByLabel("Obra o titular", { exact: true }).inputValue()) === "Ana Pérez Martí");
  // Que acabe la transición de página antes de la captura
  await page.waitForTimeout(800);
  await page.getByLabel("Circuito 1", { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "3-acta", { fullPage: false });
  // Mediciones: aislamiento y continuidad de cada tramo, tierra y cada diferencial
  const insulation = page.getByLabel("Aislamiento", { exact: true });
  for (let index = 0; index < (await insulation.count()); index++) await insulation.nth(index).fill("500");
  const okIn = (legend) => page.locator(`fieldset:has(> legend:text-is("${legend}")) label:text-is("Bien")`);
  for (const legend of ["Continuidad del conductor de protección", "Botón de prueba"]) {
    const buttons = okIn(legend);
    for (let index = 0; index < (await buttons.count()); index++) await buttons.nth(index).click();
  }
  await page.getByLabel("Resistencia de tierra", { exact: true }).fill("18");
  const times = page.getByLabel("Tiempo de disparo", { exact: true });
  for (let index = 0; index < (await times.count()); index++) await times.nth(index).fill("22");
  const currents = page.getByLabel("Corriente de disparo", { exact: true });
  for (let index = 0; index < (await currents.count()); index++) await currents.nth(index).fill("21");
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Pasar al certificado y la memoria" }).click();
  await page.waitForURL(/\/documentos/, { timeout: 60000 });
  await page.getByText("Datos traídos del acta de pruebas").waitFor({ timeout: 60000 });
  await page.waitForTimeout(800);
  const afterActa = await panel.innerText();
  check("Las mediciones del acta llegan al boletín", !/Pruebas \(solo el boletín\)/.test(afterActa), afterActa.match(/Boletín[^\n]*\n[^\n]*/)?.[0] ?? "");
  saved = await draft(page);
  check("El titular sigue en el expediente", saved?.holder?.name === "Ana Pérez Martí");

  // 4 · Presupuesto del mismo plano, con el titular y la dirección
  const total = afterActa.match(/([\d.]+,\d{2}) € con IVA/)?.[1];
  await panel.getByRole("button", { name: "Abrir el presupuesto" }).click();
  await page.waitForURL(/\/presupuesto/, { timeout: 60000 });
  await page.locator("[data-total]").waitFor({ timeout: 60000 });
  await page.waitForTimeout(800);
  const client = await page.getByLabel("Cliente", { exact: true }).inputValue().catch(() => "");
  check("El presupuesto sale con el titular como cliente", client === "Ana Pérez Martí", client);
  const budgetSite = await page.getByLabel("Obra", { exact: true }).inputValue().catch(() => "");
  check("El presupuesto sale con la dirección de la obra", /C\/ de la Prueba 3/.test(budgetSite), budgetSite);
  const budgetTotal = await page.locator("[data-total]").innerText();
  check("El total es el que enseñaba /documentos", total !== undefined && budgetTotal.includes(total), `${total} / ${budgetTotal.trim()}`);
  await shot(page, "4-presupuesto");
  // Volver a /documentos: el presupuesto ya está guardado y se abre el mismo
  await page.goto(`${BASE}/documentos`, { waitUntil: "networkidle" });
  await panel.waitFor();
  check("De vuelta, el presupuesto sale como guardado", !/con tus precios/.test(await panel.innerText()));

  // 5 · Un plano de otra obra pregunta antes de mezclar
  const second = await openExample(page, 1);
  await second.click();
  await page.waitForURL(/\/documentos/, { timeout: 60000 });
  const question = page.getByText("¿Este plano es de esa obra?");
  await question.waitFor({ timeout: 60000 });
  check("Con otro plano pregunta si es de la obra abierta", await question.isVisible());
  await page.waitForTimeout(800);
  await question.scrollIntoViewIfNeeded();
  await shot(page, "5-pregunta", { fullPage: false });
  saved = await draft(page);
  check("Mientras no se contesta, el expediente no cambia", saved?.plan?.unitName === "Vivienda" && saved?.holder?.name === "Ana Pérez Martí");
  await page.getByRole("button", { name: "No, es otra obra" }).click();
  await page.waitForTimeout(800);
  saved = await draft(page);
  check("«Es otra obra» empieza un expediente nuevo con el plano", saved?.holder?.name === "" && saved?.plan !== null && (saved?.circuits?.length ?? 0) > 0, `${saved?.circuits?.length} circuitos`);
  await shot(page, "6-otra-obra");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No hay desplazamiento horizontal", overflow <= 1, `${overflow} px`);
  check("Sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));

  await browser.close();
  const bad = results.filter((result) => !result.ok);
  console.log(`\n${results.length - bad.length} de ${results.length} comprobaciones bien`);
  process.exit(bad.length === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
