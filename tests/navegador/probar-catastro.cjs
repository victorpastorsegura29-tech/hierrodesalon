// Prueba de «Buscar en el Catastro», en el emplazamiento de /documentos, en un
// navegador de verdad (Playwright). El servicio del Catastro se imita con
// respuestas reales guardadas en tests/catastro/datos/respuestas.json: así no
// se le hacen consultas de prueba y se pueden ver sus errores.
//
//   node tests/navegador/probar-catastro.cjs --url http://localhost:3000 [--movil] [--oscuro] [--capturas carpeta]
//
// Escribe «bien» o «FALLO» en cada comprobación y termina con error si alguna falla.

const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");
const ANSWERS = require("../catastro/datos/respuestas.json");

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

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Lo que contestaría el Catastro a cada consulta. */
function answerTo(url) {
  const operation = url.pathname.split("/").pop();
  const query = Object.fromEntries(url.searchParams);
  if (operation === "Consulta_DNPRC") {
    if (query.RefCat === "9872023VH5797S0001WX") return ANSWERS.HOUSE;
    if (query.RefCat === "13077A01800039") return ANSWERS.RUSTIC;
    if (query.RefCat.startsWith("1234567AB1234C")) return ANSWERS.FLAT;
    return ANSWERS.NO_PROPERTY;
  }
  if (operation === "ObtenerMunicipios") return query.Municipio === "URGELL" ? ANSWERS.TOWNS_SEU : ANSWERS.NO_TOWN;
  if (operation === "ObtenerCallejero") {
    if (query.Municipio === "SEO DE URGELL") return ANSWERS.NO_TOWN;
    if (query.NomVia === "ALCALA" || query.NomVia === "NICETO ALCALA ZAMORA") return ANSWERS.STREETS_ALCALA;
    if (query.NomVia === "INVENTADA") return { consulta_callejeroResult: { control: { cuca: 1 }, callejero: { calle: [{ dir: { cv: "1", tv: "CL", nv: "INVENTADA" } }] } } };
    return ANSWERS.NO_STREET;
  }
  if (query.Calle === "INVENTADA") return ANSWERS.BLOCK;
  return query.Numero === "42" ? ANSWERS.PUBLIC_BUILDING : ANSWERS.NO_NUMBER;
}

(async () => {
  const browser = await chromium.launch();
  const look = { colorScheme: DARK ? "dark" : "light" };
  const context = MOBILE ? await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, ...look }) : await browser.newContext({ viewport: { width: 1366, height: 900 }, ...look });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource|cloudflareinsights/.test(message.text())) errors.push(message.text());
  });

  const asked = [];
  let mode = "normal";
  await context.route("https://ovc.catastro.meh.es/**", async (route) => {
    const request = route.request();
    asked.push({ url: new URL(request.url()), headers: request.headers() });
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json; charset=utf-8" };
    if (mode === "limite") return route.fulfill({ status: 403, headers, body: "Peticion denegada. Ha superado el limite de peticiones por hora" });
    if (mode === "caido") return route.abort("connectionrefused");
    if (mode === "lento") await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.fulfill({ status: 200, headers, body: JSON.stringify(answerTo(new URL(request.url()))) }).catch(() => {});
  });

  let shots = 0;
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(String(SHOTS), { recursive: true });
    shots += 1;
    await page.screenshot({ path: path.join(String(SHOTS), `${String(shots).padStart(2, "0")}-${name}${MOBILE ? "-movil" : ""}${DARK ? "-oscuro" : ""}.png`) });
  };
  const site = page.locator("#emplazamiento");
  const panel = page.getByRole("region", { name: "Buscar en el Catastro" });
  const value = (label) => site.getByLabel(label, { exact: true }).inputValue();
  const openPanel = () => site.getByRole("button", { name: "Buscar en el Catastro" }).click();
  const search = async ({ street, number, town, province }) => {
    await panel.getByLabel("Calle o plaza").fill(street);
    await panel.getByLabel("Número", { exact: true }).fill(number);
    await panel.getByLabel("Municipio").fill(town);
    await panel.getByLabel("En qué provincia").selectOption({ label: province });
    await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  };
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.screen.width);

  await page.goto(`${BASE}/documentos`, { waitUntil: "networkidle" });
  const header = page.locator("#emplazamiento > h3 > button");
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  check("No pregunta nada al abrir la página", asked.length === 0);

  // ----- Por la dirección, un solo inmueble -----
  await openPanel();
  check("Al abrirlo, el foco va al buscador", await panel.getByRole("heading").evaluate((node) => node === document.activeElement));
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  check("Dice qué falta, sin preguntar al Catastro", (await panel.getByRole("alert").innerText()).includes("Faltan la calle, el número, el municipio y la provincia") && asked.length === 0);
  await shot("vacio");
  await search({ street: "C/ de Alcalá", number: "42", town: "Madrid", province: "Madrid" });
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("Encuentra el edificio con dos consultas", asked.length === 2, asked.map((item) => item.url.pathname.split("/").pop()).join(", "));
  check("No manda ni la página ni cookies", asked.every((item) => !item.headers.referer && !item.headers.cookie));
  check("Respeta las tildes de quien escribe", (await panel.innerText()).includes("Calle de Alcalá, 42"));
  check("Enseña la referencia, el uso y la superficie", /0945401VK4704F0001RE[\s\S]*Ocio y hostelería · 13\.617 m² construidos · año 1923/.test(await panel.innerText()));
  check("Avisa si el uso no cuadra con la memoria", (await panel.innerText()).includes("la memoria es de una vivienda"));
  check("Cabe en la pantalla", await fits());
  // El desplazamiento es suave: se le da tiempo a llegar
  await page.waitForTimeout(600);
  const headingBox = await panel.getByRole("heading").evaluate((node) => ({ top: node.getBoundingClientRect().top, bottom: node.getBoundingClientRect().bottom, screen: window.innerHeight }));
  check("El título del paso queda a la vista", headingBox.top >= 0 && headingBox.bottom <= headingBox.screen, JSON.stringify(headingBox));
  await shot("edificio");
  await panel.getByRole("button", { name: "Rellenar con estos datos" }).click();
  check("Rellena el emplazamiento", (await value("Emplazamiento (calle, plaza y número)")) === "Calle de Alcalá, 42" && (await value("Código postal")) === "28014" && (await value("Localidad")) === "Madrid" && (await value("Provincia")) === "Madrid" && (await value("Referencia catastral")) === "0945401VK4704F0001RE");
  check("No cambia el uso ni la superficie sin pedirlo", (await value("Uso al que se destina")) === "Vivienda" && (await value("Superficie")) === "");
  check("Dice qué ha rellenado", await site.getByText("Rellenado con los datos del Catastro: referencia catastral, emplazamiento, código postal, localidad y provincia.").isVisible());
  await shot("rellenado");

  // ----- Deshacer -----
  await site.getByRole("button", { name: "Deshacer" }).click();
  check("Deshacer lo deja como estaba", (await value("Emplazamiento (calle, plaza y número)")) === "" && (await value("Referencia catastral")) === "" && (await value("Código postal")) === "");

  // ----- Un bloque: elegir el piso -----
  await openPanel();
  await search({ street: "Calle Inventada", number: "100", town: "Madrid", province: "Madrid" });
  await panel.getByRole("heading", { name: "¿Cuál es el inmueble?" }).waitFor();
  check("Enseña los pisos y el edificio entero", (await panel.getByRole("listitem").count()) === 4 && (await panel.innerText()).includes("El edificio entero"));
  await shot("pisos");
  await panel.getByRole("button", { name: /planta 7, pta. DR/ }).click();
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("Separa las zonas comunes", (await panel.innerText()).includes("67 m² construidos (vivienda 60, zonas comunes 7)"));
  check("Sin aviso de uso si es una vivienda", !(await panel.innerText()).includes("la memoria es de una vivienda"));
  await panel.getByLabel("Poner 60 m² en Superficie").check();
  await shot("piso");
  await panel.getByRole("button", { name: "Elegir otro del mismo número" }).click();
  await panel.getByRole("button", { name: /El edificio entero/ }).click();
  check("El edificio entero lleva la referencia de la finca", (await panel.innerText()).includes("1234567AB1234C\n"));
  await panel.getByRole("button", { name: "Elegir otro del mismo número" }).click();
  await panel.getByRole("button", { name: /planta 7, pta. DR/ }).click();
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("La casilla de la superficie no se queda marcada de antes", !(await panel.getByLabel("Poner 60 m² en Superficie").isChecked()));
  await panel.getByLabel("Poner 60 m² en Superficie").check();
  await panel.getByRole("button", { name: "Rellenar con estos datos" }).click();
  check("El piso lleva escalera, planta y puerta", (await value("Emplazamiento (calle, plaza y número)")) === "Calle Inventada, 100, esc. 1, planta 7, pta. DR" && (await value("Superficie")) === "60");

  // ----- Con otra dirección ya escrita: por la referencia -----
  await openPanel();
  await panel.getByRole("radio", { name: "Por la referencia" }).click();
  const reference = panel.getByLabel(/^Referencia \(20/);
  const before = asked.length;
  await reference.fill("9872023VH5797S0001XW");
  await reference.press("Enter");
  check("Ve la errata sin preguntar al Catastro", (await panel.getByRole("alert").innerText()).includes("dos letras finales") && asked.length === before);
  await shot("errata");
  await reference.fill("9872023 vh5797s 0001 wx");
  await reference.press("Enter");
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("Si ya está todo escrito, no cambia nada sin pedirlo", (await panel.getByRole("button", { name: "Rellenar con estos datos" }).count()) === 0);
  await panel.getByLabel(/^Cambiar también lo que ya tienes escrito/).check();
  await shot("cambiar");
  check("Dice qué cambiaría", (await panel.innerText()).includes("«28099» por «13730»"));
  await panel.getByRole("button", { name: "Rellenar con estos datos" }).click();
  check("Si se pide, lo cambia", (await value("Emplazamiento (calle, plaza y número)")) === "Calle Gloria, 51" && (await value("Localidad")) === "Santa Cruz de Mudela" && (await value("Provincia")) === "Ciudad Real" && (await value("Superficie")) === "60");
  check("Ofrece el impreso de la comunidad de la obra", await site.getByRole("button", { name: /Usar el impreso de Castilla-La Mancha/ }).isVisible());

  // ----- Finca rústica -----
  await openPanel();
  await panel.getByRole("radio", { name: "Por la referencia" }).click();
  await panel.getByLabel(/^Referencia \(20/).fill("13077A01800039");
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("Una finca rústica sale con polígono y parcela", (await panel.innerText()).includes("Polígono 18, parcela 39, El Tiradero"));

  // ----- Municipio con otro nombre, vía que no existe y varias parecidas -----
  await panel.getByRole("button", { name: "Cambiar la búsqueda" }).click();
  await panel.getByRole("radio", { name: "Por la dirección" }).click();
  await search({ street: "Calle Major", number: "1", town: "Seo de Urgell", province: "Lleida" });
  await panel.getByRole("heading", { name: "¿Qué municipio es?" }).waitFor();
  check("Propone el municipio que se le parece", await panel.getByRole("button", { name: "La Seu d'Urgell" }).isVisible());
  await panel.getByRole("button", { name: "La Seu d'Urgell" }).click();
  await panel.getByRole("alert").getByText("no encuentra esa vía").waitFor();
  check("Si la vía no existe, dice cómo buscarla", true);
  await search({ street: "Niceto Alcalá Zamora", number: "42", town: "Madrid", province: "Madrid" });
  await panel.getByRole("heading", { name: "¿Qué vía es?" }).waitFor();
  check("Con dos vías del mismo nombre, pregunta cuál y las pone delante", (await panel.getByRole("listitem").count()) === 5 && (await panel.getByRole("listitem").first().innerText()).includes("Niceto Alcalá Zamora"));
  await shot("vias");
  await panel.getByRole("button", { name: "Avenida Niceto Alcalá Zamora" }).click();
  await panel.getByRole("heading", { name: "¿Es este?" }).waitFor();
  check("Pregunta por la que se elige", asked.at(-1).url.searchParams.get("Sigla") === "AV");
  await panel.getByRole("button", { name: "Cambiar la búsqueda" }).click();
  await search({ street: "Calle Alcalá", number: "9999", town: "Madrid", province: "Madrid" });
  await panel.getByRole("alert").getByText("no tiene ningún inmueble").waitFor();
  check("Un número que no existe lo dice claro", true);

  // ----- País Vasco y Navarra -----
  await panel.getByLabel("En qué provincia").selectOption({ label: "Navarra" });
  check("En Navarra dice que no llega, y no deja buscar", (await panel.innerText()).includes("Navarra tiene su propio catastro") && (await panel.getByRole("button", { name: "Buscar", exact: true }).isDisabled()));
  await panel.getByLabel("En qué provincia").selectOption({ label: "Madrid" });

  // ----- Fallos del servicio -----
  for (const [name, text] of [["limite", "por hacerle muchas consultas seguidas"], ["caido", "No se ha podido preguntar al Catastro"]]) {
    mode = name;
    const count = asked.length;
    await panel.getByRole("button", { name: "Buscar", exact: true }).click();
    await panel.getByRole("alert").getByText(text).waitFor();
    check(`Si el Catastro está «${name}», lo dice y no insiste`, asked.length === count + 1);
  }
  await shot("limite");
  mode = "normal";
  await context.setOffline(true);
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  await panel.getByRole("alert").getByText("No tienes conexión").waitFor();
  check("Sin cobertura, lo dice", true);
  await context.setOffline(false);

  // ----- Cerrar a medias -----
  mode = "lento";
  await search({ street: "Calle Alcalá", number: "42", town: "Madrid", province: "Madrid" });
  await panel.getByRole("button", { name: "Cerrar la búsqueda en el Catastro" }).click();
  await page.waitForTimeout(1600);
  check("Cerrarlo a medias no cambia nada ni sigue preguntando", (await panel.count()) === 0 && (await value("Emplazamiento (calle, plaza y número)")) === "Calle Gloria, 51" && asked.at(-1).url.pathname.endsWith("ObtenerCallejero"));
  check("Al cerrar, el foco vuelve a su botón", await site.getByRole("button", { name: "Buscar en el Catastro" }).evaluate((node) => node === document.activeElement));

  // ----- La casilla de la referencia avisa de erratas -----
  await site.getByLabel("Referencia catastral", { exact: true }).fill("9872023VH5797S0001XW");
  check("La casilla de la memoria avisa de una errata", await site.getByText("Las dos letras finales no cuadran").isVisible());
  await site.getByLabel("Referencia catastral", { exact: true }).fill("9872023VH");
  check("Y no molesta mientras se escribe", (await site.getByText("Las dos letras finales").count()) === 0 && (await site.getByText("son 20 para un inmueble").count()) === 0);

  check("Sin errores en la página", errors.length === 0, errors.join(" | "));
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${results.length - failed} de ${results.length} bien`);
  process.exit(failed > 0 ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
