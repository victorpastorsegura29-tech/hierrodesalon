// Pruebas en un navegador de verdad (Playwright) del recorrido del
// presupuesto: condiciones, estado, firma del cliente, «Pasar a parte»,
// duplicar, plantillas, costes y margen; y de las fotos de partes y actas,
// también en el PDF y en la copia de seguridad.
//
// No entra en `npx vitest run`. Se lanza a mano con la web compilada y servida
// con direcciones limpias (/presupuesto → presupuesto.html):
//
//   node tests/navegador/probar-presupuesto.cjs --url http://localhost:3200
//   node tests/navegador/probar-presupuesto.cjs --url http://localhost:3200 --movil
//   node tests/navegador/probar-presupuesto.cjs --url http://localhost:3200 --capturas carpeta
//
// El menú de compartir no existe en Chromium de Linux: se imita.

const fs = require("node:fs");
const path = require("node:path");
const { inflateSync } = require("node:zlib");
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
const BUDGETS = "instalacalc:presupuestos:v1";
const ORDERS = "instalacalc:partes:v1";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(target, name, options = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await target.screenshot({ path: path.join(SHOTS, `${name}${MOBILE ? "-movil" : ""}${DARK ? "-oscuro" : ""}.png`), ...options });
}

/** El texto que dibuja un PDF de pdf-lib (va en hexadecimal, letra a letra). */
function pdfText(bytes) {
  let out = "";
  let at = 0;
  for (;;) {
    const start = bytes.indexOf("stream", at);
    if (start < 0) break;
    const from = start + (bytes[start + 6] === 0x0d ? 8 : 7);
    const end = bytes.indexOf("endstream", from);
    if (end < 0) break;
    try {
      const drawing = inflateSync(bytes.subarray(from, end)).toString("latin1");
      for (const [, hex] of drawing.matchAll(/<([0-9A-F]+)> Tj/g)) out += `${Buffer.from(hex, "hex").toString("latin1")}\n`;
    } catch {
      // no es un dibujo
    }
    at = end + 9;
  }
  return out;
}
const pdfImages = (bytes) => (bytes.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length;

const SHARE_MOCK = () => {
  window.__shares = 0;
  window.__shareMode = "ok";
  Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Boolean(data?.files?.length) });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async () => {
      if (window.__shareMode === "cancel") throw new DOMException("Cancelado", "AbortError");
      window.__shares += 1;
    },
  });
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...(MOBILE ? devices["iPhone 13"] : { viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 }), acceptDownloads: true, locale: "es-ES", timezoneId: "Europe/Madrid", colorScheme: DARK ? "dark" : "light" });
  await context.addInitScript(SHARE_MOCK);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/cloudflareinsights|Failed to load resource|supabase/i.test(message.text())) errors.push(message.text());
  });
  const read = (key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "[]"), key);
  /** Lo guardado, cuando ya cumple lo que se espera (se guarda un momento después de escribir). */
  const saved = async (key, test) => {
    for (let tries = 0; tries < 40; tries += 1) {
      const list = await read(key);
      if (test(list)) return list;
      await page.waitForTimeout(100);
    }
    return read(key);
  };
  const noOverflow = async (name) => {
    // Contra el ancho de la pantalla: en un móvil, `innerWidth` crece con lo que se sale y no lo diría
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - Math.min(window.innerWidth, window.screen.width));
    check(`${name}: sin desbordar a lo ancho`, extra <= 1, `${extra} px`);
  };
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const sign = async () => {
    const pad = page.locator("canvas").first();
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 60);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) await page.mouse.move(box.x + 40 + step * 14, box.y + 60 + (step % 2 ? 25 : -20));
    await page.mouse.up();
  };

  // ------------------------------------------------------ Condiciones
  await page.goto(`${BASE}/presupuesto`);
  await page.getByLabel("Cliente", { exact: true }).fill("Ana García");
  await page.getByLabel("Obra", { exact: true }).fill("C/ Mayor, 3");
  await page.getByLabel("Referencia", { exact: true }).fill("2026/07");
  await button("Añadir partida").first().click();
  const lineName = page.getByLabel("Descripción", { exact: false }).last();
  await lineName.fill("Cuadro de 24 módulos");
  await page.getByLabel(/^Precio/).last().fill("180");
  await button("Añadir partida").first().click();
  await page.getByLabel("Descripción", { exact: false }).last().fill("Oficial de primera");
  await page.getByLabel(/^Cantidad/).last().fill("6");
  await page.getByLabel(/^Precio/).last().fill("30");
  await page.getByLabel("Se mide en").last().selectOption("h");
  await button("Añadir partida").first().click();
  await page.getByLabel("Descripción", { exact: false }).last().fill("Cable H07V-K 2,5 mm²");
  await page.getByLabel(/^Cantidad/).last().fill("50");
  await page.getByLabel(/^Precio/).last().fill("1,5");
  await page.getByLabel("Se mide en").last().selectOption("m");
  let [budget] = await saved(BUDGETS, (list) => list[0]?.total === 526.35);
  check("presupuesto: suma con IVA", budget.total === 526.35, String(budget.total));
  const conditions = page.getByLabel("Forma de pago, plazo, garantía…");
  await button("Poner un ejemplo").click();
  check("condiciones: pone un ejemplo y avisa de que lo es", (await conditions.inputValue()).startsWith("Forma de pago: 50 %") && (await page.getByText("Es un ejemplo: cámbialo").isVisible()));
  await shot(page.locator("main"), "condiciones-ejemplo");
  await conditions.fill("Forma de pago: 40 % al aceptar y 60 % al terminar.\nGarantía de la instalación: 3 años.");
  await button("Usar siempre estas condiciones").click();
  check("condiciones: dice que salen solas", await page.getByText("Son las tuyas: salen solas en cada presupuesto nuevo.").isVisible());

  // ------------------------------------------------------ Estado y envío
  const status = page.locator("[data-status]");
  check("estado: empieza en borrador", (await status.getAttribute("data-status")) === "borrador");
  await page.evaluate(() => (window.__shareMode = "cancel"));
  await button("Enviar").click();
  await page.waitForTimeout(1200);
  check("estado: si se cancela el envío, sigue en borrador", (await status.getAttribute("data-status")) === "borrador");
  await page.evaluate(() => (window.__shareMode = "ok"));
  await button("Enviar").click();
  await page.waitForFunction(() => window.__shares === 1);
  await page.locator('[data-status="enviado"]').waitFor();
  check("estado: al enviarlo pasa a enviado y dice hasta cuándo vale", /Enviado el .*La oferta vale hasta el/.test(await status.innerText()));
  await noOverflow("presupuesto");

  // ------------------------------------------------------ Costes y margen
  const costs = page.locator("[data-costs]");
  check("costes: salen plegados, sin enseñar el margen", !(await costs.getByText("Horas de trabajo").isVisible()));
  await costs.locator("summary").click();
  await costs.getByLabel("Lo que te cuesta cada unidad de Cuadro de 24 módulos").fill("95,5");
  await costs.getByLabel("Lo que te cuesta cada unidad de Cable H07V-K 2,5 mm²").fill("0,9");
  await costs.getByLabel("Horas de trabajo").fill("7");
  await costs.getByLabel("Te cuesta cada hora").fill("18");
  await costs.getByLabel("Otros gastos").fill("20");
  await costs.getByLabel("Otros gastos").press("Tab");
  const margin = (await costs.locator("[data-margin]").innerText()).replace(/\s+/g, " ");
  // 180 + 180 + 75 = 435; 95,50 + 45 + 126 + 20 = 286,50; quedan 148,50 (34,1 %)
  check("costes: lo que queda y el margen", margin.includes("Te queda 148,50 €") && margin.includes("34,1 %"), margin.slice(0, 160));
  await costs.scrollIntoViewIfNeeded();
  await shot(costs, "costes");
  await noOverflow("costes");
  await costs.locator("summary").click();

  // ------------------------------------------------------ PDF y hoja de cálculo
  const pdf = async (name) => {
    const [download] = await Promise.all([page.waitForEvent("download"), button(name).click()]);
    return fs.readFileSync(await download.path());
  };
  let text = pdfText(await pdf("Descargar PDF"));
  check("PDF: lleva las condiciones", text.includes("Forma de pago: 40 % al aceptar") && text.includes("3 años"));
  check("PDF: deja el hueco para firmar", text.includes("Nombre, DNI y fecha:"));
  check("PDF: no lleva costes ni margen", !/95,50|148,50|126,00|margen|coste/i.test(text));
  const sheet = (await pdf("Hoja de cálculo")).toString("utf8");
  check("hoja de cálculo: no lleva costes", !/95,5|148,5|margen/i.test(sheet));

  // ------------------------------------------------------ Quién contrata (derecho de desistimiento)
  const DESISTIR = "Información sobre el derecho de desistimiento";
  check("desistimiento: sin contestar quién contrata no se puede firmar aquí", (await button("Firmar en esta pantalla").isDisabled()) && (await status.getByText("Antes contesta arriba quién contrata").isVisible()) && !text.includes(DESISTIR));
  await page.getByText("Una empresa o un autónomo para su negocio").click();
  check("desistimiento: a una empresa no se le pide nada más", (await button("Firmar en esta pantalla").isEnabled()) && !(await page.getByText("Fuiste a su casa sin que te llamara").isVisible()));
  await page.getByText("Un particular, fuera de tu local").click();
  check("desistimiento: a un particular, pide los datos de la empresa que van en la hoja", (await button("Firmar en esta pantalla").isDisabled()) && (await status.getByText("falta el nombre, la dirección, el teléfono y el correo").isVisible()));
  await shot(status, "desistimiento-sin-empresa");
  await status.getByLabel("Nombre de tu empresa o el tuyo").pressSequentially("Instalaciones Prueba");
  await status.getByLabel("Dirección completa").pressSequentially("Calle Falsa, 1, Madrid");
  await status.getByLabel("Teléfono").fill("600 000 000");
  await status.getByLabel("Correo").fill("hola@ejemplo.es");
  check("desistimiento: con los datos ya se puede firmar", await button("Firmar en esta pantalla").isEnabled());
  await page.getByText("Fuiste a su casa sin que te llamara").click();
  text = pdfText(await pdf("Descargar PDF"));
  check("desistimiento: si fue sin que lo llamaran, la hoja dice treinta días", text.includes(DESISTIR) && text.includes("en un plazo de treinta días naturales"));
  await page.getByText("Fuiste a su casa sin que te llamara").click();
  text = pdfText(await pdf("Descargar PDF"));
  check("PDF: lleva la hoja oficial, la empresa, el formulario y la casilla de empezar ya", text.includes("en un plazo de catorce días naturales") && text.includes("Instalaciones Prueba, Calle Falsa, 1, Madrid") && text.includes("Modelo de formulario de desistimiento") && text.includes("Pido que el trabajo empiece antes"));
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, "presupuesto-para-firmar.pdf"), await pdf("Descargar PDF"));
  await shot(status, "desistimiento");
  await noOverflow("quién contrata");

  // ------------------------------------------------------ Firma del cliente
  await button("Firmar en esta pantalla").click();
  check("firma: el cliente lee el texto oficial entero", await status.locator("[data-withdrawal-notice]").getByText("Tiene usted derecho a desistir del presente contrato en un plazo de catorce días naturales").isVisible());
  check("firma: mientras firma, el cliente no ve los avisos para el instalador", !(await page.locator("[data-withdrawal]").isVisible()));
  await noOverflow("firma con desistimiento");
  const accept = button("Aceptar y firmar");
  check("firma: enseña el total y las condiciones", await status.getByText("526,35 €").first().isVisible() && (await status.getByText("Garantía de la instalación: 3 años.", { exact: false }).isVisible()));
  check("firma: sin firmar no deja aceptar", await accept.isDisabled());
  await page.getByText("Quiero que empecéis ya, sin esperar").click();
  await page.getByLabel("Nombre y DNI de quien firma").fill("Ana García, 00000000T");
  await sign();
  await shot(status, "firma");
  await accept.click();
  await status.getByText("Aceptado y firmado").waitFor();
  [budget] = await saved(BUDGETS, (list) => list[0]?.acceptance);
  check("firma: queda aceptado con el total", budget.status === "aceptado" && budget.acceptance.total === 526.35 && budget.acceptance.signer === "Ana García, 00000000T");
  check("firma: los campos quedan bloqueados", (await page.getByLabel("Cliente", { exact: true }).isDisabled()) && (await conditions.isDisabled()) && (await page.getByLabel(/^Precio/).last().isDisabled()));
  check("firma: lo dice arriba", await page.getByText("El cliente ya lo ha aceptado y no se puede cambiar.", { exact: false }).isVisible());
  check("desistimiento: guarda los días, la empresa y que pidió empezar ya", budget.acceptance.withdrawal?.days === 14 && budget.acceptance.withdrawal.earlyStart === true && budget.acceptance.withdrawal.trader.name === "Instalaciones Prueba", JSON.stringify(budget.acceptance.withdrawal));
  const until = new Date();
  until.setDate(until.getDate() + 14);
  // Si cae en fin de semana, pasa al lunes
  while (until.getDay() === 0 || until.getDay() === 6) until.setDate(until.getDate() + 1);
  const untilText = until.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
  check("desistimiento: firmado, dice hasta qué día puede echarse atrás", await status.getByText(`Puede echarse atrás hasta el ${untilText}.`).isVisible(), untilText);
  const signedPdf = await pdf("Descargar PDF");
  text = pdfText(signedPdf);
  check("PDF firmado: lleva la firma, el nombre y el total aceptado", text.includes("Acepta este presupuesto por 526,35") && text.includes("Ana García, 00000000T") && pdfImages(signedPdf) >= 1);
  check("PDF firmado: lleva la hoja de desistimiento y lo que pidió", text.includes(DESISTIR) && text.includes("Pido que el trabajo empiece antes") && text.includes("le parece bien recibirlos en PDF"));
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, "presupuesto-firmado.pdf"), signedPdf);
  await status.scrollIntoViewIfNeeded();
  await shot(status, "firmado");
  await noOverflow("presupuesto firmado");
  await costs.locator("summary").click();
  await costs.getByLabel("Otros gastos").fill("45");
  await costs.getByLabel("Otros gastos").press("Tab");
  [budget] = await saved(BUDGETS, (list) => list[0]?.settings.costs.other === 45);
  check("costes: se pueden seguir ajustando firmado, sin tocar la firma", budget.settings.costs.other === 45 && budget.acceptance !== null);

  // ------------------------------------------------------ Duplicar
  const signedId = budget.id;
  await button("Duplicar").click();
  await page.getByText("Es una copia del presupuesto de «Ana García»").waitFor();
  check("duplicar: es un borrador sin firma", (await status.getAttribute("data-status")) === "borrador" && !(await page.getByText("Aceptado y firmado").isVisible()));
  check("duplicar: mantiene los costes y pide referencia nueva", (await page.getByLabel("Referencia", { exact: true }).inputValue()) === "");
  await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 }).catch(() => {});
  const noticeBox = await page.getByText("Es una copia del presupuesto de «Ana García»").boundingBox();
  check("duplicar: sube arriba y el aviso queda a la vista", noticeBox && noticeBox.y > 0 && noticeBox.y < page.viewportSize().height, noticeBox ? `a ${Math.round(noticeBox.y)} px` : "");
  await shot(page, "duplicado");
  await button("Es para otro cliente: quitar estos datos").click();
  check("duplicar: puede quitar el cliente", (await page.getByLabel("Cliente", { exact: true }).inputValue()) === "");
  check("duplicar: sin cliente vuelve a preguntar quién contrata", (await page.locator("[data-withdrawal]").getAttribute("data-withdrawal")) === "sin contestar");
  let list = await saved(BUDGETS, (items) => items.length === 2 && items[0].settings.client === "");
  check("duplicar: el firmado sigue igual", list.find((item) => item.id === signedId)?.acceptance?.total === 526.35);

  // ------------------------------------------------------ Plantillas
  await button("Plantillas").click();
  await page.getByLabel("Guardar el presupuesto abierto como plantilla").fill("Cambio de cuadro");
  await button("Guardar plantilla").click();
  await page.getByText("Guardada como «Cambio de cuadro».").waitFor();
  await page.getByLabel("Guardar el presupuesto abierto como plantilla").fill("cambio de CUADRO");
  check("plantillas: con el mismo nombre ofrece sustituirla", await button("Sustituir la que hay").isVisible());
  await button("Sustituir la que hay").click();
  list = await saved(BUDGETS, (items) => items.some((item) => item.template));
  check("plantillas: sustituir no la repite", list.filter((item) => item.template).length === 1);
  await shot(page, "plantillas");
  await noOverflow("plantillas");
  await page.locator("[data-template]").getByRole("button", { name: "Usar" }).click();
  check("plantillas: de ella sale un presupuesto con sus partidas y condiciones", (await conditions.inputValue()).startsWith("Forma de pago: 40 %") && (await page.locator("[data-total]").innerText()).includes("526,35 €"));
  const options = await page.locator("select").first().locator("option").allInnerTexts();
  check("plantillas: no salen entre los presupuestos guardados", options.length === 3 && !options.some((item) => /cambio de cuadro/i.test(item)), options.join(" | "));
  check("lista: dice cuál está firmado", options.some((item) => item.includes("aceptado y firmado")));
  await button("Plantillas (1)").click();
  await button("Borrar la plantilla cambio de CUADRO", false).click();
  await button("Sí, borrarla").click();
  list = await saved(BUDGETS, (items) => !items.some((item) => item.template));
  check("plantillas: se borra tras confirmarlo", !list.some((item) => item.template));

  // ------------------------------------------------------ Condiciones en uno nuevo y costes recordados
  await button("Nuevo presupuesto").click();
  check("condiciones: salen solas en uno nuevo", (await conditions.inputValue()).startsWith("Forma de pago: 40 %"));

  // ------------------------------------------------------ Pasar a parte
  await page.goto(`${BASE}/presupuesto?abrir=${signedId}`);
  await page.getByRole("link", { name: "Pasar a parte de trabajo" }).click();
  await page.waitForURL(/\/partes/);
  await page.getByText("Marcar todo (2)").waitFor().catch(async (error) => {
    await shot(page, "parte-fallo");
    throw error;
  });
  check("parte: sale con el cliente, la obra y la referencia", (await page.getByLabel("Cliente", { exact: true }).inputValue()) === "Ana García" && (await page.getByLabel("Dirección de la obra").inputValue()) === "C/ Mayor, 3" && (await page.getByLabel("Presupuesto", { exact: true }).inputValue()) === "2026/07");
  await shot(page, "parte-del-presupuesto");
  await page.getByText("Con la cantidad del presupuesto").click();
  await button("Marcar todo (2)").click();
  await button("Añadir 2 al parte").click();
  let orders = await saved(ORDERS, (items) => items[0]?.materials.length === 2);
  check("parte: material con su cantidad y unido al presupuesto", orders[0]?.materials.map((item) => item.quantity).join() === "1,50" && orders[0].budgetId === signedId && orders[0].budgetReference === "2026/07", JSON.stringify(orders[0]?.materials));

  // ------------------------------------------------------ Fotos en el parte
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 3000;
      canvas.height = 2000;
      const context = canvas.getContext("2d");
      const paint = context.createLinearGradient(0, 0, 3000, 2000);
      paint.addColorStop(0, "#24564a");
      paint.addColorStop(1, "#d9e06a");
      context.fillStyle = paint;
      context.fillRect(0, 0, 3000, 2000);
      context.fillStyle = "#fff";
      context.font = "300px sans-serif";
      context.fillText("Cuadro", 900, 1100);
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    }),
    "base64",
  );
  const gallery = page.locator('input[type="file"][multiple]');
  await gallery.setInputFiles([1, 2].map((index) => ({ name: `foto${index}.jpg`, mimeType: "image/jpeg", buffer: jpeg })));
  await page.locator("[data-photo] img").nth(1).waitFor();
  orders = await saved(ORDERS, (items) => items[0]?.photos.length === 2);
  check("fotos: se añaden y se reducen a 1600 puntos", orders[0].photos.every((photo) => photo.width === 1600 && photo.height === 1067), JSON.stringify(orders[0].photos));
  await page.getByLabel("Pie de la foto 1").fill("Cuadro terminado");
  await page.locator("[data-photo]").first().scrollIntoViewIfNeeded();
  await shot(page, "fotos-parte");
  await noOverflow("fotos");
  await gallery.setInputFiles({ name: "nota.jpg", mimeType: "image/jpeg", buffer: Buffer.from("esto no es una foto") });
  await page.locator('[role="alert"]').filter({ hasText: /foto/ }).first().waitFor();
  check("fotos: un archivo que no es foto se dice y no se añade", (await page.locator("[data-photo]").count()) === 2);
  await page.reload();
  await page.locator("[data-photo] img").nth(1).waitFor();
  check("fotos: siguen al volver a abrir", (await page.getByLabel("Pie de la foto 1").inputValue()) === "Cuadro terminado");
  const [partDownload] = await Promise.all([page.waitForEvent("download"), button("Descargar el parte en PDF").click()]);
  const partPdf = fs.readFileSync(await partDownload.path());
  check("fotos: salen en el PDF del parte con su pie", pdfImages(partPdf) >= 2 && pdfText(partPdf).includes("Cuadro terminado"), `${Math.round(partPdf.length / 1024)} kB`);
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, "parte-con-fotos.pdf"), partPdf);
  await page.locator("[data-photo]").nth(1).getByRole("button", { name: /^Quitar/ }).click();
  await saved(ORDERS, (items) => items[0]?.photos.length === 1);

  // Vuelta al presupuesto: enlaza el parte que ha salido de él
  await page.goto(`${BASE}/presupuesto?abrir=${signedId}`);
  await page.getByRole("link", { name: "Hacer otro parte" }).waitFor();
  check("presupuesto: enlaza el parte que ha salido de él", await page.getByRole("link", { name: orders[0].number }).isVisible());

  // ------------------------------------------------------ Fotos en el acta
  await page.goto(`${BASE}/acta-pruebas`);
  await page.locator('input[type="file"][multiple]').setInputFiles({ name: "medidor.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await page.locator("[data-photo] img").first().waitFor();
  check("acta: también admite fotos", (await page.locator("[data-photo]").count()) === 1);

  // ------------------------------------------------------ Copia con fotos
  await page.goto(`${BASE}/copia`);
  await page.getByText(/Incluir las 2 fotos/).waitFor();
  await shot(page, "copia-fotos");
  const [backupDownload] = await Promise.all([page.waitForEvent("download"), button("Descargar copia de todo").click()]);
  const backupPath = await backupDownload.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, "utf8"));
  check("copia: lleva las fotos y el presupuesto firmado", backup.photos?.length === 2 && backup.data.presupuestos.includes("acceptance"), backupDownload.suggestedFilename());
  await page.getByText(/Incluir las 2 fotos/).click();
  const [plainDownload] = await Promise.all([page.waitForEvent("download"), button("Descargar copia de todo").click()]);
  check("copia: se puede hacer sin fotos", JSON.parse(fs.readFileSync(await plainDownload.path(), "utf8")).photos === undefined);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase("instalacalc-fotos");
      request.onsuccess = resolve;
      request.onerror = request.onblocked = () => reject(new Error("no se ha podido borrar"));
    });
  });
  await page.reload();
  await page.locator('input[type="file"]').setInputFiles(backupPath);
  await page.getByText("2 fotos de partes y actas").waitFor();
  await button("Cargar la copia").click();
  await page.getByText("Fotos de partes y actas: 2 nuevas.").waitFor();
  await page.goto(`${BASE}/partes`);
  await page.locator("[data-photo] img").first().waitFor();
  check("copia: al cargarla en un dispositivo vacío vuelven las fotos", true);
  await page.goto(`${BASE}/presupuesto?abrir=${signedId}`);
  await status.getByText("Aceptado y firmado").waitFor();
  check("copia: y el presupuesto firmado", await page.getByLabel("Cliente", { exact: true }).isDisabled());

  // ------------------------------------------------------ Quitar la firma
  await button("Quitar la firma para corregir").click();
  await page.locator('[data-status="borrador"]').waitFor();
  check("firma: al quitarla se puede corregir", await page.getByLabel("Cliente", { exact: true }).isEnabled());

  // ------------------------------------------------------ Nombres largos
  const LONG = "Comunidad de Propietarios Avenida de los Naranjos esquina Marqués del Turia";
  await page.evaluate((name) => {
    const edit = (key, recipe) => {
      const items = JSON.parse(localStorage.getItem(key) ?? "[]");
      items.forEach(recipe);
      localStorage.setItem(key, JSON.stringify(items));
    };
    edit("instalacalc:presupuestos:v1", (item) => Object.assign(item.settings, { client: name, site: name }));
    edit("instalacalc:partes:v1", (item) => Object.assign(item, { client: name, address: name }));
    edit("instalacalc:actas:v1", (item) => Object.assign(item, { title: name, address: name }));
  }, LONG);
  for (const tool of ["/presupuesto", "/partes", "/acta-pruebas"]) {
    await page.goto(`${BASE}${tool}`);
    await page.locator("option", { hasText: LONG.slice(0, 30) }).first().waitFor({ state: "attached" });
    await noOverflow(`nombre largo en ${tool}`);
  }

  check("sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed}/${results.length} bien`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
