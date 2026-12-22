// Pruebas en un navegador de verdad (Playwright) de la tanda 2 de mejoras de
// experiencia: la página Obras y su ficha, abrir presupuesto, memoria, acta,
// parte y cita desde la obra, elegir el cliente de la agenda, apuntar la obra
// en la agenda al descargar, y llevar a la memoria un circuito de las
// calculadoras o el cuadro entero.
//
// No entra en `npx vitest run`. Se lanza a mano con la web compilada y servida
// con direcciones limpias (/obras → obras.html):
//
//   node tests/navegador/probar-obras.cjs --url http://localhost:3200
//   node tests/navegador/probar-obras.cjs --url http://localhost:3200 --capturas carpeta
//
// La cuenta y Supabase se imitan (sesión falsa y respuestas de las funciones),
// así que no toca ninguna cuenta de verdad.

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
const AGENDA_KEY = "instalacalc:agenda:v1";
const DRAFT_KEY = "instalacalc:documentos:borrador:v1";
const USER = { id: "00000000-0000-4000-8000-000000000001", email: "prueba@example.com" };

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function shot(page, name, fullPage = false) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
}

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
async function mockSupabase(context) {
  await context.route(`${SUPABASE}/**`, async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (name === "my_account") return json({ plan: "free", credits: 0, pro: false, pack: false, project_limit: 0, projects: 0, paid_keys: [] });
    if (name === "my_usage") return json({ free_used: 1, month_documents: 1, plans_used: 0 });
    if (name === "use_document") return json({ ok: true, again: false, source: "free", free_left: 0, credits: 0 });
    if (name === "docs_manifest" || name === "docs_get") return json([]);
    if (name === "doc_put") return json({ ok: true, at: new Date().toISOString() });
    return json({});
  });
}

const readJson = (page, key) => page.evaluate((storageKey) => JSON.parse(localStorage.getItem(storageKey) ?? "null"), key);
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const query = (page) => page.evaluate(() => window.location.search);

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && !/cloudflareinsights|Failed to load resource/.test(message.text())) errors.push(message.text());
    });
  };

  let obraId = null;

  // ---------------------------------------------------------------- Obras sin cuenta, en el ordenador
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/obras`);
    await page.getByRole("heading", { level: 1, name: "Cada obra, con todo lo suyo" }).waitFor();
    check("obras: sin nada, lo explica", await page.getByText("Aún no tienes obras").isVisible());
    await shot(page, "obras-vacia");

    await page.getByRole("button", { name: "Nueva obra" }).click();
    await page.getByLabel("Nombre o empresa").fill("Luis Pérez");
    await page.getByLabel("Teléfono").fill("600111222");
    await page.getByLabel("Dirección de la obra").fill("C/ Sol 4, 46002 València");
    await shot(page, "obras-nueva");
    await page.getByRole("button", { name: "Crear la obra" }).click();
    await page.waitForURL(/\/obras\?id=/, { timeout: 10000 }).catch(() => {});
    obraId = new URL(page.url()).searchParams.get("id");
    check("obras: crear lleva a la ficha", Boolean(obraId), page.url());
    await page.getByRole("heading", { level: 1 }).waitFor();
    check("ficha: la dirección de titular", /C\/ Sol 4/.test(await page.getByRole("heading", { level: 1 }).innerText()));
    check("ficha: dice lo que falta", await page.locator("#lo-que-falta").isVisible());
    for (const title of ["Presupuestos", "Memoria y boletín", "Actas de pruebas", "Partes de trabajo"]) {
      check(`ficha: apartado «${title}»`, await page.getByRole("heading", { name: title }).isVisible());
    }
    const agenda = await readJson(page, AGENDA_KEY);
    check("obras: cliente e instalación en la agenda", agenda && agenda.clients.some((client) => client.name === "Luis Pérez") && agenda.installations.some((item) => item.id === obraId));
    await shot(page, "obras-ficha", true);

    // Presupuesto desde la obra
    await page.goto(`${BASE}/presupuesto?obra=${obraId}`);
    await page.getByText("Obra de tu agenda:").waitFor({ timeout: 10000 }).catch(() => {});
    check("presupuesto: «Obra de tu agenda»", await page.getByText("Obra de tu agenda:").isVisible());
    check("presupuesto: el cliente de la obra", (await page.getByLabel("Cliente", { exact: true }).inputValue()) === "Luis Pérez");
    await page.waitForTimeout(800);
    check("presupuesto: quita «?obra=» de la dirección", !(await query(page)).includes("obra="));
    // Con el teléfono de la agenda, los datos del cliente ya salen abiertos
    const details = page.getByRole("button", { name: "NIF, domicilio y contacto del cliente" });
    check("presupuesto: con datos del cliente, se ven sin pulsar", !(await details.isVisible()));
    if (await details.isVisible()) await details.click();
    check("presupuesto: teléfono del cliente desde la agenda", (await page.getByLabel("Teléfono").first().inputValue()) === "600111222");
    await page.getByLabel("NIF del cliente").fill("11111111H");
    await shot(page, "presupuesto-obra");
    await page.getByRole("button", { name: "Elegir otro cliente" }).click();
    check("presupuesto: el buscador de la agenda", await page.getByPlaceholder("Nombre, NIF, teléfono o dirección").isVisible());
    await page.getByRole("button", { name: "Cerrar sin elegir" }).click();
    await page.waitForTimeout(1200);

    // Memoria desde la obra
    await page.goto(`${BASE}/documentos?obra=${obraId}`);
    const banner = page.getByText("Memoria de la obra: C/ Sol 4", { exact: false });
    await banner.first().waitFor({ timeout: 10000 }).catch(() => {});
    check("memoria: aviso «Memoria de la obra»", await banner.first().isVisible());
    check("memoria: empieza con el titular de la agenda", (await readJson(page, DRAFT_KEY))?.holder?.name === "Luis Pérez" || (await page.getByText("La obra no tenía memoria").isVisible()));
    await page.waitForTimeout(800);
    check("memoria: quita «?obra=» de la dirección", !(await query(page)).includes("obra="));
    await shot(page, "memoria-obra");
    await page.getByRole("link", { name: "Ver la ficha de la obra" }).click();
    await page.waitForURL(/\/obras\?id=/, { timeout: 10000 }).catch(() => {});
    await page.getByRole("heading", { name: "Memoria y boletín" }).waitFor();
    check("ficha: la memoria es la abierta en Memorias", await page.getByText("Es la que tienes abierta en Memorias.").isVisible());
    check("ficha: el presupuesto ya sale", (await page.locator("a[href^='/presupuesto?abrir=']").count()) === 1);

    // Acta, parte y cita
    await page.goto(`${BASE}/acta-pruebas?obra=${obraId}`);
    await page.getByRole("link", { name: "Ver la ficha de esta obra" }).waitFor({ timeout: 10000 }).catch(() => {});
    check("acta: enlace a la ficha de la obra", await page.getByRole("link", { name: "Ver la ficha de esta obra" }).isVisible());
    await page.goto(`${BASE}/partes?obra=${obraId}`);
    await page.getByRole("link", { name: "Ver la ficha de esta obra" }).waitFor({ timeout: 10000 }).catch(() => {});
    check("parte: enlace a la ficha de la obra", await page.getByRole("link", { name: "Ver la ficha de esta obra" }).isVisible());
    await page.goto(`${BASE}/agenda?instalacion=${obraId}&cita=nueva`);
    await page.getByRole("heading", { name: "Nueva cita" }).waitFor({ timeout: 10000 }).catch(() => {});
    check("agenda: abre una cita nueva para la obra", await page.getByRole("heading", { name: "Nueva cita" }).isVisible());
    check("agenda: quita los datos de la dirección", !(await query(page)).includes("instalacion="));
    await shot(page, "agenda-cita-obra");

    // Calculadora → memoria
    await page.goto(`${BASE}/electricidad/caida-de-tension`);
    const toMemoria = page.getByRole("button", { name: "Añadir este circuito a la memoria" });
    await toMemoria.waitFor({ timeout: 10000 }).catch(() => {});
    check("E1: «Añadir este circuito a la memoria»", await toMemoria.isVisible());
    const before = (await readJson(page, DRAFT_KEY))?.circuits?.length ?? 0;
    await toMemoria.click();
    await page.waitForURL(/\/documentos/, { timeout: 10000 }).catch(() => {});
    const added = page.getByText("Circuito añadido desde la calculadora de caída de tensión", { exact: false });
    await added.waitFor({ timeout: 10000 }).catch(() => {});
    check("memoria: aviso del circuito añadido, con la obra", await added.isVisible() && (await added.innerText()).includes("Luis Pérez"));
    await page.waitForTimeout(1500);
    const after = (await readJson(page, DRAFT_KEY))?.circuits ?? [];
    check("memoria: un circuito más, de 3.000 W y 25 m", after.length === before + 1 && after.at(-1).powerW === 3000 && after.at(-1).lengthM === 25, `${before} → ${after.length}`);
    check("memoria: el encargo se borra", (await page.evaluate(() => localStorage.getItem("instalacalc:memoria:traer:v1"))) === null);
    await shot(page, "memoria-circuito");
    await page.getByRole("button", { name: "Deshacer" }).click();
    await page.waitForTimeout(1500);
    check("memoria: Deshacer lo quita", ((await readJson(page, DRAFT_KEY))?.circuits?.length ?? -1) === before);
    await page.reload();
    await page.waitForTimeout(1000);
    check("memoria: recargar no lo vuelve a traer", !(await added.isVisible()));

    // Cuadro → memoria
    await page.goto(`${BASE}/cuadro`);
    const panelButton = page.getByRole("button", { name: "Pasar el cuadro a la memoria" });
    await panelButton.waitFor({ timeout: 15000 }).catch(() => {});
    check("cuadro: «Pasar el cuadro a la memoria»", await panelButton.isVisible());
    await panelButton.scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, "cuadro-a-memoria");
    await panelButton.click();
    await page.waitForURL(/\/documentos/, { timeout: 10000 }).catch(() => {});
    const panelBanner = page.getByText("Cuadro traído de /cuadro", { exact: false });
    await panelBanner.waitFor({ timeout: 10000 }).catch(() => {});
    check("memoria: aviso del cuadro traído", await panelBanner.isVisible());
    check("memoria: dice qué revisar a mano", await page.getByText("Revisa a mano:").isVisible());
    await page.waitForTimeout(1500);
    const dossier = await readJson(page, DRAFT_KEY);
    check("memoria: IGA y diferenciales del cuadro", dossier && dossier.board.mainBreakerA > 0 && dossier.board.rcds.length >= 1, dossier ? `${dossier.board.mainBreakerA} A, ${dossier.board.rcds.length} dif.` : "");
    check("memoria: cada circuito cuelga de un diferencial", dossier && dossier.circuits.every((circuit) => dossier.board.rcds.some((rcd) => rcd.id === circuit.rcdId)));
    await shot(page, "memoria-cuadro");
    await context.close();
  }

  // ---------------------------------------------------------------- Apuntar en la agenda al descargar (con cuenta)
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    await mockSupabase(context);
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/copia`);
    await page.evaluate(({ data }) => {
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
    }, { data: { ...SEED, [SESSION_KEY]: fakeSession() } });
    await page.goto(`${BASE}/documentos`);
    const full = page.getByRole("button", { name: "Memoria completa (PDF)" });
    await full.waitFor();
    await page.waitForTimeout(800);
    await full.click();
    await page.getByRole("button", { name: "Sí, descargar" }).waitFor({ timeout: 10000 });
    const [pdf] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Sí, descargar" }).click()]);
    check("descarga: sale el PDF", /\.pdf$/.test(pdf.suggestedFilename()));
    const ask = page.getByText("¿La apuntas en la agenda?");
    await ask.waitFor({ timeout: 10000 }).catch(() => {});
    check("descarga: ofrece apuntar la obra en la agenda", await ask.isVisible());
    await shot(page, "descarga-agenda");
    await page.locator("div", { has: ask }).getByRole("button", { name: "Apuntar en la agenda" }).last().click();
    const done = page.getByText("Apuntado en la agenda: cliente nuevo, instalación nueva.");
    await done.waitFor({ timeout: 10000 }).catch(() => {});
    check("descarga: apuntada con cliente e instalación nuevos", await done.isVisible());
    const agenda = await readJson(page, AGENDA_KEY);
    const marta = agenda?.clients.find((client) => client.name === "Marta Ruiz");
    const site = agenda?.installations.find((item) => item.clientId === marta?.id);
    check("agenda: el cliente con su NIF", marta?.idNumber === "12345678Z");
    check("agenda: la instalación con la fecha del certificado", Boolean(site?.certificateDate), site ? `${site.address} · ${site.certificateDate}` : "sin instalación");
    check("agenda: no toca el cliente que ya había", agenda?.clients.some((client) => client.name === "Ana García"));
    await page.waitForTimeout(1500);
    check("memoria: queda unida a la obra", (await readJson(page, DRAFT_KEY))?.agenda?.installationId === site?.id);
    await context.close();
  }

  // ---------------------------------------------------------------- iPhone 13
  {
    const context = await browser.newContext({ ...devices["iPhone 13"] });
    const page = await context.newPage();
    watch(page);
    await page.goto(`${BASE}/obras`);
    await page.getByRole("button", { name: "Nueva obra" }).click();
    await page.getByLabel("Nombre o empresa").fill("Comunidad de propietarios Calle Larga 12");
    await page.getByLabel("Dirección de la obra").fill("C/ Larga 12, 46010 València");
    await page.getByLabel("Tipo de instalación").selectOption({ index: 2 });
    await page.getByRole("button", { name: "Crear la obra" }).click();
    await page.waitForURL(/\/obras\?id=/, { timeout: 10000 }).catch(() => {});
    await page.getByRole("heading", { level: 1 }).waitFor();
    check("iPhone: ficha sin desplazamiento lateral", await noSideScroll(page));
    await shot(page, "iphone-ficha", true);
    await page.goto(`${BASE}/obras`);
    await page.getByText("C/ Larga 12", { exact: false }).first().waitFor();
    check("iPhone: lista sin desplazamiento lateral", await noSideScroll(page));
    await shot(page, "iphone-lista");
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem("instalacalc:agenda:v1")).installations[0].id);
    await page.goto(`${BASE}/presupuesto?obra=${id}`);
    await page.getByText("Obra de tu agenda:").waitFor({ timeout: 10000 }).catch(() => {});
    check("iPhone: presupuesto de la obra", await page.getByText("Obra de tu agenda:").isVisible());
    check("iPhone: presupuesto sin desplazamiento lateral", await noSideScroll(page));
    await page.getByText("Obra de tu agenda:").scrollIntoViewIfNeeded();
    await shot(page, "iphone-presupuesto");
    await page.goto(`${BASE}/electricidad/seccion-de-cable`);
    const e2 = page.getByRole("button", { name: "Añadir este circuito a la memoria" });
    await e2.waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
    check("iPhone: E2 tiene «Añadir este circuito a la memoria»", (await e2.count()) === 1);
    await page.goto(`${BASE}/electricidad/recarga-vehiculo-electrico`);
    const e10 = page.getByRole("button", { name: "Añadir el circuito de recarga a la memoria" });
    await e10.waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
    check("iPhone: E10 tiene «Añadir el circuito de recarga a la memoria»", (await e10.count()) === 1);
    await context.close();
  }

  await browser.close();
  check("sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} comprobaciones bien`);
  process.exit(failed.length ? 1 : 0);
})();
