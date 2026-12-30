// Pruebas en un navegador de verdad (Playwright) de las mejoras de experiencia
// de la tanda 1: confirmar antes de gastar un documento, «Enviar» los PDF,
// copia de todo lo guardado, aviso de iPhone, contacto, novedades, empresa
// guardada y aparato de medida de la última acta.
//
// No entra en `npx vitest run`. Se lanza a mano con la web compilada y servida
// con direcciones limpias (/copia → copia.html):
//
//   node tests/navegador/probar-experiencia.cjs --url http://localhost:3200
//   node tests/navegador/probar-experiencia.cjs --url http://localhost:3200 --capturas carpeta
//
// El menú de compartir no existe en Chromium de Linux: se imita con
// navigator.share y navigator.canShare de prueba, que apuntan lo enviado.
// La cuenta y Supabase también se imitan (sesión falsa y respuestas de las
// funciones), así que no toca ninguna cuenta de verdad.

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3200")).replace(/\/$/, "");
const SHOTS = option("capturas", null);
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "datos", "experiencia-semilla.json"), "utf8"));
const SUPABASE = "https://hoshufrykvgoiocdymty.supabase.co";
const SESSION_KEY = "sb-hoshufrykvgoiocdymty-auth-token";
const USER = { id: "00000000-0000-4000-8000-000000000001", email: "prueba@example.com" };

/** JSON con las claves ordenadas, para comparar contenido sin depender del orden. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

/** Menú de compartir de prueba: apunta lo enviado; con __shareMode = "deny-once" la primera vez dice NotAllowedError. */
const SHARE_MOCK = () => {
  window.__shares = [];
  window.__shareMode = "ok";
  Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Boolean(data && data.files && data.files.length) });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (data) => {
      if (window.__shareMode === "deny-once") {
        window.__shareMode = "ok";
        throw new DOMException("Hace falta otro toque", "NotAllowedError");
      }
      const file = data.files[0];
      window.__shares.push({ name: file.name, type: file.type, size: file.size, text: data.text ?? null, head: await file.slice(0, 5).text() });
    },
  });
};

function fakeSession() {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({
    access_token: "prueba.prueba.prueba",
    token_type: "bearer",
    expires_in: 86400,
    expires_at: now + 86400,
    refresh_token: "prueba",
    user: { id: USER.id, email: USER.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" },
  });
}

/** Supabase de prueba: cuenta gratis con 1 documento gratis usado. */
async function mockSupabase(context, calls) {
  await context.route(`${SUPABASE}/**`, async (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split("/").pop();
    calls.push(name);
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (name === "my_account") return json({ plan: "free", credits: 0, pro: false, pack: false, project_limit: 0, projects: 0, paid_keys: [] });
    if (name === "my_usage") return json({ free_used: 1, month_documents: 1, plans_used: 0 });
    if (name === "use_document") return json({ ok: true, again: false, source: "free", free_left: 0, credits: 0 });
    if (name === "docs_manifest" || name === "docs_get") return json([]);
    if (name === "doc_put") return json({ ok: true, at: new Date().toISOString() });
    return json({});
  });
}

async function seed(page, extra = {}) {
  await page.evaluate(
    ({ data }) => {
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
    },
    { data: { ...SEED, ...extra } },
  );
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && !/cloudflareinsights|Failed to load resource/.test(message.text())) errors.push(message.text());
    });
  };

  // ---------------------------------------------------------------- /copia
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/copia`);
    // Lo guardado se lee ya en el navegador (en el HTML sale «Leyendo lo guardado…»)
    await page.getByText("Todavía no hay nada guardado en este dispositivo.").waitFor({ timeout: 5000 }).catch(() => {});
    check("copia: vacía lo dice", await page.getByText("Todavía no hay nada guardado en este dispositivo.").isVisible());
    check("copia: sin nada, no se puede descargar", await page.getByRole("button", { name: "Descargar copia de todo" }).isDisabled());

    await seed(page, { [SESSION_KEY]: fakeSession(), "sb-otro-auth-token": '{"refresh_token":"secreto"}' });
    await page.reload();
    await page.getByText("1 presupuesto", { exact: true }).waitFor();
    for (const text of ["1 parte de trabajo", "1 acta de pruebas", "1 cliente o cita en la agenda", "Un expediente empezado en Memorias"]) {
      check(`copia: cuenta «${text}»`, await page.getByText(text, { exact: true }).isVisible());
    }
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar copia de todo" }).click()]);
    const file = await download.path();
    const text = fs.readFileSync(file, "utf8");
    const backup = JSON.parse(text);
    check("copia: el archivo es una copia de InstalaCalc", backup.kind === "instalacalc-copia" && backup.version === 1, download.suggestedFilename());
    check("copia: lleva presupuestos, partes, actas, agenda y expediente", ["presupuestos", "partes", "actas", "agenda", "memoria"].every((part) => typeof backup.data[part] === "string"));
    check("copia: no lleva la sesión ni tokens", !text.includes("access_token") && !text.includes("secreto") && !text.includes("refresh_token"));
    check("copia: dice que la guardes fuera", await page.getByText("Copia descargada.", { exact: false }).isVisible());

    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByText("Todavía no hay nada guardado en este dispositivo.").waitFor();
    await page.locator('input[type="file"]').setInputFiles(file);
    await page.getByRole("button", { name: "Cargar la copia" }).waitFor();
    check("copia: antes de cargar enseña lo que trae", await page.getByText("1 presupuesto", { exact: true }).isVisible());
    await shot(page, "copia-antes-de-cargar");
    await page.getByRole("button", { name: "Cargar la copia" }).click();
    await page.getByText("Copia cargada.").waitFor();
    const restored = await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), Object.keys(SEED));
    // Mismo contenido (el expediente se guarda con las claves en otro orden al leerlo, y a uno antiguo se le añaden vacíos los campos nuevos: el croquis, los límites del acta y lo de la instalación que ya existía)
    const withNewFields = (key, stored) => (key === "instalacalc:documentos:borrador:v1" ? { sketches: [], existing: { hadProject: null, projectKw: null, majorModification: null }, ...stored, verification: { reportLimits: null, ...stored.verification }, ev: { existingResidentialGarage: false, ...stored.ev } } : stored);
    const expected = Object.entries(SEED).map(([key, value]) => canonical({ ...withNewFields(key, JSON.parse(value)) }));
    check("copia: al cargarla vuelve todo igual", expected.every((value, index) => value === canonical({ ...JSON.parse(restored[index] ?? "null") })));
    check("copia: al cargarla no trae la sesión", (await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)) === null);
    await page.locator('input[type="file"]').setInputFiles(file);
    await page.getByRole("button", { name: "Cargar la copia" }).click();
    await page.getByText("No traía nada que no tuvieras ya.").waitFor({ timeout: 5000 }).catch(() => {});
    check("copia: cargarla otra vez no repite nada", await page.getByText("No traía nada que no tuvieras ya.").isVisible());
    await shot(page, "copia-cargada");

    // Pie, contacto y novedades
    for (const [href, label] of [["/copia", "Copia de lo guardado"], ["/contacto", "Contacto"], ["/novedades", "Novedades"]]) {
      check(`pie: enlace a ${href}`, (await page.locator(`footer a[href="${href}"]`).count()) === 1, label);
    }
    await page.goto(`${BASE}/contacto`);
    const mail = page.locator('main a[href^="mailto:"]').first();
    await mail.waitFor({ timeout: 5000 }).catch(() => {});
    check("contacto: el correo es un enlace mailto", (await mail.getAttribute("href")) === "mailto:dudas@instalacalc.es");
    const raw = await (await page.request.get(`${BASE}/contacto`)).text();
    const visible = raw.replace(/<script[\s\S]*?<\/script>/g, "");
    check("contacto: el HTML visible no lleva el correo entero (Cloudflare no lo cambia)", !visible.includes("dudas@instalacalc.es"));
    await page.goto(`${BASE}/novedades`);
    check("novedades: título", await page.getByRole("heading", { level: 1, name: "Lo nuevo de InstalaCalc" }).isVisible());
    check("novedades: varias fechas", (await page.locator("main time").count()) >= 6);

    await page.goto(`${BASE}/electricidad/caida-de-tension`);
    check("calculadora: «¿Ves algo raro? Avísanos»", await page.getByRole("button", { name: "¿Ves algo raro? Avísanos" }).isVisible());
    await context.close();
  }

  // ------------------------------------------------- Enviar y acta (ordenador)
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    await context.addInitScript(SHARE_MOCK);
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/copia`);
    await seed(page);

    await page.goto(`${BASE}/presupuesto?abrir=p-semilla`);
    const send = page.getByRole("button", { name: "Enviar", exact: true });
    await send.waitFor();
    await send.click();
    await page.waitForFunction(() => window.__shares.length === 1, null, { timeout: 15000 });
    let shared = await page.evaluate(() => window.__shares[0]);
    check("presupuesto: Enviar manda un PDF", shared.type === "application/pdf" && shared.head === "%PDF-" && shared.size > 2000, `${shared.name}, ${shared.size} B`);
    check("presupuesto: con el mensaje para el cliente (fuera de Apple)", (shared.text ?? "").includes("Hola, Ana García: te paso el presupuesto"), shared.text);
    await shot(page, "presupuesto-enviar");

    await page.evaluate(() => (window.__shareMode = "deny-once"));
    await send.click();
    await page.getByRole("button", { name: "Enviar ahora" }).waitFor({ timeout: 15000 });
    check("presupuesto: si el navegador pide otro toque, sale «Enviar ahora»", await page.getByText("El PDF ya está hecho: pulsa otra vez para elegir dónde enviarlo.").isVisible());
    await page.getByRole("button", { name: "Enviar ahora" }).click();
    await page.waitForFunction(() => window.__shares.length === 2, null, { timeout: 5000 }).catch(() => {});
    check("presupuesto: «Enviar ahora» lo envía", (await page.evaluate(() => window.__shares.length)) === 2);

    await page.goto(`${BASE}/partes`);
    await page.getByRole("button", { name: "Enviar el parte" }).click();
    await page.waitForFunction(() => window.__shares.length === 1, null, { timeout: 15000 });
    shared = await page.evaluate(() => window.__shares[0]);
    check("partes: Enviar manda el PDF del parte", shared.type === "application/pdf" && /^parte-.*\.pdf$/.test(shared.name), shared.name);

    await page.goto(`${BASE}/acta-pruebas`);
    await page.getByRole("button", { name: "Enviar el acta" }).click();
    await page.waitForFunction(() => window.__shares.length === 1, null, { timeout: 15000 });
    shared = await page.evaluate(() => window.__shares[0]);
    check("acta: Enviar manda el PDF del acta", shared.type === "application/pdf" && shared.name.startsWith("acta-pruebas-"), shared.name);
    await page.getByRole("button", { name: "Nueva acta" }).click();
    await page.waitForTimeout(300);
    check("acta: la nueva trae el aparato de medida de la última", (await page.getByLabel("Aparato de medida").inputValue()) === "Fluke 1664 FC n.º 123");
    check("acta: la nueva trae el técnico de la última", (await page.getByLabel("Técnico que mide").inputValue()) === "Juan");
    check("acta: pide la fecha de calibración", await page.getByText("Marca, modelo, número de serie y fecha de calibración.").isVisible());

    await page.goto(`${BASE}/cuadro`);
    const sheet = page.getByRole("button", { name: "Enviar la hoja" });
    await sheet.waitFor({ timeout: 15000 });
    await sheet.click();
    await page.waitForFunction(() => window.__shares.length === 1, null, { timeout: 20000 });
    shared = await page.evaluate(() => window.__shares[0]);
    check("cuadro: Enviar manda la hoja del cuadro", shared.type === "application/pdf" && shared.size > 2000, shared.name);
    check("cuadro: «¿Ves algo raro? Avísanos»", await page.getByRole("button", { name: "¿Ves algo raro? Avísanos" }).isVisible());
    await context.close();
  }

  // --------------------------------- Memorias: confirmar antes de gastar (con cuenta)
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    await context.addInitScript(SHARE_MOCK);
    const calls = [];
    await mockSupabase(context, calls);
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/copia`);
    await seed(page, { [SESSION_KEY]: fakeSession() });
    await page.goto(`${BASE}/documentos`);
    const full = page.getByRole("button", { name: "Memoria completa (PDF)" });
    await full.waitFor();
    await page.waitForTimeout(800);
    await full.click();
    const confirm = page.getByRole("heading", { name: "Comprueba la obra antes de descargarla" });
    await confirm.waitFor({ timeout: 10000 }).catch(() => {});
    check("memorias: pide confirmar antes de gastar un documento", await confirm.isVisible());
    check("memorias: dice lo que gasta", await page.getByText("Es una obra nueva: gasta uno de los documentos gratis de este mes (te queda 1).").isVisible());
    for (const value of ["12345678Z", "C/ Mayor, 3", "46001"]) check(`memorias: enseña «${value}»`, await page.locator("#documentos dd", { hasText: value }).first().isVisible());
    check("memorias: aún no ha gastado nada", !calls.includes("use_document"));
    await shot(page, "memorias-confirmar");
    const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Sí, descargar" }).click()]);
    check("memorias: tras confirmar se descarga el PDF", /^memoria-tecnica-.*\.pdf$/.test(pdf.suggestedFilename()), pdf.suggestedFilename());
    check("memorias: gasta una sola vez", calls.filter((name) => name === "use_document").length === 1);
    const [again] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), full.click()]);
    check("memorias: la misma obra ya no pregunta", Boolean(again) && !(await confirm.isVisible()));
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await page.waitForFunction(() => window.__shares.length === 1, null, { timeout: 30000 }).catch(() => {});
    const shared = await page.evaluate(() => window.__shares[0] ?? null);
    check("memorias: Enviar manda la memoria en PDF", shared && shared.type === "application/pdf", shared ? shared.name : "nada");

    // Empresa: guardarla en la cuenta
    const header = page.locator("#instalador > h3 > button");
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
    const keep = page.getByRole("button", { name: "Usar siempre estos datos" });
    check("memorias: con cuenta ofrece «Usar siempre estos datos»", await keep.isVisible());
    await keep.click();
    await page.getByText("Son los datos de empresa de tu cuenta", { exact: false }).waitFor({ timeout: 5000 }).catch(() => {});
    check("memorias: tras guardarlos dice que son los de la cuenta", await page.getByText("Son los datos de empresa de tu cuenta", { exact: false }).isVisible());
    await context.close();
  }

  // --------------------------------- Memorias sin cuenta y aviso de iPhone
  {
    const context = await browser.newContext({ ...devices["iPhone 13"], acceptDownloads: true });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/documentos`);
    const header = page.locator("#instalador > h3 > button");
    await header.waitFor();
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
    check("memorias sin cuenta: explica que con cuenta gratis se rellena sola", await page.getByRole("link", { name: "cuenta gratis" }).isVisible());

    await page.goto(`${BASE}/en-la-obra`);
    check("iPhone: sin nada guardado no hay aviso", !(await page.getByText("En el iPhone, lo guardado aquí se puede borrar solo").isVisible()));
    await seed(page);
    await page.goto(`${BASE}/copia`);
    await page.getByText("En el iPhone, lo guardado aquí se puede borrar solo").waitFor({ timeout: 5000 }).catch(() => {});
    check("iPhone: aviso en /copia", await page.getByText("En el iPhone, lo guardado aquí se puede borrar solo").isVisible());
    await shot(page, "copia-iphone");
    await page.goto(`${BASE}/en-la-obra`);
    const notice = page.getByText("En el iPhone, lo guardado aquí se puede borrar solo");
    await notice.waitFor({ timeout: 5000 }).catch(() => {});
    check("iPhone: aviso en /en-la-obra", await notice.isVisible());
    await shot(page, "en-la-obra-iphone");
    await page.getByRole("button", { name: "Quitar el aviso durante un mes" }).click();
    check("iPhone: se puede quitar", !(await notice.isVisible()));
    await page.goto(`${BASE}/guardados`);
    await page.waitForTimeout(500);
    check("iPhone: quitado, no vuelve a salir en otra página", !(await page.getByText("En el iPhone, lo guardado aquí se puede borrar solo").isVisible()));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("iPhone: sin desbordar a lo ancho", overflow <= 1, `${overflow} px`);
    await page.goto(`${BASE}/copia`);
    const overflowCopy = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("iPhone: /copia sin desbordar a lo ancho", overflowCopy <= 1, `${overflowCopy} px`);
    await context.close();
  }

  const relevant = errors.filter((text) => !/supabase|401|403|Failed to fetch/i.test(text));
  check("sin errores en la consola", relevant.length === 0, relevant.slice(0, 3).join(" | "));
  await browser.close();
  const failedCount = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failedCount}/${results.length} bien`);
  process.exit(failedCount ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
