// Pruebas de la página de la memoria y el certificado (/documentos) en un
// navegador de verdad (Playwright): los ejemplos, el formulario, las
// comprobaciones, la vista previa, la descarga del PDF, el borrador guardado
// y la copia en archivo.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha
// (`npx next build && npx next start`, o `npm run dev`):
//
//   node tests/navegador/probar-documentos.cjs --url http://localhost:3000
//   node tests/navegador/probar-documentos.cjs --url http://localhost:3000 --movil
//
// Opciones: --movil (pantalla de teléfono), --ruta (por defecto /documentos;
// la página de prueba sin instalar es un index.html) y --salida carpeta
// (guarda ahí el PDF y la copia descargados). Escribe «bien» o «FALLO» en
// cada comprobación y termina con error si alguna falla.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium, devices } = require("playwright");

function option(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? true : value;
}

const BASE = String(option("url", "http://localhost:3000")).replace(/\/$/, "");
const ROUTE = String(option("ruta", "/documentos"));
const MOBILE = option("movil", false) === true;
const OUTPUT = option("salida", null);

/** En el móvil, los ejemplos, las copias y el proyecto van plegados. */
async function openFiles(page) {
  const toggle = page.getByRole("button", { name: "Ejemplos y copias", expanded: false });
  if (await toggle.isVisible()) await toggle.click();
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

(async () => {
  const browser = await chromium.launch();
  const context = MOBILE ? await browser.newContext({ ...devices["Pixel 7"], acceptDownloads: true }) : await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const failed = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });

  const status = () => page.locator("#resultado").locator("span.font-mono.uppercase").first().innerText();
  /** Abre un apartado del formulario si está cerrado. */
  const openSection = async (id) => {
    const header = page.locator(`#${id} > h3 > button`);
    if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  };
  const settle = () => page.waitForTimeout(350);

  await page.goto(`${BASE}${ROUTE}`, { waitUntil: "networkidle" });
  await openFiles(page);
  await page.getByRole("button", { name: "Ejemplo: vivienda" }).waitFor();
  check("La página carga y enseña el formulario", true);

  // ----- Ejemplo de vivienda -----
  await page.getByRole("button", { name: "Ejemplo: vivienda" }).click();
  await settle();
  check("El ejemplo de vivienda cumple", (await status()) === "CUMPLE", await status());
  check("Avisa de que los datos son de ejemplo", await page.getByText("Datos de ejemplo").isVisible());
  const memoryPages = await page.locator("#panel-documento svg[role=img]").count();
  check("La memoria valenciana tiene 6 páginas", memoryPages === 6, `${memoryPages}`);
  await page.locator("#panel-documento svg[role=img]").first().scrollIntoViewIfNeeded();
  const background = await page.locator("#panel-documento svg[role=img] image").first().getAttribute("href");
  const backgroundOk = background ? await page.evaluate(async (href) => (await fetch(href)).ok, background) : false;
  check("El impreso oficial se ve de fondo", backgroundOk, String(background));
  const firstPageText = await page.locator("#panel-documento svg[role=img]").first().textContent();
  check("El titular sale escrito en el impreso", (firstPageText ?? "").includes("María Ejemplo García"));

  // ----- Una caída de tensión que no cumple -----
  await openSection("enlace");
  const diLength = page.locator("#enlace").getByLabel("Longitud").first();
  await diLength.fill("400");
  await settle();
  check("Con una derivación de 400 m no cumple", (await status()) === "NO CUMPLE", await status());
  const failing = page.locator("#resultado li button", { hasText: "Derivación individual" }).first();
  check("La comprobación que falla sale en la lista", await failing.isVisible());
  await page.locator("#enlace > h3 > button").click(); // se cierra el apartado
  await failing.click();
  await page.waitForTimeout(700);
  check("Al pulsarla se abre su apartado", (await page.locator("#enlace > h3 > button").getAttribute("aria-expanded")) === "true");
  await diLength.fill("14");
  await settle();
  check("Al corregirla vuelve a cumplir", (await status()) === "CUMPLE", await status());

  // ----- Campos numéricos: coma y punto -----
  // Se sale del campo con el tabulador, como haría una persona
  await diLength.fill("14,5");
  await page.keyboard.press("Tab");
  check("Acepta la coma decimal", (await diLength.inputValue()) === "14,5", await diLength.inputValue());
  await diLength.fill("14.5");
  await page.keyboard.press("Tab");
  await settle();
  check("Acepta el punto decimal", (await diLength.inputValue()) === "14,5", await diLength.inputValue());
  await diLength.fill("14");
  await page.keyboard.press("Tab");

  // ----- Un circuito: cambiar los puntos recalcula la potencia -----
  await openSection("circuitos");
  const c2 = page.locator("#circuitos li[id^=circuito-]").filter({ has: page.getByRole("button", { name: /C2 · Tomas de uso general/ }) });
  await c2.getByRole("button", { name: /C2 · Tomas de uso general/ }).click();
  await c2.getByLabel("Puntos o tomas").fill("20");
  await settle();
  check("C2 con 20 tomas: 3.450 W", (await c2.getByLabel("Potencia").inputValue()) === "3450", await c2.getByLabel("Potencia").inputValue());
  await c2.getByLabel("Puntos o tomas").fill("24");
  await settle();
  check("C2 con 24 tomas no cumple (máximo 20)", (await status()) === "NO CUMPLE", await status());
  await c2.getByLabel("Puntos o tomas").fill("18");
  await settle();

  // ----- Pestañas de documentos -----
  await page.getByRole("tab", { name: "Unifilar" }).click();
  await settle();
  check("El unifilar tiene una hoja", (await page.locator("#panel-documento svg[role=img]").count()) === 1);
  const unifilarText = await page.locator("#panel-documento svg[role=img]").first().textContent();
  check("El unifilar nombra el interruptor general y los circuitos", /IGA/.test(unifilarText ?? "") && /C10 Secadora/.test(unifilarText ?? ""));
  await page.getByRole("tab", { name: "Cálculos" }).click();
  await settle();
  check("Los cálculos tienen al menos una hoja", (await page.locator("#panel-documento svg[role=img]").count()) >= 1);
  await page.getByRole("tab", { name: "Certificado" }).click();
  await settle();
  check("El certificado avisa de que es un borrador", await page.locator("#panel-documento").getByText("Es un borrador para preparar el certificado").isVisible());

  // ----- Descarga de los PDF -----
  const outputDir = OUTPUT ? String(OUTPUT) : fs.mkdtempSync(path.join(os.tmpdir(), "documentos-"));
  fs.mkdirSync(outputDir, { recursive: true });

  // Las instrucciones para el titular: el texto, el unifilar y el croquis, en su propio PDF
  await page.getByRole("tab", { name: "Instrucciones" }).click();
  await settle();
  const sheets = await page.locator("#panel-documento svg[role=img]").allTextContents();
  check("Las instrucciones llevan el cuadro, el unifilar y el croquis", /Qué hay en el cuadro/.test(sheets[0] ?? "") && sheets.some((sheet) => /Esquema unifilar/.test(sheet)) && /Croquis del trazado/.test(sheets.at(-1) ?? ""), `${sheets.length} hojas`);
  check("El ejemplo trae el croquis dibujado y no avisa de que falta", !(await page.locator("#panel-documento").getByText("Falta el croquis del trazado").isVisible()));
  const tabsFit = await page.getByRole("tablist", { name: "Documento" }).evaluate((list) => [...list.children].every((tab) => tab.getBoundingClientRect().right <= list.getBoundingClientRect().right + 1));
  check("Las pestañas se ven todas", tabsFit);
  const [guide] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Solo instrucciones" }).click()]);
  const guidePath = path.join(outputDir, "instrucciones.pdf");
  await guide.saveAs(guidePath);
  check("Las instrucciones se descargan aparte", guide.suggestedFilename() === "instrucciones-de-uso-maria-ejemplo-garcia.pdf" && fs.readFileSync(guidePath).subarray(0, 5).toString("latin1") === "%PDF-", guide.suggestedFilename());
  await page.getByRole("tab", { name: "Memoria" }).click();

  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Memoria completa (PDF)" }).click()]);
  const pdfPath = path.join(outputDir, MOBILE ? "memoria-movil.pdf" : "memoria.pdf");
  await download.saveAs(pdfPath);
  const pdf = fs.readFileSync(pdfPath);
  check("Se descarga un PDF", pdf.subarray(0, 5).toString("latin1") === "%PDF-", download.suggestedFilename());
  check("El PDF lleva el impreso de fondo (más de 120 kB)", pdf.length > 120000, `${Math.round(pdf.length / 1024)} kB`);
  check("El PDF se llama como el titular", /memoria-tecnica-maria-ejemplo-garcia\.pdf/.test(download.suggestedFilename()), download.suggestedFilename());

  // ----- Pantalla completa -----
  await page.getByRole("button", { name: "Ver a pantalla completa" }).click();
  await settle();
  const box = await page.locator("#documentos").boundingBox();
  const viewport = page.viewportSize();
  check("La pantalla completa ocupa toda la ventana", box && viewport && Math.abs(box.width - viewport.width) < 2 && Math.abs(box.height - viewport.height) < 2);
  await page.keyboard.press("Escape");
  await settle();
  check("Escape la cierra", await page.getByRole("button", { name: "Ver a pantalla completa" }).isVisible());

  // ----- Copia en archivo -----
  const [copy] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Guardar copia" }).click()]);
  const copyPath = path.join(outputDir, "expediente.json");
  await copy.saveAs(copyPath);
  check("La copia es un JSON con el expediente", JSON.parse(fs.readFileSync(copyPath, "utf8")).holder.name === "María Ejemplo García");

  // ----- Empezar de cero y generar los circuitos de la ITC-BT-25 -----
  await page.getByRole("button", { name: "Empezar de cero" }).click();
  await page.getByRole("button", { name: "Sí, borrar todo" }).click();
  await settle();
  check("Al empezar de cero no queda aviso de ejemplo", !(await page.getByText("Datos de ejemplo").isVisible()));
  await openSection("circuitos");
  await page.locator("#circuitos").getByText("Aire acondicionado (C9)").click();
  await page.locator("#circuitos").getByRole("button", { name: "Generar circuitos" }).click();
  await settle();
  const generated = await page.locator("#circuitos li[id^=circuito-]").count();
  check("Genera C1 a C5 y el C9", generated === 6, `${generated}`);
  await openSection("cuadro");
  check("Con 6 circuitos pone 2 diferenciales", (await page.locator("#cuadro").getByLabel("Sensibilidad").count()) === 2);

  // ----- El borrador sigue al recargar -----
  await page.waitForTimeout(700);
  await page.reload({ waitUntil: "networkidle" });
  await openFiles(page);
  await page.getByRole("button", { name: "Ejemplo: vivienda" }).waitFor();
  await openSection("circuitos");
  check("Al recargar sigue el borrador", (await page.locator("#circuitos li[id^=circuito-]").count()) === 6);

  // ----- Abrir la copia guardada -----
  await page.locator("input[type=file]").setInputFiles(copyPath);
  await settle();
  check("Al abrir la copia vuelve el expediente", await page.getByText("Datos de ejemplo").isVisible());

  // ----- Ejemplo de local, trifásico -----
  await page.getByRole("button", { name: "Ejemplo: local" }).click();
  await settle();
  check("El ejemplo de local cumple", (await status()) === "CUMPLE", await status());
  await openSection("circuitos");
  await page.locator("#circuitos").getByRole("button", { name: /F3 · Climatización/ }).click();
  check("El circuito trifásico se puede elegir", (await page.locator("#circuitos li", { hasText: "Climatización" }).getByLabel("Alimentación").inputValue()) === "threePhase");

  // ----- Otra comunidad: modelo general -----
  await openSection("tipo");
  await page.locator("#tipo").getByLabel("Comunidad autónoma").selectOption("general");
  await settle();
  check("En otra comunidad avisa de que es el modelo general", await page.locator("#panel-documento").getByText("Este es el modelo general").isVisible());
  check("El modelo general no lleva impreso de fondo", (await page.locator("#panel-documento svg[role=img] image").count()) === 0);

  // ----- Impresos oficiales de las demás comunidades -----
  const regions = [
    { code: "andalucia", name: "Andalucía", folder: "andalucia", pages: 4 },
    { code: "madrid", name: "Madrid", folder: "madrid", pages: 6 },
    { code: "cataluna", name: "Cataluña", folder: "cataluna", pages: 3 },
    { code: "baleares", name: "Baleares", folder: "baleares", pages: 1 },
    // En Aragón la memoria descriptiva del ejemplo no cabe en sus dos renglones y va en una hoja adicional
    { code: "aragon", name: "Aragón", folder: "aragon", pages: 2, extra: 1 },
    { code: "galicia", name: "Galicia", folder: "galicia", pages: 5 },
    { code: "canarias", name: "Canarias", folder: "canarias", pages: 11 },
    { code: "euskadi", name: "País Vasco", folder: "euskadi", pages: 4 },
    { code: "castilla-la-mancha", name: "Castilla-La Mancha", folder: "castilla-la-mancha", pages: 5 },
    { code: "asturias", name: "Asturias", folder: "asturias", pages: 7 },
    { code: "cantabria", name: "Cantabria", folder: "cantabria", pages: 3 },
    { code: "navarra", name: "Navarra", folder: "navarra", pages: 5 },
    // En Murcia la hoja 3 (alumbrado exterior) solo va en esas instalaciones
    { code: "murcia", name: "Región de Murcia", folder: "murcia", pages: 8 },
    { code: "la-rioja", name: "La Rioja", folder: "la-rioja", pages: 4 },
    { code: "extremadura", name: "Extremadura", folder: "extremadura", pages: 7 },
    // En Melilla, de las hojas de circuitos (4 a 6) va solo la que toca
    { code: "melilla", name: "Melilla", folder: "melilla", pages: 5 },
  ];
  for (const region of regions) {
    await page.locator("#tipo").getByLabel("Comunidad autónoma").selectOption(region.code);
    await settle();
    await page.getByRole("tab", { name: "Memoria" }).click();
    await settle();
    const sheets = await page.locator("#panel-documento svg[role=img]").count();
    // El fondo de cada hoja se pide al acercarse a ella
    for (let index = 0; index < sheets; index++) await page.locator("#panel-documento svg[role=img]").nth(index).scrollIntoViewIfNeeded();
    await settle();
    const hrefs = await page.locator("#panel-documento svg[role=img] image").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
    const own = hrefs.filter((href) => href.includes(`/impresos/${region.folder}/`));
    const loaded = own.length > 0 && (await page.evaluate(async (list) => (await Promise.all(list.map((href) => fetch(href)))).every((response) => response.ok), own));
    const extra = region.extra ?? 0;
    check(
      `${region.name}: ${region.pages} ${region.pages === 1 ? "hoja" : "hojas"} con su impreso de fondo${extra ? ` y ${extra} adicional` : ""}`,
      sheets === region.pages + extra && own.length === region.pages && loaded,
      `${sheets} hojas, ${own.length} fondos`,
    );
    if (!MOBILE) {
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Memoria completa (PDF)" }).click()]);
      const target = path.join(outputDir, `memoria-${region.code}.pdf`);
      await file.saveAs(target);
      const bytes = fs.readFileSync(target);
      check(`${region.name}: se descarga el PDF con el impreso`, bytes.subarray(0, 5).toString("latin1") === "%PDF-" && bytes.length > 60000, `${Math.round(bytes.length / 1024)} kB`);
    }
  }
  await page.locator("#tipo").getByLabel("Comunidad autónoma").selectOption("valencia");

  // ----- Local grande: aviso de pública concurrencia -----
  await openSection("emplazamiento");
  await page.locator("#emplazamiento").getByLabel("Superficie").fill("60");
  await settle();
  check("Un local de 60 m² avisa de la pública concurrencia", await page.locator("#tipo").getByText("la ocupación prevista sería de 75 personas", { exact: false }).isVisible());

  // ----- La página no se sale de la pantalla -----
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("No hay desplazamiento horizontal", overflow <= 1, `${overflow} px`);

  if (MOBILE) {
    await page.getByRole("button", { name: "Ver documentos" }).click();
    await page.waitForTimeout(900);
    const top = await page.locator("#documentos").evaluate((element) => element.getBoundingClientRect().top);
    check("«Ver documentos» lleva a los documentos", top >= 0 && top < 300, `${Math.round(top)} px`);
  }

  check("Sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  check("Sin archivos que fallen al cargar", failed.length === 0, failed.slice(0, 3).join(" | "));

  await browser.close();
  const bad = results.filter((result) => !result.ok);
  console.log(`\n${results.length - bad.length} de ${results.length} comprobaciones bien${OUTPUT ? `. Archivos en ${outputDir}` : ""}`);
  process.exit(bad.length === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
