// Pruebas en un navegador de verdad (Playwright) de las correcciones a mano
// en /planos: cambiar el tipo y el circuito de un punto, quitarlo, moverlo,
// añadir uno nuevo tocando la planta, cambiar una estancia y deshacerlo todo.
// Comprueba que los números de la página cambian como deben.
//
// No entra en `npx vitest run`. Se lanza a mano con la web en marcha:
//
//   node tests/navegador/probar-correcciones.cjs --url http://localhost:3000 [--movil] [--capturas carpeta]
//
// Escribe «bien» o «FALLO» en cada comprobación y termina con error si alguna falla.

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

const results = [];
function check(name, ok, detail = "") {
  results.push(Boolean(ok));
  console.log(`${ok ? "bien " : "FALLO"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** Valor de una casilla del resumen («Puntos», «Circuitos», «Conductor»...). */
async function tile(page, label) {
  return page.evaluate((name) => {
    const title = [...document.querySelectorAll("p.label-instrument")].find((node) => node.textContent === name);
    const value = title?.nextElementSibling?.firstChild?.textContent ?? "";
    return Number(value.replace(/\./g, "").replace(",", "."));
  }, label);
}

async function settle(page) {
  // Un toque en la planta espera 320 ms por si es doble; luego el análisis va
  // en un trabajador: se espera a que la página deje de estar ocupada.
  await page.waitForTimeout(900);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 60000 });
  await page.waitForTimeout(300);
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

(async () => {
  const browser = await chromium.launch();
  const context = MOBILE ? await browser.newContext({ ...devices["Pixel 7"] }) : await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto(`${BASE}/planos`, { waitUntil: "networkidle", timeout: 180000 });
  await page.locator("li", { hasText: "Piso de 3 dormitorios" }).getByRole("button", { name: "Ver este ejemplo" }).click();
  await page.getByText("Superficie útil").waitFor({ timeout: 60000 });
  await settle(page);
  const before = { points: await tile(page, "Puntos"), circuits: await tile(page, "Circuitos"), cable: await tile(page, "Conductor") };
  check("ejemplo cargado", before.points === 39 && before.circuits === 6, JSON.stringify(before));

  // A la planta 2D, que es donde se toca cada punto.
  await page.getByRole("button", { name: "Planta", exact: true }).click();
  const plan = page.locator("[data-zoom]");
  await plan.waitFor();
  await page.waitForTimeout(500);

  const tapPoint = async (selector) => {
    await plan.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(500);
    const box = await page.locator(selector).first().boundingBox();
    if (!box) return false;
    if (MOBILE) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(450);
    return true;
  };

  // 1. Cambiar una base de enchufe a lavadora: aparece en el C4.
  const socketTitle = page.locator("[data-point] title", { hasText: /^Base de enchufe 16 A · Dormitorio/ }).first();
  const socketId = await socketTitle.evaluate((node) => node.parentElement.getAttribute("data-point"));
  await tapPoint(`[data-point="${socketId}"]`);
  const editorBox = page.locator('[data-editor="punto"]');
  check("la ficha del punto trae «Corregir a mano»", await editorBox.isVisible());
  await shot(page, "1-ficha-del-punto");
  await editorBox.getByLabel("Qué es").selectOption("washer");
  await settle(page);
  const sheet = page.locator('section[aria-label="Ficha de lo elegido"]');
  check("el punto pasa a lavadora", (await sheet.innerText()).includes("Lavadora"));
  check("y va al circuito C4", /Circuito\s*C4/.test(await sheet.innerText()));
  check("lleva la marca de corregido", (await page.locator('[data-edited="changed"]').count()) === 1);
  check("aviso de medición corregida", await page.getByText("Medición corregida a mano").isVisible());

  // 2. Obligar un punto de luz al C6: un circuito más.
  const lightId = await page.locator("[data-point] title", { hasText: /^Punto de luz/ }).first().evaluate((node) => node.parentElement.getAttribute("data-point"));
  await tapPoint(`[data-point="${lightId}"]`);
  await editorBox.getByLabel("Circuito").selectOption("C6");
  await settle(page);
  check("obligar una luz al C6 crea el circuito", (await tile(page, "Circuitos")) === before.circuits + 1, String(await tile(page, "Circuitos")));
  await shot(page, "2-luz-al-c6");

  // 3. Quitar ese punto: un punto menos y se cierra la ficha.
  await editorBox.getByRole("button", { name: "Quitar" }).click();
  await settle(page);
  check("quitar un punto", (await tile(page, "Puntos")) === before.points - 1, String(await tile(page, "Puntos")));
  check("la ficha se cierra al quitarlo", !(await sheet.isVisible()));

  // 4. Añadir una base de enchufe tocando la planta.
  // En el móvil las herramientas van plegadas
  if (MOBILE) await page.getByRole("button", { name: /herramientas/i }).first().click();
  await page.getByRole("button", { name: "Añadir punto" }).click();
  await page.getByLabel("Tipo de punto que se añade").selectOption("socket");
  check("modo de colocar", (await plan.getAttribute("data-placing")) === "true");
  await plan.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(300);
  await shot(page, "3-anadir-punto");
  const area = await plan.boundingBox();
  // En medio de la planta (dentro de alguna estancia o pasillo).
  const target = { x: area.x + area.width * 0.5, y: area.y + area.height * 0.42 };
  if (MOBILE) await page.touchscreen.tap(target.x, target.y);
  else await page.mouse.click(target.x, target.y);
  await settle(page);
  check("añadir un punto", (await tile(page, "Puntos")) === before.points, String(await tile(page, "Puntos")));
  check("el añadido lleva su marca", (await page.locator('[data-edited="added"]').count()) === 1);
  check("sale del modo de colocar", (await plan.getAttribute("data-placing")) === null);

  // 5. Mover el punto añadido a otro sitio.
  const addedPoint = await page.locator('[data-edited="added"]').evaluate((node) => node.nextElementSibling.getAttribute("data-point"));
  await tapPoint(`[data-point="${addedPoint}"]`);
  check("la ficha del añadido dice «Añadido a mano»", (await editorBox.innerText()).includes("Añadido a mano"));
  await editorBox.getByRole("button", { name: "Mover" }).click();
  await plan.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(300);
  const area5 = await plan.boundingBox();
  const before5 = await page.locator('[data-edited="added"]').boundingBox();
  const to = { x: area5.x + area5.width * 0.3, y: area5.y + area5.height * 0.6 };
  if (MOBILE) await page.touchscreen.tap(to.x, to.y);
  else await page.mouse.click(to.x, to.y);
  await settle(page);
  const after5 = await page.locator('[data-edited="added"]').boundingBox();
  check("mover lo lleva al sitio tocado", after5 && Math.hypot(after5.x + after5.width / 2 - to.x, after5.y + after5.height / 2 - to.y) < 12 && Math.abs(after5.x - before5.x) > 20, after5 ? `${Math.round(after5.x)},${Math.round(after5.y)}` : "no está");
  await shot(page, "4-punto-movido");

  // 6. Cambiar un dormitorio a cocina: sus bases pasan al C5.
  const rooms = page.locator('[data-editor="estancias"]');
  await rooms.locator("summary").click();
  const row = rooms.locator("li").filter({ has: page.locator('input[value^="Dormitorio"]') }).first();
  await row.locator("input").fill("Cocina office");
  await row.locator("input").press("Enter");
  await settle(page);
  check("cambiar el nombre de una estancia", (await page.locator("table").last().innerText()).includes("Cocina office"));
  await row.locator("select").selectOption("kitchen");
  await settle(page);
  const circuitsText = await page.locator("table").first().innerText();
  check("con el tipo cocina sus bases pasan al C5", /C5/.test(circuitsText));
  await rooms.scrollIntoViewIfNeeded();
  await shot(page, "5-estancias");

  // 7. Deshacer todo: como al principio.
  await page.getByRole("button", { name: "Deshacer todas las correcciones" }).click();
  await settle(page);
  const after = { points: await tile(page, "Puntos"), circuits: await tile(page, "Circuitos"), cable: await tile(page, "Conductor") };
  check("deshacer todo vuelve a lo leído", JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));

  check("sin errores en la consola", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  const failed = results.filter((ok) => !ok).length;
  console.log(failed === 0 ? `\nTodo bien (${results.length} comprobaciones).` : `\n${failed} de ${results.length} comprobaciones fallan.`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
