const { chromium } = require("playwright");
// Prueba en el navegador del paso del plano a la memoria y al presupuesto.
// Uso: node tests/navegador/probar-plano-a-presupuesto.cjs --url http://localhost:PUERTO [--capturas /carpeta]
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const URL = arg("--url", "http://localhost:3000");
const OUT = arg("--capturas", require("node:os").tmpdir());
require("node:fs").mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  // 1. Piso suelto -> memoria
  await page.goto(URL + "/planos", { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: "Ver este ejemplo" }).first().click();
  const mtd = page.getByRole("button", { name: "Rellenar la memoria (MTD)" });
  await mtd.waitFor({ timeout: 120000 });
  await mtd.scrollIntoViewIfNeeded();
  await page.screenshot({ path: OUT + "/1-planos-tarjeta.png" });
  await mtd.click();
  await page.waitForURL(/documentos/, { timeout: 60000 });
  await page.getByText("Datos traídos del plano").waitFor({ timeout: 60000 });
  console.log("URL tras cargar:", page.url());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + "/2-documentos.png" });
  const notice = await page.getByRole("note").filter({ hasText: "Datos traídos" }).innerText();
  console.log("AVISO:\n" + notice);
  // Recargar no vuelve a aplicar
  await page.reload({ waitUntil: "networkidle" });
  console.log("Aviso tras recargar:", await page.getByText("Datos traídos del plano").count());
  // 2. Edificio -> presupuesto del local
  await page.goto(URL + "/planos", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Ver este ejemplo" }).last().click();
  const budgetBtn = page.getByRole("button", { name: "Hacer el presupuesto" });
  await budgetBtn.waitFor({ timeout: 180000 });
  await page.getByLabel("Unidad", { exact: true }).selectOption({ label: /Local 1/ }).catch(async () => {
    const sel = page.getByLabel("Unidad", { exact: true });
    const opts = await sel.locator("option").allInnerTexts();
    const pick = opts.find((o) => o.startsWith("Local 1"));
    await sel.selectOption({ label: pick });
  });
  await budgetBtn.scrollIntoViewIfNeeded();
  await page.screenshot({ path: OUT + "/3-planos-edificio-tarjeta.png" });
  await budgetBtn.click();
  await page.waitForURL(/presupuesto/, { timeout: 60000 });
  await page.locator("[data-total]").waitFor({ timeout: 60000 });
  console.log("Total:", await page.locator("[data-total]").innerText());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + "/4-presupuesto.png", fullPage: true });
  // Cambiar el precio del diferencial
  const priceInputs = page.getByLabel("Precio");
  const row = page.locator(`[data-line="rcd"]`);
  await row.getByLabel("Precio").click();
  await row.getByLabel("Precio").fill("90");
  await row.getByLabel("Precio").blur();
  await page.waitForTimeout(600);
  console.log("Total con diferencial a 90:", await page.locator("[data-total]").innerText());
  await page.getByRole("button", { name: "Añadir partida" }).click();
  await page.waitForTimeout(300);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar PDF" }).click()]);
  await download.saveAs(OUT + "/presupuesto.pdf");
  console.log("PDF:", download.suggestedFilename());
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Hoja de cálculo" }).click()]);
  await csv.saveAs(OUT + "/presupuesto.csv");
  // Persistencia
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("[data-total]").waitFor();
  console.log("Total tras recargar:", await page.locator("[data-total]").innerText());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + "/6-presupuesto-movil.png", fullPage: true });
  // Móvil
  const m = await browser.newContext({ ...require("playwright").devices["iPhone 13"] });
  const mp = await m.newPage();
  await mp.goto(URL + "/presupuesto", { waitUntil: "networkidle" });
  await mp.screenshot({ path: OUT + "/5-presupuesto-movil-vacio.png" });
  console.log("ERRORES:", errors.filter(e => !/Download the React DevTools|HMR/.test(e)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
