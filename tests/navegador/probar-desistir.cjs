// Pruebas en un navegador de verdad (Playwright) de /desistir: el enlace del
// pie, el formulario, «Confirmar desistimiento», el justificante y los fallos.
// La función /api/desistir se imita: no apunta nada ni manda correos.
//
//   node tests/navegador/probar-desistir.cjs --url http://localhost:3200 [--capturas carpeta]

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
}
const BASE = String(option("url", "http://localhost:3200")).replace(/\/$/, "");
const SHOTS = option("capturas", null);
const SESSION_KEY = "sb-hoshufrykvgoiocdymty-auth-token";

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function run(browser, label, options) {
  const context = await browser.newContext({ locale: "es-ES", timezoneId: "Europe/Madrid", serviceWorkers: "block", ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && !/Failed to load resource/.test(message.text()) && errors.push(message.text()));
  let answer = { status: 200, body: { ok: true, submittedAt: "2026-12-22T09:32:05.000Z", receiptSent: true } };
  const requests = [];
  await context.route("**/api/desistir", async (route) => {
    requests.push(route.request().postDataJSON());
    if (answer === "sin-red") return route.abort("internetdisconnected");
    return route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
  });
  const is = (name, ok, detail) => check(`${label}: ${name}`, ok, detail);
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, `${label}-${name}.png`), fullPage: true });
  };
  const fits = async (name) => is(`${name}: cabe a lo ancho`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  const button = (name) => page.getByRole("button", { name, exact: true });

  for (const from of ["/", "/planos", "/condiciones", "/precios"]) {
    await page.goto(`${BASE}${from}`);
    is(`el enlace está al pie de ${from}`, await page.locator("footer").getByRole("link", { name: "Desistir del contrato aquí", exact: true }).isVisible());
  }
  await page.goto(`${BASE}/condiciones#desistimiento`);
  await fits("condiciones");
  if (SHOTS) await page.locator("#desistimiento").screenshot({ path: path.join(SHOTS, `${label}-condiciones.png`) });
  await page.locator("#desistimiento").getByRole("link", { name: "Desistir del contrato aquí" }).click();
  await page.waitForURL("**/desistir");
  await fits("formulario");
  await shot("1-formulario");

  await button("Continuar").click();
  is("vacío: pide qué compraste", await page.getByText("Elige qué compraste.").isVisible() || await page.getByText("Escribe tu nombre.").isVisible());
  await page.getByLabel("Plan Pro", { exact: true }).check();
  await page.getByLabel(/^Fecha de la compra/).fill("2026-12-20");
  await page.getByLabel("Nombre y apellidos").fill("Ana Pérez García");
  await page.getByLabel("Correo de la cuenta con la que compraste").fill("ana");
  await button("Continuar").click();
  is("correo mal escrito: lo dice y pone el foco", (await page.getByText("Escribe el correo de la cuenta con la que compraste.").isVisible()) && (await page.evaluate(() => document.activeElement.getAttribute("name"))) === "accountEmail");
  await page.getByLabel("Correo de la cuenta con la que compraste").fill("ana.perez.garcia.instalaciones@ejemplo-muy-largo.example.com");
  await button("Prefiero recibirlo en otro correo").click();
  is("otro correo: se puede volver", await button("Usar el correo de la cuenta").isVisible());
  await button("Usar el correo de la cuenta").click();
  await button("Continuar").click();
  is("revisar: el foco va al título", (await page.evaluate(() => document.activeElement.textContent)) === "Revisa y confirma");
  is("revisar: lleva la frase de desistir", await page.getByText("desisto de mi contrato de InstalaCalc: Plan Pro, comprado el 20 de diciembre de 2026.").isVisible());
  is("no se ha mandado nada antes de confirmar", requests.length === 0);
  await fits("revisar");
  await shot("2-confirmar");

  await button("Corregir los datos").click();
  is("corregir: conserva lo escrito", (await page.getByLabel("Nombre y apellidos").inputValue()) === "Ana Pérez García");
  await button("Continuar").click();

  answer = "sin-red";
  await button("Confirmar desistimiento").click();
  await page.getByText("No hay conexión", { exact: false }).waitFor();
  const mail = await page.getByRole("link", { name: "Mandarlo por correo" }).getAttribute("href");
  is("sin conexión: no lo da por presentado y ofrece el correo escrito", decodeURIComponent(mail).includes("Nombre: Ana Pérez García"));
  await shot("3-sin-conexion");
  answer = { status: 429, body: { ok: false, error: "muchos" } };
  await button("Confirmar desistimiento").click();
  is("demasiados: lo dice", await page.getByText("demasiados desistimientos", { exact: false }).waitFor().then(() => true));
  answer = { status: 503, body: { ok: false, error: "sin-configurar" } };
  await button("Confirmar desistimiento").click();
  is("fallo nuestro: lo dice", await page.getByText("Ha fallado algo nuestro", { exact: false }).waitFor().then(() => true));

  answer = { status: 200, body: { ok: true, submittedAt: "2026-12-22T09:32:05.000Z", receiptSent: true } };
  await button("Confirmar desistimiento").click();
  await page.getByRole("heading", { name: "Desistimiento presentado" }).waitFor();
  is("reintentar usa el mismo número", new Set(requests.map((item) => item.id)).size === 1 && requests.length === 4);
  is("manda solo lo necesario", Object.keys(requests[0]).sort().join() === "accountEmail,contract,id,name,purchasedOn,receiptEmail");
  is("presentado: fecha y hora", await page.getByText("22 de diciembre de 2026, a las 10:32:05", { exact: false }).isVisible());
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Descargar una copia" }).click()]);
  const copy = fs.readFileSync(await download.path(), "utf8");
  is("la copia lleva la declaración y la hora", copy.includes("Ana Pérez García") && copy.includes("a las 10:32:05"));
  await fits("presentado");
  await shot("4-presentado");

  // Con la sesión abierta, el correo ya sale puesto
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ user: { id: "00000000-0000-4000-8000-000000000001", email: "prueba@example.com" } })), SESSION_KEY);
  await page.reload();
  // Aparece al arrancar la página en el navegador: se espera, no se mira a la primera
  const prefilled = await page.waitForFunction(() => document.querySelector('[name="accountEmail"]')?.value === "prueba@example.com", null, { timeout: 5000 }).then(() => true, () => false);
  is("con sesión: el correo ya está puesto", prefilled);
  answer = { status: 200, body: { ok: true, submittedAt: "2026-12-22T09:32:05.000Z", receiptSent: false } };
  await page.getByLabel(/^Documentos sueltos/).check();
  await page.getByLabel("Nombre y apellidos").fill("Ana");
  await button("Prefiero recibirlo en otro correo").click();
  await page.getByLabel("Correo para el justificante").fill("otra@example.com");
  await button("Continuar").click();
  await button("Confirmar desistimiento").click();
  await page.getByRole("heading", { name: "Desistimiento presentado" }).waitFor();
  is("si el correo no sale, lo dice", await page.getByText("el justificante aún no ha salido", { exact: false }).isVisible());
  is("sin fecha se manda vacía, y el otro correo va", requests.at(-1).purchasedOn === null && requests.at(-1).receiptEmail === "otra@example.com");
  is("sin errores en la consola", errors.length === 0, errors.join(" | ").slice(0, 300));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await Promise.all([
      run(browser, "movil", { ...devices["iPhone 13"], defaultBrowserType: undefined }),
      run(browser, "estrecho-oscuro", { viewport: { width: 320, height: 640 }, colorScheme: "dark", hasTouch: true, isMobile: true }),
      run(browser, "ordenador", { viewport: { width: 1366, height: 900 } }),
    ]);
  } finally {
    await browser.close();
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed ? 1 : 0);
})();
